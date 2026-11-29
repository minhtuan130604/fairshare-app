import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface SegmentedControlOption<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedControlOption<T>[];
  value?: T;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
  size?: 'standard' | 'compact';
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  label,
  disabled = false,
  size = 'standard',
  className = '',
}: SegmentedControlProps<T>) {
  const groupId = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const activeIndex = selectedIndex >= 0 && !options[selectedIndex].disabled ? selectedIndex : options.findIndex((option) => !option.disabled);

  const focusOption = (startIndex: number, direction: 1 | -1) => {
    if (options.length === 0) return;
    for (let step = 1; step <= options.length; step += 1) {
      const index = (startIndex + direction * step + options.length) % options.length;
      if (!disabled && !options[index].disabled) {
        refs.current[index]?.focus();
        onChange(options[index].value);
        return;
      }
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (disabled || options[index].disabled) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      focusOption(index, 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      focusOption(index, -1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusOption(-1, 1);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusOption(0, -1);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={[
        'inline-flex max-w-full flex-wrap gap-1 rounded-[var(--fs-radius-sm)] border border-border bg-elevated p-1',
        disabled ? 'opacity-60' : '',
        className,
      ].filter(Boolean).join(' ')}
    >
      {options.map((option, index) => {
        const isSelected = option.value === value;
        const isOptionDisabled = disabled || option.disabled;
        return (
          <button
            key={option.value}
            ref={(element) => { refs.current[index] = element; }}
            id={`${groupId}-${index}`}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={index === activeIndex ? 0 : -1}
            disabled={isOptionDisabled}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={[
              'min-h-11 min-w-0 flex-1 rounded-[calc(var(--fs-radius-sm)-2px)] px-3 py-2 text-sm font-medium leading-5 transition-colors',
              'break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset',
              isSelected ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:bg-surface/70 hover:text-text-primary',
              'disabled:cursor-not-allowed disabled:opacity-50',
              size === 'compact' ? 'min-h-10 px-2 text-xs' : '',
            ].filter(Boolean).join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
