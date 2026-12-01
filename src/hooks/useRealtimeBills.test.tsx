// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const realtime = vi.hoisted(() => {
  const channels: any[] = [];
  const supabase = {
    channel(name: string) {
      const record: any = { name, handlers: [], removed: false, subscribed: false };
      const channel = {
        on(type: string, filter: unknown, callback: (payload: unknown) => void) {
          record.handlers.push({ type, filter, callback });
          return channel;
        },
        subscribe() {
          record.subscribed = true;
          return channel;
        },
      };
      record.channel = channel;
      channels.push(record);
      return channel;
    },
    removeChannel: vi.fn((channel: unknown) => {
      const record = channels.find((candidate) => candidate.channel === channel);
      if (record) record.removed = true;
      return Promise.resolve();
    }),
    from: vi.fn(() => { throw new Error('Unexpected Supabase request in useRealtimeBills test'); }),
    rpc: vi.fn(() => { throw new Error('Unexpected Supabase RPC in useRealtimeBills test'); }),
  };
  return { channels, supabase };
});

vi.mock('../lib/supabase', () => ({
  supabase: realtime.supabase,
  isSupabaseConfigured: false,
}));

import { LocaleProvider, useLocale } from './useLocale';
import { useRealtimeBills } from './useRealtimeBills';
import { useAuthStore } from '../store/useAuthStore';
import { useBillStore } from '../store/useBillStore';

const accountA = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'account-a@example.test',
  user_metadata: {},
};
const accountB = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'account-b@example.test',
  user_metadata: {},
};

const notifications: Array<{ title: string; options?: NotificationOptions }> = [];
class TestNotification {
  static permission = 'granted';

  constructor(title: string, options?: NotificationOptions) {
    notifications.push({ title, options });
  }
}

let root: Root | undefined;
let host: HTMLDivElement | undefined;

function RealtimeHarness() {
  useRealtimeBills();
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('en')}>Switch to English</button>;
}

function insertCallback(channel = realtime.channels[0]) {
  return channel.handlers.find((handler: any) =>
    handler.type === 'postgres_changes' && handler.filter?.event === 'INSERT'
  )?.callback as ((payload: unknown) => void) | undefined;
}

function shareInsert(receiverId: string) {
  return {
    eventType: 'INSERT',
    schema: 'public',
    table: 'bill_shares',
    commit_timestamp: '2026-12-01T12:00:00.000Z',
    errors: null,
    old: {},
    new: {
      id: '33333333-3333-4333-8333-333333333333',
      bill_id: '44444444-4444-4444-8444-444444444444',
      sender_id: accountA.id,
      receiver_id: receiverId,
      created_at: '2026-12-01T12:00:00.000Z',
    },
  };
}

async function mount(account: typeof accountA = accountA) {
  useAuthStore.setState({ user: account as never });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <LocaleProvider>
        <RealtimeHarness />
      </LocaleProvider>
    );
  });
}


beforeEach(() => {
  realtime.channels.length = 0;
  realtime.supabase.removeChannel.mockClear();
  notifications.length = 0;
  vi.stubGlobal('Notification', TestNotification);
  localStorage.clear();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  useBillStore.getState().resetSessionState();
  useAuthStore.setState({ user: null });
});

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = undefined;
  }
  host?.remove();
  host = undefined;
  useBillStore.getState().resetSessionState();
  useAuthStore.setState({ user: null });
  vi.unstubAllGlobals();
});

describe('useRealtimeBills realtime lifecycle', () => {
  it('keeps the account channel across locale changes and uses the latest locale', async () => {
    await mount();

    expect(realtime.channels).toHaveLength(1);
    expect(realtime.channels[0]).toMatchObject({
      name: `realtime-bills-${accountA.id}`,
      subscribed: true,
      removed: false,
    });
    const callback = insertCallback();
    expect(callback).toBeTypeOf('function');

    await act(async () => callback!(shareInsert(accountA.id)));
    expect(notifications.at(-1)?.options?.body).toBe('Bạn vừa nhận được một hóa đơn được chia sẻ!');

    await act(async () => {
      (host!.querySelector('button') as HTMLButtonElement).click();
    });

    expect(realtime.channels).toHaveLength(1);
    expect(realtime.supabase.removeChannel).not.toHaveBeenCalled();
    expect(realtime.channels[0].removed).toBe(false);

    await act(async () => callback!(shareInsert(accountA.id)));
    expect(notifications.at(-1)?.options?.body).toBe('You just received a new shared bill!');
  });

  it('cleans up on account switch and logout, rejects stale callbacks, and cleans up on unmount', async () => {
    await mount();
    const channelA = realtime.channels[0];
    const callbackA = insertCallback(channelA);
    expect(callbackA).toBeTypeOf('function');

    await act(async () => {
      useAuthStore.setState({ user: accountB as never });
    });

    expect(channelA.removed).toBe(true);
    expect(realtime.supabase.removeChannel).toHaveBeenCalledTimes(1);
    expect(realtime.channels).toHaveLength(2);
    const channelB = realtime.channels[1];
    const callbackB = insertCallback(channelB);
    expect(callbackB).toBeTypeOf('function');

    const notificationCountBeforeStaleCallback = notifications.length;
    await act(async () => callbackA!(shareInsert(accountA.id)));
    expect(notifications).toHaveLength(notificationCountBeforeStaleCallback);

    await act(async () => {
      useAuthStore.setState({ user: null });
    });
    expect(channelB.removed).toBe(true);
    expect(realtime.supabase.removeChannel).toHaveBeenCalledTimes(2);

    const notificationCountAfterLogout = notifications.length;
    await act(async () => callbackB!(shareInsert(accountB.id)));
    expect(notifications).toHaveLength(notificationCountAfterLogout);

    await act(async () => {
      useAuthStore.setState({ user: accountA as never });
    });
    expect(realtime.channels).toHaveLength(3);
    const channelAfterLogin = realtime.channels[2];
    expect(channelAfterLogin.removed).toBe(false);

    await act(async () => root!.unmount());
    root = undefined;
    expect(channelAfterLogin.removed).toBe(true);
    expect(realtime.supabase.removeChannel).toHaveBeenCalledTimes(3);
  });
});
