// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { baselineBill, baselineExpense } from './test/fixtures/financialBaseline';
import { deferred } from './test/fixtures/persistence';
import { LocaleProvider, useLocale, t } from './hooks/useLocale';
import type { User } from '@supabase/supabase-js';
import type { BillSession } from './types/bill';

// Exercise the actual App conditional mounts and actual form components. Only
// unrelated panels, auth, cloud, storage uploads and OCR transport are replaced.
const boundary = vi.hoisted(() => ({ recognize: vi.fn(), addItem: vi.fn(), updateItem: vi.fn(), updateExpenseItem: vi.fn() }));
vi.mock('framer-motion', async () => {
  const { createElement } = await import('react');
  const element = (tag: string) => ({ initial: _initial, animate: _animate, exit: _exit, transition: _transition, ...props }: Record<string, unknown>) => createElement(tag, props);
  return { motion: { article: element('article'), div: element('div') }, AnimatePresence: ({ children }: { children: import('react').ReactNode }) => children, useReducedMotion: () => true };
});
vi.mock('./lib/supabase', () => ({ supabase: {
  auth: { onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
  removeChannel: vi.fn(),
} }));
vi.mock('./lib/storage', () => ({ uploadProfileImage: vi.fn() }));
vi.mock('./utils/ocr', () => ({ recognizeReceipt: (...args: unknown[]) => boundary.recognize(...args) }));
vi.mock('./hooks/useAutoSaveBill', () => ({ useAutoSaveBill: () => ({ status: 'idle', syncError: null }) }));
vi.mock('./hooks/useRealtimeBills', () => ({ useRealtimeBills: () => {} }));
vi.mock('./store/useAuthStore', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create(() => ({ user: {
    id: 'synthetic-owner', user_metadata: {}, app_metadata: {}, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z',
  }, isTransitioning: false })) };
});
vi.mock('./store/useProfileStore', async () => {
  const { create } = await import('zustand');
  return { useProfileStore: create(() => ({
    profile: { id: 'synthetic-owner', display_name: 'Original profile', bank_name: '', account_number: '', account_holder: '' },
    saveProfile: vi.fn(), isLoading: false,
  })) };
});
vi.mock('./store/useBillStore', async () => {
  const { create } = await import('zustand');
    return {
    captureBillSession: () => 0,
    isBillSessionCurrent: () => true,
    captureBillHydrationGuard: () => () => true,
    applyRemoteBillUpdate: vi.fn(),
    useBillStore: create(() => ({
    currentBill: null as BillSession | null, theme: 'light', isSyncing: false, savedGroups: [],
    addItem: boundary.addItem, updateItem: boundary.updateItem, updateExpenseItem: boundary.updateExpenseItem,
    updateTax: vi.fn(), updateTip: vi.fn(),
    removeItem: vi.fn(), toggleMemberOnItem: vi.fn(), assignAllMembersToItem: vi.fn(),
    importBillFromURL: vi.fn(), loadBillFromHistory: vi.fn(), initializeNewBill: vi.fn(), updateBillTitle: vi.fn(),
    syncProfileToMember: vi.fn(), updateExpense: vi.fn(), removeExpense: vi.fn(), addItemToExpense: vi.fn(), addMember: vi.fn(), applyGroupToBill: vi.fn(),
  })) };
});
vi.mock('./components/layout/Header', () => ({ Header: ({ onNavigate }: { onNavigate: (page: string) => void }) => {
  const { setLocale } = useLocale();
  return <nav><button onClick={() => onNavigate('history')}>test history</button><button onClick={() => onNavigate('workspace')}>test workspace</button><button onClick={() => onNavigate('profile')}>test profile</button><button onClick={() => setLocale('ru')}>test locale</button></nav>;
} }));
vi.mock('./components/layout/MobileNav', () => ({ MobileNav: ({ onTabChange }: { onTabChange: (tab: string) => void }) => <nav><button onClick={() => onTabChange('members')}>test members</button><button onClick={() => onTabChange('items')}>test items</button></nav> }));
vi.mock('./pages/HistoryPage', () => ({ HistoryPage: () => <div>History stub</div> }));
vi.mock('./pages/GroupsPage', () => ({ GroupsPage: () => null }));
vi.mock('./pages/PublicBillPage', () => ({ PublicBillPage: () => null }));
vi.mock('./components/auth/LandingPage', () => ({ LandingPage: () => null }));
vi.mock('./components/auth/ResetPasswordPage', () => ({ ResetPasswordPage: () => null }));
vi.mock('./components/layout/EmptyBillState', () => ({ EmptyBillState: () => null }));
vi.mock('./components/layout/BillControls', () => ({ BillControls: () => null }));
vi.mock('./components/layout/Footer', () => ({ Footer: () => null }));
vi.mock('./components/members/MemberManager', () => ({ MemberManager: () => null }));
vi.mock('./components/support/SupportWidget', () => ({ SupportWidget: () => null }));
vi.mock('./components/summary/LiveReceiptCard', () => ({ LiveReceiptCard: () => null }));
vi.mock('./components/summary/DebtSettlementFlow', () => ({ DebtSettlementFlow: () => null }));
vi.mock('./components/summary/ActionButtons', () => ({ ActionButtons: () => null }));
vi.mock('./components/summary/ShareModal', () => ({ ShareModal: () => null }));
vi.mock('./components/summary/LuckyRouletteModal', () => ({ LuckyRouletteModal: () => null }));
import { App } from './App';
import { ScanReceiptModal } from './components/items/ScanReceiptModal';
import { useBillStore } from './store/useBillStore';
import { useProfileStore } from './store/useProfileStore';

import { useAuthStore } from './store/useAuthStore';
import { uploadProfileImage } from './lib/storage';

