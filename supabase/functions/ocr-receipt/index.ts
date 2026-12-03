import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createOcrHandler } from './handler.ts';
import { DEFAULT_MODEL, makeRecognizer } from './provider.ts';

const url = Deno.env.get('SUPABASE_URL')?.trim();
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim();
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
const groqKey = Deno.env.get('GROQ_API_KEY')?.trim();
const model = Deno.env.get('GROQ_MODEL')?.trim() || DEFAULT_MODEL;

const validConfig = Boolean(url && anonKey && serviceKey && serviceKey !== anonKey &&
  groqKey && /^[\x21-\x7e]+$/.test(groqKey));

// No fallback to anon credentials for backend operations.
const boundedFetch: typeof fetch = (input, init) => fetch(input, {
  ...init,
  signal: AbortSignal.any([
    AbortSignal.timeout(8_000),
    ...(init?.signal ? [init.signal] : []),
  ]),
});
const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: boundedFetch },
};
const authClient = validConfig ? createClient(url!, anonKey!, options) : null;
const adminClient = validConfig ? createClient(url!, serviceKey!, options) : null;
const recognize = validConfig ? makeRecognizer(groqKey!, model) : null;

Deno.serve(createOcrHandler({
  async authenticate(token) {
    if (!authClient || !adminClient || !recognize) throw new Error('OCR_CONFIG_UNAVAILABLE');
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user || data.user.is_anonymous || !data.user.email_confirmed_at) return null;
    return data.user.id;
  },
  async reserve(userId, requestId) {
    if (!adminClient) throw new Error('OCR_CONFIG_UNAVAILABLE');
    const { data, error } = await adminClient.rpc('fairshare_reserve_ocr', {
      p_user_id: userId, p_request_id: requestId,
    }).abortSignal(AbortSignal.timeout(8_000));
    if (error) throw new Error('OCR_RESERVATION_FAILED');
    return data;
  },
  async recognize(image) {
    if (!recognize) throw new Error('OCR_CONFIG_UNAVAILABLE');
    return recognize(image);
  },
  async complete(userId, usageId, success, code) {
    if (!adminClient) throw new Error('OCR_CONFIG_UNAVAILABLE');
    const { data, error } = await adminClient.rpc('fairshare_complete_ocr', {
      p_user_id: userId, p_usage_id: usageId, p_success: success, p_error_code: code,
    }).abortSignal(AbortSignal.timeout(8_000));
    if (error) throw new Error('OCR_COMPLETION_FAILED');
    return data === true;
  },
}));
