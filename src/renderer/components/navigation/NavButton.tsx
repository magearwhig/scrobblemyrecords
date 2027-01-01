import React from 'react';

import { useAuth } from '../../context/AuthContext';
import { navigate } from '../../routes';
import { clearCollectionViewSnapshot } from '../../utils/collectionViewSnapshot';

import { NavEntry, disabledReason, navIdForPage } from './navItems';

interface NavButtonProps {
  entry: NavEntry;
  currentPage: string;
  onPageChange: (page: string) => void;
  /** Runs after opening, also for the current page, which fires no hashchange */
  onNavigate?: () => void;
  /** Icon only, with the label as a tooltip */
  iconOnly?: boolean;
  className?: string;
}

/** Opens a page from the sidebar, the phone's bar or its More sheet */
export const NavButton: React.FC<NavButtonProps> = ({
  entry,
  currentPage,
  onPageChange,
  onNavigate,
  iconOnly = false,
  className = 'nav-link',
}) => {
  const { authStatus } = useAuth();
  const reason = disabledReason(entry, authStatus);
  const active = navIdForPage(currentPage) === entry.id;
  const Icon = entry.icon;

  const open = () => {
    // Nav clicks always open a page fresh, even straight from an album; only
    // Back returns to a saved collection view
    clearCollectionViewSnapshot();
    onPageChange(entry.id);
    navigate(entry.id);
    onNavigate?.();
  };

  return (
    <button
      type='button'
      className={[className, active && 'active', reason && 'disabled']
        .filter(Boolean)
        .join(' ')}
      onClick={open}
      disabled={!!reason}
      aria-current={active ? 'page' : undefined}
      aria-label={reason ? `${entry.label} — ${reason}` : entry.label}
      title={reason ?? (iconOnly ? entry.label : undefined)}
    >
      <span className='nav-link-icon'>
        <Icon size={18} aria-hidden='true' />
      </span>
      {!iconOnly && <span className='nav-link-label'>{entry.label}</span>}
    </button>
  );
};
