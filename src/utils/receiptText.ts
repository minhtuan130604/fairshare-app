export const NUMBER_TOKEN = /\d+(?:[.,]\d+)*/g;

// ---------------------------------------------------------------------------
// Làm sạch lỗi OCR trên từng dòng trước khi phân tích
// ---------------------------------------------------------------------------

export function normalizeOcrNoise(raw: string): string {
  let s = raw
    .replace(/\u00A0/g, ' ')
    // Sửa lỗi OCR đọc nhầm chữ O/o thành số 0 trong cụm hàng nghìn (VD: "350.00O", "25.OO0")
    .replace(/(\d)[.,]([0O]{3})\b/gi, (_, d1, zeros) => `${d1}.${zeros.replace(/o/gi, '0')}`)
    // Nối lại khoảng trắng bị đứt ở dấu chấm/phẩy phân cách hàng nghìn (VD: "350. 000" -> "350.000")
    .replace(/(\d)[.,]\s+(\d{3})\b/g, '$1.$2')
    // Tách ký hiệu tiền tệ dính vào cuối số (VD: "350.000đ", "40.00₽", "$11.98")
    .replace(/(\d)\s*(?:đ|đồng|vnd|vnđ|₫|руб\.?|₽|р\.|¥|￥|元|块)(?=\s|$)/giu, '$1')
    .replace(/(?:[$€₽¥￥₫])\s*(\d)/g, '$1')
    .replace(/[|_~`“”"‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Nối số tiền phân cách hàng nghìn bằng khoảng trắng (VD: "720 000" -> "720.000")
  // Do not merge adjacent amounts (e.g. '50.000 100.000') into one number.
  // The first group must not be the fractional/thousands suffix of a previous number.
  s = s.replace(/(?<![\d.,])(\d{1,3})\s+(\d{3})\s+(\d{3})(?![\d.,])/g, '$1.$2.$3');
  s = s.replace(/(?<![\d.,])(\d{1,3})\s+(\d{3})(?![\d.,])/g, '$1.$2');

  return s;
}

// ---------------------------------------------------------------------------
// Đọc số tiền
// ---------------------------------------------------------------------------

/** Đọc một chuỗi số kiểu "1.250.000", "1,250,000", "12.50", "3,99" thành số. */
export function parseAmount(token: string): number {
  const cleaned = token.replace(/[\s_]/g, '');
  if (!cleaned || !/\d/.test(cleaned)) return NaN;

  // Nếu có cả dấu chấm lẫn dấu phẩy (VD: 1,250,000.50 hoặc 1.250.000,50)
  if (cleaned.includes('.') && cleaned.includes(',')) {
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    if (lastDot > lastComma) {
      return parseFloat(cleaned.replace(/,/g, ''));
    }
    return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
  }

  const lastSep = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
  if (lastSep === -1) return parseFloat(cleaned);

  const decimals = cleaned.length - lastSep - 1;
  const hasMultipleSeps = (cleaned.match(/[.,]/g) ?? []).length > 1;

  // 1-2 chữ số sau dấu cuối và chỉ có một dấu => số thập phân (12.50, 3,99)
  if (!hasMultipleSeps && decimals > 0 && decimals <= 2) {
    return parseFloat(cleaned.replace(',', '.'));
  }
  // 3 chữ số sau dấu hoặc có nhiều dấu phân cách => phân cách hàng nghìn (350.000, 1,250,000)
  return parseFloat(cleaned.replace(/[.,]/g, ''));
}

export function isPriceLike(token: string): boolean {
  if (!/^\d[\d.,]*$/.test(token)) return false;
  if (/[.,]/.test(token)) return true;
  return Number(token) >= 500;
}

export function isReasonablePrice(n: number): boolean {
  return Number.isFinite(n) && n > 0 && n <= 100_000_000;
}

// ---------------------------------------------------------------------------
// Làm sạch tên món (Sau khi đã cắt bỏ phần số lượng & giá tiền)
// ---------------------------------------------------------------------------

export function cleanItemName(rawName: string): string {
  return rawName
    // Xóa hậu tố số lượng + đơn vị ở cuối tên món (VD: "Хлеб 2шт" -> "Хлеб", "米饭 2份" -> "米饭")
    .replace(/\s+\d{1,3}\s*(?:шт\.?|порц\.?|份|听|瓶|杯|碗|盘|个|個)\s*$/iu, '')
    // Xóa ký tự đặc biệt rác ở đầu và cuối tên
    .replace(/^[^\p{L}\p{N}]+/gu, '')
    .replace(/[^\p{L}\p{N})]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripLeadingOrdinal(line: string): string {
  return line.replace(/^\s*\d{1,2}\s*[.)]\s+/, '').trim();
}
