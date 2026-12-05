
// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ItemList } from './ItemList';
import { LocaleProvider, t, type Locale } from '../../hooks/useLocale';
import type { BillSession } from '../../types/bill';

const state = vi.hoisted(() => ({
  currentBill: null as BillSession | null,
  removeItem: vi.fn(),
  clearAllItems: vi.fn(),
  updateItem: vi.fn(),
  toggleMemberOnItem: vi.fn(),
  assignAllMembersToItem: vi.fn(),
}));

vi.mock('../../store/useBillStore', () => ({
  useBillStore: (selector?: (value: typeof state) => unknown) => selector ? selector(state) : state,
}));

vi.mock('../../store/useAuthStore', () => ({
  useAuthStore: () => ({ user: { id: 'viewer' } }),
}));

vi.mock('../ui/Avatar', () => ({
  Avatar: ({ member }: { member: { name: string } }) => (
    <span>{member.name[0]}</span>
  ),
}));

vi.mock('framer-motion', async () => {
  const React = await import('react');

  const components = new Map<string, any>();

  const motion = new Proxy({}, {
    get(_target, tag) {
      if (typeof tag !== 'string') return undefined;

      if (!components.has(tag)) {
        const Component = React.forwardRef<
          HTMLElement,
          Record<string, any>
        >((props, ref) => {
          const domProps = { ...props };

          for (const key of [
            'initial',
            'animate',
            'exit',
            'transition',
            'variants',
            'layout',
            'layoutId',
            'whileHover',
            'whileTap',
            'whileFocus',
            'whileInView',
            'onAnimationStart',
            'onAnimationComplete',
          ]) {
            delete domProps[key];
          }

          return React.createElement(tag, {
            ...domProps,
            ref,
          });
        });

        Component.displayName = `TestMotion(${tag})`;
        components.set(tag, Component);
      }

      return components.get(tag);
    },
  });

  return {
    motion,

    AnimatePresence: ({
      children,
    }: {
      children?: React.ReactNode;
    }) => React.createElement(
      React.Fragment,
      null,
      children
    ),

    useReducedMotion: () => true,
  };
});

let host: HTMLDivElement;
let root: Root;

const render = () =>
  act(() =>
    root.render(
      <LocaleProvider>
        <ItemList />
      </LocaleProvider>
    )
  );

const click = (element: Element | null) =>
  act(() => (element as HTMLElement).click());

const getEditDialog = () =>
  document.querySelector<HTMLElement>(
    '.item-form-sheet[role="dialog"]'
  );

beforeEach(() => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  vi.clearAllMocks();

  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    media: '',
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));

  localStorage.setItem('app-locale', 'en');

  state.currentBill = {
    id: 'bill',
    title: 'Bill',
    date: '2026-11-10',
    currency: 'VND',
    paidByMemberId: 'm1',
    taxPercent: 10,
    tipPercent: 5,
    splitMode: 'ITEMIZED',
    members: [
      { id: 'm1', name: 'Alice', avatarColor: '' },
      { id: 'm2', name: 'Bob', avatarColor: '' },
    ],
    items: [
      {
        id: 'item-original',
        name: 'Noodles',
        price: 987654321,
        quantity: 2,
        assignedMemberIds: [],
      },
      {
        id: 'item-second',
        name: 'Tea',
        price: 15000,
        quantity: 1,
        assignedMemberIds: ['m1'],
      },
    ],
  };

  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('starts collapsed on mobile, keeps warnings and totals visible, and expands each item independently', () => {
  render();

  const summaries = host.querySelectorAll('.assignment-summary');

  expect(summaries[0].getAttribute('aria-expanded')).toBe('false');
  expect(summaries[0].textContent).toContain('Unassigned');
  expect(summaries[0].textContent).toContain('1,975,308,642');

  click(summaries[0]);

  expect(summaries[0].getAttribute('aria-expanded')).toBe('true');
  expect(summaries[1].getAttribute('aria-expanded')).toBe('false');
});

it('uses the original item/member IDs and assignment actions without touching prices', () => {
  render();
  click(host.querySelector('.assignment-summary'));
  click(host.querySelector('.assignment-chip'));

  expect(state.toggleMemberOnItem).toHaveBeenCalledWith(
    'item-original',
    'm1'
  );

  click(host.querySelector('.assignment-actions button'));

  expect(state.assignAllMembersToItem).toHaveBeenCalledWith(
    'item-original'
  );

  state.currentBill!.items[0].assignedMemberIds = ['m1'];
  render();

  click(host.querySelectorAll('.assignment-actions button')[1]);

  expect(state.updateItem).toHaveBeenCalledWith(
    'item-original',
    { assignedMemberIds: [] }
  );

  expect(state.currentBill!.items[0].price).toBe(987654321);
});

it('saves explicit edits only and preserves IDs, assignment, tax and tip', () => {
  render();
  click(host.querySelector('.assignment-summary'));
  click(host.querySelector('.assignment-item-actions button'));

  expect(state.updateItem).not.toHaveBeenCalled();

  const dialog = getEditDialog();
  expect(dialog).not.toBeNull();

  act(() => {
    dialog!
      .querySelector('form')!
      .dispatchEvent(
        new Event('submit', {
          bubbles: true,
          cancelable: true,
        })
      );
  });

  expect(state.updateItem).toHaveBeenCalledWith(
    'item-original',
    {
      name: 'Noodles',
      price: 987654321,
      quantity: 2,
      assignedMemberIds: [],
    }
  );

  expect(state.currentBill!.taxPercent).toBe(10);
  expect(state.currentBill!.tipPercent).toBe(5);

  click(host.querySelector('.assignment-delete'));
  // ItemCard opens an accessible confirmation dialog via a portal.
  expect(state.removeItem).not.toHaveBeenCalled();
  const deleteDialog = document.querySelector('.item-delete-dialog[role="dialog"]');
  expect(deleteDialog).not.toBeNull();
  click(deleteDialog!.querySelector('.item-delete-dialog-confirm'));

  expect(state.removeItem).toHaveBeenCalledWith(
    'item-original'
  );
});

