import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { PAYMENT_QR_BUCKET, PAYMENT_QR_MAX_BYTES, PAYMENT_QR_MIME, paymentQrPath, privatePaymentQrReference } from '../_shared/paymentQrReference.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const fail = (status: number) => new Response(JSON.stringify({ error: 'QR_UNAVAILABLE' }), {
  status, headers: { ...cors, 'Content-Type': 'application/json' },
});
const url = Deno.env.get('SUPABASE_URL');
const anon = Deno.env.get('SUPABASE_ANON_KEY');
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const shortText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return fail(405);
  if (!url || !anon || !service) return fail(503);
  const authorization = req.headers.get('Authorization') ?? '';
  const token = /^Bearer ([^\s]+)$/i.exec(authorization)?.[1];
  if (!token || token.length > 16384) return fail(401);
  if (Number(req.headers.get('Content-Length') || 0) > 4096) return fail(413);
  try {
    const userClient = createClient(url, anon, {
      ...options, global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: auth, error: authError } = await userClient.auth.getUser(token);
    if (authError || !auth.user) return fail(401);
    const raw = await req.text();
    if (raw.length > 4096) return fail(413);
    let body;
    try { body = JSON.parse(raw); } catch { return fail(400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400);
    const { billId, transferKey, revisionToken, reference } = body;
    if (!shortText(billId, 256) || !shortText(transferKey, 1024) || !shortText(reference, 1024)) return fail(400);

    // Resolve the actual receiver from authoritative server-side ledger data.
    // The presence of a revision token selects V2 permanently. It never falls
    // back to the legacy path when a V2 request fails.
    let row: Record<string, unknown> | undefined;
    if (revisionToken !== undefined) {
      if (typeof revisionToken !== 'string' || !uuid.test(revisionToken)) return fail(400);
      const ledger = await userClient.rpc('fairshare_get_payment_ledger_v2', { p_bill_id: billId });
      if (ledger.error || !ledger.data || ledger.data.revisionToken !== revisionToken ||
          ledger.data.currency !== 'RUB' || !Array.isArray(ledger.data.transfers)) return fail(403);
      row = ledger.data.transfers.find((t: Record<string, unknown>) => t.key === transferKey);
      if (!row || row.payerUserId !== auth.user.id || typeof row.receiverUserId !== 'string' ||
          row.receiverUserId === auth.user.id || row.locked !== false ||
          row.authorizationReady !== true || !['pending', 'reported'].includes(row.status)) return fail(403);
    } else {
      const ledger = await userClient.rpc('fairshare_get_payment_ledger', { p_bill_id: billId });
      if (ledger.error || !Array.isArray(ledger.data)) return fail(403);
      row = ledger.data.find((t: Record<string, unknown>) => t.key === transferKey);
      if (!row || row.payerUserId !== auth.user.id || typeof row.receiverUserId !== 'string' ||
          row.receiverUserId === auth.user.id) return fail(403);
    }
    const path = paymentQrPath(reference, row.receiverUserId);
    if (!path) return fail(403);

    // Each RPC independently verifies bill access, the exact transfer parties,
    // and current payment permission. The legacy branch is explicit and only
    // used for legacy requests.
    const details = revisionToken
      ? await userClient.rpc('fairshare_get_payment_details_v2', {
        p_bill_id: billId, p_transfer_key: transferKey, p_revision_token: revisionToken,
      })
      : await userClient.rpc('fairshare_get_payment_details', {
        p_bill_id: billId, p_transfer_key: transferKey,
      });
    if (details.error || details.data?.russia_qr_url !== reference) return fail(403);

    const admin = createClient(url, service, options);

    // Prevent versioned bills from downgrading to Legacy.
    // The Legacy RPCs have already checked actor and permission.
    if (revisionToken === undefined) {
      const storedBill = await admin.from('bills')
        .select('data, save_revision_token')
        .eq('id', billId)
        .maybeSingle();

      const billData = storedBill.data?.data;

      if (storedBill.error || !storedBill.data ||
          !billData || typeof billData !== 'object' ||
          Array.isArray(billData) ||
          billData.currency !== 'RUB' ||
          storedBill.data.save_revision_token !== null ||
          Object.prototype.hasOwnProperty.call(
            billData, 'calculationVersion'
          )) return fail(403);
    }
    const bucket = admin.storage.from(PAYMENT_QR_BUCKET);
    if (privatePaymentQrReference(bucket.getPublicUrl(path).data.publicUrl) !== reference) return fail(403);
    const { data: blob, error } = await bucket.download(path);
    const mime = path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.png') ? 'image/png' : 'image/webp';
    if (error || !blob || !blob.size || blob.size > PAYMENT_QR_MAX_BYTES ||
        blob.type !== mime || !(PAYMENT_QR_MIME as readonly string[]).includes(blob.type)) return fail(404);
    // No signed URL is issued. Octet-stream is parsed as Blob by functions-js.
    return new Response(blob, { status: 200, headers: { ...cors, 'Content-Type': 'application/octet-stream' } });
  } catch { return fail(503); }
});
