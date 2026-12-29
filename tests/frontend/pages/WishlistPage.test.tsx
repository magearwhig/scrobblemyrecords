import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import { AppProvider } from '../../../src/renderer/context/AppContext';
import { AuthProvider } from '../../../src/renderer/context/AuthContext';
import WishlistPage, {
  PRICE_POLL_MS,
} from '../../../src/renderer/pages/WishlistPage';
import {
  AlbumPlayCountResult,
  EnrichedWishlistItem,
  LocalWantItem,
  WishlistLowestListing,
  WishlistPriceRefreshStatus,
  WishlistSettings,
  WishlistSyncStatus,
  AuthStatus,
} from '../../../src/shared/types';

// Mock the API service
const mockGetWishlist = jest.fn();
const mockGetWishlistSyncStatus = jest.fn();
const mockGetWishlistSettings = jest.fn();
const mockGetLocalWantList = jest.fn();
const mockStartWishlistSync = jest.fn();
const mockGetMasterVersions = jest.fn();
const mockCheckLocalWantListForVinyl = jest.fn();
const mockRemoveFromLocalWantList = jest.fn();
const mockGetAlbumPlayCounts = jest.fn();
const mockSetWishlistPriceAlert = jest.fn();
const mockRemoveWishlistPriceAlert = jest.fn();
const mockGetWishlistPriceRefreshStatus = jest.fn();
const mockShowToast = jest.fn();
const mockGetExportMeta = jest.fn();
const mockGetWishlistPriorities = jest.fn();
const mockMoveMonitoredToDiscogs = jest.fn();
const mockCheckVinylArrivalsNow = jest.fn();
const mockGetWishlistStoreOrder = jest.fn();

// Return a stable instance, matching the real singleton ApiService
jest.mock('../../../src/renderer/services/api', () => {
  let mockApi: Record<string, jest.Mock> | undefined;
  const getMockApi = () =>
    (mockApi ??= {
      getWishlist: mockGetWishlist,
      getWishlistSyncStatus: mockGetWishlistSyncStatus,
      getWishlistSettings: mockGetWishlistSettings,
      getLocalWantList: mockGetLocalWantList,
      startWishlistSync: mockStartWishlistSync,
      getMasterVersions: mockGetMasterVersions,
      checkLocalWantListForVinyl: mockCheckLocalWantListForVinyl,
      removeFromLocalWantList: mockRemoveFromLocalWantList,
      getAlbumPlayCounts: mockGetAlbumPlayCounts,
      setWishlistPriceAlert: mockSetWishlistPriceAlert,
      removeWishlistPriceAlert: mockRemoveWishlistPriceAlert,
      getWishlistPriceRefreshStatus: mockGetWishlistPriceRefreshStatus,
      getExportMeta: mockGetExportMeta,
      getWishlistPriorities: mockGetWishlistPriorities,
      moveMonitoredToDiscogs: mockMoveMonitoredToDiscogs,
      getWishlistStoreOrder: mockGetWishlistStoreOrder,
    });
  return { getApiService: getMockApi };
});

jest.mock('../../../src/renderer/hooks/useVinylArrivals', () => ({
  checkVinylArrivalsNow: () => mockCheckVinylArrivalsNow(),
}));

jest.mock('../../../src/renderer/components/wishlist/NewReleasesTab', () => ({
  NewReleasesTab: () => <div data-testid='new-releases-tab' />,
}));

