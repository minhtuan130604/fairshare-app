import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const envFile = '.env.financial-staging.local';
const ref = 'cjdxcsmhswjywlxgzcwv';
const readEnv = file => Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/).flatMap(line => {
  const match = line.match(/^\s*([^#=]+)\s*=\s*(.*)\s*$/);
  return match ? [[match[1].trim(), match[2].trim().replace(/^['"]|['"]$/g, '')]] : [];
}));
const redact = value => String(value || '').replace(/Bearer\s+\S+/gi, 'Bearer <redacted>').replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '<redacted-token>');
const env = readEnv(envFile);
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
const adminKey = process.env.FAIRSHARE_R72_ADMIN_KEY?.trim();
if (!url || !key || !url.includes(ref + '.supabase.co')) throw new Error('staging project guard failed');
const client = token => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, ...(token ? { global: { headers: { Authorization: 'Bearer ' + token } } } : {}) });
const a = client();
const b = client();
const admin = adminKey ? createClient(url, adminKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }) : null;
const phase = (name, status, detail = '') => console.log(JSON.stringify({ phase: 'edge-runtime', name, status, detail: redact(detail) }));
const expectStatus = async (response, statuses, label) => { if (!statuses.includes(response.status)) throw new Error(label + ' status=' + response.status); return response; };
const invoke = async (name, token, body) => fetch(url + '/functions/v1/' + name, { method: 'POST', headers: { apikey: key, authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const signIn = async (supabase, email, password) => { const result = await supabase.auth.signInWithPassword({ email, password }); if (result.error || !result.data.session || !result.data.user) throw new Error('synthetic authentication failed'); return { id: result.data.user.id, token: result.data.session.access_token }; };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const storageReference = (bucket, path) => url + '/storage/v1/object/authenticated/' + bucket + '/' + path;
const checkStorage = async (supabase, bucket, path, data, contentType) => {
  const upload = await supabase.storage.from(bucket).upload(path, data, { contentType, upsert: false });
  if (upload.error) throw new Error('upload ' + bucket + ': ' + upload.error.message);
  const download = await supabase.storage.from(bucket).download(path);
  if (download.error || !download.data || (await download.data.arrayBuffer()).byteLength !== data.length) throw new Error('read ' + bucket + ' failed');
};
const removeStorage = async (supabase, bucket, paths) => { if (paths.length) { const result = await supabase.storage.from(bucket).remove(paths); if (result.error) throw result.error; } };

const accountA = await signIn(a, process.env.FAIRSHARE_R72_EMAIL_A, process.env.FAIRSHARE_R72_PASSWORD_A);
const accountB = await signIn(b, process.env.FAIRSHARE_R72_EMAIL_B, process.env.FAIRSHARE_R72_PASSWORD_B);
const billId = 'r72-edge-' + randomUUID();
const avatarHash = sha(jpeg);
const qrHash = sha(jpeg);
const avatarPath = accountA.id + '/legacy-bills/' + avatarHash + '.jpg';
const qrPath = accountA.id + '/legacy-staged/' + qrHash + '.jpg';
const avatarRef = 'bill-avatar:' + avatarHash;
const qrRef = 'payment-qr:' + qrHash;
let billRevision;
let billCreated = false;
let blocked = false;
let cleanupFailed = false;
try {
  const data = { id: billId, user_id: accountA.id, title: 'R7.2 edge synthetic', mode: 'SINGLE', currency: 'VND', splitMode: 'ITEMIZED', members: [{ id: 'edge-owner', name: 'Owner', userId: accountA.id, avatar_url: avatarRef, custom_qr_url: qrRef }, { id: 'edge-other', name: 'Other', userId: accountB.id, avatar_url: '', custom_qr_url: '' }], items: [] };
  const saved = await a.rpc('fairshare_mutate_legacy_bill_r22', { p_action: 'save', p_bill_id: billId, p_expected: null, p_request: randomUUID(), p_title: data.title, p_data: data, p_summary: {} });
  if (saved.error || !saved.data?.saveRevisionToken) throw new Error('fixture creation failed ' + (saved.error?.message || ''));
  billRevision = saved.data.saveRevisionToken; billCreated = true;
  phase('edge-fixture', 'CREATED', JSON.stringify({ billId, avatarBucket: 'bill-avatar-archive', avatarPath, qrBucket: 'payment-qr', qrPath }));
  await checkStorage(a, 'bill-avatar-archive', avatarPath, jpeg, 'image/jpeg');
  await checkStorage(a, 'payment-qr', qrPath, jpeg, 'image/jpeg');

  const avatarOwner = await invoke('fairshare-private-avatar', accountA.token, { billId, memberIndex: 0 });
  await expectStatus(avatarOwner, [200], 'avatar owner');
  const avatarResult = await avatarOwner.json();
  if (typeof avatarResult.url !== 'string' || !avatarResult.url.includes('/storage/v1/object/sign/bill-avatar-archive/')) throw new Error('avatar response contract invalid');
  const avatarRead = await fetch(avatarResult.url);
  if (!avatarRead.ok || (await avatarRead.arrayBuffer()).byteLength !== jpeg.length) throw new Error('avatar signed read failed');
  const avatarOther = await invoke('fairshare-private-avatar', accountB.token, { billId, memberIndex: 0 });
  await expectStatus(avatarOther, [404], 'avatar non-owner');
  phase('fairshare-private-avatar', 'PASS', 'upload/read owner authorization and non-owner denial');

  const qrOwner = await invoke('fairshare-private-qr', accountA.token, { billId, memberIndex: 0 });
  await expectStatus(qrOwner, [200], 'qr owner');
  const qrResult = await qrOwner.json();
  if (typeof qrResult.url !== 'string' || !qrResult.url.includes('/storage/v1/object/sign/payment-qr/')) throw new Error('qr response contract invalid');
  const qrRead = await fetch(qrResult.url);
  if (!qrRead.ok || (await qrRead.arrayBuffer()).byteLength !== jpeg.length) throw new Error('qr signed read failed');
  const qrOther = await invoke('fairshare-private-qr', accountB.token, { billId, memberIndex: 0 });
  await expectStatus(qrOther, [404], 'qr non-owner');
  phase('fairshare-private-qr', 'PASS', 'upload/read owner authorization and non-owner denial');

  const paymentInvalidAuth = await invoke('payment-qr', accountB.token, { billId, transferKey: 'invalid', revisionToken: billRevision, reference: storageReference('payment-qr', qrPath) });
  await expectStatus(paymentInvalidAuth, [403], 'payment authorization boundary');
  if (!paymentInvalidAuth.headers.get('cache-control')?.includes('no-store') || !paymentInvalidAuth.headers.get('content-type')?.includes('application/json')) throw new Error('payment denial response contract invalid');
  blocked = true;
  phase('payment-qr', 'BLOCKED', 'valid V2 payment fixture requires Financial V2 flags enabled, which this staging acceptance must preserve as disabled');

  const token = 'a'.repeat(64);
  const publicInvalid = await invoke('public-payment-qr', accountA.token, { billId: 'missing-' + billId, token, fromId: 'edge-owner', toId: 'edge-other' });
  await expectStatus(publicInvalid, [403], 'public invalid token');
  const publicRevoked = await invoke('public-payment-qr', accountA.token, { billId, token, fromId: 'edge-owner', toId: 'edge-other' });
  await expectStatus(publicRevoked, [403], 'public revoked token');
  blocked = true;
  phase('public-payment-qr', 'BLOCKED', 'valid synthetic token requires a V2 payment grant fixture. Invalid and revoked-token denial probes passed');

  const unauthOcr = await fetch(url + '/functions/v1/ocr-receipt', { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ base64Image: 'bad' }) });
  await expectStatus(unauthOcr, [401], 'ocr authentication');
  const invalidOcr = await invoke('ocr-receipt', accountA.token, { base64Image: 'bad', requestId: randomUUID() });
  await expectStatus(invalidOcr, [400], 'ocr validation');
  phase('ocr-receipt', 'PASS', 'authentication and safe invalid-image validation completed without provider call');

  const translateInvalid = await invoke('admin-translate-notification', accountA.token, { sourceLocale: 'vi', targetLocales: ['en'], source: { title: '', description: '' } });
  await expectStatus(translateInvalid, [400, 403], 'translation non-admin validation');
  phase('admin-translate-notification', 'PASS', 'non-admin denial/validation completed without provider or quota reservation');
} finally {
  try {
    if (!admin) { cleanupFailed = true; phase('storage-cleanup-avatar', 'INCOMPLETE', 'admin cleanup credential unavailable'); }
    else {
      await removeStorage(admin, 'bill-avatar-archive', [avatarPath]);
      const removed = await admin.storage.from('bill-avatar-archive').download(avatarPath);
      if (!removed.error || removed.data) { cleanupFailed = true; phase('storage-cleanup-avatar', 'INCOMPLETE', 'avatar object remains after cleanup'); }
      else phase('storage-cleanup-avatar', 'PASS');
    }
  } catch (error) { cleanupFailed = true; phase('storage-cleanup-avatar', 'INCOMPLETE', error.message); }
  try {
    if (!admin) { cleanupFailed = true; phase('storage-cleanup-qr', 'INCOMPLETE', 'admin cleanup credential unavailable'); }
    else {
      await removeStorage(admin, 'payment-qr', [qrPath]);
      const removed = await admin.storage.from('payment-qr').download(qrPath);
      if (!removed.error || removed.data) { cleanupFailed = true; phase('storage-cleanup-qr', 'INCOMPLETE', 'QR object remains after cleanup'); }
      else phase('storage-cleanup-qr', 'PASS');
    }
  } catch (error) { cleanupFailed = true; phase('storage-cleanup-qr', 'INCOMPLETE', error.message); }
  if (billCreated) {
    try {
      const deleted = await a.rpc('fairshare_mutate_legacy_bill_r22', { p_action: 'delete', p_bill_id: billId, p_expected: billRevision, p_request: randomUUID(), p_title: null, p_data: null, p_summary: null });
      if (deleted.error) { cleanupFailed = true; phase('edge-fixture-cleanup', 'INCOMPLETE', deleted.error.message); }
      const readback = await a.from('bills').select('id').eq('id', billId).maybeSingle();
      if (readback.error || readback.data) { cleanupFailed = true; phase('edge-fixture-cleanup', 'INCOMPLETE', 'synthetic bill remains after cleanup'); }
    } catch (error) { cleanupFailed = true; phase('edge-fixture-cleanup', 'INCOMPLETE', error.message); }
  }
  if (!cleanupFailed) phase('edge-fixture-cleanup', 'PASS', 'synthetic storage and bill fixture removal verified');
}
if (blocked) process.exitCode = 2;
if (cleanupFailed) process.exitCode = 1;
