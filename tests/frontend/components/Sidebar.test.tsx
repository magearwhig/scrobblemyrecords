import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import React from 'react';

import Sidebar from '../../../src/renderer/components/Sidebar';
import { AuthProvider } from '../../../src/renderer/context/AuthContext';
import { ROUTES } from '../../../src/renderer/routes';
import {
  readCollectionViewSnapshotForReturn,
  recordRouteVisit,
  resetRouteTrackingForTests,
  saveCollectionViewSnapshot,
} from '../../../src/renderer/utils/collectionViewSnapshot';
import { AuthStatus } from '../../../src/shared/types';

const createMockAuthContext = (authStatus: AuthStatus) => ({
  authStatus,
  setAuthStatus: jest.fn(),
});

const renderSidebarWithAuth = (
  authStatus: AuthStatus,
  currentPage: string = 'home',
  onPageChange: jest.Mock = jest.fn(),
  collapsed: boolean = false,
  onCollapsedChange: jest.Mock = jest.fn()
) => {
  const authContextValue = createMockAuthContext(authStatus);

  return {
    ...render(
      <AuthProvider value={authContextValue}>
        <Sidebar
          currentPage={currentPage}
          onPageChange={onPageChange}
          collapsed={collapsed}
          onCollapsedChange={onCollapsedChange}
        />
      </AuthProvider>
    ),
    authContextValue,
    onPageChange,
    onCollapsedChange,
  };
};

