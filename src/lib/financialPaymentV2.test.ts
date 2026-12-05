import { describe, expect, it } from 'vitest';
import { parseFinancialPaymentLedgerV2, parseFinancialPaymentAckV2, type FinancialPaymentContext } from './financialPaymentV2';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';
const payer = '00000000-0000-4000-8000-000000000001';
const receiver = '00000000-0000-4000-8000-000000000002';
const revision = '00000000-0000-4000-8000-000000000003';
const key = 'v2:RUB:62:61:125';
const context: FinancialPaymentContext = { billId: 'bill', actorId: payer, isOwner: true, financialInput: {
  calculationVersion: CALCULATION_VERSION_V2, currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', memberIds: ['a','b'],
  single: { id: 'single', payerId: 'a', servicePercent: '0', taxPercent: '0', items: [{ id: 'i', price: '1.25', quantity: '1', assignedMemberIds: ['b'] }] }, expenses: []
} };
function fixture() { return { billId: 'bill', title: 'Bill', calculationVersion: CALCULATION_VERSION_V2, revisionToken: revision, revisionNumber: 1, currency: 'RUB', minorUnitScale: 100, consentRequired: false, historicalReviewRequired: false, financialInput: structuredClone(context.financialInput), members: [{id:'a',name:'A'},{id:'b',name:'B'}], transfers: [{key,fromMemberId:'b',toMemberId:'a',amountMinor:'125',amountDecimal:'1.25',payerUserId:payer,receiverUserId:receiver,status:'pending',source:'none',locked:false,lockReason:null,historicalReviewRequired:false,payerIdentityVerified:false,receiverIdentityVerified:true,authorizationReady:true,canReport:true,canConfirm:false,canCancelReport:false,canUndoConfirmation:false}] }; }
describe('Financial V2 exact RPC contract', () => {
  it('decodes exact bigint and permits initiation before verification', () => { const r = parseFinancialPaymentLedgerV2(fixture(),context); expect(r.transfers[0].amountMinor).toBe(125n); expect(r.transfers[0].canReport).toBe(true); });
  it.each([{amountMinor:125},{amountMinor:'0125'},{amountMinor:'135'},{amountDecimal:'1.250'},{key:'b>a:1'},{fromMemberId:'a'},{canConfirm:true},{canCancelReport:true},{payerUserId:null},{receiverUserId:payer},{status:'confirmed'},{locked:true},{authorizationReady:false}])('rejects invalid transfer %j', patch => { const r = fixture(); Object.assign(r.transfers[0],patch); expect(() => parseFinancialPaymentLedgerV2(r,context)).toThrow(); });
  it.each([{revisionNumber:0},{revisionNumber:1.5},{revisionToken:'bad'},{calculationVersion:'legacy'},{minorUnitScale:1},{consentRequired:true},{billId:'other'},{historicalReviewRequired:true}])('rejects invalid envelope %j', patch => { expect(() => parseFinancialPaymentLedgerV2({...fixture(),...patch},context)).toThrow(); });
  it('rejects stale projection', () => { const r = fixture(); r.financialInput = {...r.financialInput, taxBase:'SUBTOTAL_PLUS_SERVICE'}; expect(() => parseFinancialPaymentLedgerV2(r,context)).toThrow(); });
  it('rejects incomplete owner ledger and duplicate transfer', () => { const r = fixture(); expect(() => parseFinancialPaymentLedgerV2({...r,transfers:[]},context)).toThrow(); expect(() => parseFinancialPaymentLedgerV2({...r,transfers:[...r.transfers,...r.transfers]},context)).toThrow(); });
  it('rejects unrelated transfer for shared viewer', () => { const r = fixture(); r.transfers[0].canReport = false; expect(() => parseFinancialPaymentLedgerV2(r,{...context,actorId:revision,isOwner:false})).toThrow(); });
  it('accepts empty filtered ledger for shared viewer', () => { expect(parseFinancialPaymentLedgerV2({...fixture(),transfers:[]},{...context,isOwner:false}).transfers).toEqual([]); });
  it('accepts locked historical payment without actions', () => { const r = fixture(); Object.assign(r.transfers[0],{status:'legacy_locked',locked:true,lockReason:'historical_payment_reconciliation',historicalReviewRequired:true,authorizationReady:false,canReport:false}); r.historicalReviewRequired=true; expect(parseFinancialPaymentLedgerV2(r,context).transfers[0].locked).toBe(true); });
  it('checks exact acknowledgement', () => { const expected = {key,revisionToken:revision,amountMinor:125n,action:'report' as const}; const ack = {key,revisionToken:revision,amountMinor:'125',calculationVersion:CALCULATION_VERSION_V2,status:'reported',changed:true}; expect(parseFinancialPaymentAckV2(ack,expected).amountMinor).toBe(125n); for (const patch of [{amountMinor:'135'},{revisionToken:payer},{status:'confirmed'},{changed:'true'},{key:'bad'}]) expect(() => parseFinancialPaymentAckV2({...ack,...patch},expected)).toThrow(); });
});
