import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { captureBillSession, useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { downloadBillSpreadsheet, exportBillToCsv, prepareBillSpreadsheet } from '../../utils/exportCsv';
import type { BillSession } from '../../types/bill';
import type { Locale } from '../../hooks/useLocale';

const copy = {
  vi: { preparing: 'Đang tạo Excel…', ready: 'File Excel đã sẵn sàng', save: 'Lưu / Chia sẻ Excel', hint: 'Trong menu chia sẻ, chọn Lưu vào Tệp.', fallback: 'Nếu không mở được menu lưu, hãy mở FairShare trong Safari rồi thử lại.', open: 'Mở / tải file Excel', error: 'Không thể xuất hoặc chia sẻ Excel. Vui lòng thử lại.' },
  en: { preparing: 'Preparing Excel…', ready: 'Excel file is ready', save: 'Save / share Excel', hint: 'Choose Save to Files in the share menu.', fallback: 'If saving is unavailable, open FairShare in Safari and retry.', open: 'Open / download Excel', error: 'Unable to export or share Excel. Please retry.' },
  ru: { preparing: 'Создание Excel…', ready: 'Файл Excel готов', save: 'Сохранить / поделиться Excel', hint: 'Выберите «Сохранить в Файлы» в меню.', fallback: 'Если сохранение недоступно, откройте FairShare в Safari и повторите попытку.', open: 'Открыть / скачать Excel', error: 'Не удалось экспортировать или отправить Excel. Повторите попытку.' },
  zh: { preparing: '正在生成 Excel…', ready: 'Excel 文件已就绪', save: '保存 / 分享 Excel', hint: '在分享菜单中选择“存储到文件”。', fallback: '如果无法保存，请在 Safari 中打开 FairShare 后重试。', open: '打开 / 下载 Excel', error: '无法导出或分享 Excel，请重试。' },
} as const;

type ExportScope = {
  bill: BillSession;
  owner?: string;
  session: number;
  locale: Locale;
};

type ExportLifetime = {
  scope: ExportScope;
  active: boolean;
  busy: boolean;
};

type Prepared = { file: File; scope: ExportScope };

export function SpreadsheetExportControl({
  bill, locale, children, className, disabled = false
}: {
  bill: BillSession;
  locale: Locale;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const owner = useAuthStore(state => state.user?.id);
  const session = captureBillSession();

  const scope = useMemo(
    () => ({ bill, owner, session, locale }),
    [bill, owner, session, locale]
  );

  const lifetime = useRef<ExportLifetime | null>(null);
  const [pendingScope, setPendingScope] = useState<ExportScope | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [failedScope, setFailedScope] = useState<ExportScope | null>(null);

  const pending = pendingScope === scope;
  const failed = failedScope === scope;
  const words = copy[locale];

  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  useLayoutEffect(() => {
    const attempt: ExportLifetime = {
      scope, active: true, busy: false
    };
    lifetime.current = attempt;
    return () => { attempt.active = false; };
  }, [scope]);

  const current = (
    attempt: ExportLifetime | null
  ): attempt is ExportLifetime =>
    !!attempt && attempt.active && attempt.scope === scope &&
    useBillStore.getState().currentBill === bill &&
    useAuthStore.getState().user?.id === owner &&
    captureBillSession() === session;

  const file = prepared?.scope === scope
    ? prepared.file : null;

  let shareable = false;

  try {
    shareable = !!file &&
      typeof navigator.share === 'function' &&
      (!navigator.canShare ||
        navigator.canShare({ files: [file] }));
  } catch { /* embedded browser fallback */ }

  async function prepare() {
    const attempt = lifetime.current;

    if (disabled || !current(attempt) || attempt.busy) return;

    attempt.busy = true;
    setPendingScope(scope);
    setFailedScope(null);
    setPrepared(null);

    try {
      if (!apple) {
        await exportBillToCsv(
          bill, locale, () => current(attempt)
        );
        return;
      }

      const result = await prepareBillSpreadsheet(bill, locale);

      if (current(attempt)) {
        setPrepared({ file: result, scope });
      }
    } catch {
      if (current(attempt)) setFailedScope(scope);
    } finally {
      attempt.busy = false;
      if (current(attempt)) setPendingScope(null);
    }
  }

  async function share() {
    const attempt = lifetime.current;

    if (disabled || !file || !shareable ||
        !current(attempt) || attempt.busy) return;

    attempt.busy = true;
    setFailedScope(null);

    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (current(attempt) &&
          (!(error instanceof DOMException) ||
            error.name !== 'AbortError')) {
        setFailedScope(scope);
      }
    } finally {
      attempt.busy = false;
    }
  }

  return <>
    <button type="button" className={className} disabled={disabled || pending} aria-busy={pending} onClick={() => void prepare()}>{pending ? words.preparing : children}</button>
    {file && !disabled && <div className="col-span-full min-w-0 space-y-2 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">{words.ready}</p>
      <p className="break-all text-xs text-ink-2">{file.name}</p>
      {shareable && <button type="button" className="fs-share-link-button w-full" onClick={() => void share()}>{words.save}</button>}
      <p className="text-xs text-ink-2">{shareable ? words.hint : words.fallback}</p>
      {!shareable && <button type="button" className="btn btn-secondary w-full" onClick={() => { if (current(lifetime.current)) downloadBillSpreadsheet(file); }}>{words.open}</button>}
    </div>}
    {failed && <p role="alert" className="col-span-full text-xs text-rose-500">{words.error}</p>}
  </>;
}
