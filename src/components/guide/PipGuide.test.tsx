// @vitest-environment happy-dom
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { calculateGuidePlacement, FirstSignInGuide } from './PipGuide';
import type { GuideKind } from './pipGuideCopy';
import { prefetchGuideEligibility } from './guideEligibility';
import { deferred } from '../../test/fixtures/persistence';

const { rpc, identity } = vi.hoisted(() => ({ rpc: vi.fn(), identity: { owner: 'owner-a', epoch: 0 } }));
vi.mock('../../lib/accountIdentity', () => ({ captureIdentitySession: () => {
  const { owner, epoch } = identity;
  return { owner, epoch, current: () => identity.owner === owner && identity.epoch === epoch };
} }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../ui/PipCoverageArt', () => ({ PipCoverageArt: () => null }));

const reactEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let priorAct: boolean | undefined;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const fastSession = '35d664b4-8452-4aa3-8db0-8135901647ae';
const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
const guideAttemptKey = (kind: GuideKind) => `fairshare:guide-attempt:${fastSession}:${kind}`;
const mockLocks = () => Object.defineProperty(navigator, 'locks', {
  configurable: true, value: { request: async (_key: string, callback: () => Promise<boolean>) => callback() },
});
const renderGuide = (kind: GuideKind, key: string | number = kind, sessionId?: string) =>
  act(async () => root.render(<FirstSignInGuide kind={kind} key={key} sessionId={sessionId} />));
const pendingClaim = () => {
  const pending = deferred<{ data: boolean; error: null }>();
  rpc.mockReturnValueOnce(pending.promise).mockResolvedValue({ data: false, error: null });
  return pending;
};

beforeEach(() => {
  priorAct = reactEnvironment.IS_REACT_ACT_ENVIRONMENT;
  reactEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  rpc.mockReset();
  identity.owner = 'owner-a';
  identity.epoch++;
});

const targetRect = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height, width, height });
const mountTarget = (name: string) => {
  const element = document.createElement('button');
  element.dataset.pipGuide = name;
  Object.defineProperty(element, 'getClientRects', { value: () => [{ width: 120, height: 40 }] });
  Object.defineProperty(element, 'getBoundingClientRect', { value: () => targetRect(20, 80, 120, 40) });
  document.body.append(element);
  return element;
};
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
  document.querySelectorAll('[data-pip-guide]').forEach(element => element.remove());
  if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks);
  else Reflect.deleteProperty(navigator, 'locks');
  for (const kind of ['single', 'group', 'reports'] as const) localStorage.removeItem(guideAttemptKey(kind));
  vi.restoreAllMocks();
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

it('keeps returning guides absent across repeated workspace remounts', async () => {
  rpc.mockResolvedValue({ data: false, error: null });
  for (let i = 0; i < 20; i++) {
    await renderGuide(i % 2 ? 'group' : 'single', i);
    expect(host.querySelector('dialog, button')).toBeNull();
  }
  expect(rpc.mock.calls.map(([, params]) => params)).toEqual([{ p_kind: 'single' }, { p_kind: 'group' }]);
});

it('retries a transient failure on a later mount', async () => {
  rpc.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: true, error: null });
  await renderGuide('single', 'offline');
  expect(host.querySelector('dialog')).toBeNull();
  await renderGuide('single', 'retry');
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(host.querySelector('dialog')).not.toBeNull();
});

it('retains a pending claim until its guide can be displayed, then consumes it once', async () => {
  const pending = pendingClaim();
  await renderGuide('single', 'first');
  await renderGuide('single', 'pending-remount');
  await renderGuide('group', 'group');
  await act(async () => { pending.resolve({ data: true, error: null }); });
  expect(host.querySelector('dialog')).toBeNull();
  mountTarget('single-scan');
  await renderGuide('single', 'return');
  expect(host.querySelector('dialog h2')?.textContent).toBe('Scan a receipt');
  await renderGuide('single', 'again');
  expect(host.querySelector('dialog')).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('does not deliver an old account claim after A to B to A', async () => {
  const pending = pendingClaim();
  await renderGuide('single', 'old-a');
  identity.owner = 'owner-b'; identity.epoch++;
  await renderGuide('single', 'b');
  identity.owner = 'owner-a'; identity.epoch++;
  await renderGuide('single', 'new-a');
  await act(async () => { pending.resolve({ data: true, error: null }); });
  expect(host.querySelector('dialog')).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(3);
});

it('requests and renders the group guide separately from the single bill', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await renderGuide('single', 'single');
  await renderGuide('group', 'group');
  expect(rpc.mock.calls.map(([, params]) => params)).toEqual([{ p_kind: 'single' }, { p_kind: 'group' }]);
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
});

it('requests the spending report guide and displays report-specific steps', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await renderGuide('reports');
  expect(rpc).toHaveBeenCalledExactlyOnceWith('fairshare_claim_first_sign_in_bill_guide', { p_kind: 'reports' });
  expect(host.querySelector('dialog h2')?.textContent).toBe('Choose a period');
});

