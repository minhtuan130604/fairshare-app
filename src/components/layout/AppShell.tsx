import type { ReactNode } from 'react';
import type { ActivePage } from './Header';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

interface AppShellProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  children: ReactNode;
  neoSingleBill?: boolean;
  onShare?: () => void;
  onNewBill?: () => void;
}

export function AppShell({ activePage, onNavigate, children, neoSingleBill = false, onShare, onNewBill }: AppShellProps) {
  return (
    <div className={`app-shell${activePage === 'workspace' ? ' workspace-shell' : ''}${neoSingleBill ? ' app-shell--neo-single' : ''}`}>
      <Sidebar activePage={activePage} onNavigate={onNavigate} />
      <div className="app-shell__column">
        <Header activePage={activePage} onNavigate={onNavigate} neoSingleBill={neoSingleBill} onShare={onShare} onNewBill={onNewBill} />
        <div className="app-shell__content">{children}</div>
      </div>
    </div>
  );
}
