import { describe, expect, it } from 'vitest';
import { workspacePaymentContext, type WorkspacePaymentEvidence } from './financialPaymentWorkspace';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';
const actor = '00000000-0000-4000-8000-000000000001';
function bill() { return { id:'bill', user_id:actor, calculationVersion:CALCULATION_VERSION_V2, mode:'SINGLE', currency:'RUB', splitMode:'ITEMIZED', taxBase:'SUBTOTAL', members:[{id:'a'},{id:'b'}], paidByMemberId:'a', taxPercent:'0',tipPercent:'0', items:[{id:'i',price:'1.005',quantity:'1',assignedMemberIds:['b']}] }; }
function evidence(b: ReturnType<typeof bill> = bill()): WorkspacePaymentEvidence { return { actorId:actor, bill:b, ready:true, save:{status:'saved',ownerId:actor,billId:b.id,revision:JSON.stringify(b)} }; }
describe('Financial V2 workspace evidence', () => {
  it('projects only a strict acknowledged owner snapshot', () => { const e=evidence(); const c=workspacePaymentContext(e); expect(c?.snapshotRevision).toBe(e.save?.revision); expect(c?.financialInput.single.items[0].price).toBe('1.005'); });
  it.each(['queued','saving','error','skipped','superseded','cancelled'])('rejects %s save', status => { const e=evidence(); expect(workspacePaymentContext({...e,save:{...e.save,status}})).toBe(null); });
  it('rejects missing evidence and hydration', () => { const e=evidence(); expect(workspacePaymentContext({...e,save:null})).toBe(null); expect(workspacePaymentContext({...e,ready:false})).toBe(null); });
  it('rejects different actor, owner and bill', () => { const e=evidence(); expect(workspacePaymentContext({...e,actorId:null})).toBe(null); expect(workspacePaymentContext({...e,save:{...e.save!,ownerId:'other'}})).toBe(null); expect(workspacePaymentContext({...e,save:{...e.save!,billId:'other'}})).toBe(null); });
  it('rejects local changes after acknowledgement, including nonfinancial identity changes', () => { const e=evidence(); expect(workspacePaymentContext({...e,bill:{...bill(),members:[{id:'a',userId:actor},{id:'b'}]}})).toBe(null); });
  it('rejects shared and history projections even with matching ack', () => { for (const patch of [{isSharedBill:true},{__historyProjection:true}]) expect(workspacePaymentContext(evidence({...bill(),...patch}))).toBe(null); });
  it('allows only exact fresh received detail for the authenticated recipient', () => {
    const sender = '00000000-0000-4000-8000-000000000002';
    const b = { ...bill(), user_id: sender, isSharedBill: true, shareId: 'share' };
    const received = { actorId: actor, ownerId: sender, billId: b.id, shareId: b.shareId, revision: JSON.stringify(b) };
    const e = { actorId: actor, bill: b, ready: true, received };
    expect(workspacePaymentContext(e)?.isOwner).toBe(false);
    expect(workspacePaymentContext({ ...e, received: null })).toBeNull();
    expect(workspacePaymentContext({ ...e, received: { ...received, actorId: sender } })).toBeNull();
    expect(workspacePaymentContext({ ...e, bill: { ...b, shareId: 'other' } })).toBeNull();
    expect(workspacePaymentContext({ ...e, bill: { ...b, __historyProjection: true } })).toBeNull();
    expect(workspacePaymentContext({ ...e, bill: { ...b, taxPercent: '20' } })).toBeNull();
  });
  it('rejects unsupported version, numeric transport and incomplete assignments', () => { for (const b of [{...bill(),calculationVersion:'future'},{...bill(),tipPercent:0},{...bill(),items:[{...bill().items[0],assignedMemberIds:[]}]}]) expect(workspacePaymentContext(evidence(b as ReturnType<typeof bill>))).toBe(null); });
  it('retains explicit timeline mode and inactive placeholder', () => { const b={...bill(),mode:'TIMELINE',expenses:[]}; const c=workspacePaymentContext(evidence(b)); expect(c?.financialInput.mode).toBe('TIMELINE'); expect(c?.financialInput.single.items).toEqual([]); });
});
