import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import React from 'react';

import { AuthProvider } from '../../../src/renderer/context/AuthContext';
import { ToastProvider } from '../../../src/renderer/context/ToastContext';
import CollectionPage from '../../../src/renderer/pages/CollectionPage';
import { ROUTES } from '../../../src/renderer/routes';
import * as apiService from '../../../src/renderer/services/api';
import {
  readCollectionViewSnapshotForReturn,
  recordRouteVisit,
  resetRouteTrackingForTests,
} from '../../../src/renderer/utils/collectionViewSnapshot';
import { AuthStatus, CollectionItem } from '../../../src/shared/types';

// Mock the API service
jest.mock('../../../src/renderer/services/api');

// Create a mock API service instance
const mockApiServiceInstance = {
  getEntireCollection: jest.fn(),
  searchCollectionPaginated: jest.fn(),
  checkForNewItems: jest.fn(),
  updateCacheWithNewItems: jest.fn(),
  clearCollectionCache: jest.fn(),
  getUserCollection: jest.fn(),
  getAuthStatus: jest.fn(),
  testDiscogsConnection: jest.fn(),
  testLastfmConnection: jest.fn(),
  getLastfmSessionKey: jest.fn(),
  prepareTracksFromRelease: jest.fn(),
  scrobbleBatch: jest.fn(),
  getScrobbleProgress: jest.fn(),
  getReleaseDetails: jest.fn(),
  getAlbumPlayCounts: jest.fn(),
  getReleaseRuntimes: jest.fn(),
  getDiscardPileCollectionIds: jest.fn(),
  getCacheProgress: jest.fn(),
  preloadCollection: jest.fn(),
  getMarketplaceStats: jest.fn(),
  addToDiscardPile: jest.fn(),
  getUserPreferences: jest.fn(),
  updateUserPreferences: jest.fn(),
  getExportMeta: jest.fn(),
  exportPocketList: jest.fn(),
};

// Mock the getApiService function to return our mock instance
(apiService.getApiService as jest.Mock).mockReturnValue(mockApiServiceInstance);

// Mock components
jest.mock('../../../src/renderer/components/AlbumCard', () => {
  return function MockAlbumCard({
    item,
    selected,
    onSelect,
    onViewDetails,
  }: any) {
    return (
      <div data-testid={`album-card-${item.id}`}>
        <div>
          {item.release.artist} - {item.release.title}
        </div>
        <button onClick={() => onSelect(item.release.id)}>
          {selected ? 'Deselect' : 'Select'}
        </button>
        <button onClick={() => onViewDetails(item.release)}>
          View Details
        </button>
      </div>
    );
  };
});

jest.mock('../../../src/renderer/components/SearchBar', () => {
  return function MockSearchBar({
    onSearch,
    placeholder,
    disabled,
    defaultValue = '',
  }: any) {
    const [query, setQuery] = React.useState(defaultValue);

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      onSearch(query);
    };

    return (
      <form onSubmit={handleSubmit}>
        <input
          data-testid='search-input'
          type='text'
          placeholder={placeholder}
          disabled={disabled}
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <button type='submit'>Search</button>
      </form>
    );
  };
});

// Mock VirtualizedCollectionGrid to render items directly (virtualizer needs real DOM dimensions)
jest.mock('../../../src/renderer/components/VirtualizedCollectionGrid', () => {
  return function MockVirtualizedCollectionGrid({
    items,
    selectedAlbums,
    onAlbumSelect,
    onViewDetails,
  }: any) {
    return (
      <div className='collection-grid'>
        {items.map((item: any, index: number) => (
          <div
            key={`${item.id}-${item.date_added || index}`}
            data-testid={`album-card-${item.id}`}
          >
            <div>
              {item.release.artist} - {item.release.title}
            </div>
            <button onClick={() => onAlbumSelect(item.release.id)}>
              {selectedAlbums.has(item.release.id) ? 'Deselect' : 'Select'}
            </button>
            <button onClick={() => onViewDetails(item.release, item)}>
              View Details
            </button>
          </div>
        ))}
      </div>
    );
  };
});

// Mock IntersectionObserver for useInfiniteScroll hook
const mockIntersectionObserver = jest.fn();
mockIntersectionObserver.mockReturnValue({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
});
window.IntersectionObserver = mockIntersectionObserver;

// Mock AppContext
const mockUseApp = {
  state: { serverUrl: 'http://localhost:3001' },
  dispatch: jest.fn(),
};

jest.mock('../../../src/renderer/context/AppContext', () => ({
  useApp: () => mockUseApp,
}));

// Navigation tests use window.location.hash which is supported in JSDOM

