import { SecureDebtSettlementPanel } from './SecureDebtSettlementPanel';
import { PrivateBillQrArchive } from './PrivateBillQrArchive';




import {
  ArrowRight,
  Bell,
  CheckCircle2,
  QrCode,
  X,
  Copy,
  Check,
  AlertTriangle,
  UserCheck,
  CreditCard,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { useBillStore, captureBillHydrationGuard, applyRemoteBillUpdate } from '../../store/useBillStore';
import { calculateMemberBreakdowns, calculateTimelineBreakdowns, calculateSettlements } from '../../utils/calculations';
import { formatCurrency } from '../../utils/formatters';
import { motion } from 'framer-motion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { russiaBankDisplayName } from '../../constants/banks';

import confetti from 'canvas-confetti';
import { Avatar } from '../ui/Avatar';
import { useLocale, t } from '../../hooks/useLocale';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';
import { supabase } from '../../lib/supabase';
import { isBillReadOnly, type Member } from '../../types/bill';
import { isValidUUID } from '../../utils/isValidUUID';
import { getPreviewPaymentState, resolvePreviewViewer } from '../singleBill/previewState';
import './DebtSettlementFlow.css';


interface DebtSettlementFlowProps {
  onNavigate?: (page: string) => void;
  workspaceSummary?: ReactNode;
  showEmptyTimelineCard?: boolean;
}

interface ActiveQrData {
  fromName: string;
  toName: string;
  amount: number;
  qrType: 'vietqr' | 'sbp' | 'custom';
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  phoneNumber?: string;
  russiaBank?: string;
  customQrUrl?: string;
  russiaQrUrl?: string;
  russiaAccountHolder?: string;
}

interface MissingInfoData {
  memberName: string;
  isMe: boolean;
}

// Deduplicate *concurrent* profile loads shared by mounted mobile and desktop
// settlement views. No post-response cache of bank/QR details: each new view
// can revalidate payment details after another user updates their profile.
type SettlementProfileLookup = Record<string, any>;
const settlementProfileRequests = new Map<string, Promise<SettlementProfileLookup>>();

function getSettlementProfiles(ids: string[], viewerUserId: string): Promise<SettlementProfileLookup> {
  if (!supabase || ids.length === 0) return Promise.resolve({});
  const key = `${viewerUserId}|${ids.join(',')}`;
  const prior = settlementProfileRequests.get(key);
  if (prior) return prior;
  const promise = Promise.resolve(supabase
    .from('profiles')
    .select('id, display_name, avatar_url, bank_name, account_number, account_holder, phone_number, russia_bank, russia_account_holder, russia_qr_url, custom_qr_url')
    .in('id', ids))
    .then(({ data, error }) => {
      if (error) throw error;
      return (data || []).reduce((lookup: SettlementProfileLookup, row: any) => {
        lookup[row.id] = row;
        return lookup;
      }, {});
    })
    .finally(() => { settlementProfileRequests.delete(key); });
  settlementProfileRequests.set(key, promise);
  return promise;
}

function normalizeString(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function DebtSettlementFlow({ onNavigate, workspaceSummary, showEmptyTimelineCard = false }: DebtSettlementFlowProps = {}) {
  const workspaceMode = workspaceSummary != null;
  const store = useBillStore() as any;
  const { currentBill } = store;
  const { user } = useAuthStore();
  const { profile } = useProfileStore();
  const { locale } = useLocale();
  const isReceivedBill = isBillReadOnly(currentBill, user?.id);

  const updateTransferConfirmation = store.updateTransferConfirmation as
    | ((transferKey: string, role: 'payer' | 'receiver') => Promise<void>)
    | undefined;

  const [profileLookup, setProfileLookup] = useState<Record<string, any>>({});

  // Only refresh for a different bill, membership identity, or auth user.
  // Array references change frequently during bill editing; stable IDs don't.
  const profileIdsKey = [
    (currentBill as any)?.user_id,
    ...(Array.isArray(currentBill?.members) ? currentBill.members : []),
    ...(Array.isArray(currentBill?.timelineMembers) ? currentBill.timelineMembers : []),
  ]
    .map((entry: any) => typeof entry === 'string' ? entry : entry?.userId || entry?.user_id || entry?.id)
    .filter((id: unknown): id is string => typeof id === 'string' && isValidUUID(id));
  const profileIdentityKey = Array.from(new Set(profileIdsKey)).sort().join(',');

  useEffect(() => {
    let cancelled = false;
    const ids = profileIdentityKey ? profileIdentityKey.split(',') : [];
    if (!supabase || ids.length === 0) {
      setProfileLookup({});
      return () => { cancelled = true; };
    }
    void getSettlementProfiles(ids, user?.id || 'guest')
      .then((next) => { if (!cancelled) setProfileLookup(next); })
      .catch(() => { if (!cancelled) setProfileLookup({}); });
    return () => { cancelled = true; };
  }, [currentBill?.id, profileIdentityKey, user?.id]);

  const [activeQr, setActiveQr] = useState<ActiveQrData | null>(null);
  const [missingInfoModal, setMissingInfoModal] = useState<MissingInfoData | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // ID người xem được lưu theo từng hóa đơn; không dùng lại ID của hóa đơn trước.
  const [manualViewerId, setManualViewerId] = useState<string>('');
  const [verifiedLegacyPayerId, setVerifiedLegacyPayerId] = useState<string>('');

  useEffect(() => { setVerifiedLegacyPayerId(''); }, [currentBill?.id]);

  // Trạng thái thu gọn/mở rộng toàn bộ phần chuyển khoản.
  const [isSettlementSectionCollapsed, setIsSettlementSectionCollapsed] = useState(false);


  const displayMembers: Member[] = useMemo(() => {
    const members = [
      ...(Array.isArray(currentBill?.members) ? currentBill.members : []),
      ...(Array.isArray(currentBill?.timelineMembers) ? currentBill.timelineMembers : []),
    ].filter((member, index, list) => list.findIndex((candidate) => candidate.id === member.id) === index);

    return members.map((member: any) => {
      const memberUserId = member.userId || member.user_id || member.id;
      const byId = profileLookup[memberUserId];
      const ownerId = (currentBill as any)?.user_id;
      const ownerProfile = profileLookup[ownerId];
      const byName = Object.values(profileLookup).find(
        (candidate: any) => normalizeString(candidate.display_name || '') === normalizeString(member.name || '')
      );
      const profileData = byId || (memberUserId === ownerId ? ownerProfile : (workspaceMode || isReceivedBill) ? undefined : byName);
      return profileData ? { ...member, ...profileData, id: member.id } : member;
    });
  }, [currentBill?.id, currentBill?.members, currentBill?.timelineMembers, currentBill?.user_id, profileLookup, workspaceMode, isReceivedBill]);

  // Đọc lựa chọn đã lưu khi hóa đơn hiện tại được tải hoặc thay đổi.
  useEffect(() => {
    if (!currentBill?.id || typeof window === 'undefined') return;

    try {
      const savedViewerId =
        window.localStorage.getItem(`fairshare_viewer_${currentBill.id}`) || '';

      setManualViewerId(savedViewerId);
    } catch (error) {
      console.warn('Không thể đọc danh tính người xem đã lưu:', error);
      setManualViewerId('');
    }

    if (!workspaceMode) setIsSettlementSectionCollapsed(false);
  }, [currentBill, user?.id, workspaceMode]);

  // Ưu tiên ID/email tài khoản đăng nhập.
  // Chỉ dùng tên khi khớp chính xác, tránh trường hợp tên "An"
  // khớp nhầm một phần tên "Tuân".
  const authenticatedViewerMember = useMemo(() => {
    if (workspaceMode || isReceivedBill) {
      const id = resolvePreviewViewer(displayMembers, user ?? undefined);
      return displayMembers.find(member => member.id === id);
    }
    const myId = user?.id;
    const myEmail = user?.email?.toLowerCase().trim();

    const myDisplayName = normalizeString(
      profile?.display_name ||
      user?.user_metadata?.display_name ||
      user?.user_metadata?.full_name ||
      user?.user_metadata?.name ||
      ''
    );

    if (!myId && !myEmail && !myDisplayName) {
      return undefined;
    }

    return displayMembers.find((member) => {
      const memberUserId =
        (member as any).userId || (member as any).user_id;

      const memberEmail =
        typeof (member as any).email === 'string'
          ? (member as any).email.toLowerCase().trim()
          : '';

      if (myId && (member.id === myId || memberUserId === myId)) {
        return true;
      }

      if (myEmail && memberEmail === myEmail) {
        return true;
      }

      const memberName = normalizeString(member.name || '');

      return Boolean(
        !workspaceMode && !isReceivedBill && myDisplayName &&
        memberName &&
        memberName === myDisplayName
      );
    });
  }, [
    displayMembers,
    user,
    user?.id,
    user?.email,
    user?.user_metadata?.display_name,
    user?.user_metadata?.full_name,
    user?.user_metadata?.name,
    profile?.display_name,
    workspaceMode,
    isReceivedBill,
  ]);

  const manuallySelectedMember = useMemo(
    () => displayMembers.find((member) => member.id === manualViewerId),
    [displayMembers, manualViewerId]
  );

  // Tài khoản đã đăng nhập luôn được ưu tiên hơn ID cũ trong localStorage.
  const currentViewerMember =
    authenticatedViewerMember || ((workspaceMode || isReceivedBill) && user ? undefined : manuallySelectedMember);

  const effectiveViewerId = currentViewerMember?.id || '';

  // Đồng bộ ID đã lưu về đúng thành viên của tài khoản đăng nhập.
  useEffect(() => {
    if (
      !currentBill?.id ||
      !authenticatedViewerMember?.id ||
      typeof window === 'undefined'
    ) {
      return;
    }

    if (manualViewerId === authenticatedViewerMember.id) {
      return;
    }

    setManualViewerId(authenticatedViewerMember.id);

    try {
      window.localStorage.setItem(
        `fairshare_viewer_${currentBill.id}`,
        authenticatedViewerMember.id
      );
    } catch (error) {
      console.warn('Không thể lưu danh tính người xem:', error);
    }
  }, [
    currentBill?.id,
    authenticatedViewerMember?.id,
    manualViewerId,
  ]);

  const handleClaimIdentity = (memberId: string) => {
    setManualViewerId(memberId);

    if (typeof window !== 'undefined' && currentBill?.id) {
      try {
        localStorage.setItem(
          `fairshare_viewer_${currentBill.id}`,
          memberId
        );
      } catch (error) {
        console.warn('Không thể lưu danh tính người xem:', error);
      }
    }
  };

  // Tính toán danh sách chuyển khoản theo đúng nguồn dữ liệu của từng chế độ.
  const allSettlements = useMemo(
    () => {
      if (!currentBill) return [];
      const breakdowns = currentBill.mode === 'TIMELINE'
        ? calculateTimelineBreakdowns(currentBill)
        : calculateMemberBreakdowns(currentBill);
      return calculateSettlements(breakdowns);
    },
    [currentBill]
  );

  // Tự lọc các khoản chuyển liên quan đến tài khoản đăng nhập
  // hoặc thành viên được người dùng nhận diện thủ công.
  const settlements = useMemo(() => {
    if (workspaceMode || (!effectiveViewerId && !isReceivedBill)) return allSettlements;
    if (isReceivedBill && !effectiveViewerId) return allSettlements;

    const filtered = allSettlements.filter(
      (settlement) =>
        settlement.fromMemberId === effectiveViewerId ||
        settlement.toMemberId === effectiveViewerId
    );

    return filtered.length > 0 ? filtered : allSettlements;
  }, [allSettlements, effectiveViewerId, workspaceMode, isReceivedBill]);

  // Realtime đồng bộ xác nhận chuyển tiền.
  useEffect(() => {
    if (!currentBill?.id || !supabase) return;

    const client = supabase;
    let active = true;
    const canHydrate = captureBillHydrationGuard();

    const channelName =
      `realtime_bill_transfers_${currentBill.id}_${Math.random()
        .toString(36)
        .substring(2, 7)}`;

    const channel = client
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bills',
          filter: `id=eq.${currentBill.id}`,
        },
        (payload: any) => {
          if (!active || !canHydrate()) return;
          const rawData = payload.new?.data || payload.new || {};

          const newConfirmations =
            rawData.transfer_confirmations ||
            payload.new?.transfer_confirmations ||
            (typeof rawData === 'string'
              ? JSON.parse(rawData)?.transfer_confirmations
              : undefined);

          const newSettled = Array.isArray(rawData.settled_transfers)
            ? rawData.settled_transfers
            : Array.isArray(payload.new?.settled_transfers)
            ? payload.new.settled_transfers
            : null;

          if (newConfirmations || newSettled) {
            applyRemoteBillUpdate((state: any) => {
              if (
                !state.currentBill ||
                state.currentBill.id !== currentBill.id
              ) {
                return state;
              }

              return {
                currentBill: {
                  ...state.currentBill,
                  transfer_confirmations:
                    newConfirmations ||
                    state.currentBill.transfer_confirmations,
                  settled_transfers:
                    newSettled ??
                    state.currentBill.settled_transfers,
                },
                history: state.history.map((bill: any) =>
                  bill.id === currentBill.id
                    ? {
                        ...bill,
                        transfer_confirmations:
                          newConfirmations ?? bill.transfer_confirmations,
                        settled_transfers: newSettled ?? bill.settled_transfers,
                      }
                    : bill
                ),
              };
            });
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [currentBill?.id]);

  const keyOf = (settlement: (typeof settlements)[number]) =>
    `${settlement.fromMemberId}>${settlement.toMemberId}:${Math.round(
      settlement.amount
    )}`;

  const settledKeys = useMemo(
    () => workspaceMode && currentBill
      ? new Set<string>(allSettlements.filter(transfer => getPreviewPaymentState(currentBill, transfer) === 'confirmed')
          .map(transfer => `${transfer.fromMemberId}>${transfer.toMemberId}:${Math.round(transfer.amount)}`))
      : new Set<string>(
      Array.isArray(currentBill?.settled_transfers)
        ? currentBill.settled_transfers
        : []
    ),
    [currentBill, allSettlements, workspaceMode]
  );

  const paidCount = settlements.filter((settlement) =>
    settledKeys.has(keyOf(settlement))
  ).length;

  const allPaid =
    settlements.length > 0 && paidCount === settlements.length;

  const timelineViewerSummary = useMemo(() => {
    if (workspaceMode || currentBill?.mode !== 'TIMELINE' || !effectiveViewerId) {
      return null;
    }

    const pendingIncoming = allSettlements
      .filter((transfer) => transfer.toMemberId === effectiveViewerId)
      .filter((transfer) => !settledKeys.has(`${transfer.fromMemberId}>${transfer.toMemberId}:${Math.round(transfer.amount)}`))
      .reduce((sum, transfer) => sum + transfer.amount, 0);

    const pendingOutgoing = allSettlements
      .filter((transfer) => transfer.fromMemberId === effectiveViewerId)
      .filter((transfer) => !settledKeys.has(`${transfer.fromMemberId}>${transfer.toMemberId}:${Math.round(transfer.amount)}`))
      .reduce((sum, transfer) => sum + transfer.amount, 0);

    const incomingCount = allSettlements
      .filter((transfer) => transfer.toMemberId === effectiveViewerId)
      .filter((transfer) => !settledKeys.has(`${transfer.fromMemberId}>${transfer.toMemberId}:${Math.round(transfer.amount)}`)).length;

    const outgoingCount = allSettlements
      .filter((transfer) => transfer.fromMemberId === effectiveViewerId)
      .filter((transfer) => !settledKeys.has(`${transfer.fromMemberId}>${transfer.toMemberId}:${Math.round(transfer.amount)}`)).length;

    const copy = {
      vi: {
        receive: 'Bạn sẽ nhận',
        pay: 'Bạn sẽ trả',
        even: 'Bạn đã cân bằng',
        receiveHint: 'Người chuyển khoản sẽ báo thanh toán, bạn chỉ cần xác nhận khi đã nhận tiền.',
        payHint: 'Sau khi chuyển tiền, hãy báo đã thanh toán để người nhận xác nhận.',
        evenHint: 'Hiện chưa có khoản chuyển tiền nào dành cho bạn.',
        transfers: 'giao dịch',
      },
      en: {
        receive: 'You will receive',
        pay: 'You will pay',
        even: 'You are settled',
        receiveHint: 'Payers can report payment; confirm after the money reaches you.',
        payHint: 'After transferring, mark it as paid so the recipient can confirm it.',
        evenHint: 'There are no pending transfers assigned to you right now.',
        transfers: 'transfers',
      },
      ru: {
        receive: 'Вы получите',
        pay: 'Вы заплатите',
        even: 'Баланс закрыт',
        receiveHint: 'Плательщик отметит перевод, а вы подтвердите его после поступления денег.',
        payHint: 'После перевода отметьте оплату, чтобы получатель смог подтвердить поступление.',
        evenHint: 'Сейчас для вас нет ожидающих переводов.',
        transfers: 'переводов',
      },
      zh: {
        receive: '您将收到',
        pay: '您将支付',
        even: '您已结清',
        receiveHint: '付款人可先标记为已付款，到账后您再确认收款。',
        payHint: '转账后请标记为已付款，收款人随后可以确认。',
        evenHint: '当前没有分配给您的待处理转账。',
        transfers: '笔转账',
      },
    }[locale];

    if (pendingIncoming > 0) {
      return {
        tone: 'receive' as const,
        title: copy.receive,
        amount: pendingIncoming,
        hint: copy.receiveHint,
        count: incomingCount,
        countLabel: copy.transfers,
      };
    }

    if (pendingOutgoing > 0) {
      return {
        tone: 'pay' as const,
        title: copy.pay,
        amount: pendingOutgoing,
        hint: copy.payHint,
        count: outgoingCount,
        countLabel: copy.transfers,
      };
    }

    return {
      tone: 'even' as const,
      title: copy.even,
      amount: 0,
      hint: copy.evenHint,
      count: 0,
      countLabel: copy.transfers,
    };
  }, [workspaceMode, currentBill?.mode, effectiveViewerId, allSettlements, settledKeys, locale]);

  const [hasTriggeredConfetti, setHasTriggeredConfetti] = useState(false);

  // Hiệu ứng pháo giấy khi hoàn thành tất cả giao dịch.
  useEffect(() => {
    if (!allPaid) {
      setHasTriggeredConfetti(false);
      return;
    }

    if (hasTriggeredConfetti) return;

    setHasTriggeredConfetti(true);

    const end = Date.now() + 1500;
    let raf = 0;

    const frame = () => {
      const colors = ['#0f7b66', '#48c7a3', '#e3ac5a'];

      confetti({
        particleCount: 3,
        angle: 60,
        spread: 55,
        origin: { x: 0, y: 0.7 },
        colors,
      });

      confetti({
        particleCount: 3,
        angle: 120,
        spread: 55,
        origin: { x: 1, y: 0.7 },
        colors,
      });

      if (Date.now() < end) {
        raf = requestAnimationFrame(frame);
      }
    };

    frame();

    return () => cancelAnimationFrame(raf);
  }, [allPaid, hasTriggeredConfetti]);

  // Người chuyển tiền báo đã chuyển khoản.
  const handlePayerReportPaid = async (
    key: string,
    toMember?: Member,
    amount?: number
  ) => {
    if (!updateTransferConfirmation) return;

    await updateTransferConfirmation(key, 'payer');

    if (supabase && currentBill) {
      try {
        const senderName =
          profile?.display_name ||
          user?.user_metadata?.display_name ||
          currentViewerMember?.name ||
          'Bạn bè';

        let targetReceiverUserId: string | null = null;

        if (workspaceMode) {
          // Recipient display data is enriched from profiles by exact ID only in this mode.
          const identity = toMember as (Member & { userId?: string; user_id?: string }) | undefined;
          const id = identity?.userId || identity?.user_id || identity?.id;
          if (id && isValidUUID(id)) targetReceiverUserId = id;
        } else if (toMember?.id && toMember.id.length > 20) {
          targetReceiverUserId = toMember.id;
        }

        if (!workspaceMode && !targetReceiverUserId && toMember?.name) {
          const { data: matchedProfiles } = await supabase
            .from('profiles')
            .select('id, display_name')
            .ilike('display_name', `%${toMember.name.trim()}%`)
            .limit(1);

          if (matchedProfiles && matchedProfiles.length > 0) {
            targetReceiverUserId = matchedProfiles[0].id;
          }
        }

        if (
          !workspaceMode && !targetReceiverUserId &&
          (currentBill as any).user_id
        ) {
          targetReceiverUserId = (currentBill as any).user_id;
        }

        if (
          targetReceiverUserId &&
          targetReceiverUserId !== user?.id &&
          isValidUUID(targetReceiverUserId)
        ) {
          await supabase.from('notifications').insert({
            user_id: targetReceiverUserId,
            type: 'transfer_reported',
            description: `${senderName} đã báo chuyển tiền ${formatCurrency(
              amount || 0,
              (currentBill.currency as string) || 'VND'
            )} cho hóa đơn "${currentBill.title || 'Hóa đơn'}".`,
            data: {
              billId: currentBill.id,
              transferKey: key,
            },
            is_read: false,
            created_at: new Date().toISOString(),
          });
        }
      } catch (e) {
        console.warn('Lỗi ghi thông báo chuyển tiền:', e);
      }
    }
  };

  if (!currentBill) return null;

  // Legacy Timeline bills may contain payer/item IDs no longer present in members.
  // Refuse to call the secure ledger RPC with an invalid financial document.
  // Do not assume that bill.paidByMemberId is the original expense payer.
  type LegacyExpense = {
    id: string;
    payerId: string;
    participantIds?: string[];
    items?: Array<{ assignedMemberIds?: string[] }>;
  };
  const activeTimelineMembers: Member[] = currentBill.mode === 'TIMELINE'
    ? ((currentBill.timelineMembers?.length ? currentBill.timelineMembers : currentBill.members) ?? [])
    : [];
  const activeTimelineIds = new Set<string>(activeTimelineMembers.map(member => member.id));
  const legacyExpenses: LegacyExpense[] = currentBill.mode === 'TIMELINE'
    ? (currentBill.expenses ?? [])
    : [];
  const brokenExpenses = legacyExpenses.filter(expense =>
    !activeTimelineIds.has(expense.payerId) ||
    (expense.participantIds ?? []).some(id => !activeTimelineIds.has(id)) ||
    (expense.items ?? []).some(item =>
      (item.assignedMemberIds ?? []).some(id => !activeTimelineIds.has(id)))
  );
  const firstBrokenPayer = legacyExpenses.find(
    expense => !activeTimelineIds.has(expense.payerId)
  );
  const legacyDocumentInvalid = brokenExpenses.length > 0;

  // P10.2M: verified server ledger for authenticated users.
  // Do not fall back to the legacy writer on RPC errors.
  if (supabase && user?.id) {
    return (
      <>
        {workspaceSummary}
        {legacyDocumentInvalid ? (
          <section className="card p-4 space-y-3" role="status">
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
              {locale === 'vi' ? 'Hóa đơn cũ có ID người ứng tiền hoặc người chia món không hợp lệ.'
                : locale === 'ru' ? 'В старом счёте некорректные ID плательщика или участников.'
                : locale === 'zh' ? '旧账单中的付款人或分摊成员 ID 无效。'
                : 'Legacy bill has invalid payer or item-assignment IDs.'}
            </p>
            <p className="text-xs text-ink-3">
              {locale === 'vi' ? 'Tạm ngừng gọi Payment Ledger để tránh lỗi 400. Không tự động thay người trả trước hoặc phân bổ các món.'
                : locale === 'ru' ? 'Запросы Payment Ledger приостановлены. Плательщик и распределение позиций не изменяются автоматически.'
                : locale === 'zh' ? '已暂停 Payment Ledger 请求；不会自动修改付款人或分摊。'
                : 'Payment Ledger requests paused. No automatic changes to payer or item allocations.'}
            </p>
            {firstBrokenPayer && !isReceivedBill && (
              <div className="space-y-2">
                <label className="block text-sm font-medium" htmlFor="legacy-expense-payer">
                  {locale === 'vi' ? 'Xác nhận người thực sự ứng tiền cho chặng cũ'
                    : locale === 'ru' ? 'Подтвердите фактического плательщика этапа'
                    : locale === 'zh' ? '确认此笔支出的实际付款人'
                    : 'Confirm who actually paid for this expense'}
                </label>
                <select
                  id="legacy-expense-payer"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                  value={verifiedLegacyPayerId}
                  onChange={event => setVerifiedLegacyPayerId(event.target.value)}
                >
                  <option value="">{locale === 'vi' ? 'Chọn người ứng tiền' : 'Select payer'}</option>
                  {activeTimelineMembers.map(member => (
                    <option key={member.id} value={member.id}>{member.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="rounded-lg border border-line px-3 py-2 text-sm font-semibold"
                  disabled={!verifiedLegacyPayerId}
                  onClick={() => {
                    if (!verifiedLegacyPayerId || !activeTimelineIds.has(verifiedLegacyPayerId)) return;
                    if ((currentBill.settled_transfers ?? []).length > 0 ||
                        Object.values(
                          (currentBill.transfer_confirmations ?? {}) as Record<string, {
                            payerConfirmed?: boolean;
                            receiverConfirmed?: boolean;
                          }>
                        ).some(record => record.payerConfirmed || record.receiverConfirmed)) return;
                    const selectedName = activeTimelineMembers.find(m => m.id === verifiedLegacyPayerId)?.name ?? '';
                    const message = locale === 'vi'
                      ? `Xác nhận ${selectedName} thực sự ứng tiền cho chặng này? Việc này thay đổi dữ liệu tài chính và lưu lên cloud. Các món bị lỗi sẽ không tự sửa.`
                      : `Confirm ${selectedName} actually paid? This updates and saves financial data; item allocations remain unchanged.`;
                    if (!window.confirm(message)) return;
                    store.updateExpense(firstBrokenPayer.id, { payerId: verifiedLegacyPayerId });
                    setVerifiedLegacyPayerId('');
                  }}
                >
                  {locale === 'vi' ? 'Lưu người ứng tiền đã xác nhận' : 'Save confirmed payer'}
                </button>
              </div>
            )}
            <p className="text-xs text-ink-3">
              {locale === 'vi' ? 'Nếu món vẫn dùng ID cũ, hãy kiểm tra và sửa phân bổ từng món trước khi bật lại thanh toán.'
                : 'Review and repair legacy item allocations before enabling payments.'}
            </p>
          </section>
        ) : allSettlements.length > 0 ? (
          <SecureDebtSettlementPanel
            key={`${currentBill.id}:${user.id}`}
            bill={currentBill}
            locale={locale}
            profileLookup={profileLookup}
          />
        ) : showEmptyTimelineCard && currentBill.mode === 'TIMELINE' ? (
          <section className="card p-5 space-y-3 settlement-neo group-bills-empty-settlement" aria-label={t('settlementTitle', locale)}>
            <h2 className="text-base font-semibold">{t('settlementTitle', locale)}</h2>
            <p className="text-sm text-ink-3">
              {locale === 'vi'
                ? 'Thêm món vào các chặng, chọn người ứng tiền và phân chia món để xem các khoản cần chuyển.'
                : locale === 'ru'
                ? 'Добавьте позиции, укажите плательщика и распределите расходы, чтобы увидеть переводы.'
                : locale === 'zh'
                ? '在各阶段添加项目，指定付款人并分摊费用后，即可查看转账。'
                : 'Add items to expenses, select who paid and assign shares to see transfers.'}
            </p>
          </section>
        ) : null}
        <PrivateBillQrArchive bill={currentBill} locale={locale} />
      </>
    );
  }


  if (settlements.length === 0) {
    return (
      <section className="card p-5">
        {workspaceSummary}
        {isReceivedBill && (
          <p role="status" className="text-xs text-ink-2 rounded-lg border border-line p-3">
            {locale === 'vi'
              ? 'Bạn có thể xem các khoản chuyển. Báo chuyển khoản trên hóa đơn được chia sẻ chỉ được mở sau khi xác minh tài khoản và bật xác nhận an toàn phía máy chủ.'
              : locale === 'ru'
              ? 'Переводы доступны для просмотра. Отметка оплаты будет включена после проверки аккаунта и безопасного подтверждения на сервере.'
              : locale === 'zh'
              ? '可以查看转账。验证账户并启用服务器端安全确认后才能报告付款。'
              : 'Transfers are viewable. Reporting payments will be enabled after verified identity and secure server-side confirmation.'}
          </p>
        )}
        <h2 className="text-base font-semibold">
          {t('settlementTitle', locale)}
        </h2>

        <p className="mt-3 text-sm text-ink-3">
          {t('noSettlements', locale)}
        </p>
      </section>
    );
  }

  const currency = (currentBill.currency as string) || 'VND';

  // Lấy thông tin thanh toán của người nhận.
  const getRecipientPaymentInfo = (recipient?: Member) => {
    if (!recipient) {
      return {
        bankName: '',
        accountNumber: '',
        accountHolder: '',
        phoneNumber: '',
        russiaBank: '',
        russiaAccountHolder: '',
        russiaQrUrl: '',
        customQrUrl: '',
      };
    }

    const myId = user?.id;
    const myEmail = user?.email?.toLowerCase().trim();
    const myDisplayName = normalizeString(
      profile?.display_name || ''
    );

    const rName = normalizeString(recipient.name);

    const isRecipientCurrentAuthUser = Boolean(
      (myId &&
        (recipient.id === myId ||
          (recipient as any).userId === myId)) ||
        (myEmail &&
          (recipient as any).email?.toLowerCase().trim() === myEmail) ||
        (!workspaceMode && !isReceivedBill && myDisplayName && rName === myDisplayName)
    );

    // Nếu người nhận chính là tài khoản đang đăng nhập,
    // lấy thông tin trực tiếp từ profile store.
    if (isRecipientCurrentAuthUser && profile && (!workspaceMode || profile.id === user?.id)) {
      return {
        bankName: profile.bank_name ?? '',
        accountNumber: profile.account_number ?? '',
        accountHolder: profile.account_holder ?? '',
        phoneNumber: profile.phone_number ?? '',
        russiaBank: profile.russia_bank ?? '',
        russiaAccountHolder:
          profile.russia_account_holder ?? '',
        russiaQrUrl: profile.russia_qr_url ?? '',
        customQrUrl: profile.custom_qr_url ?? '',
      };
    }

    return {
      bankName: recipient.bank_name || recipient.bankInfo || '',
      accountNumber: recipient.account_number || '',
      accountHolder:
        (recipient as any)?.accountHolder ||
        recipient.account_holder ||
        '',
      phoneNumber: recipient.phone_number || '',
      russiaBank: recipient.russia_bank || '',
      russiaAccountHolder:
        recipient.russia_account_holder || '',
      russiaQrUrl: recipient.russia_qr_url || '',
      customQrUrl: recipient.custom_qr_url || '',
    };
  };

  /**
   * KIỂM TRA HỢP LỆ TRIỆT ĐỂ:
   * SBP chỉ hợp lệ khi thực sự có số điện thoại hoặc ảnh QR.
   */
  const getAvailablePaymentType = (
    recipient?: Member
  ): 'vietqr' | 'sbp' | 'custom' | null => {
    const info = getRecipientPaymentInfo(recipient);

    if (currency === 'RUB') {
      const hasPhone = Boolean(
        info.phoneNumber && info.phoneNumber.trim()
      );

      const hasQr = Boolean(
        info.russiaQrUrl && info.russiaQrUrl.trim()
      );

      if (hasPhone || hasQr) return 'sbp';

      if (info.customQrUrl && info.customQrUrl.trim()) {
        return 'custom';
      }

      return null;
    }

    if (info.accountNumber && info.bankName) {
      return 'vietqr';
    }

    if (info.customQrUrl && info.customQrUrl.trim()) {
      return 'custom';
    }

    return null;
  };

  const copyToClipboard = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <>
      <section className={`card p-5 space-y-4 settlement-neo${workspaceSummary != null ? " settlement-workspace" : ""}`}>

        {/* TIÊU ĐỀ + NÚT THU GỌN / MỞ RỘNG */}
        <div className="flex flex-wrap items-start justify-between gap-3">

          <div className="min-w-0">
            <h2 className="text-base font-semibold">
              {t('settlementTitle', locale)}
            </h2>

            <p className="text-sm text-ink-3">
              {t('settlementCount', locale, {
                count: settlements.length,
              })}
            </p>
          </div>

          <div className="ml-auto flex items-center gap-2 shrink-0">

            {/* Số lượng giao dịch đã hoàn thành */}
            <span className="text-xs font-medium text-ink-2 bg-surface-2 rounded-full px-3 py-1 num">
              {t('doneCount', locale, {
                paid: paidCount,
                total: settlements.length,
              })}
            </span>

            {/* NÚT THU GỌN / MỞ RỘNG TOÀN BỘ DANH SÁCH */}
            <button
              type="button"
              onClick={() =>
                setIsSettlementSectionCollapsed(
                  (collapsed) => !collapsed
                )
              }
              aria-expanded={!isSettlementSectionCollapsed}
              aria-controls="settlements-content"
              aria-label={
                isSettlementSectionCollapsed
                  ? (
                      locale === 'vi'
                        ? 'Mở rộng danh sách chuyển khoản'
                        : locale === 'ru'
                        ? 'Развернуть список переводов'
                        : locale === 'zh'
                        ? '展开转账列表'
                        : 'Expand transfers'
                    )
                  : (
                      locale === 'vi'
                        ? 'Thu gọn danh sách chuyển khoản'
                        : locale === 'ru'
                        ? 'Свернуть список переводов'
                        : locale === 'zh'
                        ? '收起转账列表'
                        : 'Collapse transfers'
                    )
              }
              className="btn btn-secondary flex items-center gap-1.5 text-xs py-1.5 px-2.5 shrink-0"
            >
              {isSettlementSectionCollapsed ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}

              <span>
                {isSettlementSectionCollapsed
                  ? (
                      locale === 'vi'
                        ? 'Mở rộng'
                        : locale === 'ru'
                        ? 'Развернуть'
                        : locale === 'zh'
                        ? '展开'
                        : 'Expand'
                    )
                  : (
                      locale === 'vi'
                        ? 'Thu gọn'
                        : locale === 'ru'
                        ? 'Свернуть'
                        : locale === 'zh'
                        ? '收起'
                        : 'Collapse'
                    )}
              </span>
            </button>
          </div>
        </div>

        {allPaid && (
          <div role="status" aria-live="polite" className="settlement-p258-complete">
            <span className="settlement-p258-complete__art" aria-hidden="true">
              <CheckCircle2 size={38} />
              <img src="/mascots/pip-settled-light.png" alt="" className="settlement-p258-complete__light" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
              <img src="/mascots/pip-settled-dark.png" alt="" className="settlement-p258-complete__dark" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
            </span>
            <span className="settlement-p258-complete__copy">
              <strong>{locale === 'vi' ? 'Đã đánh dấu hoàn tất!' : locale === 'ru' ? 'Все переводы отмечены завершёнными!' : locale === 'zh' ? '所有转账已标记为完成！' : 'All transfers marked complete!'}</strong>
              <small>{locale === 'vi' ? 'Mọi khoản trong hóa đơn này đã được đánh dấu xác nhận. Đây không phải xác nhận từ ngân hàng.' : locale === 'ru' ? 'Все переводы отмечены подтверждёнными в приложении, но не проверены банком.' : locale === 'zh' ? '账单中的转账已在应用内标记确认，尚未经过银行核实。' : 'All bill transfers were marked confirmed in the app. This is not bank verification.'}</small>
            </span>
          </div>
        )}
        {workspaceSummary}
        {isReceivedBill && (
          <p role="status" className="text-xs text-ink-2 rounded-lg border border-line p-3">
            {locale === 'vi'
              ? 'Bạn có thể xem các khoản chuyển. Báo chuyển khoản trên hóa đơn được chia sẻ chỉ được mở sau khi xác minh tài khoản và bật xác nhận an toàn phía máy chủ.'
              : locale === 'ru'
              ? 'Переводы доступны для просмотра. Отметка оплаты будет включена после проверки аккаунта и безопасного подтверждения на сервере.'
              : locale === 'zh'
              ? '可以查看转账。验证账户并启用服务器端安全确认后才能报告付款。'
              : 'Transfers are viewable. Reporting payments will be enabled after verified identity and secure server-side confirmation.'}
          </p>
        )}
        {timelineViewerSummary && (
          <div className={`settlement-viewer-summary settlement-viewer-summary--${timelineViewerSummary.tone}`}>
            <div className="settlement-viewer-summary__head">
              <span className="settlement-viewer-summary__title">{timelineViewerSummary.title}</span>
              <span className="settlement-viewer-summary__badge">{timelineViewerSummary.count} {timelineViewerSummary.countLabel}</span>
            </div>
            <div className="settlement-viewer-summary__amount num">
              {timelineViewerSummary.amount > 0
                ? formatCurrency(timelineViewerSummary.amount, currency)
                : (locale === 'vi' ? 'Không có' : locale === 'ru' ? 'Нет переводов' : locale === 'zh' ? '暂无转账' : 'No transfers')}
            </div>
            <p className="settlement-viewer-summary__hint">{timelineViewerSummary.hint}</p>
          </div>
        )}
        {/* TOÀN BỘ NỘI DUNG CHUYỂN KHOẢN */}
        <div
          id="settlements-content"
          className="space-y-4"
          hidden={isSettlementSectionCollapsed}
        >

          {/* THANH TIẾN ĐỘ */}
          <div
            className="h-1.5 bg-surface-2 rounded-full overflow-hidden settlement-neo-progress"
            aria-hidden="true"
          >
            <motion.div
              initial={false}
              animate={{
                width: `${(paidCount / settlements.length) * 100}%`,
              }}
              transition={{
                duration: 0.35,
                ease: 'easeOut',
              }}
              className="h-full bg-accent rounded-full"
            />
          </div>

          {/* DANH SÁCH CÁC KHOẢN CHUYỂN */}
          <ul className="space-y-2 settlement-neo-list">
            {settlements.map((settlement) => {
              const key = keyOf(settlement);

              const from = displayMembers.find(
                (m) => m.id === settlement.fromMemberId
              );

              const to = displayMembers.find(
                (m) => m.id === settlement.toMemberId
              );

              const isSettled = settledKeys.has(key);

              const confirmation =
                currentBill.transfer_confirmations?.[key] ?? {
                  payerConfirmed: false,
                  receiverConfirmed: false,
                };

              const isPendingReport = !isSettled && confirmation.payerConfirmed;

              const paymentType = getAvailablePaymentType(to);
              const recipientInfo = getRecipientPaymentInfo(to);

              const isPayer =
                effectiveViewerId === settlement.fromMemberId;

              const isReceiver =
                effectiveViewerId === settlement.toMemberId;

              const isBillOwner =
                (currentBill as any).user_id === user?.id;

              const canConfirmReceived = !isReceivedBill && !isPayer && (isReceiver || (!workspaceMode && isBillOwner));

              return (
                <li
                  key={key}
                  className={`rounded-xl border border-line bg-surface-2/60 p-3 transition-colors space-y-2.5 overflow-hidden settlement-neo-transfer ${isSettled ? "settlement-neo-transfer--confirmed" : isPendingReport ? "settlement-neo-transfer--reported" : "settlement-neo-transfer--pending"} ${
                    isSettled ? 'opacity-60' : ''
                  }`}
                >

                  {/* THÔNG TIN NGƯỜI CHUYỂN VÀ NGƯỜI NHẬN */}
                  <div className="flex flex-wrap items-center justify-between gap-2">

                    <div className="settlement-people-line flex items-center gap-2 min-w-0 flex-1 basis-full sm:basis-auto">

                      {/* NGƯỜI CHUYỂN */}
                      <div className="settlement-from flex items-center gap-1.5 min-w-0 max-w-[38%] shrink-0">
                        <Avatar
                          member={from}
                          size="sm"
                          className="shrink-0"
                        />

                        <span className="font-medium text-xs sm:text-sm truncate text-ink min-w-0">
                          {from?.name}
                        </span>
                      </div>

                      {/* SỐ TIỀN */}
                      <div className="settlement-amount flex flex-col items-center shrink-0 px-1">
                        <span
                          className={`text-xs font-semibold num whitespace-nowrap ${
                            isSettled
                              ? 'line-through text-ink-3 opacity-60'
                              : 'text-accent'
                          }`}
                        >
                          {formatCurrency(
                            settlement.amount,
                            currency
                          )}
                        </span>

                        <ArrowRight className="w-3.5 h-3.5 text-ink-3" />
                      </div>

                      {/* NGƯỜI NHẬN */}
                      <div className="settlement-to flex items-center gap-1.5 min-w-0 flex-1">
                        <Avatar
                          member={to}
                          size="sm"
                          className="shrink-0"
                        />

                        <span className="font-medium text-xs sm:text-sm truncate text-ink">
                          {to?.name}
                        </span>
                      </div>
                    </div>

                    {/* NHẬN DIỆN THỦ CÔNG NẾU CHƯA XÁC ĐỊNH ĐƯỢC */}
                    {!effectiveViewerId && !isReceivedBill && (!workspaceMode || !user) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleClaimIdentity(settlement.fromMemberId)
                        }
                        className="btn btn-secondary text-[11px] py-1 px-2.5 flex items-center gap-1 text-accent border-accent/40 hover:bg-accent/10 shrink-0 cursor-pointer"
                        title={
                          locale === 'vi'
                            ? 'Nhận diện đây là khoản của tôi'
                            : 'Claim this is me'
                        }
                      >
                        <UserCheck className="w-3.5 h-3.5" />

                        <span>
                          {locale === 'vi'
                            ? 'Đây là tôi'
                            : locale === 'ru'
                            ? 'Это я'
                            : locale === 'zh'
                            ? '这是我'
                            : 'This is me'}
                        </span>
                      </button>
                    )}

                    {/* TRẠNG THÁI ĐÃ BÁO CHUYỂN TIỀN */}
                    {isPendingReport &&
                      confirmation.payerConfirmed &&
                      !confirmation.receiverConfirmed && (
                        <span className="flex items-center gap-1 text-[11px] text-amber-500 font-medium text-right max-w-[190px] leading-tight">
                          <Bell className="w-3.5 h-3.5 shrink-0 animate-bounce" />

                          <span>
                            {locale === 'vi'
                              ? 'Đã báo chuyển tiền'
                              : locale === 'ru'
                              ? 'Перевод отправлен'
                              : locale === 'zh'
                              ? '已报告转账'
                              : 'Reported paid'}
                          </span>
                        </span>
                      )}

                    {/* NÚT XÁC NHẬN ĐÃ NHẬN TIỀN */}
                    {canConfirmReceived && confirmation.payerConfirmed && updateTransferConfirmation ? (
                      <button
                        type="button"
                        onClick={() =>
                          void updateTransferConfirmation(key, 'receiver')
                        }
                        aria-pressed={confirmation.receiverConfirmed}
                        className={`text-xs px-2 py-1 rounded-md border cursor-pointer transition ${
                          isSettled || confirmation.receiverConfirmed
                            ? 'text-accent border-accent/30 hover:bg-accent/10'
                            : 'text-amber-500 border-amber-500/40 hover:bg-amber-500/10'
                        }`}
                        title={
                          isSettled || confirmation.receiverConfirmed
                            ? (
                                locale === 'ru'
                                  ? 'Нажмите, чтобы отменить подтверждение'
                                  : locale === 'zh'
                                  ? '点击取消确认'
                                  : locale === 'vi'
                                  ? 'Bấm để hủy xác nhận đã nhận'
                                  : 'Click to undo confirmation'
                              )
                            : confirmation.payerConfirmed
                            ? (
                                locale === 'ru'
                                  ? 'Подтвердить получение'
                                  : locale === 'zh'
                                  ? '确认收款'
                                  : locale === 'vi'
                                  ? 'Xác nhận đã nhận tiền'
                                  : 'Confirm received'
                              )
                            : t('confirmReceivedBtn', locale)
                        }
                      >
                        {isSettled || confirmation.receiverConfirmed
                          ? (locale === 'vi' ? 'Đã xác nhận · Hủy' : locale === 'ru' ? 'Подтверждено · Отменить' : locale === 'zh' ? '已确认 · 取消' : 'Confirmed · Undo')
                          : (locale === 'vi' ? 'Xác nhận đã nhận' : locale === 'ru' ? 'Подтвердить получение' : locale === 'zh' ? '确认收款' : 'Confirm received')}
                      </button>
                    ) : isSettled ? (
                      <span className="flex items-center gap-1 text-xs font-semibold text-emerald-400">
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        {locale === 'vi' ? 'Đã xác nhận thanh toán' : locale === 'ru' ? 'Оплата подтверждена' : locale === 'zh' ? '已确认付款' : 'Payment confirmed'}
                      </span>
                    ) : null}
                  </div>

                  {/* THÔNG TIN THANH TOÁN */}
                  {!isSettled && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/40 text-xs">

                      {/* NÚT HIỂN THỊ QR */}
                      {paymentType ? (
                        <button
                          type="button"
                          onClick={() =>
                            setActiveQr({
                              fromName: from?.name || '',
                              toName: to?.name || '',
                              amount: settlement.amount,
                              qrType: paymentType,
                              bankName: recipientInfo.bankName,
                              accountNumber: recipientInfo.accountNumber,
                              accountHolder: recipientInfo.accountHolder,
                              russiaAccountHolder:
                                recipientInfo.russiaAccountHolder,
                              phoneNumber: recipientInfo.phoneNumber,
                              russiaBank: recipientInfo.russiaBank,
                              customQrUrl: recipientInfo.customQrUrl,
                              russiaQrUrl:
                                recipientInfo.russiaQrUrl ||
                                recipientInfo.customQrUrl,
                            })
                          }
                          className="btn btn-secondary text-xs py-1 px-2.5 flex items-center gap-1.5 text-accent border-accent/30 shrink-0 cursor-pointer hover:bg-accent/10"
                        >
                          <QrCode className="w-3.5 h-3.5" />

                          <span>
                            {paymentType === 'vietqr'
                              ? 'VietQR'
                              : paymentType === 'sbp'
                              ? 'СБП / QR'
                              : 'QR Code'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const isRecipientMe =
                              to?.id === effectiveViewerId;

                            setMissingInfoModal({
                              memberName: to?.name || 'Người nhận',
                              isMe: isRecipientMe,
                            });
                          }}
                          className="text-[11px] text-amber-500 hover:text-amber-400 flex items-center gap-1 cursor-pointer transition"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />

                          <span className="underline">
                            {to?.id === effectiveViewerId
                              ? (
                                  locale === 'vi'
                                    ? 'Bạn chưa cập nhật thanh toán'
                                    : locale === 'ru'
                                    ? 'Вы не указали реквизиты'
                                    : locale === 'zh'
                                    ? '您尚未设置收款信息'
                                    : 'You have not set up payment'
                                )
                              : (
                                  locale === 'vi'
                                    ? `${to?.name || 'Người nhận'} chưa cập nhật thanh toán`
                                    : locale === 'ru'
                                    ? `${to?.name || 'Получатель'} не указал реквизиты`
                                    : locale === 'zh'
                                    ? `${to?.name || '收款人'}尚未设置收款信息`
                                    : `${to?.name || 'Recipient'} has no payment info`
                                )}
                          </span>
                        </button>
                      )}

                      {/* NÚT BÁO ĐÃ CHUYỂN TIỀN */}
                      {isPayer && !isReceivedBill && !isSettled && updateTransferConfirmation &&
                        (
                          !confirmation.receiverConfirmed ||
                          (isPayer && confirmation.receiverConfirmed)
                        ) && (
                          <button
                            type="button"
                            onClick={() =>
                              void handlePayerReportPaid(
                                key,
                                to,
                                settlement.amount
                              )
                            }
                            className={`btn text-xs py-1 px-2.5 ml-auto cursor-pointer transition ${
                              confirmation.payerConfirmed
                                ? 'btn-secondary text-amber-500 border-amber-500/40 hover:bg-amber-500/10'
                                : 'btn-primary'
                            }`}
                          >
                            {confirmation.payerConfirmed
                              ? (
                                  locale === 'ru'
                                    ? 'Отменить сообщение о переводе'
                                    : locale === 'zh'
                                    ? '取消转账报告'
                                    : t('cancelPaidReportBtn', locale)
                                )
                              : (
                                  locale === 'ru'
                                    ? 'Сообщить о переводе'
                                    : locale === 'zh'
                                    ? '报告已转账'
                                    : t('markPaidBtn', locale)
                                )}
                          </button>
                        )}
                    </div>
                  )}

                  {/* THÔNG BÁO SAU KHI BÁO ĐÃ CHUYỂN TIỀN */}
                  {isPayer &&
                    confirmation.payerConfirmed &&
                    !confirmation.receiverConfirmed && (
                      <p className="text-[11px] text-accent flex items-center gap-1">
                        <Check className="w-3 h-3" />

                        <span>
                          {locale === 'vi'
                            ? 'Bạn đã báo đã chuyển khoản. Đợi đối phương xác nhận.'
                            : locale === 'zh'
                            ? '您已报告转账，请等待对方确认。'
                            : t('payerMarkedPaid', locale)}
                        </span>
                      </p>
                    )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* MODAL CẢNH BÁO CHƯA CÀI ĐẶT THANH TOÁN */}
      {missingInfoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-surface border border-line rounded-2xl p-5 max-w-sm w-full space-y-4 text-center relative shadow-2xl">

            <button
              type="button"
              onClick={() => setMissingInfoModal(null)}
              className="absolute top-3 right-3 icon-btn text-ink-3 hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-12 h-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h4 className="font-bold text-base text-ink">
              {missingInfoModal.isMe
                ? (
                    locale === 'vi'
                      ? 'Bạn chưa cài đặt thông tin nhận tiền'
                      : locale === 'ru'
                      ? 'Вы еще не настроили реквизиты'
                      : locale === 'zh'
                      ? '您尚未设置收款信息'
                      : 'You haven’t set up payment info'
                  )
                : (
                    locale === 'vi'
                      ? 'Chưa có thông tin nhận tiền'
                      : locale === 'ru'
                      ? 'Реквизиты не указаны'
                      : locale === 'zh'
                      ? '尚未设置收款信息'
                      : 'No Payment Details'
                  )}
            </h4>

            <p className="text-xs text-ink-3 leading-relaxed">
              {missingInfoModal.isMe
                ? (
                    locale === 'vi'
                      ? 'Bạn chưa liên kết số tài khoản ngân hàng (VietQR) hoặc số điện thoại (СБП) trong hồ sơ cá nhân để bạn bè quét mã chuyển khoản.'
                      : locale === 'ru'
                      ? 'Вы не привязали номер телефона для СБП или банковские реквизиты в профиле, поэтому участники не могут перевести вам деньги по QR.'
                      : locale === 'zh'
                      ? '您尚未在个人资料中绑定银行账户或快速支付系统（СБП）电话号码。'
                      : 'You haven’t linked your bank account or SBP phone number in your profile yet.'
                  )
                : (
                    locale === 'vi'
                      ? `${missingInfoModal.memberName} chưa cập nhật phương thức thanh toán. Bạn vui lòng liên hệ trực tiếp hoặc chuyển tiền mặt, sau đó bấm "Báo đã chuyển khoản".`
                      : locale === 'ru'
                      ? `${missingInfoModal.memberName} еще не указал(а) реквизиты для перевода. Пожалуйста, свяжитесь напрямую или передайте наличными, затем нажмите "Сообщить о переводе".`
                      : locale === 'zh'
                      ? `${missingInfoModal.memberName}尚未设置收款方式，请直接联系对方或使用现金支付。`
                      : `${missingInfoModal.memberName} has not set up payment details yet. Please contact them directly or pay in cash.`
                  )}
            </p>

            <div className="flex gap-2 pt-2">
              {missingInfoModal.isMe && onNavigate ? (
                <button
                  type="button"
                  onClick={() => {
                    setMissingInfoModal(null);
                    onNavigate('profile');
                  }}
                  className="btn btn-primary flex-1 py-2 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />

                  <span>
                    {locale === 'vi'
                      ? 'Cài đặt trong Hồ sơ'
                      : locale === 'ru'
                      ? 'Настроить в профиле'
                      : locale === 'zh'
                      ? '前往个人资料设置'
                      : 'Setup in Profile'}
                  </span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setMissingInfoModal(null)}
                className={`btn ${
                  missingInfoModal.isMe && onNavigate
                    ? 'btn-secondary'
                    : 'btn-primary w-full'
                } py-2 text-xs cursor-pointer`}
              >
                {locale === 'vi'
                  ? 'Đã hiểu'
                  : locale === 'ru'
                  ? 'Понятно'
                  : locale === 'zh'
                  ? '知道了'
                  : 'Understood'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL QR CODE */}
      {activeQr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-surface border border-line rounded-2xl p-5 max-w-xs sm:max-w-sm w-full space-y-4 text-center relative shadow-2xl settlement-neo-qr-dialog">

            <button
              type="button"
              onClick={() => setActiveQr(null)}
              className="absolute top-3 right-3 icon-btn text-ink-3 hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h4 className="font-bold text-base">
              {activeQr.qrType === 'vietqr'
                ? 'VietQR'
                : activeQr.qrType === 'sbp'
                ? 'СБП (Быстрые платежи)'
                : 'QR Code'}
            </h4>

            {/* VIETQR */}
            {activeQr.qrType === 'vietqr' &&
            activeQr.bankName &&
            activeQr.accountNumber ? (
              <div className="space-y-2">
                <div className="bg-white p-3 rounded-xl border border-line inline-block shadow-inner mx-auto">

                  <img
                    src={`https://img.vietqr.io/image/${activeQr.bankName}-${activeQr.accountNumber}-compact2.png?amount=${Math.round(
                      activeQr.amount
                    )}&addInfo=${encodeURIComponent(
                      (currentBill.title || 'FairShare').slice(0, 25)
                    )}&accountName=${encodeURIComponent(
                      activeQr.accountHolder || ''
                    )}`}
                    className="w-56 h-auto mx-auto rounded"
                    alt="VietQR"
                  />
                </div>

                <div className="text-xs text-ink-3 flex items-center justify-center gap-1.5">
                  <span>
                    STK: <b>{activeQr.accountNumber}</b> ({activeQr.bankName})
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(activeQr.accountNumber, 'acc')
                    }
                    className="text-accent hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    {copiedKey === 'acc' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
              </div>
            ) : activeQr.qrType === 'custom' &&
              activeQr.customQrUrl ? (

              /* CUSTOM QR */
              <div className="space-y-2">
                <div className="bg-white p-3 rounded-xl border border-line inline-block mx-auto shadow-inner">
                  <img
                    src={activeQr.customQrUrl}
                    alt="Custom QR"
                    className="w-56 h-auto mx-auto rounded object-contain max-h-64"
                  />
                </div>

                <p className="text-xs text-ink-3">
                  {t('memberPays', locale, {
                    name: activeQr.toName,
                    amount: formatCurrency(
                      activeQr.amount,
                      currency
                    ),
                  })}
                </p>
              </div>
            ) : activeQr.qrType === 'sbp' ? (

              /* SBP QR */
              <div className="text-left bg-surface-2 p-3.5 rounded-xl text-xs space-y-2.5">

                {(activeQr.russiaQrUrl || activeQr.customQrUrl) && (
                  <div className="flex justify-center pb-2">
                    <img
                      src={
                        activeQr.russiaQrUrl ||
                        activeQr.customQrUrl
                      }
                      alt="SBP QR"
                      className="w-52 h-52 rounded-xl border border-line bg-white object-contain p-2 shadow-sm"
                    />
                  </div>
                )}

                {activeQr.phoneNumber && (
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-ink-3 block text-[10px]">
                        {t('phoneSbpLabel', locale)}
                      </span>

                      <span className="font-bold text-sm text-ink">
                        {activeQr.phoneNumber}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          activeQr.phoneNumber!,
                          'phone'
                        )
                      }
                      className="icon-btn p-1.5 text-accent hover:bg-accent/10 rounded cursor-pointer"
                      title="Copy"
                    >
                      {copiedKey === 'phone' ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                )}

                {activeQr.russiaBank && (
                  <div>
                    <span className="text-ink-3 block text-[10px]">
                      {t('bankRecipientLabel', locale)}
                    </span>

                    <span className="font-medium text-ink">
                      {russiaBankDisplayName(activeQr.russiaBank)}
                    </span>
                  </div>
                )}

                {activeQr.russiaAccountHolder && (
                  <div>
                    <span className="text-ink-3 block text-[10px]">
                      {t('recipientNameLabel', locale)}
                    </span>

                    <span className="font-medium text-ink">
                      {activeQr.russiaAccountHolder}
                    </span>
                  </div>
                )}

                <div className="pt-2 border-t border-line/60 flex items-center justify-between">
                  <span className="text-ink-3">
                    {t('amountToTransfer', locale)}
                  </span>

                  <span className="font-bold text-sm text-accent">
                    {formatCurrency(activeQr.amount, currency)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-sm text-ink-3">
                {t('noPaymentInfoShort', locale, {
                  name: activeQr.toName,
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
