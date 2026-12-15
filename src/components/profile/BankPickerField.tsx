import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

type BankOption = { value: string; label: string };

export function BankPickerField({
  label,
  value,
  options,
  onChange,
  searchPlaceholder,
  emptyText,
}: {
  label: string;
  value: string;
  options: BankOption[];
  onChange: (value: string) => void;
  searchPlaceholder: string;
  emptyText: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find(option => option.value === value);
  const filtered = query.trim()
    ? options.filter(option => option.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  return (
    <div className="neo-picker" ref={rootRef}>
      <button
        type="button"
        className={`neo-picker-trigger field ${open ? 'is-open' : ''}`}
        onClick={() => setOpen(prev => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="neo-picker-trigger-text">{selected?.label || label}</span>
        <ChevronDown size={16} className="neo-picker-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div className="neo-picker-panel">
          <input
            type="text"
            className="field neo-picker-search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={searchPlaceholder}
          />
          <div className="neo-picker-list" role="listbox" aria-label={label}>
            {filtered.length ? filtered.map(option => {
              const active = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`neo-picker-option ${active ? 'is-active' : ''}`}
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <span>{option.label}</span>
                  {active && <Check size={16} aria-hidden="true" />}
                </button>
              );
            }) : <div className="neo-picker-empty">{emptyText}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
