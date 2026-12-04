// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { PublicBillPage } from './PublicBillPage';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: mocks.rpc,
    from: mocks.from,
    functions: { invoke: mocks.invoke },
  },
}));

vi.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en' }),

  t: (key: string) => {
    const translations: Record<string, string> = {
      loading_public_bill: 'Loading bill',
      missing_public_bill: 'Bill unavailable',
      public_bill_error: 'Unable to load bill',
      home_link: 'Home',
    };

    return translations[key] ?? key;
  },
}));

vi.mock('../store/saveQueue', () => ({
  bounded: <T,>(request: PromiseLike<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('bounded timeout'));
      }, 5);

      Promise.resolve(request).then(
        (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    }),
}));

const BILL_ID = 'bill-1';
const VALID_TOKEN = 'a'.repeat(64);
const SECOND_TOKEN = 'b'.repeat(64);

const LEGACY_CACHE_KEY =
  `fairshare_public_bill_cache_${BILL_ID}`;

const createPublicBill = (title = 'Authorized bill') => ({
  id: BILL_ID,
  title,
  created_at: '2026-12-01T10:00:00.000Z',

  data: {
    id: BILL_ID,
    title,
    date: '2026-12-01T10:00:00.000Z',
    mode: 'SINGLE',
    currency: 'VND',
    splitMode: 'ITEMIZED',
    taxPercent: 0,
    tipPercent: 0,
    members: [],
    timelineMembers: [],
    items: [],
    expenses: [],
  },
});

