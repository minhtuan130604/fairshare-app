import { afterEach, describe, expect, it, vi } from 'vitest';
import { canChangeBillCurrency, DEFAULT_CURRENCY_KEY, readDefaultCurrency, writeDefaultCurrency } from './currencyPreference';
import type { BillSession } from '../types/bill';
const bill: BillSession = {id:'bill',title:'Dinner',date:'2026-11-20',currency:'VND',members:[],items:[],paidByMemberId:'',taxPercent:0,tipPercent:0,splitMode:'ITEMIZED',user_id:'owner'};
afterEach(() => vi.unstubAllGlobals());
describe('currency preferences', () => {
  it('defaults to VND and persists explicit RUB without mutating a bill', () => {
    const storage = new Map<string,string>();
    vi.stubGlobal('localStorage', {getItem:(key:string) => storage.get(key) ?? null,setItem:(key:string,value:string) => storage.set(key,value)});
    expect(readDefaultCurrency()).toBe('VND');
    expect(writeDefaultCurrency('RUB')).toBe(true);
    expect(readDefaultCurrency()).toBe('RUB');
    expect(storage.get(DEFAULT_CURRENCY_KEY)).toBe('RUB');
    expect(bill.currency).toBe('VND');
    storage.set(DEFAULT_CURRENCY_KEY,'invalid'); expect(readDefaultCurrency()).toBe('VND');
  });
  it('handles denied storage without throwing or claiming success', () => {
    vi.stubGlobal('localStorage',{getItem:() => {throw Error('denied');},setItem:() => {throw Error('denied');}});
    expect(readDefaultCurrency()).toBe('VND'); expect(writeDefaultCurrency('RUB')).toBe(false);
  });
  it('only permits explicit relabeling of owned, non-shared, unreported bills', () => {
    expect(canChangeBillCurrency(bill,'owner')).toBe(true);
    expect(canChangeBillCurrency(bill,'other')).toBe(false);
    expect(canChangeBillCurrency(bill)).toBe(false);
    expect(canChangeBillCurrency({...bill,user_id:undefined})).toBe(true);
    expect(canChangeBillCurrency({...bill,isSharedBill:true},'owner')).toBe(false);
    expect(canChangeBillCurrency({...bill,shareId:'shared'},'owner')).toBe(false);
    expect(canChangeBillCurrency({...bill,settled_transfers:['transfer']},'owner')).toBe(false);
    expect(canChangeBillCurrency({...bill,transfer_confirmations:{transfer:{payerConfirmed:true,receiverConfirmed:false}}},'owner')).toBe(false);
    expect(canChangeBillCurrency({...bill,transfer_confirmations:{transfer:{payerConfirmed:false,receiverConfirmed:true}}},'owner')).toBe(false);
    expect(canChangeBillCurrency(undefined,'owner')).toBe(false);
  });
});
