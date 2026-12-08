import { BodyLimitError, readBoundedJson, UUID_RE } from '../ocr-receipt/requestValidation.ts';

export const LOCALES = ['vi', 'en', 'ru', 'zh'] as const;
export type Locale = typeof LOCALES[number];
export type Translation = { title: string; description: string };
export type TranslationRequest = { sourceLocale: Locale; targetLocales: Locale[]; source: Translation };
export type Drafts = Partial<Record<Locale, Translation>>;
export type FailureCode = 'PROVIDER_UNAVAILABLE' | 'PROVIDER_RATE_LIMIT' | 'PROVIDER_TIMEOUT' | 'INVALID_AI_RESPONSE';
export class TranslationFailure extends Error {
  readonly code: FailureCode;
  constructor(code: FailureCode) { super(code); this.code = code; }
}
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const locale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALES as readonly string[]).includes(v);
const exact = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  // PostgreSQL JSON rejects NUL and unpaired surrogates. Count Unicode code points, not UTF-16 units.
  if (!trimmed || /[\u0000\uD800-\uDFFF]/u.test(trimmed) || Array.from(trimmed).length > max) return null;
  return trimmed;
}
export function validateTranslation(v: unknown): Translation | null {
  if (!record(v) || !exact(v, ['title', 'description'])) return null;
  const title = cleanText(v.title, 200), description = cleanText(v.description, 4000);
  return title && description ? { title, description } : null;
}
export function validateRequest(v: unknown): TranslationRequest | null {
  if (!record(v) || !exact(v, ['sourceLocale', 'targetLocales', 'source']) || !locale(v.sourceLocale) ||
      !Array.isArray(v.targetLocales) || v.targetLocales.length < 1 || v.targetLocales.length > 3 ||
      !v.targetLocales.every(locale) || v.targetLocales.includes(v.sourceLocale) ||
      new Set(v.targetLocales).size !== v.targetLocales.length) return null;
  const source = validateTranslation(v.source);
  return source ? { sourceLocale: v.sourceLocale, targetLocales: v.targetLocales, source } : null;
}
export function validateDrafts(v: unknown, targets: Locale[]): Drafts | null {
  if (!record(v) || !exact(v, targets)) return null;
  const result: Drafts = {};
  for (const target of targets) {
    const draft = validateTranslation(v[target]);
    if (!draft) return null;
    result[target] = draft;
  }
  return result;
}
export interface Dependencies {
  authenticate(token: string): Promise<string | null>;
  reserve(userId: string): Promise<unknown>;
  translate(request: TranslationRequest): Promise<unknown>;
}
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store', 'Content-Type': 'application/json',
};
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers });
const error = (code: string, status: number) => json({ error: code }, status);
const providerStatuses: Record<FailureCode, number> = { PROVIDER_UNAVAILABLE: 503, PROVIDER_RATE_LIMIT: 429, PROVIDER_TIMEOUT: 504, INVALID_AI_RESPONSE: 422 };
export function createTranslationHandler(deps: Dependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return error('METHOD_NOT_ALLOWED', 405);
    const token = req.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token || token.length > 8192) return error('UNAUTHORIZED', 401);
    let userId: string | null;
    try { userId = await deps.authenticate(token); } catch { return error('AUTH_UNAVAILABLE', 503); }
    if (!userId || !UUID_RE.test(userId)) return error('UNAUTHORIZED', 401);
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return error('INVALID_REQUEST', 415);
    let input: TranslationRequest | null;
    try { input = validateRequest(await readBoundedJson(req, 32 * 1024, AbortSignal.timeout(10_000))); }
    catch (cause) { return cause instanceof BodyLimitError ? error('PAYLOAD_TOO_LARGE', 413) : error('INVALID_REQUEST', 400); }
    if (!input) return error('INVALID_REQUEST', 400);
    let reservation: unknown;
    try { reservation = await deps.reserve(userId); } catch { return error('QUOTA_UNAVAILABLE', 503); }
    if (reservation === 'forbidden') return error('FORBIDDEN', 403);
    if (reservation === 'rate_limited') return error('RATE_LIMIT_EXCEEDED', 429);
    if (reservation !== 'allowed') return error('QUOTA_UNAVAILABLE', 503);
    try {
      const drafts = validateDrafts(await deps.translate(input), input.targetLocales);
      return drafts ? json({ drafts }, 200) : error('INVALID_AI_RESPONSE', 422);
    } catch (cause) {
      return cause instanceof TranslationFailure ? error(cause.code, providerStatuses[cause.code]) : error('PROVIDER_UNAVAILABLE', 503);
    }
  };
}
