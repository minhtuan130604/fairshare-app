import { useEffect, useRef, useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { type Locale } from '../../hooks/useLocale';
import { LanguageSelector } from '../layout/LanguageSelector';
import { FairShareBrandMark } from '../ui/FairShareBrandMark';
import './LandingHeader.css';

const LABELS = {
  vi: { navigation: 'Điều hướng chính', open: 'Mở menu', close: 'Đóng menu', light: 'Chuyển sang giao diện sáng', dark: 'Chuyển sang giao diện tối' },
  en: { navigation: 'Main navigation', open: 'Open menu', close: 'Close menu', light: 'Switch to light mode', dark: 'Switch to dark mode' },
  ru: { navigation: 'Основная навигация', open: 'Открыть меню', close: 'Закрыть меню', light: 'Включить светлую тему', dark: 'Включить тёмную тему' },
  zh: { navigation: '主导航', open: '打开菜单', close: '关闭菜单', light: '切换到浅色模式', dark: '切换到深色模式' },
};

type Props = {
  locale: Locale;
  isDark: boolean;
  copy: { navHow: string; navFeatures: string; navAudience: string; navFaq: string; navLogin: string; navStart: string };
  onNavigate: (id: string) => void;
  onAuth: (mode: 'login' | 'signup') => void;
  onToggleTheme: () => void;
};

export function LandingHeader({ locale, isDark, copy, onNavigate, onAuth, onToggleTheme }: Props) {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const labels = LABELS[locale];
  const desktopSections = [
    ['how-it-works', copy.navHow],
    ['features', copy.navFeatures],
  ];
  const sections = [
    ['how-it-works', copy.navHow],
    ['features', copy.navFeatures],
    ['audience', copy.navAudience],
  ];

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) setOpen(false);
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Let the nested language picker consume Escape first.
      const languagePicker = headerRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"][aria-expanded="true"]');
      if (languagePicker) {
        languagePicker.focus();
        return;
      }
      event.preventDefault();
      setOpen(false);
      toggleRef.current?.focus();
    };
    const desktop = window.matchMedia('(min-width: 1280px)');
    const dismissDesktop = () => {
      if (!desktop.matches) return;
      const focusWillHide = document.activeElement === toggleRef.current
        || headerRef.current?.querySelector('.landing-header-mobile-nav')?.contains(document.activeElement);
      setOpen(false);
      if (focusWillHide) headerRef.current?.querySelector<HTMLButtonElement>('.landing-header-desktop-nav button')?.focus();
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', dismissEscape, true);
    desktop.addEventListener('change', dismissDesktop);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', dismissEscape, true);
      desktop.removeEventListener('change', dismissDesktop);
    };
  }, [open]);

  const closeMenu = () => {
    if (open) toggleRef.current?.focus();
    setOpen(false);
  };
  const createLinks = (items: string[][]) => items.map(([id, label]) => (
    <button key={id} type="button" onClick={() => { closeMenu(); onNavigate(id); }}>{label}</button>
  ));

  return (
    <header ref={headerRef} className="landing-header sticky top-0 z-40 border-b border-line bg-surface/95 text-ink backdrop-blur-xl">
      <div className="landing-header-shell">
        <div className="landing-header-brand">
          <div className="landing-header-logo"><FairShareBrandMark size={33} decorative /></div>
          <span>FairShare</span>
        </div>
        <nav aria-label={labels.navigation} className="landing-header-desktop-nav">{createLinks(desktopSections)}</nav>
        <div className="landing-header-actions">
          <button type="button" onClick={() => { closeMenu(); onAuth('signup'); }} className="landing-header-start">{copy.navStart}</button>
          <button ref={toggleRef} type="button" className="landing-header-toggle" aria-label={open ? labels.close : labels.open} aria-expanded={open} aria-controls="landing-navigation-panel" onClick={() => setOpen(value => !value)}>
            {open ? <X aria-hidden="true" size={20} /> : <Menu aria-hidden="true" size={20} />}
          </button>
          <div id="landing-navigation-panel" className="landing-header-panel" data-open={open}>
            <nav aria-label={labels.navigation} className="landing-header-mobile-nav">{createLinks(sections)}</nav>
            <div className="landing-header-settings">
              <LanguageSelector />
              <button type="button" onClick={onToggleTheme} className="landing-header-theme" aria-label={isDark ? labels.light : labels.dark} title={isDark ? labels.light : labels.dark}>
                {isDark ? <Sun aria-hidden="true" size={18} /> : <Moon aria-hidden="true" size={18} />}
              </button>
              <button type="button" onClick={() => { closeMenu(); onAuth('login'); }} className="landing-header-login">{copy.navLogin}</button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
