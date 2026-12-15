
import type { ReceiptLang } from './ocrLanguages';
import { NUMBER_TOKEN, normalizeOcrNoise, parseAmount, isReasonablePrice, cleanItemName, stripLeadingOrdinal } from './receiptText';
import { wordsToLines, type OcrWord } from './receiptLayout';
import { parseLineToItem, type LineParse } from './receiptLineParser';
export { parseAmount } from './receiptText';
export type { OcrWord } from './receiptLayout';

export interface ScannedItem {
  name: string;
  price: number; // đơn giá
  quantity: number;
  confidence: number; // 0-100: độ tin cậy từ OCR
}

export interface ParsedReceipt {
  items: ScannedItem[];
  detectedTotal: number | null; // tổng tiền in trên hóa đơn (nếu đọc được)
  /** Điểm tin cậy trung bình của lần quét, dùng để xếp hạng khi quét nhiều ngôn ngữ */
  score: number;
}

// ---------------------------------------------------------------------------
// Từ khóa đa ngôn ngữ (Hỗ trợ cả chữ Hán không có dấu cách)
// ---------------------------------------------------------------------------

function tokenize(line: string): string[] {
  return line.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function isCJK(str: string): boolean {
  return /[\p{Script=Han}]/u.test(str);
}

function containsAny(haystack: string, words: string[]): boolean {
  const lower = haystack.toLowerCase();
  const tokens = tokenize(lower);
  const tokenSet = new Set(tokens);

  return words.some((w) => {
    const kw = w.toLowerCase();
    // Chữ Hán hoặc cụm nhiều từ: kiểm tra chuỗi con trực tiếp
    if (kw.includes(' ') || isCJK(kw)) {
      return lower.includes(kw);
    }
    // Từ đơn tiếng Việt/Anh/Nga: khớp nguyên từ để tránh "Cashew" ~ "cash", "Чай" ~ "чай"
    return tokenSet.has(kw);
  });
}

function isTotalLine(line: string, lang: ReceiptLang): boolean {
  if (!containsAny(line, lang.totalWords)) return false;
  if (containsAny(line, lang.subtotalWords)) return false;
  return true;
}

function isSkipLine(line: string, lang: ReceiptLang): boolean {
  // Bỏ qua các dòng chứa ngày tháng (18/10/2026, 18.10.2026, 29.07.2025)
  if (/\b\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}\b/.test(line) || /\b\d{4}-\d{1,2}-\d{1,2}\b/.test(line)) {
    return true;
  }
  // Bỏ qua dòng có phần trăm thuế/chiết khấu (VD: "VAT 8%", "Sales Tax 8%")
  if (/\b\d+(?:[.,]\d+)?\s*%/.test(line)) {
    return true;
  }
  // Bỏ qua dòng có SĐT (9-11 chữ số liền nhau bắt đầu bằng 0 hoặc +)
  if (/(?:\+\d{1,3}[\s-]?)?\b0\d{8,10}\b/.test(line)) {
    return true;
  }
  return containsAny(line, lang.skipWords);
}

// ---------------------------------------------------------------------------
// Hàm chính: parseReceipt & parseReceiptText (Cộng dồn món trùng tên)
// ---------------------------------------------------------------------------

