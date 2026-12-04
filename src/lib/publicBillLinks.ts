// Capability tokens belong in the fragment, not HTTP URLs or browser referrers.
export function isPublicBillToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function parsePublicBillRoute(pathname: string, hash: string): { billId: string; token: string } | null {
  const match = pathname.match(/^\/bill\/([^/]+)\/?$/);
  if (!match) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const tokens = params.getAll('token');
  const token = tokens.length === 1 && isPublicBillToken(tokens[0]) ? tokens[0] : '';
  try { return { billId: decodeURIComponent(match[1]), token }; }
  catch { return { billId: '', token: '' }; }
}

export function buildPublicBillUrl(origin: string, billId: string, token: string): string {
  if (!isPublicBillToken(token) || !billId || billId.length > 200) throw new Error('Invalid public bill link');
  return `${origin}/bill/${encodeURIComponent(billId)}#token=${token}`;
}

// Do not round a settlement to whole currency units when copying it.
export function publicTransferCopyValue(amount: number): string {
  return Number.isFinite(amount) && amount > 0 ? String(amount) : '';
}
