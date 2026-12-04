import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ShieldCheck } from 'lucide-react';
import { ownClaim, readOwnVerification, changeOwnVerification } from '../../lib/billIdentity';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { invalidateSecureLedger, getPaymentSessionEpoch, subscribePaymentSession } from '../../lib/securePayments';
import type { BillSession } from '../../types/bill';

type Locale = 'vi' | 'en' | 'ru' | 'zh';
const copy = {
  vi: { title: 'Xác nhận danh tính', hint: 'Xác minh thành viên này đại diện cho bạn, không phải chấp nhận khoản nợ.', verify: 'Xác nhận đây là tôi', revoke: 'Thu hồi xác minh', verified: 'Danh tính đã xác minh', loading: 'Đang kiểm tra…', error: 'Không thể cập nhật danh tính. Hãy thử lại.', retry: 'Kiểm tra lại' },
  en: { title: 'Verify identity', hint: 'Confirm this member represents you, not acceptance of any debt.', verify: 'Confirm this is me', revoke: 'Revoke verification', verified: 'Identity verified', loading: 'Checking…', error: 'Could not update identity. Please retry.', retry: 'Check again' },
  ru: { title: 'Проверка личности', hint: 'Подтвердите, что это вы. Это не означает согласие с долгом.', verify: 'Это я', revoke: 'Отозвать подтверждение', verified: 'Личность подтверждена', loading: 'Проверка…', error: 'Не удалось обновить статус. Повторите попытку.', retry: 'Проверить снова' },
  zh: { title: '确认身份', hint: '确认此成员代表您，并不表示接受债务。', verify: '确认这是我', revoke: '撤销验证', verified: '身份已确认', loading: '正在检查…', error: '无法更新身份，请重试。', retry: '重新检查' },
} as const;
type Props = { bill: BillSession; locale: Locale; viewerId: string; onChanged: () => void };
export function BillIdentityVerification(props: Props) {
  const epoch = useSyncExternalStore(subscribePaymentSession, getPaymentSessionEpoch);
  const member = ownClaim(props.bill, props.viewerId);
  if (!props.bill.isSharedBill || props.bill.user_id === props.viewerId || !member) return null;
  return <Verification key={JSON.stringify([props.bill.id, props.bill.shareId, props.viewerId, member.id, epoch])}
    {...props} memberId={member.id} memberName={member.name} />;
}
function Verification({ bill, locale, viewerId, memberId, memberName, onChanged }: Props & { memberId: string; memberName: string }) {
  const tr = copy[locale];
  const [verified, setVerified] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const active = useRef(false);
  const locked = useRef(false);
  const sequence = useRef(0);
  const lastRead = useRef(0);
  async function run(change?: boolean) {
    if (locked.current || !active.current) return;
    const session = captureIdentitySession();
    const request = ++sequence.current;
    const valid = () => active.current && request === sequence.current && session.current() && session.owner === viewerId;
    locked.current = true;
    lastRead.current = Date.now();
    setBusy(true); setError(false); setVerified(null);
    try {
      if (change !== undefined) {
        await changeOwnVerification(bill.id, memberId, viewerId, change);
        if (!valid()) return;
        invalidateSecureLedger(bill.id);
        onChanged();
      }
      const status = await readOwnVerification(bill.id, memberId, viewerId);
      if (valid()) setVerified(status);
    } catch { if (valid()) setError(true); }
    finally { if (request === sequence.current) { locked.current = false; if (valid()) setBusy(false); } }
  }
  useEffect(() => {
    active.current = true;
    locked.current = false;
    void run();
    const resume = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRead.current >= 15_000) void run();
    };
    window.addEventListener('focus', resume);
    return () => { active.current = false; sequence.current++; window.removeEventListener('focus', resume); };
  }, [bill.id, memberId, viewerId]);
  return <section className="card p-4 space-y-2" aria-label={tr.title}>
    <h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={18} className="text-accent" />{tr.title}</h3>
    <p className="text-sm font-medium break-words">{memberName}</p>
    <p className="text-xs text-ink-3">{tr.hint}</p>
    {busy ? <p role="status" className="text-xs text-ink-3">{tr.loading}</p> : error || verified === null ?
      <><p role="alert" className="text-xs text-danger">{tr.error}</p><button type="button" className="btn btn-secondary" onClick={() => void run()}>{tr.retry}</button></> :
      <>{verified && <p role="status" className="text-sm text-accent">{tr.verified}</p>}
      <button type="button" className={verified ? 'btn btn-secondary' : 'btn btn-primary'} onClick={() => void run(!verified)}>{verified ? tr.revoke : tr.verify}</button></>}
  </section>;
}