export function parseReceipt(
  source: { text?: string; words?: OcrWord[]; confidence?: number },
  lang: ReceiptLang,
): ParsedReceipt {
  let lines: string[] = [];
  let confByLine: number[] = [];

  if (source.words && source.words.length > 0) {
    const positioned = wordsToLines(source.words);
    lines = positioned.map((l) => l.text);
    confByLine = positioned.map((l) => l.confidence);
  } else if (source.text) {
    lines = source.text.split(/\r?\n/);
    confByLine = lines.map(() => source.confidence ?? 0);
  } else {
    return { items: [], detectedTotal: null, score: source.confidence ?? 0 };
  }

  const items: ScannedItem[] = [];
  let detectedTotal: number | null = null;
  let pendingNameLine: string | null = null;

  // Hàm phụ: Cộng dồn số lượng nếu món đã xuất hiện trước đó (VD: 2 dòng Закусочный giống hệt nhau)
  const addOrMergeItem = (parsed: LineParse, conf: number) => {
    const existing = items.find(
      (it) =>
        it.name.toLowerCase() === parsed.name.toLowerCase() &&
        Math.abs(it.price - parsed.price) < 0.01,
    );
    if (existing) {
      existing.quantity = Math.round((existing.quantity + parsed.quantity) * 100) / 100;
    } else {
      items.push({
        ...parsed,
        confidence: Math.round(conf),
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = normalizeOcrNoise(lines[i]);
    if (line.length < 2) continue;

    // 1. Kiểm tra dòng TỔNG TIỀN
    if (isTotalLine(line, lang)) {
      const rawTokens = line.match(NUMBER_TOKEN) ?? [];
      const numbers = rawTokens.map(parseAmount).filter((n) => Number.isFinite(n) && n > 0);
      const candidates = numbers.filter((n) => isReasonablePrice(n) && !(n >= 1900 && n <= 2100));
      if (candidates.length > 0) {
        detectedTotal = Math.max(detectedTotal ?? 0, ...candidates);
      }
      pendingNameLine = null;
      continue;
    }

    // 2. Bỏ qua các dòng tiêu đề, địa chỉ, thuế, thanh toán...
    if (isSkipLine(line, lang)) {
      pendingNameLine = null;
      continue;
    }

    const rawTokens = line.match(NUMBER_TOKEN) ?? [];
    const numbers = rawTokens.map(parseAmount).filter((n) => Number.isFinite(n) && n > 0);

    // 3. Xử lý hóa đơn 2 dòng (Tên món nằm ở dòng trên, giá tiền nằm ở dòng dưới)
    if (numbers.length === 0) {
      const cleaned = cleanItemName(stripLeadingOrdinal(line));
      if (cleaned.length >= 2 && /\p{L}/u.test(cleaned)) {
        pendingNameLine = cleaned;
      }
      continue;
    }

    if (pendingNameLine && !/\p{L}{2,}/u.test(line.replace(/[xX×*]/g, ''))) {
      const combinedLine = `${pendingNameLine}   ${line}`;
      const combinedParsed = parseLineToItem(combinedLine);
      if (combinedParsed) {
        addOrMergeItem(combinedParsed, confByLine[i] ?? source.confidence ?? 0);
        pendingNameLine = null;
        continue;
      }
    }

    pendingNameLine = null;

    if (rawTokens.length === 1 && !/[.,]/.test(rawTokens[0]) && numbers[0] < 1000) continue;

    // 4. Phân tích dòng món ăn
    const parsed = parseLineToItem(line);
    if (!parsed) continue;

    addOrMergeItem(parsed, confByLine[i] ?? source.confidence ?? 0);
  }

  return { items, detectedTotal, score: Math.round(source.confidence ?? 0) };
}

export function parseReceiptText(text: string): ParsedReceipt {
  const fakeLang: ReceiptLang = {
    id: 'vi',
    label: 'Tiếng Việt',
    totalWords: [
      'tổng cộng', 'tong cong', 'tổng tiền', 'tong tien', 'total',
      'phải trả', 'phai tra', 'thành tiền', 'thanh tien', 'tổng thanh toán', 'итого', 'итог',
    ],
    subtotalWords: ['tạm', 'tam tinh', 'sub', 'subtotal'],
    skipWords: [
      'tổng', 'tong', 'total', 'subtotal', 'tạm tính', 'tam tinh', 'thành tiền cộng',
      'thuế', 'thue', 'vat', 'tax', 'ндс',
      'giảm', 'giam', 'discount', 'khuyến mãi', 'khuyen mai', 'voucher',
      'tiền mặt', 'tien mat', 'cash', 'наличные', 'сдача', 'thối', 'thoi lai', 'change',
      'thanh toán', 'thanh toan', 'payment', 'visa', 'master', 'qr', 'безналичными',
      'phí dịch vụ', 'phi dich vu', 'service', 'tip',
      'sđt', 'sdt', 'tel', 'hotline', 'điện thoại', 'dien thoai', 'địa chỉ', 'dia chi', 'тел',
      'ngày', 'ngay', 'date', 'giờ', 'time', 'hóa đơn', 'hoa don', 'invoice', 'receipt', 'чек',
      'bàn', 'ban so', 'table', 'thu ngân', 'thu ngan', 'cashier', 'nhân viên', 'mã số thuế', 'mst', 'кассир',
      'cảm ơn', 'cam on', 'thank', 'wifi', 'password', 'www', 'http', 'спасибо',
      'nhà hàng', 'nha hang', 'quán', 'quan', 'chi nhánh', 'chi nhanh', 'автокафе',
    ],
  };
  return parseReceipt({ text }, fakeLang);
}