const initialUser: User = {
  id: 'synthetic-owner',
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-01-01T00:00:00.000Z',
};
const secondUser: User = {
  id: 'other-owner',
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-01-02T00:00:00.000Z',
};
let root: Root;
let host: HTMLDivElement;
const click = (node: Element | null) => act(async () => { (node as HTMLElement).click(); });
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(node => node.textContent === label)!;
const names = () => Array.from(host.querySelectorAll<HTMLInputElement>('input[id="item-name"]'));
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    // Bypass React's value tracker to dispatch a real controlled-input change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
vi.mock('./pages/HomePage', () => ({ HomePage: () => null }));
async function mountApp() {
  await act(async () => root.render(<LocaleProvider><App /></LocaleProvider>));
  await click(button('test workspace'));
}
async function openProfilePage() {
  await click(button('test profile'));
  await act(async () => { await import('./pages/ProfilePage'); });
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks(); localStorage.clear(); localStorage.setItem('app-locale', 'en');
  window.history.replaceState(null, '', '/?neo-blue=0'); // This suite documents the legacy two-mount workspace.
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden in draft baseline'); }));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:synthetic'); vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  useBillStore.setState({ currentBill: baselineBill(), theme: 'light' });
  useAuthStore.setState({ user: initialUser });
  useProfileStore.setState({ profile: { id: 'synthetic-owner', display_name: 'Original profile', bank_name: '', account_number: '', account_holder: '' } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.classList.remove('dark'); window.history.replaceState(null, '', '/'); });

it('App mounts independent desktop/mobile QuickAdd drafts; mobile tab change destroys only mobile draft', async () => {
  await mountApp(); expect(names()).toHaveLength(2);
  await type(names()[0], 'Desktop draft'); await type(names()[1], 'Mobile draft');
  await click(button('test members')); expect(names()).toHaveLength(1); expect(names()[0].value).toBe('Desktop draft');
  await click(button('test items')); expect(names().map(node => node.value)).toEqual(['Desktop draft', '']);
  expect(boundary.addItem).not.toHaveBeenCalled();
});

it('App page navigation unmounts and loses both QuickAdd drafts', async () => {
  await mountApp(); await type(names()[0], 'Unsubmitted');
  await click(button('test history')); expect(names()).toHaveLength(0);
  await click(button('test workspace')); expect(names().map(node => node.value)).toEqual(['', '']);
  expect(boundary.addItem).not.toHaveBeenCalled();
});

it('locale/theme/resize retain mounted drafts; desktop and mobile drafts stay separate', async () => {
  await mountApp(); await type(names()[0], 'Desktop only'); await type(names()[1], 'Mobile only');
  await click(button('test locale'));
  await act(async () => useBillStore.setState({ theme: 'dark' }));
  const previousWidth = window.innerWidth;
  try {
    for (const width of [390, 1440, 390]) {
      await act(async () => { window.innerWidth = width; window.dispatchEvent(new Event('resize')); });
      expect(names().map(node => node.value)).toEqual(['Desktop only', 'Mobile only']);
    }
  } finally { window.innerWidth = previousWidth; }
  expect(document.documentElement.classList.contains('dark')).toBe(true);
  // happy-dom has no CSS layout: this proves instance identity, not visual visibility.
});

