import { NUMBER_TOKEN, normalizeOcrNoise, parseAmount, isPriceLike, isReasonablePrice, cleanItemName, stripLeadingOrdinal } from './receiptText';

// Đơn vị đi kèm số lượng (VD: "Хлеб 2шт", "米饭 2份", "Bia 2 lon")
const UNIT_SUFFIX_REGEX =
  /^(\d{1,3})\s*(?:шт\.?|порц\.?|л\.?|мл\.?|г\.?|кг\.?|份|听|瓶|杯|碗|盘|个|個|斤|两|phần|đĩa|dĩa|ly|cốc|chai|lon|suất|tô|bát|cái|chiếc|pc|pcs|oz|lb)?$/i;

// ---------------------------------------------------------------------------
// Bóc một dòng thành { name, quantity, price }
// ---------------------------------------------------------------------------

export interface LineParse {
  name: string;
  price: number;
  quantity: number;
}

function strictQtyMatch(qty: number, unit: number, total: number): boolean {
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) return false;
  const expected = qty * unit;
  const tol = Math.max(Math.abs(total) * 0.02, 0.02);
  return Math.abs(expected - total) <= tol;
}

function isPlausibleQtyRatio(unit: number, total: number, ratio: number): boolean {
  if (!(unit > 0) || !(total > 0)) return false;
  const q = Math.round(ratio);
  if (q < 2 || q > 48) return false;
  if (Math.abs(ratio - q) > 0.05) return false;
  if (unit < 1) return false;
  return strictQtyMatch(q, unit, total);
}