const mockLocalStorage = {
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  clear: jest.fn(),
  length: 0,
  key: jest.fn(),
};

Object.defineProperty(window, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
});

// Mock collection data
const mockCollectionItems: CollectionItem[] = [
  {
    id: 1,
    release: {
      id: 101,
      title: 'Album A',
      artist: 'Artist A',
      year: 2020,
      format: ['Vinyl'],
      label: ['Label A'],
      cover_image: 'cover1.jpg',
      resource_url: 'https://api.discogs.com/releases/101',
    },
    date_added: '2023-01-01T00:00:00Z',
  },
  {
    id: 2,
    release: {
      id: 102,
      title: 'Album B',
      artist: 'Artist B',
      year: 2021,
      format: ['CD'],
      label: ['Label B'],
      cover_image: 'cover2.jpg',
      resource_url: 'https://api.discogs.com/releases/102',
    },
    date_added: '2023-01-02T00:00:00Z',
  },
  {
    id: 3,
    release: {
      id: 103,
      title: 'Album C',
      artist: 'Artist C',
      year: 2019,
      format: ['Vinyl', 'LP'],
      label: ['Label C'],
      cover_image: 'cover3.jpg',
      resource_url: 'https://api.discogs.com/releases/103',
    },
    date_added: '2023-01-03T00:00:00Z',
  },
];

// Mock collection with missing data for edge cases
const mockCollectionWithMissingData: CollectionItem[] = [
  {
    id: 1,
    release: {
      id: 101,
      title: '',
      artist: '',
      year: undefined,
      format: ['Vinyl'],
      label: ['Label A'],
      cover_image: 'cover1.jpg',
      resource_url: 'https://api.discogs.com/releases/101',
    },
    date_added: '',
  },
  {
    id: 2,
    release: {
      id: 102,
      title: 'Album B',
      artist: 'Artist B',
      year: 2021,
      format: ['CD'],
      label: ['Label B'],
      cover_image: 'cover2.jpg',
      resource_url: 'https://api.discogs.com/releases/102',
    },
    date_added: '2023-01-02T00:00:00Z',
  },
];

const mockAuthStatus: AuthStatus = {
  discogs: { authenticated: true, username: 'testuser' },
  lastfm: { authenticated: true, username: 'testuser' },
};

const mockAuthContext = {
  authStatus: mockAuthStatus,
  setAuthStatus: jest.fn(),
};

const renderWithProviders = (component: React.ReactElement) => {
  return render(
    <AuthProvider value={mockAuthContext}>
      <ToastProvider>{component}</ToastProvider>
    </AuthProvider>
  );
};