it('switching bill keeps QuickAdd local draft and submitting would target the new bill', async () => {
  await mountApp(); await type(names()[0], 'Draft from A');
  await act(async () => useBillStore.setState({ currentBill: baselineBill({ id: 'synthetic-b' }) }));
  expect(names()[0].value).toBe('Draft from A');
  await type(host.querySelector<HTMLInputElement>('#item-price')!, '123');
  await act(async () => host.querySelector('.quick-add-form form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(boundary.addItem).toHaveBeenCalledWith(expect.objectContaining({ name: 'Draft from A', price: 123 }));
  expect(useBillStore.getState().currentBill!.id).toBe('synthetic-b');
});


it('item edit survives locale/theme and same-ID hydrate, but disclosure cancels its draft', async () => {
  await mountApp();

  // Expand the item to reveal the Edit action.
  await click(host.querySelector('.assignment-summary'));

  // Open the new P3B Bottom Sheet.
  await click(
    host.querySelector('.assignment-item-actions button')
  );

  // The sheet uses createPortal, so it lives under document.body.
  const edit = () =>
    document.querySelector<HTMLInputElement>(
      '.item-form-sheet input'
    );

  expect(edit()).not.toBeNull();
  expect(document.querySelector('.item-sheet-category')).toBeNull();

  // Modify local draft without saving.
  await type(edit()!, 'Local item draft');

  // Locale changes must not discard the mounted draft.
  await click(button('test locale'));

  // Simulate a same-ID cloud hydrate and theme update.
  await act(async () =>
    useBillStore.setState({
      currentBill: baselineBill({
        items: [
          {
            ...baselineBill().items[0],
            name: 'Cloud item',
          },
        ],
      }),
      theme: 'dark',
    })
  );

  expect(edit()?.value).toBe('Local item draft');

  // Collapsing the item closes the editor and discards its draft.
  await click(host.querySelector('.assignment-summary'));

  expect(edit()).toBeNull();

  // Nothing should have been written back to the store.
  expect(boundary.updateItem).not.toHaveBeenCalled();
});


it('mobile timeline item draft survives disclosure and locale changes but is discarded when leaving the workspace', async () => {
  useBillStore.setState({
    currentBill: baselineBill({
      mode: 'TIMELINE',
      expenses: [baselineExpense()],
    }),
  });

  await mountApp();

  const mobileFlow = () =>
    host.querySelector<HTMLElement>(
      '.group-bills-mobile-flow'
    );

  const expenseSummary = () =>
    mobileFlow()?.querySelector<HTMLButtonElement>(
      '.group-bills-expense-card__summary'
    ) ?? null;

  const itemSummary = () =>
    mobileFlow()?.querySelector<HTMLButtonElement>(
      '.timeline-item-summary'
    ) ?? null;

  const editInput = () =>
    mobileFlow()?.querySelector<HTMLInputElement>(
      '.timeline-item-edit input'
    ) ?? null;

  expect(mobileFlow()).not.toBeNull();
  expect(expenseSummary()).not.toBeNull();

  // Expense cards are collapsed by default.
  expect(
    expenseSummary()?.getAttribute('aria-expanded')
  ).toBe('false');

  await click(expenseSummary());

  expect(itemSummary()).not.toBeNull();

  await click(itemSummary());

  await click(
    mobileFlow()!.querySelector(
      '.timeline-item-footer button'
    )
  );

  expect(editInput()).not.toBeNull();

  await type(editInput()!, 'Mobile timeline edit');

  // Item disclosure must preserve the local draft.
  await click(itemSummary());
  await click(itemSummary());

  expect(editInput()?.value).toBe(
    'Mobile timeline edit'
  );

  // Changing the UI language must preserve the draft.
  await click(button('test locale'));

  expect(editInput()?.value).toBe(
    'Mobile timeline edit'
  );

  // Group Bills uses a continuous mobile workspace.
  // Leaving the workspace unmounts the timeline.
  await click(button('test history'));

  expect(mobileFlow()).toBeNull();

  await click(button('test workspace'));

  expect(mobileFlow()).not.toBeNull();

  expect(
    expenseSummary()?.getAttribute('aria-expanded')
  ).toBe('false');

  await click(expenseSummary());
  await click(itemSummary());

  // The unsubmitted draft must not reappear.
  expect(editInput()).toBeNull();

  expect(
    boundary.updateExpenseItem
  ).not.toHaveBeenCalled();
});

it('collapsing a timeline expense unmounts item edits while preserving its add-item draft', async () => {
  useBillStore.setState({
    currentBill: baselineBill({
      mode: 'TIMELINE',
      expenses: [baselineExpense()],
    }),
  });

  await mountApp();

  const expenseCard = () =>
    host.querySelector<HTMLElement>(
      '.workspace-columns .group-bills-expense-card'
    );

  const expenseSummary = () =>
    expenseCard()?.querySelector<HTMLButtonElement>(
      '.group-bills-expense-card__summary'
    ) ?? null;

  const itemSummary = () =>
    expenseCard()?.querySelector<HTMLButtonElement>(
      '.timeline-item-summary'
    ) ?? null;

  const editInput = () =>
    expenseCard()?.querySelector<HTMLInputElement>(
      '.timeline-item-edit input'
    ) ?? null;

  expect(expenseCard()).not.toBeNull();

  expect(
    expenseSummary()?.getAttribute('aria-expanded')
  ).toBe('false');

  // Open the expense before accessing its items.
  await click(expenseSummary());
  await click(itemSummary());

  await click(
    expenseCard()!.querySelector(
      '.timeline-item-footer button'
    )
  );

  expect(editInput()).not.toBeNull();

  await type(
    editInput()!,
    'Edit lost on expense collapse'
  );

  expect(editInput()?.value).toBe(
    'Edit lost on expense collapse'
  );

  // Collapsing the entire expense unmounts item rows.
  await click(expenseSummary());

  expect(itemSummary()).toBeNull();
  expect(editInput()).toBeNull();

  // Reopening must not restore the discarded item edit.
  await click(expenseSummary());
  await click(itemSummary());

  expect(editInput()).toBeNull();

  // Open the expense-level add-item form.
  const addButton =
    expenseCard()!.querySelector<HTMLButtonElement>(
      '.group-bills-expense-card__add-item'
    );

  expect(addButton).not.toBeNull();

  await click(addButton);

  const addInput = () =>
    expenseCard()?.querySelector<HTMLInputElement>(
      '.group-bills-expense-card__details form input'
    ) ?? null;

  expect(addInput()).not.toBeNull();

  await type(addInput()!, 'Leg add draft');

  expect(addInput()?.value).toBe('Leg add draft');

  // The form unmounts, but its parent retains local state.
  await click(expenseSummary());

  expect(addInput()).toBeNull();

  await click(expenseSummary());

  expect(addInput()).not.toBeNull();
  expect(addInput()?.value).toBe('Leg add draft');

  // Neither draft should have been submitted.
  expect(
    boundary.updateExpenseItem
  ).not.toHaveBeenCalled();

    expect(
    useBillStore.getState().addItemToExpense
  ).not.toHaveBeenCalled();
});

it('same-account hydration updates the inactive profile draft', async () => {
  await mountApp();
  await openProfilePage();

  const editTrigger = () =>
    host.querySelector<HTMLButtonElement>(
      '.neo-profile-edit-trigger'
    );

  await act(async () =>
    useProfileStore.setState(state => ({
      profile: {
        ...state.profile!,
        display_name: 'Latest profile',
      },
    }))
  );

  expect(editTrigger()).not.toBeNull();

  await click(editTrigger());

  const name = host.querySelector<HTMLInputElement>(
    '[data-testid="profile-display-name"]'
  );

  expect(name).not.toBeNull();
  expect(name!.value).toBe('Latest profile');

  await click(
    host.querySelector<HTMLButtonElement>(
      '.neo-profile-close'
    )
  );

  expect(
    vi.mocked(useProfileStore.getState().saveProfile)
  ).not.toHaveBeenCalled();
});

it('profile dialog protects its draft from same-account hydration and rehydrates on reopen', async () => {
  await mountApp(); await openProfilePage();
  const editTrigger = () => host.querySelector<HTMLButtonElement>('.neo-profile-edit-trigger');
  await click(editTrigger());
  const dialog = () => host.querySelector<HTMLElement>('.neo-profile-dialog[role="dialog"]');
  const name = () => dialog()?.querySelector<HTMLInputElement>('[data-testid="profile-display-name"]') ?? null;

  expect(dialog()).not.toBeNull();
  expect(name()).not.toBeNull();
  await type(name()!, 'Local profile draft');
  await click(button('test locale'));
  await act(async () => useBillStore.setState({ theme: 'dark' }));
  await act(async () => useProfileStore.setState(state => ({ profile: { ...state.profile!, display_name: 'Cloud profile' } })));
  expect(name()!.value).toBe('Local profile draft');

  await click(dialog()?.querySelector<HTMLButtonElement>('.neo-profile-close') ?? null);
  await click(editTrigger());
  expect(dialog()).not.toBeNull();
  expect(name()).not.toBeNull();
  expect(name()!.value).toBe('Cloud profile');
  expect(vi.mocked(useProfileStore.getState().saveProfile)).not.toHaveBeenCalled();
});

it('account changes close profile editing and never reuse the previous account draft', async () => {
  await mountApp(); await openProfilePage();
  const editTrigger = () => host.querySelector<HTMLButtonElement>('.neo-profile-edit-trigger');
  await click(editTrigger());
  const dialog = () => host.querySelector<HTMLElement>('.neo-profile-dialog[role="dialog"]');
  const name = () => dialog()?.querySelector<HTMLInputElement>('[data-testid="profile-display-name"]') ?? null;
  expect(dialog()).not.toBeNull();
  expect(name()).not.toBeNull();
  await type(name()!, 'Previous account draft');

  await act(async () => useAuthStore.setState({ user: secondUser }));
  expect(dialog()).toBeNull();
  expect(host.textContent).not.toContain('Previous account draft');

  // The old profile remains in the store until the new account profile arrives.
  await click(button('test profile'));
  await click(editTrigger());
  expect(name()).not.toBeNull();
  expect(name()!.value).toBe('');
  await click(dialog()?.querySelector<HTMLButtonElement>('.neo-profile-close') ?? null);

  await act(async () => useProfileStore.setState({ profile: { id: 'other-owner', display_name: 'Other account', bank_name: '', account_number: '', account_holder: '' } }));
  await click(editTrigger());
  expect(dialog()).not.toBeNull();
  expect(name()!.value).toBe('Other account');
});

it('late profile save failure cannot affect a reopened dialog', async () => {
  const pending = deferred<boolean>();
  const saveProfile = vi.mocked(useProfileStore.getState().saveProfile);
  saveProfile.mockReturnValueOnce(pending.promise);

  await mountApp(); await openProfilePage();
  const editTrigger = () => host.querySelector<HTMLButtonElement>('.neo-profile-edit-trigger');
  const dialog = () => host.querySelector<HTMLElement>('.neo-profile-dialog[role="dialog"]');
  const name = () => dialog()?.querySelector<HTMLInputElement>('[data-testid="profile-display-name"]') ?? null;
  const saveButton = () => dialog()?.querySelector<HTMLButtonElement>('.neo-profile-edit-fields button') ?? null;
  await click(editTrigger());
  await type(name()!, 'Late failure draft');
  await click(saveButton());
  await click(dialog()?.querySelector<HTMLButtonElement>('.neo-profile-close') ?? null);
  await click(editTrigger());
  expect(name()!.value).toBe('Original profile');

  await act(async () => pending.reject(new Error('late failure')));
  expect(dialog()).not.toBeNull();
  expect(host.textContent).not.toContain(t('saveError', 'en'));
});

it('late profile save completion cannot close or update the new account dialog', async () => {
  const pending = deferred<boolean>();
  const saveProfile = vi.mocked(useProfileStore.getState().saveProfile);
  saveProfile.mockReturnValueOnce(pending.promise);

  await mountApp(); await openProfilePage();
  const editTrigger = () => host.querySelector<HTMLButtonElement>('.neo-profile-edit-trigger');
  const dialog = () => host.querySelector<HTMLElement>('.neo-profile-dialog[role="dialog"]');
  const name = () => dialog()?.querySelector<HTMLInputElement>('[data-testid="profile-display-name"]') ?? null;
  const saveButton = () => dialog()?.querySelector<HTMLButtonElement>('.neo-profile-edit-fields button') ?? null;
  await click(editTrigger());
  await type(name()!, 'Old account completion');
  await click(saveButton());

  await act(async () => {
    useAuthStore.setState({ user: secondUser });
    useProfileStore.setState({ profile: { id: 'other-owner', display_name: 'Other account', bank_name: '', account_number: '', account_holder: '' } });
  });
  expect(dialog()).toBeNull();
  await click(button('test profile'));
  await click(editTrigger());
  expect(name()!.value).toBe('Other account');

  await act(async () => pending.resolve(true));
  expect(dialog()).not.toBeNull();
  expect(name()!.value).toBe('Other account');
  expect(host.textContent).not.toContain('Saved!');
});


function OcrHarness({ onClose = () => {}, expenseId }: { onClose?: () => void; expenseId?: string }) {
  const { setLocale } = useLocale();
  return <><button onClick={() => setLocale('ru')}>test locale</button><ScanReceiptModal isOpen onClose={onClose} expenseId={expenseId} /></>;
}
async function mountOcr(onClose?: () => void) {
  await act(async () => root.render(<LocaleProvider><OcrHarness onClose={onClose} /></LocaleProvider>));
}
async function scan() {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]');
  expect(input).not.toBeNull();
  await act(async () => {
    Object.defineProperty(input!, 'files', { configurable: true, value: [new File(['synthetic'], 'test.png', { type: 'image/png' })] });
    input!.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const recognition = { result: { items: [{ name: 'OCR synthetic item', price: 123, quantity: 1 }], text: '', confidence: 100 }, lang: { id: 'en', label: 'English' } };
// happy-dom does not implement a real MediaStream; model only the video
// attachment boundary while exercising the component's real lifecycle.
const mockCameraVideoAttachment = () => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'srcObject');
  const attached = new WeakMap<HTMLVideoElement, MediaStream | null>();
  Object.defineProperty(HTMLVideoElement.prototype, 'srcObject', {
    configurable: true,
    get(this: HTMLVideoElement) { return attached.get(this) ?? null; },
    set(this: HTMLVideoElement, value: MediaStream | null) { attached.set(this, value); },
  });
  return () => {
    if (descriptor) Object.defineProperty(HTMLVideoElement.prototype, 'srcObject', descriptor);
    else Reflect.deleteProperty(HTMLVideoElement.prototype, 'srcObject');
  };
};
it('attaches the camera to the mounted video, waits for a frame, and stops on close', async () => {
  const restore = mockCameraVideoAttachment();
  try {
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    await mountOcr();
    await click(button('Camera'));
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    const video = host.querySelector('video')!;
    expect(video).not.toBeNull();
    expect(video.srcObject).toBe(stream);
    expect(play).toHaveBeenCalled();
    expect(video.playsInline).toBe(true);
    expect(video.muted).toBe(true);
    const capture = host.querySelector<HTMLButtonElement>('.scan-figma-camera-actions .scan-figma-confirm')!;
    expect(capture.disabled).toBe(true);
    Object.defineProperties(video, {
      readyState: { configurable: true, value: 2 },
      videoWidth: { configurable: true, value: 640 },
      videoHeight: { configurable: true, value: 480 },
    });
    await act(async () => video.dispatchEvent(new Event('playing')));
    expect(capture.disabled).toBe(false);
    await act(async () => root.render(<LocaleProvider><ScanReceiptModal isOpen={false} onClose={() => {}} /></LocaleProvider>));
    expect(stop).toHaveBeenCalledOnce();
  } finally { restore(); }
});

it('camera playback rejection stops tracks and offers a user-initiated fallback', async () => {
  const restore = mockCameraVideoAttachment();
  try {
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('playback rejected'));
    const nativeClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    await mountOcr();
    await click(button('Camera'));
    expect(stop).toHaveBeenCalledOnce();
    expect(host.querySelector('video')).toBeNull();
    expect(nativeClick).not.toHaveBeenCalled();
    await click(button('System camera'));
    expect(nativeClick).toHaveBeenCalledOnce();
  } finally { restore(); }
});

it('late camera permission after cancellation stops the stale stream', async () => {
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
  let resolveStream!: (stream: MediaStream) => void;
  const permission = new Promise<MediaStream>(resolve => { resolveStream = resolve; });
  vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: vi.fn().mockReturnValue(permission) } });
  await mountOcr();
  await click(button('Camera'));
  await click(button('Cancel'));
  await act(async () => resolveStream(stream));
  expect(stop).toHaveBeenCalledOnce();
  expect(host.querySelector('video')).toBeNull();
});

