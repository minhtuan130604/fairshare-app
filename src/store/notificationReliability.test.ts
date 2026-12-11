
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
  ack: vi.fn(),
  readWrite: vi.fn(),
  identities: vi.fn(),
  selections: [] as Array<{ table: string; fields: string }>,
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (name: string) => {
      if (name === 'fairshare_acknowledge_notification') return cloud.ack();
      if (name !== 'fairshare_list_received_share_refs') throw new Error(`Unexpected RPC: ${name}`);
      return cloud.terminal('bill_shares', { userId: auth.user?.id });
    },
    from: (table: string) => {
      const context: { userId?: string } = {};
      const query: any = {};

      for (const method of [
        'order',
        'limit',
        'not',
        'in',
      ]) {
        query[method] = vi.fn(() => query);
      }

      query.update = (payload: unknown) => ({
        eq: (field: string, owner: string) => ({
          in: (column: string, ids: string[]) => ({
            then: (resolve: (v: unknown) => void) => {
              cloud.readWrite({ payload, field, owner, column, ids });
              resolve({ data: null, error: null });
            },
          }),
        }),
      });

      query.select = vi.fn((fields: string) => {
        cloud.selections.push({ table, fields });
        return query;
      });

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

vi.mock('../lib/accountIdentity', () => ({ getAccountIdentities: cloud.identities }));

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
    acknowledgedAt: null,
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
        data: notification.data ?? null,
        acknowledged_at: notification.acknowledgedAt ?? null,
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
  cloud.identities.mockReset().mockResolvedValue([]);
  cloud.selections.length = 0;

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

  it('batches sender identities for invitations and shared bills without profile reads', async () => {
    const sender = '11111111-1111-4111-8111-111111111111';
    cloud.terminal.mockImplementation((table: string) => Promise.resolve({
      error: null,
      data: table === 'friendships' ? [{ id: 'invite', user_id: sender, friend_email: 'recipient@example.test' }]
        : table === 'bill_shares' ? [{ id: 'share', sender_id: sender, bill: { id: 'bill', title: 'Trip' } }]
        : [],
    }));
    cloud.identities.mockResolvedValue([{ id: sender, display_name: 'Verified sender' }]);
    await useNotificationStore.getState().fetchNotifications(true);
    expect(cloud.identities).toHaveBeenCalledTimes(1);
    expect(cloud.identities).toHaveBeenCalledWith([sender]);
    expect(cloud.selections.every(row => row.table !== 'profiles' && !row.fields.includes('profiles!'))).toBe(true);
    const notifications = useNotificationStore.getState().notifications;
    expect(notifications).toHaveLength(2);
    expect(notifications.every(row => row.description.includes('Verified sender'))).toBe(true);
  });

  it('deduplicates stored and derived share/reply events during full and forced refreshes', async () => {
    const sender = '11111111-1111-4111-8111-111111111111';
    const stored = [
      { id: 'stored-share', type: 'bill_shared', data: { shareId: 'share', billId: 'bill' }, is_read: true },
      { id: 'stored-reply', type: 'support_reply', data: { messageId: 'message' }, is_read: false },
      { id: 'transfer', type: 'transfer_reported', data: { billId: 'bill' }, is_read: false },
    ];
    cloud.terminal.mockImplementation((table: string) => Promise.resolve({
      error: null,
      data: table === 'bill_shares' ? [{ id: 'share', sender_id: sender, bill: { id: 'bill', title: 'Trip' } }]
        : table === 'support_messages' ? [{ id: 'message', admin_reply: 'Reply' }]
        : table === 'notifications' ? stored : [],
    }));
    cloud.identities.mockResolvedValue([{ id: sender, display_name: 'Verified sender' }]);
    await useNotificationStore.getState().fetchNotifications(true);
    const check = () => {
      const notifications = useNotificationStore.getState().notifications;
      expect(notifications).toHaveLength(3);
      expect(notifications).toContainEqual(expect.objectContaining({ id: 'bill_shared:share', isRead: true }));
      expect(notifications).toContainEqual(expect.objectContaining({ id: 'support_reply:message' }));
      expect(notifications).toContainEqual(expect.objectContaining({ id: 'transfer' }));
    };
    check();
    await useNotificationStore.getState().fetchNotifications(true);
    check();
  });

  it('persists read status for the server row behind a merged shared bill', async () => {
    cloud.readWrite.mockClear();
    cloud.terminal.mockImplementation((table: string) => Promise.resolve({
      error: null,
      data: table === 'bill_shares' ? [{ id: 'share', bill: { id: 'bill', title: 'Trip' } }]
        : table === 'notifications'
          ? [{ id: 'stored-share', type: 'bill_shared', data: { shareId: 'share' }, is_read: false }]
          : [],
    }));
    await useNotificationStore.getState().fetchNotifications();
    useNotificationStore.getState().markAsRead('bill_shared:share');
    await vi.advanceTimersByTimeAsync(0);
    expect(cloud.readWrite).toHaveBeenCalledWith(expect.objectContaining({ ids: ['stored-share'], owner: 'user-a' }));
    await useNotificationStore.getState().fetchNotifications(true);
    expect(useNotificationStore.getState().notifications[0].isRead).toBe(true);
  });

  it('keeps notifications with neutral names after identity failure and retries enrichment', async () => {
    const sender = '11111111-1111-4111-8111-111111111111';
    cloud.terminal.mockImplementation((table: string) => Promise.resolve({
      error: null,
      data: table === 'friendships' ? [{ id: 'invite', user_id: sender, friend_email: 'recipient@example.test' }] : [],
    }));
    cloud.identities.mockRejectedValueOnce(new Error('identity unavailable'));
    await useNotificationStore.getState().fetchNotifications(true);
    expect(useNotificationStore.getState().notifications).toEqual([
      expect.objectContaining({ id: 'friend_request:invite', description: 'Bạn mới muốn kết bạn với bạn' }),
    ]);
    expect(useNotificationStore.getState().isLoading).toBe(false);
    expect(useNotificationStore.getState().error).toBeNull();
    cloud.identities.mockResolvedValue([{ id: sender, display_name: 'Verified sender' }]);
    await useNotificationStore.getState().fetchNotifications(true);
    expect(cloud.identities).toHaveBeenCalledTimes(2);
    expect(useNotificationStore.getState().notifications[0].description).toContain('Verified sender');
  });

  it('ignores a sender lookup completed after cancellation', async () => {
    const sender = '11111111-1111-4111-8111-111111111111';
    const pendingIdentity = deferred<unknown>();
    cloud.terminal.mockImplementation((table: string) => Promise.resolve({
      error: null,
      data: table === 'friendships' ? [{ id: 'invite', user_id: sender }] : [],
    }));
    cloud.identities.mockReturnValue(pendingIdentity.promise);
    const request = useNotificationStore.getState().fetchNotifications(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(cloud.identities).toHaveBeenCalledTimes(1);
    useNotificationStore.getState().cancelNotificationRefresh('user-a');
    auth.user = { id: 'user-b', email: 'b@example.test' };
    pendingIdentity.resolve([{ id: sender, display_name: 'Old sender' }]);
    await request;
    expect(useNotificationStore.getState().notifications).toEqual([]);
    expect(useNotificationStore.getState().isLoading).toBe(false);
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


describe('P11C.6 acknowledgment transport', () => {
  const critical = (): AppNotification => ({ ...makeNotification('11111111-1111-4111-8111-111111111111', 'Critical'), data: { source: 'admin_broadcast_v2', display_type: 'critical', requires_acknowledgment: true } });
  it('maps acknowledgment in full and fast refreshes', async () => {
    const n = { ...critical(), acknowledgedAt: '2026-12-08T00:00:00Z' };
    cloud.terminal.mockImplementation((table: string) => Promise.resolve(table === 'notifications' ? systemRows(n) : rows(table)));
    await useNotificationStore.getState().fetchNotifications();
    expect(useNotificationStore.getState().notifications[0].acknowledgedAt).toBe(n.acknowledgedAt);
    await useNotificationStore.getState().fetchNotifications(true);
    expect(useNotificationStore.getState().notifications[0].acknowledgedAt).toBe(n.acknowledgedAt);
    expect(cloud.selections.filter(s => s.table === 'notifications').every(s => s.fields.includes('acknowledged_at'))).toBe(true);
  });
  it('only writes acknowledgment after RPC success, supports retry and duplicate confirmation', async () => {
    useNotificationStore.setState({ ownerId: 'user-a', notifications: [critical()] });
    cloud.ack.mockReset().mockResolvedValueOnce({ data: null, error: { code: 'FAILED' } }).mockResolvedValueOnce({ data: '2026-12-08T00:00:00Z', error: null });
    useNotificationStore.getState().markAllAsRead();
    expect(useNotificationStore.getState().notifications[0].acknowledgedAt).toBeNull();
    await expect(useNotificationStore.getState().acknowledgeNotification(critical().id)).rejects.toThrow();
    expect(useNotificationStore.getState().notifications[0].acknowledgedAt).toBeNull();
    await useNotificationStore.getState().acknowledgeNotification(critical().id);
    await useNotificationStore.getState().acknowledgeNotification(critical().id);
    expect(cloud.ack).toHaveBeenCalledTimes(2);
    expect(useNotificationStore.getState().notifications[0].acknowledgedAt).toBe('2026-12-08T00:00:00Z');
  });
  it('rejects late acknowledgment after an account switch', async () => {
    const request = deferred<{ data: string; error: null }>();
    useNotificationStore.setState({ ownerId: 'user-a', notifications: [critical()] });
    cloud.ack.mockReset().mockReturnValue(request.promise);
    const pending = useNotificationStore.getState().acknowledgeNotification(critical().id);
    auth.user = { id: 'user-b', email: 'b@example.test' };
    useNotificationStore.setState({ ownerId: 'user-b', notifications: [critical()] });
    request.resolve({ data: '2026-12-08T00:00:00Z', error: null });
    await expect(pending).rejects.toThrow('STALE_SESSION');
    expect(useNotificationStore.getState().notifications[0].acknowledgedAt).toBeNull();
  });
});

it('executes owner-scoped read writes for single and bulk actions and skips synthetic rows', async () => {
  cloud.readWrite.mockClear();
  const first = makeNotification('uuid-a', 'first');
  const second = makeNotification('uuid-b', 'second');
  useNotificationStore.setState({ ownerId: 'user-a', notifications: [first, second, { ...first, id: 'friend_request:1' }] });
  useNotificationStore.getState().markAsRead(first.id);
  useNotificationStore.getState().markAllAsRead();
  await vi.advanceTimersByTimeAsync(0);
  const expected = { payload: { is_read: true }, field: 'user_id', owner: 'user-a', column: 'id' };
  expect(cloud.readWrite.mock.calls).toEqual([[{ ...expected, ids: [first.id] }], [{ ...expected, ids: [second.id] }]]);
});
