import { expect, it, vi } from 'vitest';
import { createRealtimeRefresh } from './realtimeRefresh';

it('coalesces events and retains a trailing refresh without overlapping requests', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  try {
    let complete!: () => void;
    const refresh = vi.fn(() => new Promise<void>(resolve => { complete = resolve; }));
    const coordinator = createRealtimeRefresh(() => true, refresh);
    coordinator.queueRefresh();
    coordinator.queueRefresh();
    expect(coordinator.busy()).toBe(true);
    await vi.advanceTimersByTimeAsync(499);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    coordinator.queueRefresh();
    coordinator.queueRefresh();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    complete();
    await vi.advanceTimersByTimeAsync(1_499);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    complete();
    await vi.advanceTimersByTimeAsync(0);
    expect(coordinator.busy()).toBe(false);
    expect(coordinator.recentlyStarted(19_000)).toBe(true);
    coordinator.dispose();
  } finally { vi.useRealTimers(); }
});

it('cancels a scheduled refresh and ignores trailing events after invalidation', async () => {
  vi.useFakeTimers();
  try {
    let valid = true;
    let complete!: () => void;
    const refresh = vi.fn(() => new Promise<void>(resolve => { complete = resolve; }));
    const running = createRealtimeRefresh(() => valid, refresh);
    const pending = createRealtimeRefresh(() => valid, refresh);
    running.queueRefresh();
    await vi.advanceTimersByTimeAsync(500);
    running.queueRefresh();
    pending.queueRefresh();
    valid = false;
    pending.dispose();
    running.dispose();
    complete();
    running.queueRefresh();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});
