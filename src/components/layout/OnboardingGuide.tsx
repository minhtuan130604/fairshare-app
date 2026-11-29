import { useId, useRef, useState } from 'react';
import { BookOpen, ChevronDown, CircleCheck, ScanLine, UsersRound, X } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';

const STORAGE_KEY = 'fairshare_onboarding_dismissed';

const ONBOARDING_COPY = {
  vi: {
    guide: 'Hướng dẫn', title: 'Chia hóa đơn trong 3 bước', hide: 'Ẩn hướng dẫn',
    steps: [
      { title: 'Chụp/quét hóa đơn', description: 'Chụp hoặc tải ảnh hóa đơn để thêm các món.' },
      { title: 'Chọn người chia', description: 'Thêm thành viên và chọn ai dùng từng món.' },
      { title: 'Kiểm tra và thanh toán', description: 'Kiểm tra phần chia và thông tin chuyển khoản.' },
    ],
  },
  en: {
    guide: 'Guide', title: 'Split a bill in 3 steps', hide: 'Hide guide',
    steps: [
      { title: 'Capture/scan a receipt', description: 'Take or upload a receipt photo to add items.' },
      { title: 'Choose who shares', description: 'Add members and choose who shares each item.' },
      { title: 'Review and pay', description: 'Review each share and the transfer details.' },
    ],
  },
  ru: {
    guide: 'Инструкция', title: 'Разделите счёт за 3 шага', hide: 'Скрыть инструкцию',
    steps: [
      { title: 'Сфотографируйте чек', description: 'Сделайте или загрузите фото чека, чтобы добавить позиции.' },
      { title: 'Выберите участников', description: 'Добавьте участников и укажите, кто делит каждую позицию.' },
      { title: 'Проверьте и оплатите', description: 'Проверьте долю каждого и реквизиты для перевода.' },
    ],
  },
  zh: {
    guide: '使用指南', title: '三步轻松分摊账单', hide: '隐藏指南',
    steps: [
      { title: '拍摄或扫描小票', description: '拍摄或上传小票照片，添加消费项目。' },
      { title: '选择分摊成员', description: '添加成员，并选择每项消费的分摊人。' },
      { title: '核对并付款', description: '核对每人的分摊金额和转账信息。' },
    ],
  },
} as const;

const steps = [ScanLine, UsersRound, CircleCheck];

export function OnboardingGuide() {
  const { locale } = useLocale();
  const copy = ONBOARDING_COPY[locale];
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isVisible, setIsVisible] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) !== 'true';
    } catch {
      return true;
    }
  });
  const [isExpanded, setIsExpanded] = useState(true);
  const isOpen = isVisible && isExpanded;

  const toggle = () => {
    if (isVisible) {
      setIsExpanded(!isExpanded);
      return;
    }
    setIsVisible(true);
    setIsExpanded(true);
    try {
      localStorage.setItem(STORAGE_KEY, 'false');
    } catch {
      // The guide remains usable when storage is unavailable.
    }
  };

  const dismiss = () => {
    triggerRef.current?.focus();
    setIsVisible(false);
    try {
      localStorage.setItem(STORAGE_KEY, 'true');
    } catch {
      // Storage can be unavailable in private browsing contexts.
    }
  };

  return (
    <section className={isVisible ? 'min-w-0 rounded-2xl border border-accent/30 bg-surface shadow-sm' : 'flex justify-end'}>
      <div className={`flex min-w-0 items-center ${isVisible ? 'gap-1 p-2 sm:p-3' : ''}`}>
        <h2 className="min-w-0 flex-1">
          <button
            ref={triggerRef}
            type="button"
            onClick={toggle}
            aria-expanded={isOpen}
            aria-controls={panelId}
            className={`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface-2 ${isVisible ? 'text-ink' : 'border border-line bg-surface text-accent'}`}
          >
            <BookOpen aria-hidden="true" className="h-5 w-5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 break-words text-sm font-semibold sm:text-base">
              {isVisible ? copy.title : copy.guide}
            </span>
            <ChevronDown aria-hidden="true" className={`h-5 w-5 shrink-0 text-accent transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </h2>
        {isOpen && (
          <button
            type="button"
            onClick={dismiss}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
            aria-label={copy.hide}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
      <div id={panelId} hidden={!isOpen}>
        <ol className="grid min-w-0 grid-cols-1 gap-3 px-3 pb-3 sm:px-5 sm:pb-5 lg:grid-cols-3 lg:gap-4">
          {steps.map((Icon, index) => (
            <li key={index} className="flex min-w-0 items-start gap-3 rounded-xl border border-line bg-surface-2 p-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Icon aria-hidden="true" className="h-5 w-5" />
              </span>
              <div className="min-w-0 break-words">
                <h3 className="text-sm font-semibold leading-6 text-ink">
                  <span className="mr-1.5 text-accent">{index + 1}.</span>
                  {copy.steps[index].title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-2">{copy.steps[index].description}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