export function parseLineToItem(rawLine: string): LineParse | null {
  let working = stripLeadingOrdinal(normalizeOcrNoise(rawLine));
  if (!working) return null;

  // 1. Kiểm tra định dạng số lượng ở ĐẦU dòng: "2x Cheeseburger 11.98" hoặc "2 x Пельмени 640.00"
  let leadingQty: number | null = null;
  const leadingMatch = working.match(/^(?:(\d{1,2})\s*[xX×*@]|[xX×*@]\s*(\d{1,2}))\s+(.+)$/);
  if (leadingMatch) {
    leadingQty = Number(leadingMatch[1] ?? leadingMatch[2]);
    working = leadingMatch[3].trim();
  }

  // 2. Mẫu "<Tên món> <Số lượng> x <Đơn giá> <Thành tiền>" (VD: "Nước suối 2 x 10.000 20.000")
  const qtyTimesUnitAndTotal = working.match(
    /^(.+?)\s+(\d{1,3})\s*[xX×*@]\s*(\d+(?:[.,]\d+)*)\s+(\d+(?:[.,]\d+)*)\s*$/,
  );
  if (qtyTimesUnitAndTotal) {
    const name = cleanItemName(qtyTimesUnitAndTotal[1]);
    const quantity = Number(qtyTimesUnitAndTotal[2]);
    const unitPrice = parseAmount(qtyTimesUnitAndTotal[3]);
    if (name.length >= 2 && /\p{L}/u.test(name) && quantity >= 1 && isReasonablePrice(unitPrice)) {
      return { name, quantity, price: parseFloat(String(unitPrice)) };
    }
  }

  // 3. Mẫu trên hóa đơn Nga (VD: "Закусочный 120.00 * 1шт. = 120.00")
  const russianFormatMatch = working.match(/^(.+?)\s+(\d+(?:[.,]\d+)*)\s*\*\s*(\d+)\s*шт\.?\s*(?:=\s*[\d.,]+)?$/i);
  if (russianFormatMatch) {
    const name = cleanItemName(russianFormatMatch[1]);
    const unitPrice = parseAmount(russianFormatMatch[2]);
    const quantity = Number(russianFormatMatch[3]);
    if (name.length >= 2 && /\p{L}/u.test(name) && isReasonablePrice(unitPrice) && quantity >= 1) {
      return { name, quantity, price: parseFloat(String(unitPrice)) };
    }
  }

  // 4. Mẫu "<Tên món> <Đơn giá> x <Số lượng>" hoặc "<Tên món> <Số lượng> x <Đơn giá>" ở cuối dòng
  const tailTimesMatch = working.match(/^(.+?)\s+(\d+(?:[.,]\d+)*)\s*[xX×*@]\s*(\d+(?:[.,]\d+)*)\s*$/);
  if (tailTimesMatch) {
    const name = cleanItemName(tailTimesMatch[1]);
    const rawA = tailTimesMatch[2];
    const rawB = tailTimesMatch[3];
    const numA = parseAmount(rawA);
    const numB = parseAmount(rawB);

    if (name.length >= 2 && /\p{L}/u.test(name)) {
      if (isPriceLike(rawA) && !isPriceLike(rawB) && Number.isInteger(numB) && numB >= 1 && numB <= 99) {
        return { name, quantity: numB, price: parseFloat(String(numA)) };
      }
      if (Number.isInteger(numA) && numA >= 1 && numA <= 99 && isReasonablePrice(numB)) {
        return { name, quantity: numA, price: numB };
      }
    }
  }

  // 5. Tìm tất cả các cụm số có vị trí (index) trên dòng
  const tokenMatches = [...working.matchAll(NUMBER_TOKEN)];
  if (tokenMatches.length === 0) return null;

  const lastToken = tokenMatches[tokenMatches.length - 1];
  const textAfterLastNumber = working.slice(lastToken.index! + lastToken[0].length).trim();
  if (textAfterLastNumber.length > 0) return null;

  let name = '';
  let quantity = 1;
  let price = 0;

  if (leadingQty !== null) {
    name = cleanItemName(working.slice(0, lastToken.index!));
    const totalAmount = parseAmount(lastToken[0]);
    quantity = leadingQty;
    price = totalAmount / quantity;
  } else if (tokenMatches.length >= 3) {
    const mQty = tokenMatches[tokenMatches.length - 3];
    const mUnit = tokenMatches[tokenMatches.length - 2];
    const mTotal = tokenMatches[tokenMatches.length - 1];

    const q = parseAmount(mQty[0]);
    const u = parseAmount(mUnit[0]);
    const t = parseAmount(mTotal[0]);

    if (strictQtyMatch(q, u, t)) {
      name = cleanItemName(working.slice(0, mQty.index!));
      quantity = q;
      price = u;
    } else {
      name = cleanItemName(working.slice(0, mTotal.index!));
      price = t;
    }
  } else if (tokenMatches.length === 2) {
    const mFirst = tokenMatches[0];
    const mSecond = tokenMatches[1];
    const nFirst = parseAmount(mFirst[0]);
    const nSecond = parseAmount(mSecond[0]);
    const between = working.slice(mFirst.index! + mFirst[0].length, mSecond.index!).trim();

    const ratio = nFirst > 0 ? nSecond / nFirst : 0;

    if (between === '' && isPlausibleQtyRatio(nFirst, nSecond, ratio) && isPriceLike(mFirst[0])) {
      name = cleanItemName(working.slice(0, mFirst.index!));
      quantity = Math.round(ratio);
      price = nFirst;
    } else if (
      between === '' &&
      Number.isInteger(nFirst) &&
      nFirst >= 1 &&
      nFirst <= 99 &&
      !isPriceLike(mFirst[0]) &&
      nSecond >= nFirst
    ) {
      name = cleanItemName(working.slice(0, mFirst.index!));
      quantity = nFirst;
      price = nSecond / quantity;
    } else if (
      between !== '' &&
      UNIT_SUFFIX_REGEX.test(`${mFirst[0]}${between}`) &&
      Number.isInteger(nFirst) &&
      nFirst >= 1 &&
      nFirst <= 99
    ) {
      name = cleanItemName(working.slice(0, mFirst.index!));
      quantity = nFirst;
      price = nSecond / quantity;
    } else {
      name = cleanItemName(working.slice(0, mSecond.index!));
      price = nSecond;
    }
  } else {
    const onlyToken = tokenMatches[0];
    if (!isPriceLike(onlyToken[0])) return null;
    name = cleanItemName(working.slice(0, onlyToken.index!));
    price = parseAmount(onlyToken[0]);
  }

  if (name.length < 2 || !/\p{L}/u.test(name)) return null;
  if (!isReasonablePrice(price) || quantity < 1) return null;

  return {
    name,
    price,
    quantity,
  };
}
