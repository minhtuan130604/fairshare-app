import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';

export type InputAppearance = 'default' | 'filled';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  appearance?: InputAppearance;
  label?: ReactNode;
  helperText?: ReactNode;
  errorMessage?: ReactNode;
  leadingContent?: ReactNode;
  trailingContent?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    appearance = 'default',
    label,
    helperText,
    errorMessage,
    leadingContent,
    trailingContent,
    id: providedId,
    className = '',
    disabled = false,
    'aria-describedby': describedBy,
    'aria-invalid': invalid,
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const inputId = providedId ?? `fs-input-${generatedId.replace(/:/g, '')}`;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;
  const hasError = Boolean(errorMessage) || invalid === true || invalid === 'true';
  const describedByIds = [
    describedBy,
    helperText && !errorMessage ? helperId : undefined,
    errorMessage ? errorId : undefined,
  ].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex w-full flex-col gap-2">
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-text-primary">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leadingContent && (
          <span className="pointer-events-none absolute left-3 inline-flex items-center text-text-secondary" aria-hidden="true">
            {leadingContent}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          aria-describedby={describedByIds}
          className={[
            'min-h-[var(--fs-control-height)] w-full rounded-[var(--fs-radius-sm)] border px-3 text-sm text-text-primary outline-none transition-colors',
            'placeholder:text-text-secondary focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20',
            'disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-text disabled:opacity-70',
            appearance === 'filled' ? 'border-transparent bg-elevated' : 'border-border bg-surface',
            hasError ? 'border-error focus-visible:border-error focus-visible:ring-error/20' : '',
            leadingContent ? 'pl-10' : '',
            trailingContent ? 'pr-10' : '',
            className,
          ].filter(Boolean).join(' ')}
          {...props}
        />
        {trailingContent && (
          <span className="pointer-events-none absolute right-3 inline-flex items-center text-text-secondary" aria-hidden="true">
            {trailingContent}
          </span>
        )}
      </div>
      {helperText && !errorMessage && (
        <p id={helperId} className="text-xs text-text-secondary">{helperText}</p>
      )}
      {errorMessage && (
        <p id={errorId} role="alert" className="text-xs font-medium text-error">{errorMessage}</p>
      )}
    </div>
  );
});