jest.mock('../../../src/renderer/context/ToastContext', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

// Mock useNotifications hook
jest.mock('../../../src/renderer/hooks/useNotifications', () => ({
  useNotifications: () => ({
    notifications: [],
    unreadCount: 0,
    addNotification: jest.fn(),
    markAsRead: jest.fn(),
    markAllAsRead: jest.fn(),
    removeNotification: jest.fn(),
    clearAll: jest.fn(),
    isLoaded: true,
  }),
  createSuccessNotification: jest.fn((title, message, action) => ({
    type: 'success',
    title,
    message,
    action,
  })),
}));

const mockWishlistItems: EnrichedWishlistItem[] = [
  {
    id: 1,
    masterId: 12345,
    releaseId: 67890,
    artist: 'Radiohead',
    title: 'OK Computer',
    year: 1997,
    coverImage: 'https://example.com/cover.jpg',
    dateAdded: '2024-01-01',
    vinylStatus: 'has_vinyl',
    vinylVersions: [
      {
        releaseId: 111,
        title: 'OK Computer (2LP)',
        format: ['Vinyl', 'LP'],
        label: 'XL',
        country: 'UK',
        year: 2017,
        hasVinyl: true,
        marketplaceStats: {
          lowestPrice: 25.99,
          medianPrice: 30.0,
          highestPrice: 50.0,
          numForSale: 15,
          currency: 'USD',
          lastFetched: Date.now(),
        },
      },
    ],
    lowestVinylPrice: 25.99,
    priceCurrency: 'USD',
  },
  {
    id: 2,
    masterId: 54321,
    releaseId: 98765,
    artist: 'The Beatles',
    title: 'Abbey Road',
    year: 1969,
    coverImage: 'https://example.com/abbey.jpg',
    dateAdded: '2024-01-02',
    vinylStatus: 'cd_only',
    vinylVersions: [],
  },
];

const mockLocalWantItems: LocalWantItem[] = [
  {
    id: 'local-1',
    artist: 'Bon Iver',
    album: 'For Emma, Forever Ago',
    playCount: 15,
    lastPlayed: Date.now() - 86400000,
    addedAt: Date.now() - 86400000 * 7,
    source: 'discovery',
    vinylStatus: 'unknown',
    notified: false,
  },
];

const mockSyncStatus: WishlistSyncStatus = {
  status: 'completed',
  progress: 100,
  itemsProcessed: 10,
  totalItems: 10,
  vinylChecked: 5,
  lastSyncTimestamp: Date.now() - 3600000,
};

const mockSettings: WishlistSettings = {
  schemaVersion: 1,
  priceThreshold: 50,
  currency: 'USD',
  autoSyncInterval: 7,
  notifyOnVinylAvailable: true,
};

const mockPriceRefreshStatusDone: WishlistPriceRefreshStatus = {
  pressingsTotal: 843,
  pressingsFresh: 843,
  pressingsUnchecked: 0,
  alertsTriggered: 0,
  alertsTotal: 0,
};

const mockListing: WishlistLowestListing = {
  price: 39.28,
  currency: 'USD',
  releaseId: 4242,
  numForSale: 3,
  totalForSale: 17,
  country: 'UK',
  year: 1987,
  format: ['Vinyl', 'LP', 'Album'],
  checkedAt: Date.now() - 2 * 60 * 60 * 1000,
  pressingsChecked: 5,
  pressingsTotal: 5,
};

const createMockAuthContext = (authStatus: AuthStatus) => ({
  authStatus,
  setAuthStatus: jest.fn(),
});

const defaultAuthStatus: AuthStatus = {
  discogs: { authenticated: true, username: 'testuser' },
  lastfm: { authenticated: true, username: 'testuser' },
};

const renderWishlistPage = (authStatus: AuthStatus = defaultAuthStatus) => {
  const authContextValue = createMockAuthContext(authStatus);

  return render(
    <AppProvider>
      <AuthProvider value={authContextValue}>
        <WishlistPage />
      </AuthProvider>
    </AppProvider>
  );
};

describe('WishlistPage', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    // Picking a list puts it in the address; start each test on none
    window.history.replaceState(null, '', '#');
    mockGetWishlist.mockResolvedValue(mockWishlistItems);
    mockGetWishlistSyncStatus.mockResolvedValue(mockSyncStatus);
    mockGetWishlistSettings.mockResolvedValue(mockSettings);
    mockGetLocalWantList.mockResolvedValue(mockLocalWantItems);
    mockStartWishlistSync.mockResolvedValue(mockSyncStatus);
    mockGetMasterVersions.mockResolvedValue([]);
    mockCheckLocalWantListForVinyl.mockResolvedValue([]);
    mockRemoveFromLocalWantList.mockResolvedValue(true);
    mockGetAlbumPlayCounts.mockResolvedValue({ results: [] });
    mockGetWishlistPriceRefreshStatus.mockResolvedValue(
      mockPriceRefreshStatusDone
    );
    mockRemoveWishlistPriceAlert.mockResolvedValue(undefined);
    mockGetExportMeta.mockReturnValue(new Promise(() => {}));
    mockGetWishlistPriorities.mockResolvedValue({ ranked: [], unranked: [] });
    user = userEvent.setup();
  });

  describe('Pocket List', () => {
    it.each([
      ['standalone', false],
      ['embedded', true],
    ])(
      'opens the Pocket List dialog preselected to the wishlist (%s)',
      async (_label, embedded) => {
        render(
          <AppProvider>
            <AuthProvider value={createMockAuthContext(defaultAuthStatus)}>
              <WishlistPage embedded={embedded} />
            </AuthProvider>
          </AppProvider>
        );

        await waitFor(() => {
          expect(screen.getByText('Radiohead')).toBeInTheDocument();
        });
        await user.click(screen.getByRole('button', { name: /Pocket List/ }));

        const dialog = await screen.findByRole('dialog', {
          name: 'Pocket List PDF',
        });
        expect(within(dialog).getByLabelText('Wishlist')).toBeChecked();
        expect(mockGetExportMeta).toHaveBeenCalled();
      }
    );
  });

  it('renders loading state initially', async () => {
    renderWishlistPage();

    expect(document.querySelector('.skeleton-album-card')).toBeInTheDocument();

    await waitFor(() => {
      expect(
        document.querySelector('.skeleton-album-card')
      ).not.toBeInTheDocument();
    });
  });

  it('renders wishlist items after loading', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    expect(screen.getByText('OK Computer')).toBeInTheDocument();
    expect(screen.getByText('The Beatles')).toBeInTheDocument();
    expect(screen.getByText('Abbey Road')).toBeInTheDocument();
  });

  it('displays sync status information', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText(/with vinyl/)).toBeInTheDocument();
    });
  });

  it('shows all tabs', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText(/All \(/)).toBeInTheDocument();
    });

    expect(screen.getByText(/Has Vinyl \(/)).toBeInTheDocument();
    expect(screen.getByText(/CD Only \(/)).toBeInTheDocument();
    expect(screen.getByText(/Affordable \(/)).toBeInTheDocument();
    expect(screen.getByText(/Monitoring \(/)).toBeInTheDocument();
  });

  it('filters items by vinyl status when clicking Has Vinyl tab', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Click the "Has Vinyl" tab
    const hasVinylTab = screen.getByText(/Has Vinyl \(/);
    await user.click(hasVinylTab);

    // Should show Radiohead (has vinyl) but not Beatles (cd_only)
    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });
  });

  it('filters items by CD only status when clicking CD Only tab', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('The Beatles')).toBeInTheDocument();
    });

    // Click the "CD Only" tab
    const cdOnlyTab = screen.getByText(/CD Only \(/);
    await user.click(cdOnlyTab);

    // Should show Beatles (cd_only)
    await waitFor(() => {
      expect(screen.getByText('The Beatles')).toBeInTheDocument();
    });
  });

  it('shows local want list when clicking Monitoring tab', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Click the "Monitoring" tab
    const monitoringTab = screen.getByText(/Monitoring \(/);
    await user.click(monitoringTab);

    // Should show local want list item
    await waitFor(() => {
      expect(screen.getByText('Bon Iver')).toBeInTheDocument();
    });
    expect(screen.getByText('For Emma, Forever Ago')).toBeInTheDocument();
  });

  describe('plays on the Monitoring tab', () => {
    const openMonitoring = async () => {
      const user = userEvent.setup();
      renderWishlistPage();
      await screen.findByText('Radiohead');
      await user.click(screen.getByText(/Monitoring \(/));
      await screen.findByText('Bon Iver');
    };
    const live = (playCount: number) =>
      mockGetAlbumPlayCounts.mockImplementation(
        async (albums: Array<{ artist: string; title: string }>) => ({
          results: albums.map(album => ({
            ...album,
            playCount: album.artist === 'Bon Iver' ? playCount : 0,
            lastPlayed: null,
            matchType: 'exact',
          })),
        })
      );

    it('are the current count, not the one saved when it was added', async () => {
      live(135);
      await openMonitoring();

      expect(await screen.findByText('135 plays')).toBeInTheDocument();
      expect(screen.queryByText('15 plays')).not.toBeInTheDocument();
    });

    it('show nothing when the current count is zero', async () => {
      live(0);
      await openMonitoring();

      await waitFor(() =>
        expect(screen.queryByText('15 plays')).not.toBeInTheDocument()
      );
    });

    it('fall back to the saved count when the current one fails', async () => {
      mockGetAlbumPlayCounts.mockRejectedValue(new Error('offline'));
      await openMonitoring();

      expect(await screen.findByText('15 plays')).toBeInTheDocument();
    });
  });

  it('triggers sync when clicking Sync button', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Sync Wishlist')).toBeInTheDocument();
    });

    const syncButton = screen.getByText('Sync Wishlist');
    await user.click(syncButton);

    expect(mockStartWishlistSync).toHaveBeenCalled();
  });

  it('handles sync errors gracefully', async () => {
    mockStartWishlistSync.mockRejectedValue(new Error('Sync failed'));

    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Sync Wishlist')).toBeInTheDocument();
    });

    const syncButton = screen.getByText('Sync Wishlist');
    await user.click(syncButton);

    await waitFor(() => {
      expect(screen.getByText('Sync failed')).toBeInTheDocument();
    });
  });

  it('handles API errors on initial load', async () => {
    mockGetWishlist.mockRejectedValue(new Error('Failed to load'));

    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Failed to load')).toBeInTheDocument();
    });
  });

  it('shows empty state when wishlist is empty', async () => {
    mockGetWishlist.mockResolvedValue([]);
    mockGetLocalWantList.mockResolvedValue([]);

    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText(/Your wishlist is empty/)).toBeInTheDocument();
    });
  });

  it('displays price information for vinyl items', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // The lowest-listing line replaces the old "From:" price on wantlist cards
    expect(screen.queryByText(/From:/)).not.toBeInTheDocument();
    expect(
      screen.getAllByText(/Price not checked yet|Lowest|None for sale/).length
    ).toBeGreaterThan(0);
  });

  it('has sort options', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    expect(screen.getByText('Sort by:')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Date Added')).toBeInTheDocument();
  });

  it('changes sort order when selecting different option', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const sortSelect = screen.getByDisplayValue('Date Added');
    await user.selectOptions(sortSelect, 'artist');

    expect(screen.getByDisplayValue('Artist')).toBeInTheDocument();
  });

  describe('record store order', () => {
    const storeItems: EnrichedWishlistItem[] = [
      {
        id: 31,
        masterId: 310,
        releaseId: 3100,
        artist: 'The Beatles',
        title: 'Abbey Road',
        dateAdded: '2024-01-01T00:00:00Z',
        vinylStatus: 'has_vinyl',
        vinylVersions: [],
      },
      {
        id: 32,
        masterId: 320,
        releaseId: 3200,
        artist: 'Elliott Smith',
        title: 'XO',
        dateAdded: '2024-03-01T00:00:00Z',
        vinylStatus: 'has_vinyl',
        vinylVersions: [],
      },
      {
        id: 33,
        masterId: 330,
        releaseId: 3300,
        artist: 'Radiohead',
        title: 'Kid A',
        dateAdded: '2024-02-01T00:00:00Z',
        vinylStatus: 'has_vinyl',
        vinylVersions: [],
      },
    ];
    const shownArtists = (container: HTMLElement) =>
      Array.from(container.querySelectorAll('.wishlist-card-artist')).map(
        el => el.textContent
      );

    beforeEach(() => {
      mockGetWishlist.mockResolvedValue(storeItems);
      mockGetLocalWantList.mockResolvedValue([]);
    });

    it('sorts the wishlist the way the Pocket List files it', async () => {
      mockGetWishlistStoreOrder.mockResolvedValue({
        order: ['discogs-want:31', 'discogs-want:33', 'discogs-want:32'],
        hipHop: 0,
      });
      const { container } = renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });

      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');

      await waitFor(() => {
        expect(shownArtists(container)).toEqual([
          'The Beatles',
          'Radiohead',
          'Elliott Smith',
        ]);
      });
      expect(mockGetWishlistStoreOrder).toHaveBeenCalledTimes(1);
    });

    it('says hip hop comes first when the order has a Hip Hop shelf', async () => {
      mockGetWishlistStoreOrder.mockResolvedValue({
        order: ['discogs-want:32', 'discogs-want:31', 'discogs-want:33'],
        hipHop: 1,
      });
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });

      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');

      expect(
        await screen.findByText('Hip hop first, then everything else, each A–Z')
      ).toBeInTheDocument();
    });

    it('gives no hint when the hip hop records are not on screen', async () => {
      mockGetLocalWantList.mockResolvedValue([
        { ...mockLocalWantItems[0], id: 'local-9', artist: 'Run The Jewels' },
      ]);
      mockGetWishlistStoreOrder.mockResolvedValue({
        order: [
          'local-want:local-9',
          'discogs-want:31',
          'discogs-want:33',
          'discogs-want:32',
        ],
        hipHop: 1,
      });
      const { container } = renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });
      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');
      await waitFor(() => {
        expect(shownArtists(container)[0]).toBe('The Beatles');
      });
      expect(screen.queryByText(/Hip hop first/)).not.toBeInTheDocument();
    });

    it('gives no hint when nothing is hip hop', async () => {
      mockGetWishlistStoreOrder.mockResolvedValue({
        order: ['discogs-want:31', 'discogs-want:33', 'discogs-want:32'],
        hipHop: 0,
      });
      const { container } = renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });
      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');
      await waitFor(() => {
        expect(shownArtists(container)[0]).toBe('The Beatles');
      });
      expect(screen.queryByText(/Hip hop first/)).not.toBeInTheDocument();
    });

    it('does not ask for the order until it is chosen', async () => {
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });
      expect(mockGetWishlistStoreOrder).not.toHaveBeenCalled();
    });

    it('files a monitored album by its own id', async () => {
      mockGetLocalWantList.mockResolvedValue([
        { ...mockLocalWantItems[0], id: 'local-9', artist: 'Bon Iver' },
      ]);
      mockGetWishlistStoreOrder.mockResolvedValue({
        order: [
          'discogs-want:31',
          'local-want:local-9',
          'discogs-want:33',
          'discogs-want:32',
        ],
        hipHop: 0,
      });
      const { container } = renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });
      await user.click(screen.getByLabelText(/Include monitored/));
      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');

      await waitFor(() => {
        expect(shownArtists(container)).toEqual([
          'The Beatles',
          'Bon Iver',
          'Radiohead',
          'Elliott Smith',
        ]);
      });
    });

    it('puts records the order does not know yet last, by artist', async () => {
      mockGetWishlistStoreOrder.mockResolvedValue({
        order: ['discogs-want:32'],
        hipHop: 0,
      });
      const { container } = renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });

      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');

      await waitFor(() => {
        expect(shownArtists(container)).toEqual([
          'Elliott Smith',
          'Radiohead',
          'The Beatles',
        ]);
      });
    });

    it('says it once while the list refreshes in the background', async () => {
      const setIntervalSpy = jest.spyOn(window, 'setInterval');
      try {
        mockGetWishlistStoreOrder.mockRejectedValue(new Error('down'));
        mockGetWishlist
          .mockResolvedValueOnce(storeItems)
          .mockResolvedValue([...storeItems]);
        renderWishlistPage();
        await waitFor(() => {
          expect(screen.getByText('Kid A')).toBeInTheDocument();
        });
        await user.selectOptions(
          screen.getByDisplayValue('Date Added'),
          'store'
        );
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledTimes(1));

        // The quiet price poll replaces the items, so the order is asked again
        const poll = setIntervalSpy.mock.calls.find(
          call => typeof call[1] === 'number' && call[1] >= PRICE_POLL_MS
        );
        await act(async () => {
          (poll![0] as () => void)();
        });
        await waitFor(() =>
          expect(mockGetWishlistStoreOrder).toHaveBeenCalledTimes(2)
        );
        expect(mockShowToast).toHaveBeenCalledTimes(1);
      } finally {
        setIntervalSpy.mockRestore();
      }
    });

    it('says nothing when the order fails after another sort was chosen', async () => {
      let fail: (error: Error) => void = () => undefined;
      mockGetWishlistStoreOrder.mockReturnValue(
        new Promise((_resolve, reject) => {
          fail = reject;
        })
      );
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });
      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');
      await user.selectOptions(
        screen.getByDisplayValue('Record Store Order'),
        'artist'
      );

      await act(async () => {
        fail(new Error('down'));
      });

      expect(mockShowToast).not.toHaveBeenCalled();
      expect(
        screen.queryByText('Loading record store order...')
      ).not.toBeInTheDocument();
    });

    it('says so and sorts by artist when the order cannot be read', async () => {
      mockGetWishlistStoreOrder.mockRejectedValue(new Error('down'));
      const { container } = renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Kid A')).toBeInTheDocument();
      });

      await user.selectOptions(screen.getByDisplayValue('Date Added'), 'store');

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith(
          'error',
          expect.stringMatching(/record store order/)
        );
      });
      expect(shownArtists(container)).toEqual([
        'Elliott Smith',
        'Radiohead',
        'The Beatles',
      ]);
    });
  });

  it('shows Check for Vinyl button in Monitoring tab', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const monitoringTab = screen.getByText(/Monitoring \(/);
    await user.click(monitoringTab);

    await waitFor(() => {
      expect(screen.getByText('Check for Vinyl')).toBeInTheDocument();
    });
  });

  it('checks vinyl availability when clicking Check for Vinyl', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const monitoringTab = screen.getByText(/Monitoring \(/);
    await user.click(monitoringTab);

    await waitFor(() => {
      expect(screen.getByText('Check for Vinyl')).toBeInTheDocument();
    });

    const checkButton = screen.getByText('Check for Vinyl');
    await user.click(checkButton);

    expect(mockCheckLocalWantListForVinyl).toHaveBeenCalled();
  });

  describe('a Monitoring album that has vinyl', () => {
    const exhibitA: LocalWantItem = {
      id: 'local-exhibit',
      artist: 'the features',
      album: 'exhibit a',
      playCount: 96,
      lastPlayed: 1,
      addedAt: 1,
      source: 'discovery',
      masterId: 136542,
      vinylStatus: 'has_vinyl',
      notified: false,
    };

    const openMonitoring = async () => {
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });
      await user.click(screen.getByText(/Monitoring \(/));
    };

    beforeEach(() => {
      mockGetLocalWantList.mockResolvedValue([exhibitA]);
    });

    it('moves to the Discogs wishlist', async () => {
      mockMoveMonitoredToDiscogs.mockResolvedValue({
        releaseId: 36962817,
        alreadyOnWishlist: false,
      });
      await openMonitoring();
      mockGetLocalWantList.mockResolvedValue([]);

      await user.click(
        await screen.findByRole('button', { name: 'Add to Discogs wishlist' })
      );

      expect(mockMoveMonitoredToDiscogs).toHaveBeenCalledWith('local-exhibit');
      await waitFor(() => {
        expect(
          screen.queryByRole('button', { name: 'Add to Discogs wishlist' })
        ).not.toBeInTheDocument();
      });
      expect(mockShowToast).toHaveBeenCalledWith(
        'success',
        'exhibit a is on your Discogs wishlist'
      );
      // The wishlist is reloaded, so the record shows there
      expect(mockGetWishlist).toHaveBeenCalledTimes(2);
    });

    it('says so when the album was already on the Discogs wishlist', async () => {
      mockMoveMonitoredToDiscogs.mockResolvedValue({
        releaseId: 1,
        alreadyOnWishlist: true,
      });
      await openMonitoring();

      await user.click(
        await screen.findByRole('button', { name: 'Add to Discogs wishlist' })
      );

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith(
          'success',
          'exhibit a was already on your Discogs wishlist, so it is no longer monitored'
        );
      });
    });

    it('keeps the card when the move fails', async () => {
      mockMoveMonitoredToDiscogs.mockRejectedValue(
        new Error('Discogs is down')
      );
      await openMonitoring();

      await user.click(
        await screen.findByRole('button', { name: 'Add to Discogs wishlist' })
      );

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith('error', 'Discogs is down');
      });
      expect(
        screen.getByRole('button', { name: 'Add to Discogs wishlist' })
      ).toBeInTheDocument();
    });

    it('is not offered while an album has no vinyl', async () => {
      mockGetLocalWantList.mockResolvedValue([
        { ...exhibitA, vinylStatus: 'cd_only' },
      ]);
      await openMonitoring();

      await screen.findByText('Check for Vinyl');
      expect(
        screen.queryByRole('button', { name: 'Add to Discogs wishlist' })
      ).not.toBeInTheDocument();
    });
  });

  it('tells the bell to look for first vinyl after Check for Vinyl', async () => {
    mockCheckLocalWantListForVinyl.mockResolvedValue([
      { ...mockLocalWantItems[0], vinylStatus: 'has_vinyl' },
    ]);
    renderWishlistPage();
    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });
    await user.click(screen.getByText(/Monitoring \(/));

    await user.click(await screen.findByText('Check for Vinyl'));

    await waitFor(() => expect(mockCheckVinylArrivalsNow).toHaveBeenCalled());
    expect(mockShowToast).toHaveBeenCalledWith(
      'success',
      'Vinyl found for For Emma, Forever Ago'
    );
  });

  it('follows a notification link while the page is open', async () => {
    window.location.hash = '#marketplace?tab=wishlist';
    try {
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      act(() => {
        window.location.hash = '#marketplace?tab=wishlist&list=new_releases';
        window.dispatchEvent(new Event('hashchange'));
      });

      expect(await screen.findByTestId('new-releases-tab')).toBeInTheDocument();
    } finally {
      window.location.hash = '';
    }
  });

  it('follows the same notification link again after another tab was picked', async () => {
    window.location.hash = '#marketplace?tab=wishlist&list=new_releases';
    try {
      renderWishlistPage();
      await screen.findByTestId('new-releases-tab');
      await user.click(screen.getByText(/Monitoring \(/));
      expect(screen.queryByTestId('new-releases-tab')).not.toBeInTheDocument();
      expect(window.location.hash).toBe(
        '#marketplace?tab=wishlist&list=monitoring'
      );

      act(() => {
        window.location.hash = '#marketplace?tab=wishlist&list=new_releases';
        window.dispatchEvent(new Event('hashchange'));
      });

      expect(await screen.findByTestId('new-releases-tab')).toBeInTheDocument();
    } finally {
      window.location.hash = '';
    }
  });

  it('opens on New Releases from a notification link', async () => {
    window.location.hash = '#marketplace?tab=wishlist&list=new_releases';
    try {
      renderWishlistPage();

      expect(await screen.findByTestId('new-releases-tab')).toBeInTheDocument();
    } finally {
      window.location.hash = '';
    }
  });

  it('shows Versions button for wishlist items', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const versionsButtons = screen.getAllByText('Versions');
    expect(versionsButtons.length).toBeGreaterThan(0);
  });

  it('shows Shop button for items with vinyl', async () => {
    renderWishlistPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Radiohead has vinyl, so should have Shop button
    expect(screen.getByText('Shop')).toBeInTheDocument();
  });

  describe('Priority', () => {
    const want = (
      id: number,
      masterId: number,
      artist: string,
      dateAdded: string
    ): EnrichedWishlistItem => ({
      id,
      masterId,
      releaseId: id * 10,
      artist,
      title: `${artist} Album`,
      dateAdded,
      vinylStatus: 'has_vinyl',
      vinylVersions: [],
    });
    const rankedRecord = (
      key: string,
      rank: number,
      wantIds: number[],
      localIds: string[] = []
    ) => ({
      key,
      rank,
      monitored: localIds.length > 0,
      artist: key,
      title: key,
      wantIds,
      localIds,
    });
    const priorityItems = [
      want(1, 100, 'Newest Unranked', '2026-03-01T00:00:00Z'),
      want(2, 200, 'Older Unranked', '2026-01-01T00:00:00Z'),
      want(3, 300, 'Ranked Second', '2025-01-01T00:00:00Z'),
      want(4, 400, 'Ranked First Old', '2024-01-01T00:00:00Z'),
      want(5, 400, 'Ranked First New', '2024-06-01T00:00:00Z'),
    ];

    const artistOrder = () =>
      [...document.querySelectorAll('.wishlist-card-artist')].map(
        el => el.textContent
      );

    beforeEach(() => {
      mockGetWishlist.mockResolvedValue(priorityItems);
      mockGetLocalWantList.mockResolvedValue([]);
      mockGetWishlistPriorities.mockResolvedValue({
        ranked: [
          rankedRecord('master:400', 1, [4, 5]),
          rankedRecord('master:300', 2, [3]),
        ],
        unranked: [],
      });
    });

    it('sorts ranked records first, pressings together, then the rest by newest', async () => {
      renderWishlistPage();
      await screen.findByText('Ranked Second');
      await user.selectOptions(
        screen.getByDisplayValue('Date Added'),
        'priority'
      );
      expect(artistOrder()).toEqual([
        'Ranked First New',
        'Ranked First Old',
        'Ranked Second',
        'Newest Unranked',
        'Older Unranked',
      ]);
    });

    it('keeps the default sort at Date Added', async () => {
      renderWishlistPage();
      await screen.findByText('Ranked Second');
      expect(artistOrder()[0]).toBe('Newest Unranked');
      expect(screen.getByDisplayValue('Date Added')).toBeInTheDocument();
    });

    it('shows the rank on ranked cards only, and the count on the tab', async () => {
      renderWishlistPage();
      await screen.findByText('#2');
      expect(screen.getAllByText('#1')).toHaveLength(2);
      expect(
        screen.getByRole('button', { name: 'Priority (2)' })
      ).toBeVisible();
    });

    it('ranks a merged monitored item by its local want', async () => {
      mockGetLocalWantList.mockResolvedValue([
        { ...mockLocalWantItems[0], id: 'other', artist: 'A', album: 'B' },
        {
          ...mockLocalWantItems[0],
          id: 'mine',
          artist: 'Local Artist',
          album: 'Local Album',
        },
      ]);
      mockGetWishlistPriorities.mockResolvedValue({
        ranked: [rankedRecord('local:mine', 1, [], ['mine'])],
        unranked: [],
      });
      renderWishlistPage();
      await screen.findByText('Ranked Second');
      await user.click(screen.getByLabelText(/Include monitored/));
      await user.selectOptions(
        screen.getByDisplayValue('Date Added'),
        'priority'
      );
      expect(artistOrder()[0]).toBe('Local Artist');
    });

    it('opens the Priority tab without the sort menu', async () => {
      renderWishlistPage();
      await screen.findByText('Ranked Second');
      await user.click(screen.getByRole('button', { name: 'Priority (2)' }));
      expect(await screen.findByText(/2 ranked · 0 not ranked/)).toBeVisible();
      expect(screen.queryByText('Sort by:')).not.toBeInTheDocument();
    });

    it('still lists the wishlist when priorities fail to load', async () => {
      mockGetWishlistPriorities.mockRejectedValue(new Error('damaged'));
      renderWishlistPage();
      await screen.findByText('Ranked Second');
      expect(screen.queryByText('#1')).not.toBeInTheDocument();
    });
  });

  describe('Scrobbles Sort', () => {
    const scrobbleSortItems: EnrichedWishlistItem[] = [
      {
        id: 10,
        masterId: 100,
        releaseId: 1000,
        artist: 'Low Plays',
        title: 'Rarely Listened',
        dateAdded: '2025-01-01T00:00:00Z',
        vinylStatus: 'unknown',
        vinylVersions: [],
      },
      {
        id: 11,
        masterId: 110,
        releaseId: 1100,
        artist: 'High Plays',
        title: 'Fan Favorite',
        dateAdded: '2025-01-02T00:00:00Z',
        vinylStatus: 'unknown',
        vinylVersions: [],
      },
      {
        id: 12,
        masterId: 120,
        releaseId: 1200,
        artist: 'Mid Plays',
        title: 'Moderate Listen',
        dateAdded: '2025-01-03T00:00:00Z',
        vinylStatus: 'unknown',
        vinylVersions: [],
      },
    ];

    const scrobblePlayCounts: AlbumPlayCountResult[] = [
      {
        artist: 'Low Plays',
        title: 'Rarely Listened',
        playCount: 5,
        lastPlayed: null,
        matchType: 'exact',
      },
      {
        artist: 'High Plays',
        title: 'Fan Favorite',
        playCount: 100,
        lastPlayed: null,
        matchType: 'exact',
      },
      {
        artist: 'Mid Plays',
        title: 'Moderate Listen',
        playCount: 50,
        lastPlayed: null,
        matchType: 'exact',
      },
    ];

    it('sorts items by play count descending when scrobbles sort is selected', async () => {
      mockGetWishlist.mockResolvedValue(scrobbleSortItems);
      mockGetLocalWantList.mockResolvedValue([]);
      mockGetAlbumPlayCounts.mockResolvedValue({ results: scrobblePlayCounts });

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Low Plays')).toBeInTheDocument();
      });

      // Select scrobbles sort
      const sortSelect = screen.getByDisplayValue('Date Added');
      await user.selectOptions(sortSelect, 'scrobbles');

      // Get all artist elements in order to verify sort
      await waitFor(() => {
        const artistElements = screen.getAllByText(/Plays$/);
        expect(artistElements[0]).toHaveTextContent('High Plays');
        expect(artistElements[1]).toHaveTextContent('Mid Plays');
        expect(artistElements[2]).toHaveTextContent('Low Plays');
      });
    });

    it('uses date added as secondary sort when scrobble counts are equal', async () => {
      const equalPlayItems: EnrichedWishlistItem[] = [
        {
          id: 20,
          masterId: 200,
          releaseId: 2000,
          artist: 'Artist Older',
          title: 'Older Album',
          dateAdded: '2025-01-01T00:00:00Z',
          vinylStatus: 'unknown',
          vinylVersions: [],
        },
        {
          id: 21,
          masterId: 210,
          releaseId: 2100,
          artist: 'Artist Newer',
          title: 'Newer Album',
          dateAdded: '2025-06-15T00:00:00Z',
          vinylStatus: 'unknown',
          vinylVersions: [],
        },
      ];

      const equalPlayCounts: AlbumPlayCountResult[] = [
        {
          artist: 'Artist Older',
          title: 'Older Album',
          playCount: 10,
          lastPlayed: null,
          matchType: 'exact',
        },
        {
          artist: 'Artist Newer',
          title: 'Newer Album',
          playCount: 10,
          lastPlayed: null,
          matchType: 'exact',
        },
      ];

      mockGetWishlist.mockResolvedValue(equalPlayItems);
      mockGetLocalWantList.mockResolvedValue([]);
      mockGetAlbumPlayCounts.mockResolvedValue({ results: equalPlayCounts });

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Artist Older')).toBeInTheDocument();
      });

      const sortSelect = screen.getByDisplayValue('Date Added');
      await user.selectOptions(sortSelect, 'scrobbles');

      // Equal play counts -> newer date first (secondary sort by date descending)
      await waitFor(() => {
        const cards = screen.getAllByText(/Artist (Older|Newer)/);
        expect(cards[0]).toHaveTextContent('Artist Newer');
        expect(cards[1]).toHaveTextContent('Artist Older');
      });
    });
  });

  describe('Search', () => {
    it('filters wishlist items by artist', async () => {
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      await user.type(screen.getByLabelText('Search wishlist'), 'beatles');

      expect(screen.getByText('The Beatles')).toBeInTheDocument();
      expect(screen.queryByText('Radiohead')).not.toBeInTheDocument();
    });

    it('filters wishlist items by album title, case-insensitively', async () => {
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      await user.type(screen.getByLabelText('Search wishlist'), 'ok comp');

      expect(screen.getByText('Radiohead')).toBeInTheDocument();
      expect(screen.queryByText('The Beatles')).not.toBeInTheDocument();
    });

    it('shows a search-specific empty state and clears the search', async () => {
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      await user.type(screen.getByLabelText('Search wishlist'), 'zzzz');
      expect(
        screen.getByText('No items match your search.')
      ).toBeInTheDocument();

      await user.click(screen.getByLabelText('Clear search'));
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
      expect(screen.getByText('The Beatles')).toBeInTheDocument();
    });

    it('filters the Monitoring tab', async () => {
      renderWishlistPage();
      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      await user.click(screen.getByText(/Monitoring \(/));
      await waitFor(() => {
        expect(screen.getByText('Bon Iver')).toBeInTheDocument();
      });

      await user.type(screen.getByLabelText('Search wishlist'), 'radiohead');
      expect(
        await screen.findByText('No monitored albums match your search.')
      ).toBeInTheDocument();
      expect(screen.queryByText('Bon Iver')).not.toBeInTheDocument();
    });
  });

  describe('Monitored Toggle', () => {
    it('shows "Include monitored" toggle when local want items exist', async () => {
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      expect(screen.getByText(/Include monitored/)).toBeInTheDocument();
    });

    it('does not show "Include monitored" toggle when no local want items exist', async () => {
      mockGetLocalWantList.mockResolvedValue([]);

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      expect(screen.queryByText(/Include monitored/)).not.toBeInTheDocument();
    });

    it('merges monitored items into All tab when toggle is checked', async () => {
      // Use a unique local item that doesn't overlap with wishlist items
      const uniqueLocalItems: LocalWantItem[] = [
        {
          id: 'local-merge',
          artist: 'Bon Iver',
          album: 'For Emma, Forever Ago',
          playCount: 15,
          lastPlayed: Date.now() - 86400000,
          addedAt: Date.now() - 86400000 * 7,
          source: 'discovery',
          vinylStatus: 'unknown',
          notified: false,
        },
      ];
      mockGetLocalWantList.mockResolvedValue(uniqueLocalItems);
      // Return results matching all albums so they get cached and avoid infinite re-fetch loop
      mockGetAlbumPlayCounts.mockResolvedValue({
        results: [
          {
            artist: 'Radiohead',
            title: 'OK Computer',
            playCount: 0,
            lastPlayed: null,
            matchType: 'none' as const,
          },
          {
            artist: 'The Beatles',
            title: 'Abbey Road',
            playCount: 0,
            lastPlayed: null,
            matchType: 'none' as const,
          },
          {
            artist: 'Bon Iver',
            title: 'For Emma, Forever Ago',
            playCount: 15,
            lastPlayed: null,
            matchType: 'exact' as const,
          },
        ],
      });

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      // Initially the local item should not be merged in All tab
      expect(screen.queryByText('Bon Iver')).not.toBeInTheDocument();

      // Toggle include monitored checkbox
      const toggle = screen.getByRole('checkbox');
      await user.click(toggle);

      // Now the local item should appear in the list (as artist name)
      await waitFor(
        () => {
          expect(screen.getByText('Bon Iver')).toBeInTheDocument();
        },
        { timeout: 3000 }
      );
    });

    it('hides monitored items when toggle is unchecked', async () => {
      const uniqueLocalItems: LocalWantItem[] = [
        {
          id: 'local-hide',
          artist: 'Bon Iver',
          album: 'For Emma, Forever Ago',
          playCount: 15,
          lastPlayed: Date.now() - 86400000,
          addedAt: Date.now() - 86400000 * 7,
          source: 'discovery',
          vinylStatus: 'unknown',
          notified: false,
        },
      ];
      mockGetLocalWantList.mockResolvedValue(uniqueLocalItems);
      // Return results matching all albums so they get cached
      mockGetAlbumPlayCounts.mockResolvedValue({
        results: [
          {
            artist: 'Radiohead',
            title: 'OK Computer',
            playCount: 0,
            lastPlayed: null,
            matchType: 'none' as const,
          },
          {
            artist: 'The Beatles',
            title: 'Abbey Road',
            playCount: 0,
            lastPlayed: null,
            matchType: 'none' as const,
          },
          {
            artist: 'Bon Iver',
            title: 'For Emma, Forever Ago',
            playCount: 15,
            lastPlayed: null,
            matchType: 'exact' as const,
          },
        ],
      });

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      const toggle = screen.getByRole('checkbox');

      // Check the toggle
      await user.click(toggle);
      await waitFor(
        () => {
          expect(screen.getByText('Bon Iver')).toBeInTheDocument();
        },
        { timeout: 3000 }
      );

      // Uncheck the toggle
      await user.click(toggle);
      await waitFor(() => {
        expect(screen.queryByText('Bon Iver')).not.toBeInTheDocument();
      });
    });
  });

  describe('Deduplication', () => {
    it('does not duplicate items that are in both wishlist and monitored list', async () => {
      // Create a local item that matches an existing wishlist item
      const duplicateLocalItems: LocalWantItem[] = [
        {
          id: 'local-dup',
          artist: 'Radiohead',
          album: 'OK Computer',
          playCount: 20,
          lastPlayed: Date.now(),
          addedAt: Date.now(),
          source: 'discovery',
          vinylStatus: 'unknown',
          notified: false,
        },
      ];

      mockGetLocalWantList.mockResolvedValue(duplicateLocalItems);
      // Return results matching all albums so they get cached and avoid re-fetch loop
      mockGetAlbumPlayCounts.mockResolvedValue({
        results: [
          {
            artist: 'Radiohead',
            title: 'OK Computer',
            playCount: 20,
            lastPlayed: null,
            matchType: 'exact' as const,
          },
          {
            artist: 'The Beatles',
            title: 'Abbey Road',
            playCount: 0,
            lastPlayed: null,
            matchType: 'none' as const,
          },
        ],
      });

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      // Turn on the monitored toggle
      const toggle = screen.getByRole('checkbox');
      await user.click(toggle);

      // Should only show one instance of OK Computer, not two
      await waitFor(() => {
        const okComputerElements = screen.getAllByText('OK Computer');
        expect(okComputerElements).toHaveLength(1);
      });
    });

    it('deduplicates case-insensitively', async () => {
      const caseVariantItems: LocalWantItem[] = [
        {
          id: 'local-case',
          artist: 'radiohead',
          album: 'ok computer',
          playCount: 5,
          lastPlayed: Date.now(),
          addedAt: Date.now(),
          source: 'discovery',
          vinylStatus: 'unknown',
          notified: false,
        },
      ];

      mockGetLocalWantList.mockResolvedValue(caseVariantItems);
      // Return results matching all albums so they get cached
      mockGetAlbumPlayCounts.mockResolvedValue({
        results: [
          {
            artist: 'Radiohead',
            title: 'OK Computer',
            playCount: 5,
            lastPlayed: null,
            matchType: 'exact' as const,
          },
          {
            artist: 'The Beatles',
            title: 'Abbey Road',
            playCount: 0,
            lastPlayed: null,
            matchType: 'none' as const,
          },
        ],
      });

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      const toggle = screen.getByRole('checkbox');
      await user.click(toggle);

      // Should still only show one instance (discogs version with proper casing)
      await waitFor(() => {
        const okComputerElements = screen.getAllByText('OK Computer');
        expect(okComputerElements).toHaveLength(1);
      });
    });
  });

  describe('Naming Conventions', () => {
    it('shows "Monitoring" tab label (not "Wanted")', async () => {
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText(/Monitoring \(/)).toBeInTheDocument();
      });

      // Ensure the old "Wanted" naming is not present
      const allButtons = screen.getAllByRole('button');
      const wantedTab = allButtons.find(btn =>
        /Wanted/.test(btn.textContent || '')
      );
      expect(wantedTab).toBeUndefined();
    });

    it('shows correct empty state text for monitoring tab', async () => {
      mockGetLocalWantList.mockResolvedValue([]);

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText(/Monitoring \(0\)/)).toBeInTheDocument();
      });

      const monitoringTab = screen.getByText(/Monitoring \(0\)/);
      await user.click(monitoringTab);

      await waitFor(() => {
        expect(
          screen.getByText(/No albums being monitored/)
        ).toBeInTheDocument();
      });
      expect(
        screen.getByText(/Use Discovery to find albums/)
      ).toBeInTheDocument();
    });

    it('shows correct empty state text when wishlist is empty', async () => {
      mockGetWishlist.mockResolvedValue([]);
      mockGetLocalWantList.mockResolvedValue([]);

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText(/Your wishlist is empty/)).toBeInTheDocument();
      });

      expect(
        screen.getByText(/Sync to load items from Discogs/)
      ).toBeInTheDocument();
    });
  });

  describe('Play Count Display', () => {
    it('displays play count badge on cards when play count > 0', async () => {
      const playCountResults: AlbumPlayCountResult[] = [
        {
          artist: 'Radiohead',
          title: 'OK Computer',
          playCount: 42,
          lastPlayed: 1700000000,
          matchType: 'exact',
        },
        {
          artist: 'The Beatles',
          title: 'Abbey Road',
          playCount: 0,
          lastPlayed: null,
          matchType: 'none',
        },
      ];

      mockGetAlbumPlayCounts.mockResolvedValue({ results: playCountResults });

      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      // The WishlistItemCard receives playCount prop and renders the badge
      // We check for the play count badge element
      await waitFor(() => {
        const playBadges = document.querySelectorAll('.album-play-count-badge');
        // At least Radiohead's card should have a play count badge
        expect(playBadges.length).toBeGreaterThanOrEqual(1);
      });
    });

    it('fetches play counts for all wishlist items on load', async () => {
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      expect(mockGetAlbumPlayCounts).toHaveBeenCalled();
      const callArgs = mockGetAlbumPlayCounts.mock.calls[0][0];
      expect(callArgs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            artist: 'Radiohead',
            title: 'OK Computer',
          }),
          expect.objectContaining({
            artist: 'The Beatles',
            title: 'Abbey Road',
          }),
        ])
      );
    });

    it('displays play count on monitoring tab cards when play count > 0', async () => {
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      const monitoringTab = screen.getByText(/Monitoring \(/);
      await user.click(monitoringTab);

      await waitFor(() => {
        expect(screen.getByText('Bon Iver')).toBeInTheDocument();
      });

      // The mock local item has playCount: 15
      expect(screen.getByText('15 plays')).toBeInTheDocument();
    });
  });

  describe('Price alerts', () => {
    const radioheadWith = (
      overrides: Partial<EnrichedWishlistItem>
    ): EnrichedWishlistItem => ({ ...mockWishlistItems[0], ...overrides });

    const getCard = (title: string): HTMLElement =>
      screen.getByText(title).closest('.wishlist-card') as HTMLElement;

    it('shows "Price not checked yet" when no pressing has been checked', async () => {
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      expect(
        within(getCard('OK Computer')).getByText('Price not checked yet')
      ).toBeInTheDocument();
    });

    it('shows "None for sale" when checked and nothing is listed', async () => {
      mockGetWishlist.mockResolvedValue([
        radioheadWith({ lowestListing: null }),
      ]);
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('None for sale')).toBeInTheDocument();
      });
    });

    it('shows the lowest listing linked to the Discogs sell page', async () => {
      mockGetWishlist.mockResolvedValue([
        radioheadWith({
          lowestListing: { ...mockListing, pressingsChecked: 2 },
        }),
      ]);
      renderWishlistPage();

      const link = await screen.findByRole('link', {
        name: /Lowest listing \$39\.28, 1987 UK LP, 3 for sale/,
      });
      expect(link).toHaveAttribute(
        'href',
        'https://www.discogs.com/sell/release/4242'
      );
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(link).toHaveTextContent('Lowest $39.28');
      expect(link).toHaveTextContent('1987 UK LP');
      expect(link).toHaveTextContent('3 for sale');
      expect(screen.getByText(/2 of 5 pressings checked/)).toBeInTheDocument();
    });

    it('shows how old a fully checked price is', async () => {
      mockGetWishlist.mockResolvedValue([
        radioheadWith({ lowestListing: { ...mockListing } }),
      ]);
      renderWishlistPage();

      const card = await screen.findByRole('link', {
        name: /Lowest listing \$39\.28/,
      });
      expect(card.parentElement).toHaveTextContent('checked 2 hours ago');
    });

    it('says when prices were last checked once every pressing is checked', async () => {
      mockGetWishlistPriceRefreshStatus.mockResolvedValue({
        ...mockPriceRefreshStatusDone,
        lastCheckedAt: Date.now() - 3 * 60 * 1000,
      });
      renderWishlistPage();

      const line = await screen.findByText(/are rechecked every 12 hours/);
      expect(line.parentElement).toHaveTextContent(
        'Prices of 843 pressings are rechecked every 12 hours (every 6 for records with an alert) · last check 3 minutes ago'
      );
    });

    it('does not show the price control on monitored-only items', async () => {
      mockGetLocalWantList.mockResolvedValue(mockLocalWantItems);
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });
      await user.click(screen.getByLabelText(/Include monitored/));

      await waitFor(() => {
        expect(screen.getByText('Bon Iver')).toBeInTheDocument();
      });
      expect(
        within(getCard('For Emma, Forever Ago')).queryByRole('button', {
          name: /Set alert/,
        })
      ).not.toBeInTheDocument();
      expect(
        within(getCard('OK Computer')).getByRole('button', {
          name: /Set alert/,
        })
      ).toBeInTheDocument();
    });

    it('sets an alert and updates the card with the returned item', async () => {
      mockSetWishlistPriceAlert.mockResolvedValue(
        radioheadWith({
          lowestListing: mockListing,
          priceAlert: { maxPrice: 30, currency: 'USD', triggered: false },
        })
      );
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      const card = getCard('OK Computer');
      await user.type(
        within(card).getByLabelText(/Alert price for OK Computer/),
        '30{Enter}'
      );

      await waitFor(() => {
        expect(mockSetWishlistPriceAlert).toHaveBeenCalledWith(12345, 30);
      });
      expect(
        await within(card).findByText(/Alert at \$30\.00/)
      ).toBeInTheDocument();
      expect(
        within(card).queryByLabelText(/Alert price for OK Computer/)
      ).not.toBeInTheDocument();
      // Status is reloaded after setting an alert
      expect(mockGetWishlistPriceRefreshStatus).toHaveBeenCalledTimes(2);
    });

    it('applies a saved alert to every wanted release of the same master', async () => {
      const otherPressing: EnrichedWishlistItem = {
        ...mockWishlistItems[0],
        id: 3,
        releaseId: 55555,
        title: 'OK Computer (Reissue)',
      };
      mockGetWishlist.mockResolvedValue([mockWishlistItems[0], otherPressing]);
      mockSetWishlistPriceAlert.mockResolvedValue(
        radioheadWith({
          priceAlert: { maxPrice: 30, currency: 'USD', triggered: false },
        })
      );
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('OK Computer (Reissue)')).toBeInTheDocument();
      });
      await user.type(
        within(getCard('OK Computer')).getByLabelText(
          /Alert price for OK Computer in USD/
        ),
        '30{Enter}'
      );

      await waitFor(() => {
        expect(screen.getAllByText(/Alert at \$30\.00/)).toHaveLength(2);
      });
      // The other release keeps its own identity
      expect(screen.getByText('OK Computer (Reissue)')).toBeInTheDocument();
    });

    it('rejects a non-positive price with an inline error', async () => {
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      const card = getCard('OK Computer');
      await user.type(
        within(card).getByLabelText(/Alert price for OK Computer/),
        '0'
      );
      await user.click(within(card).getByRole('button', { name: /Set alert/ }));

      expect(
        within(card).getByText('Enter a price greater than 0')
      ).toBeInTheDocument();
      expect(mockSetWishlistPriceAlert).not.toHaveBeenCalled();
    });

    it('shows the server error in a toast when saving fails', async () => {
      mockSetWishlistPriceAlert.mockRejectedValue(
        Object.assign(new Error('Request failed with status code 400'), {
          response: { data: { error: 'maxPrice must be positive' } },
        })
      );
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });

      const card = getCard('OK Computer');
      const input = within(card).getByLabelText(/Alert price for OK Computer/);
      await user.type(input, '12.5{Enter}');

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith(
          'error',
          'maxPrice must be positive'
        );
      });
      // Input stays for a retry
      expect(input).toHaveValue(12.5);
      expect(input).not.toBeDisabled();
    });

    it('edits an existing alert', async () => {
      mockGetWishlist.mockResolvedValue([
        radioheadWith({
          priceAlert: { maxPrice: 30, currency: 'USD', triggered: false },
        }),
      ]);
      mockSetWishlistPriceAlert.mockResolvedValue(
        radioheadWith({
          priceAlert: { maxPrice: 25, currency: 'USD', triggered: false },
        })
      );
      renderWishlistPage();

      await user.click(
        await screen.findByRole('button', {
          name: 'Edit price alert for OK Computer',
        })
      );
      const input = screen.getByLabelText(/Alert price for OK Computer/);
      expect(input).toHaveValue(30);
      await user.clear(input);
      await user.type(input, '25');
      await user.click(screen.getByRole('button', { name: /Save/ }));

      await waitFor(() => {
        expect(mockSetWishlistPriceAlert).toHaveBeenCalledWith(12345, 25);
      });
      expect(await screen.findByText(/Alert at \$25\.00/)).toBeInTheDocument();
    });

    it('removes an alert', async () => {
      mockGetWishlist.mockResolvedValue([
        radioheadWith({
          priceAlert: { maxPrice: 30, currency: 'USD', triggered: true },
        }),
      ]);
      renderWishlistPage();

      await user.click(
        await screen.findByRole('button', {
          name: 'Remove price alert for OK Computer',
        })
      );

      expect(mockRemoveWishlistPriceAlert).toHaveBeenCalledWith(12345);
      await waitFor(() => {
        expect(screen.queryByText(/Alert at/)).not.toBeInTheDocument();
      });
      expect(screen.queryByText('Below your price')).not.toBeInTheDocument();
      expect(
        screen.getByLabelText(/Alert price for OK Computer/)
      ).toBeInTheDocument();
    });

    it('marks triggered alerts with a badge and card highlight', async () => {
      mockGetWishlist.mockResolvedValue([
        radioheadWith({
          lowestListing: mockListing,
          priceAlert: { maxPrice: 40, currency: 'USD', triggered: true },
        }),
        mockWishlistItems[1],
      ]);
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Below your price')).toBeInTheDocument();
      });
      expect(getCard('OK Computer')).toHaveClass(
        'wishlist-card-price-triggered'
      );
      expect(getCard('Abbey Road')).not.toHaveClass(
        'wishlist-card-price-triggered'
      );
    });

    it('Price alerts tab lists alerted records, triggered first, with count', async () => {
      const alerted = (
        id: number,
        title: string,
        triggered: boolean,
        dateAdded: string
      ): EnrichedWishlistItem => ({
        ...mockWishlistItems[0],
        id,
        masterId: id * 10,
        title,
        dateAdded,
        priceAlert: { maxPrice: 20, currency: 'USD', triggered },
      });
      mockGetWishlist.mockResolvedValue([
        alerted(11, 'Newest Untriggered', false, '2024-03-01'),
        alerted(12, 'Older Triggered', true, '2024-01-01'),
        alerted(13, 'Middle Triggered', true, '2024-02-01'),
        mockWishlistItems[1],
      ]);
      renderWishlistPage();

      const tab = await screen.findByRole('button', {
        name: 'Price alerts (2)',
      });
      await user.click(tab);

      const titles = Array.from(
        document.querySelectorAll('.wishlist-card-title')
      ).map(el => el.textContent);
      expect(titles).toEqual([
        'Middle Triggered',
        'Older Triggered',
        'Newest Untriggered',
      ]);

      // Search applies on this tab too
      await user.type(screen.getByLabelText('Search wishlist'), 'older');
      expect(
        Array.from(document.querySelectorAll('.wishlist-card-title')).map(
          el => el.textContent
        )
      ).toEqual(['Older Triggered']);
    });

    it('Price alerts tab shows an explanatory empty state', async () => {
      renderWishlistPage();

      const tab = await screen.findByRole('button', { name: 'Price alerts' });
      await user.click(tab);

      expect(screen.getByText(/No price alerts yet/)).toBeInTheDocument();
    });

    it('shows the background price check status while pressings are unchecked', async () => {
      mockGetWishlistPriceRefreshStatus.mockResolvedValue({
        ...mockPriceRefreshStatusDone,
        pressingsFresh: 120,
        pressingsUnchecked: 723,
      });
      renderWishlistPage();

      expect(
        await screen.findByText(
          'Checking prices in the background: 120 of 843 pressings checked'
        )
      ).toBeInTheDocument();
    });

    it('re-reads prices quietly while the background check is running', async () => {
      const setIntervalSpy = jest.spyOn(window, 'setInterval');
      const clearIntervalSpy = jest.spyOn(window, 'clearInterval');
      try {
        mockGetWishlistPriceRefreshStatus
          .mockResolvedValueOnce({
            ...mockPriceRefreshStatusDone,
            pressingsFresh: 120,
            pressingsUnchecked: 723,
          })
          .mockResolvedValue(mockPriceRefreshStatusDone);
        mockGetWishlist
          .mockResolvedValueOnce(mockWishlistItems)
          .mockResolvedValue([
            radioheadWith({ lowestListing: { ...mockListing } }),
            ...mockWishlistItems.slice(1),
          ]);
        renderWishlistPage();
        await screen.findByText(/Checking prices in the background/);

        const pollCall = setIntervalSpy.mock.calls.find(
          call => call[1] === PRICE_POLL_MS
        );
        expect(pollCall).toBeDefined();
        const pollTimer =
          setIntervalSpy.mock.results[
            setIntervalSpy.mock.calls.indexOf(pollCall!)
          ].value;
        await act(async () => {
          (pollCall![0] as () => void)();
        });

        await waitFor(() =>
          expect(
            within(getCard('OK Computer')).queryByText('Price not checked yet')
          ).not.toBeInTheDocument()
        );
        // Done checking: the progress text goes away and fast polling stops
        expect(
          screen.queryByText(/Checking prices in the background/)
        ).not.toBeInTheDocument();
        expect(clearIntervalSpy).toHaveBeenCalledWith(pollTimer);
      } finally {
        setIntervalSpy.mockRestore();
        clearIntervalSpy.mockRestore();
      }
    });

    it('asks for each album play count once, even when none come back', async () => {
      mockGetAlbumPlayCounts.mockResolvedValue({ results: [] });
      renderWishlistPage();
      await screen.findByText('Radiohead');
      await new Promise(resolve => setTimeout(resolve, 100));

      expect(mockGetAlbumPlayCounts).toHaveBeenCalledTimes(1);
    });

    it('says when an alert was set in a different currency', async () => {
      mockGetWishlist.mockResolvedValue([
        radioheadWith({
          priceAlert: { maxPrice: 30, currency: 'EUR', triggered: false },
        }),
      ]);
      renderWishlistPage();

      expect(
        await screen.findByText(
          'Set in EUR; save it again to compare USD prices'
        )
      ).toBeInTheDocument();
    });

    it('hides the status line when all pressings are checked or it fails', async () => {
      mockGetWishlistPriceRefreshStatus.mockRejectedValue(new Error('boom'));
      renderWishlistPage();

      await waitFor(() => {
        expect(screen.getByText('Radiohead')).toBeInTheDocument();
      });
      expect(
        screen.queryByText(/Checking prices in the background/)
      ).not.toBeInTheDocument();
    });
  });
});