const reviewName = () => host.querySelector<HTMLElement>('.scan-figma-items li');
const reviewEditButton = () => reviewName()?.querySelector<HTMLButtonElement>('.scan-figma-edit-button');
const reviewNameInput = () => host.querySelector<HTMLInputElement>('.scan-figma-edit-fields input[type="text"]');
const confirmButton = () => host.querySelector<HTMLButtonElement>('.scan-figma-confirm');

it('OCR edited review draft survives a locale change', async () => {
  boundary.recognize.mockResolvedValue(recognition);

  await mountOcr();
  await scan();

  expect(reviewName()).not.toBeNull();

  const editButton = reviewEditButton();

  expect(editButton).toBeDefined();
  expect(editButton).not.toBeNull();

  await click(editButton ?? null);

  expect(reviewNameInput()).not.toBeNull();

  await type(reviewNameInput()!, 'Edited OCR draft');

  expect(reviewNameInput()?.value).toBe('Edited OCR draft');

  await click(button('test locale'));

  expect(reviewNameInput()?.value).toBe('Edited OCR draft');

  expect(boundary.recognize).toHaveBeenCalledOnce();
  expect(boundary.addItem).not.toHaveBeenCalled();
});

it('pending OCR survives locale changes without a duplicate request', async () => {
  const pending = deferred<typeof recognition>(); boundary.recognize.mockReturnValue(pending.promise); await mountOcr(); await scan();
  expect(boundary.recognize).toHaveBeenCalledOnce(); await click(button('test locale')); expect(boundary.recognize).toHaveBeenCalledOnce();
  await act(async () => pending.resolve(recognition)); expect(reviewName()).not.toBeNull();
});

