import { describe, expect, it } from 'vitest';
import { calculateFinancialV2, CALCULATION_VERSION_V2, type FinancialInputV2, type FinancialResultV2 } from './financialEngineV2';
import { compareLegacyFinancials, type LegacyComparisonOptions } from './financialEngineLegacyComparison';
import { comparisonFixtures, engineInput } from '../test/fixtures/financialEngineV2';
import { baselineBill } from '../test/fixtures/financialBaseline';
import { calculateSettlements } from './calculations';

function assertLedger(result: FinancialResultV2) {
  expect(result.status).toBe('complete');
  expect(result.issues).toEqual([]);
  const rows = result.memberBreakdowns!;
  for (const [field, totalField] of [['subtotal', 'subtotal'], ['service', 'service'], ['tax', 'tax'], ['owed', 'total'], ['paid', 'total']] as const) {
    expect(rows.reduce((sum, row) => sum + row[field], 0n)).toBe(result.totals![totalField]);
  }
  expect(rows.reduce((sum, row) => sum + row.netBalance, 0n)).toBe(0n);
  const balances = new Map(rows.map(row => [row.memberId, row.netBalance]));
  for (const transfer of result.settlements!) {
    expect(transfer.amount).toBeGreaterThan(0n);
    expect(transfer.fromMemberId).not.toBe(transfer.toMemberId);
    expect(balances.has(transfer.fromMemberId)).toBe(true);
    expect(balances.has(transfer.toMemberId)).toBe(true);
    balances.set(transfer.fromMemberId, balances.get(transfer.fromMemberId)! + transfer.amount);
    balances.set(transfer.toMemberId, balances.get(transfer.toMemberId)! - transfer.amount);
  }
  expect([...balances.values()].every(value => value === 0n)).toBe(true);
}

