import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertBrowserStaging } from './r72-browser-acceptance.mjs';
import { validateReceipt } from '../supabase/functions/ocr-receipt/receiptValidation.ts';
import { validJpegBase64, readBoundedJson, UUID_RE } from '../supabase/functions/ocr-receipt/requestValidation.ts';
import { validateRequest, validateDrafts } from '../supabase/functions/admin-translate-notification/handler.ts';

const REF = 'cjdxcsmhswjywlxgzcwv';
const ORIGIN = 'https://' + REF + '.supabase.co';
const MODES = new Map([['--ocr', 'ocr-receipt'], ['--translation', 'admin-translate-notification']]);
const FIXTURE = fileURLToPath(new URL('./fixtures/r73-synthetic-receipt.jpg', import.meta.url));
const TRANSLATION = { sourceLocale: 'en', targetLocales: ['vi'], source: {
  title: 'Scheduled maintenance', description: 'Maintenance starts at 09:00 UTC. Reference: R73.',
} };
const ERROR_CODES = new Set(['UNAUTHORIZED', 'FORBIDDEN', 'INVALID_REQUEST', 'INVALID_IMAGE', 'PAYLOAD_TOO_LARGE', 'OCR_SERVICE_UNAVAILABLE', 'OCR_USAGE_CHECK_FAILED', 'RATE_LIMIT_EXCEEDED', 'GLOBAL_RATE_LIMIT', 'CONCURRENT_REQUEST_BLOCKED', 'DUPLICATE_REQUEST', 'PROVIDER_UNAVAILABLE', 'PROVIDER_RATE_LIMIT', 'PROVIDER_TIMEOUT', 'INVALID_AI_RESPONSE', 'INTERNAL_ERROR', 'AUTH_UNAVAILABLE', 'QUOTA_UNAVAILABLE']);

class GateError extends Error {}
function requireGate(condition, message) { if (!condition) throw new GateError(message); }

export function selectMode(args) {
  const modes = args.filter(arg => MODES.has(arg));
  requireGate(args.every(arg => MODES.has(arg) || ['--approve-provider-call', '--preflight'].includes(arg)), 'Unknown argument');
  requireGate(new Set(args).size === args.length && modes.length <= 1, 'Select exactly one provider mode per run');
  if (modes.length === 0) {
    requireGate(!args.includes('--approve-provider-call'), 'Approval requires a selected provider mode');
    return 'preflight';
  }
  requireGate(!args.includes('--preflight') && args.includes('--approve-provider-call'), 'Provider call requires explicit --approve-provider-call');
  return MODES.get(modes[0]);
}

function cachedCli() {
  const root = path.join(process.env.npm_config_cache || path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'npm-cache'), '_npx');
  for (const dir of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const pkg = path.join(root, dir, 'node_modules', 'supabase');
    const manifest = path.join(pkg, 'package.json');
    if (fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).version === '3.6.0') {
      const entry = path.join(pkg, 'dist', 'supabase.js');
      if (fs.existsSync(entry)) return entry;
    }
  }
  throw new GateError('Cached Supabase CLI 3.6.0 not found; no network install attempted');
}

function metadata(args) {
  // Do not leak app credentials to CLI processes or print stdout/stderr (secret metadata includes digests).
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^FAIRSHARE_R7[23]_/i.test(key)));
  const result = spawnSync(process.execPath, [cachedCli(), ...args, '--remote=' + REF, '--output=json'], {
    env, encoding: 'utf8', windowsHide: true, shell: false, timeout: 120000, maxBuffer: 8 * 1024 * 1024,
  });
  requireGate(!result.error && result.status === 0, 'Supabase metadata command failed');
  requireGate(result.stderr.includes(REF) && !result.stderr.includes('rywxyndbvsruvmzyvqsj'), 'CLI staging-project guard failed');
  let rows;
  try { rows = JSON.parse(result.stdout.trim()); } catch { throw new GateError('CLI metadata JSON invalid'); }
  requireGate(Array.isArray(rows), 'CLI metadata array expected');
  return rows;
}

function preflight(mode, log) {
  const functions = metadata(['functions', 'list']);
  const names = new Set(metadata(['secrets', 'list']).map(row => row.name));
  const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GROQ_API_KEY'];
  const checkTranslation = mode !== 'ocr-receipt';
  if (checkTranslation) required.push('GROQ_TRANSLATION_MODEL');
  for (const name of required) log('secret-presence', names.has(name) ? 'PASS' : 'BLOCKED', { name });
  log('ocr-model-override', 'INFO', { configuredNamePresent: names.has('GROQ_MODEL'), runtimeValueVerified: false });
  requireGate(required.every(name => names.has(name)), 'Required secret names missing');
  for (const slug of mode === 'preflight' ? MODES.values() : [mode]) {
    const row = functions.find(item => item.slug === slug);
    requireGate(row?.status === 'ACTIVE' && row.verify_jwt === true, 'Deployment contract failed: ' + slug);
    log('deployment', 'PASS', { slug, version: row.version });
  }
}

