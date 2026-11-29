/**
 * P0.6 staging only — intentionally does NOT change bill JSON, profiles, or payment status.
 * Run in Vite development browser console:
 *   const p = await import('/src/tools/p06QrStage.ts'); await p.previewLegacyQr();
 *   await p.stageLegacyQr(); // explicit second action, uploads to private payment-qr
 *
 * This is a one-account-at-a-time operator utility, NOT a production UI feature.
 */
import { supabase } from '../lib/supabase';

const BUCKET = 'payment-qr';
const MAX_BYTES = 2 * 1024 * 1024;
const MIME = 'image/jpeg';
const PREFIX = /^data:image\/jpeg;base64,/i;

type BillRecord = { id: string; user_id: string; data: unknown };
type AssetRecord = { hash: string; bytes: Uint8Array; references: { billId: string; memberIndex: number }[] };
type Report = { owner: string; scannedBills: number; qrReferences: number; uniqueImages: number; totalBytes: number; assets: AssetRecord[] };

function decodeJpeg(input: string): Uint8Array {
  if (!PREFIX.test(input)) throw new Error('Unexpected image MIME (only JPEG allowed)');
  const encoded = input.slice(input.indexOf(',') + 1);
  if (encoded.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) throw new Error('QR exceeds 2MB');
  const binary = atob(encoded);
  if (!binary.length || binary.length > MAX_BYTES) throw new Error('Invalid QR size');
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error('JPEG data URI has invalid file signature');
  }
  return bytes;
}

async function hashBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function getOwner(): Promise<string> {
  if (!supabase) throw new Error('Supabase not configured');
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user?.id) throw new Error('Log in as the bill owner before staging.');
  return user.id;
}

async function inventory(): Promise<Report> {
  if (!supabase) throw new Error('Supabase not configured');
  const owner = await getOwner();
  // Paged reads; owner filter and RLS enforce current-user scope.
  const bills: BillRecord[] = [];
  for (let from = 0; ; from += 100) {
    const { data, error } = await supabase.from('bills')
      .select('id,user_id,data').eq('user_id', owner).order('id')
      .range(from, from + 99);
    if (error) throw error;
    const page = (data || []) as BillRecord[];
    bills.push(...page);
    if (page.length < 100) break;
  }
  const map = new Map<string, AssetRecord>();
  let qrReferences = 0;
  for (const bill of bills) {
    if (bill.user_id !== owner) throw new Error('Unexpected non-owner bill');
    const doc = bill.data && typeof bill.data === 'object' ? bill.data as Record<string, unknown> : {};
    const members = Array.isArray(doc.members) ? doc.members : [];
    for (let memberIndex = 0; memberIndex < members.length; memberIndex++) {
      const member = members[memberIndex];
      if (!member || typeof member !== 'object') continue;
      const uri = (member as Record<string, unknown>).custom_qr_url;
      if (typeof uri !== 'string' || !uri.startsWith('data:')) continue;
      // Fail closed rather than skipping unknown embedded formats.
      const bytes = decodeJpeg(uri);
      const hash = await hashBytes(bytes);
      const item = map.get(hash) ?? { hash, bytes, references: [] };
      item.references.push({ billId: bill.id, memberIndex });
      map.set(hash, item);
      qrReferences++;
    }
  }
  const assets = [...map.values()];
  return { owner, scannedBills: bills.length, qrReferences, uniqueImages: assets.length,
    totalBytes: assets.reduce((n, a) => n + a.bytes.length, 0), assets };
}

function printSummary(r: Report): void {
  console.table([{ scannedBills: r.scannedBills, qrReferences: r.qrReferences,
    uniqueQrFiles: r.uniqueImages, uploadKB: +(r.totalBytes / 1024).toFixed(2) }]);
  console.info('P0.6 staging: No bill/profile/payment data has been changed.');
}

/** Read-only scan; never prints image bytes or personal information. */
export async function previewLegacyQr(): Promise<void> {
  printSummary(await inventory());
}

/**
 * Upload verified distinct JPEGs under the logged-in bill owner's UID.
 * This owner is the *storage custodian*, NOT an inferred recipient/payee.
 * Does not write any URLs or paths into bills: viewers still use old QR until later phase.
 */
export async function stageLegacyQr(): Promise<void> {
  if (!supabase) throw new Error('Supabase not configured');
  if (!import.meta.env.DEV) throw new Error('Staging only allowed in Vite development mode');
  const report = await inventory();
  printSummary(report);
  const manifest: {
    version: string; storageCustodianId: string; bucket: string;
    files: { sha256: string; path: string; bytes: number; references: { billId: string; memberIndex: number }[] }[];
  } = { version: 'p06-stage-v1', storageCustodianId: report.owner, bucket: BUCKET, files: [] };

  for (const asset of report.assets) {
    // Never use upsert; no DELETE/UPDATE permission required.
    const path = `${report.owner}/legacy-staged/${asset.hash}.jpg`;
    const bytes = new Uint8Array(asset.bytes.byteLength);
    bytes.set(asset.bytes);
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(
      path, new Blob([bytes.buffer], { type: MIME }), { upsert: false, contentType: MIME }
    );
    if (uploadError && !/already exists|duplicate|409/i.test(uploadError.message)) {
      throw new Error(`Storage upload failed (${asset.hash.slice(0, 12)}): ${uploadError.message}`);
    }
    // Download as owner under SELECT policy and compare raw content before recording success.
    const { data: downloaded, error: downloadError } = await supabase.storage.from(BUCKET).download(path);
    if (downloadError || !downloaded) throw new Error(`Could not verify uploaded object ${asset.hash.slice(0, 12)}`);
    const verify = await hashBytes(new Uint8Array(await downloaded.arrayBuffer()));
    if (verify !== asset.hash) throw new Error(`Storage checksum mismatch ${asset.hash.slice(0, 12)}`);
    manifest.files.push({ sha256: asset.hash, path, bytes: asset.bytes.length, references: asset.references });
  }
  // Download a manifest with no image data, no access tokens, and no signed URLs.
  const json = JSON.stringify(manifest, null, 2);
  const downloadUrl = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = downloadUrl;
  anchor.download = `fairshare-p06-qr-staged-${report.owner.slice(0, 8)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000);
  console.info(`Verified ${manifest.files.length} private QR object(s). Manifest downloaded. Bills unchanged.`);
}