describe('D3.2B1 offline V1 vs hypothetical V2 fixtures', () => {
  it('records V1 and V2 totals and ledger differences for every fixture', () => {
    const table = comparisonFixtures().map(fixture => {
      const { v1, v2 } = compareLegacyFinancials(fixture.bill, fixture.options);
      const sumV1 = (field: 'totalOwed' | 'totalPaidUpfront' | 'netBalance') =>
        Number(v1.memberBreakdowns.reduce((sum, row) => sum + row[field], 0).toFixed(8));
      return { name: fixture.name, category: fixture.category, currency: fixture.bill.currency,
        v1: { total: Number(v1.totals.total.toFixed(8)), owed: sumV1('totalOwed'), paid: sumV1('totalPaidUpfront'), net: sumV1('netBalance') },
        v2MinorUnits: { total: String(v2.totals!.total), status: v2.status,
          owed: v2.memberBreakdowns?.map(row => `${row.memberId}:${row.owed}`).join(',') ?? null,
          issues: [...new Set(v2.issues.map(issue => issue.code))] } };
    });
    expect(table.map(row => JSON.stringify(row)).join('\n')).toMatchSnapshot();
  });

  it.each(comparisonFixtures())('$name [$category]', fixture => {
    const before = JSON.stringify(fixture.bill);
    const comparison = compareLegacyFinancials(fixture.bill, fixture.options);
    expect(comparison.purpose).toBe('LEGACY_READ_ONLY_HYPOTHETICAL_COMPARISON');
    expect(comparison.v2.totals!.total).toBe(fixture.expectedTotal);
    if (fixture.expectedIssue) {
      expect(comparison.v2.status).toBe('incomplete');
      expect(comparison.v2.issues.map(issue => issue.code)).toContain(fixture.expectedIssue);
      expect(comparison.v2.memberBreakdowns).toBeNull();
      expect(comparison.v2.settlements).toBeNull();
    } else assertLedger(comparison.v2);
    expect(JSON.stringify(fixture.bill)).toBe(before);
  });

  it('shows the precise VAT, rounding, missing-data and legacy differences', () => {
    const results = new Map(comparisonFixtures().map(f => [f.name, compareLegacyFinancials(f.bill, f.options)]));
    expect(results.get('SINGLE compounded')!.v1.totals.total).toBe(120000);
    expect(results.get('SINGLE compounded')!.v2.totals!.total).toBe(121000n);
    expect(results.get('VND fractional line')!.v1.totals.total).toBeCloseTo(171.61875, 10);
    expect(results.get('VND thirds')!.v2.memberBreakdowns!.map(row => row.owed)).toEqual([34n, 33n, 33n]);
    expect(results.get('RUB thirds')!.v2.memberBreakdowns!.map(row => row.owed)).toEqual([34n, 33n, 33n]);
    const kopeck = results.get('RUB one kopeck debt')!;
    expect(calculateSettlements(kopeck.v1.memberBreakdowns)).toEqual([]);
    expect(kopeck.v2.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: 1n }]);
    const missing = results.get('SINGLE unassigned')!;
    expect(missing.v1.memberBreakdowns.reduce((sum, row) => sum + row.netBalance, 0)).toBe(120000);
    expect(missing.v2.settlements).toBeNull();
    const mode = results.get('missing mode explicit timeline preview')!;
    expect(mode.sourceMode).toBeNull();
    expect(mode.v1.totals.total).toBe(120000);
    expect(mode.v2.totals!.total).toBe(12n);
    const strings = results.get('numeric string rates')!;
    expect(strings.v1.memberBreakdowns.reduce((sum, row) => sum + row.totalOwed, 0)).toBe(100000);
    expect(strings.v2.memberBreakdowns!.reduce((sum, row) => sum + row.owed, 0n)).toBe(120000n);
  });

  it('requires explicit comparison assumptions and preserves confirmations byte for byte', () => {
    const bill = baselineBill({ settled_transfers: ['b-a-60000'],
      transfer_confirmations: { 'b-a-60000': { payerConfirmed: true, receiverConfirmed: true } } });
    const before = JSON.stringify(bill);
    expect(() => compareLegacyFinancials(bill, {} as LegacyComparisonOptions)).toThrow('explicit');
    compareLegacyFinancials(bill, { mode: 'SINGLE', taxBase: 'SUBTOTAL_PLUS_SERVICE' });
    expect(JSON.stringify(bill)).toBe(before);
    expect('calculationVersion' in bill).toBe(false);
  });
});

