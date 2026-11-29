import type { HTMLAttributes } from 'react';

export type BadgeTone = 'neutral' | 'pending' | 'reported' | 'confirmed' | 'success' | 'error' | 'warning';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  label: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-elevated text-text-primary',
  pending: 'bg-pending-background text-text-primary',
  reported: 'bg-reported-background text-text-primary',
  confirmed: 'bg-confirmed-background text-text-primary',
  success: 'bg-confirmed-background text-text-primary',
  error: 'bg-error-background text-text-primary',
  warning: 'bg-pending-background text-text-primary',
};

export function Badge({ tone = 'neutral', label, className = '', ...props }: BadgeProps) {
  return (
    <span
      role="status"
      className={[
        'inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-xs font-semibold leading-4',
        'break-words',
        toneClasses[tone],
        className,
      ].filter(Boolean).join(' ')}
      {...props}
    >
      {label}
    </span>
  );
}
