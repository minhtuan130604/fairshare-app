import { describe, expect, it } from 'vitest';
import type { Member } from '../types/bill';
import { getBillPresentationMembers } from './billPresentationMembers';

const member = (id: string, name: string): Member => ({ id, name, avatarColor: '' });

describe('bill presentation members', () => {
  it('keeps main member precedence and the original member order across modes', () => {
    const main = member('a', 'Main');
    const duplicate = member('a', 'Timeline duplicate');
    const timeline = member('b', 'Timeline');
    const result = getBillPresentationMembers([main], [duplicate, timeline, timeline]);
    expect(result).toHaveLength(2);
    expect(result[0]).toBe(main);
    expect(result[1]).toBe(timeline);
  });

  it('handles absent and malformed legacy arrays without synthesizing members', () => {
    const known = member('b', 'Known');
    expect(getBillPresentationMembers()).toEqual([]);
    expect(getBillPresentationMembers(null, [known])).toEqual([known]);
    expect(getBillPresentationMembers([known], 'invalid' as unknown as Member[])).toEqual([known]);
  });

  it('does not mutate either membership source', () => {
    const primary = [member('a', 'A'), member('a', 'Duplicate')];
    const secondary = [member('b', 'B'), member('a', 'Other duplicate')];
    const before = structuredClone([primary, secondary]);
    getBillPresentationMembers(primary, secondary).reverse();
    expect([primary, secondary]).toEqual(before);
  });
});
