import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import { AppProvider } from '../../../src/renderer/context/AppContext';
import { AuthProvider } from '../../../src/renderer/context/AuthContext';
import DiscoveryPage from '../../../src/renderer/pages/DiscoveryPage';
import {
  MissingAlbum,
  MissingArtist,
  CollectionItem,
  LocalWantItem,
  AuthStatus,
  EnrichedWishlistItem,
} from '../../../src/shared/types';

// Mock the API service
const mockGetMissingAlbums = jest.fn();
const mockGetMissingArtists = jest.fn();
const mockGetLocalWantList = jest.fn();
const mockGetWishlist = jest.fn();
const mockAddToLocalWantList = jest.fn();
const mockSearchCollection = jest.fn();
const mockCreateDiscoveryAlbumMapping = jest.fn();
const mockCreateDiscoveryArtistMapping = jest.fn();
const mockHideAlbum = jest.fn();
const mockHideArtist = jest.fn();
const mockGetForgottenFavorites = jest.fn();

jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => ({
    getMissingAlbums: mockGetMissingAlbums,
    getMissingArtists: mockGetMissingArtists,
    getLocalWantList: mockGetLocalWantList,
    getWishlist: mockGetWishlist,
    addToLocalWantList: mockAddToLocalWantList,
    searchCollection: mockSearchCollection,
    createDiscoveryAlbumMapping: mockCreateDiscoveryAlbumMapping,
    createDiscoveryArtistMapping: mockCreateDiscoveryArtistMapping,
    hideAlbum: mockHideAlbum,
    hideArtist: mockHideArtist,
    getForgottenFavorites: mockGetForgottenFavorites,
  }),
}));

const mockMissingAlbums: MissingAlbum[] = [
  {
    artist: 'Radiohead',
    album: 'OK Computer',
    playCount: 150,
    lastPlayed: 1704067200, // Jan 1, 2024
  },
  {
    artist: 'The Beatles',
    album: 'Abbey Road',
    playCount: 100,
    lastPlayed: 1703980800, // Dec 31, 2023
  },
  {
    artist: 'Clem Snide',
    album: 'End of Love',
    playCount: 50,
    lastPlayed: 1703894400, // Dec 30, 2023
  },
];

const mockMissingArtists: MissingArtist[] = [
  {
    artist: 'Pink Floyd',
    playCount: 500,
    albumCount: 5,
    lastPlayed: 1704067200,
  },
  {
    artist: 'Led Zeppelin',
    playCount: 300,
    albumCount: 3,
    lastPlayed: 1703980800,
  },
];

const mockLocalWantList: LocalWantItem[] = [
  {
    id: 'want-1',
    artist: 'Clem Snide',
    album: 'End of Love',
    playCount: 50,
    lastPlayed: 1703894400,
    addedAt: Date.now() - 86400000,
    source: 'discovery',
    vinylStatus: 'unknown',
    notified: false,
  },
];

const mockCollectionItems: CollectionItem[] = [
  {
    id: 12345,
    folder_id: 0,
    date_added: '2024-01-01',
    release: {
      id: 12345,
      title: 'OK Computer',
      artist: 'Radiohead',
      year: 1997,
      format: ['Vinyl', 'LP'],
      label: ['Parlophone'],
      cover_image: 'https://example.com/cover.jpg',
      resource_url: 'https://api.discogs.com/releases/12345',
    },
  },
];

// Mock Discogs wishlist with one album matching a missing album
const mockDiscogsWishlist: EnrichedWishlistItem[] = [
  {
    id: 1,
    masterId: 12345,
    releaseId: 67890,
    artist: 'Radiohead', // Matches missing album
    title: 'OK Computer', // Matches missing album
    year: 1997,
    coverImage: 'https://example.com/cover.jpg',
    dateAdded: '2024-01-01',
    vinylStatus: 'has_vinyl',
    vinylVersions: [],
    lowestVinylPrice: 25.99,
    priceCurrency: 'USD',
  },
];

const createMockAuthContext = (authStatus: AuthStatus) => ({
  authStatus,
  setAuthStatus: jest.fn(),
});

const defaultAuthStatus: AuthStatus = {
  discogs: { authenticated: true, username: 'testuser' },
  lastfm: { authenticated: true, username: 'testuser' },
};

