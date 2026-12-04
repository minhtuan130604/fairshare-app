import { describe, expect, it } from 'vitest';
import { buildPublicBillUrl, isPublicBillToken, parsePublicBillRoute, publicTransferCopyValue } from './publicBillLinks';

const token = 'a'.repeat(64);
describe('public bill capability links', () => {
  it('round-trips an encoded bill ID and keeps the token out of HTTP query parameters', () => {
    const url = new URL(buildPublicBillUrl('https://example.invalid', 'bill id', token));
    expect(url.search).toBe('');
    expect(parsePublicBillRoute(url.pathname, url.hash)).toEqual({ billId: 'bill id', token });
  });
  it('rejects legacy, malformed and ambiguous capabilities', () => {
    for (const hash of ['', '#token=bad', `#token=${token}&token=${token}`]) {
      expect(parsePublicBillRoute('/bill/b1', hash)).toEqual({ billId: 'b1', token: '' });
    }
    expect(isPublicBillToken(token.toUpperCase())).toBe(false);
    expect(isPublicBillToken(null)).toBe(false);
  });
  it('handles malformed route encoding without throwing', () => {
    expect(parsePublicBillRoute('/bill/%ZZ', `#token=${token}`)).toEqual({ billId: '', token: '' });
    expect(parsePublicBillRoute('/privacy', '')).toBeNull();
  });
  it('never emits an insecure legacy link on token failure', () => {
    expect(() => buildPublicBillUrl('https://example.invalid', 'b1', '')).toThrow();
  });
});

it('preserves fractional transfer amounts when copying', () => {
  expect(publicTransferCopyValue(4999999.5)).toBe('4999999.5');
  expect(publicTransferCopyValue(12.34)).toBe('12.34');
  expect(publicTransferCopyValue(120000)).toBe('120000');
  expect(publicTransferCopyValue(Number.NaN)).toBe('');
  expect(publicTransferCopyValue(-1)).toBe('');
});
