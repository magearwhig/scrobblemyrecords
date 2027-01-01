import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import React from 'react';

import { AuthProvider } from '../../../src/renderer/context/AuthContext';
import HomePage from '../../../src/renderer/pages/HomePage';
import * as apiService from '../../../src/renderer/services/api';
import { AuthStatus, DashboardData } from '../../../src/shared/types';

// Mock the API service
jest.mock('../../../src/renderer/services/api');
const mockApiService = apiService as jest.Mocked<typeof apiService>;

// Mock date utils
jest.mock('../../../src/renderer/utils/dateUtils', () => ({
  formatLocalTimeClean: jest.fn(date => date.toLocaleString()),
  getTimezoneOffset: jest.fn(() => 'UTC-5'),
}));

// Mock AppContext
const mockUseApp = {
  state: { serverUrl: 'http://localhost:3001' },
  dispatch: jest.fn(),
};

jest.mock('../../../src/renderer/context/AppContext', () => ({
  useApp: () => mockUseApp,
}));

const createMockAuthContext = (authStatus: AuthStatus) => ({
  authStatus,
  setAuthStatus: jest.fn(),
});

const createMockApiInstance = () => {
  const apiGet = jest.fn();
  // Mock both heatmap and milestones endpoints to return empty/null data
  apiGet.mockImplementation((path: string) => {
    if (path === '/stats/heatmap') {
      return Promise.resolve({ data: { data: [] } });
    }
    if (path === '/stats/milestones') {
      return Promise.resolve({ data: { data: null } });
    }
    return Promise.resolve({ data: { data: null } });
  });

  return {
    healthCheck: jest.fn(),
    getAuthStatus: jest.fn(),
    getDashboard: jest.fn(),
    api: {
      get: apiGet,
    },
  };
};

const createMockDashboardData = (): DashboardData => ({
  errors: {},
  quickStats: {
    currentStreak: 5,
    longestStreak: 10,
    scrobblesThisMonth: 200,
    averageMonthlyScrobbles: 150,
    newArtistsThisMonth: 3,
    collectionCoverageThisMonth: 25,
    listeningHoursThisMonth: 12,
    totalScrobbles: 5000,
    nextMilestone: 10000,
  },
  quickActions: {
    newSellerMatches: 2,
    missingAlbumsCount: 5,
    wantListCount: 10,
    dustyCornersCount: 8,
  },
  recentAlbums: [
    {
      artist: 'Radiohead',
      album: 'Kid A',
      coverUrl: 'https://example.com/cover.jpg',
      lastPlayed: Date.now() / 1000 - 3600, // 1 hour ago
      releaseId: 123,
      inCollection: true,
    },
    {
      artist: 'Pink Floyd',
      album: 'The Dark Side of the Moon',
      coverUrl: null,
      lastPlayed: Date.now() / 1000 - 86400, // 1 day ago
      inCollection: false,
    },
  ],
  monthlyTopArtists: [
    { name: 'Radiohead', playCount: 100, imageUrl: null },
    { name: 'Pink Floyd', playCount: 80, imageUrl: null },
  ],
  monthlyTopAlbums: [
    {
      artist: 'Radiohead',
      album: 'Kid A',
      playCount: 50,
      coverUrl: 'https://example.com/cover.jpg',
    },
  ],
});

const renderHomePageWithProviders = (
  authStatus: AuthStatus,
  serverUrl: string = 'http://localhost:3001'
) => {
  mockUseApp.state = { serverUrl };
  const authContextValue = createMockAuthContext(authStatus);

  return {
    ...render(
      <AuthProvider value={authContextValue}>
        <HomePage />
      </AuthProvider>
    ),
    authContextValue,
  };
};