describe('Public bill security and read reliability', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();

    vi.stubGlobal(
      'IS_REACT_ACT_ENVIRONMENT',
      true,
    );

    mocks.rpc.mockReset();
    mocks.from.mockReset();
    mocks.invoke.mockReset().mockResolvedValue({ data: null, error: new Error("QR unavailable") });

    mocks.from.mockImplementation(() => {
      throw new Error(
        'Public bill must not read database tables directly',
      );
    });

    localStorage.clear();
    sessionStorage.clear();

    host = document.createElement('div');
    document.body.appendChild(host);

    root = createRoot(host);
  });

  afterEach(() => {
    if (root) {
      act(() => root.unmount());
    }

    host?.remove();

    localStorage.clear();
    sessionStorage.clear();

    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const renderPage = async (
    token: string = VALID_TOKEN,
  ) => {
    await act(async () => {
      root.render(
        <PublicBillPage
          billId={BILL_ID}
          token={token}
        />,
      );
    });
  };

  const advanceTimeout = async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6);
    });
  };

  it('shows a bounded error when the secure RPC hangs', async () => {
    mocks.rpc.mockReturnValue(
      new Promise(() => {}),
    );

    await renderPage();
    await advanceTimeout();

    expect(host.textContent).toContain(
      'Unable to load bill',
    );

    expect(mocks.rpc).toHaveBeenCalledWith(
      'fairshare_get_public_bill',
      {
        p_bill_id: BILL_ID,
        p_token: VALID_TOKEN,
      },
    );

    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('never restores a legacy cached bill when the RPC times out', async () => {
    localStorage.setItem(
      LEGACY_CACHE_KEY,
      JSON.stringify({
        bill: createPublicBill('Cached private bill').data,
        profile: {
          account_number: 'TEST_PRIVATE_ACCOUNT',
        },
      }),
    );

    mocks.rpc.mockReturnValue(
      new Promise(() => {}),
    );

    await renderPage();
    await advanceTimeout();

    expect(host.textContent).toContain(
      'Unable to load bill',
    );

    expect(host.textContent).not.toContain(
      'Cached private bill',
    );

    expect(host.textContent).not.toContain(
      'TEST_PRIVATE_ACCOUNT',
    );

    expect(
      localStorage.getItem(LEGACY_CACHE_KEY),
    ).toBeNull();

    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects a missing token without sending a database request', async () => {
    await renderPage('');

    expect(host.textContent).toContain(
      'Bill unavailable',
    );

    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects an invalid token without sending a database request', async () => {
    await renderPage('invalid-token');

    expect(host.textContent).toContain(
      'Bill unavailable',
    );

    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('shows an unavailable state when the server denies the capability', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: null,
    });

    await renderPage();

    expect(host.textContent).toContain(
      'Bill unavailable',
    );

    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('loads an authorized bill without querying profiles or writing a legacy cache', async () => {
    mocks.rpc.mockResolvedValue({
      data: createPublicBill(),
      error: null,
    });

    await renderPage();

    expect(host.textContent).toContain(
      'Authorized bill',
    );

    expect(mocks.rpc).toHaveBeenCalledWith(
      'fairshare_get_public_bill',
      {
        p_bill_id: BILL_ID,
        p_token: VALID_TOKEN,
      },
    );

    expect(mocks.from).not.toHaveBeenCalled();

    expect(
      localStorage.getItem(LEGACY_CACHE_KEY),
    ).toBeNull();
  });

  it('does not display a bill returned for a different bill ID', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        ...createPublicBill('Wrong bill'),
        id: 'another-bill',
      },
      error: null,
    });

    await renderPage();

    expect(host.textContent).toContain(
      'Bill unavailable',
    );

    expect(host.textContent).not.toContain(
      'Wrong bill',
    );
  });

  it('discards the previous response after the token changes', async () => {
    type RpcResponse = {
      data: ReturnType<typeof createPublicBill> | null;
      error: null;
    };

    let resolvePrevious!: (
      response: RpcResponse,
    ) => void;

    mocks.rpc
      .mockImplementationOnce(
        () =>
          new Promise<RpcResponse>((resolve) => {
            resolvePrevious = resolve;
          }),
      )
      .mockResolvedValueOnce({
        data: null,
        error: null,
      });

    await renderPage(VALID_TOKEN);
    await renderPage(SECOND_TOKEN);

    expect(host.textContent).toContain(
      'Bill unavailable',
    );

    await act(async () => {
      resolvePrevious({
        data: createPublicBill('Stale private bill'),
        error: null,
      });
    });

    expect(host.textContent).not.toContain(
      'Stale private bill',
    );

    expect(host.textContent).toContain(
      'Bill unavailable',
    );

    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('fetches opted-in payment details only on explicit request and hides them after selection changes', async () => {
    const fixture = {
      ...createPublicBill(), paymentRecipientMemberId: 'owner',
      data: { ...createPublicBill().data, currency: 'RUB', paidByMemberId: 'owner',
        members: [{ id: 'owner', name: 'Owner', avatarColor: 'bg-blue-500' }, { id: 'payer', name: 'Payer', avatarColor: 'bg-green-500' }],
        items: [{ id: 'i1', name: 'Dinner', price: 9999999, quantity: 1, assignedMemberIds: ['owner','payer'] }],
      },
    };
    mocks.rpc.mockResolvedValueOnce({ data: fixture, error: null }).mockResolvedValueOnce({ data: { phone_number: '+70000000000', russia_bank: 'Test bank', russia_account_holder: 'Owner', russia_qr_url: 'PRIVATE_QR' }, error: null });
    await renderPage();
    const select = host.querySelector('select')!;
    await act(async () => { select.value = 'payer'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('+70000000000');
    const button = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('View payment details'))!;
    await act(async () => { button.click(); });
    expect(mocks.rpc).toHaveBeenLastCalledWith('fairshare_get_public_payment_details', { p_bill_id: BILL_ID, p_token: VALID_TOKEN, p_from_member_id: 'payer', p_to_member_id: 'owner' });
    expect(host.textContent).toContain('+70000000000');
    expect(host.textContent).not.toContain('PRIVATE_QR');
    expect(mocks.invoke).not.toHaveBeenCalled();
    await act(async () => { select.value = 'all'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.textContent).not.toContain('+70000000000');
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('loads the private RUB QR only for an opted-in capability and explicit details view', async () => {
    const fixture = {
      ...createPublicBill(), paymentRecipientMemberId: 'owner', paymentQrAllowed: true,
      data: { ...createPublicBill().data, currency: 'RUB', paidByMemberId: 'owner',
        members: [{ id: 'owner', name: 'Owner', avatarColor: 'bg-blue-500' }, { id: 'payer', name: 'Payer', avatarColor: 'bg-green-500' }],
        items: [{ id: 'i1', name: 'Dinner', price: 1000, quantity: 1, assignedMemberIds: ['owner','payer'] }],
      },
    };
    mocks.rpc.mockResolvedValueOnce({ data: fixture, error: null }).mockResolvedValueOnce({ data: { phone_number: '+70000000000' }, error: null });
    await renderPage();
    const select = host.querySelector('select')!;
    await act(async () => { select.value = 'payer'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(mocks.invoke).not.toHaveBeenCalled();
    const button = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('View payment details'))!;
    await act(async () => { button.click(); });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith('public-payment-qr', expect.objectContaining({ body: { billId: BILL_ID, token: VALID_TOKEN, fromId: 'payer', toId: 'owner' } }));
    expect(host.textContent).toContain('+70000000000');
    await act(async () => { select.value = 'all'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.textContent).not.toContain('+70000000000');
  });

  it('does not round a fractional VND payment into the VietQR amount', async () => {
    const fixture = {
      ...createPublicBill(), paymentRecipientMemberId: 'owner', paymentQrAllowed: true,
      data: { ...createPublicBill().data, currency: 'VND', paidByMemberId: 'owner',
        members: [{ id: 'owner', name: 'Owner', avatarColor: 'bg-blue-500' }, { id: 'payer', name: 'Payer', avatarColor: 'bg-green-500' }],
        items: [{ id: 'i1', name: 'Dinner', price: 101, quantity: 1, assignedMemberIds: ['owner','payer'] }],
      },
    };
    mocks.rpc.mockResolvedValueOnce({ data: fixture, error: null }).mockResolvedValueOnce({ data: { bank_name: 'VCB', account_number: '1234567890' }, error: null });
    await renderPage();
    const select = host.querySelector('select')!;
    await act(async () => { select.value = 'payer'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    const button = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('View payment details'))!;
    await act(async () => { button.click(); });
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://img.vietqr.io/image/VCB-1234567890-compact2.png');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

});