import { Ellipsis } from 'lucide-react';
import React, { useEffect, useRef } from 'react';

import { ConnectionSummary } from './ConnectionSummary';
import { NavButton } from './NavButton';
import {
  PHONE_BAR_NAV,
  PHONE_MORE_NAV,
  SETTINGS_NAV,
  isInGroups,
} from './navItems';
import './PhoneNav.css';

const MORE_SHEET_ID = 'phone-more';

interface PhoneNavBarProps {
  currentPage: string;
  onPageChange: (page: string) => void;
  moreOpen: boolean;
  onMoreToggle: () => void;
  /** A page was picked, maybe the current one */
  onNavigate: () => void;
}

/** Phone layout: the main pages, always at the bottom of the screen */
export const PhoneNavBar: React.FC<PhoneNavBarProps> = ({
  currentPage,
  onPageChange,
  moreOpen,
  onMoreToggle,
  onNavigate,
}) => {
  const inMore =
    currentPage === SETTINGS_NAV.id || isInGroups(PHONE_MORE_NAV, currentPage);

  return (
    <nav className='phone-nav' aria-label='Main navigation'>
      {PHONE_BAR_NAV.map(entry => (
        <NavButton
          key={entry.id}
          entry={entry}
          currentPage={currentPage}
          onPageChange={onPageChange}
          onNavigate={onNavigate}
          className='phone-nav-button'
        />
      ))}
      <button
        type='button'
        className={`phone-nav-button phone-nav-more ${inMore ? 'active' : ''}`}
        onClick={onMoreToggle}
        aria-expanded={moreOpen}
        aria-controls={moreOpen ? MORE_SHEET_ID : undefined}
      >
        <span className='nav-link-icon'>
          <Ellipsis size={18} aria-hidden='true' />
        </span>
        <span className='nav-link-label'>More</span>
      </button>
    </nav>
  );
};

interface PhoneMoreSheetProps {
  currentPage: string;
  onPageChange: (page: string) => void;
  /** A page was picked, maybe the current one */
  onNavigate: () => void;
  /** Closed without picking a page */
  onDismiss: () => void;
}

/** Phone layout: the other pages, over the page and above the bar */
export const PhoneMoreSheet: React.FC<PhoneMoreSheetProps> = ({
  currentPage,
  onPageChange,
  onNavigate,
  onDismiss,
}) => {
  const sheetRef = useRef<HTMLElement>(null);

  // Takes focus when it opens
  useEffect(() => {
    const sheet = sheetRef.current;
    (
      sheet?.querySelector<HTMLElement>('.nav-link.active:not(:disabled)') ??
      sheet?.querySelector<HTMLElement>('.nav-link:not(:disabled)')
    )?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A dialog over the sheet (keyboard help) takes this Escape
      if (document.querySelector('[role="dialog"]')) return;
      onDismiss();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);

  const link = (entry: (typeof PHONE_BAR_NAV)[number]) => (
    <NavButton
      entry={entry}
      currentPage={currentPage}
      onPageChange={onPageChange}
      onNavigate={onNavigate}
    />
  );

  return (
    <>
      <div
        className='phone-more-backdrop'
        onClick={onDismiss}
        aria-hidden='true'
      />
      <nav
        ref={sheetRef}
        id={MORE_SHEET_ID}
        className='phone-more'
        aria-label='More pages'
      >
        <div className='phone-more-groups'>
          {PHONE_MORE_NAV.map(group => (
            <section key={group.label}>
              <h2 className='nav-category-header'>{group.label}</h2>
              <ul className='nav-menu phone-more-list'>
                {group.items.map(entry => (
                  <li key={entry.id}>{link(entry)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className='phone-more-footer'>
          {link(SETTINGS_NAV)}
          <ConnectionSummary />
        </div>
      </nav>
    </>
  );
};
