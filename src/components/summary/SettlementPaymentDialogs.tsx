import { AlertTriangle, Check, Copy, CreditCard, X } from 'lucide-react';
import { t, type Locale } from '../../hooks/useLocale';
import { formatCurrency } from '../../utils/formatters';
import { russiaBankDisplayName } from '../../constants/banks';

export interface ActiveQrData {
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

export interface MissingInfoData {
  memberName: string;
  isMe: boolean;
}

interface MissingPaymentInfoDialogProps {
  missingInfoModal: MissingInfoData;
  locale: Locale;
  onClose: () => void;
  onNavigate?: (page: string) => void;
}

export function MissingPaymentInfoDialog({ missingInfoModal, locale, onClose, onNavigate }: MissingPaymentInfoDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-surface border border-line rounded-2xl p-5 max-w-sm w-full space-y-4 text-center relative shadow-2xl">

        <button
          type="button"
          onClick={() => onClose()}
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
                onClose();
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
            onClick={() => onClose()}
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
  );
}

interface SettlementQrDialogProps {
  activeQr: ActiveQrData;
  locale: Locale;
  currency: string;
  billTitle: string;
  copiedKey: string | null;
  copyToClipboard: (text: string, key: string) => void;
  onClose: () => void;
}

export function SettlementQrDialog({ activeQr, locale, currency, billTitle, copiedKey, copyToClipboard, onClose }: SettlementQrDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-surface border border-line rounded-2xl p-5 max-w-xs sm:max-w-sm w-full space-y-4 text-center relative shadow-2xl settlement-neo-qr-dialog">

        <button
          type="button"
          onClick={() => onClose()}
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
                  (billTitle || 'FairShare').slice(0, 25)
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
  );
}