const renderDiscoveryPage = (authStatus: AuthStatus = defaultAuthStatus) => {
  const authContextValue = createMockAuthContext(authStatus);

  return render(
    <AppProvider>
      <AuthProvider value={authContextValue}>
        <DiscoveryPage />
      </AuthProvider>
    </AppProvider>
  );
};

describe('DiscoveryPage', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
    mockGetMissingAlbums.mockResolvedValue(mockMissingAlbums);
    mockGetMissingArtists.mockResolvedValue(mockMissingArtists);
    mockGetLocalWantList.mockResolvedValue([]);
    mockGetWishlist.mockResolvedValue([]);
    mockAddToLocalWantList.mockResolvedValue({ id: 'new-want-1' });
    mockSearchCollection.mockResolvedValue(mockCollectionItems);
    mockHideAlbum.mockResolvedValue(true);
    mockHideArtist.mockResolvedValue(true);
  });

  it('renders loading state initially', async () => {
    renderDiscoveryPage();

    expect(document.querySelector('.skeleton-album-card')).toBeInTheDocument();

    await waitFor(() => {
      expect(
        document.querySelector('.skeleton-album-card')
      ).not.toBeInTheDocument();
    });
  });

  it('renders page title and description', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Discovery')).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Find albums and artists you listen to frequently/)
    ).toBeInTheDocument();
  });

  it('renders missing albums after loading', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    expect(screen.getByText('OK Computer')).toBeInTheDocument();
    expect(screen.getByText('The Beatles')).toBeInTheDocument();
    expect(screen.getByText('Abbey Road')).toBeInTheDocument();
  });

  it('shows album tab with correct count', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Albums (3)')).toBeInTheDocument();
    });
  });

  it('shows artist tab with correct count', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });
  });

  it('switches to artists tab when clicked', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (2)'));

    await waitFor(() => {
      expect(screen.getByText('Pink Floyd')).toBeInTheDocument();
    });

    expect(screen.getByText('Led Zeppelin')).toBeInTheDocument();
  });

  it('displays play counts for albums', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('150 plays')).toBeInTheDocument();
    });
  });

  it('displays play counts for artists', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (2)'));

    await waitFor(() => {
      expect(screen.getByText('500 plays')).toBeInTheDocument();
    });
  });

  it('shows Monitor button for albums not being monitored', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Find all Monitor buttons - should have 3 (one for each album)
    const monitorButtons = screen.getAllByText('Monitor');
    expect(monitorButtons.length).toBe(3);
  });

  it('shows Monitoring button for albums already being monitored', async () => {
    // Mock local want list with Clem Snide album
    mockGetLocalWantList.mockResolvedValue(mockLocalWantList);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Clem Snide')).toBeInTheDocument();
    });

    // Should have 2 Monitor buttons and 1 Monitoring button
    const monitorButtons = screen.getAllByText('Monitor');
    expect(monitorButtons.length).toBe(2);

    // Should show Monitoring button (disabled state)
    const monitoringButtons = screen.getAllByRole('button', {
      name: /Monitoring/i,
    });
    expect(monitoringButtons.length).toBe(1);
  });

  it('shows Monitoring badge for albums being monitored', async () => {
    // Mock local want list with Clem Snide album
    mockGetLocalWantList.mockResolvedValue(mockLocalWantList);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Clem Snide')).toBeInTheDocument();
    });

    // Should show "Monitoring" badge for items in local want list
    const monitoringBadge = screen.getByTitle(
      'Monitoring for vinyl availability'
    );
    expect(monitoringBadge).toBeInTheDocument();
    expect(monitoringBadge).toHaveTextContent('Monitoring');
    expect(monitoringBadge).toHaveClass('discovery-badge-monitoring');
  });

  it('adds album to monitoring when clicking Monitor button', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Find the Monitor button for the first album (Radiohead)
    const monitorButtons = screen.getAllByText('Monitor');
    await user.click(monitorButtons[0]);

    await waitFor(() => {
      expect(mockAddToLocalWantList).toHaveBeenCalledWith({
        artist: 'Radiohead',
        album: 'OK Computer',
        playCount: 150,
        lastPlayed: 1704067200,
      });
    });
  });

  it('disables Monitor button after clicking and shows Monitoring', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const monitorButtons = screen.getAllByRole('button', { name: 'Monitor' });
    await user.click(monitorButtons[0]);

    await waitFor(() => {
      // After clicking, button should show "Monitoring" and be disabled
      const monitoringButton = screen.getAllByRole('button', {
        name: 'Monitoring',
      })[0];
      expect(monitoringButton).toBeInTheDocument();
      expect(monitoringButton).toBeDisabled();
    });
  });

  it('has sort options for albums', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const sortSelect = screen.getByLabelText('Sort by:');
    expect(sortSelect).toBeInTheDocument();
    expect(sortSelect).toHaveValue('plays');
  });

  it('changes sort order for albums', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const sortSelect = screen.getByLabelText('Sort by:');
    await user.selectOptions(sortSelect, 'artist');

    expect(sortSelect).toHaveValue('artist');
  });

  it('shows external link buttons for albums', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Should have Last.fm and Discogs buttons for each album
    const lastFmButtons = screen.getAllByText('Last.fm');
    const discogsButtons = screen.getAllByText('Discogs');

    expect(lastFmButtons.length).toBe(3);
    expect(discogsButtons.length).toBe(3);
  });

  it('shows Map button for albums', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const mapButtons = screen.getAllByText('Map');
    expect(mapButtons.length).toBe(3);
  });

  it('shows Hide button for albums', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const hideButtons = screen.getAllByText('Hide');
    expect(hideButtons.length).toBe(3);
  });

  it('hides album when clicking Hide button', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const hideButtons = screen.getAllByText('Hide');
    await user.click(hideButtons[0]);

    await waitFor(() => {
      expect(mockHideAlbum).toHaveBeenCalledWith('Radiohead', 'OK Computer');
    });

    // Album should be removed from list
    await waitFor(() => {
      expect(screen.queryByText('OK Computer')).not.toBeInTheDocument();
    });
  });

  it('opens mapping modal when clicking Map button', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const mapButtons = screen.getAllByText('Map');
    await user.click(mapButtons[0]);

    await waitFor(() => {
      expect(screen.getByText('Map Album to Collection')).toBeInTheDocument();
    });
  });

  it('lets you pick a mapping result with the keyboard', async () => {
    mockSearchCollection.mockResolvedValue([
      {
        id: 7,
        release: {
          id: 7,
          title: 'OK Computer',
          artist: 'Radiohead',
          year: 1997,
          cover_image: '',
        },
      },
    ]);
    mockCreateDiscoveryAlbumMapping.mockResolvedValue(undefined);
    renderDiscoveryPage();

    await user.click((await screen.findAllByText('Map'))[0]);
    await user.type(
      screen.getByPlaceholderText('Search by artist or album...'),
      'ok computer{Enter}'
    );
    const choice = await screen.findByRole('button', {
      name: /OK Computer.*Radiohead/,
    });
    choice.focus();
    await user.keyboard('{Enter}');

    await waitFor(() =>
      expect(mockCreateDiscoveryAlbumMapping).toHaveBeenCalledWith(
        expect.objectContaining({ collectionId: 7 })
      )
    );
  });

  it('asks about the artists before linking plays to a record by another name', async () => {
    mockSearchCollection.mockResolvedValue([
      {
        id: 8,
        release: {
          id: 8,
          title: 'OK Computer OKNOTOK',
          artist: 'Radiohead (2)',
          year: 2017,
          cover_image: '',
        },
      },
      {
        id: 9,
        release: {
          id: 9,
          title: 'OK Computer',
          artist: 'The London Symphony Orchestra',
          year: 2000,
          cover_image: '',
        },
      },
    ]);
    mockCreateDiscoveryAlbumMapping.mockResolvedValue(undefined);
    renderDiscoveryPage();

    await user.click((await screen.findAllByText('Map'))[0]);
    await user.type(
      screen.getByPlaceholderText('Search by artist or album...'),
      'ok computer{Enter}'
    );
    await user.click(
      await screen.findByRole('button', {
        name: /OK Computer.*London Symphony Orchestra/,
      })
    );

    // Nothing saved until you answer
    expect(mockCreateDiscoveryAlbumMapping).not.toHaveBeenCalled();
    await user.click(
      await screen.findByRole('checkbox', { name: /same artist/i })
    );
    await user.click(screen.getByRole('button', { name: /^link plays$/i }));

    await waitFor(() =>
      expect(mockCreateDiscoveryAlbumMapping).toHaveBeenCalledWith(
        expect.objectContaining({
          collectionId: 9,
          sameArtist: false,
          scrobbleAs: false,
        })
      )
    );
  });

  it('shows empty state when no missing albums', async () => {
    mockGetMissingAlbums.mockResolvedValue([]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText(/No missing albums found/)).toBeInTheDocument();
    });
  });

  it('shows empty state when no missing artists', async () => {
    mockGetMissingArtists.mockResolvedValue([]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (0)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (0)'));

    await waitFor(() => {
      expect(screen.getByText(/No missing artists found/)).toBeInTheDocument();
    });
  });

  it('handles API error gracefully', async () => {
    mockGetMissingAlbums.mockRejectedValue(new Error('Failed to load'));

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Failed to load')).toBeInTheDocument();
    });
  });

  it('shows Retry button on error', async () => {
    mockGetMissingAlbums.mockRejectedValue(new Error('Failed to load'));

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Retry')).toBeInTheDocument();
    });
  });

  it('retries loading when clicking Retry button', async () => {
    mockGetMissingAlbums.mockRejectedValueOnce(new Error('Failed to load'));
    mockGetMissingAlbums.mockResolvedValueOnce(mockMissingAlbums);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Retry')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Retry'));

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });
  });

  it('shows album count info for artists', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (2)'));

    await waitFor(() => {
      expect(screen.getByText('5 albums in history')).toBeInTheDocument();
    });
  });

  it('hides artist when clicking Hide button on artist tab', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (2)'));

    await waitFor(() => {
      expect(screen.getByText('Pink Floyd')).toBeInTheDocument();
    });

    const hideButtons = screen.getAllByText('Hide');
    await user.click(hideButtons[0]);

    await waitFor(() => {
      expect(mockHideArtist).toHaveBeenCalledWith('Pink Floyd');
    });

    // Artist should be removed from list
    await waitFor(() => {
      expect(screen.queryByText('Pink Floyd')).not.toBeInTheDocument();
    });
  });

  it('fetches local want list on page load', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(mockGetLocalWantList).toHaveBeenCalled();
    });
  });

  it('fetches Discogs wishlist on page load', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(mockGetWishlist).toHaveBeenCalled();
    });
  });

  it('shows "In Wishlist" badge for albums in Discogs wishlist', async () => {
    // Mock Discogs wishlist with Radiohead - OK Computer
    mockGetWishlist.mockResolvedValue(mockDiscogsWishlist);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Should show "In Wishlist" badge for OK Computer
    expect(screen.getByText('In Wishlist')).toBeInTheDocument();
  });

  it('does not show "In Wishlist" badge for albums not in Discogs wishlist', async () => {
    // Empty wishlist
    mockGetWishlist.mockResolvedValue([]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Should not show any "In Wishlist" badges
    expect(screen.queryByText('In Wishlist')).not.toBeInTheDocument();
  });

  it('matches Discogs wishlist case-insensitively', async () => {
    // Mock wishlist with different case
    mockGetWishlist.mockResolvedValue([
      {
        ...mockDiscogsWishlist[0],
        artist: 'RADIOHEAD', // Uppercase
        title: 'ok computer', // Lowercase
      },
    ]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Should still match and show the badge
    expect(screen.getByText('In Wishlist')).toBeInTheDocument();
  });

  it('matches Discogs wishlist with quoted album names', async () => {
    // Mock missing album with quotes in the name (like Last.fm data)
    mockGetMissingAlbums.mockResolvedValue([
      {
        artist: 'How To Dress Well',
        album: '"What Is This Heart?"', // Last.fm style with quotes
        playCount: 50,
        lastPlayed: 1703894400,
      },
    ]);

    // Mock wishlist without quotes (like Discogs data)
    mockGetWishlist.mockResolvedValue([
      {
        id: 2,
        masterId: 700483,
        releaseId: 8283551,
        artist: 'How To Dress Well',
        title: 'What Is This Heart?', // Discogs style without quotes
        year: 2014,
        coverImage: 'https://example.com/cover.jpg',
        dateAdded: '2024-01-01',
        vinylStatus: 'has_vinyl',
        vinylVersions: [],
      },
    ]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('How To Dress Well')).toBeInTheDocument();
    });

    // Should match despite quote differences
    expect(screen.getByText('In Wishlist')).toBeInTheDocument();
  });

  it('matches Discogs wishlist with [Explicit] suffix', async () => {
    // Mock missing album with [Explicit] suffix (like Last.fm/Spotify data)
    mockGetMissingAlbums.mockResolvedValue([
      {
        artist: 'Big Boi',
        album: 'Vicious Lies and Dangerous Rumors [Explicit]',
        playCount: 30,
        lastPlayed: 1703894400,
      },
    ]);

    // Mock wishlist without suffix (like Discogs data)
    mockGetWishlist.mockResolvedValue([
      {
        id: 3,
        masterId: 12345,
        releaseId: 67890,
        artist: 'Big Boi',
        title: 'Vicious Lies And Dangerous Rumors',
        year: 2012,
        coverImage: 'https://example.com/cover.jpg',
        dateAdded: '2024-01-01',
        vinylStatus: 'has_vinyl',
        vinylVersions: [],
      },
    ]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Big Boi')).toBeInTheDocument();
    });

    // Should match despite [Explicit] suffix
    expect(screen.getByText('In Wishlist')).toBeInTheDocument();
  });

  it('matches Discogs wishlist with (Deluxe) suffix', async () => {
    // Mock missing album with (Deluxe) suffix
    mockGetMissingAlbums.mockResolvedValue([
      {
        artist: 'Big Boi',
        album: 'Vicious Lies and Dangerous Rumors (Deluxe)',
        playCount: 30,
        lastPlayed: 1703894400,
      },
    ]);

    // Mock wishlist without suffix
    mockGetWishlist.mockResolvedValue([
      {
        id: 3,
        masterId: 12345,
        releaseId: 67890,
        artist: 'Big Boi',
        title: 'Vicious Lies And Dangerous Rumors',
        year: 2012,
        coverImage: 'https://example.com/cover.jpg',
        dateAdded: '2024-01-01',
        vinylStatus: 'has_vinyl',
        vinylVersions: [],
      },
    ]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Big Boi')).toBeInTheDocument();
    });

    // Should match despite (Deluxe) suffix
    expect(screen.getByText('In Wishlist')).toBeInTheDocument();
  });

  it('matches Discogs wishlist when Last.fm includes album in artist name', async () => {
    // Mock missing album where Last.fm has album title merged into artist name
    // This happens with some albums like "Andrew Bird & The Mysterious Production Of Eggs"
    mockGetMissingAlbums.mockResolvedValue([
      {
        artist: 'Andrew Bird & The Mysterious Production Of Eggs',
        album: 'Andrew Bird & The Mysterious Production Of Eggs',
        playCount: 25,
        lastPlayed: 1703894400,
      },
    ]);

    // Mock wishlist with correct Discogs format (separate artist/title)
    mockGetWishlist.mockResolvedValue([
      {
        id: 4,
        masterId: 12345,
        releaseId: 67890,
        artist: 'Andrew Bird',
        title: 'The Mysterious Production Of Eggs',
        year: 2005,
        coverImage: 'https://example.com/cover.jpg',
        dateAdded: '2024-01-01',
        vinylStatus: 'has_vinyl',
        vinylVersions: [],
      },
    ]);

    renderDiscoveryPage();

    await waitFor(() => {
      // Text appears twice (title and artist), so use getAllByText
      expect(
        screen.getAllByText('Andrew Bird & The Mysterious Production Of Eggs')
      ).toHaveLength(2);
    });

    // Should match despite Last.fm's quirky formatting
    expect(screen.getByText('In Wishlist')).toBeInTheDocument();
  });

  it('handles Discogs wishlist API failure gracefully', async () => {
    // Wishlist API fails but page should still load
    mockGetWishlist.mockRejectedValue(new Error('Wishlist unavailable'));

    renderDiscoveryPage();

    // Page should still load missing albums
    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // No badges shown (failed to load wishlist)
    expect(screen.queryByText('In Wishlist')).not.toBeInTheDocument();
  });

  it('shows Hide wishlisted & monitored toggle checkbox', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    expect(
      screen.getByLabelText('Hide wishlisted & monitored')
    ).toBeInTheDocument();
  });

  it('hides albums in local want list when Hide wishlisted & monitored is checked', async () => {
    // Setup local want list with Clem Snide album
    mockGetLocalWantList.mockResolvedValue(mockLocalWantList);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Clem Snide is in local want list (mockLocalWantList)
    expect(screen.getByText('Clem Snide')).toBeInTheDocument();
    expect(screen.getByText('End of Love')).toBeInTheDocument();

    // Check the Hide wishlisted & monitored toggle
    const toggle = screen.getByLabelText('Hide wishlisted & monitored');
    await user.click(toggle);

    // Clem Snide should now be hidden
    expect(screen.queryByText('Clem Snide')).not.toBeInTheDocument();
    expect(screen.queryByText('End of Love')).not.toBeInTheDocument();

    // Other albums should still be visible
    expect(screen.getByText('Radiohead')).toBeInTheDocument();
    expect(screen.getByText('The Beatles')).toBeInTheDocument();
  });

  it('hides albums in Discogs wishlist when Hide wishlisted & monitored is checked', async () => {
    mockGetWishlist.mockResolvedValue([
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
        vinylVersions: [],
      },
    ]);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Should show In Wishlist badge
    expect(screen.getByText('In Wishlist')).toBeInTheDocument();

    // Check the Hide wishlisted & monitored toggle
    const toggle = screen.getByLabelText('Hide wishlisted & monitored');
    await user.click(toggle);

    // Radiohead should now be hidden
    expect(screen.queryByText('Radiohead')).not.toBeInTheDocument();
    expect(screen.queryByText('OK Computer')).not.toBeInTheDocument();

    // Other albums should still be visible
    expect(screen.getByText('The Beatles')).toBeInTheDocument();
  });

  it('updates tab count when Hide wishlisted & monitored is checked', async () => {
    // Setup local want list with Clem Snide album
    mockGetLocalWantList.mockResolvedValue(mockLocalWantList);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    // Should show "3" albums initially
    expect(screen.getByText(/Missing Albums.*3.*/)).toBeInTheDocument();

    // Check the Hide wishlisted & monitored toggle
    const toggle = screen.getByLabelText('Hide wishlisted & monitored');
    await user.click(toggle);

    // Should show "2/3" format (2 visible out of 3 total)
    expect(screen.getByText(/Missing Albums.*2\/3.*/)).toBeInTheDocument();
  });

  it('sorts albums by album name', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const sortSelect = screen.getByLabelText('Sort by:');
    await user.selectOptions(sortSelect, 'album');

    expect(sortSelect).toHaveValue('album');
  });

  it('sorts albums by recently played', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeInTheDocument();
    });

    const sortSelect = screen.getByLabelText('Sort by:');
    await user.selectOptions(sortSelect, 'recent');

    expect(sortSelect).toHaveValue('recent');
  });

  it('sorts artists by artist name', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (2)'));

    await waitFor(() => {
      expect(screen.getByText('Pink Floyd')).toBeInTheDocument();
    });

    const sortSelect = screen.getByLabelText('Sort by:');
    await user.selectOptions(sortSelect, 'artist');

    expect(sortSelect).toHaveValue('artist');
  });

  it('sorts artists by most albums', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (2)'));

    await waitFor(() => {
      expect(screen.getByText('Pink Floyd')).toBeInTheDocument();
    });

    const sortSelect = screen.getByLabelText('Sort by:');
    await user.selectOptions(sortSelect, 'albums');

    expect(sortSelect).toHaveValue('albums');
  });

  it('sorts artists by recently played', async () => {
    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Missing Artists (2)')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Missing Artists (2)'));

    await waitFor(() => {
      expect(screen.getByText('Pink Floyd')).toBeInTheDocument();
    });

    const sortSelect = screen.getByLabelText('Sort by:');
    await user.selectOptions(sortSelect, 'recent');

    expect(sortSelect).toHaveValue('recent');
  });

  it('shows special empty state when all albums are hidden by filter', async () => {
    // Only one album and it's in local want list
    mockGetMissingAlbums.mockResolvedValue([
      {
        artist: 'Clem Snide',
        album: 'End of Love',
        playCount: 50,
        lastPlayed: 1703894400,
      },
    ]);
    // Setup local want list with that same album
    mockGetLocalWantList.mockResolvedValue(mockLocalWantList);

    renderDiscoveryPage();

    await waitFor(() => {
      expect(screen.getByText('Clem Snide')).toBeInTheDocument();
    });

    // Check the Hide wishlisted & monitored toggle
    const toggle = screen.getByLabelText('Hide wishlisted & monitored');
    await user.click(toggle);

    // Should show special message about all albums being in wishlist or monitored
    expect(
      screen.getByText(/All albums are in your wishlist or being monitored/)
    ).toBeInTheDocument();
  });
});

// Note: Forgotten Favorites tests have moved to the WhatToPlayPage test suite
// since the feature was consolidated from Discovery to the "What to Play" page.