it('closing and reopening invalidates an old pending OCR response', async () => {
  const pending = deferred<typeof recognition>(); boundary.recognize.mockReturnValue(pending.promise);
  let open = true; const close = () => { open = false; };
  await act(async () => root.render(<LocaleProvider><ScanReceiptModal isOpen={open} onClose={close} /></LocaleProvider>)); await scan();
  await act(async () => root.render(<LocaleProvider><ScanReceiptModal isOpen={false} onClose={close} /></LocaleProvider>));
  await act(async () => pending.resolve(recognition)); expect(host.querySelector('.scan-figma-items')).toBeNull();
  await act(async () => root.render(<LocaleProvider><ScanReceiptModal isOpen onClose={close} /></LocaleProvider>)); expect(host.querySelector('.scan-figma-items')).toBeNull();
});

it('switching bills during a pending OCR scan discards the old result', async () => {
  const pending = deferred<typeof recognition>(); boundary.recognize.mockReturnValue(pending.promise); await mountOcr(); await scan();
  await act(async () => useBillStore.setState({ currentBill: baselineBill({ id: 'synthetic-other-bill' }) }));
  await act(async () => pending.resolve(recognition)); expect(host.querySelector('.scan-figma-items')).toBeNull();
});

it('an old OCR response cannot overwrite a newer scan', async () => {
  const first = deferred<typeof recognition>(); const second = deferred<typeof recognition>();
  boundary.recognize.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise); await mountOcr(); await scan();
  await act(async () => root.render(<LocaleProvider><ScanReceiptModal isOpen={false} onClose={() => {}} /></LocaleProvider>));
  await act(async () => root.render(<LocaleProvider><OcrHarness /></LocaleProvider>)); await scan();
  await act(async () => first.resolve({ ...recognition, result: { ...recognition.result, items: [{ name: 'Old result', price: 1, quantity: 1 }] } }));
  expect(host.textContent).not.toContain('Old result'); await act(async () => second.resolve(recognition)); expect(reviewName()).not.toBeNull();
});

