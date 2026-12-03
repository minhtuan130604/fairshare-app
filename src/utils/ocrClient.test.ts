import { describe, expect, it, vi } from 'vitest';
import { OCR_TIMEOUT_MS, requestReceipt } from './ocrClient';

const receipt = {
  language: 'ru', title: 'Кафе', category: 'dining', vatRate: null, serviceRate: 0,
  vatMode: 'none', vatRates: [], serviceMode: 'none', reportedServiceRate: null, roundingAdjustment: null, discountAmount: null,
  items: [{ name: 'Чай', quantity: 1, price: 79.99 }], detectedTotal: 79.99,
};

describe('OCR client security contract', () => {
  it('sends one request with a UUID and preserves decimal values', async () => {
    const invoke = vi.fn(async (_body: unknown, _signal: AbortSignal) => ({ data: receipt, error: null }));
    expect(await requestReceipt('image', invoke)).toEqual(receipt);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][0]).toEqual({ base64Image: 'image', requestId: expect.stringMatching(/^[0-9a-f-]{36}$/i) });
    expect(invoke.mock.calls[0][1].aborted).toBe(false);
  });
  const errorCases: [number, string, string][] = [
    [429, 'RATE_LIMIT_EXCEEDED', 'DAILY_LIMIT_EXCEEDED'],
    [429, 'GLOBAL_RATE_LIMIT', 'RATE_LIMIT_BUSY'],
    [429, 'DUPLICATE_REQUEST', 'CONCURRENT_REQUEST_BLOCKED'],
    [429, 'CONCURRENT_REQUEST_BLOCKED', 'CONCURRENT_REQUEST_BLOCKED'],
    [401, 'UNAUTHORIZED', 'OCR_AUTH_REQUIRED'],
    [400, 'INVALID_IMAGE', 'INVALID_IMAGE'],
    [422, 'INVALID_AI_RESPONSE', 'INVALID_AI_RESPONSE'],
    [504, 'PROVIDER_TIMEOUT', 'GROQ_TIMEOUT'],
    [500, 'private-provider-details', 'OCR_REQUEST_FAILED'],
  ];
  it.each(errorCases)('maps HTTP %s / %s without retry', async (status, code, expected) => {
    const invoke = vi.fn(async () => ({ data: null, error: { context: new Response(JSON.stringify({ error: code }), { status }) } }));
    await expect(requestReceipt('image', invoke)).rejects.toThrow(expected);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('rejects malformed success payloads', async () => {
    const invoke = vi.fn(async () => ({ data: { ...receipt, items: [{ name: 'Tea', quantity: '1', price: 79.99 }] }, error: null }));
    await expect(requestReceipt('image', invoke)).rejects.toThrow('INVALID_AI_RESPONSE');
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('never retries or exposes network error details', async () => {
    const invoke = vi.fn(async () => { throw new Error('secret network diagnostic'); });
    await expect(requestReceipt('image', invoke)).rejects.toThrow('OCR_REQUEST_FAILED');
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('ends a stalled invocation at the deadline, aborts it and never retries', async () => {
    vi.useFakeTimers();
    try {
      const invoke = vi.fn((_body: unknown, _signal: AbortSignal) => new Promise<{ data: unknown; error: unknown }>(() => {}));
      const pending = requestReceipt('image', invoke);
      const assertion = expect(pending).rejects.toThrow('GROQ_TIMEOUT');
      await vi.advanceTimersByTimeAsync(OCR_TIMEOUT_MS);
      await assertion;
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(invoke.mock.calls[0][1].aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

// R2 must also handle an older deployed OCR function returning the R1 shape.
it('normalizes old positive VAT to an informational rate without retrying', async () => {
  const invoke = vi.fn(async () => ({ data: { language: 'ru', title: '', category: 'shopping',
    vatRate: 18, serviceRate: 0, items: [{ name: 'Tea', quantity: 1, price: 100 }], detectedTotal: 100 }, error: null }));
  const result = await requestReceipt('image', invoke);
  expect(result).toMatchObject({ vatRate: 0, vatMode: 'unknown', vatRates: [18] });
  expect(invoke).toHaveBeenCalledTimes(1);
});
