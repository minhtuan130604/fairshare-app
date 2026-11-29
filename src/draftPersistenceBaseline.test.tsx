// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { baselineBill, baselineExpense } from './test/fixtures/financialBaseline';
import { deferred } from './test/fixtures/persistence';
import { LocaleProvider, useLocale } from './hooks/useLocale';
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
  return { useAuthStore: create(() => ({ user: { id: 'synthetic-owner', user_metadata: {} }, isTransitioning: false })) };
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
  return { captureBillHydrationGuard: () => () => true, applyRemoteBillUpdate: vi.fn(), useBillStore: create(() => ({
    currentBill: null as BillSession | null, theme: 'light', isSyncing: false, savedGroups: [],
    addItem: boundary.addItem, updateItem: boundary.updateItem, updateExpenseItem: boundary.updateExpenseItem,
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
vi.mock('./components/layout/OnboardingGuide', () => ({ OnboardingGuide: () => null }));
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
async function mountApp() { await act(async () => root.render(<LocaleProvider><App /></LocaleProvider>)); }
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks(); localStorage.clear(); localStorage.setItem('app-locale', 'en');
  window.history.replaceState(null, '', '/?neo-blue=0'); // This suite documents the legacy two-mount workspace.
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden in draft baseline'); }));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:synthetic'); vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  useBillStore.setState({ currentBill: baselineBill(), theme: 'light' });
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


it('timeline item edit survives disclosure/locale, then is lost with the mobile tab subtree', async () => {
  useBillStore.setState({ currentBill: baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense()] }) });
  await mountApp();
  const rows = () => host.querySelectorAll('.timeline-item');
  // First row belongs to desktop, second to mobile.
  await click(rows()[1].querySelector('.timeline-item-summary'));
  await click(rows()[1].querySelector('.timeline-item-footer button'));
  await type(rows()[1].querySelector<HTMLInputElement>('form input')!, 'Mobile timeline edit');
  await click(rows()[1].querySelector('.timeline-item-summary')); await click(rows()[1].querySelector('.timeline-item-summary'));
  await click(button('test locale'));
  expect(rows()[1].querySelector<HTMLInputElement>('form input')!.value).toBe('Mobile timeline edit');
  await click(button('test members')); await click(button('test items'));
  expect(rows()[1].querySelector('form')).toBeNull(); expect(boundary.updateExpenseItem).not.toHaveBeenCalled();
});

it('collapsing a timeline leg unmounts its item edit while the leg add-item draft survives', async () => {
  useBillStore.setState({ currentBill: baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense()] }) });
  await mountApp();
  await click(host.querySelector('.timeline-item-summary')); await click(host.querySelector('.timeline-item-footer button'));
  await type(host.querySelector<HTMLInputElement>('.timeline-item-edit input')!, 'Edit lost on leg collapse');
  const collapse = () => host.querySelector('button[aria-label="Collapse leg: Leg 1"]');
  await click(collapse()); await click(host.querySelector('button[aria-label="Expand leg: Leg 1"]'));
  expect(host.querySelector('.timeline-item-edit')).toBeNull();
  const add = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === 'Add item')!;
  await click(add);
  const addInput = collapse()!.closest('article')!.querySelector<HTMLInputElement>('form input');
  await type(addInput!, 'Leg add draft');
  await click(collapse()); await click(host.querySelector('button[aria-label="Expand leg: Leg 1"]'));
  expect(Array.from(host.querySelectorAll<HTMLInputElement>('input')).some(input => input.value === 'Leg add draft')).toBe(true);
  expect(boundary.updateExpenseItem).not.toHaveBeenCalled();
});

it('profile edit survives locale/theme but late profile hydrate overwrites it and page leave discards it', async () => {
  await mountApp(); await click(button('test profile'));
  const name = () => Array.from(host.querySelectorAll<HTMLInputElement>('input')).find(input => input.value === 'Original profile' || input.value === 'Local profile draft' || input.value === 'Cloud profile')!;
  await type(name(), 'Local profile draft'); await click(button('test locale'));
  await act(async () => useBillStore.setState({ theme: 'dark' })); expect(name().value).toBe('Local profile draft');
  await act(async () => useProfileStore.setState(state => ({ profile: { ...state.profile!, display_name: 'Cloud profile' } })));
  expect(name().value).toBe('Cloud profile'); await type(name(), 'Local profile draft');
  await click(button('test workspace')); await click(button('test profile'));
  expect(name().value).toBe('Cloud profile'); expect(useProfileStore.getState().saveProfile).not.toHaveBeenCalled();
});

function OcrHarness() {
  const { setLocale } = useLocale();
  return <><button onClick={() => setLocale('ru')}>test locale</button><ScanReceiptModal isOpen onClose={() => {}} /></>;
}
async function scan() {
  await act(async () => root.render(<LocaleProvider><OcrHarness /></LocaleProvider>));
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  await act(async () => {
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['synthetic'], 'test.png', { type: 'image/png' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const recognition = { result: { items: [{ name: 'OCR synthetic item', price: 123, quantity: 1 }], text: '', confidence: 100 }, lang: { id: 'en', label: 'English' } };

it('OCR review is reset by locale change without confirming items', async () => {
  boundary.recognize.mockResolvedValue(recognition); await scan();
  await type(host.querySelector<HTMLInputElement>('input[value="OCR synthetic item"]')!, 'Edited OCR draft');
  expect(Array.from(host.querySelectorAll<HTMLInputElement>('input')).some(input => input.value === 'Edited OCR draft')).toBe(true);
  await click(button('test locale'));
  expect(Array.from(host.querySelectorAll<HTMLInputElement>('input')).some(input => input.value === 'Edited OCR draft')).toBe(false);
  expect(boundary.addItem).not.toHaveBeenCalled();
});

it('late OCR result can restore review after locale reset while scan is pending', async () => {
  const pending = deferred<typeof recognition>(); boundary.recognize.mockReturnValue(pending.promise); await scan();
  await click(button('test locale'));
  await act(async () => pending.resolve(recognition));
  expect(host.querySelector<HTMLInputElement>('input[value="OCR synthetic item"]')).not.toBeNull();
  expect(boundary.addItem).not.toHaveBeenCalled();
});


it('C1 payment success waits for save result; failure retains input and permits retry', async () => {
  vi.useFakeTimers();
  try {
    await mountApp(); await click(button('test profile'));
    const name = host.querySelector<HTMLInputElement>('input[value="Original profile"]')!;
    await type(name, 'Retained payment draft');
    const pending = deferred<boolean>();
    vi.mocked(useProfileStore.getState().saveProfile).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(true);
    await click(button('Save payment info'));
    expect(button('Save payment info')).toBeDefined();
    expect(host.textContent).not.toContain('Saved!');
    await act(async () => pending.resolve(false));
    expect(name.value).toBe('Retained payment draft');
    expect(button('Save payment info')).toBeDefined();
    await click(button('Save payment info'));
    expect(useProfileStore.getState().saveProfile).toHaveBeenCalledTimes(2);
    expect(button('Save payment info')).toBeUndefined();
  } finally { vi.clearAllTimers(); vi.useRealTimers(); }
});
