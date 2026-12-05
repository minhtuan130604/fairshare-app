import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useLocale, t } from '../../hooks/useLocale';
import { Modal } from '../ui/Modal';

const ScanReceiptModal = lazy(() => import('../items/ScanReceiptModal').then(m => ({ default: m.ScanReceiptModal })));
const ShareModal = lazy(() => import('../summary/ShareModal').then(m => ({ default: m.ShareModal })));
const LuckyRouletteModal = lazy(() => import('../summary/LuckyRouletteModal').then(m => ({ default: m.LuckyRouletteModal })));

interface ModalProps { isOpen: boolean; onClose: () => void }

const LOAD_ERROR = {
  vi: 'Không thể tải chức năng. Hãy lưu công việc trước khi tải lại trang.',
  en: 'Unable to load this feature. Save your work before reloading the page.',
  ru: 'Не удалось загрузить функцию. Сохраните изменения перед обновлением страницы.',
  zh: '无法加载此功能。请先保存当前工作，再刷新页面。',
} as const;

// A failed optional chunk must not replace the entire bill workspace.
class OptionalModalBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function DeferredModal({ isOpen, onClose, children }: ModalProps & { children: ReactNode }) {
  const { locale } = useLocale();
  const [hasOpened, setHasOpened] = useState(false);
  useEffect(() => { if (isOpen) setHasOpened(true); }, [isOpen]);
  // After first open, preserve the original mounted lifecycle, including close/reset
  // effects and roulette state. Do not mount any unopened modal or fetch its chunk.
  if (!isOpen && !hasOpened) return null;
  const fallback = (failed: boolean) => <Modal isOpen={isOpen} onClose={onClose} title={t('loading', locale)}>
    <p role={failed ? 'alert' : 'status'}>{failed ? LOAD_ERROR[locale] : t('loading', locale)}</p>
  </Modal>;
  return <OptionalModalBoundary fallback={fallback(true)}>
    <Suspense fallback={fallback(false)}>{children}</Suspense>
  </OptionalModalBoundary>;
}

export function DeferredScanReceiptModal(props: ModalProps & { expenseId?: string }) {
  return <DeferredModal {...props}><ScanReceiptModal {...props} /></DeferredModal>;
}
export function DeferredShareModal(props: ModalProps) {
  return <DeferredModal {...props}><ShareModal {...props} /></DeferredModal>;
}
export function DeferredLuckyRouletteModal(props: ModalProps) {
  return <DeferredModal {...props}><LuckyRouletteModal {...props} /></DeferredModal>;
}
