import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  Trash2,
  AlertCircle,
  RotateCcw,
  Tag,
  Pencil,
  Plus,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { CategoryPickerTrigger } from '../bill/CategoryPickerSheet';
import { CATEGORY_OPTIONS } from '../bill/categoryCatalog';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { formatCurrency } from '../../utils/formatters';
import { recognizeReceipt } from '../../utils/ocr';
import { MAX_AMOUNT, MAX_ITEMS, validItem, boundedNumber, validRate, type ReceiptChargeInfo } from '../../../supabase/functions/ocr-receipt/receiptValidation';
import { receiptReviewTotal, receiptTotalDiff, receiptFeesCompatible } from '../../utils/ocrReview';
import { parseReceipt, type ParsedReceipt, type ScannedItem } from '../../utils/receiptParser';
import {
  RECEIPT_LANGUAGES,
  resolveScanLangs,
  type ReceiptLangId,
} from '../../utils/ocrLanguages';
import { useLocale, t } from '../../hooks/useLocale';
import { isBillReadOnly, type CurrencyCode, type BillCategory } from '../../types/bill';
import './ScanReceiptFigma.css';

interface ScanReceiptModalProps {
  isOpen: boolean;
  expenseId?: string;
  onClose: () => void;
}

type Stage = 'pick' | 'scanning' | 'review' | 'error';

// Keep the raw upload bounded before OCR's image compression begins.
const MAX_RECEIPT_IMAGE_BYTES = 12 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SUPPORTED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

const SCAN_COPY = {
  vi: { oversize: 'Ảnh vượt quá 12 MB. Hãy chọn ảnh nhỏ hơn.', busy: 'Đang đọc hóa đơn. Vui lòng không chọn lại ảnh.', privacy: 'Ảnh chỉ được dùng để phân tích hóa đơn. Kiểm tra các món trước khi thêm.', pickTitle: 'Chọn ảnh hóa đơn', pickHint: 'Đặt hóa đơn rõ nét vào khung hình hoặc chọn ảnh có sẵn', category: 'Danh mục hóa đơn', categoryHint: 'AI gợi ý tự động · Bạn có thể đổi ngay tại đây hoặc sau khi thêm', processing: 'Đang nhận diện hóa đơn. Vui lòng giữ cửa sổ này mở.', errorTitle: 'Không thể đọc hóa đơn này', errorBody: 'Ảnh hoặc kết nối mạng có thể gây ra lỗi. Ảnh gốc của bạn chưa bị thay đổi.', errorActions: 'BẠN CÓ THỂ LÀM GÌ', errorRetry: 'Thử quét lại', errorChoose: 'Chọn ảnh khác', errorNote: 'Chưa có món nào được thêm vào hóa đơn.' },
  en: { oversize: 'Image exceeds 12 MB. Please choose a smaller image.', busy: 'Receipt scan in progress. Please avoid selecting another image.', privacy: 'Your image is used to analyze the receipt. Review items before adding.', pickTitle: 'Choose a receipt photo', pickHint: 'Take a clear photo or choose one from your gallery', category: 'Receipt category', categoryHint: 'Suggested by AI · Change it now or later on your bill', processing: 'Reading your receipt. Please keep this window open.', errorTitle: "We couldn't read this receipt", errorBody: "The image or network may have caused a problem. Your original photo hasn't been changed.", errorActions: 'WHAT YOU CAN DO', errorRetry: 'Try scanning again', errorChoose: 'Choose another photo', errorNote: 'No items have been added to your bill.' },
  ru: { oversize: 'Изображение больше 12 МБ. Выберите файл меньшего размера.', busy: 'Чек обрабатывается. Не выбирайте другое изображение.', privacy: 'Фото используется для распознавания чека. Проверьте позиции перед добавлением.', pickTitle: 'Выберите фото чека', pickHint: 'Сделайте чёткое фото или выберите изображение из галереи', category: 'Категория чека', categoryHint: 'Предложено ИИ · Можно изменить сейчас или позже', processing: 'Распознаём чек. Не закрывайте это окно.', errorTitle: 'Не удалось прочитать чек', errorBody: 'Причиной могла стать фотография или сеть. Исходное фото не изменено.', errorActions: 'ЧТО МОЖНО СДЕЛАТЬ', errorRetry: 'Повторить сканирование', errorChoose: 'Выбрать другое фото', errorNote: 'Позиции ещё не добавлены в счёт.' },
  zh: { oversize: '图片超过 12 MB，请选择较小的图片。', busy: '正在识别收据，请勿重复选择图片。', privacy: '图片仅用于分析收据。添加前请核对商品。', pickTitle: '选择收据照片', pickHint: '拍摄清晰照片或从相册中选择', category: '收据分类', categoryHint: 'AI 推荐 · 现在或添加后都可修改', processing: '正在识别收据，请保持窗口打开。', errorTitle: '无法读取这张收据', errorBody: '可能是图片或网络问题。原始照片未被修改。', errorActions: '你可以这样做', errorRetry: '重新扫描', errorChoose: '选择其他照片', errorNote: '尚未向账单添加任何项目。' },
} as const;


interface DraftItem extends ScannedItem {
  key: number;
  include: boolean;
}


const LANG_OPTIONS: { id: ReceiptLangId; label: string; hintKey?: string }[] = [
  { id: 'auto', label: 'Auto', hintKey: 'autoHint' },
  { id: 'vi', label: RECEIPT_LANGUAGES.vi.label },
  { id: 'en', label: RECEIPT_LANGUAGES.en.label },
  { id: 'zh', label: RECEIPT_LANGUAGES.zh.label },
  { id: 'ru', label: RECEIPT_LANGUAGES.ru.label },
];