it('OCR confirmation requires the original bill and expense and prevents duplicate submission', async () => {
  boundary.recognize.mockResolvedValue(recognition);

  await mountOcr();
  await scan();

  const originalConfirm = confirmButton();

  expect(originalConfirm).not.toBeNull();

  // Switch bills before confirmation.
  await act(async () => {
    useBillStore.setState({
      currentBill: baselineBill({
        id: 'different-bill',
      }),
    });

    originalConfirm!.click();
  });

  expect(confirmButton()).toBeNull();
  expect(boundary.addItem).not.toHaveBeenCalled();

  // Create a valid Timeline expense.
  const timelineBill = baselineBill({
    mode: 'TIMELINE',
    expenses: [baselineExpense()],
  });

  const targetExpenseId = timelineBill.expenses![0].id;

  await act(async () => {
    useBillStore.setState({
      currentBill: timelineBill,
    });
  });

  await act(async () =>
    root.render(
      <LocaleProvider>
        <OcrHarness expenseId={targetExpenseId} />
      </LocaleProvider>
    )
  );

  await scan();

  const expenseConfirm = confirmButton();

  expect(expenseConfirm).not.toBeNull();

  // Delete the target expense before confirmation.
  await act(async () => {
    useBillStore.setState({
      currentBill: {
        ...timelineBill,
        expenses: [],
      },
    });

    expenseConfirm!.click();
  });

  expect(confirmButton()).toBeNull();

  expect(
    useBillStore.getState().addItemToExpense
  ).not.toHaveBeenCalled();

  expect(
    useBillStore.getState().updateExpense
  ).not.toHaveBeenCalled();

  expect(boundary.addItem).not.toHaveBeenCalled();

  // Start a valid, independent Single Bill session.
  await act(async () => {
    useBillStore.setState({
      currentBill: baselineBill({
        id: 'confirmation-test-bill',
        mode: 'SINGLE',
        items: [],
        taxPercent: 0,
        tipPercent: 0,
        expenses: [],
      }),
    });

    root.render(
      <LocaleProvider>
        <OcrHarness />
      </LocaleProvider>
    );
  });

  await scan();

  const validConfirm = confirmButton();

  expect(validConfirm).not.toBeNull();
  expect(validConfirm!.disabled).toBe(false);
  expect(boundary.addItem).not.toHaveBeenCalled();

  // Two immediate clicks within the same React batch.
  await act(async () => {
    validConfirm!.click();
    validConfirm!.click();
  });

  expect(boundary.addItem).toHaveBeenCalledTimes(1);

  expect(boundary.addItem).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'OCR synthetic item',
      price: 123,
      quantity: 1,
    })
  );

  expect(
    useBillStore.getState().addItemToExpense
  ).not.toHaveBeenCalled();
});


it('OCR cannot reprice existing items with incompatible bill-wide fees', async () => {
  useBillStore.setState({ currentBill: baselineBill({
    mode: 'SINGLE',
    items: [baselineBill().items[0]],
    taxPercent: 18,
    tipPercent: 0,
    expenses: [],
  }) });
  boundary.recognize.mockResolvedValue({
    ...recognition,
    result: { ...recognition.result, vatRate: 0, serviceRate: 0, detectedTotal: 123 },
  });
  await mountOcr();
  await scan();
  expect(reviewName()).not.toBeNull();
  expect(confirmButton()).not.toBeNull();
  expect(confirmButton()!.disabled).toBe(true);
  expect(host.textContent).toContain('already contains items with different fees');
  await click(confirmButton());
  expect(boundary.addItem).not.toHaveBeenCalled();
});

it('OCR requires explicit acceptance of a printed total mismatch before confirmation', async () => {
  useBillStore.setState({ currentBill: baselineBill({
    mode: 'SINGLE',
    items: [],
    taxPercent: 0,
    tipPercent: 0,
    expenses: [],
  }) });
  boundary.recognize.mockResolvedValue({
    ...recognition,
    result: { ...recognition.result, vatRate: 0, serviceRate: 0, detectedTotal: 124 },
  });
  await mountOcr();
  await scan();
  expect(reviewName()).not.toBeNull();
  expect(confirmButton()).not.toBeNull();
  expect(confirmButton()!.disabled).toBe(true);
  await click(confirmButton());
  expect(boundary.addItem).not.toHaveBeenCalled();

  const acknowledgement = host.querySelector<HTMLInputElement>(
    '.scan-figma-footer input[type="checkbox"]',
  );
  expect(acknowledgement).not.toBeNull();
  expect(acknowledgement!.checked).toBe(false);
  await click(acknowledgement);
  expect(confirmButton()!.disabled).toBe(false);
  await click(confirmButton());
  expect(boundary.addItem).toHaveBeenCalledOnce();
  expect(boundary.addItem).toHaveBeenCalledWith(expect.objectContaining({ price: 123, quantity: 1 }));
});

