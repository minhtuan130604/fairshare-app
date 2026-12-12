// Danh sách ngân hàng Việt Nam dùng trong ProfilePage.
export const POPULAR_BANKS = [
  { id: 'vcb', name: 'Vietcombank (Ngân hàng TMCP Ngoại thương Việt Nam)' },
  { id: 'mbbank', name: 'MB Bank (Ngân hàng TMCP Quân đội)' },
  { id: 'tcb', name: 'Techcombank (Ngân hàng TMCP Kỹ Thương Việt Nam)' },
  { id: 'bidv', name: 'BIDV (Ngân hàng TMCP Đầu tư và Phát triển Việt Nam)' },
  { id: 'vietinbank', name: 'VietinBank (Ngân hàng TMCP Công Thương Việt Nam)' },
  { id: 'acb', name: 'ACB (Ngân hàng TMCP Á Châu)' },
  { id: 'vpb', name: 'VPBank (Ngân hàng TMCP Việt Nam Thịnh Vượng)' },
  { id: 'tpb', name: 'TPBank (Ngân hàng TMCP Tiên Phong)' },
  { id: 'sacombank', name: 'Sacombank (Ngân hàng TMCP Sài Gòn Thương Tín)' },
  { id: 'agribank', name: 'Agribank (Ngân hàng Nông nghiệp và Phát triển Nông thôn VN)' },
];

// Danh sách ngân hàng Nga phổ biến dùng cho thanh toán СБП (RUB).
export const RUSSIA_BANKS = [
  { value: 'Сбербанк', label: 'Сбербанк (Sberbank)' },
  { value: 'Т-Банк', label: 'Т-Банк / Тинькофф (T-Bank / Tinkoff)' },
  { value: 'Альфа-Банк', label: 'Альфа-Банк (Alfa-Bank)' },
  { value: 'ВТБ', label: 'ВТБ (VTB)' },
  { value: 'Райффайзенбанк', label: 'Райффайзенбанк (Raiffeisenbank)' },
  { value: 'Газпромбанк', label: 'Газпромбанк (Gazprombank)' },
  { value: 'Совкомбанк', label: 'Совкомбанк (Sovcombank)' },
  { value: 'Росбанк', label: 'Росбанк (Rosbank)' },
  { value: 'Озон Банк', label: 'Озон Банк (Ozon Bank)' },
  { value: 'Яндекс Банк', label: 'Яндекс Банк (Yandex Bank)' },
  { value: 'МТС Банк', label: 'МТС Банк (MTS Bank)' },
  { value: 'Промсвязьбанк', label: 'Промсвязьбанк (PSB)' },
] as const;

const RUSSIA_BANK_CODE_TO_NAME: Record<string, string> = {
  sber: 'Сбербанк', sbank: 'Сбербанк', sberbank: 'Сбербанк',
  tbank: 'Т-Банк', tinkoff: 'Т-Банк', 't-bank': 'Т-Банк',
  alfa: 'Альфа-Банк', 'alfa-bank': 'Альфа-Банк', alfabank: 'Альфа-Банк',
  vtb: 'ВТБ', 'vtb bank': 'ВТБ', raiffeisen: 'Райффайзенбанк',
  raiffeisenbank: 'Райффайзенбанк', gazprom: 'Газпромбанк', gazprombank: 'Газпромбанк',
  sovcombank: 'Совкомбанк', rosbank: 'Росбанк', ozon: 'Озон Банк',
  'ozon bank': 'Озон Банк', yandex: 'Яндекс Банк', 'yandex bank': 'Яндекс Банк',
  mts: 'МТС Банк', 'mts bank': 'МТС Банк', psb: 'Промсвязьбанк', promsvyazbank: 'Промсвязьбанк',
};

export const russiaBankDisplayName = (bank?: string | null): string => {
  if (!bank) return '';
  const trimmed = bank.trim();
  const normalized = trimmed.toLowerCase();
  const legacy = RUSSIA_BANK_CODE_TO_NAME[normalized];
  if (legacy) return legacy;
  const known = RUSSIA_BANKS.find((item) => item.value.toLowerCase() === normalized);
  return known?.label || trimmed;
};