describe('CollectionPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Clear localStorage mock calls
    mockLocalStorage.getItem.mockClear();
    mockLocalStorage.setItem.mockClear();
    mockLocalStorage.removeItem.mockClear();
    mockLocalStorage.clear.mockClear();

    // Ensure our mock is properly attached to window.localStorage
    Object.defineProperty(window, 'localStorage', {
      value: mockLocalStorage,
      writable: true,
    });

    mockApiServiceInstance.getEntireCollection.mockResolvedValue({
      success: true,
      data: mockCollectionItems,
    });
    mockApiServiceInstance.searchCollectionPaginated.mockResolvedValue({
      items: mockCollectionItems,
      total: mockCollectionItems.length,
      totalPages: 1,
      page: 1,
      perPage: 50,
    });
    mockApiServiceInstance.checkForNewItems.mockResolvedValue({
      success: true,
      data: { newItemsCount: 0 },
    });
    mockApiServiceInstance.updateCacheWithNewItems.mockResolvedValue({
      success: true,
      data: { newItemsAdded: 0 },
    });
    mockApiServiceInstance.clearCollectionCache.mockResolvedValue(undefined);
    mockApiServiceInstance.getUserCollection.mockResolvedValue({
      success: true,
      data: mockCollectionItems,
    });
    mockApiServiceInstance.getAlbumPlayCounts.mockResolvedValue({
      results: [],
    });
    mockApiServiceInstance.getDiscardPileCollectionIds.mockResolvedValue([]);
    mockApiServiceInstance.getCacheProgress.mockResolvedValue({
      status: 'completed',
    });
    mockApiServiceInstance.preloadCollection.mockResolvedValue(undefined);
    mockApiServiceInstance.getMarketplaceStats.mockResolvedValue(null);
    mockApiServiceInstance.addToDiscardPile.mockResolvedValue(undefined);
    mockApiServiceInstance.getUserPreferences.mockResolvedValue({
      defaultTimestamp: 'now',
      batchSize: 50,
      autoScrobble: false,
      historyDefaultTab: 'lastfm',
      collectionPresets: [],
    });
    mockApiServiceInstance.updateUserPreferences.mockResolvedValue(undefined);
    mockApiServiceInstance.getExportMeta.mockReturnValue(new Promise(() => {}));
  });

  describe('Pocket List', () => {
    it('opens the Pocket List dialog preselected to the collection', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /Pocket List/ }));

      const dialog = await screen.findByRole('dialog', {
        name: 'Pocket List PDF',
      });
      expect(within(dialog).getByLabelText('Collection')).toBeChecked();
      expect(mockApiServiceInstance.getExportMeta).toHaveBeenCalled();
    });
  });

  describe('Authentication', () => {
    it('shows authentication required message when not authenticated', () => {
      const unauthenticatedContext = {
        authStatus: {
          discogs: { authenticated: false, username: '' },
          lastfm: { authenticated: false, username: '' },
        },
        setAuthStatus: jest.fn(),
      };

      render(
        <AuthProvider value={unauthenticatedContext}>
          <ToastProvider>
            <CollectionPage />
          </ToastProvider>
        </AuthProvider>
      );

      expect(
        screen.getByText(/Please authenticate with Discogs/)
      ).toBeInTheDocument();
    });

    it('loads collection when authenticated', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });
    });
  });

  describe('Collection Loading', () => {
    it('shows loading state while fetching collection', () => {
      mockApiServiceInstance.getEntireCollection.mockImplementation(
        () => new Promise(() => {})
      );

      renderWithProviders(<CollectionPage />);

      expect(
        document.querySelector('.skeleton-collection-grid')
      ).toBeInTheDocument();
    });

    it('displays collection items when loaded', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
        expect(screen.getByText('Artist B - Album B')).toBeInTheDocument();
        expect(screen.getByText('Artist C - Album C')).toBeInTheDocument();
      });
    });

    it('displays error message when loading fails', async () => {
      mockApiServiceInstance.getEntireCollection.mockRejectedValue(
        new Error('API Error')
      );

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('API Error')).toBeInTheDocument();
      });
    });

    it('allows retry when loading fails', async () => {
      mockApiServiceInstance.getEntireCollection.mockRejectedValueOnce(
        new Error('API Error')
      );

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('API Error')).toBeInTheDocument();
      });

      const retryButton = screen.getByRole('button', { name: /Retry/ });
      await userEvent.click(retryButton);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });
    });
  });

  describe('Search Functionality', () => {
    it('allows searching the collection', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const searchInput = screen.getByTestId('search-input');
      await userEvent.type(searchInput, 'Artist A');

      const searchButton = screen.getByText('Search');
      await userEvent.click(searchButton);

      await waitFor(() => {
        expect(
          mockApiServiceInstance.searchCollectionPaginated
        ).toHaveBeenCalledWith('testuser', 'Artist A', 1, 50);
      });
    });

    it('keeps the search box usable while a search is running', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      // A search that never finishes
      mockApiServiceInstance.searchCollectionPaginated.mockReturnValue(
        new Promise(() => {})
      );
      const searchInput = screen.getByTestId('search-input');
      await userEvent.type(searchInput, 'Artist');
      await userEvent.click(screen.getByText('Search'));

      await waitFor(() => {
        expect(
          mockApiServiceInstance.searchCollectionPaginated
        ).toHaveBeenCalledWith('testuser', 'Artist', 1, 50);
      });
      // A disabled input loses focus and drops what is typed
      expect(searchInput).not.toBeDisabled();
    });

    it('clears search when query is empty', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const searchInput = screen.getByTestId('search-input');
      await userEvent.clear(searchInput);

      const searchButton = screen.getByText('Search');
      await userEvent.click(searchButton);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });
    });
  });

  describe('Sorting', () => {
    it('allows changing sort criteria', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'title');

      expect(sortSelect).toHaveValue('title');
    });

    it('allows toggling sort order', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortOrderButton = screen.getByRole('button', { name: /↑/ });
      await userEvent.click(sortOrderButton);

      expect(screen.getByRole('button', { name: /↓/ })).toBeInTheDocument();
    });
  });

  describe('Selection', () => {
    it('allows selecting individual albums', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const selectButtons = screen.getAllByText('Select');
      await userEvent.click(selectButtons[0]);

      expect(screen.getByText('Deselect')).toBeInTheDocument();
    });

    it('allows selecting all albums', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const selectAllButton = screen.getByRole('button', {
        name: /^Select All$/,
      });
      await userEvent.click(selectAllButton);

      const deselectButtons = screen.getAllByText('Deselect');
      expect(deselectButtons).toHaveLength(3);
    });

    it('shows floating action bar when albums are selected', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const selectButtons = screen.getAllByText('Select');
      await userEvent.click(selectButtons[0]);

      // Floating action bar should appear with selection count and buttons
      expect(screen.getByText('1 album selected')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /^Scrobble$/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Clear Selection/ })
      ).toBeInTheDocument();
    });

    it('navigates to scrobble page when scrobble button is clicked', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const selectButtons = screen.getAllByText('Select');
      await userEvent.click(selectButtons[0]);

      const scrobbleButton = screen.getByRole('button', { name: /^Scrobble$/ });
      await userEvent.click(scrobbleButton);

      expect(window.location.hash).toBe('#scrobble');
    });

    it('clears selection when Clear Selection is clicked', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const selectButtons = screen.getAllByText('Select');
      await userEvent.click(selectButtons[0]);

      // Floating action bar should be visible
      expect(screen.getByText('1 album selected')).toBeInTheDocument();

      // Click Clear Selection
      const clearButton = screen.getByRole('button', {
        name: /Clear Selection/,
      });
      await userEvent.click(clearButton);

      // Floating action bar should disappear
      expect(screen.queryByText('1 album selected')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Clear Selection/ })
      ).not.toBeInTheDocument();
    });
  });

  describe('Cache Management', () => {
    it('shows cache management buttons', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      expect(
        screen.getByRole('button', { name: /Check for New Items/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Force Reload/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Clear Cache/ })
      ).toBeInTheDocument();
    });

    it('allows checking for new items', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(mockApiServiceInstance.checkForNewItems).toHaveBeenCalledWith(
          'testuser'
        );
      });
    });

    it('shows update button when new items are found', async () => {
      mockApiServiceInstance.checkForNewItems.mockResolvedValue({
        success: true,
        data: { newItemsCount: 5 },
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(
          screen.getByText('Update with New Items (5)')
        ).toBeInTheDocument();
      });
    });

    it('allows force reloading cache', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const forceReloadButton = screen.getByRole('button', {
        name: /Force Reload/,
      });
      await userEvent.click(forceReloadButton);

      await waitFor(() => {
        expect(mockApiServiceInstance.getEntireCollection).toHaveBeenCalledWith(
          'testuser',
          true
        );
      });
    });

    it('allows clearing cache', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const clearButton = screen.getByRole('button', { name: /Clear Cache/ });
      await userEvent.click(clearButton);

      await waitFor(() => {
        expect(mockApiServiceInstance.clearCollectionCache).toHaveBeenCalled();
      });
    });
  });

  describe('Infinite Scroll', () => {
    it('shows album count for large collections in browse mode', async () => {
      const largeCollection = Array.from({ length: 50 }, (_, i) => ({
        id: i + 1,
        release: {
          id: i + 101,
          title: `Album ${i + 1}`,
          artist: `Artist ${i + 1}`,
          year: 2020 + i,
          format: ['Vinyl'],
          label: ['Label A'],
          cover_image: 'cover.jpg',
        },
        date_added: '2023-01-01T00:00:00Z',
      }));

      mockApiServiceInstance.getEntireCollection.mockResolvedValue({
        success: true,
        data: largeCollection,
      });

      renderWithProviders(<CollectionPage />);

      // Browse mode uses virtualization, should show item count
      await waitFor(() => {
        expect(screen.getByText(/50 items/)).toBeInTheDocument();
      });
    });

    it('loads large collections with infinite scroll', async () => {
      const largeCollection = Array.from({ length: 150 }, (_, i) => ({
        id: i + 1,
        release: {
          id: i + 101,
          title: `Album ${i + 1}`,
          artist: `Artist ${i + 1}`,
          year: 2020 + i,
          format: ['Vinyl'],
          label: ['Label A'],
          cover_image: 'cover.jpg',
        },
        date_added: '2023-01-01T00:00:00Z',
      }));

      mockApiServiceInstance.getEntireCollection.mockResolvedValue({
        success: true,
        data: largeCollection,
      });

      renderWithProviders(<CollectionPage />);

      // Browse mode uses virtualization, should show item count
      await waitFor(() => {
        expect(screen.getByText(/150 items/)).toBeInTheDocument();
      });
    });
  });

  describe('View Details', () => {
    it('allows viewing album details', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const viewDetailsButtons = screen.getAllByText('View Details');
      await userEvent.click(viewDetailsButtons[0]);

      // Wait for localStorage operations to complete
      await waitFor(() => {
        expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
          'selectedRelease',
          JSON.stringify({
            id: mockCollectionItems[0].release.id,
            artist: mockCollectionItems[0].release.artist,
            title: mockCollectionItems[0].release.title,
          })
        );
      });

      expect(window.location.hash).toMatch(
        new RegExp(
          `^#release-details\\?id=${mockCollectionItems[0].release.id}&from=`
        )
      );
    });
  });

  describe('Restoring view after returning from album details', () => {
    beforeEach(() => {
      sessionStorage.clear();
      resetRouteTrackingForTests();
    });

    const searchAndOpenAlbum = async () => {
      mockApiServiceInstance.searchCollectionPaginated.mockResolvedValue({
        items: mockCollectionItems,
        total: 150,
        totalPages: 3,
        page: 1,
        perPage: 50,
      });
      recordRouteVisit(ROUTES.COLLECTION);
      const { unmount } = renderWithProviders(<CollectionPage />);
      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      await userEvent.type(screen.getByTestId('search-input'), 'Artist B');
      await userEvent.click(screen.getByText('Search'));
      await waitFor(() => {
        expect(
          mockApiServiceInstance.searchCollectionPaginated
        ).toHaveBeenCalledWith('testuser', 'Artist B', 1, 50);
      });
      await userEvent.click(screen.getByRole('button', { name: /Next/ }));
      await waitFor(() => {
        expect(
          mockApiServiceInstance.searchCollectionPaginated
        ).toHaveBeenCalledWith('testuser', 'Artist B', 2, 50);
      });

      await userEvent.click(screen.getAllByText('View Details')[0]);
      unmount();
      recordRouteVisit(ROUTES.RELEASE_DETAILS);
    };

    it('restores the search and results page when coming straight back from the album', async () => {
      await searchAndOpenAlbum();
      mockApiServiceInstance.searchCollectionPaginated.mockClear();

      renderWithProviders(<CollectionPage />);
      recordRouteVisit(ROUTES.COLLECTION);

      expect(screen.getByTestId('search-input')).toHaveValue('Artist B');
      await waitFor(() => {
        expect(
          mockApiServiceInstance.searchCollectionPaginated
        ).toHaveBeenCalledWith('testuser', 'Artist B', 2, 50);
      });
      // Re-submitting the unchanged query must not reset to page 1
      await userEvent.click(screen.getByText('Search'));
      expect(
        mockApiServiceInstance.searchCollectionPaginated
      ).not.toHaveBeenCalledWith('testuser', 'Artist B', 1, 50);
      // Snapshot is single-use
      expect(readCollectionViewSnapshotForReturn()).toBeNull();
    });

    it('starts fresh when arriving from another page', async () => {
      await searchAndOpenAlbum();
      recordRouteVisit(ROUTES.HOME);
      mockApiServiceInstance.searchCollectionPaginated.mockClear();

      renderWithProviders(<CollectionPage />);
      recordRouteVisit(ROUTES.COLLECTION);

      expect(screen.getByTestId('search-input')).toHaveValue('');
      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });
      expect(
        mockApiServiceInstance.searchCollectionPaginated
      ).not.toHaveBeenCalled();
    });
  });

  describe('Cache Status Indicators', () => {
    it('shows cache status when using cached data', async () => {
      mockApiServiceInstance.getEntireCollection.mockResolvedValue({
        success: true,
        data: mockCollectionItems,
        cacheStatus: 'cached',
        message: 'Using cached data',
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        const elements = screen.getAllByText((content, element) => {
          return element?.textContent?.includes('Using cached data') || false;
        });
        expect(elements.length).toBeGreaterThan(0);
      });
    });

    it('shows refreshing status when cache is expired', async () => {
      mockApiServiceInstance.getEntireCollection.mockResolvedValue({
        success: true,
        data: mockCollectionItems,
        cacheStatus: 'refreshing',
        refreshing: true,
        message: 'Refreshing cache...',
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        const elements = screen.getAllByText((content, element) => {
          return element?.textContent?.includes('Refreshing cache...') || false;
        });
        expect(elements.length).toBeGreaterThan(0);
      });
    });
  });

  describe('Advanced Error Handling', () => {
    it('handles error when checking for new items fails', async () => {
      mockApiServiceInstance.checkForNewItems.mockRejectedValue(
        new Error('Check failed')
      );

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(screen.getByText('Check failed')).toBeInTheDocument();
      });
    });

    it('handles error when checking for new items fails with non-Error exception', async () => {
      mockApiServiceInstance.checkForNewItems.mockRejectedValue('String error');

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(
          screen.getByText('Failed to check for new items')
        ).toBeInTheDocument();
      });
    });

    it('handles error when updating cache with new items fails', async () => {
      mockApiServiceInstance.checkForNewItems.mockResolvedValue({
        success: true,
        data: { newItemsCount: 5 },
      });
      mockApiServiceInstance.updateCacheWithNewItems.mockRejectedValue(
        new Error('Update failed')
      );

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(
          screen.getByText('Update with New Items (5)')
        ).toBeInTheDocument();
      });

      const updateButton = screen.getByRole('button', {
        name: /Update with New Items \(5\)/,
      });
      await userEvent.click(updateButton);

      await waitFor(() => {
        expect(screen.getByText('Update failed')).toBeInTheDocument();
      });
    });

    it('handles error when updating cache with new items fails with non-Error exception', async () => {
      mockApiServiceInstance.checkForNewItems.mockResolvedValue({
        success: true,
        data: { newItemsCount: 5 },
      });
      mockApiServiceInstance.updateCacheWithNewItems.mockRejectedValue(
        'String error'
      );

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(
          screen.getByText('Update with New Items (5)')
        ).toBeInTheDocument();
      });

      const updateButton = screen.getByRole('button', {
        name: /Update with New Items \(5\)/,
      });
      await userEvent.click(updateButton);

      await waitFor(() => {
        expect(
          screen.getByText('Failed to update cache with new items')
        ).toBeInTheDocument();
      });
    });
  });

  describe('Advanced Sorting Functionality', () => {
    it('sorts by title correctly', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'title');

      expect(sortSelect).toHaveValue('title');
    });

    it('sorts by year correctly', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'year');

      expect(sortSelect).toHaveValue('year');
    });

    it('sorts by date added correctly', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'date_added');

      expect(sortSelect).toHaveValue('date_added');
    });

    it('handles sorting with missing data gracefully', async () => {
      const mockCollectionWithMissingData = [
        {
          id: 1,
          release: {
            id: 101,
            title: '',
            artist: '',
            year: undefined,
            format: ['Vinyl'],
            label: ['Label A'],
            cover_image: 'cover1.jpg',
          },
          date_added: '',
        },
        {
          id: 2,
          release: {
            id: 102,
            title: 'Album B',
            artist: 'Artist B',
            year: 2021,
            format: ['CD'],
            label: ['Label B'],
            cover_image: 'cover2.jpg',
          },
          date_added: '2023-01-02T00:00:00Z',
        },
      ];

      mockApiServiceInstance.getEntireCollection.mockResolvedValue({
        success: true,
        data: mockCollectionWithMissingData,
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist B - Album B')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'title');

      expect(sortSelect).toHaveValue('title');
    });
  });

  describe('Empty Collection States', () => {
    it('shows empty collection message when no items', async () => {
      mockApiServiceInstance.getEntireCollection.mockResolvedValue({
        success: true,
        data: [],
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(
          screen.getByText('No items in your collection')
        ).toBeInTheDocument();
      });
    });

    it('shows no search results message', async () => {
      // Set up the mock response before user interaction
      mockApiServiceInstance.searchCollectionPaginated.mockResolvedValue({
        items: [],
        total: 0,
        totalPages: 0,
        page: 1,
        perPage: 50,
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const searchInput = screen.getByTestId('search-input');
      await userEvent.type(searchInput, 'Nonexistent Artist');

      const searchButton = screen.getByText('Search');
      await userEvent.click(searchButton);

      await waitFor(() => {
        const elements = screen.getAllByText((content, element) => {
          return (
            element?.textContent?.includes(
              'No results found for "Nonexistent Artist"'
            ) || false
          );
        });
        expect(elements.length).toBeGreaterThan(0);
      });
    });
  });

  describe('Search Pagination', () => {
    it('handles search pagination correctly', async () => {
      const searchResults = Array.from({ length: 50 }, (_, i) => ({
        id: i + 1,
        release: {
          id: i + 101,
          title: `Search Album ${i + 1}`,
          artist: `Search Artist ${i + 1}`,
          year: 2020 + i,
          format: ['Vinyl'],
          label: ['Label A'],
          cover_image: 'cover.jpg',
        },
        date_added: '2023-01-01T00:00:00Z',
      }));

      mockApiServiceInstance.searchCollectionPaginated.mockResolvedValue({
        items: searchResults,
        total: 50,
        totalPages: 3,
        page: 1,
        perPage: 50,
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const searchInput = screen.getByTestId('search-input');
      await userEvent.type(searchInput, 'Search');

      const searchButton = screen.getByText('Search');
      await userEvent.click(searchButton);

      await waitFor(() => {
        expect(
          screen.getByText('Page 1 of 3 (50 results)')
        ).toBeInTheDocument();
      });

      const nextButton = screen.getByRole('button', { name: /Next/ });
      await userEvent.click(nextButton);

      await waitFor(() => {
        expect(
          screen.getByText('Page 2 of 3 (50 results)')
        ).toBeInTheDocument();
      });
    });

    it('disables pagination buttons appropriately', async () => {
      const searchResults = Array.from({ length: 10 }, (_, i) => ({
        id: i + 1,
        release: {
          id: i + 101,
          title: `Search Album ${i + 1}`,
          artist: `Search Artist ${i + 1}`,
          year: 2020 + i,
          format: ['Vinyl'],
          label: ['Label A'],
          cover_image: 'cover.jpg',
        },
        date_added: '2023-01-01T00:00:00Z',
      }));

      mockApiServiceInstance.searchCollectionPaginated.mockResolvedValue({
        items: searchResults,
        total: 10,
        totalPages: 1,
        page: 1,
        perPage: 50,
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const searchInput = screen.getByTestId('search-input');
      await userEvent.type(searchInput, 'Search');

      const searchButton = screen.getByText('Search');
      await userEvent.click(searchButton);

      await waitFor(() => {
        const nextButton = screen.getByRole('button', { name: /Next/ });
        expect(nextButton).toBeDisabled();
      });
    });
  });

  describe('Cache Update Success Handling', () => {
    it('shows success message when new items are added', async () => {
      mockApiServiceInstance.checkForNewItems.mockResolvedValue({
        success: true,
        data: { newItemsCount: 3 },
      });
      mockApiServiceInstance.updateCacheWithNewItems.mockResolvedValue({
        success: true,
        data: { newItemsAdded: 3 },
      });
      // Mock the loadCollection call that happens after update
      mockApiServiceInstance.getEntireCollection.mockResolvedValue({
        success: true,
        data: mockCollectionItems,
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(
          screen.getByText('Update with New Items (3)')
        ).toBeInTheDocument();
      });

      const updateButton = screen.getByRole('button', {
        name: /Update with New Items \(3\)/,
      });
      await userEvent.click(updateButton);

      // Verify that the update operation completed successfully by checking that getEntireCollection was called
      await waitFor(() => {
        expect(
          mockApiServiceInstance.updateCacheWithNewItems
        ).toHaveBeenCalledWith('testuser');
        expect(mockApiServiceInstance.getEntireCollection).toHaveBeenCalledWith(
          'testuser',
          false
        );
      });
    });

    it('shows message when no new items are found to add', async () => {
      mockApiServiceInstance.checkForNewItems.mockResolvedValue({
        success: true,
        data: { newItemsCount: 3 },
      });
      mockApiServiceInstance.updateCacheWithNewItems.mockResolvedValue({
        success: true,
        data: { newItemsAdded: 0 },
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const checkButton = screen.getByRole('button', {
        name: /Check for New Items/,
      });
      await userEvent.click(checkButton);

      await waitFor(() => {
        expect(
          screen.getByText('Update with New Items (3)')
        ).toBeInTheDocument();
      });

      const updateButton = screen.getByRole('button', {
        name: /Update with New Items \(3\)/,
      });
      await userEvent.click(updateButton);

      await waitFor(() => {
        const elements = screen.getAllByText((content, element) => {
          return (
            element?.textContent?.includes('No new items were found to add.') ||
            false
          );
        });
        expect(elements.length).toBeGreaterThan(0);
      });
    });
  });

  describe('Scrobbles Sort', () => {
    it('has "Scrobbles (Most Played)" option in sort dropdown', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      const scrobblesOption = sortSelect.querySelector(
        'option[value="scrobbles"]'
      );
      expect(scrobblesOption).toBeInTheDocument();
      expect(scrobblesOption).toHaveTextContent('Scrobbles (Most Played)');
    });

    it('shows "Loading play counts..." when scrobbles sort is selected and play counts are loading', async () => {
      // Make getAlbumPlayCounts hang to simulate loading
      mockApiServiceInstance.getAlbumPlayCounts.mockImplementation(
        () => new Promise(() => {})
      );

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'scrobbles');

      await waitFor(() => {
        expect(screen.getByText('Loading play counts...')).toBeInTheDocument();
      });
    });

    it('does not show "Loading play counts..." when play counts have loaded', async () => {
      mockApiServiceInstance.getAlbumPlayCounts.mockResolvedValue({
        results: [
          {
            artist: 'Artist A',
            title: 'Album A',
            playCount: 50,
            lastPlayed: null,
            matchType: 'exact',
          },
        ],
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'scrobbles');

      // Wait for play counts to finish loading
      await waitFor(() => {
        expect(
          screen.queryByText('Loading play counts...')
        ).not.toBeInTheDocument();
      });
    });

    it('fetches play counts from API when collection loads', async () => {
      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      await waitFor(() => {
        expect(mockApiServiceInstance.getAlbumPlayCounts).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({
              artist: 'Artist A',
              title: 'Album A',
            }),
          ])
        );
      });
    });

    it('does not re-fetch play counts for already cached albums', async () => {
      // First call returns results, caching them
      mockApiServiceInstance.getAlbumPlayCounts.mockResolvedValue({
        results: [
          {
            artist: 'Artist A',
            title: 'Album A',
            playCount: 50,
            lastPlayed: null,
            matchType: 'exact',
          },
          {
            artist: 'Artist B',
            title: 'Album B',
            playCount: 30,
            lastPlayed: null,
            matchType: 'exact',
          },
          {
            artist: 'Artist C',
            title: 'Album C',
            playCount: 10,
            lastPlayed: null,
            matchType: 'exact',
          },
        ],
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      // Wait for initial play counts fetch
      await waitFor(() => {
        expect(mockApiServiceInstance.getAlbumPlayCounts).toHaveBeenCalledTimes(
          1
        );
      });

      // The component eagerly fetches play counts on collection load.
      // Since all albums are now cached, no additional fetch should happen.
      // The mock was called exactly once for the initial batch.
      expect(mockApiServiceInstance.getAlbumPlayCounts).toHaveBeenCalledTimes(
        1
      );
    });

    it('sorts collection by play count when scrobbles sort is selected', async () => {
      mockApiServiceInstance.getAlbumPlayCounts.mockResolvedValue({
        results: [
          {
            artist: 'Artist A',
            title: 'Album A',
            playCount: 10,
            lastPlayed: null,
            matchType: 'exact',
          },
          {
            artist: 'Artist B',
            title: 'Album B',
            playCount: 50,
            lastPlayed: null,
            matchType: 'exact',
          },
          {
            artist: 'Artist C',
            title: 'Album C',
            playCount: 30,
            lastPlayed: null,
            matchType: 'exact',
          },
        ],
      });

      renderWithProviders(<CollectionPage />);

      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      // Wait for play counts to load
      await waitFor(() => {
        expect(mockApiServiceInstance.getAlbumPlayCounts).toHaveBeenCalled();
      });

      const sortSelect = screen.getByDisplayValue('Artist');
      await userEvent.selectOptions(sortSelect, 'scrobbles');

      expect(sortSelect).toHaveValue('scrobbles');
    });
  });

  describe('Runtime Sort', () => {
    it('sorts by record length, unknown lengths last', async () => {
      mockApiServiceInstance.getReleaseRuntimes.mockResolvedValue({
        101: 2400,
        103: 1200,
      });
      renderWithProviders(<CollectionPage />);
      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      await userEvent.selectOptions(
        screen.getByDisplayValue('Artist'),
        'runtime'
      );

      await waitFor(() => {
        expect(
          screen
            .getAllByText(/^Artist [ABC] - Album [ABC]$/)
            .map(el => el.textContent)
        ).toEqual([
          'Artist C - Album C',
          'Artist A - Album A',
          'Artist B - Album B',
        ]);
      });
      expect(
        screen.getByText('1 record without a known length is at the end')
      ).toBeInTheDocument();
      expect(mockApiServiceInstance.getReleaseRuntimes).toHaveBeenCalledTimes(
        1
      );
    });
  });

  describe('Save as crate', () => {
    afterEach(() => {
      window.sessionStorage.clear();
      window.location.hash = '';
    });

    it('is hidden without active filters', async () => {
      renderWithProviders(<CollectionPage />);
      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });
      expect(
        screen.queryByRole('button', { name: /save as crate/i })
      ).not.toBeInTheDocument();
    });

    it('turns the active filters into crate rules and opens the editor', async () => {
      const user = userEvent.setup();
      renderWithProviders(<CollectionPage />);
      await waitFor(() => {
        expect(screen.getByText('Artist A - Album A')).toBeInTheDocument();
      });

      await user.selectOptions(screen.getByLabelText('Format:'), 'Vinyl');
      await user.selectOptions(screen.getByLabelText(/Added:/), 'month');
      await user.click(screen.getByRole('button', { name: /save as crate/i }));

      expect(window.location.hash).toBe('#crates?new=1&from=collection');
      const stored = JSON.parse(
        window.sessionStorage.getItem('crates.pendingRulesFromCollection') ??
          '[]'
      );
      expect(
        stored.map(({ id: _id, ...rule }: { id: string }) => rule)
      ).toEqual([
        { field: 'format', op: 'anyOf', values: ['Vinyl'] },
        { field: 'dateAdded', op: 'withinDays', days: 30 },
      ]);
    });
  });
});