export function assertOcr(body) {
  const receipt = validateReceipt(body);
  requireGate(receipt && receipt.language === 'en' && receipt.category === 'dining' && receipt.title.toLowerCase() === 'fairshare test cafe', 'OCR receipt schema/language/category/title mismatch');
  requireGate(receipt.items.length === 2, 'OCR item count mismatch');
  const expected = [['coffee', 2, 45.50], ['toast', 1, 34.25]];
  for (const [i, [name, quantity, price]] of expected.entries()) {
    const item = receipt.items[i];
    requireGate(item.name.trim().toLowerCase() === name && item.quantity === quantity && item.price === price, 'OCR line item mismatch: ' + (i + 1));
  }
  requireGate(receipt.detectedTotal === 125.25 && receipt.items.reduce((sum, item) => sum + item.quantity * item.price, 0) === 125.25, 'OCR total mismatch');
  requireGate((receipt.vatRate ?? 0) === 0 && (receipt.serviceRate ?? 0) === 0 &&
    (receipt.discountAmount ?? 0) === 0 && (receipt.roundingAdjustment ?? 0) === 0 &&
    receipt.vatRates.every(rate => rate === 0) && (receipt.reportedServiceRate ?? 0) === 0, 'Unexpected OCR charge');
  return { items: 2, detectedTotal: 125.25, language: receipt.language, category: receipt.category };
}

export function assertTranslation(body) {
  const drafts = validateDrafts(body?.drafts, ['vi']);
  requireGate(drafts && Object.keys(body).length === 1, 'Translation draft schema mismatch');
  const title = drafts.vi.title.normalize('NFC').toLowerCase();
  const description = drafts.vi.description.normalize('NFC').toLowerCase();
  requireGate(title.includes('bảo trì') && description.includes('bảo trì') &&
    ['09:00', 'utc', 'r73'].every(marker => description.includes(marker)), 'Translation meaning or preserved marker mismatch');
  return { target: 'vi', titleValidated: true, preservedMarkers: 3 };
}

export async function invokeOnce({ name, key, token, body, request = fetch }) {
  requireGate([...MODES.values()].includes(name), 'Unknown provider endpoint');
  const response = await request(ORIGIN + '/functions/v1/' + name, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(85000),
    headers: { apikey: key, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  let result;
  try { result = await readBoundedJson(response, 512 * 1024, AbortSignal.timeout(10000)); }
  catch { throw new GateError('Invalid or oversized Edge response (HTTP ' + response.status + ')'); }
  requireGate(response.status === 200, 'Edge HTTP ' + response.status + ' / ' + (ERROR_CODES.has(result?.error) ? result.error : 'UNKNOWN'));
  return result;
}

function boundedFetch(input, init) {
  return fetch(input, { ...init, redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(20000), ...(init?.signal ? [init.signal] : [])]) });
}

async function signIn(client, email, password, expectedId) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  requireGate(!error && data.session?.access_token && data.user?.email_confirmed_at &&
    !data.user.is_anonymous && UUID_RE.test(data.user.id) && (!expectedId || data.user.id === expectedId), 'Staging user sign-in failed');
  return data.session.access_token;
}

