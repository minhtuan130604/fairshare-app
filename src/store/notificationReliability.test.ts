
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const auth = vi.hoisted(() => ({
  user: {
    id: 'user-a',
    email: 'a@example.test',
  } as { id: string; email: string } | null,
}));

const cloud = vi.hoisted(() => ({
  terminal: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const context: { userId?: string } = {};
      const query: any = {};

      for (const method of [
        'select',
        'order',
        'limit',
        'not',
        'in',
      ]) {
        query[method] = vi.fn(() => query);
      }

      query.eq = vi.fn(
        (field: string, value: unknown) => {
          if (
            field === 'user_id' ||
            field === 'receiver_id' ||
            field === 'friend_id'
          ) {
            context.userId = value as string;
          }

          return query;
        },
      );

      query.or = vi.fn((value: string) => {
        const userId =
          value.match(/friend_id\.eq\.([^,]+)/)?.[1];

        if (userId) {
          context.userId = userId;
        }

        return query;
      });

      query.then = (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown,
      ) =>
        cloud
          .terminal(table, context)
          .then(resolve, reject);

      return query;
    },
  },
}));

vi.mock('./useAuthStore', () => ({
  useAuthStore: {
    getState: () => ({
      user: auth.user,
    }),
  },
}));

vi.mock('./saveQueue', () => ({
  bounded: async (
    request: PromiseLike<unknown>,
    timeoutMs = 5,
  ) => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        Promise.resolve(request),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('bounded timeout')),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  },
}));

import {
  useNotificationStore,
  type AppNotification,
} from './useNotificationStore';

const rows = (_table: string) => ({
  data: [],
  error: null,
});

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function makeNotification(
  id: string,
  title: string,
): AppNotification {
  return {
    id,
    type: 'system_announcement',
    title,
    description: '',
    createdAt: '2026-12-01T12:00:00.000Z',
    isRead: false,
  };
}

function systemRows(notification: AppNotification) {
  return {
    data: [
      {
        id: notification.id,
        type: notification.type,
        title: notification.title,
        description: notification.description,
        data: null,
        is_read: notification.isRead,
        created_at: notification.createdAt,
      },
    ],
    error: null,
  };
}

beforeEach(() => {
  vi.useFakeTimers();

  // Reset module-level lifecycle and cache metadata.
  useNotificationStore
    .getState()
    .cancelNotificationRefresh();

  auth.user = {
    id: 'user-a',
    email: 'a@example.test',
  };

  cloud.terminal.mockReset();

  cloud.terminal.mockImplementation(
    (table: string) => Promise.resolve(rows(table)),
  );

  useNotificationStore.setState({
    notifications: [],
    isLoading: false,
    error: null,
  });
});

