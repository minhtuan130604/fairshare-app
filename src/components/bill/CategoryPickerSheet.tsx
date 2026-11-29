import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { CATEGORY_OPTIONS, categoryLabel, type LocaleCode } from './categoryCatalog';
import './CategoryPickerSheet.css';

const COPY = {
  vi: { choose:'Chọn danh mục', search:'Tìm danh mục', suggestion:'Bạn có thể đổi danh mục bất kỳ lúc nào', custom:'Tên danh mục riêng', customHint:'Nhập tên danh mục', save:'Lưu danh mục', empty:'Không tìm thấy danh mục' },
  en: { choose:'Choose category', search:'Search categories', suggestion:'You can change this anytime', custom:'Custom category', customHint:'Enter a category name', save:'Save category', empty:'No matching categories' },
  ru: { choose:'Выбрать категорию', search:'Поиск категорий', suggestion:'Категорию можно изменить в любое время', custom:'Своя категория', customHint:'Введите название категории', save:'Сохранить категорию', empty:'Категории не найдены' },
  zh: { choose:'选择类别', search:'搜索类别', suggestion:'可随时更改类别', custom:'自定义类别', customHint:'输入类别名称', save:'保存类别', empty:'没有匹配的类别' },
};

interface CategoryPickerSheetProps {
  value?: string;
  onChange: (value:string)=>void;
  onClose: ()=>void;
}
export function CategoryPickerSheet({value,onChange,onClose}:CategoryPickerSheetProps) {
  const {locale} = useLocale();
  const lang = locale as LocaleCode;
  const copy = COPY[lang] ?? COPY.en;
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [search,setSearch] = useState('');
  const [custom,setCustom] = useState(CATEGORY_OPTIONS.some(x=>x.key===value)?'':value||'');
  const [showCustom,setShowCustom] = useState(false);
  const filtered = CATEGORY_OPTIONS.filter(x => x.labels[lang]?.toLocaleLowerCase().includes(search.toLocaleLowerCase()) || x.labels.en.toLowerCase().includes(search.toLowerCase()));
  useEffect(()=>{
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    searchRef.current?.focus();
    const onKey = (e:KeyboardEvent) => {
      if (e.key==='Escape') { e.preventDefault(); onClose(); }
      if (e.key!=='Tab' || !dialogRef.current) return;
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled])')];
      const first = items[0], last = items[items.length-1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement===first) { e.preventDefault(); last.focus(); }
      if (!e.shiftKey && document.activeElement===last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown',onKey);
    return () => {document.removeEventListener('keydown',onKey);document.body.style.overflow=previousOverflow;previouslyFocused?.focus();};
  },[onClose]);
  const commit = (key:string) => {onChange(key);onClose();};
  return createPortal(
    <div className="fs-category-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
      <div className="fs-category-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef}>
        <div className="fs-category-handle" aria-hidden="true" />
        <div className="fs-category-heading">
          <div><h2 id={titleId}>{copy.choose}</h2><p>{copy.suggestion}</p></div>
          <button type="button" className="fs-category-close" onClick={onClose} aria-label={lang==='ru'?'Закрыть':lang==='vi'?'Đóng':lang==='zh'?'关闭':'Close'}><X size={19}/></button>
        </div>
        <label className="fs-category-search"><Search size={16} aria-hidden="true"/><input ref={searchRef} value={search} onChange={e=>setSearch(e.target.value)} placeholder={`${copy.search} · ${CATEGORY_OPTIONS.length}`} aria-label={copy.search}/></label>
        <div className="fs-category-options">
          {filtered.map(item=>{
            const Icon = item.icon;
            const active = item.key === value;
            return <button type="button" key={item.key} className="fs-category-choice" aria-pressed={active} onClick={()=>item.key==='other' ? (setShowCustom(true),setSearch('')) : commit(item.key)}>
              <span className="fs-category-icon"><Icon size={18}/></span><span className="fs-category-choice-name">{item.labels[lang] ?? item.labels.en}</span>{active&&<Check size={15} aria-hidden="true"/>}
            </button>;
          })}
          {filtered.length===0 && <p className="fs-category-empty">{copy.empty}</p>}
        </div>
        {showCustom && <form className="fs-category-custom" onSubmit={e=>{e.preventDefault();if(custom.trim())commit(custom.trim().slice(0,80));}}>
          <label htmlFor={`${titleId}-custom`}>{copy.custom}</label><input id={`${titleId}-custom`} value={custom} onChange={e=>setCustom(e.target.value)} maxLength={80} placeholder={copy.customHint} autoFocus />
          <button type="submit" disabled={!custom.trim()}>{copy.save}</button>
        </form>}
      </div>
    </div>,document.body
  );
}

interface CategoryPickerTriggerProps {
  value?: string;
  onChange: (value:string)=>void;
  disabled?: boolean;
  appearance?: 'hero' | 'normal';
  className?: string;
}
export function CategoryPickerTrigger({value,onChange,disabled=false,appearance='normal',className=''}: CategoryPickerTriggerProps) {
  const {locale} = useLocale();
  const [open,setOpen] = useState(false);
  const close = useCallback(()=>setOpen(false),[]);
  const lang = locale as LocaleCode;
  const label=categoryLabel(value,lang);
  const Icon = CATEGORY_OPTIONS.find(x=>x.key===value)?.icon;
  return <>
    {disabled ? <span className={`fs-category-trigger fs-category-trigger--${appearance} ${className}`}><span>{Icon&&<Icon size={15}/>} {label}</span></span> :
      <button type="button" className={`fs-category-trigger fs-category-trigger--${appearance} ${className}`} onClick={()=>setOpen(true)} aria-label={`${COPY[lang]?.choose??COPY.en.choose}: ${label}`}>
        <span>{Icon&&<Icon size={15}/>} {label}</span><ChevronDown size={15} aria-hidden="true"/>
      </button>}
    {open && <CategoryPickerSheet value={value} onChange={onChange} onClose={close}/>}
  </>;
}
