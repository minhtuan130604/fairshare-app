import { BarChart3, FileText, History, House, UserRound, Users } from 'lucide-react';
import { useLocale, t } from '../../hooks/useLocale';
import { FairShareBrandMark } from '../ui/FairShareBrandMark';
import type { ActivePage } from './Header';

interface SidebarProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
}

const navigation = [
  { page: 'home' as const, icon: House, label: 'navHome' },
  { page: 'workspace' as const, icon: FileText, label: 'navSplit' },
  { page: 'groups' as const, icon: Users, label: 'navGroups' },
  { page: 'analytics' as const, icon: BarChart3, label: 'navReports' },
  { page: 'history' as const, icon: History, label: 'navHistory' },
] as const;

export function Sidebar({ activePage, onNavigate }: SidebarProps) {
  const { locale } = useLocale();

  return (
    <aside className="app-sidebar" aria-label={t('primaryNavigation', locale)}>
      <div className="app-sidebar__inner">
        <div className="app-sidebar__brand" aria-label="FairShare">
          <span className="app-sidebar__mark" aria-hidden="true">
            <FairShareBrandMark size={40} decorative />
          </span>
          <span className="app-sidebar__brand-name">FairShare</span>
        </div>

        <nav className="app-sidebar__nav">
          <span className="app-sidebar__section-label">{t('primaryNavigation', locale)}</span>
          {navigation.map(({ page, icon: Icon, label }) => {
            const active = activePage === page;
            return (
              <button
                key={page}
                type="button"
                className={`app-sidebar__item${active ? ' is-active' : ''}`}
                onClick={() => onNavigate(page)}
                aria-current={active ? 'page' : undefined}
                aria-label={t(label, locale)}
                title={t(label, locale)}
              >
                <Icon aria-hidden="true" className="app-sidebar__icon" strokeWidth={1.9} />
                <span className="app-sidebar__label">{t(label, locale)}</span>
              </button>
            );
          })}
        </nav>

        <div className="app-sidebar__footer">
          <button
            type="button"
            className={`app-sidebar__item${activePage === 'profile' ? ' is-active' : ''}`}
            onClick={() => onNavigate('profile')}
            aria-current={activePage === 'profile' ? 'page' : undefined}
            aria-label={t('navProfile', locale)}
            title={t('navProfile', locale)}
          >
            <UserRound aria-hidden="true" className="app-sidebar__icon" strokeWidth={1.9} />
            <span className="app-sidebar__label">{t('navProfile', locale)}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
