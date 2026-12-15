
import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET = 'payment-qr';
const EXPIRES_IN = 60;
const MAX_BYTES = 2 * 1024 * 1024;

const LEGACY_JPEG =
  /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/i;

// Format sẽ dùng sau migration:
// payment-qr:<64-character-sha256>
const PRIVATE_REFERENCE =
  /^payment-qr:([a-f0-9]{64})$/;

const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(
  status: number,
  payload: Record<string, unknown>
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers,
  });
}

async function hashBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);

  const digest = await crypto.subtle.digest(
    'SHA-256',
    copy.buffer
  );

  return Array.from(
    new Uint8Array(digest),
    b => b.toString(16).padStart(2, '0')
  ).join('');
}

async function legacyHash(
  value: string
): Promise<string | null> {
  const match = LEGACY_JPEG.exec(value);

  if (!match) return null;

  if (
    match[1].length >
    Math.ceil(MAX_BYTES / 3) * 4 + 8
  ) {
    return null;
  }

  let bytes: Uint8Array;

  try {
    bytes = Uint8Array.from(
      atob(match[1]),
      char => char.charCodeAt(0)
    );
  } catch {
    return null;
  }

  if (
    bytes.length < 3 ||
    bytes.length > MAX_BYTES ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[2] !== 0xff
  ) {
    return null;
  }

  return hashBytes(bytes);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers,
    });
  }

  if (req.method !== 'POST') {
    return json(405, {
      error: 'method_not_allowed',
    });
  }

  const bearer =
    req.headers.get('authorization') ?? '';

  if (!/^Bearer\s+\S+$/i.test(bearer)) {
    return json(401, {
      error: 'authentication_required',
    });
  }

  const token = bearer
    .replace(/^Bearer\s+/i, '')
    .trim();

  const supabaseUrl = Deno.env.get('SUPABASE_URL');

  const publicKey =
    Deno.env.get('SUPABASE_ANON_KEY') ??
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY');

  const serviceKey =
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !publicKey || !serviceKey) {
    return json(503, {
      error: 'server_not_configured',
    });
  }

  try {
    const body = await req.json();

    const billId = body?.billId;
    const memberIndex = body?.memberIndex;

    if (
      typeof billId !== 'string' ||
      billId.length < 1 ||
      billId.length > 128 ||
      !Number.isSafeInteger(memberIndex) ||
      memberIndex < 0 ||
      memberIndex > 1000
    ) {
      return json(400, {
        error: 'invalid_request',
      });
    }

    // 1. Xac thuc nguoi dung.
    const authClient = createClient(
      supabaseUrl,
      publicKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

    const {
      data: authData,
      error: authError,
    } = await authClient.auth.getUser(token);

    const viewerId = authData.user?.id;

    if (authError || !viewerId) {
      return json(401, {
        error: 'authentication_required',
      });
    }

    // 2. Client quyen cao chi o backend.
    const admin = createClient(
      supabaseUrl,
      serviceKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

    const {
      data: bill,
      error: billError,
    } = await admin
      .from('bills')
      .select('id,user_id,data')
      .eq('id', billId)
      .maybeSingle();

    if (billError) {
      return json(500, {
        error: 'bill_lookup_failed',
      });
    }

    if (!bill) {
      return json(404, {
        error: 'not_found',
      });
    }

    // 3. Kiem tra quyen xem hoa don.
    // bill_shares hien tai khong co cot status.
    if (bill.user_id !== viewerId) {
      const {
        data: share,
        error: shareError,
      } = await admin
        .from('bill_shares')
        .select('id')
        .eq('bill_id', billId)
        .eq('receiver_id', viewerId)
        .limit(1)
        .maybeSingle();

      if (shareError) {
        return json(500, {
          error: 'share_lookup_failed',
        });
      }

      if (!share) {
        return json(404, {
          error: 'not_found',
        });
      }
    }

    // 4. Lay dung member trong hoa don.
    const doc =
      bill.data &&
      typeof bill.data === 'object' &&
      !Array.isArray(bill.data)
        ? bill.data as Record<string, unknown>
        : {};

    const members = doc.members;

    if (
      !Array.isArray(members) ||
      memberIndex >= members.length
    ) {
      return json(404, {
        error: 'qr_not_found',
      });
    }

    const member = members[memberIndex];

    if (
      !member ||
      typeof member !== 'object' ||
      Array.isArray(member)
    ) {
      return json(404, {
        error: 'qr_not_found',
      });
    }

    const qr = (
      member as Record<string, unknown>
    ).custom_qr_url;

    if (typeof qr !== 'string') {
      return json(404, {
        error: 'qr_not_found',
      });
    }

    let hash: string | null = null;

    // 5A. QR moi: lay hash tu reference.
    const privateMatch = PRIVATE_REFERENCE.exec(qr);

    if (privateMatch) {
      hash = privateMatch[1];
    } else {
      // 5B. QR cu: tinh hash tu JPEG Base64.
      hash = await legacyHash(qr);
    }

    if (!hash) {
      return json(404, {
        error: 'qr_not_found',
      });
    }

    // 6. Server tu xay dung path tu owner va hash.
    // Khong nhan storage path tu request.
    const storagePath =
      `${bill.user_id}/legacy-staged/${hash}.jpg`;

    // 7. Cap URL ngan han sau khi kiem tra quyen.
    const {
      data: signed,
      error: signError,
    } = await admin.storage
      .from(BUCKET)
      .createSignedUrl(
        storagePath,
        EXPIRES_IN
      );

    if (signError || !signed?.signedUrl) {
      return json(404, {
        error: 'qr_unavailable',
      });
    }

    return json(200, {
      url: signed.signedUrl,
      expiresIn: EXPIRES_IN,
    });

  } catch (error) {
    console.error(
      '[fairshare-private-qr]',
      error instanceof Error ? error.name : 'unknown'
    );

    return json(400, {
      error: 'invalid_request',
    });
  }
});
