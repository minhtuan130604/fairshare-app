import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { selectMode, assertOcr, assertTranslation, invokeOnce } from './r73-provider-smoke.mjs';
import { createOcrHandler } from '../supabase/functions/ocr-receipt/handler.ts';
import { makeRecognizer } from '../supabase/functions/ocr-receipt/provider.ts';
import { validJpegBase64 } from '../supabase/functions/ocr-receipt/requestValidation.ts';
import { createTranslationHandler } from '../supabase/functions/admin-translate-notification/handler.ts';
import { makeTranslator } from '../supabase/functions/admin-translate-notification/provider.ts';

const id = 'a4400000-0000-0000-0000-000000000001';
const requestId = 'a4400000-0000-0000-0000-000000000002';
const fixture = fs.readFileSync(new URL('./fixtures/r73-synthetic-receipt.jpg', import.meta.url)).toString('base64');
const receipt = { language: 'en', category: 'dining', title: 'FAIRSHARE TEST CAFE', vatRate: 0, serviceRate: 0,
  items: [{name:'Coffee', quantity:2, price:45.50}, {name:'Toast', quantity:1, price:34.25}], detectedTotal:125.25 };
const draft = { vi: { title: 'Bảo trì theo lịch', description: 'Bảo trì bắt đầu lúc 09:00 UTC. Tham chiếu: R73.' } };
const translation = { sourceLocale: 'en', targetLocales: ['vi'], source: {title:'Scheduled maintenance', description:'Maintenance starts at 09:00 UTC. Reference: R73.'} };
const envelope = value => Response.json({ choices: [{ finish_reason: 'stop', message: {content: JSON.stringify(value)} }] });
const invoke = (name, body, request) => invokeOnce({ name, key:'test-public-key', token:'test-user-token', body, request });

test('default preflight is non-provider and a single mode requires explicit approval', () => {
  assert.equal(selectMode([]), 'preflight');
  assert.equal(selectMode(['--preflight']), 'preflight');
  assert.equal(selectMode(['--ocr','--approve-provider-call']), 'ocr-receipt');
  assert.equal(selectMode(['--translation','--approve-provider-call']), 'admin-translate-notification');
  for (const args of [['--ocr'], ['--approve-provider-call'], ['--ocr','--translation','--approve-provider-call'], ['--preflight','--ocr','--approve-provider-call'], ['--unknown']]) assert.throws(() => selectMode(args));
});

test('JPEG fixture passes actual Edge validator and mock OCR provider receives exactly one request', async () => {
  assert.ok(validJpegBase64(fixture));
  let calls = 0, completes = 0, reserves = 0;
  const recognize = makeRecognizer('mock-key', 'mock-model', async (_url, init) => {
    calls++;
    assert.equal(JSON.parse(init.body).messages[0].content[1].image_url.url, 'data:image/jpeg;base64,' + fixture);
    return envelope(receipt);
  });
  const handler = createOcrHandler({ authenticate: async () => id, reserve: async () => { reserves++; return {allowed:true, usageId:id}; }, recognize,
    complete: async (_user, _usage, success) => { completes++; assert.equal(success, true); return true; } });
  const result = await invoke('ocr-receipt', {base64Image:fixture, requestId}, (url, init) => handler(new Request(url, init)));
  assert.equal(assertOcr(result).detectedTotal, 125.25);
  assert.deepEqual([calls, reserves, completes], [1,1,1]);
});

test('OCR incorrect unit price, totals or charge cannot pass', () => {
  for (const bad of [{...receipt, detectedTotal:125}, {...receipt, items:[{name:'Coffee', quantity:2, price:91}, receipt.items[1]]}, {...receipt, discountAmount:1}]) assert.throws(() => assertOcr(bad));
});

test('translation actual handler invokes mock provider once and validates preserved markers', async () => {
  let calls = 0, reserves = 0;
  const translate = makeTranslator('mock-key', 'mock-model', async (_url, init) => {
    calls++;
    assert.deepEqual(JSON.parse(JSON.parse(init.body).messages[1].content), translation);
    return envelope(draft);
  });
  const handler = createTranslationHandler({ authenticate: async () => id, reserve: async () => { reserves++; return 'allowed'; }, translate });
  const result = await invoke('admin-translate-notification', translation, (url, init) => handler(new Request(url, init)));
  assert.equal(assertTranslation(result).preservedMarkers, 3);
  assert.deepEqual([calls,reserves], [1,1]);
});

test('translation rejects schema drift, missing reference or wrong time', () => {
  assert.throws(() => assertTranslation({drafts:{...draft,en:{...draft.vi}}}));
  assert.throws(() => assertTranslation({drafts:{vi:{...draft.vi,description:'Bảo trì bắt đầu lúc 09:00 UTC.'}}}));
  assert.throws(() => assertTranslation({drafts:{vi:{...draft.vi,description:draft.vi.description.replace('09:00','10:00')}}}));
});

test('non-admin translation denied before provider and runner does not retry', async () => {
  let calls = 0, requests = 0;
  const handler = createTranslationHandler({ authenticate: async () => id, reserve: async () => 'forbidden', translate: async () => {calls++; return draft;} });
  await assert.rejects(invoke('admin-translate-notification', translation, (url, init) => {requests++; return handler(new Request(url, init));}), /403 \/ FORBIDDEN/);
  assert.deepEqual([calls,requests], [0,1]);
});

test('429 and transport failure are never retried, response secrets not printed', async () => {
  let calls = 0;
  await assert.rejects(invoke('ocr-receipt', {}, async (_url, init) => {
    calls++; assert.equal(init.redirect, 'error');
    return Response.json({error:'PROVIDER_RATE_LIMIT', secret:'do-not-log'}, {status:429});
  }), error => error.message === 'Edge HTTP 429 / PROVIDER_RATE_LIMIT');
  assert.equal(calls,1);
  calls = 0;
  await assert.rejects(invoke('ocr-receipt', {}, async () => { calls++; throw new Error('transport'); }));
  assert.equal(calls,1);
});