const CHARGE_COPY = {
  vi: { vat: 'VAT ghi trên hóa đơn', service: 'Phí dịch vụ ghi trên hóa đơn', included: 'Đã bao gồm trong giá', excluded: 'Tính riêng', unknown: 'Chưa rõ cách tính · không tự cộng', none: 'Không có', additionalVat: 'VAT cộng thêm', additionalService: 'Phí dịch vụ cộng thêm', rounding: 'Làm tròn trên hóa đơn', discount: 'Chiết khấu trên hóa đơn', infoOnly: 'Thông tin đối chiếu, không tự điều chỉnh giá món.', difference: 'Chênh lệch với tổng in trên hóa đơn', check: 'Kiểm tra món bị thiếu, khoản làm tròn hoặc chiết khấu trước khi thêm.', subset: 'Chỉ tính các món đã chọn.', conflict: 'Hóa đơn hoặc khoản chi đã có món với mức thuế/phí khác. Hãy dùng khoản chi mới hoặc kiểm tra mức thuế/phí hiện tại trước khi thêm.', acknowledge: 'Tôi đã kiểm tra và chấp nhận số tiền sẽ thêm khác tổng trên hóa đơn.' },
  en: { vat: 'Printed VAT', service: 'Printed service charge', included: 'Included in prices', excluded: 'Charged separately', unknown: 'Unclear · not added automatically', none: 'None', additionalVat: 'Additional VAT', additionalService: 'Additional service charge', rounding: 'Printed rounding adjustment', discount: 'Printed discount', infoOnly: 'For comparison only; item prices are not adjusted automatically.', difference: 'Difference from printed total', check: 'Check missing items, rounding or discounts before adding.', subset: 'Only selected items are included.', conflict: 'This bill or expense already contains items with different fees. Use a new expense/bill or review the existing fees before adding.', acknowledge: 'I reviewed and accept that the amount to add differs from the printed total.' },
  ru: { vat: 'НДС по чеку', service: 'Сервисный сбор по чеку', included: 'Включён в цену', excluded: 'Начисляется отдельно', unknown: 'Неясно · не начисляется автоматически', none: 'Нет', additionalVat: 'Дополнительный НДС', additionalService: 'Доп. сервисный сбор', rounding: 'Округление по чеку', discount: 'Скидка по чеку', infoOnly: 'Для сверки. Цены позиций автоматически не меняются.', difference: 'Разница с итогом чека', check: 'Проверьте пропущенные позиции, округление и скидки.', subset: 'Учтены только выбранные позиции.', conflict: 'В счёте или расходе уже есть позиции с другими сборами. Создайте новый счёт или расход либо проверьте текущие сборы.', acknowledge: 'Я проверил сумму и согласен с отличием от итога чека.' },
  zh: { vat: '收据所列增值税', service: '收据所列服务费', included: '已包含在价格中', excluded: '另行收取', unknown: '不明确 · 不自动加收', none: '无', additionalVat: '额外增值税', additionalService: '额外服务费', rounding: '收据舍入调整', discount: '收据折扣', infoOnly: '仅供核对，不自动修改商品价格。', difference: '与收据总额的差额', check: '添加前请核对遗漏商品、舍入和折扣。', subset: '仅计算所选商品。', conflict: '当前账单或支出已有不同税费的商品，请使用新账单或支出，或先核对现有税费。', acknowledge: '我已核对并接受添加金额与收据总额不同。' },
} as const;

function inferCurrencyFromScan(
  text: string,
  langCode?: string,
  currentDefault: CurrencyCode = 'VND' as CurrencyCode,
): CurrencyCode {
  const lower = text.toLowerCase();
  if (lower.includes('₫') || lower.includes('vnd') || lower.includes('đồng') || lower.includes('dong')) {
    return 'VND' as CurrencyCode;
  }
  if (lower.includes('₽') || lower.includes('rub') || lower.includes('руб') || lower.includes('ruble')) {
    return 'RUB' as CurrencyCode;
  }
  if (langCode === 'vi') return 'VND' as CurrencyCode;
  if (langCode === 'ru') return 'RUB' as CurrencyCode;
  return currentDefault;
}

