/** Financial V2 only. Legacy keys and revision tokens are deliberately separate. */
export function financialTransferKeyV2(
  currency: 'VND' | 'RUB', fromMemberId: string, toMemberId: string, amountMinor: bigint,
): string {
  if (currency !== 'VND' && currency !== 'RUB') throw new TypeError('Invalid transfer currency');
  const encodeId = (id: string): string => {
    if (typeof id !== 'string' || !id.trim() || id.includes('\0')) throw new TypeError('Invalid transfer member IDs');
    // PostgreSQL UTF8 cannot represent unpaired UTF-16 surrogates. TextEncoder
    // would silently replace them, creating ambiguous keys, so reject first.
    for (let i = 0; i < id.length; i++) {
      const unit = id.charCodeAt(i);
      if (unit >= 0xd800 && unit <= 0xdbff) {
        const next = id.charCodeAt(++i);
        if (!(next >= 0xdc00 && next <= 0xdfff)) throw new TypeError('Invalid transfer member IDs');
      } else if (unit >= 0xdc00 && unit <= 0xdfff) {
        throw new TypeError('Invalid transfer member IDs');
      }
    }
    const bytes = new TextEncoder().encode(id);
    if (bytes.length > 112) throw new RangeError('Transfer member ID exceeds 112 UTF-8 bytes');
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  };
  const from = encodeId(fromMemberId);
  const to = encodeId(toMemberId);
  if (fromMemberId === toMemberId) throw new TypeError('Invalid transfer member IDs');
  const maximum = currency === 'RUB' ? 100000000000000n : 1000000000000n;
  if (typeof amountMinor !== 'bigint' || amountMinor <= 0n || amountMinor > maximum) {
    throw new RangeError('Invalid transfer amount');
  }
  return `v2:${currency}:${from}:${to}:${amountMinor.toString()}`;
}