describe('V2 decimal, allocation and validation contract', () => {
  it('uses exact decimal multiplication and half-up at each line/component', () => {
    const input = engineInput({ currency: 'RUB' });
    input.single = { ...input.single, servicePercent: '50', taxPercent: '50',
      items: [{ id: 'x', price: '1.005', quantity: '1', assignedMemberIds: ['a'] }] };
    const result = calculateFinancialV2(input);
    expect(result.totals).toEqual({ subtotal: 101n, service: 51n, tax: 51n, total: 203n, itemCount: 1 });
    assertLedger(result);
    input.single.items = [{ id: 'x', price: 1.005, quantity: 1, assignedMemberIds: ['a'] }];
    expect(calculateFinancialV2(input)).toEqual(result);
    input.single.items = [{ id: 'x', price: '1e-2', quantity: '1.5', assignedMemberIds: ['b'] }];
    expect(calculateFinancialV2(input).totals!.subtotal).toBe(2n);
  });

  it('rounds each line before summing, and VAT uses rounded service when selected', () => {
    const input = engineInput({ taxBase: 'SUBTOTAL_PLUS_SERVICE' });
    input.single = { ...input.single, servicePercent: 50, taxPercent: 50,
      items: ['x', 'y'].map(id => ({ id, price: '0.5', quantity: 1, assignedMemberIds: ['a', 'b'] })) };
    expect(calculateFinancialV2(input).totals).toEqual({ subtotal: 2n, service: 1n, tax: 2n, total: 5n, itemCount: 2 });
    input.single.taxBase = 'SUBTOTAL';
    expect(calculateFinancialV2(input).totals!.tax).toBe(1n);
  });

  it('allocates fee and tax by rounded member subtotal, resolving unequal remainders first', () => {
    const input = engineInput();
    input.single = { ...input.single, servicePercent: 20, taxPercent: 20,
      items: [{ id: 'x', price: 3, quantity: 1, assignedMemberIds: ['a', 'b'] }] };
    const result = calculateFinancialV2(input);
    expect(result.memberBreakdowns!.map(row => [row.subtotal, row.service, row.tax])).toEqual([[2n, 1n, 1n], [1n, 0n, 0n], [0n, 0n, 0n]]);
    assertLedger(result);
  });

  it('supports amounts above Number.MAX_SAFE_INTEGER without losing minor units', () => {
    const input = engineInput();
    input.single = { ...input.single, taxPercent: 0, servicePercent: 0,
      items: [{ id: 'huge', price: '9007199254740993', quantity: 1, assignedMemberIds: ['a', 'b'] }] };
    expect(calculateFinancialV2(input).totals!.total).toBe(9007199254740993n);
    assertLedger(calculateFinancialV2(input));
  });

  it.each(['VND', 'RUB'] as const)('settles exactly one %s minor unit with no tolerance', currency => {
    const input = engineInput({ currency });
    input.single = { ...input.single, taxPercent: 0, servicePercent: 0,
      items: [{ id: 'one', price: currency === 'VND' ? '1' : '0.01', quantity: 1, assignedMemberIds: ['b'] }] };
    expect(calculateFinancialV2(input).settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: 1n }]);
    assertLedger(calculateFinancialV2(input));
  });

  it('uses code-unit ID ordering rather than locale-sensitive ordering for ties', () => {
    const input = engineInput({ memberIds: ['ä', 'a', 'Z'] });
    input.single = { ...input.single, payerId: 'Z', taxPercent: 0, servicePercent: 0,
      items: [{ id: 'tie', price: 1, quantity: 1, assignedMemberIds: ['ä', 'a', 'Z'] }] };
    expect(calculateFinancialV2(input).memberBreakdowns!.map(row => [row.memberId, row.owed]))
      .toEqual([['Z', 1n], ['a', 0n], ['ä', 0n]]);
  });

  it.each(['NaN', 'Infinity', '-1', '', ' 1 ', '0x10', '1e101', '1e-101', '1'.repeat(129), NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid decimal %s without zero coercion', value => {
    const input = engineInput();
    input.single = { ...input.single, servicePercent: value };
    const result = calculateFinancialV2(input);
    expect(result.status).toBe('incomplete');
    expect(result.totals).toBeNull();
    expect(result.settlements).toBeNull();
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'INVALID_DECIMAL', path: 'single.servicePercent' }));
  });

  it.each([
    { memberIds: ['a', 'a', 'b'] }, { memberIds: ['a', '', 'b'] },
    { mode: undefined }, { currency: 'USD' }, { taxBase: 'UNKNOWN' }, { taxBase: null },
    { calculationVersion: undefined }, { splitMode: 'EQUAL' },
  ])('rejects malformed contract fields %j', overrides => {
    const result = calculateFinancialV2({ ...engineInput(), ...overrides } as FinancialInputV2);
    expect(result.status).toBe('incomplete');
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.memberBreakdowns).toBeNull();
    expect(result.settlements).toBeNull();
  });

  it('reports duplicate expense/item IDs, invalid participant IDs and empty payer IDs', () => {
    const input = engineInput({ mode: 'TIMELINE' });
    const expense = { ...input.single, payerId: '', participantIds: ['a', 'a', 'ghost'],
      items: [input.single.items[0], input.single.items[0]] };
    input.expenses = [expense, expense];
    const result = calculateFinancialV2(input);
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['INVALID_PAYER', 'DUPLICATE_ID', 'UNKNOWN_MEMBER']));
    expect(result.settlements).toBeNull();
  });

  it('does not hide unassigned zero-value items, and allows valid zero ledgers', () => {
    const input = engineInput();
    input.single = { ...input.single, items: [{ id: 'zero', price: 0, quantity: 1, assignedMemberIds: [] }] };
    expect(calculateFinancialV2(input).issues[0].code).toBe('UNASSIGNED_ITEM');
    input.single.items = [];
    assertLedger(calculateFinancialV2(input));
    assertLedger(calculateFinancialV2(engineInput({ mode: 'TIMELINE', memberIds: [], expenses: [] })));
  });

  it('deduplicates only cross-catalog legacy identity declarations; never synthesizes members', () => {
    const bill = baselineBill();
    bill.timelineMembers = [bill.members[0]];
    const options = { mode: 'SINGLE', taxBase: 'SUBTOTAL' } as const;
    assertLedger(compareLegacyFinancials(bill, options).v2);
    bill.timelineMembers.push(bill.members[0]);
    expect(compareLegacyFinancials(bill, options).v2.issues.map(issue => issue.code)).toContain('DUPLICATE_ID');
  });
});

