import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import React from 'react';

import {
  PhoneMoreSheet,
  PhoneNavBar,
} from '../../../../src/renderer/components/navigation/PhoneNav';
import { AuthProvider } from '../../../../src/renderer/context/AuthContext';
import { ROUTES } from '../../../../src/renderer/routes';
import { AuthStatus } from '../../../../src/shared/types';

const connected: AuthStatus = {
  discogs: { authenticated: true, username: 'u' },
  lastfm: { authenticated: true, username: 'u' },
};

const withAuth = (ui: React.ReactElement, authStatus = connected) =>
  render(
    <AuthProvider value={{ authStatus, setAuthStatus: jest.fn() }}>
      {ui}
    </AuthProvider>
  );

describe('PhoneNavBar', () => {
  const renderBar = (
    props: Partial<React.ComponentProps<typeof PhoneNavBar>> = {},
    authStatus = connected
  ) => {
    const handlers = {
      onPageChange: jest.fn(),
      onMoreToggle: jest.fn(),
      onNavigate: jest.fn(),
    };
    withAuth(
      <PhoneNavBar
        currentPage={ROUTES.HOME}
        moreOpen={false}
        {...handlers}
        {...props}
      />,
      authStatus
    );
    return handlers;
  };

  afterEach(() => {
    window.location.hash = '';
  });

  it('has the four main pages and More', () => {
    renderBar();
    const bar = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(
      within(bar)
        .getAllByRole('button')
        .map(b => b.textContent)
    ).toEqual(['Home', 'Stats', 'Collection', 'Marketplace', 'More']);
  });

  it('opens a page', async () => {
    const { onPageChange, onNavigate } = renderBar();
    await userEvent.click(screen.getByRole('button', { name: 'Stats' }));
    expect(onPageChange).toHaveBeenCalledWith(ROUTES.STATS);
    expect(onNavigate).toHaveBeenCalled();
    expect(window.location.hash).toBe('#stats');
  });

  it('marks the current page, Stats on the full rankings, and More on the rest', () => {
    renderBar({ currentPage: ROUTES.RANKINGS });
    expect(screen.getByRole('button', { name: 'Stats' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('button', { name: 'More' })).not.toHaveClass(
      'active'
    );
  });

  it.each([ROUTES.SETTINGS, ROUTES.HISTORY, ROUTES.CRATES])(
    'marks More on %s',
    currentPage => {
      renderBar({ currentPage });
      expect(screen.getByRole('button', { name: 'More' })).toHaveClass(
        'active'
      );
    }
  );

  it('opens and closes More', async () => {
    const { onMoreToggle } = renderBar({ moreOpen: true });
    const more = screen.getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(more);
    expect(onMoreToggle).toHaveBeenCalledTimes(1);
  });

  it('disables pages whose service is not connected', () => {
    renderBar(
      {},
      { discogs: { authenticated: false }, lastfm: { authenticated: false } }
    );
    expect(screen.getByRole('button', { name: 'Home' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Stats — Connect Last.fm first' })
    ).toBeDisabled();
  });
});

describe('PhoneMoreSheet', () => {
  const renderSheet = (
    currentPage: string = ROUTES.HOME,
    authStatus = connected
  ) => {
    const handlers = {
      onPageChange: jest.fn(),
      onNavigate: jest.fn(),
      onDismiss: jest.fn(),
    };
    withAuth(
      <PhoneMoreSheet currentPage={currentPage} {...handlers} />,
      authStatus
    );
    return handlers;
  };

  it('lists every page that is not in the bar, with Settings last', () => {
    renderSheet();
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual([
      'What to Play',
      'Recommendations',
      'Playlists',
      'History',
      'Memory Scrobble',
      'Wrapped',
      'Discovery',
      'Crates',
      'Discard Pile',
      'Collection Analytics',
      'Settings',
    ]);
  });

  it('takes focus, on the current page when it is listed', () => {
    renderSheet(ROUTES.SETTINGS);
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
  });

  it('takes focus on a page that can be opened when the current one is disabled', () => {
    renderSheet(ROUTES.HISTORY, {
      discogs: { authenticated: true },
      lastfm: { authenticated: false },
    });
    expect(screen.getByRole('button', { name: 'Playlists' })).toHaveFocus();
  });

  it('closes after picking a page, also the current one', async () => {
    const { onNavigate } = renderSheet(ROUTES.CRATES);
    await userEvent.click(screen.getByRole('button', { name: 'Crates' }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape, unless a dialog is open over it', async () => {
    const { onDismiss } = renderSheet();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    await userEvent.keyboard('{Escape}');
    expect(onDismiss).not.toHaveBeenCalled();
    dialog.remove();
    await userEvent.keyboard('{Escape}');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
