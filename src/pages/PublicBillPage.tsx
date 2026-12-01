import { useEffect, useMemo, useState } from 'react';
import { QrCode } from 'lucide-react';
import { ArrowRight, Check, Copy, CreditCard, Home, X, Download } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from '../utils/calculations';
import { formatCurrency, formatDate } from '../utils/formatters';
import type { BillSession, Member } from '../types/bill';
import { useLocale, t } from '../hooks/useLocale';
import { isValidUUID } from '../utils/isValidUUID';
import { bounded } from '../store/saveQueue';

interface PublicBillPageProps { billId: string }
type PublicProfile = {
  name?: string; display_name?: string; bank_name?: string; account_number?: string; account_holder?: string;
  russia_bank?: string; russia_account_holder?: string; phone_number?: string; sbp_phone?: string;
  custom_qr_url?: string; russia_qr_url?: string;
};
type PaymentMember = Member & {
  userId?: string; user_id?: string; sbp_phone?: string;
  payment_info?: Partial<PublicProfile>;
};

const normalizeRussianPhone = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) return `+7${digits.slice(1)}`;
  if (digits.length === 11 && digits.startsWith('7')) return `+${digits}`;
  if (digits.length === 10) return `+7${digits}`;
  return phone.trim();
};

const normaliseBill = (row: Record<string, unknown>): BillSession => {
  const value = (row.data && typeof row.data === 'object' ? row.data : row) as Partial<BillSession>;
  return {
    ...(value as BillSession), id: String(value.id || row.id),
    title: String(value.title || row.title || 'FairShare'),
    date: String(value.date || row.created_at || new Date().toISOString()),
    currency: value.currency === 'RUB' ? 'RUB' : 'VND',
    members: Array.isArray(value.members) ? value.members : [],
    items: Array.isArray(value.items) ? value.items : [],
    expenses: Array.isArray(value.expenses) ? value.expenses : [],
    mode: value.mode || (Array.isArray(value.expenses) && value.expenses.length ? 'TIMELINE' : 'SINGLE'),
    taxPercent: Number(value.taxPercent) || 0, tipPercent: Number(value.tipPercent) || 0,
  };
};

