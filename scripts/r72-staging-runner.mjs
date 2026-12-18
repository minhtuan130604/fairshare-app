import { assertBrowserStaging } from './r72-browser-acceptance.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createAdminClient, provisionSyntheticAccount } from './r72-account-provisioning.mjs';
import { runAcceptancePhases } from './r72-acceptance-orchestration.mjs';

const REF = 'cjdxcsmhswjywlxgzcwv';
const EXPECTED = new Map([
  ['ocr-receipt', true], ['payment-qr', true], ['public-payment-qr', false],
  ['fairshare-private-avatar', true], ['fairshare-private-qr', true],
  ['admin-translate-notification', true],
]);
const logDir = process.env.FAIRSHARE_R72_LOG_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'fairshare-r72-run-'));
fs.mkdirSync(logDir, { recursive: true });
const logPath = path.join(logDir, 'runner.jsonl');
const phase = (name, status, detail = '') => {
  fs.appendFileSync(logPath, JSON.stringify({ at: new Date().toISOString(), phase: name, status, detail }) + '\n');
  console.log(status + ' ' + name + (detail ? ': ' + detail : ''));
};

function scrub(value) {
  return String(value || '')
    .replace(/Bearer\\s+[A-Za-z0-9._~+\\/-]+/gi, 'Bearer <redacted>')
    .replace(/(access[_ -]?token|service[_ -]?role[_ -]?key|anon[_ -]?key|api[_ -]?key|password)(\\s*[:=]\\s*)[^\\s,;]+/gi, '$1$2<redacted>')
    .replace(/[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}/g, '<redacted-token>');
}

function parseCliJson(output) {
  const text = String(output || '').trim();
  const starts = [text.indexOf('{'), text.indexOf('[')].filter(index => index >= 0);
  const start = starts.length ? Math.min(...starts) : -1;
  if (start < 0) throw new Error('Supabase CLI returned no JSON');
  try { return JSON.parse(text.slice(start)); }
  catch { throw new Error('Supabase CLI returned invalid JSON'); }
}

function resolveSupabaseCli() {
  const cacheRoot = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'npm-cache', '_npx');
  if (fs.existsSync(cacheRoot)) {
    for (const entry of fs.readdirSync(cacheRoot)) {
      const candidate = path.join(cacheRoot, entry, 'node_modules', 'supabase', 'dist', 'supabase.js');
      const packageJson = path.join(cacheRoot, entry, 'node_modules', 'supabase', 'package.json');
      if (!fs.existsSync(candidate) || !fs.existsSync(packageJson)) continue;
      try {
        if (JSON.parse(fs.readFileSync(packageJson, 'utf8')).version === '3.6.0') return candidate;
      } catch { /* Continue searching the cache. */ }
    }
  }
  throw new Error('Supabase CLI 3.6.0 executable is unavailable in the local npm cache');
}

