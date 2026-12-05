


import { Download, Check, QrCode, Smartphone, Share2, Link2, Image, FileSpreadsheet, ShieldCheck, AlertCircle, Copy, ExternalLink, Trash2 } from 'lucide-react';
import { isVersionedBill } from '../../utils/billFinancialLifecycle';
import { resolveFinancialBill } from '../../utils/financialAdapter';
import { FINANCIAL_CONSUMER_NOTICE } from '../../utils/financialConsumerNotice';
import { exportBillToCsv } from '../../utils/exportCsv';
import { billSaveRevision, captureBillSession, isBillSessionCurrent, useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';
import { isValidUUID } from '../../utils/isValidUUID';
import { calculateMemberBreakdowns, calculateSettlements, calculateBillTotals } from '../../utils/calculations';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { Modal } from '../ui/Modal';
import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { bounded } from '../../store/saveQueue';
import { buildPublicBillUrl, isPublicBillToken } from '../../lib/publicBillLinks';
import { useLocale, t } from '../../hooks/useLocale';
import { ShareRecipientPicker } from './ShareRecipientPicker';
import { BillShareAccess } from './BillShareAccess';
import { findUnknownAssignmentIds, findUnknownPayerIds } from '../../utils/sharePreviewAudit';
import { TimelineAssignmentRepair } from './TimelineAssignmentRepair';
import './ShareModal.css';
import { PrivatePaymentQrImage } from './PrivatePaymentQrImage';
import { isPrivatePaymentQrReference } from '../../lib/paymentQrReference';

const SHARE_COPY = {
  vi: {
    title: 'Chia sẻ & Xuất hóa đơn', eyebrow: 'HÓA ĐƠN ĐỂ CHIA SẺ', intro: 'Chia sẻ dễ dàng. Cùng nhau rõ ràng.',
    shareWith: 'CHIA SẺ VỚI', friendsTitle: 'Mời bạn bè trong FairShare', friendsHint: 'Chọn người nhận và quản lý quyền trong bước tiếp theo.',
    linkLabel: 'LINK CHIA SẺ', linkTitle: 'Chia sẻ bên ngoài FairShare', linkHint: 'Sử dụng link để gửi hóa đơn qua ứng dụng khác.', linkAction: 'Chia sẻ / Sao chép link',
    exportLabel: 'XUẤT DỮ LIỆU', png: 'Ảnh hóa đơn · PNG', pngHint: 'Lưu bản tóm tắt trực quan', sheet: 'Bảng Excel · XLS', sheetHint: 'Xuất dữ liệu các khoản chi',
    preview: 'XEM TRƯỚC HÓA ĐƠN', privacy: 'Người nhận chỉ được xem; không tự trở thành thành viên chia tiền.', memberLabel: 'Xem chi tiết của thành viên',
    friendsTab: 'Bạn bè', groupsTab: 'Nhóm', linkTab: 'Liên kết', groupsHint: 'Chọn nhóm để chọn bạn bè trong nhóm.', reviewAssignments: 'Một số món đang tham chiếu thành viên không còn trong danh sách. Hãy kiểm tra phần phân chia trước khi chia sẻ.', exportError: 'Không thể xuất PNG. Hãy kiểm tra Console hoặc thử lại.', exportFallback: 'PNG đã được lưu không kèm hình QR ngoài ứng dụng.', missingMember: 'Thành viên chưa xác định', recipientLabel: 'Người nhận',
  },
  en: {
    title: 'Share & Export', eyebrow: 'BILL TO SHARE', intro: 'Share clearly. Settle simply.',
    shareWith: 'SHARE WITH', friendsTitle: 'Invite friends on FairShare', friendsHint: 'Choose recipients and manage access in the next step.',
    linkLabel: 'SHAREABLE LINK', linkTitle: 'Share outside FairShare', linkHint: 'Use a link to send this bill through another app.', linkAction: 'Share / Copy link',
    exportLabel: 'EXPORT', png: 'Receipt image · PNG', pngHint: 'Save a visual summary', sheet: 'Excel table · XLS', sheetHint: 'Export itemized expenses',
    preview: 'RECEIPT PREVIEW', privacy: 'Recipients can view but do not become bill participants.', memberLabel: 'Preview member details',
    friendsTab: 'Friends', groupsTab: 'Groups', linkTab: 'Link', groupsHint: 'Choose a group, then select connected friends.', reviewAssignments: 'Some items refer to members missing from the bill. Review item assignments before sharing.', exportError: 'PNG export failed. Check the Console or try again.', exportFallback: 'PNG saved without externally hosted QR images.', missingMember: 'Unknown member', recipientLabel: 'Recipient',
  },
  ru: {
    title: 'Поделиться и экспорт', eyebrow: 'СЧЁТ ДЛЯ ОТПРАВКИ', intro: 'Делитесь проще. Рассчитывайтесь честно.',
    shareWith: 'ПОДЕЛИТЬСЯ С', friendsTitle: 'Пригласить друзей FairShare', friendsHint: 'Выберите получателей и настройте доступ на следующем шаге.',
    linkLabel: 'ССЫЛКА', linkTitle: 'Поделиться вне FairShare', linkHint: 'Отправьте ссылку через любое приложение.', linkAction: 'Поделиться / Копировать',
    exportLabel: 'ЭКСПОРТ', png: 'Чек · PNG', pngHint: 'Визуальная сводка', sheet: 'Таблица Excel · XLS', sheetHint: 'Детализация расходов',
    preview: 'ПРЕДПРОСМОТР ЧЕКА', privacy: 'Получатели могут просматривать счёт, но не становятся участниками.', memberLabel: 'Просмотр данных участника',
    friendsTab: 'Друзья', groupsTab: 'Группы', linkTab: 'Ссылка', groupsHint: 'Выберите группу, затем друзей из неё.', reviewAssignments: 'Некоторые позиции ссылаются на участников, которых нет в списке. Проверьте распределение перед отправкой.', exportError: 'Не удалось экспортировать PNG. Проверьте консоль или повторите.', exportFallback: 'PNG сохранён без внешних QR-изображений.', missingMember: 'Неизвестный участник', recipientLabel: 'Получатель',
  },
  zh: {
    title: '分享与导出', eyebrow: '要分享的账单', intro: '分享更简单，分账更清晰。',
    shareWith: '分享对象', friendsTitle: '邀请 FairShare 好友', friendsHint: '在下一步选择接收者并管理访问权限。',
    linkLabel: '分享链接', linkTitle: '分享至 FairShare 外部', linkHint: '通过其他应用发送账单链接。', linkAction: '分享 / 复制链接',
    exportLabel: '导出', png: '账单图片 · PNG', pngHint: '保存可视化摘要', sheet: 'Excel 表格 · XLS', sheetHint: '导出详细费用',
    preview: '账单预览', privacy: '接收者可以查看，但不会自动成为分账成员。', memberLabel: '查看成员明细',
    friendsTab: '好友', groupsTab: '群组', linkTab: '链接', groupsHint: '选择群组，然后选择已添加的好友。', reviewAssignments: '部分项目包含已不在账单成员列表中的 ID。请先检查分配情况。', exportError: 'PNG 导出失败，请重试或查看控制台。', exportFallback: 'PNG 已保存，未包含外部 QR 图片。', missingMember: '未知成员', recipientLabel: '收款人',
  },
} as const;

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ShareModal({ isOpen, onClose }: ShareModalProps) {
  const { currentBill, savedGroups } = useBillStore();
  const authUserId = useAuthStore(state => state.user?.id);
  const accountProfile = useProfileStore(state => state.profile);
  const { locale } = useLocale();
  const shareCopy = SHARE_COPY[locale];
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkNotice, setLinkNotice] = useState('');
  const [revokeConfirm, setRevokeConfirm] = useState(false);
  const [paymentOptIn, setPaymentOptIn] = useState(false);
  const [localLink, setLocalLink] = useState<{ ownerId: string; billId: string; session: number; url: string; payment: boolean } | null>(null);
  const linkRequest = useRef<object | null>(null);
  useEffect(() => {
    linkRequest.current = null;
    setLinkBusy(false);
    setLinkNotice('');
    setRevokeConfirm(false);
    setCopied(false);
    return () => { linkRequest.current = null; };
  }, [isOpen, authUserId, currentBill?.id]);
  
  useEffect(() => {
    setLocalLink(null);
    setPaymentOptIn(false);
  }, [authUserId, currentBill?.id]);

  const receiptRef = useRef<HTMLDivElement>(null);
  const exportGeneration = useRef(0);
  useLayoutEffect(() => {
    exportGeneration.current += 1;
    return () => { exportGeneration.current += 1; };
  }, [isOpen, authUserId, currentBill?.id]);

  if (!currentBill) return null;
  if (isVersionedBill(currentBill)) {
    const financial = resolveFinancialBill(currentBill);
    const canExport = financial.kind === 'v2' && financial.result.status === 'complete';
    return <Modal isOpen={isOpen} onClose={onClose} title={shareCopy.title} maxWidth="max-w-5xl">
      <div className="space-y-3 p-4">
        <p role="status">{FINANCIAL_CONSUMER_NOTICE[locale]}</p>
        <button type="button" disabled={!canExport} onClick={() => {
          try { exportBillToCsv(currentBill, locale); } catch { setExportNotice(shareCopy.exportError); }
        }} className="rounded-xl bg-accent px-4 py-3 text-white disabled:opacity-50">{shareCopy.sheet}</button>
        {exportNotice && <p role="alert">{exportNotice}</p>}
      </div>
    </Modal>;
  }

  const currency = (currentBill.currency as string) || 'VND';
  const isVnd = currency === 'VND';
  const isRub = currency === 'RUB';

  const breakdowns = calculateMemberBreakdowns(currentBill);
  const settlements = calculateSettlements(breakdowns);
  const expenses = currentBill.mode === 'TIMELINE' && Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
  const members = [
    ...(Array.isArray(currentBill.members) ? currentBill.members : []),
    ...(Array.isArray(currentBill.timelineMembers) ? currentBill.timelineMembers : []),
  ].filter((member, index, list) => list.findIndex((candidate) => candidate.id === member.id) === index);
  
  const unknownAssignments = findUnknownAssignmentIds(currentBill);
  const unknownPayers = findUnknownPayerIds(currentBill);
  const unassignedItems = currentBill.mode === 'TIMELINE'
    ? expenses.reduce((count, expense) => count + expense.items.filter(item => Array.isArray(item.assignedMemberIds) && item.assignedMemberIds.length === 0).length, 0)
    : (currentBill.items || []).filter(item => !item.assignedMemberIds?.length).length;
  const unknownPayerNotice = {
    vi: 'Có khoản chi có người trả tiền không nằm trong danh sách thành viên. Hãy xác minh người trả tiền trước khi dùng kết quả thanh toán.',
    en: 'A payer is missing from this bill’s members. Verify the payer before using settlement results.',
    ru: 'Плательщик отсутствует в списке участников. Проверьте его перед использованием расчётов.',
    zh: '有付款人不在账单成员列表中。使用结算结果前请核实付款人。',
  }[locale];
  const unassignedNotice = {
    vi: `${unassignedItems} món chưa được gán người trả. Các món đó không tự chia cho cả nhóm.`,
    en: `${unassignedItems} items have no selected participants; they are not split with the whole group.`,
    ru: `${unassignedItems} позиций без выбранных участников. Они не делятся автоматически на всю группу.`,
    zh: `${unassignedItems} 个项目未选择参与人，不会自动分摊给整个群组。`,
  }[locale];
  const billTotals = calculateBillTotals(currentBill);
  const getMemberLabel = (id: string) => members.find(m => m.id === id)?.name?.trim() || `${shareCopy.missingMember} (${id.slice(0, 6)})`;
  const billSubtotal = billTotals.subtotal;
  const totalTax = billTotals.tax;
  const totalTip = billTotals.tip;
  const grandTotal = billTotals.total;
  // An overview never assumes the first debtor is the viewer. With multiple
  // transfers, an amount-specific VietQR is misleading, so show only the
  // shared receiving account (if unique) and the itemized transfer list.
  const singleTransfer = settlements.length === 1 ? settlements[0] : null;
  const creditorIds = [...new Set(settlements.map(transfer => transfer.toMemberId))];
  const paymentRecipient = creditorIds.length === 1 ? members.find(member => member.id === creditorIds[0]) : undefined;
  const activeMember = members.find(member => member.id === singleTransfer?.fromMemberId);
  const personAmount = singleTransfer?.amount ?? 0;
  // Payment belongs to the settlement creditor. Account owner != payee.
  // Guests without an explicit account link must not display a bank account.
  const linkedRecipient = paymentRecipient as (typeof paymentRecipient & { userId?: string; user_id?: string }) | undefined;
  const paymentRecipientAccountId = linkedRecipient?.userId || linkedRecipient?.user_id || (paymentRecipient?.id && isValidUUID(paymentRecipient.id) ? paymentRecipient.id : '');
  const recipientHasAccount = Boolean(paymentRecipientAccountId && isValidUUID(paymentRecipientAccountId));
  const isRecipientMyAccount = Boolean(recipientHasAccount && paymentRecipientAccountId === authUserId && accountProfile?.id === authUserId);
  const recipientPayment = isRecipientMyAccount && paymentRecipient
    ? {
      bank_name: accountProfile?.bank_name || '',
      account_number: accountProfile?.account_number || '',
      account_holder: accountProfile?.account_holder || '',
      phone_number: accountProfile?.phone_number || '',
      russia_bank: accountProfile?.russia_bank || '',
      russia_account_holder: accountProfile?.russia_account_holder || '',
      russia_qr_url: accountProfile?.russia_qr_url || '',
      custom_qr_url: '',
    }
    : null;
  const hasVietQrAccount = Boolean(recipientPayment?.bank_name && recipientPayment?.account_number);
  const dynamicVietQrUrl = singleTransfer && hasVietQrAccount && recipientPayment
    ? `https://img.vietqr.io/image/${recipientPayment.bank_name}-${recipientPayment.account_number}-compact2.png?amount=${Math.round(personAmount)}&addInfo=${encodeURIComponent(currentBill.title || 'FairShare')}&accountName=${encodeURIComponent(recipientPayment.account_holder || '')}`
    : '';
  const qrUrl = singleTransfer ? (isVnd
    ? (hasVietQrAccount ? dynamicVietQrUrl : recipientPayment?.custom_qr_url || '')
    : recipientPayment?.russia_qr_url || recipientPayment?.custom_qr_url || '') : '';

  const canCreateLink = Boolean(authUserId && !currentBill.isSharedBill &&
    (!currentBill.user_id || currentBill.user_id === authUserId));
  const linkError = {vi: 'Không thể tạo hoặc sao chép link. Hãy kiểm tra lưu hóa đơn và thử lại.', en: 'Could not create or copy the link. Check that the bill is saved and try again.', ru: 'Не удалось создать или скопировать ссылку. Проверьте сохранение счёта и повторите попытку.', zh: '无法创建或复制链接。请检查账单是否已保存后重试。'}[locale];
  // A public capability is intentionally never persisted in browser storage.
  // Reuse it only in this mounted account/bill session; old links can be revoked
  // even when the client no longer possesses their original token.
  const knownLink = localLink && localLink.ownerId === authUserId && localLink.billId === currentBill.id &&
    isBillSessionCurrent(localLink.session, localLink.ownerId) ? localLink : null;
  const canPublishOwnPayment = Boolean(canCreateLink && isRecipientMyAccount && paymentRecipient &&
    (isVnd ? recipientPayment?.bank_name && recipientPayment?.account_number : isRub && recipientPayment?.phone_number));
  const linkCopy = {
    vi: { create: 'Tạo link chia sẻ', created: 'Link đã tạo trong phiên này', copy: 'Sao chép link', preview: 'Mở xem trước', share: 'Gửi link', payment: 'Cho phép xem thông tin chuyển khoản của tôi', hint: 'Bất kỳ ai có link này đều có thể xem số tài khoản hoặc số điện thoại SBP của bạn khi bạn là người nhận tiền. QR thanh toán cũng được xem. VietQR dùng dịch vụ tạo QR bên ngoài (số tài khoản và số tiền).', unavailable: 'Chỉ người nhận tiền mới có thể công khai thông tin của chính mình. Với người nhận khác, hãy dùng chia sẻ trong FairShare.', fixed: 'Muốn đổi quyền, hãy thu hồi link cũ rồi tạo link mới.', noLink: 'Link chỉ xem, có thể thu hồi bất cứ lúc nào.', ownerOnly: 'Chỉ chủ hóa đơn có thể tạo và quản lý link.' },
    en: { create: 'Create share link', created: 'Link created in this session', copy: 'Copy link', preview: 'Preview', share: 'Share link', payment: 'Allow viewing my payment details', hint: 'Anyone with this link can see your bank account or SBP phone when you are the payee. Your payment QR may also be viewed. VietQR uses an external QR service (account and amount).', unavailable: 'Only the payee may publish their own details. For other payees, share inside FairShare.', fixed: 'To change access, revoke the old links and create a new link.', noLink: 'View-only link. Revoke at any time.', ownerOnly: 'Only the bill owner can create and manage links.' },
    ru: { create: 'Создать ссылку', created: 'Ссылка создана в этой сессии', copy: 'Копировать', preview: 'Просмотр', share: 'Отправить', payment: 'Показать мои реквизиты', hint: 'Любой, у кого есть ссылка, увидит ваш счёт или телефон СБП, если вы получатель. QR также доступен по ссылке. VietQR использует внешний сервис (счёт и сумма).', unavailable: 'Получатель может открыть только свои реквизиты. Для других получателей поделитесь счётом в FairShare.', fixed: 'Чтобы изменить доступ, отзовите старые ссылки и создайте новую.', noLink: 'Только просмотр. Доступ можно отозвать.', ownerOnly: 'Ссылками управляет только владелец счёта.' },
    zh: { create: '创建分享链接', created: '本次会话已创建链接', copy: '复制链接', preview: '预览', share: '发送链接', payment: '允许查看我的收款信息', hint: '任何持有链接的人都可以在您为收款人时查看您的银行账号或 SBP 手机号。也可查看付款二维码。VietQR 使用外部二维码服务（账号和金额）。', unavailable: '收款人只能公开自己的收款信息。其他收款人请通过 FairShare 分享账单。', fixed: '如需更改权限，请撤销旧链接并创建新链接。', noLink: '仅查看，可随时撤销。', ownerOnly: '仅账单所有者可创建和管理链接。' },
  }[locale];
  const copyLink = async () => {
    if (!knownLink || !isOpen || linkRequest.current || !authUserId) return;
    const request = {};
    linkRequest.current = request;
    const valid = () => linkRequest.current === request && isBillSessionCurrent(knownLink.session, authUserId) &&
      useBillStore.getState().currentBill?.id === knownLink.billId;
    setLinkBusy(true); setLinkNotice('');
    try {
      await navigator.clipboard.writeText(knownLink.url);
      if (valid()) setCopied(true);
    } catch { if (valid()) setLinkNotice(linkError); }
    finally { if (linkRequest.current === request) { linkRequest.current = null; setLinkBusy(false); } }
  };
  const handleShareURL = async () => {
    if (!isOpen || !canCreateLink || !authUserId || !supabase || knownLink ||
        unknownAssignments.length || unknownPayers.length || linkRequest.current ||
        (paymentOptIn && !canPublishOwnPayment)) return;
    const request = {};
    linkRequest.current = request;
    const session = captureBillSession();
    const revision = billSaveRevision(currentBill);
    const valid = () => linkRequest.current === request && isBillSessionCurrent(session, authUserId) &&
      useBillStore.getState().currentBill?.id === currentBill.id;
    setLinkBusy(true); setLinkNotice(''); setCopied(false);
    try {
      const saved = await useBillStore.getState().saveBillToCloud(currentBill);
      if (!valid()) return;
      const active = useBillStore.getState().currentBill;
      if (!active || billSaveRevision(active) !== revision || saved.status !== 'saved' ||
          saved.billId !== currentBill.id || saved.ownerId !== authUserId || saved.revision !== revision) throw new Error('Bill not saved');
      const { data: token, error } = await bounded(paymentOptIn && paymentRecipient
        ? supabase.rpc('fairshare_create_payment_public_bill_link_with_qr', { p_bill_id: currentBill.id, p_recipient_member_id: paymentRecipient.id })
        : supabase.rpc('fairshare_create_public_bill_link', { p_bill_id: currentBill.id }));
      if (!valid()) return;
      if (error || !isPublicBillToken(token)) throw new Error('Link unavailable');
      const url = buildPublicBillUrl(window.location.origin, currentBill.id, token);
      // Save the capability before attempting clipboard; clipboard rejection
      // must not cause another token to be minted on retry.
      setLocalLink({ ownerId: authUserId, billId: currentBill.id, session, url, payment: paymentOptIn });
    } catch { if (valid()) setLinkNotice(linkError); }
    finally { if (linkRequest.current === request) { linkRequest.current = null; setLinkBusy(false); } }
  };

  const revokeCopy = {
    vi: { action: 'Thu hồi tất cả link', confirm: 'Mọi link cũ của hóa đơn sẽ không còn truy cập được.', cancel: 'Hủy', success: 'Đã thu hồi tất cả link.', error: 'Không thể thu hồi link. Vui lòng thử lại.' },
    en: { action: 'Revoke all links', confirm: 'All existing links to this bill will stop working.', cancel: 'Cancel', success: 'All links revoked.', error: 'Could not revoke links. Please retry.' },
    ru: { action: 'Отозвать все ссылки', confirm: 'Все прежние ссылки на счёт перестанут работать.', cancel: 'Отмена', success: 'Все ссылки отозваны.', error: 'Не удалось отозвать ссылки. Повторите попытку.' },
    zh: { action: '撤销所有链接', confirm: '此账单的所有旧链接将无法访问。', cancel: '取消', success: '已撤销所有链接。', error: '无法撤销链接，请重试。' },
  }[locale];
  const revokeLinks = async () => {
    if (!isOpen || !canCreateLink || !authUserId || !supabase || linkRequest.current) return;
    const request = {};
    linkRequest.current = request;
    const session = captureBillSession();
    const valid = () => linkRequest.current === request && isBillSessionCurrent(session, authUserId) &&
      useBillStore.getState().currentBill?.id === currentBill.id;
    setLinkBusy(true); setLinkNotice('');
    try {
      const { data, error } = await bounded(supabase.rpc('fairshare_revoke_public_bill_links', { p_bill_id: currentBill.id }));
      if (!valid()) return;
      if (error || typeof data !== 'number' || !Number.isInteger(data) || data < 0) throw new Error('Link revocation failed');
      setLocalLink(null); setPaymentOptIn(false); setCopied(false); setRevokeConfirm(false); setLinkNotice(revokeCopy.success);
    } catch { if (valid()) setLinkNotice(revokeCopy.error); }
    finally {
      if (linkRequest.current === request) { linkRequest.current = null; setLinkBusy(false); }
    }
  };

  const handleExportCsv = () => {
    if (unknownAssignments.length) return;
    exportBillToCsv(currentBill, locale);
  };

  const handleExportImage = async () => {
    if (!isOpen || unknownAssignments.length || !receiptRef.current || exporting) return;
    const receipt = receiptRef.current;
    const session = captureBillSession();
    const generation = exportGeneration.current;
    const valid = () => exportGeneration.current === generation && receipt.isConnected && receiptRef.current === receipt &&
      useAuthStore.getState().user?.id === authUserId && captureBillSession() === session &&
      useBillStore.getState().currentBill === currentBill;
    setExportNotice('');
    setExporting(true);
    try {
      const { toPng } = await import('html-to-image');
      if (!valid()) return;
      const exportOptions = {
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        skipFonts: true,
        cacheBust: true,
        filter: (node: HTMLElement) => !(node instanceof HTMLButtonElement),
      };
      let dataUrl: string;
      try {
        dataUrl = await toPng(receipt, exportOptions);
      } catch (firstError) {
        // QR / external avatar hosts can disallow cross-origin image embedding.
        // Receipt data remains exportable, even when such images are blocked.
        if (!valid()) return;
        console.warn('PNG with external images failed, retrying without external images:', firstError);
        dataUrl = await toPng(receipt, {
          ...exportOptions,
          filter: (node: HTMLElement) => !(node instanceof HTMLButtonElement) && !(node instanceof HTMLImageElement && /^https?:/i.test(node.src)),
        });
        if (!valid()) return;
        setExportNotice(shareCopy.exportFallback);
      }
      if (!valid()) return;
      const link = document.createElement('a');
      link.download = `fairshare-${(currentBill.title || 'bill').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}-${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      console.error('Failed to export PNG:', err);
      if (valid()) setExportNotice(shareCopy.exportError);
    } finally {
      setExporting(false);
    }
  };

  const actionPanel = (
    <div className="fs-share-actions">
      <div className="fs-share-section-title">{shareCopy.shareWith}</div>
      <div className="fs-share-choose-card">
        <ShareRecipientPicker bill={currentBill} groups={savedGroups || []} locale={locale} active={isOpen} blocked={unknownAssignments.length > 0} />
      </div>
      {isOpen && canCreateLink && authUserId && <BillShareAccess key={`${authUserId}:${currentBill.id}`} billId={currentBill.id} ownerId={authUserId} />}
      <div className="fs-share-section-title">{shareCopy.linkLabel}</div>
      <div className="min-w-0 space-y-3 rounded-2xl border border-line bg-surface p-3 sm:p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="fs-share-icon shrink-0"><Link2 size={20} aria-hidden="true" /></span>
          <span className="min-w-0 flex-1"><strong className="block break-words text-sm">{shareCopy.linkTitle}</strong><small className="mt-1 block text-xs text-ink-3">{knownLink ? linkCopy.created : linkCopy.noLink}</small></span>
        </div>
        {canCreateLink ? <>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-surface-2 p-3">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent" checked={knownLink ? knownLink.payment : paymentOptIn}
              disabled={Boolean(knownLink) || linkBusy || (!canPublishOwnPayment && !paymentOptIn) || revokeConfirm} onChange={event => setPaymentOptIn(event.target.checked)} />
            <span className="min-w-0"><strong className="block text-sm">{linkCopy.payment}</strong><small className="mt-1 block text-xs leading-relaxed text-ink-3">{knownLink ? linkCopy.fixed : canPublishOwnPayment ? linkCopy.hint : linkCopy.unavailable}</small></span>
          </label>
          {knownLink ? <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void copyLink()} disabled={linkBusy || revokeConfirm} className="col-span-2 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-3 py-3 text-center text-sm font-semibold text-white disabled:opacity-50">{copied ? <Check size={17} /> : <Copy size={17} />}{copied ? t('copiedLink', locale) : linkCopy.copy}</button>
            <a href={knownLink.url} target="_blank" rel="noopener noreferrer" className={`${typeof navigator.share === 'function' ? '' : 'col-span-2'} flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-2 py-2 text-center text-xs font-semibold`}><ExternalLink size={16} className="shrink-0" />{linkCopy.preview}</a>
            {typeof navigator.share === 'function' ? <button type="button" disabled={linkBusy || revokeConfirm} onClick={() => { void navigator.share({ title: currentBill.title || 'FairShare', url: knownLink.url }).catch(() => undefined); }} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-2 py-2 text-center text-xs font-semibold"><Share2 size={16} className="shrink-0" />{linkCopy.share}</button> : null}
          </div> : <button type="button" onClick={() => void handleShareURL()} disabled={linkBusy || revokeConfirm || unknownAssignments.length > 0 || unknownPayers.length > 0 || (paymentOptIn && !canPublishOwnPayment)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-3 text-center text-sm font-semibold text-white disabled:opacity-50"><Link2 size={17} />{linkBusy ? t('loading', locale) : linkCopy.create}</button>}
          {!revokeConfirm ? <button type="button" disabled={linkBusy} onClick={() => setRevokeConfirm(true)} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 px-2 py-2 text-xs font-semibold text-rose-500"><Trash2 size={15} />{revokeCopy.action}</button> : <div className="space-y-2 rounded-xl border border-rose-500/30 p-3 text-xs">
            <p>{revokeCopy.confirm}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={linkBusy} onClick={() => setRevokeConfirm(false)} className="min-h-10 rounded-lg border border-line px-2">{revokeCopy.cancel}</button>
              <button type="button" disabled={linkBusy} className="min-h-10 rounded-lg bg-rose-500/10 px-2 font-semibold text-rose-500" onClick={() => void revokeLinks()}>{revokeCopy.action}</button>
            </div>
          </div>}
        </> : <p className="text-xs text-ink-3">{linkCopy.ownerOnly}</p>}
        {linkNotice && <p role="status" className="break-words text-xs text-ink-2">{linkNotice}</p>}
      </div>
      <div className="fs-share-section-title">{shareCopy.exportLabel}</div>
      <div className="fs-share-export-grid">
        <button type="button" onClick={() => void handleExportImage()} disabled={exporting || unknownAssignments.length > 0} className="fs-share-export-tile">
          <span className="fs-share-icon"><Image size={19} aria-hidden="true" /></span>
          <span><strong>{exporting ? t('exporting', locale) : shareCopy.png}</strong><small>{shareCopy.pngHint}</small></span>
          <Download size={16} aria-hidden="true" />
        </button>
        <button type="button" onClick={handleExportCsv} disabled={unknownAssignments.length > 0} className="fs-share-export-tile">
          <span className="fs-share-icon fs-share-icon--excel"><FileSpreadsheet size={19} aria-hidden="true" /></span>
          <span><strong>{shareCopy.sheet}</strong><small>{shareCopy.sheetHint}</small></span>
          <Download size={16} aria-hidden="true" />
        </button>
      </div>
      {exportNotice && <div className="fs-share-notice" role="status"><AlertCircle size={17} />{exportNotice}</div>}
      <div className="fs-share-privacy"><ShieldCheck size={17} aria-hidden="true" /><span>{shareCopy.privacy}</span></div>
    </div>
  );

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title={shareCopy.title} maxWidth="max-w-5xl">
        <p className="fs-share-intro">{shareCopy.intro}</p>
        <div className="fs-share-layout">
          <div className="fs-share-hero">
            <span>{shareCopy.eyebrow} · {currency}</span>
            <div className="fs-share-hero-main"><strong>{currentBill.title || 'FairShare'}</strong><b>{formatCurrency(grandTotal, currency)}</b></div>
            <small>{shareCopy.intro}</small>
          </div>
          <TimelineAssignmentRepair />
          {unassignedItems > 0 && <div className="fs-share-audit" role="status"><AlertCircle size={17} /><span>{unassignedNotice}</span></div>}
          {unknownPayers.length > 0 && <div className="fs-share-audit" role="status"><AlertCircle size={17} /><span>{unknownPayerNotice}</span></div>}
          <div className="fs-share-method-section">

          {/* HIỂN THỊ PHƯƠNG THỨC THANH TOÁN THEO TIỀN TỆ */}
          {isVnd ? (
            <div className="flex rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-2.5 items-center justify-center gap-2 text-xs font-semibold text-emerald-400">
              <QrCode className="h-4 w-4" />
              <span>{t('methodVietQR', locale)}</span>
            </div>
          ) : isRub ? (
            <div className="flex rounded-2xl border border-line bg-surface-2 p-2.5 items-center justify-center gap-2 text-xs font-semibold text-ink-2">
              <Smartphone className="h-4 w-4 text-accent" />
              <span>{t('methodRussiaSBP', locale)}</span>
            </div>
          ) : paymentRecipient?.custom_qr_url ? (
            <div className="flex rounded-2xl border border-line bg-surface-2 p-2.5 items-center justify-center gap-2 text-xs font-semibold text-ink-2">
              <QrCode className="h-4 w-4 text-accent" />
              <span>{t('methodCustomQR', locale)}</span>
            </div>
          ) : null}

          </div>
          {actionPanel}
        </div>

        <div className="fs-share-receipt-label">{shareCopy.preview}</div>
        {/* Hóa đơn in ảnh PNG */}
        <div
          ref={receiptRef}
          className="paper fs-share-receipt bg-surface text-ink border border-dashed border-line rounded-xl p-6 space-y-4 receipt-font text-sm"
        >
          {unknownAssignments.length > 0 && <p className="fs-share-receipt-audit">{shareCopy.reviewAssignments}</p>}
          <div className="text-center border-b border-dashed border-line pb-4">
            <div className="text-xl font-bold break-words">{currentBill.title}</div>
            <div className="text-ink-3 text-xs mt-1">{formatDate(currentBill.date, locale)}</div>
          </div>

          {paymentRecipient && (
            <div className="rounded-2xl border border-line bg-surface-2 p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-ink-3">{shareCopy.recipientLabel}</p>
                  <p className="mt-1 text-lg font-semibold text-accent">{getMemberLabel(paymentRecipient.id)}</p>
                  {singleTransfer && activeMember && <p className="mt-1 text-xs">{t('memberPays', locale, { name: activeMember.name, amount: formatCurrency(personAmount, currentBill.currency) })}</p>}
                  {!singleTransfer && <p className="mt-1 text-xs text-ink-3">{locale === 'ru' ? 'Суммы переводов приведены ниже по каждому участнику.' : locale === 'vi' ? 'Số tiền từng khoản chuyển nằm ở danh sách bên dưới.' : locale === 'zh' ? '各人的转账金额见下方明细。' : 'Individual transfer amounts are listed below.'}</p>}
                </div>
                {qrUrl && (
                  isRub && isPrivatePaymentQrReference(qrUrl) ? (
                    <PrivatePaymentQrImage reference={qrUrl} ownerId={paymentRecipientAccountId} active={isOpen && isRecipientMyAccount} alt={t('paymentQrAlt', locale)} className="h-32 w-32 rounded-xl bg-white p-2 object-contain shadow-sm" />
                  ) : (
                    <img src={qrUrl} alt={t('paymentQrAlt', locale)} className="h-32 w-32 rounded-xl bg-white p-2 object-contain shadow-sm" referrerPolicy="no-referrer" />
                  )
                )}
              </div>

              {/* Thông tin chuyển khoản tương ứng */}
              <div className="mt-3 space-y-1.5 text-xs text-ink-2">
                <p className="font-semibold">{shareCopy.recipientLabel}: {getMemberLabel(paymentRecipient.id)}</p>
                {isVnd && hasVietQrAccount ? (
                  <>
                    <p>{t('bankLabel', locale)}: {recipientPayment?.bank_name}</p>
                    <p className="flex items-center gap-2">
                      {t('accountNumberLabel', locale)}: {recipientPayment?.account_number}
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard.writeText(recipientPayment?.account_number || '')}
                        className="text-accent hover:underline cursor-pointer"
                      >
                        {t('copyShort', locale)}
                      </button>
                    </p>
                    <p>{t('accountHolderLabel', locale)}: {recipientPayment?.account_holder || '—'}</p>
                  </>
                ) : isRub && (recipientPayment?.phone_number || recipientPayment?.russia_qr_url || recipientPayment?.custom_qr_url) ? (
                  <>
                    {recipientPayment?.phone_number && (
                      <p className="flex items-center gap-2">
                        {t('phoneSbpLabel', locale)}: {recipientPayment?.phone_number}
                        <button
                          type="button"
                          onClick={() => void navigator.clipboard.writeText(recipientPayment?.phone_number || '')}
                          className="text-accent hover:underline cursor-pointer"
                        >
                          {t('copyShort', locale)}
                        </button>
                      </p>
                    )}
                    {recipientPayment?.russia_bank && <p>{t('bankRuLabel', locale)}: {recipientPayment?.russia_bank}</p>}
                    <p>{t('accountHolderLabel', locale)}: {recipientPayment?.account_holder || paymentRecipient.name}</p>
                  </>
                ) : recipientPayment?.custom_qr_url ? (
                  <p>{t('customQrSection', locale)}</p>
                ) : (
                  <p className="italic text-ink-3">{!recipientHasAccount
                    ? (locale === 'vi' ? 'Người nhận chưa có tài khoản FairShare liên kết. Chưa có thông tin thanh toán.' : locale === 'ru' ? 'У получателя нет привязанного аккаунта FairShare. Реквизиты недоступны.' : locale === 'zh' ? '收款人未关联 FairShare 账号，暂无付款信息。' : 'Recipient has no linked FairShare account; payment details unavailable.')
                    : t('noPaymentInfoShort', locale, { name: paymentRecipient.name })}</p>
                )}
              </div>
            </div>
          )}


          {currentBill.mode === 'TIMELINE' ? (
            <div className="space-y-3">
              {expenses.map((expense, expenseIndex) => (
                <div key={expense.id} className="fs-share-expense-block rounded-xl border border-line/60 bg-surface-2/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold">
                      {expense.time || '--:--'} — {expense.title || `${t('timeLabel', locale)} ${expenseIndex + 1}`}
                    </div>
                    <span className="shrink-0 font-medium text-accent">
                      {formatCurrency(
                        (() => {
                          const subtotal = expense.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
                          const serviceFee = subtotal * ((expense.tipPercent || 0) / 100);
                          const vat = subtotal * ((expense.taxPercent || 0) / 100);
                          return subtotal + serviceFee + vat;
                        })(),
                        currentBill.currency
                      )}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-ink-3">
                    {t('payerLabel', locale)}: {getMemberLabel(expense.payerId)}
                  </div>
                  <div className="mt-2 space-y-1">
                    {expense.items.map((item, itemIndex) => (
                      <div key={item.id} className="flex justify-between gap-3 text-xs">
                        <span>{itemIndex + 1}. {item.name} x{item.quantity}</span>
                        <span className="shrink-0">{formatCurrency(item.price * item.quantity, currentBill.currency)}</span>
                      </div>
                    ))}
                  </div>
                  {((expense.taxPercent || 0) > 0 || (expense.tipPercent || 0) > 0) && (
                    <div className="mt-2 border-t border-dashed border-line/60 pt-1.5 text-[11px] text-ink-3 space-y-0.5">
                      {(expense.taxPercent || 0) > 0 && (
                        <div className="flex justify-between">
                          <span>{t('taxLabel', locale).replace(' (%)', '')} {expense.taxPercent}%</span>
                          <span>{formatCurrency((() => {
                            const subtotal = expense.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
                            return subtotal * ((expense.taxPercent || 0) / 100);
                        })(), currentBill.currency)}</span>
                        </div>
                      )}
                      {(expense.tipPercent || 0) > 0 && (
                        <div className="flex justify-between">
                          <span>{t('serviceFee', locale)} {expense.tipPercent}%</span>
                          <span>{formatCurrency(expense.items.reduce((sum, item) => sum + item.price * item.quantity, 0) * (expense.tipPercent / 100), currentBill.currency)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {currentBill.items.map((item, idx) => (
                <div key={item.id} className="flex justify-between gap-3">
                  <span>{idx + 1}. {item.name} x{item.quantity}</span>
                  <span className="shrink-0">{formatCurrency(item.price * item.quantity, currentBill.currency)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-dashed border-line pt-3 space-y-1">
            <div className="flex justify-between text-ink-2">
              <span>{t('totalItems', locale)}</span>
              <span>{formatCurrency(billSubtotal, currentBill.currency)}</span>
            </div>
            {currentBill.mode === 'TIMELINE' ? (
              <>
                {expenses.some((expense) => (expense.taxPercent || 0) > 0) && (
                  <div className="flex justify-between text-ink-2">
                    <span>{t('taxLabel', locale).replace(' (%)', '')}</span>
                    <span>{formatCurrency(totalTax, currentBill.currency)}</span>
                  </div>
                )}
                {expenses.some((expense) => (expense.tipPercent || 0) > 0) && (
                  <div className="flex justify-between text-ink-2">
                    <span>{t('serviceFee', locale)}</span>
                    <span>{formatCurrency(totalTip, currentBill.currency)}</span>
                  </div>
                )}
              </>
            ) : (
              <>
                {(currentBill.taxPercent || 0) > 0 && (
                  <div className="flex justify-between text-ink-2">
                    <span>{t('taxLabel', locale).replace(' (%)', '')} {currentBill.taxPercent}%</span>
                    <span>{formatCurrency(totalTax, currentBill.currency)}</span>
                  </div>
                )}
                {(currentBill.tipPercent || 0) > 0 && (
                  <div className="flex justify-between text-ink-2">
                    <span>{t('serviceFee', locale)} {currentBill.tipPercent}%</span>
                    <span>{formatCurrency(totalTip, currentBill.currency)}</span>
                  </div>
                )}
              </>
            )}
            <div className="flex justify-between text-base font-semibold text-accent pt-2 border-t border-dashed border-line">
              <span>{t('total', locale)}</span>
              <span>{formatCurrency(grandTotal, currentBill.currency)}</span>
            </div>
          </div>

          {breakdowns.length > 0 && (
            <div className="border-t border-dashed border-line pt-3 space-y-1">
              <div className="font-semibold mb-1">{t('eachPersonPays', locale)}</div>
              {breakdowns.filter(b => Math.abs(b.totalOwed) > 0.005).map((b) => {
                return (
                  <div key={b.memberId} className="fs-share-person-row flex justify-between gap-3">
                    <span>{getMemberLabel(b.memberId)}</span>
                    <span>{formatCurrency(b.totalOwed, currentBill.currency)}</span>
                  </div>
                );
              })}
            </div>
          )}

          {settlements.length > 0 && (
            <div className="border-t border-dashed border-line pt-3 space-y-1">
              <div className="font-semibold mb-1">{t('settlementTitle', locale)}</div>
              {settlements.map((s, idx) => {
                return (
                  <div key={idx} className="fs-share-settlement-row flex justify-between gap-3">
                    <span>{getMemberLabel(s.fromMemberId)} → {getMemberLabel(s.toMemberId)}</span>
                    <span className="shrink-0">{formatCurrency(s.amount, currentBill.currency)}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="text-center text-xs text-ink-3 border-t border-dashed border-line pt-3">{t('createdBy', locale)}</div>
        </div>
      </Modal>

    </>
  );
}