async function runOcr({ createClient, options, key, log }) {
  const adminKey = process.env.FAIRSHARE_R73_ADMIN_KEY?.trim();
  requireGate(adminKey && adminKey !== key, 'Staging Auth Admin key required for OCR fixture');
  const image = fs.readFileSync(FIXTURE);
  const base64Image = image.toString('base64');
  requireGate(validJpegBase64(base64Image), 'Synthetic receipt JPEG validation failed');
  const admin = createClient(ORIGIN, adminKey, options);
  const requestId = randomUUID();
  const email = 'r73-' + requestId + '@example.test';
  const password = 'R73-' + randomBytes(24).toString('base64url') + '!a9';
  let userId;
  let cleanupFailed = false;
  log('ocr-fixture', 'START', { requestId, syntheticEmail: email, fixtureSha256: createHash('sha256').update(image).digest('hex') });
  try {
    const result = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { fairshare_r73: true, requestId } });
    if (UUID_RE.test(result.data?.user?.id ?? '') && result.data.user.email === email) userId = result.data.user.id;
    if (userId) log('ocr-fixture', 'CREATED', { userId, requestId });
    requireGate(!result.error && userId, 'Synthetic account provisioning failed; unresolved creation must be inspected by exact logged email');
    const user = createClient(ORIGIN, key, options);
    const token = await signIn(user, email, password, userId);
    log('provider-call', 'START', { name: 'ocr-receipt', requestId, attempt: 1 });
    const body = await invokeOnce({ name: 'ocr-receipt', key, token, body: { base64Image, requestId } });
    log('ocr-provider-recognition', 'PASS', assertOcr(body));
  } finally {
    if (userId) {
      // Only delete the account returned for the exact invocation identity.
      try {
        const { error } = await admin.auth.admin.deleteUser(userId);
        requireGate(!error, 'Synthetic account deletion failed');
        const check = await admin.auth.admin.getUserById(userId);
        requireGate(!check.data?.user && (check.error?.status === 404 || check.error?.code === 'user_not_found'), 'Synthetic account absence not verified');
        log('ocr-auth-cleanup', 'PASS', { userId, requestId });
      } catch {
        log('ocr-auth-cleanup', 'INCOMPLETE', { userId, requestId });
        cleanupFailed = true;
      }
    } else log('ocr-auth-cleanup', 'UNRESOLVED', { requestId, syntheticEmail: email });
  }
  if (cleanupFailed) throw new GateError('OCR synthetic Auth cleanup incomplete');
}

async function runTranslation({ createClient, options, key, log }) {
  const email = process.env.FAIRSHARE_R73_TRANSLATION_EMAIL;
  const password = process.env.FAIRSHARE_R73_TRANSLATION_PASSWORD;
  requireGate(email && password, 'Existing staging application admin credentials required; service key is not a user session');
  requireGate(validateRequest(TRANSLATION), 'Synthetic translation request invalid');
  const client = createClient(ORIGIN, key, options);
  const token = await signIn(client, email, password);
  try {
    // Translation handler performs real admin authorization and quota reservation before provider call.
    log('provider-call', 'START', { name: 'admin-translate-notification', attempt: 1 });
    const body = await invokeOnce({ name: 'admin-translate-notification', key, token, body: TRANSLATION });
    log('admin-translation-provider', 'PASS', assertTranslation(body));
  } finally {
    // Only the newly issued session; never delete the existing admin account or revoke all sessions.
    const { error } = await client.auth.signOut({ scope: 'local' });
    requireGate(!error, 'Translation session logout failed');
    log('translation-session-cleanup', 'PASS');
  }
}

async function main() {
  const mode = selectMode(process.argv.slice(2));
  const { loadEnv } = await import('vite');
  const env = loadEnv('financial-staging', process.cwd(), 'VITE_');
  requireGate(env.VITE_SUPABASE_URL === ORIGIN || env.VITE_SUPABASE_URL === ORIGIN + '/', 'Unexpected staging URL');
  try { assertBrowserStaging(env); } catch { throw new GateError('Staging flags or public-key guard failed'); }
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
  requireGate(key.startsWith('sb_publishable_') || key.startsWith('eyJ'), 'Expected public application key');
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fairshare-r73-provider-'));
  console.log('R7.3 log directory: ' + logDir);
  const log = (phase, status, detail = {}) => {
    const record = JSON.stringify({ at: new Date().toISOString(), phase, status, ...detail });
    fs.appendFileSync(path.join(logDir, 'runner.jsonl'), record + '\n');
    console.log(record);
  };
  try {
    preflight(mode, log);
    if (mode === 'preflight') {
      requireGate(validJpegBase64(fs.readFileSync(FIXTURE).toString('base64')) && validateRequest(TRANSLATION), 'Synthetic fixtures invalid');
      log('r73-preflight', 'PASS', { providerCalls: 0 });
      return;
    }
    const { createClient } = await import('@supabase/supabase-js');
    const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: boundedFetch } };
    await (mode === 'ocr-receipt' ? runOcr : runTranslation)({ createClient, options, key, log });
    log('r73-selected-gate', 'PASS', { name: mode });
  } catch (error) {
    // Never print provider body, auth SDK messages, tokens, credentials or stack traces.
    log('r73-selected-gate', 'INCOMPLETE', { name: mode, reason: error instanceof GateError ? error.message : 'Unexpected runtime/transport error; no automatic retry' });
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error('R7.3 BLOCKED: ' + (error instanceof GateError ? error.message : 'Unexpected setup error'));
    process.exitCode = 1;
  });
}
