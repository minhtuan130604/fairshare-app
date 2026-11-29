import { History, FileText, House, UserRound, Users, ShoppingBag, Receipt, Share2 } from 'lucide-react';
import { useLocale, t } from '../../hooks/useLocale';

interface MobileNavProps {
  activeTab: 'members' | 'items' | 'summary';
  onTabChange: (tab: 'members' | 'items' | 'summary') => void;
  onShareClick: () => void;
  onOpenProfile?: () => void;
  activePage?: 'home' | 'workspace' | 'history' | 'groups' | 'analytics' | 'profile';
  onNavigate?: (page: 'home' | 'workspace' | 'history' | 'groups' | 'analytics' | 'profile') => void;
  showWorkspaceSections?: boolean;
}

export function MobileNav({
  activeTab,
  onTabChange,
  onShareClick,
  onOpenProfile,
  activePage = 'workspace',
  onNavigate,
  showWorkspaceSections = true,
}: MobileNavProps) {
  const { locale } = useLocale();
  const sectionTabs = [
    { id: 'members' as const, label: t('membersNav', locale), icon: Users },
    { id: 'items' as const, label: t('itemsNav', locale), icon: ShoppingBag },
    { id: 'summary' as const, label: t('summaryNav', locale), icon: Receipt },
  ];
  const destinations = [
    { id: 'home' as const, label: t('navHome', locale), icon: House },
    { id: 'workspace' as const, label: t('navSplit', locale), icon: FileText },
    { id: 'groups' as const, label: t('navGroups', locale), icon: Users },
    { id: 'history' as const, label: ({ vi: 'Lịch sử', en: 'History', ru: 'История', zh: '历史' } as const)[locale], icon: History },
    { id: 'profile' as const, label: t('navProfile', locale), icon: UserRound },
  ];
  const base = 'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer select-none';

  return (
    <>
      {activePage === 'workspace' && showWorkspaceSections && (
        <nav className="workspace-mobile-sections" aria-label={t('primaryNavigation', locale)}>
          {sectionTabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              aria-current={activeTab === id ? 'page' : undefined}
              className={activeTab === id ? 'is-active' : ''}
            >
              <Icon aria-hidden="true" size={17} />
              <span>{label}</span>
            </button>
          ))}
          <button type="button" onClick={onShareClick}>
            <Share2 aria-hidden="true" size={17} />
            <span>{t('shareNav', locale)}</span>
          </button>
        </nav>
      )}
      <nav className="app-mobile-nav" aria-label={t('primaryNavigation', locale)}>
        <div className="flex h-[66px] items-stretch">
          {destinations.map(({ id, label, icon: Icon }) => {
            const isActive = activePage === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => id === 'profile' ? onOpenProfile?.() : onNavigate?.(id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={label}
                className={`${base} ${isActive ? 'text-accent font-semibold' : 'text-ink-2 hover:text-ink'}`}
              >
                <span className={`app-mobile-nav__icon${isActive ? ' is-active' : ''}`}>
                  <Icon aria-hidden="true" className="h-[21px] w-[21px] shrink-0" />
                </span>
                <span className="max-w-full truncate px-1">{label}</span>
              </button>
            );
          })}
        </div>
        <span className="mx-auto mb-2 block h-1 w-[134px] rounded-full bg-ink" aria-hidden="true" />
      </nav>
    </>
  );
}