it('keeps the empty group guide open while its CTA renders after the first frame', async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await renderGuide('group');
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
  mountTarget('group-members');
  await vi.waitFor(() => expect(host.querySelector('dialog')?.getAttribute('style')).toContain('visibility: visible'));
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
  await renderGuide('group');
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
  await renderGuide('group');
  await act(async () => new Promise(resolve => window.setTimeout(resolve, 1200)));
  expect(host.querySelector('dialog')).not.toBeNull();
  expect(host.querySelector('dialog h2')?.textContent).toBe('Add group members');
});

// Freeze animation frames: a ready marker must still be highlighted immediately.
it.each([
  ['single', 'single-scan'], ['group', 'group-members'], ['reports', 'reports-period'],
] as const)('positions the %s guide without waiting for animation frames', async (kind, marker) => {
  const target = mountTarget(marker);
  const pending = pendingClaim();
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0);
  await renderGuide(kind);
  expect(host.querySelector('dialog')).toBeNull();
  await act(async () => { pending.resolve({ data: true, error: null }); });
  expect(target.classList.contains('pip-guide__target')).toBe(true);
  expect(host.querySelector('dialog')?.style.visibility).toBe('visible');
});

it('keeps a confirmed guide pending until the first marker actually appears', async () => {
  rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValue({ data: false, error: null });
  await renderGuide('reports', 'loading');
  expect(host.querySelector('dialog')?.style.visibility).toBe('hidden');
  await renderGuide('single', 'away');
  const target = mountTarget('reports-period');
  await renderGuide('reports', 'return');
  expect(target.classList.contains('pip-guide__target')).toBe(true);
  expect(host.querySelector('dialog')?.style.visibility).toBe('visible');
  await renderGuide('reports', 'already-presented');
  expect(host.querySelector('dialog')).toBeNull();
  expect(rpc.mock.calls.map(([, params]) => params)).toEqual([{ p_kind: 'reports' }, { p_kind: 'single' }]);
});

const prefetchFast = async () => {
  mockLocks();
  rpc.mockResolvedValueOnce({ data: { single: true, group: true, reports: true }, error: null });
  await prefetchGuideEligibility(identity.owner, identity.epoch, fastSession);
};

it('preloads eligibility once without claiming and presents while the selected claim is pending', async () => {
  await prefetchFast();
  await prefetchGuideEligibility(identity.owner, identity.epoch, fastSession);
  expect(rpc.mock.calls).toEqual([['fairshare_get_first_sign_in_guide_status']]);
  const target = mountTarget('single-scan');
  const pending = pendingClaim();
  await renderGuide('single', 'fast', fastSession);
  expect(target.classList.contains('pip-guide__target')).toBe(true);
  expect(rpc.mock.calls[1]).toEqual(['fairshare_claim_first_sign_in_bill_guide', { p_kind: 'single' }]);
  await act(async () => { pending.resolve({ data: true, error: null }); });
  expect(host.querySelector('dialog')?.style.visibility).toBe('visible');
});

it('removes the optimistic guide and spotlight when the server declines the claim', async () => {
  await prefetchFast();
  const target = mountTarget('group-members');
  const pending = pendingClaim();
  await renderGuide('group', 'fast', fastSession);
  expect(target.classList.contains('pip-guide__target')).toBe(true);
  await act(async () => { pending.resolve({ data: false, error: null }); });
  expect(host.querySelector('dialog')).toBeNull();
  expect(target.classList.contains('pip-guide__target')).toBe(false);
  await renderGuide('group', 'remount', fastSession);
  expect(host.querySelector('dialog')).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
});

it.each(['prior-tab-attempt', 'status-error'] as const)('waits for the atomic claim on %s', async reason => {
  if (reason === 'prior-tab-attempt') {
    await prefetchFast();
    localStorage.setItem(guideAttemptKey('reports'), '1');
  } else {
    mockLocks();
    rpc.mockRejectedValueOnce(new Error('offline'));
    await prefetchGuideEligibility(identity.owner, identity.epoch, fastSession);
  }
  const target = mountTarget('reports-period');
  const pending = pendingClaim();
  await renderGuide('reports', 'fallback', fastSession);
  expect(host.querySelector('dialog')).toBeNull();
  await act(async () => { pending.resolve({ data: true, error: null }); });
  expect(target.classList.contains('pip-guide__target')).toBe(true);
});
