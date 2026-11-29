/**
 * P0.6-F6A — avatar staging only. No bill/profile/payment writes.
 * Run in Vite development mode with the bill-owning account logged in.
 * A storage custodian is not asserted to own the depicted avatar.
 */
import { supabase } from '../lib/supabase';

const BUCKET = 'bill-avatar-archive';
const MAX_BYTES = 2 * 1024 * 1024;
const JPEG_PREFIX = /^data:image\/jpeg;base64,/i;

type BillRecord = { id: string; user_id: string; data: unknown };
type Reference = { billId: string; memberIndex: number };
type AssetRecord = { hash: string; bytes: Uint8Array; references: Reference[] };
type Report = { owner: string; scannedBills: number; avatarReferences: number; assets: AssetRecord[] };

function decodeJpeg(input: string): Uint8Array {
  if (!JPEG_PREFIX.test(input)) throw new Error('Unsupported embedded avatar MIME (JPEG required)');
  const encoded = input.slice(input.indexOf(',') + 1);
  if (encoded.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) throw new Error('Avatar exceeds 2 MB');
  const binary = atob(encoded);
  if (binary.length < 3 || binary.length > MAX_BYTES) throw new Error('Invalid avatar bytes');
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error('Invalid JPEG signature');
  }
  return bytes;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function inventory(): Promise<Report> {
  if (!supabase) throw new Error('Supabase not configured');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user?.id) throw new Error('Log in with the bill-owning account');
  const owner = user.id;
  const bills: BillRecord[] = [];
  for (let from = 0; ; from += 100) {
    const { data, error } = await supabase.from('bills')
      .select('id,user_id,data').eq('user_id', owner).order('id')
      .range(from, from + 99);
    if (error) throw error;
    const page = (data ?? []) as BillRecord[];
    bills.push(...page);
    if (page.length < 100) break;
  }
  const byHash = new Map<string, AssetRecord>();
  let avatarReferences = 0;
  for (const bill of bills) {
    if (bill.user_id !== owner) throw new Error('Unexpected non-owned bill');
    const doc = bill.data && typeof bill.data === 'object' && !Array.isArray(bill.data)
      ? bill.data as Record<string, unknown> : {};
    const members = Array.isArray(doc.members) ? doc.members : [];
    for (let memberIndex = 0; memberIndex < members.length; memberIndex++) {
      const member = members[memberIndex];
      if (!member || typeof member !== 'object' || Array.isArray(member)) continue;
      const uri = (member as Record<string, unknown>).avatar_url;
      if (typeof uri !== 'string' || !uri.startsWith('data:')) continue;
      const bytes = decodeJpeg(uri);
      const hash = await sha256(bytes);
      const item = byHash.get(hash) ?? { hash, bytes, references: [] };
      item.references.push({ billId: bill.id, memberIndex });
      byHash.set(hash, item);
      avatarReferences++;
    }
  }
  return { owner, scannedBills: bills.length, avatarReferences, assets: [...byHash.values()] };
}

function summary(report: Report): void {
  console.table([{ scannedBills: report.scannedBills, avatarReferences: report.avatarReferences,
    uniqueAvatarFiles: report.assets.length,
    uploadKB: +(report.assets.reduce((n, a) => n + a.bytes.length, 0) / 1024).toFixed(2) }]);
  console.info('P0.6-F6: This step does not modify bills, profiles, or payment records.');
}

/** Only reads data and prints aggregate counts. */
export async function previewLegacyAvatars(): Promise<void> {
  summary(await inventory());
}

/** Upload each distinct JPEG under the logged-in bill owner's archival namespace. */
export async function stageLegacyAvatars(): Promise<void> {
  if (!import.meta.env.DEV) throw new Error('Development mode only');
  if (!supabase) throw new Error('Supabase not configured');
  const report = await inventory();
  summary(report);
  if (!report.avatarReferences) {
    console.info('No embedded avatar images found for this account; nothing to upload.');
    return;
  }
  const manifest: {
    version: string;
    bucket: string;
    storageCustodianId: string;
    files: { sha256: string; path: string; bytes: number; references: Reference[] }[];
  } = { version: 'p06-avatar-stage-v1', bucket: BUCKET, storageCustodianId: report.owner, files: [] };
  for (const item of report.assets) {
    // Owner namespace marks archival bill custody, NOT identity of depicted member.
    const path = `${report.owner}/legacy-bills/${item.hash}.jpg`;
    const uploadBytes = new Uint8Array(item.bytes.byteLength);
    uploadBytes.set(item.bytes);
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(
      path, new Blob([uploadBytes.buffer], { type: 'image/jpeg' }),
      { contentType: 'image/jpeg', upsert: false }
    );
    if (uploadError && !/already exists|duplicate|409/i.test(uploadError.message)) {
      throw new Error(`Upload failed for hash ${item.hash.slice(0, 12)}: ${uploadError.message}`);
    }
    const { data, error: downloadError } = await supabase.storage.from(BUCKET).download(path);
    if (downloadError || !data) throw new Error(`Verification download failed for ${item.hash.slice(0, 12)}`);
    const verifiedHash = await sha256(new Uint8Array(await data.arrayBuffer()));
    if (verifiedHash !== item.hash) throw new Error(`Checksum mismatch for ${item.hash.slice(0, 12)}`);
    manifest.files.push({ sha256: item.hash, path, bytes: item.bytes.length, references: item.references });
  }
  const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = `fairshare-p06-avatars-staged-${report.owner.slice(0, 8)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
  console.info(`Verified ${manifest.files.length} private avatar object(s); manifest downloaded. Bills unchanged.`);
}
