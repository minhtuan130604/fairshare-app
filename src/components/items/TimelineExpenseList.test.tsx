// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TimelineExpenseList } from './TimelineExpenseList';
import { LocaleProvider, t, type Locale } from '../../hooks/useLocale';
import { formatCurrency } from '../../utils/formatters';
import type { BillSession, ExpenseItem } from '../../types/bill';

const state = vi.hoisted(() => ({
  currentBill: null as BillSession | null,
  savedGroups: [],
  updateExpenseItem: vi.fn(), removeExpenseItem: vi.fn(),
}));
vi.mock('../../store/useBillStore', () => ({ useBillStore: () => state }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../ui/Avatar', () => ({ Avatar: ({ member }: { member: { name: string } }) => <span>{member.name[0]}</span> }));
vi.mock('./ScanReceiptModal', () => ({ ScanReceiptModal: () => null }));
vi.mock('../bill/CategorySelector', () => ({ CategorySelector: () => null }));
let host: HTMLDivElement;
let root: Root;
const render = () => act(() => root.render(<LocaleProvider><TimelineExpenseList /></LocaleProvider>));
const click = (element: Element | null) => act(() => (element as HTMLElement).click());
const firstRow = () => host.querySelector('.timeline-item')!;
const expenseHeaders = () => host.querySelectorAll<HTMLButtonElement>('.group-bills-expense-card__summary');
const openFirstExpense = () => { if (expenseHeaders()[0]?.getAttribute('aria-expanded') === 'false') click(expenseHeaders()[0]); };
const firstItem = () => state.currentBill!.expenses![0].items[0];

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  localStorage.setItem('app-locale', 'en');
  const members = Array.from({ length: 14 }, (_, index) => ({ id: `m${index}`, name: `Участник很长的名字 ${index}`, avatarColor: '' }));
  state.currentBill = {
    id: 'bill', title: 'Timeline', date: '2026-11-10', currency: 'VND', mode: 'TIMELINE',
    members: members.slice(0, 7), timelineMembers: [members[0], ...members.slice(7)], items: [],
    paidByMemberId: 'm0', taxPercent: 0, tipPercent: 0, splitMode: 'ITEMIZED',
    expenses: Array.from({ length: 2 }, (_, leg) => ({
      id: `leg${leg}`, time: '12:00', title: `Leg ${leg}`, payerId: 'm0',
      participantIds: members.map(member => member.id), taxPercent: 10, tipPercent: 5,
      items: Array.from({ length: 12 }, (_, index) => ({
        id: `item${leg}-${index}`, name: 'Очень длинное название блюда с дополнительными ингредиентами 和非常长的中文菜品名称'.repeat(2),
        quantity: 2, price: 987654321, assignedMemberIds: index ? members.map(member => member.id) : [],
      })),
    })),
  };
  state.updateExpenseItem.mockImplementation((expenseId: string, itemId: string, updates: Partial<ExpenseItem>) => {
    const item = state.currentBill!.expenses!.find(expense => expense.id === expenseId)!.items.find(entry => entry.id === itemId)!;
    Object.assign(item, updates);
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it('collapses expense cards by default and preserves 12+ item disclosures and their unique IDs', () => {
  render();
  expect(expenseHeaders()).toHaveLength(2);
  expect(Array.from(expenseHeaders()).every(button => button.getAttribute('aria-expanded') === 'false')).toBe(true);
  click(expenseHeaders()[0]);
  click(expenseHeaders()[1]);
  const summaries = host.querySelectorAll('.timeline-item-summary');
  expect(summaries.length).toBe(24);
  expect(new Set(Array.from(summaries, summary => summary.getAttribute('aria-controls'))).size).toBe(24);
  expect(Array.from(summaries).every(summary => summary.getAttribute('aria-expanded') === 'false')).toBe(true);
  expect(summaries[0].textContent).toContain(t('itemUnassigned', 'en'));
  expect(summaries[0].textContent).toContain(formatCurrency(1975308642, 'VND', 'en'));
  expect(summaries[1].querySelectorAll('.timeline-item-avatar-stack > span').length).toBe(3);
  expect(summaries[1].querySelector('.timeline-item-count')!.textContent).toBe('14');
  click(summaries[0]);
  expect(summaries[0].getAttribute('aria-expanded')).toBe('true');
  expect(summaries[1].getAttribute('aria-expanded')).toBe('false');
  expect(expenseHeaders()[0].getAttribute('aria-expanded')).toBe('true');
});

it('preserves assignments through item and leg collapse/reopen and uses the original action IDs', () => {
  render(); openFirstExpense(); click(firstRow().querySelector('.timeline-item-summary'));
  expect(firstRow().querySelectorAll('.timeline-item-chip').length).toBe(14);
  click(firstRow().querySelector('.timeline-item-chip')); render();
  expect(state.updateExpenseItem).toHaveBeenLastCalledWith('leg0', 'item0-0', { assignedMemberIds: ['m0'] });
  click(firstRow().querySelector('.timeline-item-summary')); click(firstRow().querySelector('.timeline-item-summary'));
  expect(firstRow().querySelector('.timeline-item-chip')!.getAttribute('aria-pressed')).toBe('true');
  const legToggle = expenseHeaders()[0];
  click(legToggle); expect(host.querySelectorAll('.timeline-item').length).toBe(0);
  click(legToggle); click(firstRow().querySelector('.timeline-item-summary'));
  expect(firstRow().querySelector('.timeline-item-chip')!.getAttribute('aria-pressed')).toBe('true');
  click(firstRow().querySelector('.timeline-item-chip')); render();
  expect(firstItem().assignedMemberIds).toEqual([]);
  click(firstRow().querySelector('.timeline-item-actions button')); render();
  expect(firstItem().assignedMemberIds).toEqual(state.currentBill!.expenses![0].participantIds);
  click(firstRow().querySelectorAll('.timeline-item-actions button')[1]); render();
  expect(firstItem().assignedMemberIds).toEqual([]);
  expect(firstItem().price).toBe(987654321);
});

it('edits explicitly, keeps the draft across item disclosure, cancels without writes and deletes by ID', () => {
  render(); openFirstExpense(); click(firstRow().querySelector('.timeline-item-summary'));
  click(firstRow().querySelector('.timeline-item-footer button'));
  expect(state.updateExpenseItem).not.toHaveBeenCalled();
  click(firstRow().querySelector('.timeline-item-summary')); click(firstRow().querySelector('.timeline-item-summary'));
  expect(firstRow().querySelector('form')).not.toBeNull();
  act(() => firstRow().querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(state.updateExpenseItem).toHaveBeenLastCalledWith('leg0', 'item0-0', { name: firstItem().name, price: 987654321, quantity: 2 });
  expect(state.currentBill!.expenses![0].taxPercent).toBe(10);
  expect(state.currentBill!.expenses![0].tipPercent).toBe(5);
  state.updateExpenseItem.mockClear();
  click(firstRow().querySelector('.timeline-item-footer button'));
  click(firstRow().querySelector('.timeline-item-edit-actions button'));
  expect(state.updateExpenseItem).not.toHaveBeenCalled();
  click(firstRow().querySelector('.timeline-item-delete'));
  expect(state.removeExpenseItem).toHaveBeenCalledWith('leg0', 'item0-0');
});

it('allows disclosure in read-only mode and blocks all item mutations', () => {
  Object.assign(state.currentBill!, { isSharedBill: true, user_id: 'other-owner' });
  render(); openFirstExpense(); click(firstRow().querySelector('.timeline-item-summary'));
  expect(firstRow().querySelector('.timeline-item-details')!.hasAttribute('hidden')).toBe(false);
  expect(firstRow().querySelector('.timeline-item-actions')).toBeNull();
  expect(firstRow().querySelector('form')).toBeNull();
  firstRow().querySelectorAll<HTMLButtonElement>('.timeline-item-chip').forEach(chip => { expect(chip.disabled).toBe(true); click(chip); });
  expect(state.updateExpenseItem).not.toHaveBeenCalled();
  expect(state.removeExpenseItem).not.toHaveBeenCalled();
});

it('keeps the existing member fallback and handles empty members', () => {
  state.currentBill!.expenses![0].participantIds = [];
  render(); openFirstExpense(); click(firstRow().querySelector('.timeline-item-summary'));
  click(firstRow().querySelector('.timeline-item-actions button')); render();
  expect(firstItem().assignedMemberIds).toHaveLength(14);
  state.currentBill!.members = []; state.currentBill!.timelineMembers = []; render();
  expect(firstRow().textContent).toContain(t('addMembersFirst', 'en'));
});

it.each<Locale>(['vi', 'en', 'ru', 'zh'])('localizes summaries, controls and RUB/VND amounts in %s', locale => {
  localStorage.setItem('app-locale', locale); render(); openFirstExpense(); click(firstRow().querySelector('.timeline-item-summary'));
  for (const key of ['itemUnassigned', 'itemEdit', 'removeItem', 'selectAllItems', 'deselectAllItems']) {
    expect(firstRow().textContent).toContain(t(key, locale));
    expect(t(key, locale)).not.toBe(key);
  }
  expect(firstRow().textContent).toContain(formatCurrency(1975308642, 'VND', locale));
  state.currentBill!.currency = 'RUB'; render();
  expect(firstRow().textContent).toContain(formatCurrency(1975308642, 'RUB', locale));
});
