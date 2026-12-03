import { isRecord, validateReceipt, type ReceiptPayload } from '../../supabase/functions/ocr-receipt/receiptValidation';

export const OCR_TIMEOUT_MS = 75_000;
type InvokeReceipt = (body: { base64Image: string; requestId: string }, signal: AbortSignal) => Promise<{ data: unknown; error: unknown }>;

// One invocation per explicit scan. Network uncertainty must not cause another
// billable request. A manual retry is a new request and consumes its own quota.
export async function requestReceipt(base64Image: string, invoke: InvokeReceipt): Promise<ReceiptPayload> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error('GROQ_TIMEOUT'));
    }, OCR_TIMEOUT_MS);
  });
  const execute = async (): Promise<ReceiptPayload> => {
    let result: Awaited<ReturnType<InvokeReceipt>>;
    try {
      result = await invoke({ base64Image, requestId: crypto.randomUUID() }, controller.signal);
    } catch {
      throw new Error(controller.signal.aborted ? 'GROQ_TIMEOUT' : 'OCR_REQUEST_FAILED');
    }
    if (controller.signal.aborted) throw new Error('GROQ_TIMEOUT');
    if (result.error) {
      const context = (result.error as { context?: unknown }).context;
      const status = context instanceof Response ? context.status : undefined;
      const body: unknown = context instanceof Response ? await context.json().catch(() => null) : null;
      if (controller.signal.aborted) throw new Error('GROQ_TIMEOUT');
      const code = isRecord(body) ? body.error : undefined;
      if (code === 'RATE_LIMIT_EXCEEDED') throw new Error('DAILY_LIMIT_EXCEEDED');
      if (code === 'CONCURRENT_REQUEST_BLOCKED' || code === 'DUPLICATE_REQUEST') throw new Error('CONCURRENT_REQUEST_BLOCKED');
      if (status === 401 || code === 'UNAUTHORIZED') throw new Error('OCR_AUTH_REQUIRED');
      if (status === 429 || code === 'GLOBAL_RATE_LIMIT') throw new Error('RATE_LIMIT_BUSY');
      if (code === 'INVALID_IMAGE' || status === 413) throw new Error('INVALID_IMAGE');
      if (code === 'INVALID_AI_RESPONSE' || code === 'AI_RESPONSE_PARSE_FAILED') throw new Error('INVALID_AI_RESPONSE');
      if (status === 504 || code === 'PROVIDER_TIMEOUT') throw new Error('GROQ_TIMEOUT');
      throw new Error('OCR_REQUEST_FAILED');
    }
    const receipt = validateReceipt(result.data);
    if (!receipt) throw new Error('INVALID_AI_RESPONSE');
    return receipt;
  };
  try {
    return await Promise.race([execute(), deadline]);
  } finally {
    clearTimeout(timeoutId);
  }
}