describe('Sidebar', () => {
  // The shared setup's localStorage is a stub that keeps nothing
  const stored = new Map<string, string>();
  beforeEach(() => {
    jest.clearAllMocks();
    stored.clear();
    (localStorage.getItem as jest.Mock).mockImplementation(
      (key: string) => stored.get(key) ?? null
    );
    (localStorage.setItem as jest.Mock).mockImplementation(
      (key: string, value: string) => stored.set(key, value)
    );
  });

  const bothConnected: AuthStatus = {
    discogs: { authenticated: true, username: 'discogs_user' },
    lastfm: { authenticated: true, username: 'lastfm_user' },
  };
  const moreButton = () => screen.getByRole('button', { name: 'More' });
  const labels = () =>
    Array.from(document.querySelectorAll('.nav-link-label')).map(
      el => el.textContent
    );

  describe('Main items and More', () => {
    it('lists the main pages first, then More and Settings', () => {
      renderSidebarWithAuth(bothConnected);

      expect(labels()).toEqual([
        'Home',
        'Stats',
        'Collection',
        'Marketplace',
        'History',
        'More',
        'Settings',
      ]);
      expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
    });

    it('shows the other pages, grouped, when More is opened', async () => {
      renderSidebarWithAuth(bothConnected);
      await userEvent.click(moreButton());

      expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
      for (const label of [
        'What to Play',
        'Recommendations',
        'Playlists',
        'Memory Scrobble',
        'Wrapped',
        'Discovery',
        'Crates',
        'Discard Pile',
        'Collection Analytics',
      ]) {
        expect(screen.getByRole('button', { name: label })).toBeEnabled();
      }
      for (const group of ['Play', 'Listening', 'Organize']) {
        expect(screen.getByText(group)).toHaveClass('nav-category-header');
      }
    });

    it('remembers that More was left open', async () => {
      const { unmount } = renderSidebarWithAuth(bothConnected);
      await userEvent.click(moreButton());
      unmount();

      renderSidebarWithAuth(bothConnected);
      expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
    });

    it('opens More on one of its pages, and closes it again after leaving', () => {
      const sidebar = (currentPage: string) => (
        <AuthProvider value={createMockAuthContext(bothConnected)}>
          <Sidebar
            currentPage={currentPage}
            onPageChange={jest.fn()}
            collapsed={false}
            onCollapsedChange={jest.fn()}
          />
        </AuthProvider>
      );
      const { rerender } = render(sidebar(ROUTES.HOME));
      expect(moreButton()).toHaveAttribute('aria-expanded', 'false');

      rerender(sidebar(ROUTES.CRATES));
      expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('button', { name: 'Crates' })).toHaveAttribute(
        'aria-current',
        'page'
      );

      rerender(sidebar(ROUTES.HOME));
      expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
    });

    it('marks More itself when it is closed over the current page', async () => {
      renderSidebarWithAuth(bothConnected, ROUTES.CRATES);
      expect(moreButton()).not.toHaveClass('active');
      await userEvent.click(moreButton());
      expect(moreButton()).toHaveClass('active');
    });

    it('keeps Stats marked on the full rankings', () => {
      renderSidebarWithAuth(bothConnected, ROUTES.RANKINGS);
      expect(screen.getByRole('button', { name: 'Stats' })).toHaveClass(
        'active'
      );
    });

    it('opens More from the collapsed sidebar too', async () => {
      renderSidebarWithAuth(bothConnected, 'home', jest.fn(), true);
      await userEvent.click(moreButton());
      expect(
        screen.getByRole('button', { name: 'What to Play' })
      ).toBeInTheDocument();
    });
  });

  describe('Navigation Items', () => {
    it('does not render removed navigation items (Setup, Scrobble Tracks)', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus);

      expect(
        screen.queryByText('Setup & Authentication')
      ).not.toBeInTheDocument();
      expect(screen.queryByText('Scrobble Tracks')).not.toBeInTheDocument();
    });

    it('shows correct icons for each navigation item', () => {
      localStorage.setItem('sidebar-more-open', 'true');
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      const { container } = renderSidebarWithAuth(authStatus);

      // Icons are now SVG Lucide icons; verify each nav-link-icon contains an svg
      const navIcons = container.querySelectorAll('.nav-link-icon svg');
      expect(navIcons.length).toBeGreaterThan(0);

      // Verify specific lucide icon classes are present
      expect(container.querySelector('.lucide-house')).toBeInTheDocument(); // Home
      expect(container.querySelector('.lucide-disc-3')).toBeInTheDocument(); // Collection
      expect(container.querySelector('.lucide-package')).toBeInTheDocument(); // Discard Pile
      expect(container.querySelector('.lucide-dices')).toBeInTheDocument(); // What to Play
      expect(container.querySelector('.lucide-file-text')).toBeInTheDocument(); // History
      expect(
        container.querySelector('.lucide-chart-column')
      ).toBeInTheDocument(); // Stats
      expect(container.querySelector('.lucide-gift')).toBeInTheDocument(); // Wrapped
      expect(container.querySelector('.lucide-store')).toBeInTheDocument(); // Marketplace
      expect(container.querySelector('.lucide-search')).toBeInTheDocument(); // Discovery
      expect(container.querySelector('.lucide-settings')).toBeInTheDocument(); // Settings
    });

    it('marks the current page as active', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus, 'collection');

      const collectionButton = screen.getByText('Collection').closest('button');
      expect(collectionButton).toHaveClass('active');

      const homeButton = screen.getByText('Home').closest('button');
      expect(homeButton).not.toHaveClass('active');
    });
  });

  describe('Authentication-based Enablement', () => {
    it('enables Home and Settings regardless of authentication status', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: false, username: undefined },
      };

      renderSidebarWithAuth(authStatus);

      const homeButton = screen.getByText('Home').closest('button');
      const settingsButton = screen.getByText('Settings').closest('button');

      expect(homeButton).toBeEnabled();
      expect(settingsButton).toBeEnabled();
    });

    it('disables Collection and Marketplace when Discogs is not authenticated', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus);

      const collectionButton = screen.getByText('Collection').closest('button');
      const marketplaceButton = screen
        .getByText('Marketplace')
        .closest('button');

      expect(collectionButton).toBeDisabled();
      expect(collectionButton).toHaveClass('disabled');
      expect(marketplaceButton).toBeDisabled();
      expect(marketplaceButton).toHaveClass('disabled');
    });

    it('enables Collection and Marketplace when Discogs is authenticated', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: false, username: undefined },
      };

      renderSidebarWithAuth(authStatus);

      const collectionButton = screen.getByText('Collection').closest('button');
      const marketplaceButton = screen
        .getByText('Marketplace')
        .closest('button');

      expect(collectionButton).toBeEnabled();
      expect(collectionButton).not.toHaveClass('disabled');
      expect(marketplaceButton).toBeEnabled();
      expect(marketplaceButton).not.toHaveClass('disabled');
    });

    it('disables What to Play when either service is not authenticated', () => {
      localStorage.setItem('sidebar-more-open', 'true');
      const authStatusPartial: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: false, username: undefined },
      };

      renderSidebarWithAuth(authStatusPartial);

      const whatToPlayButton = screen
        .getByText('What to Play')
        .closest('button');
      expect(whatToPlayButton).toBeDisabled();
      expect(whatToPlayButton).toHaveClass('disabled');
    });

    it('enables What to Play when both services are authenticated', () => {
      localStorage.setItem('sidebar-more-open', 'true');
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus);

      const whatToPlayButton = screen
        .getByText('What to Play')
        .closest('button');
      expect(whatToPlayButton).toBeEnabled();
      expect(whatToPlayButton).not.toHaveClass('disabled');
    });

    it('disables History, Discovery, and Stats when Last.fm is not authenticated', () => {
      localStorage.setItem('sidebar-more-open', 'true');
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: false, username: undefined },
      };

      renderSidebarWithAuth(authStatus);

      const historyButton = screen.getByText('History').closest('button');
      const discoveryButton = screen.getByText('Discovery').closest('button');
      const statsButton = screen.getByText('Stats').closest('button');

      expect(historyButton).toBeDisabled();
      expect(historyButton).toHaveClass('disabled');
      expect(discoveryButton).toBeDisabled();
      expect(discoveryButton).toHaveClass('disabled');
      expect(statsButton).toBeDisabled();
      expect(statsButton).toHaveClass('disabled');
    });

    it('enables History and Stats with only Last.fm, but not Discovery', () => {
      localStorage.setItem('sidebar-more-open', 'true');
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus);

      const historyButton = screen.getByText('History').closest('button');
      const discoveryButton = screen.getByText('Discovery').closest('button');
      const statsButton = screen.getByText('Stats').closest('button');

      expect(historyButton).toBeEnabled();
      expect(historyButton).not.toHaveClass('disabled');
      // Its lists are checked against the collection
      expect(discoveryButton).toBeDisabled();
      expect(statsButton).toBeEnabled();
      expect(statsButton).not.toHaveClass('disabled');
    });

    it('disables Marketplace when Discogs is not authenticated (Discover group)', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus);

      const marketplaceButton = screen
        .getByText('Marketplace')
        .closest('button');

      expect(marketplaceButton).toBeDisabled();
      expect(marketplaceButton).toHaveClass('disabled');
    });
  });

  describe('Navigation Functionality', () => {
    it('calls onPageChange when enabled button is clicked', async () => {
      const user = userEvent.setup();
      const onPageChange = jest.fn();
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus, 'home', onPageChange);

      const settingsButton = screen.getByText('Settings').closest('button');
      await user.click(settingsButton!);

      expect(onPageChange).toHaveBeenCalledWith('settings');
    });

    it('opens Browse Collection fresh even when coming straight from an album', async () => {
      const user = userEvent.setup();
      const onPageChange = jest.fn();
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };
      resetRouteTrackingForTests();
      recordRouteVisit(ROUTES.COLLECTION);
      saveCollectionViewSnapshot({
        searchQuery: 'radiohead',
        searchPage: 2,
        sortBy: 'artist',
        sortOrder: 'asc',
        viewMode: 'grid',
        filterFormat: '',
        filterYearFrom: '',
        filterYearTo: '',
        filterDateAdded: '',
        currentRecordIndex: 0,
        pageScrollTop: 0,
        gridScrollTop: 0,
      });
      recordRouteVisit(ROUTES.RELEASE_DETAILS);
      expect(readCollectionViewSnapshotForReturn()).not.toBeNull();

      renderSidebarWithAuth(authStatus, ROUTES.RELEASE_DETAILS, onPageChange);
      await user.click(screen.getByText('Collection').closest('button')!);

      expect(onPageChange).toHaveBeenCalledWith(ROUTES.COLLECTION);
      expect(readCollectionViewSnapshotForReturn()).toBeNull();
    });

    it('does not call onPageChange when disabled button is clicked', async () => {
      const user = userEvent.setup();
      const onPageChange = jest.fn();
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: false, username: undefined },
      };

      renderSidebarWithAuth(authStatus, 'home', onPageChange);

      const collectionButton = screen.getByText('Collection').closest('button');
      await user.click(collectionButton!);

      expect(onPageChange).not.toHaveBeenCalled();
    });
  });

  describe('Status Section', () => {
    it('shows connected status for authenticated services', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      renderSidebarWithAuth(authStatus);

      expect(screen.getByText(/Discogs:.*Connected/)).toBeInTheDocument();
      expect(screen.getByText(/Last\.fm:.*Connected/)).toBeInTheDocument();
    });

    it('shows not connected status for unauthenticated services', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: false, username: undefined },
      };

      renderSidebarWithAuth(authStatus);

      expect(screen.getByText(/Discogs:.*Not connected/)).toBeInTheDocument();
      expect(screen.getByText(/Last\.fm:.*Not connected/)).toBeInTheDocument();
    });

    it('applies correct CSS classes to status items', () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: false, username: undefined },
      };

      renderSidebarWithAuth(authStatus);

      const discogsStatus = screen.getByText(/Discogs:.*Connected/);
      const lastfmStatus = screen.getByText(/Last\.fm:.*Not connected/);

      expect(discogsStatus.parentElement).toHaveClass(
        'sidebar-status-connected'
      );
      expect(lastfmStatus.parentElement).toHaveClass(
        'sidebar-status-disconnected'
      );
    });
  });
});