it('offers both payment methods directly and skips writing an empty profile', async () => {
  await mountApp(); await openProfilePage();
  const trigger = host.querySelector('.neo-profile-payment-action');
  await click(trigger);
  expect(host.querySelectorAll('.neo-profile-payment-choice')).toHaveLength(2);
  expect(host.querySelector('.neo-profile-payment-footer')?.textContent).toContain('Maybe later');
  await click(host.querySelector('.neo-profile-payment-later'));
  expect(vi.mocked(useProfileStore.getState().saveProfile)).not.toHaveBeenCalled();
  await click(trigger);
  await click(host.querySelector('[data-payment-method="vietqr"]'));
  expect(host.querySelector('.neo-profile-payment-choices')).toBeNull();
  expect(host.querySelector<HTMLElement>('.neo-profile-dialog')?.style.getPropertyValue('--payment-sheet-height')).toBe('90dvh');
  expect(host.querySelector('.neo-profile-payment-footer')?.textContent).toContain(t('saveProfileBtn', 'en'));
});

it.each([
  { vietqr: false, sbp: false, height: '58dvh' },
  { vietqr: true, sbp: false, height: '58dvh' },
  { vietqr: false, sbp: true, height: '58dvh' },
  { vietqr: true, sbp: true, height: '90dvh' },
])('opens and reopens payment sheet at $height with saved VietQR=$vietqr and SBP=$sbp', async ({ vietqr, sbp, height }) => {
  useProfileStore.setState(state => ({
    profile: {
      ...state.profile!,
      account_number: vietqr ? '123456789' : '',
      account_holder: vietqr ? 'TEST HOLDER' : '',
      phone_number: sbp ? '79000000000' : '',
      russia_account_holder: sbp ? 'TEST RECEIVER' : '',
    },
  }));
  await mountApp(); await openProfilePage();
  const trigger = host.querySelector('.neo-profile-payment-action');
  const dialog = () => host.querySelector<HTMLElement>('.neo-profile-dialog--payments');
  for (let attempt = 0; attempt < 2; attempt++) {
    await click(trigger);
    expect(dialog()?.style.getPropertyValue('--payment-sheet-height')).toBe(height);
    expect(dialog()?.style.getPropertyValue('--payment-sheet-transform')).toBe('none');
    const values = Array.from(dialog()?.querySelectorAll('input') ?? [], input => input.value);
    expect(values.includes('123456789')).toBe(vietqr);
    expect(values.includes('79000000000')).toBe(sbp);
    await click(dialog()?.querySelector('.neo-profile-close') ?? null);
    expect(dialog()).toBeNull();
  }
});

function paymentGripPointer(grip: HTMLButtonElement, type: string, clientY: number) {
  return act(async () => {
    grip.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, clientY, button: 0 }));
  });
}

it('payment grip translates without resizing and dismisses at either sheet height', async () => {
  await mountApp(); await openProfilePage();
  const trigger = host.querySelector('.neo-profile-payment-action');
  await click(trigger);
  const dialog = () => host.querySelector<HTMLElement>('.neo-profile-dialog--payments');
  const grip = () => {
    const node = host.querySelector<HTMLButtonElement>('.neo-profile-payment-grip')!;
    Object.defineProperty(node, 'setPointerCapture', { configurable: true, value: vi.fn() });
    return node;
  };
  const drag = grip();
  await paymentGripPointer(drag, 'pointerdown', 200);
  await paymentGripPointer(drag, 'pointermove', 150);
  expect(dialog()?.style.getPropertyValue('--payment-sheet-transform')).toBe('none');
  await paymentGripPointer(drag, 'pointerup', 150);
  await paymentGripPointer(drag, 'pointerdown', 200);
  await paymentGripPointer(drag, 'pointermove', 250);
  expect(dialog()?.style.getPropertyValue('--payment-sheet-transform')).toBe('translateY(50px)');
  expect(dialog()?.style.getPropertyValue('--payment-sheet-height')).toBe('58dvh');
  await paymentGripPointer(drag, 'pointerup', 250);
  expect(dialog()?.style.getPropertyValue('--payment-sheet-transform')).toBe('none');
  await paymentGripPointer(drag, 'pointerdown', 200);
  await paymentGripPointer(drag, 'pointermove', 330);
  await paymentGripPointer(drag, 'pointercancel', 330);
  expect(dialog()?.style.getPropertyValue('--payment-sheet-transform')).toBe('none');
  await paymentGripPointer(drag, 'pointerdown', 200);
  await paymentGripPointer(drag, 'pointerup', 330);
  expect(dialog()).toBeNull();

  await click(trigger);
  await click(host.querySelector('[data-payment-method="vietqr"]'));
  expect(dialog()?.style.getPropertyValue('--payment-sheet-height')).toBe('90dvh');
  const expandedGrip = grip();
  await paymentGripPointer(expandedGrip, 'pointerdown', 200);
  await paymentGripPointer(expandedGrip, 'pointermove', 330);
  expect(dialog()?.style.getPropertyValue('--payment-sheet-height')).toBe('90dvh');
  expect(dialog()?.style.getPropertyValue('--payment-sheet-transform')).toBe('translateY(130px)');
  await paymentGripPointer(expandedGrip, 'pointerup', 330);
  expect(dialog()).toBeNull();
});