export function PublicBillPage({ billId }: PublicBillPageProps) {
  const [bill, setBill] = useState<BillSession | null>(null);
  const [, setProfile] = useState<PublicProfile | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState('all');
  const [selectedTransferKey, setSelectedTransferKey] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [copied, setCopied] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [installEvent, setInstallEvent] = useState<(Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null>(null);
  const [pwaVisible, setPwaVisible] = useState(false);
  const { locale } = useLocale();

  useEffect(() => {
    try { setPwaVisible(sessionStorage.getItem('fairshare_pwa_banner_dismissed') !== 'true' && !window.matchMedia('(display-mode: standalone)').matches); } catch { setPwaVisible(true); }
    const onInstallPrompt = (event: Event) => { event.preventDefault(); setInstallEvent(event as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }); };
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onInstallPrompt);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const cacheKey = `fairshare_public_bill_cache_${billId}`;
      const cachedBill = () => {
        try {
          const cached = localStorage.getItem(cacheKey);
          return cached ? JSON.parse(cached) as { bill: BillSession; profile: PublicProfile | null } : null;
        } catch { return null; }
      };
      const showCached = () => {
        const cached = cachedBill();
        if (!cached?.bill) return false;
        const cachedNormalized = normaliseBill(cached.bill as unknown as Record<string, unknown>);
        setBill(cachedNormalized); setProfile(cached.profile || null); setOffline(true); setStatus('ready');
        return true;
      };
      if (!supabase) { if (!showCached()) setStatus('error'); return; }
      setStatus('loading'); setOffline(false);
      try {
        const { data: billRow, error } = await bounded(supabase.from('bills').select('*').eq('id', billId).maybeSingle());
        if (error) throw error;
        if (!billRow) { if (active) setStatus('missing'); return; }
        const loadedBill = normaliseBill(billRow as Record<string, unknown>);
        let loadedProfile: PublicProfile | null = null;
        const profileIds = new Set<string>();
        // Exact profile IDs only. No owner-default, name-matching, or guest inference.
        for (const member of [...(loadedBill.members || []), ...(loadedBill.timelineMembers || [])] as PaymentMember[]) {
          const accountId = String(member.userId || member.user_id || (isValidUUID(member.id) ? member.id : '')).trim();
          if (isValidUUID(accountId)) profileIds.add(accountId);
        }
        if (profileIds.size) {
          const result = await bounded(supabase.from('profiles')
          .select('id, display_name, bank_name, account_number, account_holder, russia_bank, russia_account_holder, phone_number, custom_qr_url, russia_qr_url')
          .in('id', [...profileIds]));
          if (result.error) console.warn('Unable to load public payment profiles:', result.error.message);
          const profiles = (result.data || []) as (PublicProfile & { id?: string })[];
          // No global payment profile: every bank account belongs to a
          // specific verified settlement recipient, not the bill owner.
          loadedProfile = null;
          if (profiles.length) {
            const profileById = new Map(profiles.map((item) => [String(item.id), item]));
            for (const member of [...(loadedBill.members || []), ...(loadedBill.timelineMembers || [])] as PaymentMember[]) {
              const memberUserId = String(member.userId || member.user_id || (isValidUUID(member.id) ? member.id : '')).trim();
              if (isValidUUID(memberUserId)) (member as PaymentMember & { payment_profile?: PublicProfile }).payment_profile = profileById.get(memberUserId);
            }
          }
        }
        if (active) {
          setBill(loadedBill); setProfile(loadedProfile); setOffline(false); setStatus('ready');
          try { localStorage.setItem(cacheKey, JSON.stringify({ bill: loadedBill, profile: loadedProfile })); } catch (cacheError) { console.warn('Unable to cache public bill:', cacheError); }
        }
      } catch (error) {
        console.error('Unable to load public bill:', error);
        if (active && !showCached()) setStatus('error');
      }
    };
    void load();
    return () => { active = false; };
  }, [billId]);

  const breakdowns = useMemo(() => calculateMemberBreakdowns(bill), [bill]);
  const totals = useMemo(() => bill ? calculateBillTotals(bill) : null, [bill]);
  const settlements = useMemo(() => calculateSettlements(breakdowns), [breakdowns]);
  const billMembers = useMemo(() => bill
    ? [...(bill.members || []), ...(bill.timelineMembers || [])].filter((member, index, list) => list.findIndex(other => other.id === member.id) === index)
    : [], [bill]);
  const selectedBreakdown = breakdowns.find(item => item.memberId === selectedMemberId);
  const selectedMember = billMembers.find(member => member.id === selectedMemberId);
  const isSelectedPayer = selectedMemberId !== 'all' && (selectedBreakdown?.totalPaidUpfront || 0) > 0;
  const selectedTransfers = settlements.filter(transfer => transfer.fromMemberId === selectedMemberId);
  const amountReceived = settlements.filter(transfer => transfer.toMemberId === selectedMemberId)
    .reduce((sum, transfer) => sum + transfer.amount, 0);

  const filteredItems = useMemo(() => {
    if (!bill || selectedMemberId === 'all') return [];
    if (bill.mode === 'TIMELINE') {
      return (bill.expenses || []).flatMap(expense =>
        expense.items.filter(item => {
          const ids = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : expense.participantIds;
          return ids.includes(selectedMemberId);
        }).map(item => {
          const ids = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : expense.participantIds;
          const count = ids.length || 1;
          return { ...item, section: expense.title, quantity: item.quantity / count, personalTotal: (item.price * item.quantity) / count };
        })
      );
    }
    return bill.items.filter(item => item.assignedMemberIds?.includes(selectedMemberId))
      .map(item => ({ ...item, section: '', personalTotal: item.price * item.quantity / (item.assignedMemberIds?.length || 1) }));
  }, [bill, selectedMemberId]);

  const unassignedCount = bill?.mode === 'TIMELINE'
    ? (bill.expenses || []).reduce((sum, expense) => sum + expense.items.filter(item => Array.isArray(item.assignedMemberIds) && item.assignedMemberIds.length === 0).length, 0)
    : (bill?.items || []).filter(item => !item.assignedMemberIds?.length).length;
  const isRub = bill?.currency === 'RUB';
  // The owner is NOT necessarily a creditor. Only a real settlement recipient
  // may supply bank details or an amount for a payment instruction.
  const transferKey = (transfer: (typeof settlements)[number]) =>
    `${transfer.fromMemberId}>${transfer.toMemberId}:${Math.round(transfer.amount)}`;
  const activeTransfer = selectedTransfers.length === 1
    ? selectedTransfers[0]
    : selectedTransfers.find(transfer => transferKey(transfer) === selectedTransferKey);
  const transferRecipient = billMembers.find(member => member.id === activeTransfer?.toMemberId) as PaymentMember | undefined;
  const recipientDetail = transferRecipient as (PaymentMember & { payment_profile?: PublicProfile }) | undefined;
  // A guest or an unlinked saved member never inherits the owner's
  // payment details. A verified profile is needed before showing a bank/QR.
  const recipientProfile: PublicProfile | null = recipientDetail?.payment_profile || null;
  const recipientIsLinked = Boolean(recipientProfile);
  const recipientName = recipientProfile
    ? (isRub
        ? recipientProfile.russia_account_holder || recipientProfile.account_holder || transferRecipient?.name
        : recipientProfile.account_holder || transferRecipient?.name)
    : '';
  const recipientBank = recipientProfile
    ? (isRub ? recipientProfile.russia_bank || '' : recipientProfile.bank_name || '')
    : '';
  const bankDisplayName = recipientBank || '—';
  const recipientAccount = recipientProfile
    ? (isRub ? recipientProfile.phone_number || recipientProfile.sbp_phone || '' : recipientProfile.account_number || '')
    : '';
  const paymentDetails = [
    `${t('recipient_label', locale)} ${recipientName || '—'}`,
    `${t('bank_label', locale)} ${bankDisplayName}`,
    `${t('account_or_phone_label', locale)} ${recipientAccount || '—'}`,
  ].join('\n');

  const showPaymentSection = selectedMemberId !== 'all' && selectedTransfers.length > 0;
  const formatAmount = (amount: number) => formatCurrency(amount, bill?.currency, locale);
  const copyValue = async (value: string, key: string) => {
    if (!value || value === '—') return;
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(current => current === key ? null : current), 2000);
  };
  const transferAmount = activeTransfer?.amount || 0;
  const qrUrl = !recipientProfile || !activeTransfer ? '' : isRub
    ? (recipientProfile.russia_qr_url || recipientProfile.custom_qr_url || '')
    : (recipientProfile.bank_name && recipientProfile.account_number
        ? `https://img.vietqr.io/image/${recipientProfile.bank_name}-${recipientProfile.account_number}-compact2.png?amount=${Math.round(transferAmount)}&addInfo=${encodeURIComponent(bill?.title || 'FairShare')}&accountName=${encodeURIComponent(recipientName || '')}`
        : recipientProfile.custom_qr_url || '');
  const normalizedPhone = recipientAccount ? normalizeRussianPhone(recipientAccount) : '';
  const amountToCopy = Math.round(transferAmount);
  const copyAccount = () => copyValue(isRub ? normalizedPhone : recipientAccount, 'account');
  const copyAmount = () => copyValue(String(amountToCopy), 'amount');
  const copyAll = async () => {
    if (!activeTransfer) return;
    await copyValue(`${paymentDetails}\n${t('total_bill_tab', locale)}: ${amountToCopy}\n${bill?.title || ''}`, 'all');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  const dismissPwa = () => { setPwaVisible(false); try { sessionStorage.setItem('fairshare_pwa_banner_dismissed', 'true'); } catch { /* storage may be unavailable */ } };
  const installPwa = async () => {
    if (!installEvent) return;
    await installEvent.prompt(); await installEvent.userChoice;
    setInstallEvent(null); dismissPwa();
  };

  if (status === 'loading') return <PageMessage text={t('loading_public_bill', locale)} locale={locale} />;
  if (status === 'missing') return <PageMessage text={t('missing_public_bill', locale)} locale={locale} />;
  if (status === 'error' || !bill || !totals) return <PageMessage text={t('public_bill_error', locale)} locale={locale} />;

  return (
    <main className="min-h-screen bg-canvas px-4 py-8 text-ink sm:px-6">
      <div className="mx-auto max-w-2xl space-y-5">
        {offline && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-ink-2">{t('offline_mode_badge', locale)} · {t('offline_bill_message', locale)}</p>}
        {pwaVisible && <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink-2"><span className="min-w-0">{installEvent ? <button type="button" onClick={() => void installPwa()} className="inline-flex items-center gap-2 font-semibold text-accent"><Download className="h-4 w-4 shrink-0" />{t('pwa_install_btn', locale)}</button> : /iPad|iPhone|iPod/.test(navigator.userAgent) && !('standalone' in navigator && (navigator as Navigator & { standalone?: boolean }).standalone) ? t('pwa_ios_guide', locale) : null}</span><button type="button" aria-label="Close" onClick={dismissPwa} className="shrink-0 rounded-lg p-1 hover:bg-surface-2"><X className="h-4 w-4" /></button></div>}
        <header className="rounded-3xl border border-line bg-surface p-6 text-center shadow-lg shadow-black/10">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent"><QrCode /></div>
          <p className="text-xs uppercase tracking-[0.2em] text-ink-3">{t('public_bill_subtitle', locale)}</p>
          <h1 className="mt-2 break-words text-2xl font-bold">{bill.title}</h1>
          <p className="mt-1 text-sm text-ink-3">{formatDate(bill.date, locale)}</p>
          <p className="mt-4 text-3xl font-bold text-accent">{formatAmount(totals.total)}</p>
        </header>
        {unassignedCount > 0 && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-ink-2" role="status">
          {locale === 'ru' ? `${unassignedCount} позиций не назначены участникам и не включены в долг.`
            : locale === 'vi' ? `${unassignedCount} món chưa được gán người chia. Chúng không được tự tính cho cả nhóm.`
            : locale === 'zh' ? `${unassignedCount} 个项目未分配参与人，因此未计入成员欠款。`
            : `${unassignedCount} items are unassigned and have not been charged to any participant.`}
        </p>}
        <section className="rounded-3xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-sm font-semibold">{t('select_name_to_view', locale)}</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setSelectedMemberId('all')} className={`rounded-full px-4 py-2 text-sm ${selectedMemberId === 'all' ? 'bg-accent text-white' : 'bg-surface-2 text-ink-2'}`}>{t('total_bill_tab', locale)}</button>
            {billMembers.map((member: Member) => <button type="button" key={member.id} onClick={() => setSelectedMemberId(member.id)} className={`rounded-full px-4 py-2 text-sm ${selectedMemberId === member.id ? 'bg-accent text-white' : 'bg-surface-2 text-ink-2'}`}>{member.name}</button>)}
          </div>
          {selectedMember && selectedBreakdown && <div className="mt-5 overflow-hidden rounded-2xl border border-accent/20">
            <div className="bg-accent/10 p-4">
              <p className="text-sm font-semibold">{selectedTransfers.length > 0 ? (locale === 'ru' ? 'К переводу' : locale === 'zh' ? '待转账' : locale === 'vi' ? 'Cần chuyển' : 'Transfers due') : (isSelectedPayer ? t('payerAdvance_label', locale) : (locale === 'ru' ? 'Доля участника' : locale === 'zh' ? '个人份额' : locale === 'vi' ? 'Phần tiền của bạn' : 'Your share'))}</p>
              {isSelectedPayer && <p className="mt-1 text-sm text-ink-2">{t('recipient_net_label', locale)}</p>}
              <strong className="mt-2 block text-2xl font-bold text-accent">{formatAmount(selectedTransfers.length > 0 ? selectedTransfers.reduce((sum, transfer) => sum + transfer.amount, 0) : (isSelectedPayer ? amountReceived : selectedBreakdown.totalOwed))}</strong>
            </div>
            <div className="border-t border-line p-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-3">{t('items_label', locale)}</h3>
              <div className="space-y-2.5 text-sm">{filteredItems.length ? filteredItems.map((item) => <div className="flex items-start justify-between gap-3" key={`${item.section}-${item.id}`}><span className="min-w-0 text-ink-2">{item.section ? <span className="block text-xs text-ink-3">{item.section}</span> : null}{item.name} <span className="ml-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-3">x{item.quantity}</span></span><span className="shrink-0 font-medium">{formatAmount(item.personalTotal)}</span></div>) : <p className="text-ink-3">{t('no_assigned_items', locale)}</p>}</div>
              {filteredItems.length > 0 && <div className="mt-3 flex justify-between border-t border-line pt-3 text-sm font-semibold"><span>{t('personal_food_total', locale)}</span><span>{formatAmount(selectedBreakdown.subtotal)}</span></div>}
            </div>
          </div>}
        </section>
        {showPaymentSection && <section className="rounded-3xl border border-line bg-surface p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><CreditCard className="h-5 w-5 text-accent" /> {t('transfer_info_title', locale)}</h2>
          {selectedTransfers.length > 1 && <div className="my-3 flex flex-wrap gap-2" role="group" aria-label={locale === 'ru' ? 'Выберите получателя' : 'Choose recipient'}>
            {selectedTransfers.map(transfer => <button key={transferKey(transfer)} type="button" onClick={() => setSelectedTransferKey(transferKey(transfer))}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${activeTransfer && transferKey(transfer) === transferKey(activeTransfer) ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-surface-2'}`}>
              {billMembers.find(member => member.id === transfer.toMemberId)?.name || (locale === 'ru' ? 'Получатель не найден' : 'Unknown recipient')} · {formatAmount(transfer.amount)}
            </button>)}
          </div>}
          {activeTransfer ? <>
           <p className="mt-2 text-xs text-ink-3">{locale === 'vi' ? 'Thông tin của người thực sự nhận chuyển khoản' : locale === 'ru' ? 'Реквизиты фактического получателя перевода' : locale === 'zh' ? '实际收款人的账户信息' : 'Details of the actual settlement recipient'}</p>
           <div className="mt-4 space-y-2 text-sm text-ink-2"><p>{t('recipient_label', locale)} <strong className="text-ink">{recipientName || '—'}</strong></p><p>{t('bank_label', locale)} <strong className="text-ink">{bankDisplayName}</strong></p><p>{t('account_or_phone_label', locale)} <strong className="text-ink">{recipientAccount || '—'}</strong></p></div>
          {qrUrl && <img src={qrUrl} alt="Mã QR thanh toán" className="mx-auto mt-4 h-56 w-56 rounded-xl object-contain" />}
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => void copyAccount()} disabled={!recipientAccount} className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-line px-3 py-3 text-center text-xs font-semibold hover:bg-surface-2 disabled:opacity-50">{copiedKey === 'account' ? <Check className="h-4 w-4 shrink-0 text-accent" /> : <Copy className="h-4 w-4 shrink-0" />}{copiedKey === 'account' ? t('copied', locale) : t(isRub ? 'copy_phone_sbp' : 'copy_account_number', locale)}</button>
            <button type="button" onClick={() => void copyAmount()} className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-line px-3 py-3 text-center text-xs font-semibold hover:bg-surface-2">{copiedKey === 'amount' ? <Check className="h-4 w-4 shrink-0 text-accent" /> : <Copy className="h-4 w-4 shrink-0" />}{copiedKey === 'amount' ? t('copied_amount', locale) : t('copy_amount', locale, { amount: formatAmount(amountToCopy) })}</button>
          </div>
          <button type="button" onClick={() => void copyAll()} disabled={!recipientAccount} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold hover:bg-surface-2 disabled:opacity-50">{copied ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}{copied ? t('copied', locale) : t('copy_bank_info', locale)}</button>
          {!recipientAccount && !qrUrl && <p className="mt-3 text-xs text-amber-600" role="status">{!recipientIsLinked
            ? (locale === 'ru' ? 'У получателя нет подтверждённого аккаунта FairShare. Платёжные реквизиты недоступны.' : locale === 'vi' ? 'Người nhận chưa có tài khoản FairShare liên kết. Chưa có thông tin thanh toán.' : locale === 'zh' ? '收款人尚未关联 FairShare 账号，无法显示收款信息。' : 'The recipient has no linked FairShare account. Payment details are unavailable.')
            : (locale === 'ru' ? 'Получатель не указал реквизиты. Запросите их перед переводом.' : locale === 'vi' ? 'Người nhận chưa cập nhật thông tin thanh toán. Vui lòng hỏi trước khi chuyển.' : locale === 'zh' ? '收款人尚未填写收款信息，转账前请先确认。' : 'The recipient has not provided payment details. Check before transferring.')}</p>}
          </> : <p className="mt-3 text-sm text-ink-3">{locale === 'ru' ? 'Выберите конкретного получателя выше. Нельзя использовать реквизиты владельца счёта по умолчанию.' : locale === 'vi' ? 'Chọn người nhận ở trên. Không tự dùng tài khoản chủ hóa đơn.' : locale === 'zh' ? '请选择实际收款人，不能默认使用账单所有者账户。' : 'Choose a recipient above. The bill owner is not automatically the payee.'}</p>}
        </section>}
        <button type="button" onClick={() => { window.location.href = '/'; }} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 py-4 text-center font-semibold text-white hover:opacity-90">{t('create_bill_cta', locale)} <ArrowRight className="h-4 w-4" /></button>
        <a href="/" className="flex items-center justify-center gap-2 text-sm text-ink-3"><Home className="h-4 w-4" /> {t('home_link', locale)}</a>
      </div>
    </main>
  );
}


function PageMessage({ text, locale }: { text: string; locale: 'vi' | 'ru' | 'en' | 'zh' }) {
  return <main className="flex min-h-screen items-center justify-center bg-canvas px-6 text-center text-ink"><div className="rounded-3xl border border-line bg-surface p-8 shadow-lg"><p>{text}</p><a href="/" className="mt-5 inline-flex items-center gap-2 text-accent">{t('home_link', locale)} <ArrowRight className="h-4 w-4" /></a></div></main>;
}


