import { useEffect, useMemo, useRef, useState } from 'react';
import { QrCode } from 'lucide-react';
import { ArrowRight, Check, Copy, CreditCard, Home, X, Download } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { isVersionedBill } from '../utils/billFinancialLifecycle';
import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from '../utils/calculations';
import { formatCurrency, formatDate } from '../utils/formatters';
import type { BillSession, Member } from '../types/bill';
import { useLocale, t } from '../hooks/useLocale';
import { isPublicBillToken, publicTransferCopyValue } from '../lib/publicBillLinks';
import { bounded } from '../store/saveQueue';

interface PublicBillPageProps { billId: string; token: string }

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

export function PublicBillPage({ billId, token }: PublicBillPageProps) {
  const [bill, setBill] = useState<BillSession | null>(null);
  const [paymentQrAllowed, setPaymentQrAllowed] = useState(false);
  const [paymentRecipientMemberId, setPaymentRecipientMemberId] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState('all');
  const [selectedTransferKey, setSelectedTransferKey] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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
    setBill(null);
    setPaymentRecipientMemberId(null);
    setPaymentQrAllowed(false);
    setStatus('loading');
    setSelectedMemberId('all');
    setSelectedTransferKey('');
    setCopiedKey(null);
    // Legacy caches contained full bills and payment profiles. Never read them.
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith('fairshare_public_bill_cache_')) localStorage.removeItem(key);
      }
    } catch { /* Storage is optional. */ }
    const load = async () => {
      if (!isPublicBillToken(token) || !billId || billId.length > 200) {
        setStatus('missing');
        return;
      }
      if (!supabase) { setStatus('error'); return; }
      try {
        const { data: row, error } = await bounded(supabase.rpc('fairshare_get_public_bill', {
          p_bill_id: billId, p_token: token,
        }));
        if (!active) return;
        if (error) { setStatus('error'); return; }
        if (!row || typeof row !== 'object' || row.id !== billId ||
            !row.data || typeof row.data !== 'object') {
          setStatus('missing');
          return;
        }
        if (isVersionedBill(row.data) || (row.data.currency !== 'VND' && row.data.currency !== 'RUB')) {
          setStatus('error');
          return;
        }
        setBill(normaliseBill(row as Record<string, unknown>));
        setPaymentQrAllowed(row.paymentQrAllowed === true);
        setPaymentRecipientMemberId(typeof row.paymentRecipientMemberId === 'string' ? row.paymentRecipientMemberId : null);
        setStatus('ready');
      } catch {
        if (active) setStatus('error');
      }
    };
    void load();
    return () => { active = false; };
  }, [billId, token]);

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
  const transferKey = (transfer: (typeof settlements)[number]) =>
    JSON.stringify([transfer.fromMemberId, transfer.toMemberId, transfer.amount]);
  const activeTransfer = selectedTransfers.length === 1
    ? selectedTransfers[0]
    : selectedTransfers.find(transfer => transferKey(transfer) === selectedTransferKey);
  const showPaymentSection = selectedMemberId !== 'all' && selectedTransfers.length > 0;
  const formatAmount = (amount: number) => formatCurrency(amount, bill?.currency, locale);
  const copyValue = async (value: string, key: string) => {
    if (!value || value === '—') return;
    try { await navigator.clipboard.writeText(value); } catch { setCopiedKey('copy-error'); return; }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(current => current === key ? null : current), 2000);
  };
  const amountToCopy = activeTransfer?.amount ?? 0;
  const copyAmount = () => copyValue(publicTransferCopyValue(amountToCopy), 'amount');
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
    <main className="min-h-screen bg-canvas px-3 py-4 text-ink sm:px-6 sm:py-8">
      <div className="mx-auto max-w-2xl space-y-3 sm:space-y-5">
        {pwaVisible && (installEvent || /iPad|iPhone|iPod/.test(navigator.userAgent) && !(navigator as Navigator & { standalone?: boolean }).standalone) && <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink-2"><span className="min-w-0">{installEvent ? <button type="button" onClick={() => void installPwa()} className="inline-flex items-center gap-2 font-semibold text-accent"><Download className="h-4 w-4 shrink-0" />{t('pwa_install_btn', locale)}</button> : /iPad|iPhone|iPod/.test(navigator.userAgent) && !('standalone' in navigator && (navigator as Navigator & { standalone?: boolean }).standalone) ? t('pwa_ios_guide', locale) : null}</span><button type="button" aria-label="Close" onClick={dismissPwa} className="shrink-0 rounded-lg p-1 hover:bg-surface-2"><X className="h-4 w-4" /></button></div>}
        <header className="overflow-hidden rounded-3xl border border-line bg-surface px-4 py-5 text-center sm:p-7">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent"><QrCode /></div>
          <p className="text-xs uppercase tracking-[0.2em] text-ink-3">{t('public_bill_subtitle', locale)}</p>
          <h1 className="mt-2 break-words text-2xl font-bold">{bill.title}</h1>
          <p className="mt-1 text-sm text-ink-3">{formatDate(bill.date, locale)}</p>
          <p className="mt-4 break-words text-[clamp(1.5rem,6.5vw,2.25rem)] font-bold tabular-nums text-accent">{formatAmount(totals.total)}</p>
        </header>
        {unassignedCount > 0 && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-ink-2" role="status">
          {locale === 'ru' ? `${unassignedCount} позиций не назначены участникам и не включены в долг.`
            : locale === 'vi' ? `${unassignedCount} món chưa được gán người chia. Chúng không được tự tính cho cả nhóm.`
            : locale === 'zh' ? `${unassignedCount} 个项目未分配参与人，因此未计入成员欠款。`
            : `${unassignedCount} items are unassigned and have not been charged to any participant.`}
        </p>}
        <section className="min-w-0 rounded-2xl border border-line bg-surface p-3 sm:rounded-3xl sm:p-5">
          <h2 className="mb-3 text-sm font-semibold">{t('select_name_to_view', locale)}</h2>
          <select aria-label={t('select_name_to_view', locale)} value={selectedMemberId} onChange={event => { setSelectedMemberId(event.target.value); setSelectedTransferKey(''); setCopiedKey(null); }} className="block min-h-11 w-full min-w-0 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-ink sm:hidden">
            <option value="all">{t('total_bill_tab', locale)}</option>
            {billMembers.map((member: Member) => <option key={member.id} value={member.id}>{member.name || member.id}</option>)}
          </select>
          <div className="hidden flex-wrap gap-2 sm:flex">
            <button type="button" aria-pressed={selectedMemberId === 'all'} onClick={() => { setSelectedMemberId('all'); setSelectedTransferKey(''); setCopiedKey(null); }} className={`rounded-full px-4 py-2 text-sm ${selectedMemberId === 'all' ? 'bg-accent text-white' : 'bg-surface-2 text-ink-2'}`}>{t('total_bill_tab', locale)}</button>
            {billMembers.map((member: Member) => <button type="button" key={member.id} aria-pressed={selectedMemberId === member.id} onClick={() => { setSelectedMemberId(member.id); setSelectedTransferKey(''); setCopiedKey(null); }} className={`max-w-full break-words rounded-full px-4 py-2 text-sm ${selectedMemberId === member.id ? 'bg-accent text-white' : 'bg-surface-2 text-ink-2'}`}>{member.name || member.id}</button>)}
          </div>
          {selectedMemberId === 'all' && <div className="mt-3 space-y-2 rounded-xl bg-surface-2 p-3 text-sm">
            {breakdowns.map(member => <div key={member.memberId} className="flex items-start justify-between gap-3"><span className="min-w-0 break-words text-ink-2">{billMembers.find(m => m.id === member.memberId)?.name || '—'}</span><span className="shrink-0 font-semibold tabular-nums">{formatAmount(member.totalOwed)}</span></div>)}
            <div className="flex justify-between gap-3 border-t border-line pt-2 font-semibold"><span>{t('total_bill_tab', locale)}</span><span className="text-accent">{formatAmount(totals.total)}</span></div>
          </div>}
          {selectedMember && selectedBreakdown && <div className="mt-3 overflow-hidden rounded-2xl border border-accent/20">
            <div className="bg-accent/10 p-4">
              <p className="text-sm font-semibold">{selectedTransfers.length > 0 ? (locale === 'ru' ? 'К переводу' : locale === 'zh' ? '待转账' : locale === 'vi' ? 'Cần chuyển' : 'Transfers due') : (isSelectedPayer ? t('payerAdvance_label', locale) : (locale === 'ru' ? 'Доля участника' : locale === 'zh' ? '个人份额' : locale === 'vi' ? 'Phần tiền của bạn' : 'Your share'))}</p>
              {isSelectedPayer && <p className="mt-1 text-sm text-ink-2">{t('recipient_net_label', locale)}</p>}
              <strong className="mt-2 block break-words text-xl font-bold tabular-nums text-accent sm:text-2xl">{formatAmount(selectedTransfers.length > 0 ? selectedTransfers.reduce((sum, transfer) => sum + transfer.amount, 0) : (isSelectedPayer ? amountReceived : selectedBreakdown.totalOwed))}</strong>
            </div>
            <div className="border-t border-line p-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-3">{t('items_label', locale)}</h3>
              <div className="space-y-2.5 text-sm">{filteredItems.length ? filteredItems.map((item) => <div className="flex items-start justify-between gap-3" key={`${item.section}-${item.id}`}><span className="min-w-0 break-words text-ink-2">{item.section ? <span className="block text-xs text-ink-3">{item.section}</span> : null}{item.name} <span className="ml-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-3">x{item.quantity}</span></span><span className="shrink-0 font-medium">{formatAmount(item.personalTotal)}</span></div>) : <p className="text-ink-3">{t('no_assigned_items', locale)}</p>}</div>
              {filteredItems.length > 0 && <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-sm font-semibold"><span>{t('personal_food_total', locale)}</span><span>{formatAmount(selectedBreakdown.subtotal)}</span></div>}
            </div>
          </div>}
        </section>
        {showPaymentSection && <section className="min-w-0 rounded-2xl border border-line bg-surface p-3 sm:rounded-3xl sm:p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><CreditCard className="h-5 w-5 text-accent" /> {t('transfer_info_title', locale)}</h2>
          {selectedTransfers.length > 1 && <div className="my-3 flex flex-wrap gap-2" role="group" aria-label={locale === 'ru' ? 'Выберите получателя' : 'Choose recipient'}>
            {selectedTransfers.map(transfer => <button key={transferKey(transfer)} type="button" onClick={() => setSelectedTransferKey(transferKey(transfer))}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${activeTransfer && transferKey(transfer) === transferKey(activeTransfer) ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-surface-2'}`}>
              {billMembers.find(member => member.id === transfer.toMemberId)?.name || (locale === 'ru' ? 'Получатель не найден' : 'Unknown recipient')} · {formatAmount(transfer.amount)}
            </button>)}
          </div>}
          {activeTransfer ? <>
           <div className="mt-3 space-y-1 rounded-xl bg-surface-2 p-3"><p className="break-words text-sm text-ink-2">{billMembers.find(member => member.id === activeTransfer.toMemberId)?.name || '—'}</p><p className="break-words text-xl font-bold tabular-nums text-accent">{formatAmount(activeTransfer.amount)}</p></div>
           <button type="button" onClick={() => void copyAmount()} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line px-3 py-3 text-center text-sm font-semibold hover:bg-surface-2">{copiedKey === 'amount' ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}{copiedKey === 'amount' ? t('copied_amount', locale) : t('copy_amount', locale, { amount: formatAmount(amountToCopy) })}</button>
           {copiedKey === 'copy-error' && <p role="alert" className="mt-2 text-xs text-rose-500">{{vi:'Không thể sao chép. Hãy sao chép thủ công.',en:'Copy failed. Please copy manually.',ru:'Не удалось скопировать. Скопируйте вручную.',zh:'复制失败，请手动复制。'}[locale]}</p>}
           {paymentRecipientMemberId === activeTransfer.toMemberId ? <PublicPaymentDetails key={JSON.stringify([billId, token, activeTransfer.fromMemberId, activeTransfer.toMemberId, activeTransfer.amount, paymentQrAllowed])} billId={billId} token={token} fromId={activeTransfer.fromMemberId} toId={activeTransfer.toMemberId} currency={bill.currency} locale={locale} qrAllowed={paymentQrAllowed} amount={activeTransfer.amount} /> : <p className="mt-3 text-xs leading-relaxed text-ink-3">{{vi:'Người nhận chưa cho phép công khai thông tin chuyển khoản qua link này. Hãy liên hệ người nhận hoặc mở hóa đơn được chia sẻ trong FairShare.',en:'The recipient has not enabled public payment details for this link. Contact them or open your shared bill in FairShare.',ru:'Получатель не открыл реквизиты для этой ссылки. Свяжитесь с ним или откройте общий счёт в FairShare.',zh:'收款人未允许通过此链接公开收款信息。请联系收款人或在 FairShare 中打开共享账单。'}[locale]}</p>}
          </> : <p className="mt-3 text-sm text-ink-3">{locale === 'ru' ? 'Выберите конкретного получателя выше. Нельзя использовать реквизиты владельца счёта по умолчанию.' : locale === 'vi' ? 'Chọn người nhận ở trên. Không tự dùng tài khoản chủ hóa đơn.' : locale === 'zh' ? '请选择实际收款人，不能默认使用账单所有者账户。' : 'Choose a recipient above. The bill owner is not automatically the payee.'}</p>}
        </section>}
        <button type="button" onClick={() => { window.location.href = '/'; }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-3 text-center text-sm font-semibold text-white hover:opacity-90 sm:rounded-2xl sm:py-4">{t('create_bill_cta', locale)} <ArrowRight className="h-4 w-4 shrink-0" /></button>
        <a href="/" className="flex items-center justify-center gap-2 text-sm text-ink-3"><Home className="h-4 w-4" /> {t('home_link', locale)}</a>
      </div>
    </main>
  );
}



function PublicPaymentDetails({ billId, token, fromId, toId, currency, locale, qrAllowed, amount }: { qrAllowed: boolean; amount: number; billId: string; token: string; fromId: string; toId: string; currency: BillSession['currency']; locale: 'vi' | 'en' | 'ru' | 'zh' }) {
  const [qr, setQr] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<'idle' | 'loading' | 'unavailable' | 'ready'>('idle');
  const [vietQr, setVietQr] = useState<string | null>(null);
  const [fields, setFields] = useState<{ label: string; value: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const live = useRef(true);
  const pending = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!fields || !qrAllowed || currency !== 'RUB' || !supabase) return;
    const client = supabase;
    setQrStatus('loading');
    let active = true; let objectUrl: string | undefined;
    const controller = new AbortController();
    void (async () => {
      try {
        const { data, error } = await bounded(client.functions.invoke<Blob>('public-payment-qr', {
          body: { billId, token, fromId, toId }, signal: controller.signal,
        }));
        if (!active) return;
        if (error || !(data instanceof Blob) || !data.size || data.size > 2 * 1024 * 1024) throw new Error('QR unavailable');
        const header = new Uint8Array(await data.slice(0, 12).arrayBuffer());
        const mime = header[0] === 255 && header[1] === 216 && header[2] === 255 ? 'image/jpeg'
          : [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => header[i] === byte) ? 'image/png'
          : String.fromCharCode(...header.slice(0, 4)) === 'RIFF' && String.fromCharCode(...header.slice(8, 12)) === 'WEBP' ? 'image/webp' : null;
        if (!active) return;
        if (!mime) throw new Error('Invalid QR image');
        objectUrl = URL.createObjectURL(data.slice(0, data.size, mime)); setQr(objectUrl); setQrStatus('ready');
      } catch { if (active) setQrStatus('unavailable'); }
    })();
    return () => { active = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [fields, qrAllowed, currency, billId, token, fromId, toId]);
  const copy = {
    vi: { show:'Xem thông tin chuyển khoản', hide:'Ẩn thông tin chuyển khoản', bank:'Ngân hàng', account:'Số tài khoản', phone:'Số điện thoại SBP', holder:'Chủ tài khoản', unavailable:'Thông tin không còn được phép hiển thị hoặc chưa được thiết lập.', error:'Không thể tải thông tin. Vui lòng thử lại.', copied:'Đã sao chép', copy:'Sao chép', failed:'Không thể sao chép' },
    en: { show:'View payment details', hide:'Hide payment details', bank:'Bank', account:'Account number', phone:'SBP phone', holder:'Account holder', unavailable:'Details are no longer available or have not been set up.', error:'Could not load details. Please retry.', copied:'Copied', copy:'Copy', failed:'Copy failed' },
    ru: { show:'Показать реквизиты', hide:'Скрыть реквизиты', bank:'Банк', account:'Номер счёта', phone:'Телефон СБП', holder:'Получатель', unavailable:'Реквизиты недоступны или не заполнены.', error:'Не удалось загрузить реквизиты. Повторите.', copied:'Скопировано', copy:'Копировать', failed:'Ошибка копирования' },
    zh: { show:'查看收款信息', hide:'隐藏收款信息', bank:'银行', account:'银行账号', phone:'SBP 手机号', holder:'账户持有人', unavailable:'收款信息已不可用或尚未设置。', error:'无法加载收款信息，请重试。', copied:'已复制', copy:'复制', failed:'复制失败' },
  }[locale];
  const toggle = async () => {
    if (pending.current) return;
    setNotice('');
    if (fields) { setFields(null); setQr(null); setVietQr(null); setQrStatus('idle'); return; }
    if (!supabase) { setNotice(copy.error); return; }
    pending.current = true; setBusy(true);
    try {
      const { data, error } = await bounded(supabase.rpc('fairshare_get_public_payment_details', {
        p_bill_id: billId, p_token: token, p_from_member_id: fromId, p_to_member_id: toId,
      }));
      if (!live.current) return;
      if (error) throw error;
      if (!data || typeof data !== 'object' || Array.isArray(data)) { setNotice(copy.unavailable); return; }
      const keys = currency === 'RUB' ? [['russia_bank',copy.bank],['phone_number',copy.phone],['russia_account_holder',copy.holder]] : [['bank_name',copy.bank],['account_number',copy.account],['account_holder',copy.holder]];
      const next = keys.flatMap(([key,label]) => typeof data[key] === 'string' && data[key].trim() ? [{ label, value: data[key] as string }] : []);
      if (!next.length) { setNotice(copy.unavailable); return; }
      if (qrAllowed && currency === "VND" && typeof data.bank_name === "string" && /^[A-Za-z0-9]{2,20}$/.test(data.bank_name) &&
          typeof data.account_number === "string" && /^[0-9]{4,34}$/.test(data.account_number)) {
        // Never encode a rounded amount. Fractional VND uses an account-only QR.
        setVietQr(`https://img.vietqr.io/image/${data.bank_name}-${data.account_number}-compact2.png${Number.isSafeInteger(amount) && amount > 0 ? `?amount=${amount}` : ""}`);
      }
      setFields(next);
    } catch { if (live.current) setNotice(copy.error); }
    finally { pending.current = false; if (live.current) setBusy(false); }
  };
  return <div className="mt-3 space-y-2">
    <button type="button" aria-expanded={Boolean(fields)} disabled={busy} onClick={() => void toggle()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent/10 px-3 py-3 text-center text-sm font-semibold text-accent disabled:opacity-50"><CreditCard size={16} className="shrink-0" />{busy ? t('loading',locale) : fields ? copy.hide : copy.show}</button>
    {fields && <div className="space-y-2 rounded-xl border border-line p-3">{fields.map(field => <div key={field.label} className="flex items-center justify-between gap-2"><div className="min-w-0"><p className="text-xs text-ink-3">{field.label}</p><p className="break-all text-sm font-semibold">{field.value}</p></div><button type="button" aria-label={`${copy.copy}: ${field.label}`} className="shrink-0 rounded-lg border border-line p-2 text-accent" onClick={() => { void (async () => { try { await navigator.clipboard.writeText(field.value); if (live.current) setNotice(copy.copied); } catch { if (live.current) setNotice(copy.failed); } })(); }}><Copy size={16} /></button></div>)}</div>}
    {fields && qrAllowed && currency === 'RUB' && qrStatus === 'loading' && <p role="status" className="text-center text-xs text-ink-3">{t('loading', locale)}</p>}
    {fields && qrAllowed && currency === 'RUB' && qrStatus === 'unavailable' && <p role="status" className="text-center text-xs text-ink-3">{{vi:'QR chưa khả dụng. Bạn vẫn có thể chuyển khoản bằng thông tin trên.',en:'QR unavailable. You can still use the payment details above.',ru:'QR недоступен. Используйте реквизиты выше.',zh:'二维码暂不可用，可使用上方收款信息。'}[locale]}</p>}
    {fields && qrAllowed && (qr || vietQr) && <div className="flex justify-center rounded-xl border border-line p-3"><img src={qr || vietQr || undefined} alt={t("paymentQrAlt", locale)} className="h-44 w-44 rounded-lg bg-white object-contain p-2" referrerPolicy="no-referrer" onError={event => { event.currentTarget.style.display = "none"; }} /></div>}
    {notice && <p role="status" className="text-xs text-ink-2">{notice}</p>}
  </div>;
}

function PageMessage({ text, locale }: { text: string; locale: 'vi' | 'ru' | 'en' | 'zh' }) {
  return <main className="flex min-h-screen items-center justify-center bg-canvas px-6 text-center text-ink"><div className="rounded-3xl border border-line bg-surface p-8 shadow-lg"><p>{text}</p><a href="/" className="mt-5 inline-flex items-center gap-2 text-accent">{t('home_link', locale)} <ArrowRight className="h-4 w-4" /></a></div></main>;
}