function cli(args, env) {
  const command = resolveSupabaseCli();
  const cliArgs = [command, ...args];
  const cliEnv = { ...env, npm_config_cache: env.npm_config_cache || path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'npm-cache'), npm_config_audit: 'false', npm_config_fund: 'false' };
  const result = spawnSync(process.execPath, cliArgs, { encoding: 'utf8', env: cliEnv, cwd: process.cwd(), shell: false, windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
  if (result.error || result.status !== 0) {
    const status = result.status === null ? 'signal=' + (result.signal || 'unknown') : 'exit=' + result.status;
    const stderr = scrub(result.stderr).trim().replace(/\\s+/g, ' ').slice(0, 1000);
    throw new Error('supabase CLI failed (' + status + ')' + (stderr ? ': ' + stderr : ''));
  }
  return { stdout: result.stdout.trim(), stderr: scrub(result.stderr).trim() };
}

function assertRemoteTarget(result) {
  if (!result.stderr.includes(REF)) throw new Error('Supabase project guard failed');
}

async function adminDeleteUser(url, key, id) {
  const result = await createAdminClient(url, key).auth.admin.deleteUser(id);
  if (result.error) throw new Error('staging auth.admin.deleteUser failed (' + (result.error.status ?? 'unknown') + ', ' + (result.error.code ?? 'unknown') + ')');
}

async function runApplicationAcceptance(envFile, key, { targeted = false, browserOnly = false } = {}) {
  const source = fs.readFileSync(envFile, 'utf8');
  const url = source.match(/^VITE_SUPABASE_URL=(.*)$/m)?.[1]?.trim();
  if (!url || new URL(url).href !== 'https://' + REF + '.supabase.co/') throw new Error('Staging URL guard failed for application acceptance');
  const { loadEnv } = await import('vite');
  assertBrowserStaging(loadEnv('financial-staging', process.cwd(), 'VITE_'));
  const suffix = randomUUID().replaceAll('-', '');
  const accounts = [];
  try {
    for (const label of ['A', 'B']) {
      const email = 'r72-' + suffix + '-' + label.toLowerCase() + '@example.test';
      const password = 'R72-' + randomBytes(24).toString('base64url') + '!a9';
      const invocationId = randomUUID();
      const account = await provisionSyntheticAccount({ client: createAdminClient(url, key), email, password, label, invocationId, syntheticIdentifier: 'r72-' + suffix + '-' + label.toLowerCase(), onCreated: created => accounts.push(created), log: line => console.log(line) });
      console.log('SYNTHETIC_ACCOUNT_' + label + '_ID=' + account.id);
    }
    const childEnv = { ...process.env, FAIRSHARE_R72_EMAIL_A: accounts[0].email, FAIRSHARE_R72_PASSWORD_A: accounts[0].password, FAIRSHARE_R72_EMAIL_B: accounts[1].email, FAIRSHARE_R72_PASSWORD_B: accounts[1].password };
    delete childEnv.FAIRSHARE_R72_ADMIN_KEY;
    const result = runAcceptancePhases({
      childEnv,
      adminKey: key,
      runIntegration: !targeted && !browserOnly,
      runEdge: !browserOnly,
      onOutput: child => { process.stdout.write(child.stdout || ''); process.stderr.write(child.stderr || ''); },
      onPhase: phase,
    });
    if (!result.success) throw new Error('application acceptance failed');
  } finally {
    let cleanupFailed = false;
    for (const account of accounts) {
      try { await adminDeleteUser(url, key, account.id); console.log('CLEANUP_ACCOUNT_' + account.id + '=PASS'); }
      catch { cleanupFailed = true; console.log('CLEANUP_ACCOUNT_' + account.id + '=INCOMPLETE'); }
    }
    if (cleanupFailed) throw new Error('Synthetic account cleanup incomplete');
  }
  if (browserOnly) console.log('R7.2 BROWSER-ONLY PASS (backend and Edge not rerun)');
}

async function main() {
  console.log('R7.2 staging runner log directory: ' + logDir);
  // An existing Supabase CLI login is preferred. FAIRSHARE_R72_ADMIN_KEY is
  // separate application/admin material and is never mapped to the CLI token.
  const env = { ...process.env };
  delete env.FAIRSHARE_R72_ADMIN_KEY;
  phase('project-guard', 'START');
  const beforeResult = cli(['functions', 'list', '--remote=' + REF, '--output=json'], env);
  assertRemoteTarget(beforeResult);
  const before = parseCliJson(beforeResult.stdout);
  if (!Array.isArray(before)) throw new Error('Supabase functions metadata contract failed');
  phase('project-guard', 'PASS');

  phase('secret-inventory', 'START');
  const secretResult = cli(['secrets', 'list', '--remote=' + REF, '--output=json'], env);
  assertRemoteTarget(secretResult);
  const secretOutput = parseCliJson(secretResult.stdout);
  const secretRows = Array.isArray(secretOutput) ? secretOutput : secretOutput.secrets;
  const names = new Set((secretRows || []).map(secret => secret?.name).filter(name => typeof name === 'string'));
  const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  const missing = required.filter(name => !names.has(name));
  phase('secret-inventory', missing.length ? 'BLOCKED' : 'PASS', missing.join(','));
  if (missing.length) throw new Error('Required staging secrets are missing');

  phase('deployment-verify', 'START');
  const afterResult = cli(['functions', 'list', '--remote=' + REF, '--output=json'], env);
  assertRemoteTarget(afterResult);
  const after = parseCliJson(afterResult.stdout);
  const functionRows = Array.isArray(after) ? after : after.functions;
  const rows = new Map((functionRows || []).map(row => [row.slug, row]));
  for (const [name, jwt] of EXPECTED) {
    const row = rows.get(name);
    if (!row || row.status !== 'ACTIVE' || Boolean(row.verify_jwt) !== jwt) throw new Error('Deployment contract failed for ' + name);
  }
  phase('deployment-verify', 'PASS');
  if (process.argv.includes('--preflight')) {
    console.log('R7.2 PREFLIGHT PASS');
    return;
  }
  const adminKey = process.env.FAIRSHARE_R72_ADMIN_KEY?.trim();
  if (!adminKey) throw new Error('FAIRSHARE_R72_ADMIN_KEY is required for application acceptance');
  await runApplicationAcceptance('.env.financial-staging.local', adminKey, { targeted: process.argv.includes('--edge-browser-only'), browserOnly: process.argv.includes('--browser-only') });
}

main().catch(error => { console.error('R7.2 RUNNER BLOCKED: ' + error.message); process.exitCode = 1; });