it('payment save waits for the result, retains the draft on failure and permits retry', async () => {
  vi.useFakeTimers();

  try {
    // Start with an existing VietQR payment method.
    useProfileStore.setState(state => ({
      profile: {
        ...state.profile!,
        bank_name: 'VCB',
        account_number: '123456789',
        account_holder: 'ORIGINAL HOLDER',
      },
    }));

    await mountApp();
    await openProfilePage();

    // Open the actual payment dialog.
    const paymentTrigger =
      host.querySelector<HTMLButtonElement>(
        '.neo-profile-payment-action'
      );

    expect(paymentTrigger).not.toBeNull();

    await click(paymentTrigger);

    const dialog = () =>
      host.querySelector<HTMLElement>(
        '.neo-profile-dialog[role="dialog"]'
      );

    const accountInput = () =>
      Array.from(
        dialog()?.querySelectorAll<HTMLInputElement>(
          'input'
        ) ?? []
      ).find(input =>
        input.value === '123456789' ||
        input.value === '987654321'
      );

    const saveButton = () =>
      Array.from(
        dialog()?.querySelectorAll<HTMLButtonElement>(
          'button'
        ) ?? []
      ).find(element =>
        element.textContent?.trim() ===
        t('saveProfileBtn', 'en')
      );

    expect(dialog()).not.toBeNull();
    expect(accountInput()).toBeDefined();

    // Modify a payment field without saving yet.
    await type(accountInput()!, '987654321');

    expect(accountInput()?.value).toBe('987654321');
    const confirmDismiss = vi.fn(() => false);
    vi.stubGlobal('confirm', confirmDismiss);
    const grip = dialog()!.querySelector<HTMLButtonElement>('.neo-profile-payment-grip')!;
    Object.defineProperty(grip, 'setPointerCapture', { configurable: true, value: vi.fn() });
    await paymentGripPointer(grip, 'pointerdown', 200);
    await paymentGripPointer(grip, 'pointerup', 330);
    expect(confirmDismiss).toHaveBeenCalledOnce();
    expect(accountInput()?.value).toBe('987654321');
    expect(dialog()?.style.getPropertyValue('--payment-sheet-transform')).toBe('none');

    await act(async () => useProfileStore.setState(state => ({ profile: { ...state.profile!, account_number: 'cloud-payment' } })));
    expect(accountInput()?.value).toBe('987654321');

    const saveProfile = vi.mocked(
      useProfileStore.getState().saveProfile
    );

    expect(saveProfile).not.toHaveBeenCalled();

    const pending = deferred<boolean>();

    saveProfile
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(true);

    expect(saveButton()).toBeDefined();

    await act(async () => {
      saveButton()!.click();
      saveButton()!.click();
    });

    // Do not report success before the save resolves.
    expect(saveProfile).toHaveBeenCalledOnce();
    expect(dialog()).not.toBeNull();
    expect(host.textContent).not.toContain('Saved!');

    expect(saveProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({
        account_number: '987654321',
        account_holder: 'ORIGINAL HOLDER',
        display_name: 'Original profile',
      })
    );

    await paymentGripPointer(grip, 'pointerdown', 200);
    await paymentGripPointer(grip, 'pointerup', 330);
    expect(confirmDismiss).toHaveBeenCalledOnce();
    expect(dialog()).not.toBeNull();

    // Simulate a failed save.
    await act(async () => pending.resolve(false));

    expect(dialog()).not.toBeNull();
    expect(accountInput()?.value).toBe('987654321');
    expect(host.textContent).toContain(
      t('saveError', 'en')
    );
    expect(host.textContent).not.toContain('Saved!');

    // Retry using the retained draft.
    expect(saveButton()).toBeDefined();

    await click(saveButton()!);

    expect(saveProfile).toHaveBeenCalledTimes(2);

    expect(saveProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({
        account_number: '987654321',
        account_holder: 'ORIGINAL HOLDER',
      })
    );

    // Close only after a successful save.
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('Saved!');
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
});


// Storage is deliberately deferred to exercise the UI's own session boundary.
async function startProfileAvatarUpload(promise: Promise<string | null>) {
  vi.mocked(uploadProfileImage).mockReturnValueOnce(promise);
  await mountApp(); await openProfilePage();
  await click(host.querySelector<HTMLButtonElement>('.neo-profile-edit-trigger'));
  const dialog = host.querySelector<HTMLElement>('.neo-profile-dialog[role="dialog"]')!;
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(['image'], 'avatar.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(uploadProfileImage).toHaveBeenCalledWith(file, 'avatar');
  return dialog;
}

it('P5.3 ignores a late avatar upload after switching accounts', async () => {
  const pending = deferred<string>();
  await startProfileAvatarUpload(pending.promise);
  await act(async () => {
    useAuthStore.setState({ user: secondUser });
    useProfileStore.setState({ profile: { id: 'other-owner', display_name: 'Other account', bank_name: '', account_number: '', account_holder: '' } });
  });
  await act(async () => pending.resolve('https://example.test/old-avatar.png'));
  expect(useProfileStore.getState().saveProfile).not.toHaveBeenCalled();
  expect(host.querySelector('img[src="https://example.test/old-avatar.png"]')).toBeNull();
});

it('P5.3 ignores an old avatar result when a profile dialog is reopened', async () => {
  const pending = deferred<string>();
  const dialog = await startProfileAvatarUpload(pending.promise);
  await click(dialog.querySelector<HTMLButtonElement>('.neo-profile-close'));
  await click(host.querySelector<HTMLButtonElement>('.neo-profile-edit-trigger'));
  await act(async () => pending.resolve('https://example.test/old-avatar.png'));
  expect(useProfileStore.getState().saveProfile).not.toHaveBeenCalled();
  expect(host.querySelector('img[src="https://example.test/old-avatar.png"]')).toBeNull();
});

it('P5.3 persists a current avatar upload only once and blocks overlapping form saves', async () => {
  const pending = deferred<string>();
  const save = vi.mocked(useProfileStore.getState().saveProfile);
  save.mockResolvedValueOnce(true);
  const dialog = await startProfileAvatarUpload(pending.promise);
  const saveButton = dialog.querySelector<HTMLButtonElement>('.neo-profile-edit-fields button')!;
  expect(saveButton.disabled).toBe(true);
  await click(saveButton);
  expect(save).not.toHaveBeenCalled();
  await act(async () => pending.resolve('https://example.test/new-avatar.png'));
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ avatar_url: 'https://example.test/new-avatar.png' }));
});
