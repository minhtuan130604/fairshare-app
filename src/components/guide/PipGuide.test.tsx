// @vitest-environment happy-dom
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { calculateGuidePlacement, FirstSignInGuide } from './PipGuide';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../ui/PipCoverageArt', () => ({ PipCoverageArt: () => null }));

const reactEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let priorAct: boolean | undefined;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  priorAct = reactEnvironment.IS_REACT_ACT_ENVIRONMENT;
  reactEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  rpc.mockReset();
});

const targetRect = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height, width, height });
it.each([
  ['desktop', targetRect(760, 180, 220, 120), { width: 360, height: 190 }, { width: 1200, height: 800 }, false],
  ['mobile top', targetRect(20, 40, 350, 70), { width: 350, height: 180 }, { width: 390, height: 844 }, true],
  ['mobile middle', targetRect(20, 350, 350, 70), { width: 350, height: 180 }, { width: 390, height: 844 }, true],
  ['mobile bottom', targetRect(20, 740, 350, 70), { width: 350, height: 180 }, { width: 390, height: 844 }, true],
] as const)('%s avoids collision', (_name, target, dialog, viewport, mobile) => {
  const result = calculateGuidePlacement(target, dialog, viewport, mobile);
  expect(result.left).toBeGreaterThanOrEqual(12); expect(result.top).toBeGreaterThanOrEqual(12);
  expect(result.left + result.width).toBeLessThanOrEqual(viewport.width - 12); expect(result.top + result.height).toBeLessThanOrEqual(viewport.height - 12);
  if (!result.fallback) expect(result.left >= target.right || result.left + result.width <= target.left || result.top >= target.bottom || result.top + result.height <= target.top).toBe(true);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  reactEnvironment.IS_REACT_ACT_ENVIRONMENT = priorAct;
});

it('opens once after the server claim and offers no button to reopen it', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await act(async () => root.render(<StrictMode><FirstSignInGuide kind="single" /></StrictMode>));
  expect(rpc).toHaveBeenCalledExactlyOnceWith('fairshare_claim_first_sign_in_bill_guide', { p_kind: 'single' });
  expect(host.querySelector('dialog h2')?.textContent).toBe('Scan a receipt');
  await act(async () => host.querySelector<HTMLButtonElement>('dialog button')!.click());
  expect(host.querySelector('dialog, button')).toBeNull();
});

it('keeps the guide absent for a returning session or a failed claim', async () => {
  rpc.mockResolvedValueOnce({ data: false, error: null }).mockRejectedValueOnce(new Error('offline'));
  await act(async () => root.render(<FirstSignInGuide kind="single" key="returning" />));
  expect(host.querySelector('dialog, button')).toBeNull();
  await act(async () => root.render(<FirstSignInGuide kind="single" key="offline" />));
  expect(host.querySelector('dialog, button')).toBeNull();
});

it('requests and renders the group guide separately from the single bill', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await act(async () => root.render(<FirstSignInGuide key="single" kind="single" />));
  await act(async () => root.render(<FirstSignInGuide key="group" kind="group" />));
  expect(rpc.mock.calls.map(([, params]) => params)).toEqual([{ p_kind: 'single' }, { p_kind: 'group' }]);
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
});

it('requests the spending report guide and displays report-specific steps', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await act(async () => root.render(<FirstSignInGuide kind="reports" />));
  expect(rpc).toHaveBeenCalledExactlyOnceWith('fairshare_claim_first_sign_in_bill_guide', { p_kind: 'reports' });
  expect(host.querySelector('dialog h2')?.textContent).toBe('Choose a period');
});

it('keeps the empty group guide open while its CTA renders after the first frame', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await act(async () => root.render(<FirstSignInGuide kind="group" />));
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
  const members = document.createElement('button');
  members.dataset.pipGuide = 'group-members';
  Object.defineProperty(members, 'getClientRects', { value: () => [{ width: 120, height: 40 }] });
  Object.defineProperty(members, 'getBoundingClientRect', { value: () => targetRect(20, 80, 120, 40) });
  document.body.append(members);
  await act(async () => new Promise(resolve => window.setTimeout(resolve, 110)));
  await act(async () => host.querySelector<HTMLButtonElement>('.pip-guide__next')!.click());
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add an expense');
});

it('walks the group marker contract without changing steps on its own', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  const markers = ['group-members', 'group-add-expense', 'group-settlement'].map((name, index) => {
    const element = document.createElement('button');
    element.dataset.pipGuide = name;
    Object.defineProperty(element, 'getClientRects', { value: () => [{ width: 180, height: 44 }] });
    Object.defineProperty(element, 'getBoundingClientRect', { value: () => targetRect(20, 80 + index * 100, 180, 44) });
    document.body.append(element);
    return element;
  });
  await act(async () => root.render(<FirstSignInGuide kind="group" />));
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
  await act(async () => new Promise(resolve => window.setTimeout(resolve, 1200)));
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
  await act(async () => host.querySelector<HTMLButtonElement>('.pip-guide__next')!.click());
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add an expense');
  await act(async () => host.querySelector<HTMLButtonElement>('.pip-guide__next')!.click());
  expect(host.querySelector('dialog h2')?.textContent).toBe('Review group transfers');
  markers.forEach(marker => marker.remove());
});

it('does not close when a group target is temporarily unavailable', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await act(async () => root.render(<FirstSignInGuide kind="group" />));
  await act(async () => new Promise(resolve => window.setTimeout(resolve, 1200)));
  expect(host.querySelector('dialog')).not.toBeNull();
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
});