describe('HomePage Dashboard', () => {
  let mockApi: ReturnType<typeof createMockApiInstance>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockApi = createMockApiInstance();
    mockApiService.getApiService.mockReturnValue(mockApi as any);
  });

  describe('Loading State', () => {
    it('shows loading spinner while fetching dashboard data', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockImplementation(() => new Promise(() => {})); // Never resolves
      // Note: api.get mock is set in createMockApiInstance

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(
          document.querySelector('.skeleton-stat-card')
        ).toBeInTheDocument();
      });
    });
  });

  describe('Onboarding State', () => {
    it('shows welcome message when not onboarded', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: false, username: undefined },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(
          screen.getByText('Welcome to RecordScrobbles')
        ).toBeInTheDocument();
      });
    });

    it('shows connect accounts button when not onboarded', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: false, username: undefined },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('Connect Accounts')).toBeInTheDocument();
      });
    });

    it('shows how it works section when not onboarded', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: false, username: undefined },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('How It Works')).toBeInTheDocument();
      });

      expect(screen.getByText('1. Connect')).toBeInTheDocument();
      expect(screen.getByText('2. Scrobble')).toBeInTheDocument();
      expect(screen.getByText('3. Discover')).toBeInTheDocument();
    });
  });

  describe('Dashboard View (Onboarded)', () => {
    it('shows quick stats when fully authenticated', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('Day Streak')).toBeInTheDocument();
      });

      // "This Month" appears both as stat label and section header, so use getAllByText
      expect(screen.getAllByText('This Month').length).toBeGreaterThan(0);
      expect(screen.getByText('New Artists')).toBeInTheDocument();
      expect(screen.getByText('Collection Played')).toBeInTheDocument();
      expect(screen.getByText('Listening Time')).toBeInTheDocument();
    });

    it('shows recent albums section', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('Recent Activity')).toBeInTheDocument();
      });

      // "Kid A" and "Radiohead" appear in multiple sections (recent albums and monthly highlights)
      expect(screen.getAllByText('Kid A').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Radiohead').length).toBeGreaterThan(0);
    });

    it('shows monthly highlights section', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        // "This Month" appears as both stat label and section header
        expect(screen.getAllByText('This Month').length).toBeGreaterThan(0);
      });

      expect(screen.getByText('Top Artists')).toBeInTheDocument();
      expect(screen.getByText('Top Albums')).toBeInTheDocument();
    });

    it('offers Check a Record from the dashboard', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      expect(await screen.findByText('Holding a record?')).toBeInTheDocument();
      const input = screen.getByRole('textbox', { name: /check a record/i });
      fireEvent.change(input, { target: { value: 'boy' } });
      fireEvent.submit(input);
      expect(window.location.hash).toBe('#check?q=boy');
    });

    it('links to Stats, and every number card leads somewhere', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      fireEvent.click(
        await screen.findByRole('button', { name: 'View stats' })
      );
      expect(window.location.hash).toBe('#stats');

      for (const [card, hash] of [
        ['Day Streak', '#stats'],
        ['This Month', '#rankings?type=albums&period=month'],
        ['Collection Played', '#stats'],
        ['Listening Time', '#stats'],
        ['All Time', '#stats'],
      ]) {
        window.location.hash = '#home';
        fireEvent.click(
          screen.getByRole('button', { name: new RegExp(`${card}.*`) })
        );
        expect([card, window.location.hash]).toEqual([card, hash]);
      }

      // The number is part of what a screen reader says, and Space works
      window.location.hash = '#home';
      fireEvent.keyDown(
        screen.getByRole('button', { name: /25%.*Collection Played/ }),
        { key: ' ' }
      );
      expect(window.location.hash).toBe('#stats');

      fireEvent.click(screen.getByRole('button', { name: /New Artists/ }));
      expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('shows quick actions when there are actionable items', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('Quick Actions')).toBeInTheDocument();
      });

      // Should show the action items
      expect(screen.getByText('active seller matches')).toBeInTheDocument();
      expect(
        screen.getByText('active seller matches').previousSibling
      ).toHaveTextContent('2');
    });
  });

  describe('Error Handling', () => {
    it('shows error state when dashboard fails to load', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockRejectedValue(new Error('Network error'));

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('Something went wrong')).toBeInTheDocument();
      });

      expect(screen.getByText('Try Again')).toBeInTheDocument();
    });

    it('allows retry when dashboard fails', async () => {
      const user = userEvent.setup();
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('Try Again')).toBeInTheDocument();
      });

      await user.click(screen.getByText('Try Again'));

      await waitFor(() => {
        expect(screen.getByText('Day Streak')).toBeInTheDocument();
      });

      expect(mockApi.getDashboard).toHaveBeenCalledTimes(2);
    });
  });

  describe('Connection Status', () => {
    it('shows connection status section', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('All services connected')).toBeInTheDocument();
      });
    });
  });

  describe('Empty State', () => {
    it('shows empty state when no listening data', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'discogs_user' },
        lastfm: { authenticated: true, username: 'lastfm_user' },
      };

      const emptyDashboard: DashboardData = {
        errors: {},
        quickStats: {
          currentStreak: 0,
          longestStreak: 0,
          scrobblesThisMonth: 0,
          averageMonthlyScrobbles: 0,
          newArtistsThisMonth: 0,
          collectionCoverageThisMonth: 0,
          listeningHoursThisMonth: 0,
          totalScrobbles: 0,
          nextMilestone: 100,
        },
        quickActions: {
          newSellerMatches: 0,
          missingAlbumsCount: 0,
          wantListCount: 0,
          dustyCornersCount: 0,
        },
        recentAlbums: [],
        monthlyTopArtists: [],
        monthlyTopAlbums: [],
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(authStatus);
      mockApi.getDashboard.mockResolvedValue(emptyDashboard);

      renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(screen.getByText('No listening data yet')).toBeInTheDocument();
      });

      expect(screen.getByText('Browse Collection')).toBeInTheDocument();
    });
  });

  describe('Auth Status Updates', () => {
    it('updates auth status when server check succeeds', async () => {
      const authStatus: AuthStatus = {
        discogs: { authenticated: false, username: undefined },
        lastfm: { authenticated: false, username: undefined },
      };

      const newAuthStatus: AuthStatus = {
        discogs: { authenticated: true, username: 'test_user' },
        lastfm: { authenticated: false, username: undefined },
      };

      mockApi.healthCheck.mockResolvedValue(undefined);
      mockApi.getAuthStatus.mockResolvedValue(newAuthStatus);
      mockApi.getDashboard.mockResolvedValue(createMockDashboardData());

      const { authContextValue } = renderHomePageWithProviders(authStatus);

      await waitFor(() => {
        expect(authContextValue.setAuthStatus).toHaveBeenCalledWith(
          newAuthStatus
        );
      });
    });
  });
});
