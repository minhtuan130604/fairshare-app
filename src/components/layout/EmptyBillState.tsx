import { PenLine, ScanLine } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';

const EMPTY_BILL_COPY = {
  vi: { title: 'Bắt đầu với hóa đơn của bạn', description: 'Quét ảnh để AI nhận diện món ăn, hoặc nhập thủ công nếu bạn muốn kiểm soát từng dòng.', scan: 'Quét ảnh hóa đơn AI', manual: 'Nhập thủ công' },
  en: { title: 'Start with your bill', description: 'Scan a receipt for AI extraction, or add items manually to review line by line.', scan: 'Scan receipt with AI', manual: 'Manual entry' },
  ru: { title: 'Начните с вашего счёта', description: 'Сфотографируйте чек для ИИ-распознавания или добавьте позиции вручную.', scan: 'Сканировать чек ИИ', manual: 'Ввести вручную' },
  zh: { title: '开始处理您的账单', description: '拍照让 AI 自动提取菜品，也可手动逐条输入。', scan: 'AI 扫描小票', manual: '手动输入' },
} as const;

interface EmptyBillStateProps {
  onScan: () => void;
  onSelectItemsTab?: () => void;
}

const MOBILE_NAV_QUERY = '(max-width: 1023px)';

export function EmptyBillState({ onScan, onSelectItemsTab }: EmptyBillStateProps) {
  const { locale } = useLocale();
  const copy = EMPTY_BILL_COPY[locale];

  const getVisibleManualForm = () => {
    const forms = document.querySelectorAll<HTMLElement>('#manual-entry');
    return Array.from(forms).find((form) => form.offsetParent !== null) ?? forms[0];
  };

  const scrollToManualFormAndFocus = () => {
    const form = getVisibleManualForm();
    form?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const input = form?.querySelector<HTMLInputElement>('input[placeholder*="name" i]')
      ?? form?.querySelector<HTMLInputElement>('input[type="text"]');
    input?.focus({ preventScroll: true });
  };

  const handleManualEntry = () => {
    if (window.matchMedia(MOBILE_NAV_QUERY).matches) {
      onSelectItemsTab?.();
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(scrollToManualFormAndFocus);
      });
      return;
    }

    scrollToManualFormAndFocus();
  };

  return (
    <section className="rounded-2xl border border-line bg-surface px-4 py-5 text-center sm:px-5 sm:py-6">
      <div className="mx-auto flex h-11 w-11 -rotate-3 items-center justify-center rounded-2xl border border-accent/15 bg-accent-soft text-accent">
        <ScanLine aria-hidden="true" className="h-5 w-5" />
      </div>
      <h2 className="mt-3 text-base font-bold tracking-tight text-ink">{copy.title}</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-ink-2">{copy.description}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={onScan} className="btn btn-primary min-h-11 w-full rounded-xl text-sm sm:w-auto"><ScanLine aria-hidden="true" className="h-4 w-4 shrink-0" />{copy.scan}</button>
        <button type="button" onClick={handleManualEntry} className="btn btn-secondary min-h-11 w-full rounded-xl text-sm sm:w-auto"><PenLine aria-hidden="true" className="h-4 w-4 shrink-0" />{copy.manual}</button>
      </div>
    </section>
  );
}