export function ScanReceiptModal({ isOpen, onClose, expenseId }: ScanReceiptModalProps) {
  const { currentBill, addItem, addItemToExpense, updateCurrency, updateBillTitle, updateBillCategory, updateTax, updateTip, updateExpense } = useBillStore() as any;
  const { user } = useAuthStore();
  const { locale } = useLocale();

  const [stage, setStage] = useState<Stage>('pick');
  const [progress, setProgress] = useState({ label: '', value: 0 });
  const [preview, setPreview] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [detectedTotal, setDetectedTotal] = useState<number | null>(null);
  const [detectedVatRate, setDetectedVatRate] = useState<number | null>(null);
  const [detectedServiceRate, setDetectedServiceRate] = useState<number | null>(null);
  const [receiptCharges, setReceiptCharges] = useState<ReceiptChargeInfo | null>(null);
  const [acknowledgedReview, setAcknowledgedReview] = useState<string | null>(null);
  const [detectedCurrency, setDetectedCurrency] = useState<CurrencyCode>('VND' as CurrencyCode);
  const [detectedCategory, setDetectedCategory] = useState<BillCategory>('dining');
  const [customCategoryName, setCustomCategoryName] = useState<string>('');
  const [detectedTitle, setDetectedTitle] = useState<string>('');
  const [langId, setLangId] = useState<ReceiptLangId>('auto');
  const [usedLang, setUsedLang] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [editingKey, setEditingKey] = useState<number | null>(null);
  const [feesExpanded, setFeesExpanded] = useState(false);

  const lastFileRef = useRef<File | null>(null);
  const scanRequestId = useRef(0);
  const scanningRef = useRef(false);
  const confirmationRef = useRef(false);
  const sessionRef = useRef<{ accountId?: string; billId: string; expenseId?: string; openingId: number; currency: CurrencyCode } | null>(null);
  const previewRef = useRef<string | null>(null);
  const openingIdRef = useRef(0);
  const copy = SCAN_COPY[locale as keyof typeof SCAN_COPY] ?? SCAN_COPY.en;
  const chargeCopy = CHARGE_COPY[locale as keyof typeof CHARGE_COPY] ?? CHARGE_COPY.en;
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraPending, setCameraPending] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const cameraAttempt = useRef(0);
  const cameraCopy = ({
    vi: { choose: 'Chọn ảnh hoặc tệp', pending: 'Đang mở camera…', loading: 'Đang chờ hình ảnh…', failed: 'Không thể hiển thị camera. Hãy thử camera hệ thống hoặc chọn ảnh.', native: 'Camera hệ thống', cancel: 'Hủy' },
    en: { choose: 'Choose photo or file', pending: 'Opening camera…', loading: 'Waiting for camera image…', failed: 'Camera preview unavailable. Try the system camera or choose a photo.', native: 'System camera', cancel: 'Cancel' },
    ru: { choose: 'Выбрать фото или файл', pending: 'Открываем камеру…', loading: 'Ожидаем изображение…', failed: 'Не удалось показать камеру. Используйте системную камеру или выберите фото.', native: 'Системная камера', cancel: 'Отмена' },
    zh: { choose: '选择照片或文件', pending: '正在打开相机…', loading: '正在等待相机画面…', failed: '无法显示相机画面。请使用系统相机或选择照片。', native: '系统相机', cancel: '取消' },
  } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'];


  const formatProgressLabel = (label: string): string => {
    if (!label) return t('scanningReceipt', locale);
    if (label.includes('gửi ảnh') || label.includes('Sending image')) return t('sendingImageForAnalysis', locale);
    const secondsMatch = label.match(/(\d+)\s*giây/i) || label.match(/(\d+)\s*s/i);
    if (secondsMatch && (label.includes('chờ') || label.includes('wait') || label.includes('xử lý'))) {
      return t('scanningWaitingSeconds', locale, { seconds: secondsMatch[1] });
    }
    if (label.includes('trích xuất') || label.includes('Extracting')) return t('extractItems', locale);
    if (label.includes('Hoàn tất') || label.includes('Complete') || label.includes('Done')) return t('scanComplete', locale);
    if (label.includes('thử model') || label.includes('trying another') || label.includes('đang bận')) return t('geminiFallbackModel', locale);
    if (label.includes('bộ nhận dạng') || label.includes('Loading text recognition')) return t('loadingOcr', locale);
    if (label.includes('nén ảnh') || label.includes('chuẩn bị') || label.includes('Preparing')) return t('preparingImage', locale);
    if (label.includes('AI') || label.includes('phân tích') || label.includes('Analyzing') || label.includes('Groq')) return t('analyzeReceipt', locale);
    if (label.includes('đọc') || label.includes('quét') || label.includes('Reading') || label.includes('Scanning')) return t('scanningReceipt', locale);
    return label;
  };

  const closeCamera = useCallback(() => {
    cameraAttempt.current += 1;
    cameraStreamRef.current?.getTracks().forEach(track => track.stop());
    cameraStreamRef.current = null;
    setCameraOpen(false);
    setCameraPending(false);
    setCameraReady(false);
  }, []);

  const releasePreview = useCallback(() => {
    const url = previewRef.current;
    if (url) URL.revokeObjectURL(url);
    previewRef.current = null;
    setPreview(null);
  }, []);

  const invalidateSession = useCallback((resetConfirmation = true) => {
    scanRequestId.current += 1;
    scanningRef.current = false;
    if (resetConfirmation) confirmationRef.current = false;
    sessionRef.current = null;
    lastFileRef.current = null;
    closeCamera();
    setCameraFailed(false);
    releasePreview();
  }, [closeCamera, releasePreview]);

  const openCamera = async () => {
    const session = sessionRef.current;
    if (!session || !liveSessionIsCurrent(session) || cameraPending || cameraOpen) return;
    // Prefer the system camera on mobile devices.
    const prefersSystemCamera = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
      window.matchMedia?.('(hover: none) and (pointer: coarse)').matches;

    if (prefersSystemCamera || !navigator.mediaDevices?.getUserMedia) {
      setCameraFailed(false);
      cameraRef.current?.click();
      return;
    }
    const attempt = ++cameraAttempt.current;
    setCameraFailed(false);
    setCameraPending(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (cameraAttempt.current !== attempt || !liveSessionIsCurrent(session)) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      cameraStreamRef.current = stream;
      setCameraPending(false);
      setCameraOpen(true);
    } catch {
      if (cameraAttempt.current !== attempt || !liveSessionIsCurrent(session)) return;
      closeCamera();
      setCameraFailed(true);
    }
  };

  // The video exists only after cameraOpen commits. Attach to the mounted node,
  // not in a requestAnimationFrame that can run before React commits it.
  useEffect(() => {
    if (!cameraOpen) return;
    const video = videoRef.current;
    const stream = cameraStreamRef.current;
    if (!video || !stream) return;
    let active = true;
    const attempt = cameraAttempt.current;
    let timeout: ReturnType<typeof setTimeout>;
    const ready = () => {
      if (active && cameraAttempt.current === attempt && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        clearTimeout(timeout);
        setCameraReady(true);
      }
    };
    const fail = () => {
      if (!active || cameraAttempt.current !== attempt) return;
      closeCamera();
      setCameraFailed(true);
    };
    video.addEventListener('loadeddata', ready);
    video.addEventListener('playing', ready);
    video.addEventListener('error', fail);
    timeout = setTimeout(fail, 8000);
    // Defer the attachment until after this effect's setup; also safe under
    // React StrictMode's setup/cleanup cycle.
    void Promise.resolve().then(async () => {
      if (!active || cameraAttempt.current !== attempt) return;
      try {
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        ready();
      } catch {
        fail();
      }
    });
    return () => {
      active = false;
      clearTimeout(timeout);
      video.removeEventListener('loadeddata', ready);
      video.removeEventListener('playing', ready);
      video.removeEventListener('error', fail);
      try { video.srcObject = null; } catch { /* unsupported media element */ }
    };
  }, [cameraOpen, closeCamera]);

  const captureCamera = () => {
    const video = videoRef.current;
    const session = sessionRef.current;
    if (!session || !liveSessionIsCurrent(session) || !cameraReady || !video?.videoWidth || !video.videoHeight || video.readyState < 2) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Camera canvas unavailable');
      context.drawImage(video, 0, 0);
      closeCamera();
      const attempt = cameraAttempt.current;
      canvas.toBlob(blob => {
        if (cameraAttempt.current !== attempt || !liveSessionIsCurrent(session)) return;
        if (!blob) { setCameraFailed(true); return; }
        handleSelectFile(new File([blob], 'receipt-camera.jpg', { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.92);
    } catch {
      closeCamera();
      setCameraFailed(true);
    }
  };

  const liveSessionIsCurrent = (session: NonNullable<typeof sessionRef.current>) => {
    const liveBill = useBillStore.getState().currentBill;
    const liveAccountId = useAuthStore.getState().user?.id;
    return sessionRef.current === session &&
      session.openingId === openingIdRef.current &&
      session.accountId === liveAccountId &&
      liveBill?.id === session.billId &&
      liveBill?.currency === session.currency &&
      (session.expenseId === undefined || liveBill.expenses?.some(expense => expense.id === session.expenseId));
  };

  // Closing, unmounting, account/bill/expense changes invalidate callbacks immediately.
    const hasTargetExpense =
    expenseId === undefined ||
    Boolean(
      currentBill?.expenses?.some(
        (expense: { id: string }) => expense.id === expenseId
      )
    );

  // Invalidate OCR when the target account, bill,
  // expense or currency is no longer valid.
  useEffect(() => {
    if (!isOpen) {
      invalidateSession();
      return;
    }

    const liveBill = useBillStore.getState().currentBill;
    const liveAccountId = useAuthStore.getState().user?.id;

    const targetExists =
      expenseId === undefined ||
      Boolean(
        liveBill?.expenses?.some(
          expense => expense.id === expenseId
        )
      );

    const prior = sessionRef.current;

    const ownershipChanged =
      prior !== null &&
      (
        prior.accountId !== liveAccountId ||
        prior.billId !== liveBill?.id ||
        prior.expenseId !== expenseId ||
        prior.currency !== liveBill?.currency
      );

    if (ownershipChanged || !liveBill || !targetExists) {
      invalidateSession();
    }

    if (!sessionRef.current) {
      // Only create a session for an existing target.
      if (liveBill && targetExists) {
        openingIdRef.current += 1;

        sessionRef.current = {
          accountId: liveAccountId,
          billId: liveBill.id,
          expenseId,
          openingId: openingIdRef.current,
          currency: liveBill.currency,
        };
      }

      confirmationRef.current = false;

      setStage('pick');
      setProgress({ label: '', value: 0 });
      setEditingKey(null);
      setFeesExpanded(false);
      setDrafts([]);
      setDetectedTotal(null);
      setDetectedVatRate(null);
      setDetectedServiceRate(null);
      setReceiptCharges(null);
      setAcknowledgedReview(null);
      setDetectedTitle('');
      setDetectedCategory('dining');
      setCustomCategoryName('');
      setUsedLang(null);

      lastFileRef.current = null;

      setError('');
      setLangId('auto');
      setDetectedCurrency(
        liveBill?.currency ?? ('VND' as CurrencyCode)
      );
    }
  }, [
    isOpen,
    expenseId,
    currentBill?.id,
    currentBill?.currency,
    user?.id,
    hasTargetExpense,
    invalidateSession,
  ]);

  useEffect(() => () => {
    invalidateSession();
  }, [invalidateSession]);

  if (!currentBill) return null;

  const handleSelectFile = (file: File | undefined) => {
    if (!file || scanningRef.current) return;
    closeCamera();
    setCameraFailed(false);

    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    const hasSupportedExtension = SUPPORTED_IMAGE_EXTENSIONS.has(fileExtension ?? '');
    const hasSupportedType = !file.type || SUPPORTED_IMAGE_TYPES.has(file.type);
    if (!hasSupportedExtension && !SUPPORTED_IMAGE_TYPES.has(file.type)) {
      lastFileRef.current = null;
      setError(t('invalidImage', locale));
      setStage('error');
      return;
    }
    if (!hasSupportedType || file.size === 0) {
      lastFileRef.current = null;
      setError(t('invalidImage', locale));
      setStage('error');
      return;
    }
    if (file.size > MAX_RECEIPT_IMAGE_BYTES) {
      lastFileRef.current = null;
      setError(copy.oversize);
      setStage('error');
      return;
    }
    void handleScanFile(file);
  };

  const handleScanFile = async (fileToScan: File) => {
    if (scanningRef.current || !sessionRef.current) return;
    const session = sessionRef.current;
    if (!liveSessionIsCurrent(session)) return;
    scanningRef.current = true;
    const requestId = ++scanRequestId.current;
    lastFileRef.current = fileToScan;
    releasePreview();
    const nextPreview = URL.createObjectURL(fileToScan);
    previewRef.current = nextPreview;
    setPreview(nextPreview);
    setStage('scanning');
    setProgress({ label: t('preparingImage', locale), value: 0.02 });
    setUsedLang(null);
    setError('');

    try {
      const langs = resolveScanLangs(langId);
      const { result, lang } = await recognizeReceipt(
        fileToScan,
        langs,
        (label, value) => {
          if (scanRequestId.current === requestId && liveSessionIsCurrent(session)) {
            setProgress({ label, value: Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) });
          }
        },
        (recognition, language) =>
          (recognition.items?.length ??
            parseReceipt(
              {
                text: recognition.text,
                words: recognition.words,
                confidence: recognition.confidence,
              },
              language,
            ).items.length) * 10 + recognition.confidence / 10,
      );

      if (scanRequestId.current !== requestId || !liveSessionIsCurrent(session)) return;
      setUsedLang(lang.label);
      const parsed: ParsedReceipt = result.items
        ? {
            items: result.items,
            detectedTotal: result.detectedTotal ?? null,
            score: result.confidence,
          }
        : parseReceipt(
            { text: result.text, words: result.words, confidence: result.confidence },
            lang,
          );

      if (parsed.items.length === 0) {
        setError(t('noItemsFound', locale));
        setStage('error');
        return;
      }

      // Nhận diện danh mục gợi ý ban đầu
      const recognizedCategory = typeof result.category === 'string'
        ? result.category.toLowerCase().trim() : '';
      setDetectedCategory(CATEGORY_OPTIONS.some(option => option.key === recognizedCategory)
        ? (recognizedCategory as BillCategory) : 'dining');

      if (result.title) {
        setDetectedTitle(result.title);
      }

      const rawText = [
        result.text,
        result.title,
        ...parsed.items.map((item) => item.name),
      ].filter(Boolean).join(' ');
      const inferredLang = result.language || lang.id;
      const inferredCurr = inferCurrencyFromScan(rawText, inferredLang, session.currency);
      setDetectedCurrency(inferredCurr);

      setDrafts(
        parsed.items.map((item, index) => ({
          ...item,
          key: index,
          include: true,
        })),
      );
      setDetectedTotal(parsed.detectedTotal);
      setDetectedVatRate(result.vatRate ?? null);
      setDetectedServiceRate(result.serviceRate ?? null);
      setReceiptCharges(result.receiptCharges ?? null);
      setAcknowledgedReview(null);
      setStage('review');
      setEditingKey(null);
    } catch (err) {
      if (scanRequestId.current !== requestId || !liveSessionIsCurrent(session)) return;
      const errorMessage = err instanceof Error ? err.message : String(err);
      if (errorMessage.includes('DAILY_LIMIT_EXCEEDED')) {
        setError(t('ocrDailyLimitReached', locale));
      } else if (errorMessage.includes('CONCURRENT_REQUEST_BLOCKED')) {
        setError(t('ocrConcurrentRequestBlocked', locale));

      } else if (errorMessage === 'INVALID_IMAGE') {
        setError(t('invalidImage', locale));
      } else if (errorMessage === 'OCR_AUTH_REQUIRED') {
        setError(({ vi: 'Hãy đăng nhập bằng tài khoản đã xác minh để quét hóa đơn.', en: 'Sign in with a verified account to scan receipts.', ru: 'Войдите в подтверждённый аккаунт для сканирования.', zh: '请使用已验证的账户登录后扫描。' } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? 'Sign in to scan receipts.');
      } else if (errorMessage === 'GROQ_TIMEOUT') {
        setError(({ vi: 'Quét hóa đơn quá thời gian. Hãy thử lại sau ít phút.', en: 'Receipt scan timed out. Try again in a moment.', ru: 'Время распознавания истекло. Попробуйте позже.', zh: '识别超时，请稍后重试。' } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? 'Receipt scan timed out.');
      } else if (errorMessage === 'INVALID_AI_RESPONSE') {
        setError(({ vi: 'Kết quả AI không hợp lệ. Hãy thử ảnh rõ hơn hoặc nhập món thủ công.', en: 'The AI result is invalid. Try a clearer image or enter items manually.', ru: 'Некорректный результат ИИ. Выберите более чёткое фото или добавьте позиции вручную.', zh: 'AI 识别结果无效，请换一张清晰照片或手动添加商品。' } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? 'Invalid AI result.');
      } else if (errorMessage.includes('RATE_LIMIT_BUSY')) {
        setError(t('ocrRateLimitBusy', locale));
      } else {
        setError(t('readFailed', locale));
      }
      setStage('error');
    } finally {
      if (scanRequestId.current === requestId && liveSessionIsCurrent(session)) scanningRef.current = false;
    }
  };

  const patch = (key: number, changes: Partial<DraftItem>) =>
    setDrafts((previous) =>
      previous.map((draft) => (draft.key === key ? { ...draft, ...changes } : draft)),
    );

  const selected = drafts.filter(draft => draft.include);
  const validSelection = selected.length > 0 && selected.length <= MAX_ITEMS &&
    selected.every(draft => validItem(draft.name, draft.quantity, draft.price));
  const selectedTotal = selected.reduce(
    (sum, draft) => sum + draft.price * draft.quantity,
    0,
  );
  const selectedTotalWithFees = receiptReviewTotal(selectedTotal, detectedVatRate, detectedServiceRate);
  const target = expenseId === undefined ? currentBill : currentBill.expenses?.find((expense: { id: string }) => expense.id === expenseId);
  const feesCompatible = receiptFeesCompatible(target, detectedVatRate, detectedServiceRate);
  const validReview = validSelection && validRate(detectedVatRate ?? 0) &&
    validRate(detectedServiceRate ?? 0) && boundedNumber(selectedTotalWithFees, 0, MAX_AMOUNT);
  const difference = detectedTotal === null ? null : receiptTotalDiff(selectedTotalWithFees, detectedTotal, detectedCurrency);
  const allSelected = selected.length === drafts.length;
  const needsAcknowledgement = validReview && allSelected && difference !== null && difference !== 0;
  // Changing any price, selection, or fee invalidates an earlier acceptance.
  const reviewKey = JSON.stringify([drafts, detectedVatRate, detectedServiceRate, detectedCurrency, detectedTotal]);
  const canConfirm = validReview && feesCompatible && (!needsAcknowledgement || acknowledgedReview === reviewKey);

  const confirm = () => {
    const session = sessionRef.current;
    const liveBill = useBillStore.getState().currentBill;
    const liveAccountId = useAuthStore.getState().user?.id;
    if (!liveBill || confirmationRef.current || !session || !liveSessionIsCurrent(session) ||
      liveBill?.id !== session.billId || liveAccountId !== session.accountId ||
      (session.expenseId !== undefined && !liveBill.expenses?.some(expense => expense.id === session.expenseId)) ||
      isBillReadOnly(liveBill, liveAccountId)) return;
    const liveTarget = session.expenseId === undefined ? liveBill : liveBill.expenses?.find(expense => expense.id === session.expenseId);
    if (!canConfirm || !receiptFeesCompatible(liveTarget, detectedVatRate, detectedServiceRate)) return;
    confirmationRef.current = true;

    // 1. Cập nhật loại tiền tệ
    if (updateCurrency && (detectedCurrency === 'RUB' || detectedCurrency !== liveBill.currency)) {
      updateCurrency(detectedCurrency);
    }

    // 2. Use exactly the same category catalog as the bill screen.
    // Timeline scans update the specific expense, not the overall bill category.
    const targetExpenseId = session.expenseId;
    const finalCategory = (detectedCategory === 'other' && customCategoryName.trim())
      ? customCategoryName.trim().slice(0, 80) as BillCategory : detectedCategory;

    // 3. Tự cập nhật tiêu đề nếu bill hiện tại chưa có
    if (detectedTitle && !liveBill.title && updateBillTitle) {
      updateBillTitle(detectedTitle);
    }

    // 4. Only additive fees are stored. Explicit zero clears stale rates on
    // an empty target; a nonempty target was checked for matching fees above.
    const rateUpdates = { taxPercent: detectedVatRate ?? 0, tipPercent: detectedServiceRate ?? 0 };
    if (targetExpenseId) {
      // One expense update for category + fees; avoids modifying other legs.
      updateExpense(targetExpenseId, { ...rateUpdates, category: finalCategory });
    } else {
      if (updateBillCategory) updateBillCategory(finalCategory);
      if (rateUpdates.taxPercent !== undefined) updateTax(rateUpdates.taxPercent);
      if (rateUpdates.tipPercent !== undefined) updateTip(rateUpdates.tipPercent);
    }

    // 5. Thêm các món vào hóa đơn
    selected.forEach((draft) => {
      const item = {
        name: draft.name.trim(),
        price: draft.price,
        quantity: draft.quantity,
        assignedMemberIds: [],
      };
      if (targetExpenseId) addItemToExpense(targetExpenseId, item);
      else addItem(item);
    });
    invalidateSession(false);
    onClose();
  };

  const languagePicker = (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-ink-2">
        {t('receiptLanguage', locale)}
      </label>
      <select
        value={langId}
        onChange={(event) => setLangId(event.target.value as ReceiptLangId)}
        className="field py-2 text-sm"
        aria-label={t('receiptLanguage', locale)}
      >
        {LANG_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.id === 'auto' ? t('auto', locale) : option.label}
            {option.hintKey ? ` — ${t(option.hintKey, locale)}` : ''}
          </option>
        ))}
      </select>
    </div>
  );

  const ui = ({
    vi: { eyebrow: 'Từ hóa đơn đến chia tiền', subtitle: 'Quét một lần. Kiểm tra từng món', detected: 'Đã nhận diện hóa đơn', items: 'món được nhận diện', select: 'Chọn các món muốn thêm', retake: 'Quét lại', add: 'Thêm món còn thiếu', fees: 'Thuế & phí dịch vụ', confirm: 'Xác nhận món và phí', total: 'Tổng sẽ thêm', scanning: 'Đang phân tích hóa đơn bằng AI', read: 'Đang đọc hóa đơn của bạn', analyzing: 'Đang nhận diện món, số lượng và giá', working: 'Đang xử lý…', progress: 'ĐANG PHÂN TÍCH', keep: 'Hãy giữ màn hình mở', duration: 'OCR có thể mất đến 75 giây. Có thể thử lại khi quá thời gian.', detectedReceipt: 'Hóa đơn đã nhận diện' },
    en: { eyebrow: 'From receipt to split', subtitle: 'Scan once. Review every item', detected: 'Receipt detected', items: 'items recognized', select: 'Select items to include', retake: 'Retake', add: 'Add missing item', fees: 'Tax & service fees', confirm: 'Confirm items & fees', total: 'Total to apply', scanning: 'Analyzing receipt with AI', read: 'Reading your receipt', analyzing: 'Identifying items, quantities and prices', working: 'Working…', progress: 'ANALYSIS IN PROGRESS', keep: 'Keep this screen open', duration: 'OCR can take up to 75 seconds. Retry if it times out.', detectedReceipt: 'Receipt detected' },
    ru: { eyebrow: 'От чека к разделению счёта', subtitle: 'Сканируйте и проверьте каждую позицию', detected: 'Чек распознан', items: 'позиций распознано', select: 'Выберите нужные позиции', retake: 'Сканировать снова', add: 'Добавить позицию', fees: 'Налоги и сервисный сбор', confirm: 'Подтвердить позиции и сборы', total: 'Итого к добавлению', scanning: 'Анализ чека с ИИ', read: 'Читаем ваш чек', analyzing: 'Определяем позиции, количество и цены', working: 'Обработка…', progress: 'ИДЁТ АНАЛИЗ', keep: 'Не закрывайте экран', duration: 'Распознавание может занять до 75 секунд.', detectedReceipt: 'Чек распознан' },
    zh: { eyebrow: '从收据到分账', subtitle: '扫描一次，逐项核对', detected: '收据已识别', items: '项已识别', select: '选择要添加的项目', retake: '重新扫描', add: '添加遗漏项目', fees: '税费和服务费', confirm: '确认项目和费用', total: '将添加总额', scanning: 'AI 正在分析收据', read: '正在读取收据', analyzing: '正在识别项目、数量和价格', working: '处理中…', progress: '正在分析', keep: '请保持此页面打开', duration: 'OCR 最多可能需要 75 秒。', detectedReceipt: '收据已识别' },
  } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? {
    eyebrow: 'From receipt to split', subtitle: 'Scan once. Review every item', detected: 'Receipt detected', items: 'items recognized', select: 'Select items to include', retake: 'Retake', add: 'Add missing item', fees: 'Tax & service fees', confirm: 'Confirm items & fees', total: 'Total to apply', scanning: 'Analyzing receipt with AI', read: 'Reading your receipt', analyzing: 'Identifying items, quantities and prices', working: 'Working…', progress: 'ANALYSIS IN PROGRESS', keep: 'Keep this screen open', duration: 'OCR can take up to 75 seconds.', detectedReceipt: 'Receipt detected' };

  const pickButtons = (
    <div className="scan-figma-source-switch">
      <button
        type="button"
        onClick={() => void openCamera()}
        disabled={cameraPending}
        className="scan-figma-source-button"
      >
        <Camera className="w-4 h-4" />
        {({ vi: 'Chụp ảnh', en: 'Camera', ru: 'Камера', zh: '相机' } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? 'Camera'}
      </button>
      <button
        type="button"
        onClick={() => galleryRef.current?.click()}
        className="scan-figma-source-button scan-figma-desktop-source"
      >
        <ImagePlus className="w-4 h-4" />
        {({ vi: 'Thư viện ảnh', en: 'Photo library', ru: 'Медиатека', zh: '照片图库' } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? 'Photo library'}
      </button>
      <button type="button" onClick={() => fileRef.current?.click()} className="scan-figma-source-button scan-figma-desktop-source"><ImagePlus className="w-4 h-4" />{({ vi: 'Chọn tệp', en: 'Choose file', ru: 'Выбрать файл', zh: '选择文件' } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? 'Choose file'}</button>
      <button type="button" className="scan-figma-source-button scan-figma-mobile-source" onClick={() => galleryRef.current?.click()}><ImagePlus className="w-4 h-4" />{cameraCopy.choose}</button>
      {cameraPending && <div className="scan-figma-camera-status" role="status">{cameraCopy.pending} <button type="button" onClick={closeCamera}>{cameraCopy.cancel}</button></div>}
      {cameraFailed && <div className="scan-figma-camera-status" role="status"><p>{cameraCopy.failed}</p><button type="button" className="scan-figma-source-button" onClick={() => { closeCamera(); cameraRef.current?.click(); }}>{cameraCopy.native}</button></div>}
    </div>
  );

  const footer = stage === 'review' ? (
    <div className="scan-figma-footer">
      <div className="scan-figma-total"><span>{ui.total}</span><strong>{formatCurrency(selectedTotalWithFees, detectedCurrency)}</strong></div>
      {detectedTotal !== null && <p className="scan-figma-total-note">{t('receiptPrintedTotal', locale, { amount: formatCurrency(detectedTotal, detectedCurrency) })}</p>}
      {!allSelected && <p className="scan-figma-total-note">{chargeCopy.subset}</p>}
      {allSelected && difference !== null && difference !== 0 && <p className="scan-figma-total-note" role="status">{chargeCopy.difference}: {difference > 0 ? '+' : ''}{formatCurrency(difference, detectedCurrency)}. {chargeCopy.check}</p>}
      {needsAcknowledgement && <label className="scan-figma-total-note"><input type="checkbox" checked={acknowledgedReview === reviewKey} onChange={event => setAcknowledgedReview(event.target.checked ? reviewKey : null)} /> {chargeCopy.acknowledge}</label>}
      {!feesCompatible && <p className="scan-figma-total-note" role="status">{chargeCopy.conflict}</p>}
      {!validReview && <p className="scan-figma-total-note" role="status">{({ vi: 'Kiểm tra tên, số lượng, giá và thuế/phí của các món đã chọn.', en: 'Check the names, quantities, prices and fees of selected items.', ru: 'Проверьте названия, количество, цены и сборы выбранных позиций.', zh: '请检查所选商品的名称、数量、价格和费用。' } as const)[locale as 'vi' | 'en' | 'ru' | 'zh'] ?? 'Check selected items and fees.'}</p>}
      <button type="button" className="scan-figma-confirm" onClick={confirm} disabled={!canConfirm}>
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {ui.confirm}
      </button>
    </div>
  ) : undefined;

    return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        invalidateSession();
        onClose();
      }}
      title={t('scanTitle', locale)}
      footer={footer}
      maxWidth="scan-figma-modal max-w-xl"
    >
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          handleSelectFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          handleSelectFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => { handleSelectFile(event.target.files?.[0]); event.target.value = ''; }} />
      {cameraOpen && <div className="scan-figma-camera" role="dialog" aria-label={copy.pickTitle}>
        <div className="scan-figma-camera-stage">
          <video ref={videoRef} className="scan-figma-camera-video" autoPlay playsInline muted />
          {cameraReady ? <div className="scan-figma-camera-guide" aria-hidden="true" /> : <p className="scan-figma-camera-loading" role="status">{cameraCopy.loading}</p>}
        </div>
        <div className="scan-figma-camera-actions">
          <button type="button" className="scan-figma-source-button" onClick={closeCamera}>{cameraCopy.cancel}</button>
          <button type="button" className="scan-figma-confirm" onClick={captureCamera} disabled={!cameraReady}><Camera className="h-4 w-4" />{t('takePhoto', locale)}</button>
          <button type="button" className="scan-figma-source-button scan-figma-native-camera" onClick={() => { closeCamera(); cameraRef.current?.click(); }}>{cameraCopy.native}</button>
        </div>
      </div>}

      <div className="scan-figma-intro">
        <div className="scan-figma-intro-top"><h2>{ui.eyebrow}</h2><span className="scan-figma-ocr-badge">OCR</span></div>
        <p>{ui.subtitle}</p>
      </div>

      {/* STAGE 1: Chọn ảnh */}
      {stage === 'pick' && (
        <div className="scan-figma-pick">
          <div className="scan-figma-pick-center">
            <span className="scan-figma-pick-symbol" aria-hidden="true"><Camera className="h-7 w-7" /></span>
            <strong>{copy.pickTitle}</strong>
            <p>{copy.pickHint}</p>
            {pickButtons}
            <div className="scan-figma-pick-language">{languagePicker}</div>
          </div>
          <p className="scan-figma-pick-privacy">{copy.privacy}</p>
          <details className="scan-figma-pick-tips"><summary>{t('scanTipPhoto', locale)}</summary>
            <p>{t('scanTipPrivacy', locale)}</p>
          </details>
        </div>
      )}

      {/* Scanning screen — Figma Neo Blue 2.1 / Receipt Scan / Progress. */}
      {stage === 'scanning' && (
        <div className="scan-figma-scanning" role="status" aria-live="polite" aria-busy="true">
          <div className="scan-figma-receipt-stage">
            {preview ? <img src={preview} alt={t('scanTitle', locale)} className="scan-figma-receipt-image" />
              : <div className="scan-figma-receipt-placeholder"><Camera className="h-10 w-10" /></div>}
            <picture className="scan-figma-pip scan-figma-pip-scanning" aria-hidden="true">
              <img className="scan-figma-pip-light" src="/mascots/pip-scanning-light.png" alt="" decoding="async" />
              <img className="scan-figma-pip-dark" src="/mascots/pip-scanning-dark.png" alt="" decoding="async" />
            </picture>
            <div className="scan-figma-scanline" aria-hidden="true" />
          </div>
          <div className="scan-figma-reading">
            <Sparkles className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div><strong>{ui.read}</strong><p>{ui.analyzing}</p></div>
          </div>
          <div className="scan-figma-progress-block">
            <span className="scan-figma-overline">{ui.progress}</span>
            <div className="scan-figma-progress-title"><strong>{ui.scanning}</strong><small>{ui.working}</small></div>
            <div className="scan-figma-progress-track" role="progressbar" aria-label={t('scanningReceipt', locale)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.value * 100)}>
              <div style={{ width: `${Math.round(progress.value * 100)}%` }} />
            </div>
            <p className="scan-figma-progress-detail">{formatProgressLabel(progress.label)}</p>
            <p className="scan-figma-steps">Image upload → Recognition → Review</p>
          </div>
          <div className="scan-figma-keep"><strong>{ui.keep}</strong><p>{ui.duration}</p></div>
        </div>
      )}

      {/* Figma Neo Blue 2.1 / OCR Error & Retry (590:1642 / 590:1770). */}
      {stage === 'error' && (
        <section className="scan-figma-error" aria-labelledby="scan-error-heading">
          <div className="scan-figma-error-photo">
            {preview && lastFileRef.current ? (
              <img src={preview} alt={t('scanTitle', locale)} className="scan-figma-error-preview" />
            ) : (
              <div className="scan-figma-error-sample" aria-hidden="true">
                <div className="scan-figma-error-sample-paper">
                  <strong>RECEIPT</strong><small>EXAMPLE</small>
                  <div className="scan-figma-error-sample-rule" />
                  <span>Item <b>48.00</b></span><span>Item <b>18.00</b></span>
                  <span>Item <b>10.00</b></span><span>Item <b>10.00</b></span>
                  <div className="scan-figma-error-sample-rule" /><strong>TOTAL 86.00</strong>
                </div>
              </div>
            )}
            <picture className="scan-figma-pip scan-figma-pip-error" aria-hidden="true">
              <img className="scan-figma-pip-light" src="/mascots/pip-ocr-error-light.png" alt="" decoding="async" />
              <img className="scan-figma-pip-dark" src="/mascots/pip-ocr-error-dark.png" alt="" decoding="async" />
            </picture>
          </div>
          <div className="scan-figma-error-alert" role="alert">
            <div className="scan-figma-error-alert-top">
              <span className="scan-figma-error-alert-icon"><AlertCircle size={21} aria-hidden="true" /></span>
              <h3 id="scan-error-heading">{copy.errorTitle}</h3>
            </div>
            <p>{copy.errorBody}</p>
            {error && <p className="scan-figma-error-specific">{error}</p>}
          </div>
          <span className="scan-figma-error-actions-heading">{copy.errorActions}</span>
          <button type="button" className="scan-figma-error-retry"
            disabled={!lastFileRef.current || scanningRef.current}
            onClick={() => { const f = lastFileRef.current; if (f) void handleScanFile(f); }}>
            <RotateCcw size={18} aria-hidden="true" /> {copy.errorRetry}
          </button>
          <button type="button" className="scan-figma-error-another"
            onClick={() => {
              if (scanningRef.current) return;
              setError('');
              setDrafts([]);
              galleryRef.current?.click();
            }}>
            <Camera size={18} aria-hidden="true" /> {copy.errorChoose}
          </button>
          <p className="scan-figma-error-note">{copy.errorNote}</p>
        </section>
      )}

      {/* Receipt review — Figma Pilot / Scan Receipt / Light & Dark. */}
      {stage === 'review' && (
        <div className="scan-figma-review">
          {pickButtons}
          <section className="scan-figma-detected">
            <div className="scan-figma-merchant-mark" aria-hidden="true">{preview
              ? <img src={preview} alt="" className="scan-figma-merchant-thumbnail" />
              : (detectedTitle || 'OCR').slice(0, 12).toUpperCase()}</div>
            <div className="scan-figma-detected-copy">
              <span>{ui.detected}</span>
              <strong>{detectedTitle || ui.detectedReceipt}</strong>
              <small>{drafts.length} {ui.items} · {formatCurrency(detectedTotal ?? selectedTotal, detectedCurrency)}</small>
              <button type="button" onClick={() => setStage('pick')}>{ui.retake}</button>
            </div>
          </section>
          <div className="scan-figma-list-heading">
            <strong>{drafts.length} {ui.items}</strong>
            <span>{ui.select}</span>
          </div>
          <ul className="scan-figma-items">
            {drafts.map((draft) => (
              <li key={draft.key} className={`scan-figma-item ${draft.include ? '' : 'is-excluded'}`}>
                <div className="scan-figma-item-main">
                  <input type="checkbox" checked={draft.include} onChange={(event) => patch(draft.key, { include: event.target.checked })}
                    aria-label={t('selectedItem', locale, { name: draft.name })} />
                  <div className="scan-figma-item-copy">
                    <strong>{draft.name || t('itemName', locale)}</strong>
                    <small>{t('quantity', locale)} {draft.quantity} · {formatCurrency(draft.price, detectedCurrency)} / {t('unitPrice', locale)}</small>
                  </div>
                  <strong className="scan-figma-item-price">{formatCurrency(draft.price * draft.quantity, detectedCurrency)}</strong>
                  <button type="button" className="scan-figma-edit-button" aria-label={t('itemName', locale)}
                    aria-expanded={editingKey === draft.key} onClick={() => setEditingKey(editingKey === draft.key ? null : draft.key)}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {editingKey === draft.key && (
                  <div className="scan-figma-edit-fields">
                    <label>{t('itemName', locale)}<input type="text" value={draft.name} onChange={(event) => patch(draft.key, { name: event.target.value })} /></label>
                    <label>{t('unitPrice', locale)}<input type="number" min="0" step="any" value={draft.price} onChange={(event) => patch(draft.key, { price: Number(event.target.value) })} /></label>
                    <label>{t('quantity', locale)}<input type="number" min="0.0001" step="any" value={draft.quantity} onChange={(event) => patch(draft.key, { quantity: Number(event.target.value) })} /></label>
                    <button type="button" className="scan-figma-delete-line" onClick={() => setDrafts(previous => previous.filter(item => item.key !== draft.key))}>
                      <Trash2 className="h-4 w-4" /> {t('removeLine', locale)}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <button type="button" className="scan-figma-add-missing" onClick={() => {
            const key = Math.max(0, ...drafts.map(d => d.key)) + 1;
            setDrafts(previous => [...previous, { key, name: '', price: 0, quantity: 1, confidence: 100, include: true }]);
            setEditingKey(key);
          }}><Plus className="h-4 w-4" /> {ui.add}</button>
          <section className="scan-figma-category-box" aria-label={copy.category}>
            <div className="scan-figma-category-details">
              <div className="scan-figma-category-title"><Tag className="h-4 w-4" aria-hidden="true" /><strong>{copy.category}</strong></div>
              <p>{copy.categoryHint}</p>
            </div>
            <CategoryPickerTrigger
              value={detectedCategory === 'other' && customCategoryName.trim() ? customCategoryName.trim() : detectedCategory}
              onChange={(category) => {
                if (CATEGORY_OPTIONS.some(option => option.key === category)) {
                  setDetectedCategory(category as BillCategory);
                  setCustomCategoryName('');
                } else {
                  setDetectedCategory('other');
                  setCustomCategoryName(category);
                }
              }}
            />
          </section>
          <section className="scan-figma-fees">
            <div className="scan-figma-fees-top"><strong>{ui.fees}</strong><button type="button" onClick={() => setFeesExpanded(!feesExpanded)} aria-expanded={feesExpanded}>{locale === 'vi' ? 'Sửa' : locale === 'ru' ? 'Изменить' : locale === 'zh' ? '编辑' : 'Edit'} ›</button></div>
            {receiptCharges && <>
              <p>{chargeCopy.vat}{receiptCharges.vatRates.length ? ` ${receiptCharges.vatRates.map(rate => `${rate}%`).join(' / ')}` : ''} · {chargeCopy[receiptCharges.vatMode]}</p>
              <p>{chargeCopy.service}{receiptCharges.reportedServiceRate !== null ? ` ${receiptCharges.reportedServiceRate}%` : ''} · {chargeCopy[receiptCharges.serviceMode]}</p>
              {receiptCharges.roundingAdjustment !== null && receiptCharges.roundingAdjustment !== 0 && <p>{chargeCopy.rounding}: {receiptCharges.roundingAdjustment > 0 ? '+' : ''}{formatCurrency(receiptCharges.roundingAdjustment, detectedCurrency)}</p>}
              {receiptCharges.discountAmount !== null && receiptCharges.discountAmount > 0 && <p>{chargeCopy.discount}: {formatCurrency(receiptCharges.discountAmount, detectedCurrency)}</p>}
              {(receiptCharges.roundingAdjustment !== null && receiptCharges.roundingAdjustment !== 0 || receiptCharges.discountAmount !== null && receiptCharges.discountAmount > 0) && <p>{chargeCopy.infoOnly}</p>}
            </>}
            <p>{chargeCopy.additionalVat}: {detectedVatRate ?? 0}% · {chargeCopy.additionalService}: {detectedServiceRate ?? 0}%</p>
            {feesExpanded && (
              <div className="scan-figma-fee-fields">
                <label>{chargeCopy.additionalVat} %<input type="number" min="0" max="100" value={detectedVatRate ?? 0} onChange={event => setDetectedVatRate(Number(event.target.value))} /></label>
                <label>{chargeCopy.additionalService} %<input type="number" min="0" max="100" value={detectedServiceRate ?? 0} onChange={event => setDetectedServiceRate(Number(event.target.value))} /></label>
              </div>
            )}
            <p className="scan-figma-fees-hint">{copy.privacy}</p>
          </section>
          <details className="scan-figma-advanced"><summary>{t('currencyLabel', locale)} · {detectedCurrency} · {t('receiptLanguage', locale)}</summary>
            <div className="scan-figma-advanced-content">{languagePicker}
              {usedLang && <p>{t('usedLanguage', locale, { language: usedLang })}</p>}
            </div>
          </details>
        </div>
      )}
    </Modal>
  );
}
