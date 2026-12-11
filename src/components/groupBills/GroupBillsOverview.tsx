import { useEffect, useState } from 'react';
import { Pencil, Plus, UsersRound } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';
import { useLocale, t } from '../../hooks/useLocale';
import { calculateBillTotals } from '../../utils/calculations';
import { formatCurrency } from '../../utils/formatters';
import { Avatar } from '../ui/Avatar';
import { MemberManager } from '../members/MemberManager';
import { Modal } from '../ui/Modal';
import './GroupBillsOverview.css';

const COPY = {
  vi: { members: 'Quản lý thành viên', participants: 'thành viên', expenses: 'khoản chi', total: 'Tổng chi phí nhóm', edit: 'Đổi tên hóa đơn', newBill: 'Hóa đơn mới', incomplete: 'Chưa đủ thông tin', footer: 'Tổng tiền được tính từ các chặng chi tiêu' },
  en: { members: 'Manage members', participants: 'members', expenses: 'expenses', total: 'Group total', edit: 'Edit bill title', newBill: 'New bill', incomplete: 'Not ready', footer: 'Total calculated from timeline expenses' },
  ru: { members: 'Участники', participants: 'участников', expenses: 'расходов', total: 'Итого группы', edit: 'Изменить название счёта', newBill: 'Новый счёт', incomplete: 'Недостаточно данных', footer: 'Сумма рассчитана по этапам расходов' },
  zh: { members: '管理成员', participants: '位成员', expenses: '笔支出', total: '小组总费用', edit: '编辑账单名称', newBill: '新建账单', incomplete: '信息不完整', footer: '总额根据各阶段费用计算' },
} as const;

/** Presentation only: all amounts, membership and actions remain sourced from the existing bill engine. */
export function GroupBillsOverview({ onNewBill }: { onNewBill?: () => void } = {}) {
  const currentBill = useBillStore(state => state.currentBill);
  const updateBillTitle = useBillStore(state => state.updateBillTitle);
  const user = useAuthStore(state => state.user);
  const [editingTitle, setEditingTitle] = useState(false);
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767.98px)').matches
  );
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767.98px)');
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  if (!currentBill || currentBill.mode !== 'TIMELINE') return null;
  // TimelineExpenseList owns the read-only versioned preview; do not render legacy editors/totals.
  if ('calculationVersion' in currentBill && currentBill.calculationVersion !== undefined) return null;
  const labels = COPY[locale];
  const readOnly = isBillReadOnly(currentBill, user?.id);
  const members = [...(currentBill.members || []), ...(currentBill.timelineMembers || [])]
    .filter((member, index, list) => list.findIndex(candidate => candidate.id === member.id) === index);
  const expenseCount = currentBill.expenses?.length || 0;
  const amount = formatCurrency(calculateBillTotals(currentBill).total, currentBill.currency, locale);
  const activeMemberIds = new Set(members.map(member => member.id));
  // Presentation-only readiness indicator. Never infer payment confirmation from this.
  const incomplete = !expenseCount || (currentBill.expenses ?? []).some(expense =>
    !expense.items?.length ||
    !activeMemberIds.has(expense.payerId) ||
    expense.items.some(item =>
      !(item.assignedMemberIds?.length) ||
      item.assignedMemberIds.some(id => !activeMemberIds.has(id))
    )
  );
  const close = () => setOpen(false);
  return (
    <>
      <section className="group-bills-overview" aria-label={labels.total}>
        <div className="group-bills-overview__top">
          <div className="group-bills-overview__identity">
            <div className="group-bills-overview__title-row">
              {editingTitle && !readOnly ? (
                <input
                  className="group-bills-overview__title-input"
                  aria-label={labels.edit}
                  autoFocus
                  value={currentBill.title}
                  onChange={event => updateBillTitle(event.target.value)}
                  onBlur={() => setEditingTitle(false)}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === 'Escape') setEditingTitle(false); }}
                />
              ) : <h2 title={currentBill.title}>{currentBill.title || labels.total}</h2>}
              {!readOnly && !editingTitle && <button type="button" className="group-bills-overview__edit" aria-label={labels.edit} title={labels.edit} onClick={() => setEditingTitle(true)}><Pencil size={15} aria-hidden="true" /></button>}
            </div>
            <p>{members.length} {labels.participants} · {expenseCount} {labels.expenses}</p>
          </div>
          {incomplete && <span className="group-bills-overview__status" role="status">{labels.incomplete}</span>}
          <div className="group-bills-overview__actions">
            {onNewBill && <button type="button" className="group-bills-overview__new" onClick={onNewBill} title={labels.newBill} aria-label={labels.newBill}>
              <Plus size={15} aria-hidden="true" /> {labels.newBill}
            </button>}
            <button type="button" className="group-bills-overview__manage" data-pip-guide="group-members" onClick={() => setOpen(true)}>
              <UsersRound size={15} aria-hidden="true" /> {labels.members}
            </button>
          </div>
        </div>
        <div className="group-bills-overview__bottom">
          <strong className="group-bills-overview__amount num">{amount}</strong>
          <div className="group-bills-overview__people">
            <span className="group-bills-overview__avatars" aria-hidden="true">
              {members.slice(0, 5).map(member => <Avatar key={member.id} member={member} size="sm" />)}
              {members.length > 5 && <span className="group-bills-overview__extra">+{members.length - 5}</span>}
            </span>
            <span className="group-bills-overview__total-label">{labels.total}</span>
          </div>
        </div>
        <p className="group-bills-overview__footer">{labels.footer}</p>
        {readOnly && <p className="group-bills-overview__read-only">{t('readOnlyBillNotice', locale)}</p>}
      </section>
      <aside className="group-bills-members-card" aria-label={labels.members}>
        <div className="group-bills-members-card__header">
          <div>
            <h2>{locale === 'vi' ? 'THÀNH VIÊN' : locale === 'ru' ? 'УЧАСТНИКИ' : locale === 'zh' ? '成员' : 'MEMBERS'}</h2>
            <p>{members.length} {labels.participants}</p>
          </div>
          <button type="button" className="group-bills-members-card__manage" data-pip-guide="group-members" onClick={() => setOpen(true)}>
            <UsersRound size={15} aria-hidden="true" /> {labels.members}
          </button>
        </div>
        <div className="group-bills-members-card__list">
          {members.map(member => (
            <div className="group-bills-members-card__member" key={member.id}>
              <Avatar member={member} size="sm" />
              <span title={member.name}>{member.name}</span>
            </div>
          ))}
        </div>
      </aside>
      {isMobile ? (
        open && <div className="member-mobile-overlay"><MemberManager mobilePresentation onClose={close} /></div>
      ) : (
        <Modal isOpen={open} onClose={close} title={labels.members} maxWidth="max-w-3xl">
          <MemberManager desktopPresentation onClose={close} />
        </Modal>
      )}
    </>
  );
}