afterEach(() => {
  useNotificationStore
    .getState()
    .cancelNotificationRefresh();

  auth.user = null;

  useNotificationStore.setState({
    notifications: [],
    isLoading: false,
    error: null,
  });

  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('P3.0B.1-B notification read reliability', () => {
  it('preserves existing notifications and exposes a retryable error on partial failure', async () => {
    const existing = makeNotification(
      '11111111-1111-4111-8111-111111111111',
      'Existing',
    );

    await useNotificationStore
      .getState()
      .fetchNotifications(true);

    useNotificationStore.setState({
      notifications: [existing],
    });

    cloud.terminal.mockImplementation(
      (table: string) =>
        table === 'notifications'
          ? Promise.reject(new Error('system unavailable'))
          : Promise.resolve(rows(table)),
    );

    await useNotificationStore
      .getState()
      .fetchNotifications(true);

    expect(
      useNotificationStore.getState().notifications,
    ).toEqual([existing]);

    expect(
      useNotificationStore.getState().isLoading,
    ).toBe(false);

    expect(
      useNotificationStore.getState().error,
    ).toContain('system unavailable');

    // Explicit retry.
    cloud.terminal.mockImplementation(
      (table: string) =>
        Promise.resolve(
          table === 'notifications'
            ? systemRows(existing)
            : rows(table),
        ),
    );

    await useNotificationStore
      .getState()
      .fetchNotifications(true);

    expect(
      useNotificationStore.getState().error,
    ).toBeNull();

    expect(
      useNotificationStore.getState().isLoading,
    ).toBe(false);

    expect(
      useNotificationStore.getState().notifications,
    ).toEqual([existing]);
  });

  it('ends loading when a notification read times out', async () => {
    const request = deferred<unknown>();

    cloud.terminal.mockImplementation(
      (table: string) =>
        table === 'notifications'
          ? request.promise
          : Promise.resolve(rows(table)),
    );

    const pending = useNotificationStore
      .getState()
      .fetchNotifications(true);

    await vi.advanceTimersByTimeAsync(0);

    expect(cloud.terminal).toHaveBeenCalledWith(
      'notifications',
      expect.objectContaining({
        userId: 'user-a',
      }),
    );

    await vi.advanceTimersByTimeAsync(6);
    await pending;

    expect(
      useNotificationStore.getState().isLoading,
    ).toBe(false);

    expect(
      useNotificationStore.getState().error,
    ).toContain('bounded timeout');

    // Settle the underlying mocked request as well.
    request.resolve(rows('notifications'));
  });

  it('keeps old-session completion from replacing current-session data and initializes the new account', async () => {
    const oldRequest = deferred<unknown>();

    const oldSession = makeNotification(
      '22222222-2222-4222-8222-222222222222',
      'Old session',
    );

    const currentSession = makeNotification(
      '33333333-3333-4333-8333-333333333333',
      'Current session',
    );

    let oldRequestStarted = false;

    cloud.terminal.mockImplementation(
      (
        table: string,
        context: { userId?: string },
      ) => {
        if (table !== 'notifications') {
          return Promise.resolve(rows(table));
        }

        if (context.userId === 'user-a') {
          oldRequestStarted = true;
          return oldRequest.promise;
        }

        if (context.userId === 'user-b') {
          return Promise.resolve(
            systemRows(currentSession),
          );
        }

        throw new Error(
          `Unexpected notification account: ${context.userId}`,
        );
      },
    );

    const pending = useNotificationStore
      .getState()
      .fetchNotifications(true);

    try {
      await vi.advanceTimersByTimeAsync(0);

      expect(oldRequestStarted).toBe(true);

      expect(
        useNotificationStore.getState().isLoading,
      ).toBe(true);

      // Change the authenticated account while A is pending.
      auth.user = {
        id: 'user-b',
        email: 'b@example.test',
      };

      oldRequest.resolve(systemRows(oldSession));

      await pending;

      // Allow the automatic new-account fetch to finish.
      await vi.advanceTimersByTimeAsync(0);

      await vi.waitFor(
        () => {
          expect(
            useNotificationStore.getState().notifications,
          ).toEqual([currentSession]);
        },
        {
          timeout: 100,
          interval: 1,
        },
      );

      expect(cloud.terminal).toHaveBeenCalledWith(
        'notifications',
        expect.objectContaining({
          userId: 'user-b',
        }),
      );

      expect(
        useNotificationStore.getState().notifications,
      ).not.toContainEqual(
        expect.objectContaining({
          id: oldSession.id,
        }),
      );

      expect(
        useNotificationStore.getState().isLoading,
      ).toBe(false);
    } finally {
      oldRequest.resolve(systemRows(oldSession));

      await vi.advanceTimersByTimeAsync(0);
      await pending;
    }
  });

  it('clears loading immediately when the active refresh is cancelled', async () => {
    const request = deferred<unknown>();

    const cancelledNotification = makeNotification(
      '44444444-4444-4444-8444-444444444444',
      'Cancelled response',
    );

    let requestStarted = false;

    cloud.terminal.mockImplementation(
      (
        table: string,
        context: { userId?: string },
      ) => {
        if (
          table === 'notifications' &&
          context.userId === 'user-a'
        ) {
          requestStarted = true;
          return request.promise;
        }

        return Promise.resolve(rows(table));
      },
    );

    const pending = useNotificationStore
      .getState()
      .fetchNotifications(true);

    try {
      await vi.advanceTimersByTimeAsync(0);

      expect(requestStarted).toBe(true);

      expect(
        useNotificationStore.getState().isLoading,
      ).toBe(true);

      useNotificationStore
        .getState()
        .cancelNotificationRefresh('user-a');

      expect(
        useNotificationStore.getState().isLoading,
      ).toBe(false);

      // Late response must not restore cancelled data.
      request.resolve(
        systemRows(cancelledNotification),
      );

      await pending;

      expect(
        useNotificationStore.getState().isLoading,
      ).toBe(false);

      expect(
        useNotificationStore.getState().notifications,
      ).toEqual([]);

      expect(
        useNotificationStore.getState().error,
      ).toBeNull();
    } finally {
      request.resolve(
        systemRows(cancelledNotification),
      );

      await vi.advanceTimersByTimeAsync(0);
      await pending;
    }
  });
});
