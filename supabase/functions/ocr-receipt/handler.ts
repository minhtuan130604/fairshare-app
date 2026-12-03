import { isRecord, validateReceipt } from './receiptValidation.ts';
import { BodyLimitError, MAX_BODY_BYTES, UUID_RE, readBoundedJson, validJpegBase64 } from './requestValidation.ts';

export type FailureCode = 'PROVIDER_UNAVAILABLE' | 'PROVIDER_RATE_LIMIT' | 'PROVIDER_TIMEOUT' | 'INVALID_AI_RESPONSE' | 'INTERNAL_ERROR';
export class OcrFailure extends Error {
  readonly code: FailureCode;
  constructor(code: FailureCode) { super(code); this.code = code; }
}
export interface OcrDependencies {
  authenticate(token: string): Promise<string | null>;
  reserve(userId: string, requestId: string): Promise<unknown>;
  recognize(image: string): Promise<unknown>;
  complete(userId: string, usageId: string, success: boolean, code: FailureCode | null): Promise<boolean>;
}
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
};
function json(value: unknown, status: number): Response {
  return new Response(JSON.stringify(value), { status, headers });
}
const error = (code: string, status: number) => json({ error: code }, status);
const failureStatus = { PROVIDER_UNAVAILABLE: 503, PROVIDER_RATE_LIMIT: 429, PROVIDER_TIMEOUT: 504, INVALID_AI_RESPONSE: 422, INTERNAL_ERROR: 500 } as const;

export function createOcrHandler(dependencies: OcrDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return error('METHOD_NOT_ALLOWED', 405);
    const token = req.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token || token.length > 8192) return error('UNAUTHORIZED', 401);
    let userId: string | null;
    try { userId = await dependencies.authenticate(token); }
    catch { return error('OCR_SERVICE_UNAVAILABLE', 503); }
    if (!userId || !UUID_RE.test(userId)) return error('UNAUTHORIZED', 401);
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return error('INVALID_REQUEST', 415);
    }
    let body: unknown;
    try { body = await readBoundedJson(req, MAX_BODY_BYTES, AbortSignal.timeout(10_000)); }
    catch (cause) {
      return cause instanceof BodyLimitError ? error('PAYLOAD_TOO_LARGE', 413) : error('INVALID_REQUEST', 400);
    }
    if (!isRecord(body) || !validJpegBase64(body.base64Image)) return error('INVALID_IMAGE', 400);
    // Accept old frontend payloads, generating a server ID if absent.
    const requestId = body.requestId === undefined ? crypto.randomUUID() : body.requestId;
    if (typeof requestId !== 'string' || !UUID_RE.test(requestId)) return error('INVALID_REQUEST', 400);
    let reservation: unknown;
    try { reservation = await dependencies.reserve(userId, requestId); }
    catch { return error('OCR_USAGE_CHECK_FAILED', 503); }
    if (!isRecord(reservation)) return error('OCR_USAGE_CHECK_FAILED', 503);
    if (reservation.allowed === false) {
      const code = reservation.code;
      if (code === 'RATE_LIMIT_EXCEEDED' || code === 'GLOBAL_RATE_LIMIT' || code === 'CONCURRENT_REQUEST_BLOCKED' || code === 'DUPLICATE_REQUEST') {
        return error(code, 429);
      }
      return error('OCR_USAGE_CHECK_FAILED', 503);
    }
    if (reservation.allowed !== true || typeof reservation.usageId !== 'string' || !UUID_RE.test(reservation.usageId)) {
      return error('OCR_USAGE_CHECK_FAILED', 503);
    }
    const usageId = reservation.usageId;
    let receipt: ReturnType<typeof validateReceipt> = null;
    let failure: FailureCode | null = null;
    try {
      receipt = validateReceipt(await dependencies.recognize(body.base64Image));
      if (!receipt) failure = 'INVALID_AI_RESPONSE';
    } catch (cause) {
      failure = cause instanceof OcrFailure ? cause.code : 'INTERNAL_ERROR';
    }
    try {
      if (!await dependencies.complete(userId, usageId, failure === null, failure)) {
        console.warn('[OCR] completion rejected');
        return error('OCR_USAGE_CHECK_FAILED', 503);
      }
    } catch {
      console.warn('[OCR] completion unavailable');
      return error('OCR_USAGE_CHECK_FAILED', 503);
    }
    if (failure !== null) return error(failure, failureStatus[failure]);
    return json(receipt, 200);
  };
}
