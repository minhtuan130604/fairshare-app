import { describe, expect, it } from 'vitest';
import { paymentQrPath, privatePaymentQrReference } from './paymentQrReference';
const owner = '11111111-1111-4111-8111-111111111111';
const path = `${owner}/russia_qr_22222222-2222-4222-8222-222222222222.jpg`;
const base = 'https://example.supabase.co/storage/v1/object/';
const ref = `${base}authenticated/payment-qr/${path}`;
describe('private payment QR references', () => {
  it('creates a non-bearer reference', () => expect(privatePaymentQrReference(`${base}public/payment-qr/${path}`)).toBe(ref));
  it('parses only the expected owner path', () => { expect(paymentQrPath(ref, owner)).toBe(path); expect(paymentQrPath(ref, 'other')).toBeNull(); });
  it.each([ref+'?token=secret', ref+'#x', ref.replace('authenticated','public'), ref.replace('authenticated','sign'), ref.replace('https:', 'http:'), ref.replace('.jpg','.svg'), ref.replace('russia_qr_', 'archive_')])('rejects invalid reference %s', invalid => expect(paymentQrPath(invalid, owner)).toBeNull());
});
