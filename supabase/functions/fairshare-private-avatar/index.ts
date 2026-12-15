
import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET = 'bill-avatar-archive';
const MAX_BYTES = 2 * 1024 * 1024;
const URL_LIFETIME = 120;

const LEGACY_JPEG =
  /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/i;

const PRIVATE_REFERENCE =
  /^bill-avatar:([a-f0-9]{64})$/;

const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(
  status: number,
  body: Record<string, unknown>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers,
  });
}

async function sha256(bytes: Uint8Array): Promise<string> {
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

async function getLegacyHash(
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

  return sha256(bytes);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers,
    });
  }

  if (req.method !== 'POST') {
    return reply(405, {
      error: 'method_not_allowed',
    });
  }

  const authorization =
    req.headers.get('authorization') ?? '';

  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return reply(401, {
      error: 'authentication_required',
    });
  }

  const token = authorization
    .replace(/^Bearer\s+/i, '')
    .trim();

  const supabaseUrl = Deno.env.get('SUPABASE_URL');

  const publicKey =
    Deno.env.get('SUPABASE_ANON_KEY') ??
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY');

  const serviceKey =
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !publicKey || !serviceKey) {
    return reply(503, {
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
      return reply(400, {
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

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token);

    const viewerId = authData.user?.id;

    if (authError || !viewerId) {
      return reply(401, {
        error: 'authentication_required',
      });
    }

    // 2. Service role chi duoc dung trong backend.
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

    const { data: bill, error: billError } =
      await admin
        .from('bills')
        .select('id,user_id,data')
        .eq('id', billId)
        .maybeSingle();

    if (billError) {
      return reply(500, {
        error: 'bill_lookup_failed',
      });
    }

    if (!bill) {
      return reply(404, {
        error: 'not_found',
      });
    }

    // 3. Chi cho chu bill hoac nguoi co bill share.
    if (bill.user_id !== viewerId) {
      const { data: share, error: shareError } =
        await admin
          .from('bill_shares')
          .select('id')
          .eq('bill_id', billId)
          .eq('receiver_id', viewerId)
          .limit(1)
          .maybeSingle();

      if (shareError) {
        return reply(500, {
          error: 'share_lookup_failed',
        });
      }

      if (!share) {
        return reply(404, {
          error: 'not_found',
        });
      }
    }

    // 4. Lay avatar tu thanh vien trong bill.
    const documentData =
      bill.data &&
      typeof bill.data === 'object' &&
      !Array.isArray(bill.data)
        ? bill.data as Record<string, unknown>
        : {};

    const members = documentData.members;

    if (
      !Array.isArray(members) ||
      memberIndex >= members.length
    ) {
      return reply(404, {
        error: 'avatar_not_found',
      });
    }

    const member = members[memberIndex];

    if (
      !member ||
      typeof member !== 'object' ||
      Array.isArray(member)
    ) {
      return reply(404, {
        error: 'avatar_not_found',
      });
    }

    const avatar = (
      member as Record<string, unknown>
    ).avatar_url;

    if (typeof avatar !== 'string') {
      return reply(404, {
        error: 'avatar_not_found',
      });
    }

    // 5. Ho tro ca Base64 cu va reference moi.
    const privateMatch =
      PRIVATE_REFERENCE.exec(avatar);

    const hash = privateMatch
      ? privateMatch[1]
      : await getLegacyHash(avatar);

    if (!hash) {
      return reply(404, {
        error: 'avatar_not_found',
      });
    }

    // 6. Storage custodian = bill owner.
    // Khong suy ra danh tinh nguoi trong avatar.
    const storagePath =
      `${bill.user_id}/legacy-bills/${hash}.jpg`;

    // 7. Cap signed URL ngan han.
    const { data: signed, error: signError } =
      await admin.storage
        .from(BUCKET)
        .createSignedUrl(
          storagePath,
          URL_LIFETIME
        );

    if (signError || !signed?.signedUrl) {
      return reply(404, {
        error: 'archived_avatar_unavailable',
      });
    }

    return reply(200, {
      url: signed.signedUrl,
      expiresIn: URL_LIFETIME,
    });

  } catch (error) {
    console.error(
      '[fairshare-private-avatar]',
      error instanceof Error ? error.name : 'unknown'
    );

    return reply(400, {
      error: 'invalid_request',
    });
  }
});
