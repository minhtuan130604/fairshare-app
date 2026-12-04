import { describe, expect, it, vi } from 'vitest';
import { ReadFlight } from './readFlight';

describe('ReadFlight', () => {
  it('shares one concurrent request and does not cache completed data', async () => {
    const reads = new ReadFlight<number>();
    const load = vi.fn(async () => 1);
    const first = reads.run('a', load);
    expect(reads.run('a', load)).toBe(first);
    expect(await first).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
    await reads.run('a', load);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('separates scopes and clears rejected reads', async () => {
    const reads = new ReadFlight<number>();
    const load = vi.fn(async () => { throw new Error('offline'); });
    const first = reads.run('a', load);
    const other = reads.run('b', load);
    expect(first).not.toBe(other);
    await Promise.allSettled([first, other]);
    expect(await reads.run('a', async () => 2)).toBe(2);
  });
  it('does not let an old request remove a newer request after invalidation', async () => {
    const reads = new ReadFlight<number>();
    let complete!: (value: number) => void;
    const first = reads.run('a', () => new Promise(resolve => { complete = resolve; }));
    reads.invalidate('a');
    let completeNew!: (value: number) => void;
    const second = reads.run('a', () => new Promise(resolve => { completeNew = resolve; }));
    complete(1);
    await first;
    expect(reads.run('a', async () => 3)).toBe(second);
    completeNew(2);
    expect(await second).toBe(2);
  });
});
