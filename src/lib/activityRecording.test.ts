// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startActivityRecording } from './activityRecording';
let stop: (() => void) | undefined;
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-08T23:59:30Z')); });
afterEach(() => { stop?.(); vi.useRealTimers(); });
it('records once per UTC day, including an already-recorded server response', async () => {
  const record = vi.fn().mockResolvedValue(false);
  stop = startActivityRecording({ record, current: () => true, visible: () => true });
  await vi.advanceTimersByTimeAsync(0); expect(record).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0); expect(record).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60000); expect(record).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(120000); expect(record).toHaveBeenCalledTimes(2);
});
it('waits for visibility and stops on session invalidation', async () => {
  let visible = false, current = true; const record = vi.fn().mockResolvedValue(true);
  stop = startActivityRecording({ record, current: () => current, visible: () => visible });
  expect(record).not.toHaveBeenCalled(); visible = true; document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0); expect(record).toHaveBeenCalledTimes(1);
  current = false; await vi.advanceTimersByTimeAsync(120000); expect(record).toHaveBeenCalledTimes(1);
});
it('bounds transient retries and does not retry missing migrations during the same day', async () => {
  vi.setSystemTime(new Date('2026-12-08T10:00:00Z'));
  const record = vi.fn().mockRejectedValue({ code: 'TIMEOUT' });
  stop = startActivityRecording({ record, current: () => true, visible: () => true });
  await vi.advanceTimersByTimeAsync(600000); expect(record).toHaveBeenCalledTimes(2); stop();
  record.mockClear().mockRejectedValue({ code: 'PGRST202' });
  stop = startActivityRecording({ record, current: () => true, visible: () => true });
  await vi.advanceTimersByTimeAsync(600000); expect(record).toHaveBeenCalledTimes(1);
});
it('does not overlap pending requests or run after cleanup', async () => {
  const record = vi.fn(() => new Promise<boolean>(() => {}));
  stop = startActivityRecording({ record, current: () => true, visible: () => true });
  await vi.advanceTimersByTimeAsync(120000); expect(record).toHaveBeenCalledTimes(1); stop();
  window.dispatchEvent(new Event('online')); await vi.advanceTimersByTimeAsync(120000); expect(record).toHaveBeenCalledTimes(1);
});
