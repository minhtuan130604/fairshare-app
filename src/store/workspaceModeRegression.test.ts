// @vitest-environment happy-dom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const account = vi.hoisted(() => ({ id: '11111111-1111-4111-8111-111111111111', name: 'Ouranos' }));
vi.mock('../lib/supabase', () => ({ supabase: null }));
vi.mock('./useAuthStore', () => ({ useAuthStore: { getState: () => ({ user: { id: account.id, email: 'owner@example.test', user_metadata: { display_name: account.name } } }) } }));
vi.mock('./useProfileStore', () => ({ useProfileStore: { getState: () => ({ profile: { id: account.id, display_name: account.name, avatar_url: 'https://example.test/avatar.png' } }) } }));
import { useBillStore } from './useBillStore';

const originalSave = useBillStore.getState().saveBillToCloud;
const successSave = vi.fn(async () => ({ status: 'saved' as const }));

beforeEach(() => {
  useBillStore.getState().resetSessionState();

  localStorage.clear();
  sessionStorage.clear();

  useBillStore.getState().activatePersistenceOwner(
    account.id,
  );

  expect(
    useBillStore.getState().persistenceHydration,
  ).toBe('ready');

  useBillStore.setState({
    currentBill: null,
    history: [],
    workspaceDrafts: {},
    sharedBills: [],
    saveBillToCloud: successSave,
  });

  successSave.mockClear();
});

afterEach(() => {
  useBillStore.setState({
    saveBillToCloud: originalSave,
  });

  useBillStore.getState().resetSessionState();

  localStorage.clear();
  sessionStorage.clear();
});

