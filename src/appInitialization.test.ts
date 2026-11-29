import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkAdminAccount, createBootstrapController } from './appInitialization';

afterEach(() => {
  vi.useRealTimers();
});

const clientFor = (request: PromiseLike<{ data: unknown }>) => ({
  from: () => ({
    select: () => ({
      eq: () => ({ maybeSingle: () => request }),
    }),
  }),
});

describe('bootstrap initialization', () => {
  it('initializes a normal standard-user workspace once', async () => {
    const initializeBill = vi.fn();
    const controller = createBootstrapController({
      checkAdmin: vi.fn(async () => false),
      initializeBill,
      getCurrentUserId: () => 'user-a',
    });

    const result = await controller.start('user-a');
    expect(result).toEqual({ status: 'ready', isAdmin: false });
    expect(initializeBill).toHaveBeenCalledOnce();
    expect(await controller.start('user-a')).toEqual(result);
    expect(initializeBill).toHaveBeenCalledOnce();
  });

  it('fails open for workspace access when the admin query never resolves', async () => {
    vi.useFakeTimers();
    const request = new Promise<{ data: unknown }>(() => undefined);
    const resultPromise = checkAdminAccount(clientFor(request), 'user-a');

    await vi.advanceTimersByTimeAsync(30_000);
    await expect(resultPromise).resolves.toBe(false);
  });

  it('surfaces a bill initialization failure as a terminal error', async () => {
    const controller = createBootstrapController({
      checkAdmin: vi.fn(async () => false),
      initializeBill: () => { throw new Error('local initialization failed'); },
      getCurrentUserId: () => 'user-a',
    });

    const result = await controller.start('user-a');
    expect(result.status).toBe('error');
  });

  it('reaches the workspace after the admin request recovers with an error', async () => {
    const initializeBill = vi.fn();
    const checkAdmin = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false);
    const controller = createBootstrapController({ checkAdmin, initializeBill, getCurrentUserId: () => 'user-a' });

    expect((await controller.start('user-a')).status).toBe('ready');
    controller.invalidate();
    expect((await controller.start('user-a')).status).toBe('ready');
    expect(initializeBill).toHaveBeenCalledTimes(2);
  });

  it('retries successfully after a bounded admin timeout', async () => {
    vi.useFakeTimers();
    const never = new Promise<{ data: unknown }>(() => undefined);
    const requests = [never, Promise.resolve({ data: null })];
    const checkAdmin = vi.fn(() => checkAdminAccount(clientFor(requests.shift()!), 'user-a'));
    const initializeBill = vi.fn();
    const controller = createBootstrapController({ checkAdmin, initializeBill, getCurrentUserId: () => 'user-a' });

    const timedOut = controller.start('user-a');
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(timedOut).resolves.toEqual({ status: 'ready', isAdmin: false });
    controller.invalidate();
    await expect(controller.start('user-a')).resolves.toEqual({ status: 'ready', isAdmin: false });
    expect(initializeBill).toHaveBeenCalledTimes(2);
  });

  it('ignores a pending response after the session changes', async () => {
    let currentUserId = 'user-a';
    let resolveAdmin!: (value: boolean) => void;
    const checkAdmin = vi.fn(() => new Promise<boolean>(resolve => { resolveAdmin = resolve; }));
    const initializeBill = vi.fn();
    const controller = createBootstrapController({
      checkAdmin,
      initializeBill,
      getCurrentUserId: () => currentUserId,
    });

    const pending = controller.start('user-a');
    currentUserId = 'user-b';
    controller.invalidate();
    resolveAdmin(false);

    await expect(pending).resolves.toEqual({ status: 'stale' });
    expect(initializeBill).not.toHaveBeenCalled();
  });
});