describe('deterministic generated invariant checks', () => {
  it('conserves all components, paid, net and settlements; ignores member/assignment ordering in both modes', () => {
    let seed = 0xD32B1;
    const random = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % limit;
    };
    for (let sample = 0; sample < 240; sample++) {
      const ids = Array.from({ length: 2 + random(7) }, (_, index) => `member-${index}`);
      const expenses = Array.from({ length: 1 + random(5) }, (_, index) => ({
        id: `expense-${index}`, payerId: ids[random(ids.length)],
        servicePercent: String(random(1501) / 100), taxPercent: String(random(2001) / 100),
        taxBase: random(2) ? 'SUBTOTAL' as const : 'SUBTOTAL_PLUS_SERVICE' as const,
        items: Array.from({ length: 1 + random(8) }, (_, itemIndex) => ({
          id: `item-${itemIndex}`, price: `${random(100000)}.${String(random(1000)).padStart(3, '0')}`,
          quantity: `${random(6)}.${random(10)}`, assignedMemberIds: ids.filter(() => random(2) === 1),
        })).map(item => ({ ...item, assignedMemberIds: item.assignedMemberIds.length ? item.assignedMemberIds : [ids[random(ids.length)]] })),
      }));
      for (const currency of ['VND', 'RUB'] as const) {
        for (const mode of ['SINGLE', 'TIMELINE'] as const) {
          const input = engineInput({ currency, mode, memberIds: ids, single: expenses[0], expenses });
          const result = calculateFinancialV2(input);
          assertLedger(result);
          const reversed = { ...input, memberIds: [...ids].reverse(),
            single: { ...input.single, items: input.single.items.map(item => ({ ...item, assignedMemberIds: [...item.assignedMemberIds].reverse() })) },
            expenses: input.expenses.map(expense => ({ ...expense, items: expense.items.map(item => ({ ...item, assignedMemberIds: [...item.assignedMemberIds].reverse() })) })) };
          expect(calculateFinancialV2(reversed)).toEqual(result);
        }
        // SINGLE is exactly one TIMELINE expense, including policy and rounding.
        expect(calculateFinancialV2(engineInput({ currency, single: expenses[0], memberIds: ids })))
          .toEqual(calculateFinancialV2(engineInput({ currency, mode: 'TIMELINE', expenses: [expenses[0]], memberIds: ids })));
      }
    }
  });

  it('is pure and repeatable on deeply frozen inputs', () => {
    function freeze(value: unknown): void {
      if (value && typeof value === 'object') {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
      }
    }
    const input = engineInput();
    freeze(input);
    const result = calculateFinancialV2(input);
    expect(calculateFinancialV2(input)).toEqual(result);
    expect(result.calculationVersion).toBe(CALCULATION_VERSION_V2);
    assertLedger(result);
  });
});