describe('P10.2K independent bill workspaces', () => {
  it('creates a new SINGLE bill with owner; refuses to add owner a second time', async () => {
    useBillStore.getState().initializeNewBill();
    const first = useBillStore.getState().currentBill!;
    expect(first.mode).toBe('SINGLE');
    expect(first.members.map(m => m.id)).toEqual([account.id]);
    expect(first.members[0].userId).toBe(account.id);
    expect(first.paidByMemberId).toBe(account.id);
    useBillStore.getState().addMember('Ouranos');
    expect(useBillStore.getState().currentBill!.members).toHaveLength(1);
    expect(useBillStore.getState().currentBill!.items).toHaveLength(0);
  });

  it('keeps a group bill intact while switching to SINGLE and back', async () => {
    useBillStore.getState().initializeNewBill('TIMELINE');
    useBillStore.getState().updateBillTitle('Group outing');
    useBillStore.getState().addExpense();
    const group = useBillStore.getState().currentBill!;
    expect(group.expenses).toHaveLength(1);
    expect((await useBillStore.getState().switchWorkspaceMode('SINGLE')).status).toBe('saved');
    const single = useBillStore.getState().currentBill!;
    expect(single.mode).toBe('SINGLE');
    expect(single.members.map(m => m.id)).toEqual([account.id]);
    expect(single.expenses).toHaveLength(0);
    expect(useBillStore.getState().history.find(b => b.id === group.id)?.expenses).toEqual(group.expenses);
    expect((await useBillStore.getState().switchWorkspaceMode('TIMELINE')).status).toBe('saved');
    expect(useBillStore.getState().currentBill!.id).toBe(group.id);
    expect(useBillStore.getState().currentBill!.expenses).toEqual(group.expenses);
  });

  it('new bill stays in selected mode, starts empty and saves previous bill', async () => {
    useBillStore.getState().initializeNewBill('TIMELINE');
    useBillStore.getState().updateBillTitle('Trip to save');
    useBillStore.getState().addExpense();
    const previousId = useBillStore.getState().currentBill!.id;
    expect((await useBillStore.getState().createFreshBill()).status).toBe('saved');
    const fresh = useBillStore.getState().currentBill!;
    expect(fresh.id).not.toBe(previousId);
    expect(fresh.mode).toBe('TIMELINE');
    expect(fresh.members.map(m => m.id)).toEqual([account.id]);
    expect(fresh.items).toEqual([]);
    expect(fresh.expenses).toEqual([]);
    expect(useBillStore.getState().history.some(b => b.id === previousId)).toBe(true);
  });

  it('new bill appears before its old bill cloud save resolves', async () => {
    useBillStore.getState().initializeNewBill('TIMELINE');
    useBillStore.getState().updateBillTitle('Saved locally first');
    const previousId = useBillStore.getState().currentBill!.id;
    let finish!: (value: { status: 'saved' }) => void;
    const cloudSave = vi.fn(() => new Promise<{ status: 'saved' }>(resolve => { finish = resolve; }));
    useBillStore.setState({ saveBillToCloud: cloudSave });
    const pending = useBillStore.getState().createFreshBill();
    // Check BEFORE awaiting the returned Promise or a network response.
    const state = useBillStore.getState();
    expect(state.currentBill?.id).not.toBe(previousId);
    expect(state.currentBill?.mode).toBe('TIMELINE');
    expect(state.history.find(b => b.id === previousId)?.title).toBe('Saved locally first');
    expect((await pending).status).toBe('saved');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(cloudSave).toHaveBeenCalled();
    finish({ status: 'saved' });
  });

  it('offline saving does not discard the previous bill from local History', async () => {
    useBillStore.getState().initializeNewBill('SINGLE');
    useBillStore.getState().updateBillTitle('Keep while offline');
    const previousId = useBillStore.getState().currentBill!.id;
    const cloudSave = vi.fn(async () => ({ status: 'error' as const, error: 'offline' }));
    useBillStore.setState({ saveBillToCloud: cloudSave });
    expect((await useBillStore.getState().createFreshBill()).status).toBe('saved');
    expect(useBillStore.getState().currentBill!.id).not.toBe(previousId);
    expect(useBillStore.getState().history.some(b => b.id === previousId)).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(useBillStore.getState().syncError).toBe('offline');
  });

  it('mode switching renders immediately, retains old bill locally and queues background save', async () => {
    useBillStore.getState().initializeNewBill('SINGLE');
    useBillStore.getState().updateBillTitle('Must not lose');
    const previous = useBillStore.getState().currentBill!;
    let finish!: (value: { status: 'saved' }) => void;
    const cloudSave = vi.fn(() => new Promise<{ status: 'saved' }>(resolve => { finish = resolve; }));
    useBillStore.setState({ saveBillToCloud: cloudSave });
    const pending = useBillStore.getState().switchWorkspaceMode('TIMELINE');
    // Before resolving any remote request, the user sees the new workspace.
    expect(useBillStore.getState().currentBill!.mode).toBe('TIMELINE');
    expect(useBillStore.getState().history.find(b => b.id === previous.id)?.title).toBe('Must not lose');
    expect((await pending).status).toBe('saved');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(cloudSave).toHaveBeenCalled();
    finish({ status: 'saved' });
  });

  it('offline mode switch preserves the outgoing bill for retry', async () => {
    useBillStore.getState().initializeNewBill('SINGLE');
    useBillStore.getState().updateBillTitle('Keep offline');
    const old = useBillStore.getState().currentBill!;
    const cloudSave = vi.fn(async () => ({ status: 'error' as const, error: 'offline' }));
    useBillStore.setState({ saveBillToCloud: cloudSave });
    expect((await useBillStore.getState().switchWorkspaceMode('TIMELINE')).status).toBe('saved');
    expect(useBillStore.getState().currentBill!.mode).toBe('TIMELINE');
    expect(useBillStore.getState().history.some(b => b.id === old.id)).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(cloudSave).toHaveBeenCalled();
    expect(useBillStore.getState().syncError).toBe('offline');
  });
});

 it('creates only unversioned bills and preserves the outgoing versioned document', async () => {
   useBillStore.getState().initializeNewBill('SINGLE');
   const first = useBillStore.getState().currentBill!;
   expect(first.calculationVersion).toBeUndefined();
   const versioned = { ...first, title: 'Versioned', calculationVersion: 'fairshare-financial-v2.0.0', taxBase: 'SUBTOTAL' as const };
   useBillStore.setState({ currentBill: versioned });
   expect((await useBillStore.getState().createFreshBill()).status).toBe('saved');
   expect(useBillStore.getState().currentBill?.calculationVersion).toBeUndefined();
   expect(useBillStore.getState().history.find(b => b.id === versioned.id)).toEqual(versioned);
 });


it('rapid alternating mode changes keep both bill IDs and committed contents', async () => {
  const state = useBillStore.getState();
  state.initializeNewBill('SINGLE');
  state.updateBillTitle('Single retained');
  const singleId = useBillStore.getState().currentBill!.id;
  await state.switchWorkspaceMode('TIMELINE');
  state.updateBillTitle('Group retained');
  state.addExpense();
  const group = useBillStore.getState().currentBill!;
  const groupId = group.id;
  const archived = useBillStore.getState().history;
  for (let i = 0; i < 20; i++) {
    const mode = i % 2 ? 'TIMELINE' : 'SINGLE';
    const pending = state.switchWorkspaceMode(mode);
    expect(useBillStore.getState().currentBill?.id).toBe(mode === 'SINGLE' ? singleId : groupId);
    expect((await pending).status).toBe('saved');
  }
  expect(useBillStore.getState().currentBill?.expenses).toEqual(group.expenses);
  expect(useBillStore.getState().workspaceDrafts.SINGLE?.title).toBe('Single retained');
  expect(useBillStore.getState().workspaceDrafts.TIMELINE?.title).toBe('Group retained');
  expect(useBillStore.getState().history).toBe(archived);
  await new Promise(resolve => setTimeout(resolve, 10));
});
