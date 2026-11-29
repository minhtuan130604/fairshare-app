import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'standard' | 'compact';

type ButtonBaseProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  fullWidth?: boolean;
  children?: ReactNode;
};

export type ButtonProps = ButtonBaseProps &
  ({
    iconOnly?: false;
    'aria-label'?: string;
  } | {
    iconOnly: true;
    'aria-label': string;
    children?: ReactNode;
  });

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary shadow-sm hover:bg-primary-hover',
  secondary: 'border border-border bg-elevated text-text-primary hover:border-text-secondary',
  ghost: 'text-text-secondary hover:bg-elevated hover:text-text-primary',
  destructive: 'bg-error text-on-primary hover:bg-error/90',
};

const sizeClasses: Record<ButtonSize, string> = {
  standard: 'min-h-[var(--fs-control-height)] px-4 py-2.5 text-sm',
  compact: 'min-h-11 px-3 py-2 text-sm',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'standard',
    loading = false,
    leadingIcon,
    trailingIcon,
    fullWidth = false,
    iconOnly = false,
    disabled = false,
    type = 'button',
    className = '',
    children,
    ...props
  },
  ref,
) {
  const isDisabled = disabled || loading;
  const content = iconOnly ? (
    <span className="inline-flex items-center justify-center" aria-hidden="true">
      {loading ? <Spinner /> : leadingIcon ?? trailingIcon ?? children}
    </span>
  ) : (
    <>
      {loading ? <Spinner /> : leadingIcon}
      <span>{children}</span>
      {!loading && trailingIcon}
    </>
  );

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={[
        'inline-flex items-center justify-center gap-2 rounded-[var(--fs-radius-sm)] font-semibold leading-5 transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variantClasses[variant],
        sizeClasses[size],
        fullWidth ? 'w-full' : 'w-auto',
        iconOnly ? 'aspect-square px-0' : '',
        className,
      ].filter(Boolean).join(' ')}
      {...props}
    >
      {content}
    </button>
  );
});

function Spinner() {
  return (
    <span
      className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    />
  );
}
