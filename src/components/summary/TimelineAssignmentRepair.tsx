import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Wrench } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';
import { findTimelineAssignmentIssues, suggestRepairMembers } from '../../utils/timelineAssignmentRepair';
import { useLocale } from '../../hooks/useLocale';
import './TimelineAssignmentRepair.css';

export function TimelineAssignmentRepair() {
  const bill = useBillStore(state => state.currentBill);
  const repair = useBillStore(state => state.repairTimelineAssignments);
  const accountId = useAuthStore(state => state.user?.id);
  const { locale } = useLocale();
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const issues = useMemo(() => findTimelineAssignmentIssues(bill), [bill]);
  const suggestion = useMemo(() => bill ? suggestRepairMembers(bill) : [], [bill]);
  const suggestKey = suggestion.join('|');
  const members = useMemo(() => {
    if (!bill) return [];
    const map = new Map([...(bill.members || []), ...(bill.timelineMembers || [])].map(m => [m.id, m]));
    return Array.from(map.values());
  }, [bill]);

  useEffect(() => { setSelected(suggestion); setExpanded(false); setMessage(''); }, [bill?.id, suggestKey]);
  if (!bill || !issues.length) return null;
  const readOnly = Boolean(bill.isSharedBill) || isBillReadOnly(bill, accountId);
  const hasPayments = Boolean((bill.settled_transfers || []).length || Object.values(bill.transfer_confirmations || {}).some(record => record.payerConfirmed || record.receiverConfirmed));
  const copy = {
    vi: { title: `${issues.length} món đang có ID thành viên cũ`, hint: 'Các khoản chia hiện có thể sai. Không gửi hóa đơn trước khi kiểm tra.', action: 'Sửa phân bổ', choose: 'Chọn những người thực sự dùng các món này:', confirm: 'Áp dụng cho món bị lỗi', cancel: 'Hủy', approve: `Thay danh sách chia tiền của ${issues.length} món đang lỗi bằng các thành viên đã chọn? Các món khác và người trả trước sẽ giữ nguyên.`, done: 'Đã cập nhật phân bổ; hãy kiểm tra công nợ và tải lại link.', unavailable: 'Chỉ chủ hóa đơn mới có thể sửa.' },
    en: { title: `${issues.length} items have outdated member IDs`, hint: 'These amounts may be misallocated. Review before sharing.', action: 'Repair assignments', choose: 'Select who actually shared these items:', confirm: 'Apply to affected items', cancel: 'Cancel', approve: `Replace assigned people on ${issues.length} affected items? Other items and payers remain unchanged.`, done: 'Assignments updated. Review settlements and reload the shared link.', unavailable: 'Only the bill owner may repair.' },
    ru: { title: `${issues.length} позиций со старыми ID участников`, hint: 'Суммы могут быть распределены неверно. Проверьте перед отправкой.', action: 'Исправить распределение', choose: 'Выберите тех, кто действительно делит эти позиции:', confirm: 'Исправить позиции', cancel: 'Отмена', approve: `Изменить участников для ${issues.length} проблемных позиций? Остальные позиции и плательщики не изменятся.`, done: 'Распределение обновлено. Проверьте переводы и перезагрузите ссылку.', unavailable: 'Исправить может только владелец счета.' },
    zh: { title: `${issues.length} 个项目包含过时的成员 ID`, hint: '分摊金额可能不正确，请在分享前检查。', action: '修复分摊', choose: '选择真正参与这些项目的人：', confirm: '应用到有问题的项目', cancel: '取消', approve: `要将 ${issues.length} 个项目的分摊成员替换为所选成员吗？其他项目与付款人保持不变。`, done: '分摊已更新，请检查转账并刷新分享链接。', unavailable: '仅账单所有者可修改。' },
  }[locale];
  const toggle = (id: string) => setSelected(before => before.includes(id) ? before.filter(value => value !== id) : [...before, id]);
  const apply = () => {
    if (readOnly || !selected.length) return;
    if (!window.confirm(copy.approve)) return;
    if (repair(selected)) { setExpanded(false); setMessage(copy.done); }
  };
  return (
    <section className="fs-repair" role="alert">
      <div className="fs-repair-heading"><AlertTriangle size={19} aria-hidden="true" /><div><strong>{copy.title}</strong><p>{copy.hint}</p></div></div>
      {!readOnly && !hasPayments && <button type="button" className="fs-repair-button" onClick={() => setExpanded(value => !value)}><Wrench size={15} />{copy.action}</button>}
      {hasPayments && <p className="fs-repair-note">{locale === 'ru' ? 'Есть отмеченные переводы. Сначала проверьте или отмените подтверждения; автоматическое исправление заблокировано.' : locale === 'vi' ? 'Đã có khoản báo/xác nhận thanh toán. Hãy kiểm tra hoặc hủy các xác nhận trước; không tự thay đổi công nợ.' : locale === 'zh' ? '已有付款记录。请先检查或撤销确认，修复功能已锁定。' : 'Payment reports exist. Review or undo them before repairing allocations.'}</p>}
      {readOnly && <p className="fs-repair-note">{copy.unavailable}</p>}
      {expanded && !readOnly && <div className="fs-repair-editor"><p>{copy.choose}</p><div className="fs-repair-chips">{members.map(member => <button key={member.id} type="button" aria-pressed={selected.includes(member.id)} onClick={() => toggle(member.id)}>{member.name || '—'}{selected.includes(member.id) && <CheckCircle2 size={14}/>}</button>)}</div><div className="fs-repair-controls"><button type="button" onClick={() => setExpanded(false)}>{copy.cancel}</button><button type="button" onClick={apply} disabled={!selected.length}>{copy.confirm} ({issues.length})</button></div></div>}
      {message && <p className="fs-repair-note" role="status">{message}</p>}
    </section>
  );
}