it('clears all single-bill items in one store operation after confirmation', () => {
  render();

  const label = t('itemDeleteAll', 'en');
  const trigger = host.querySelector<HTMLButtonElement>(
    '.item-list > .mt-4 button'
  );

  expect(trigger).not.toBeNull();
  click(trigger);

  const dialog = host.querySelector<HTMLElement>(
    '[role="dialog"][aria-modal="true"]'
  );

  expect(dialog).not.toBeNull();
  expect(dialog!.getAttribute('aria-label')).toBe(label);

  // Opening the modal must not delete any items.
  expect(state.clearAllItems).not.toHaveBeenCalled();
  expect(state.removeItem).not.toHaveBeenCalled();

  const confirmButton = Array.from(
    dialog!.querySelectorAll('button')
  ).find(
    button => button.textContent?.trim() === `${label} (2)`
  );

  expect(confirmButton).toBeDefined();
  click(confirmButton!);

  expect(state.clearAllItems).toHaveBeenCalledOnce();
  expect(state.removeItem).not.toHaveBeenCalled();
});

it('does not clear items when confirmation is cancelled', () => {
  render();

  const trigger = host.querySelector<HTMLButtonElement>(
    '.item-list > .mt-4 button'
  );

  expect(trigger).not.toBeNull();
  click(trigger);

  const dialog = host.querySelector<HTMLElement>(
    '[role="dialog"][aria-modal="true"]'
  );

  expect(dialog).not.toBeNull();

  const cancelButton = Array.from(
    dialog!.querySelectorAll('button')
  ).find(
    button => button.textContent?.trim() === 'Cancel'
  );

  expect(cancelButton).toBeDefined();
  click(cancelButton!);

  expect(state.clearAllItems).not.toHaveBeenCalled();
  expect(state.removeItem).not.toHaveBeenCalled();
  expect(document.body.style.overflow).not.toBe('hidden');
});

it('keeps shared bills read-only while allowing disclosure', () => {
  Object.assign(state.currentBill!, {
    isSharedBill: true,
    user_id: 'other-owner',
  });

  render();
  click(host.querySelector('.assignment-summary'));

  expect(host.querySelector('.assignment-actions')).toBeNull();
  expect(host.querySelector('.assignment-item-actions')).toBeNull();

  host
    .querySelectorAll<HTMLButtonElement>('.assignment-chip')
    .forEach(chip => {
      expect(chip.disabled).toBe(true);
      click(chip);
    });

  expect(state.toggleMemberOnItem).not.toHaveBeenCalled();
  expect(state.updateItem).not.toHaveBeenCalled();
});

it('starts expanded on desktop and handles no members', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    media: '',
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));

  state.currentBill!.members = [];

  render();

  expect(
    host.querySelector('.assignment-summary')!
      .getAttribute('aria-expanded')
  ).toBe('true');

  expect(host.querySelector('.assignment-warning')).not.toBeNull();

  expect(host.textContent).toContain(
    t('addMembersFirst', 'en')
  );
});

it.each<Locale>(['vi', 'en', 'ru', 'zh'])(
  'provides localized item controls in %s',
  locale => {
    localStorage.setItem('app-locale', locale);

    render();
    click(host.querySelector('.assignment-summary'));

    for (const key of [
      'itemUnassigned',
      'itemEdit',
      'itemDeleteAll',
    ]) {
      expect(host.textContent).toContain(t(key, locale));
      expect(t(key, locale)).not.toContain('?');
      expect(t(key, locale)).not.toBe(key);
    }
  }
);

it('collapses controls and opens the edit bottom sheet in numbered workspace', () => {
  act(() =>
    root.render(
      <LocaleProvider>
        <ItemList workspace />
      </LocaleProvider>
    )
  );

  const row = host.querySelector(
    '.assignment-item--workspace'
  )!;

  expect(
    row.querySelector('.assignment-order')?.textContent
  ).toBe('01');

  expect(
    row.querySelector('.assignment-summary')
      ?.getAttribute('aria-expanded')
  ).toBe('false');

  expect(
    (row.querySelector('.assignment-details') as HTMLElement).hidden
  ).toBe(true);

  expect(
    (row.querySelector('.assignment-preview') as HTMLElement).hidden
  ).toBe(false);

  click(row.querySelector('.assignment-summary'));

  expect(
    (row.querySelector('.assignment-details') as HTMLElement).hidden
  ).toBe(false);

  expect(
    (row.querySelector('.assignment-preview') as HTMLElement).hidden
  ).toBe(true);

  click(row.querySelector('.assignment-chip'));

  expect(state.toggleMemberOnItem).toHaveBeenCalledWith(
    'item-original',
    'm1'
  );

  click(row.querySelector('.assignment-item-actions button'));

  const dialog = getEditDialog();
  expect(dialog).not.toBeNull();

  act(() => {
    dialog!
      .querySelector('form')!
      .dispatchEvent(
        new Event('submit', {
          bubbles: true,
          cancelable: true,
        })
      );
  });

  expect(state.updateItem).toHaveBeenCalledWith(
    'item-original',
    {
      name: 'Noodles',
      price: 987654321,
      quantity: 2,
      assignedMemberIds: [],
    }
  );

  click(row.querySelector('.assignment-summary'));

  expect(
    (row.querySelector('.assignment-details') as HTMLElement).hidden
  ).toBe(true);
});
