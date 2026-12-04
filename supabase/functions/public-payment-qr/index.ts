import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { PAYMENT_QR_BUCKET, PAYMENT_QR_MAX_BYTES, PAYMENT_QR_MIME, paymentQrPath, privatePaymentQrReference } from '../_shared/paymentQrReference.ts';
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const fail = (status: number) => new Response(null, { status, headers });
const short = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return fail(204);
  if (req.method !== 'POST') return fail(405);
  if (Number(req.headers.get('Content-Length') || 0) > 4096) return fail(413);
  const url = Deno.env.get('SUPABASE_URL'); const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !service) return fail(503);
  try {
    const raw = await req.text(); if (raw.length > 4096) return fail(413);
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400);
    const { billId, token, fromId, toId } = body;
    if (!short(billId) || !short(fromId) || !short(toId) || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return fail(400);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const resolve = () => admin.rpc('fairshare_resolve_public_payment_qr', { p_bill_id: billId, p_token: token, p_from_member_id: fromId, p_to_member_id: toId });
    const resolved = await resolve();
    if (resolved.error || typeof resolved.data?.ownerId !== 'string' || typeof resolved.data?.reference !== 'string') return fail(403);
    const { ownerId, reference } = resolved.data;
    const path = paymentQrPath(reference, ownerId); if (!path) return fail(403);
    const bucket = admin.storage.from(PAYMENT_QR_BUCKET);
    if (privatePaymentQrReference(bucket.getPublicUrl(path).data.publicUrl) !== reference) return fail(403);
    const { data: blob, error } = await bucket.download(path);
    const mime = path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.png') ? 'image/png' : 'image/webp';
    if (error || !blob || !blob.size || blob.size > PAYMENT_QR_MAX_BYTES || blob.type !== mime || !(PAYMENT_QR_MIME as readonly string[]).includes(blob.type)) return fail(404);
    // Recheck capability and current reference after the storage read.
    const final = await resolve();
    if (final.error || final.data?.ownerId !== ownerId || final.data?.reference !== reference) return fail(403);
    return new Response(blob, { status: 200, headers: { ...headers, 'Content-Type': 'application/octet-stream' } });
  } catch { return fail(400); }
});
