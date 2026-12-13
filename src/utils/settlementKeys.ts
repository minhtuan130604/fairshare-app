type SettlementLike = {
  fromMemberId: string;
  toMemberId: string;
  amount: number;
};

function amountToken(amount: number): string {
  if (!Number.isFinite(amount)) return 'invalid';
  return amount.toFixed(4).replace(/\.?0+$/, '');
}

export function settlementKey(settlement: SettlementLike): string {
  return settlement.fromMemberId + '>' + settlement.toMemberId + ':' + amountToken(settlement.amount);
}

export function settledSettlementKeys(
  settlements: SettlementLike[],
  storedKeys: Iterable<string>,
): Set<string> {
  const stored = new Set(storedKeys);
  const resolved = new Set<string>();

  for (const settlement of settlements) {
    const currentKey = settlementKey(settlement);
    if (stored.has(currentKey)) resolved.add(currentKey);
  }

  return resolved;
}

export function unresolvedSettlementKeys(settlements: SettlementLike[], storedKeys: Iterable<string>): Set<string> {
  const stored = new Set(storedKeys);
  const unresolved = new Set<string>();
  for (const settlement of settlements) {
    const exact = settlementKey(settlement);
    const rounded = settlement.fromMemberId + '>' + settlement.toMemberId + ':' + Math.round(settlement.amount);
    if (!stored.has(exact) && stored.has(rounded)) unresolved.add(exact);
  }
  return unresolved;
}
