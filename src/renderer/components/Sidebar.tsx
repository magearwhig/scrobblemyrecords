import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis } from 'lucide-react';
import React, { useEffect, useState } from 'react';

import { ConnectionSummary } from './navigation/ConnectionSummary';
import { NavButton } from './navigation/NavButton';
import {
  MAIN_NAV,
  MORE_NAV,
  NavEntry,
  SETTINGS_NAV,
  isInGroups,
} from './navigation/navItems';

interface SidebarProps {
  currentPage: string;
  onPageChange: (page: string) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}

const MORE_OPEN_KEY = 'sidebar-more-open';
const MORE_LIST_ID = 'sidebar-more';

const Sidebar: React.FC<SidebarProps> = ({
  currentPage,
  onPageChange,
  collapsed,
  onCollapsedChange,
}) => {
  const pageInMore = isInGroups(MORE_NAV, currentPage);
  const [moreOpen, setMoreOpen] = useState(
    () => pageInMore || localStorage.getItem(MORE_OPEN_KEY) === 'true'
  );

  // More opens on its own pages; elsewhere it's how it was last left
  useEffect(() => {
    setMoreOpen(pageInMore || localStorage.getItem(MORE_OPEN_KEY) === 'true');
  }, [currentPage, pageInMore]);

  const toggleMore = () => {
    localStorage.setItem(MORE_OPEN_KEY, String(!moreOpen));
    setMoreOpen(!moreOpen);
  };

  const renderItem = (entry: NavEntry) => (
    <li key={entry.id} className='nav-item'>
      <NavButton
        entry={entry}
        currentPage={currentPage}
        onPageChange={onPageChange}
        iconOnly={collapsed}
      />
    </li>
  );

  return (
    <nav
      aria-label='Main navigation'
      className={`sidebar ${collapsed ? 'sidebar--collapsed' : ''}`}
    >
      <div className='sidebar-nav-top'>
        <ul className='nav-menu'>{MAIN_NAV.map(renderItem)}</ul>

        <button
          type='button'
          // Closed over the current page, More stands in for it
          className={`nav-link nav-more-toggle ${pageInMore && !moreOpen ? 'active' : ''}`}
          onClick={toggleMore}
          aria-expanded={moreOpen}
          aria-controls={MORE_LIST_ID}
          aria-label='More'
          title={collapsed ? 'More' : undefined}
        >
          <span className='nav-link-icon'>
            <Ellipsis size={18} aria-hidden='true' />
          </span>
          {!collapsed && (
            <>
              <span className='nav-link-label'>More</span>
              <ChevronDown
                size={16}
                className='nav-more-chevron'
                aria-hidden='true'
              />
            </>
          )}
        </button>

        <div id={MORE_LIST_ID} hidden={!moreOpen}>
          {moreOpen &&
            MORE_NAV.map(group => (
              <ul key={group.label} className='nav-menu'>
                {!collapsed && (
                  <li className='nav-category-header'>{group.label}</li>
                )}
                {group.items.map(renderItem)}
              </ul>
            ))}
        </div>
      </div>

      <div className='sidebar-nav-bottom'>
        <ul className='nav-menu'>{renderItem(SETTINGS_NAV)}</ul>

        <ConnectionSummary iconOnly={collapsed} />

        <button
          type='button'
          className='sidebar-toggle'
          onClick={() => onCollapsedChange(!collapsed)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <span className='sidebar-toggle-icon'>
            {collapsed ? (
              <ChevronRight size={18} aria-hidden='true' />
            ) : (
              <ChevronLeft size={18} aria-hidden='true' />
            )}
          </span>
        </button>
      </div>
    </nav>
  );
};

export default Sidebar;
