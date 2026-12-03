import { createOcrHandler, OcrFailure, type OcrDependencies } from './handler.ts';
import { validateReceipt } from './receiptValidation.ts';
import { MAX_BODY_BYTES, validJpegBase64 } from './requestValidation.ts';
import { makeRecognizer, MAX_COMPLETION_TOKENS } from './provider.ts';
import { JPEG } from './testFixture.ts';

function assert(value: unknown, message = 'Assertion failed'): asserts value {
  if (!value) throw new Error(message);
}
function equal(actual: unknown, expected: unknown) {
  function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(record).sort().map(key => [key, canonical(record[key])]));
    }
    return value;
  }
  assert(JSON.stringify(canonical(actual)) === JSON.stringify(canonical(expected)), `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
const userId = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';
const usageId = '33333333-3333-4333-8333-333333333333';
const receipt = { language: 'ru', title: 'Кафе', category: 'dining', vatRate: null, serviceRate: 0,
  vatMode: 'none', vatRates: [], serviceMode: 'none', reportedServiceRate: null, roundingAdjustment: null, discountAmount: null,
  items: [{ name: 'Чай', quantity: 1.25, price: 79.99 }], detectedTotal: 99.9875 };
function makeRequest(body: unknown = { base64Image: JPEG, requestId }, token = 'token', method = 'POST') {
  return new Request('https://example.test/ocr', { method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  });
}
function setup(overrides: Partial<OcrDependencies> = {}) {
  const calls: unknown[][] = [];
  const handler = createOcrHandler({
    authenticate: async (token) => { calls.push(['auth', token]); return userId; },
    reserve: async (user, request) => { calls.push(['reserve', user, request]); return { allowed: true, usageId }; },
    recognize: async () => { calls.push(['provider']); return receipt; },
    complete: async (...args) => { calls.push(['complete', ...args]); return true; },
    ...overrides,
  });
  return { handler, calls };
}
async function expectError(response: Response, status: number, error: string) {
  equal(response.status, status);
  equal(await response.json(), { error });
}

Deno.test('valid JPEG accepted and forged/non-JPEG/truncated data rejected', () => {
  assert(validJpegBase64(JPEG));
  assert(!validJpegBase64('data:image/jpeg;base64,' + JPEG));
  assert(!validJpegBase64(btoa('not an image')));
  assert(!validJpegBase64(JPEG.slice(0, -8)));
  const bytes = atob(JPEG);
  const frame = bytes.indexOf('\xff\xc0');
  assert(frame >= 0);
  // Set frame height to 4096 pixels, outside the browser contract.
  const oversized = bytes.slice(0, frame + 5) + '\x10\x00' + bytes.slice(frame + 7);
  assert(!validJpegBase64(btoa(oversized)));
});
Deno.test('schema preserves fractional amounts and projects expected fields', () => {
  equal(validateReceipt({ ...receipt, ignored: 'untrusted' }), receipt);
  equal(validateReceipt({ ...receipt, vatRate: null })?.vatRate, null);
});
Deno.test('schema rejects malformed and excessive values rather than rounding', () => {
  const badItems = [
    { name: 'Tea', quantity: '1', price: 79.99 },
    { name: 'Tea', quantity: -1, price: 79.99 },
    { name: 'Tea', quantity: 1, price: '79.99x' },
    { name: 'Tea', quantity: 1, price: Infinity },
    { name: 'Tea', quantity: 1, price: 0.00001 },
    { name: 'Tea', quantity: 0, price: 79.99 },
    { name: '', quantity: 1, price: 79.99 },
    { name: 'Tea', quantity: 2, price: 900_000_000_000 },
  ];
  for (const item of badItems) equal(validateReceipt({ ...receipt, items: [item] }), null);
  for (const patch of [{ language: 'auto' }, { category: 'invalid' }, { vatRate: 101 }, { serviceRate: '5' },
    { detectedTotal: NaN }, { items: [] }, { items: Array(801).fill(receipt.items[0]) }]) {
    equal(validateReceipt({ ...receipt, ...patch }), null);
  }
});
Deno.test('preflight and unsupported methods never authenticate or reserve', async () => {
  const { handler, calls } = setup();
  equal((await handler(makeRequest({}, 'token', 'OPTIONS'))).status, 204);
  await expectError(await handler(makeRequest({}, 'token', 'GET')), 405, 'METHOD_NOT_ALLOWED');
  equal(calls, []);
});
Deno.test('authentication is mandatory before reading an image', async () => {
  const { handler, calls } = setup({ authenticate: async () => null });
  await expectError(await handler(makeRequest()), 401, 'UNAUTHORIZED');
  equal(calls, []);
});
Deno.test('authentication infrastructure failure is generic and fail closed', async () => {
  const { handler, calls } = setup({ authenticate: async () => { throw new Error('internal auth diagnostic'); } });
  await expectError(await handler(makeRequest()), 503, 'OCR_SERVICE_UNAVAILABLE');
  equal(calls, []);
});
Deno.test('invalid image rejected before quota reservation', async () => {
  const { handler, calls } = setup();
  await expectError(await handler(makeRequest({ base64Image: 'invalid', requestId })), 400, 'INVALID_IMAGE');
  equal(calls, [['auth', 'token']]);
});
Deno.test('malformed JSON and oversized streamed body rejected before quota', async () => {
  const { handler, calls } = setup();
  for (const [body, status, code] of [['{broken', 400, 'INVALID_REQUEST'], ['x'.repeat(MAX_BODY_BYTES + 1), 413, 'PAYLOAD_TOO_LARGE']] as const) {
    await expectError(await handler(new Request('https://example.test/ocr', { method: 'POST', headers: { authorization: 'Bearer token', 'content-type': 'application/json' }, body })), status, code);
  }
  equal(calls, [['auth', 'token'], ['auth', 'token']]);
});
Deno.test('invalid request ID rejected before quota', async () => {
  const { handler, calls } = setup();
  await expectError(await handler(makeRequest({ base64Image: JPEG, requestId: 'invalid' })), 400, 'INVALID_REQUEST');
  equal(calls, [['auth', 'token']]);
});
Deno.test('valid reservation precedes provider call and completion precedes success', async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ base64Image: JPEG, requestId, userId: 'forged' }));
  equal(response.status, 200);
  equal(await response.json(), receipt);
  equal(calls, [['auth', 'token'], ['reserve', userId, requestId], ['provider'], ['complete', userId, usageId, true, null]]);
});
Deno.test('old frontend can omit request ID without bypassing reservation', async () => {
  const { handler, calls } = setup();
  equal((await handler(makeRequest({ base64Image: JPEG }))).status, 200);
  assert(typeof calls[1][2] === 'string' && /^[0-9a-f-]{36}$/i.test(calls[1][2]));
});
for (const code of ['RATE_LIMIT_EXCEEDED', 'GLOBAL_RATE_LIMIT', 'CONCURRENT_REQUEST_BLOCKED', 'DUPLICATE_REQUEST']) {
  Deno.test(`${code} does not call provider`, async () => {
    const { handler, calls } = setup({ reserve: async () => ({ allowed: false, code }) });
    await expectError(await handler(makeRequest()), 429, code);
    equal(calls, [['auth', 'token']]);
  });
}
Deno.test('reservation failure or malformed response never calls provider', async () => {
  for (const reserve of [async () => { throw new Error('private database error'); }, async () => ({ allowed: true, usageId: 'bad' })]) {
    const { handler, calls } = setup({ reserve });
    await expectError(await handler(makeRequest()), 503, 'OCR_USAGE_CHECK_FAILED');
    equal(calls, [['auth', 'token']]);
  }
});
Deno.test('malformed AI receipt is finalized as failed', async () => {
  const { handler, calls } = setup({ recognize: async () => ({ items: [] }) });
  await expectError(await handler(makeRequest()), 422, 'INVALID_AI_RESPONSE');
  equal(calls.at(-1), ['complete', userId, usageId, false, 'INVALID_AI_RESPONSE']);
});
Deno.test('provider rate limit finalizes reservation without exposing provider response', async () => {
  const { handler, calls } = setup({ recognize: async () => { throw new OcrFailure('PROVIDER_RATE_LIMIT'); } });
  await expectError(await handler(makeRequest()), 429, 'PROVIDER_RATE_LIMIT');
  equal(calls.at(-1), ['complete', userId, usageId, false, 'PROVIDER_RATE_LIMIT']);
});
Deno.test('provider exception finalizes and suppresses raw error', async () => {
  const { handler, calls } = setup({ recognize: async () => { throw new Error('secret provider response'); } });
  await expectError(await handler(makeRequest()), 500, 'INTERNAL_ERROR');
  equal(calls.at(-1), ['complete', userId, usageId, false, 'INTERNAL_ERROR']);
});
Deno.test('completion failure prevents success response', async () => {
  for (const complete of [async () => false, async () => { throw new Error('private DB diagnostic'); }]) {
    const { handler, calls } = setup({ complete });
    await expectError(await handler(makeRequest()), 503, 'OCR_USAGE_CHECK_FAILED');
    equal(calls.filter(call => call[0] === 'provider').length, 1);
  }
});
Deno.test('provider sends one request with bounded output tokens', async () => {
  let count = 0;
  const mockFetch: typeof fetch = async (_input, init) => {
    count++;
    const payload = JSON.parse(String(init?.body));
    equal(payload.max_completion_tokens, MAX_COMPLETION_TOKENS);
    assert(init?.signal instanceof AbortSignal);
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(receipt) } }] });
  };
  equal(await makeRecognizer('dummy-key', undefined, mockFetch)(JPEG), receipt);
  equal(count, 1);
});
Deno.test('provider errors and incomplete output do not retry', async () => {
  for (const [response, code] of [
    [new Response('private response', { status: 429 }), 'PROVIDER_RATE_LIMIT'],
    [new Response('private response', { status: 500 }), 'PROVIDER_UNAVAILABLE'],
    [Response.json({ choices: [{ finish_reason: 'length', message: { content: JSON.stringify(receipt) } }] }), 'INVALID_AI_RESPONSE'],
  ] as const) {
    let count = 0;
    const recognize = makeRecognizer('dummy-key', undefined, async () => { count++; return response; });
    try { await recognize(JPEG); throw new Error('Expected failure'); }
    catch (error) { assert(error instanceof OcrFailure); equal(error.code, code); }
    equal(count, 1);
  }
});

Deno.test('included mixed VAT stays informational and duplicate receipt lines survive', async () => {
  const items = [
    { name: 'Cider', price: 74.9, quantity: 1 },
    { name: 'Pomelo', price: 99.9, quantity: 1.484 },
    { name: 'Bag', price: 4.9, quantity: 1 },
    { name: 'Tea', price: 59.9, quantity: 1 },
    { name: 'Milk', price: 49.9, quantity: 1 },
    ...Array.from({ length: 3 }, () => ({ name: 'Herring', price: 49.9, quantity: 1 })),
    ...Array.from({ length: 2 }, () => ({ name: 'Chocolate', price: 64.9, quantity: 1 })),
    { name: 'Olives', price: 49.9, quantity: 1 },
    { name: 'Peas', price: 69.9, quantity: 1 },
  ];
  const modelOutput = { ...receipt, category: 'shopping', items, vatMode: 'included', vatRate: 18,
    vatRates: [10, 18], detectedTotal: 737, roundingAdjustment: -0.15 };
  const { handler, calls } = setup({ recognize: async () => modelOutput });
  const response = await handler(makeRequest());
  equal(response.status, 200);
  const result = await response.json();
  equal(result.vatRate, 0);
  equal(result.vatRates, [10, 18]);
  equal(result.roundingAdjustment, -0.15);
  equal(result.items, items);
  equal(result.detectedTotal, 737);
  equal(validateReceipt(result), result);
  equal(calls.at(-1), ['complete', userId, usageId, true, null]);
});
Deno.test('legacy positive rates without modes never become additive fees', () => {
  const result = validateReceipt({ language: 'ru', title: '', category: 'shopping', vatRate: 18,
    serviceRate: 5, items: [{ name: 'Tea', quantity: 1, price: 100 }], detectedTotal: 100 });
  assert(result);
  equal([result.vatRate, result.serviceRate, result.vatMode, result.serviceMode], [0, 0, 'unknown', 'unknown']);
  equal(result.vatRates, [18]);
  equal(result.reportedServiceRate, 5);
  equal(validateReceipt(result), result);
});
Deno.test('uniform separate VAT and service are preserved when the arithmetic supports them', () => {
  const result = validateReceipt({ ...receipt, vatMode: 'excluded', vatRate: 10, vatRates: [10],
    serviceMode: 'excluded', serviceRate: 5, reportedServiceRate: 5,
    items: [{ name: 'Meal', quantity: 1, price: 100 }], detectedTotal: 115 });
  assert(result);
  equal([result.vatRate, result.serviceRate], [10, 5]);
  equal(validateReceipt(result), result);
});
Deno.test('contradictory excluded VAT is not added even when the receipt is incomplete', () => {
  const result = validateReceipt({ ...receipt, vatMode: 'excluded', vatRate: 18, vatRates: [18],
    items: [{ name: 'Recognized lines', quantity: 1, price: 687.25 }], detectedTotal: 737 });
  assert(result);
  equal([result.vatMode, result.vatRate], ['unknown', 0]);
  equal(result.items[0].price, 687.25);
});
Deno.test('mixed excluded VAT cannot be applied as one bill-wide rate', () => {
  const result = validateReceipt({ ...receipt, vatMode: 'excluded', vatRate: 18, vatRates: [10, 18],
    items: [{ name: 'Meal', quantity: 1, price: 100 }], detectedTotal: 118 });
  assert(result);
  equal([result.vatMode, result.vatRate], ['unknown', 0]);
  equal(result.vatRates, [10, 18]);
});
Deno.test('invalid charge metadata is rejected rather than coerced', () => {
  for (const patch of [{ vatMode: 'maybe' }, { vatRates: [10, '18'] }, { vatRates: [101] },
    { serviceMode: null }, { reportedServiceRate: '5' }, { roundingAdjustment: '-0.15' },
    { discountAmount: -1 }, { roundingAdjustment: Infinity }]) {
    equal(validateReceipt({ ...receipt, ...patch }), null);
  }
});
Deno.test('included service charge and printed discounts stay informational', () => {
  const result = validateReceipt({ ...receipt, serviceMode: 'included', serviceRate: 5, reportedServiceRate: 5,
    discountAmount: 2.5 });
  assert(result);
  equal(result.serviceRate, 0);
  equal(result.reportedServiceRate, 5);
  equal(result.discountAmount, 2.5);
  equal(validateReceipt(result), result);
});
