import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createTranslationHandler } from './handler.ts';
import { makeTranslator } from './provider.ts';

const url = Deno.env.get('SUPABASE_URL')?.trim();
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim();
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
const groqKey = Deno.env.get('GROQ_API_KEY')?.trim();
const model = Deno.env.get('GROQ_TRANSLATION_MODEL')?.trim();
const valid = Boolean(url && anonKey && serviceKey && serviceKey !== anonKey && groqKey && /^[\x21-\x7e]+$/.test(groqKey) && model);
const boundedFetch: typeof fetch = (input, init) => fetch(input, {
  ...init, signal: AbortSignal.any([AbortSignal.timeout(8_000), ...(init?.signal ? [init.signal] : [])]),
});
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: boundedFetch } };
const authClient = valid ? createClient(url!, anonKey!, options) : null;
const serviceClient = valid ? createClient(url!, serviceKey!, options) : null;
const translate = valid ? makeTranslator(groqKey!, model!) : null;
Deno.serve(createTranslationHandler({
  async authenticate(token) {
    if (!authClient) throw new Error('CONFIG_UNAVAILABLE');
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user || data.user.is_anonymous || !data.user.email_confirmed_at) return null;
    return data.user.id;
  },
  async reserve(userId) {
    if (!serviceClient) throw new Error('CONFIG_UNAVAILABLE');
    const { data, error } = await serviceClient.rpc('fairshare_reserve_admin_translation', { p_user_id: userId }).abortSignal(AbortSignal.timeout(8_000));
    if (error) throw new Error('QUOTA_UNAVAILABLE');
    return data;
  },
  async translate(input) {
    if (!translate) throw new Error('CONFIG_UNAVAILABLE');
    return translate(input);
  },
}));
