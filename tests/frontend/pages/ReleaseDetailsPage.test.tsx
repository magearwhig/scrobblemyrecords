import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';

import { AppProvider } from '../../../src/renderer/context/AppContext';
import { AuthProvider } from '../../../src/renderer/context/AuthContext';
import ReleaseDetailsPage from '../../../src/renderer/pages/ReleaseDetailsPage';
import { forgetSplitCredits } from '../../../src/renderer/utils/artistCredits';

// Mock the API service
const mockApiService = {
  testLastfmConnection: jest.fn(),
  getLastfmSessionKey: jest.fn(),
  prepareTracksFromRelease: jest.fn(),
  scrobbleBatch: jest.fn(),
  getScrobbleProgress: jest.fn(),
  getReleaseDetails: jest.fn(),
  refreshRelease: jest.fn(),
  isReleaseOwned: jest.fn(),
  getDiscardPileCollectionIds: jest.fn(),
  getMarketplaceStats: jest.fn().mockResolvedValue(null),
  getCrates: jest.fn().mockResolvedValue([]),
  getCratesForRelease: jest.fn().mockResolvedValue([]),
  setCrateOverride: jest.fn(),
  getAlbumHistory: jest.fn(),
};

jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => mockApiService,
}));

// Create a robust localStorage mock
let localStorageStore: { [key: string]: string } = {};

const localStorageMock = {
  getItem: (key: string): string | null => {
    return localStorageStore[key] || null;
  },
  setItem: (key: string, value: string): void => {
    localStorageStore[key] = value;
  },
  removeItem: (key: string): void => {
    delete localStorageStore[key];
  },
  clear: (): void => {
    localStorageStore = {};
  },
  length: 0,
  key: (index: number): string | null => null,
};

// Set up the mock as a global
Object.defineProperty(global, 'localStorage', {
  value: localStorageMock,
  writable: true,
});

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
  writable: true,
});

// Export for use in tests
const mockLocalStorage = localStorageMock;

// Mock release data
const mockRelease = {
  id: 123,
  title: 'Test Album',
  artist: 'Test Artist',
  year: 2023,
  format: ['Vinyl'],
  label: ['Test Label'],
  cover_image: 'test-image.jpg',
  tracklist: [
    { position: '1', title: 'Track 1', duration: '3:30' },
    { position: '2', title: 'Track 2', duration: '4:00' },
    { position: '3', title: 'Track 3', duration: '2:45' },
  ],
};

// Mock multi-side release data
const mockMultiSideRelease = {
  id: 456,
  title: 'Double Album',
  artist: 'Test Artist',
  year: 2023,
  format: ['Vinyl'],
  label: ['Test Label'],
  cover_image: 'test-image.jpg',
  tracklist: [
    { position: 'A1', title: 'Side A Track 1', duration: '3:30' },
    { position: 'A2', title: 'Side A Track 2', duration: '4:00' },
    { position: 'B1', title: 'Side B Track 1', duration: '2:45' },
    { position: 'B2', title: 'Side B Track 2', duration: '3:15' },
    { position: 'C1', title: 'Side C Track 1', duration: '3:45' },
    { position: 'C2', title: 'Side C Track 2', duration: '4:30' },
    { position: 'D1', title: 'Side D Track 1', duration: '3:00' },
    { position: 'D2', title: 'Side D Track 2', duration: '2:30' },
  ],
};

// Mock release with catalog number and multiple labels
const mockDetailedRelease = {
  id: 789,
  title: 'Detailed Album',
  artist: 'Test Artist',
  year: 2023,
  format: ['Vinyl', 'LP'],
  label: ['Label 1', 'Label 2'],
  catalog_number: 'CAT-001',
  cover_image: 'test-image.jpg',
  tracklist: [
    {
      position: '1',
      title: 'Track 1',
      duration: '3:30',
      artist: 'Featured Artist',
    },
    { position: '2', title: 'Track 2', duration: '4:00' },
    { position: '3', title: 'Track 3', duration: '2:45' },
  ],
};

const mockAuthContext = {
  authStatus: {
    lastfm: { authenticated: true, username: 'testuser' },
    discogs: { authenticated: true, username: 'testuser' },
  },
  setAuthStatus: jest.fn(),
};

const mockUnauthenticatedAuthContext = {
  authStatus: {
    lastfm: { authenticated: false, username: '' },
    discogs: { authenticated: true, username: 'testuser' },
  },
  setAuthStatus: jest.fn(),
};

const renderWithProviders = (
  component: React.ReactElement,
  authContext = mockAuthContext
) => {
  return render(
    <AuthProvider value={authContext}>
      <AppProvider>{component}</AppProvider>
    </AuthProvider>
  );
};

// Global setup to ensure localStorage is always available
beforeAll(() => {
  // Ensure localStorage mock is available on both global and window
  if (!global.localStorage) {
    Object.defineProperty(global, 'localStorage', {
      value: localStorageMock,
      writable: true,
    });
  }
  if (!window.localStorage) {
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      writable: true,
    });
  }
});

describe('ReleaseDetailsPage Auto Timing', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();

    // Ensure localStorage mock is set up for this test
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      writable: true,
      configurable: true,
    });

    mockLocalStorage.clear();
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);

    // Mock Date.now() for consistent testing
    jest.spyOn(Date, 'now').mockReturnValue(1640995200000); // 2022-01-01 00:00:00 UTC
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('links the label name to the label page', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    expect(
      await screen.findByRole('link', {
        name: 'View label details for Test Label',
      })
    ).toBeInTheDocument();
  });

  it('should calculate correct auto timing when "Auto Timing (Just Finished)" is clicked', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // First deselect all tracks, then select specific ones
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    await waitFor(() => {
      expect(screen.getByText('Tracks (0 selected)')).toBeInTheDocument();
    });

    // Select some tracks by clicking their containers
    const trackContainers = screen.getAllByRole('checkbox');
    await user.click(trackContainers[0]); // Track 1
    await user.click(trackContainers[1]); // Track 2

    await waitFor(() => {
      expect(screen.getByText('Tracks (2 selected)')).toBeInTheDocument();
    });

    // Click auto timing button
    const autoTimingButton = screen.getByRole('button', {
      name: /Auto Timing \(Just Finished\)/,
    });
    await user.click(autoTimingButton);

    // Check if the datetime-local input has been populated with any value (timing calculation should have worked)
    await waitFor(() => {
      const startTimeInput = screen.getByDisplayValue(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
      );
      expect(startTimeInput).toBeInTheDocument();
    });

    // The calculation should be:
    // Track 1: 3:30 = 210 seconds
    // Track 2: 4:00 = 240 seconds
    // Total with gaps: 210 + 1 + 240 + 1 = 452 seconds
    // Start time should be current time (1640995200000) minus 452000ms
    // Which equals 1640994748000 = 2021-12-31T23:52:28
  });

  it('should hide timing section when no tracks are selected', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // First deselect all tracks
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    await waitFor(() => {
      expect(screen.getByText('Tracks (0 selected)')).toBeInTheDocument();
    });

    // Timing section should not be visible when no tracks are selected
    expect(screen.queryByText('Scrobble Timing')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Auto Timing (Just Finished)')
    ).not.toBeInTheDocument();
  });

  it('should show clear button when start time is set', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // First deselect all tracks, then select one track
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    // Select one track
    const trackContainers = screen.getAllByRole('checkbox');
    await user.click(trackContainers[0]); // Track 1

    const autoTimingButton = screen.getByRole('button', {
      name: /Auto Timing \(Just Finished\)/,
    });
    await user.click(autoTimingButton);

    // Clear button should appear
    const clearButton = screen.getByRole('button', { name: /Clear/ });
    expect(clearButton).toBeInTheDocument();

    // Click clear button
    await user.click(clearButton);

    // Start time should be cleared
    const startTimeInputs = screen.getAllByDisplayValue('');
    const startTimeInput = startTimeInputs.find(
      input => input.getAttribute('type') === 'datetime-local'
    );
    expect(startTimeInput).toHaveValue('');
  });

  it('should show appropriate help text based on timing state', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // First deselect all tracks, then select one track
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    // Select a track
    const trackContainers = screen.getAllByRole('checkbox');
    await user.click(trackContainers[0]); // Track 1

    // Initially should show default timing message
    expect(
      screen.getByText(/Tracks will be scrobbled with realistic timing/)
    ).toBeInTheDocument();

    // Use auto timing
    const autoTimingButton = screen.getByRole('button', {
      name: /Auto Timing \(Just Finished\)/,
    });
    await user.click(autoTimingButton);

    // Should show auto timing message
    expect(
      screen.getByText(/Auto timing: Tracks will end at current time/)
    ).toBeInTheDocument();

    // A time moved by hand is no longer "ends now"
    await user.click(screen.getByTitle('Move back 5 minutes'));
    expect(
      screen.queryByText(/Auto timing: Tracks will end at current time/)
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Tracks will be scrobbled starting from/)
    ).toBeInTheDocument();
  });
});

describe('ReleaseDetailsPage Side Selection', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();

    // Ensure localStorage mock is set up for this test
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      writable: true,
      configurable: true,
    });

    mockLocalStorage.clear();
    jest.spyOn(Date, 'now').mockReturnValue(1640995200000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should use the stored collection item id when it belongs to this release', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockLocalStorage.setItem('selectedCollectionItemId', '123');
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    renderWithProviders(<ReleaseDetailsPage />);

    expect(await screen.findByText(/Add to Discard Pile/)).toBeInTheDocument();
  });

  it('shows Add to crate and In crates chips for an owned release', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockLocalStorage.setItem('selectedCollectionItemId', '123');
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    mockApiService.getCratesForRelease.mockResolvedValue([
      { id: 'c1', name: 'Short jazz' },
    ]);
    renderWithProviders(<ReleaseDetailsPage />);

    expect(
      await screen.findByRole('button', { name: /add .* to a crate/i })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Short jazz' })
    ).toHaveAttribute('href', '#crates?id=c1');
    expect(mockApiService.getCratesForRelease).toHaveBeenCalledWith(123);
  });

  it('loads the release in the URL, not the previously stored one', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockLocalStorage.setItem('selectedCollectionItemId', '123');
    window.location.hash = '#release-details?id=777';
    mockApiService.getReleaseDetails.mockResolvedValue({
      ...mockRelease,
      id: 777,
      title: 'Linked Album',
    });
    try {
      renderWithProviders(<ReleaseDetailsPage />);

      expect(await screen.findByText('Linked Album')).toBeInTheDocument();
      expect(mockApiService.getReleaseDetails).toHaveBeenCalledWith(777);
      expect(mockApiService.getReleaseDetails).not.toHaveBeenCalledWith(123);
      // The stored collection item belongs to the other release
      expect(screen.queryByText(/Add to Discard Pile/)).not.toBeInTheDocument();
    } finally {
      window.location.hash = '';
    }
  });

  it('reloads when only the id in the URL changes', async () => {
    window.location.hash = '#release-details?id=777';
    mockApiService.getReleaseDetails.mockImplementation(async (id: number) => ({
      ...mockRelease,
      id,
      title: id === 777 ? 'Linked Album' : 'Second Album',
    }));
    try {
      renderWithProviders(<ReleaseDetailsPage />);
      expect(await screen.findByText('Linked Album')).toBeInTheDocument();
      // Stored so artist and track pages come back to this release
      expect(
        JSON.parse(mockLocalStorage.getItem('selectedRelease') as string).id
      ).toBe(777);

      act(() => {
        window.location.hash = '#release-details?id=888';
        window.dispatchEvent(new window.HashChangeEvent('hashchange'));
      });

      expect(await screen.findByText('Second Album')).toBeInTheDocument();
      expect(mockApiService.getReleaseDetails).toHaveBeenCalledWith(888);
    } finally {
      window.location.hash = '';
    }
  });

  it('loads the release in the URL when nothing is stored', async () => {
    window.location.hash = '#release-details?id=777';
    mockApiService.getReleaseDetails.mockResolvedValue({
      ...mockRelease,
      id: 777,
      title: 'Linked Album',
    });
    try {
      renderWithProviders(<ReleaseDetailsPage />);

      expect(await screen.findByText('Linked Album')).toBeInTheDocument();
    } finally {
      window.location.hash = '';
    }
  });

  it('asks the server whether this release is owned when nothing says so', async () => {
    window.location.hash = '#release-details?id=123';
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    mockApiService.isReleaseOwned.mockResolvedValue(true);
    try {
      renderWithProviders(<ReleaseDetailsPage />);

      expect(
        await screen.findByText(/Add to Discard Pile/)
      ).toBeInTheDocument();
      expect(mockApiService.isReleaseOwned).toHaveBeenCalledWith(123);
    } finally {
      window.location.hash = '';
    }
  });

  it('ignores a late ownership answer for the record it moved on from', async () => {
    window.location.hash = '#release-details?id=777';
    mockApiService.getReleaseDetails.mockImplementation(async (id: number) => ({
      ...mockRelease,
      id,
      title: id === 777 ? 'Linked Album' : 'Second Album',
    }));
    let answerFirst: (owned: boolean) => void = () => undefined;
    mockApiService.isReleaseOwned.mockImplementation((id: number) =>
      id === 777
        ? new Promise<boolean>(resolve => {
            answerFirst = resolve;
          })
        : Promise.resolve(false)
    );
    try {
      renderWithProviders(<ReleaseDetailsPage />);
      await screen.findByText('Linked Album');

      act(() => {
        window.location.hash = '#release-details?id=888';
        window.dispatchEvent(new window.HashChangeEvent('hashchange'));
      });
      await screen.findByText('Second Album');
      await act(async () => answerFirst(true));

      expect(screen.queryByText(/Add to Discard Pile/)).not.toBeInTheDocument();
    } finally {
      window.location.hash = '';
    }
  });

  it('shows a record opened from its URL as on the discard pile when it is', async () => {
    window.location.hash = '#release-details?id=123';
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    mockApiService.isReleaseOwned.mockResolvedValue(true);
    mockApiService.getDiscardPileCollectionIds.mockResolvedValue([123]);
    try {
      renderWithProviders(<ReleaseDetailsPage />);

      expect(await screen.findByText(/In Discard Pile/)).toBeInTheDocument();
      expect(screen.queryByText(/Add to Discard Pile/)).not.toBeInTheDocument();
    } finally {
      window.location.hash = '';
    }
  });

  it('trusts the server over a stored id for a record no longer owned', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockLocalStorage.setItem('selectedCollectionItemId', '123');
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    mockApiService.isReleaseOwned.mockResolvedValue(false);
    renderWithProviders(<ReleaseDetailsPage />);

    await screen.findByText('Test Album');
    await waitFor(() =>
      expect(screen.queryByText(/Add to Discard Pile/)).not.toBeInTheDocument()
    );
  });

  it('should ignore a stale collection item id left by a previous release', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockLocalStorage.setItem('selectedCollectionItemId', '999');
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Add to Discard Pile/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /add .* to a crate/i })
    ).not.toBeInTheDocument();
  });

  it('should not show side selection buttons for single-side albums', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // Should not show side selection section
    expect(screen.queryByText('Select by Side')).not.toBeInTheDocument();
    expect(screen.queryByText(/Side A/)).not.toBeInTheDocument();
  });

  it('should show side selection buttons for multi-side albums', async () => {
    mockLocalStorage.setItem(
      'selectedRelease',
      JSON.stringify(mockMultiSideRelease)
    );
    mockApiService.getReleaseDetails.mockResolvedValue(mockMultiSideRelease);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Double Album/i })
      ).toBeInTheDocument();
    });

    // Should show side selection section
    expect(screen.getByText('Select by Side')).toBeInTheDocument();

    // Should show individual side buttons
    expect(screen.getByRole('button', { name: /side A/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /side B/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /side C/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /side D/i })).toBeInTheDocument();

    // Should show disc buttons for multi-disc album
    expect(screen.getByText('By Disc:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Disc 1/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Disc 2/i })).toBeInTheDocument();
  });

  it('should select/deselect tracks when side button is clicked', async () => {
    mockLocalStorage.setItem(
      'selectedRelease',
      JSON.stringify(mockMultiSideRelease)
    );
    mockApiService.getReleaseDetails.mockResolvedValue(mockMultiSideRelease);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Double Album/i })
      ).toBeInTheDocument();
    });

    // Initially all tracks should be selected (8 tracks)
    expect(screen.getByText('Tracks (8 selected)')).toBeInTheDocument();

    // Click "Side A" button to deselect side A
    const sideAButton = screen.getByRole('button', { name: /side A/i });
    await user.click(sideAButton);

    // Should now have 6 tracks selected (8 - 2 from side A)
    await waitFor(() => {
      expect(screen.getByText('Tracks (6 selected)')).toBeInTheDocument();
    });

    // Click "Side A" button again to select side A
    await user.click(sideAButton);

    // Should be back to 8 tracks selected
    await waitFor(() => {
      expect(screen.getByText('Tracks (8 selected)')).toBeInTheDocument();
    });
  });

  it('keeps bonus CD tracks out of side C', async () => {
    const withBonusCd = {
      ...mockMultiSideRelease,
      tracklist: [
        { position: 'A1', title: 'Side A Track 1', duration: '3:30' },
        { position: 'B1', title: 'Side B Track 1', duration: '2:45' },
        { position: 'C1', title: 'Side C Track 1', duration: '3:45' },
        { position: 'C2', title: 'Side C Track 2', duration: '4:30' },
        { position: 'CD-01', title: 'Demo 1', duration: '3:00' },
        { position: 'CD-02', title: 'Demo 2', duration: '2:30' },
      ],
    };
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(withBonusCd));
    mockApiService.getReleaseDetails.mockResolvedValue(withBonusCd);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Tracks (6 selected)')).toBeInTheDocument();
    });

    const sideCButton = screen.getByRole('button', {
      name: 'Deselect side C with 2 tracks',
    });
    await user.click(sideCButton);

    // Only C1 and C2 are deselected; the CD tracks stay selected
    await waitFor(() => {
      expect(screen.getByText('Tracks (4 selected)')).toBeInTheDocument();
    });
  });

  it('offers Deselect All when a section heading is in the tracklist', async () => {
    const withHeading = {
      ...mockMultiSideRelease,
      tracklist: [
        { position: 'A1', title: 'Side A Track 1', duration: '3:30' },
        { position: 'C1', title: 'Side C Track 1', duration: '3:45' },
        { position: '', title: 'Bonus CD', duration: '' },
        { position: 'CD-01', title: 'Demo 1', duration: '3:00' },
      ],
    };
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(withHeading));
    mockApiService.getReleaseDetails.mockResolvedValue(withHeading);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Tracks (3 selected)')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Deselect All' }));
    expect(screen.getByText('Tracks (0 selected)')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Select side C with 1 track' })
    );
    expect(screen.getByText('Tracks (1 selected)')).toBeInTheDocument();
  });

  it('should select/deselect tracks when disc button is clicked', async () => {
    mockLocalStorage.setItem(
      'selectedRelease',
      JSON.stringify(mockMultiSideRelease)
    );
    mockApiService.getReleaseDetails.mockResolvedValue(mockMultiSideRelease);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Double Album/i })
      ).toBeInTheDocument();
    });

    // Initially all tracks should be selected (8 tracks)
    expect(screen.getByText('Tracks (8 selected)')).toBeInTheDocument();

    // Click "Disc 1" button to deselect disc 1 (sides A & B)
    const disc1Button = screen.getByRole('button', { name: /Disc 1/i });
    await user.click(disc1Button);

    // Should now have 4 tracks selected (8 - 4 from disc 1)
    await waitFor(() => {
      expect(screen.getByText('Tracks (4 selected)')).toBeInTheDocument();
    });

    // Click "Disc 1" button again to select disc 1
    await user.click(disc1Button);

    // Should be back to 8 tracks selected
    await waitFor(() => {
      expect(screen.getByText('Tracks (8 selected)')).toBeInTheDocument();
    });
  });

  it('should update button appearance based on selection state', async () => {
    // Ensure localStorage is set before rendering
    mockLocalStorage.setItem(
      'selectedRelease',
      JSON.stringify(mockMultiSideRelease)
    );

    // Verify the data was stored
    expect(mockLocalStorage.getItem('selectedRelease')).toBeTruthy();
    expect(JSON.parse(mockLocalStorage.getItem('selectedRelease')!).title).toBe(
      'Double Album'
    );

    mockApiService.getReleaseDetails.mockResolvedValue(mockMultiSideRelease);
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Double Album/i })
      ).toBeInTheDocument();
    });

    const sideAButton = screen.getByRole('button', { name: /side A/i });

    // Initially selected: shown as on (accent outline and check), pressed
    expect(sideAButton).toHaveClass('release-details-chip--on');
    expect(sideAButton).toHaveAttribute('aria-pressed', 'true');

    // Click to deselect
    await user.click(sideAButton);

    // Now off
    await waitFor(() => {
      expect(sideAButton).not.toHaveClass('release-details-chip--on');
    });
    expect(sideAButton).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('ReleaseDetailsPage Error Handling and Loading States', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocalStorage.clear();
    jest.spyOn(Date, 'now').mockReturnValue(1640995200000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should show loading state while fetching release details', () => {
    // Set localStorage but make API call never resolve to trigger loading state
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockImplementation(
      () => new Promise(() => {})
    ); // Never resolves

    renderWithProviders(<ReleaseDetailsPage />);

    expect(
      document.querySelector('.skeleton-release-details-header')
    ).toBeInTheDocument();
  });

  it('should show error when no release data is found in localStorage', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(
        screen.getByText(
          'No release data found. Please go back and select an album.'
        )
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Back to Collection')).toBeInTheDocument();
  });

  it('should show error when API call fails', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockRejectedValue(new Error('API Error'));

    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('API Error')).toBeInTheDocument();
    });
    expect(screen.getByText('Back to Collection')).toBeInTheDocument();
  });

  it('should show error when API call fails with non-Error exception', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockRejectedValue('String error');

    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(
        screen.getByText('Failed to load release details')
      ).toBeInTheDocument();
    });
  });

  it('should show error when release is null after loading', async () => {
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockResolvedValue(null);

    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      // The error message may vary depending on which property is accessed first
      expect(
        screen.getByText(/Cannot read properties of null/)
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Back to Collection')).toBeInTheDocument();
  });

  it('should handle invalid JSON in localStorage', async () => {
    mockLocalStorage.setItem('selectedRelease', 'invalid json');

    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      // Different Node versions may produce slightly different error messages
      expect(
        screen.getByText(
          /Unexpected token|JSON Parse error|Expected property name/i
        )
      ).toBeInTheDocument();
    });
  });
});

describe('ReleaseDetailsPage Scrobble Progress and Results', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
    mockLocalStorage.clear();
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    jest.spyOn(Date, 'now').mockReturnValue(1640995200000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should display scrobble progress with correct styling', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // Mock scrobble progress state by directly setting it
    // This tests the UI rendering of progress state
    const { rerender } = renderWithProviders(<ReleaseDetailsPage />);

    // Re-render with scrobble progress state
    const mockProgress = {
      current: 2,
      total: 5,
      success: 1,
      failed: 0,
      ignored: 1,
    };

    // We need to mock the component state, but since we can't directly access it,
    // we'll test the scrobble functionality that sets this state
    mockApiService.prepareTracksFromRelease.mockResolvedValue({
      tracks: [
        { track: 'Track 1', timestamp: 1640995200, duration: 180 },
        { track: 'Track 2', timestamp: 1640995380, duration: 240 },
      ],
    });

    mockApiService.scrobbleBatch.mockResolvedValue({
      sessionId: 'test-session',
    });
    mockApiService.getScrobbleProgress.mockResolvedValue({
      status: 'in_progress',
      progress: mockProgress,
    });

    // Select tracks and start scrobbling
    const scrobbleButton = screen.getByRole('button', {
      name: /Scrobble 3 Tracks/,
    });
    await user.click(scrobbleButton);

    // Wait for progress to be displayed
    await waitFor(() => {
      expect(screen.getByText('Scrobbling Progress:')).toBeInTheDocument();
      expect(screen.getByText('2 / 5')).toBeInTheDocument();
      // Progress stats are now rendered with Lucide SVG icons instead of emoji
      const progressStats = document.querySelector(
        '.release-details-progress-stats'
      );
      expect(progressStats).toBeInTheDocument();
      expect(progressStats?.textContent).toMatch(/1 successful/);
      expect(progressStats?.textContent).toMatch(/1 ignored/);
      expect(progressStats?.textContent).toMatch(/0 failed/);
    });
  });

  it('should display scrobble results with success styling', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // Mock successful scrobble completion
    mockApiService.prepareTracksFromRelease.mockResolvedValue({
      tracks: [{ track: 'Track 1', timestamp: 1640995200, duration: 180 }],
    });

    mockApiService.scrobbleBatch.mockResolvedValue({
      sessionId: 'test-session',
    });
    mockApiService.getScrobbleProgress.mockResolvedValue({
      status: 'completed',
      progress: {
        current: 1,
        total: 1,
        success: 1,
        failed: 0,
        ignored: 0,
      },
    });

    // Select tracks and start scrobbling
    const scrobbleButton = screen.getByRole('button', {
      name: /Scrobble 3 Tracks/,
    });
    await user.click(scrobbleButton);

    // Wait for results to be displayed
    await waitFor(() => {
      expect(screen.getByText('Scrobble Results:')).toBeInTheDocument();
      expect(screen.getByText(/1 successful/)).toBeInTheDocument();
      expect(screen.getByText('View on Last.fm')).toBeInTheDocument();
    });

    // Should have success styling
    const resultsContainer = screen
      .getByText('Scrobble Results:')
      .closest('.message');
    expect(resultsContainer).toHaveClass('success');
  });

  it('should display scrobble results with warning styling for ignored tracks', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // Mock scrobble with ignored tracks
    mockApiService.prepareTracksFromRelease.mockResolvedValue({
      tracks: [{ track: 'Track 1', timestamp: 1640995200, duration: 180 }],
    });

    mockApiService.scrobbleBatch.mockResolvedValue({
      sessionId: 'test-session',
    });
    mockApiService.getScrobbleProgress.mockResolvedValue({
      status: 'completed',
      progress: {
        current: 1,
        total: 1,
        success: 0,
        failed: 0,
        ignored: 1,
      },
    });

    // Select tracks and start scrobbling
    const scrobbleButton = screen.getByRole('button', {
      name: /Scrobble 3 Tracks/,
    });
    await user.click(scrobbleButton);

    // Wait for results to be displayed
    await waitFor(() => {
      expect(screen.getByText('Scrobble Results:')).toBeInTheDocument();
      expect(screen.getByText(/1 ignored/)).toBeInTheDocument();
      expect(
        screen.getByText(/Ignored scrobbles aren.t on Last.fm/)
      ).toBeInTheDocument();
    });

    // Should have warning styling
    const resultsContainer = screen
      .getByText('Scrobble Results:')
      .closest('.message');
    expect(resultsContainer).toHaveClass('warning');
  });

  it('should display scrobble results with error styling for failed tracks', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    // Mock scrobble with failed tracks
    mockApiService.prepareTracksFromRelease.mockResolvedValue({
      tracks: [{ track: 'Track 1', timestamp: 1640995200, duration: 180 }],
    });

    mockApiService.scrobbleBatch.mockResolvedValue({
      sessionId: 'test-session',
    });
    mockApiService.getScrobbleProgress.mockResolvedValue({
      status: 'completed',
      progress: {
        current: 1,
        total: 1,
        success: 0,
        failed: 1,
        ignored: 0,
      },
      error: 'API Error',
    });

    // Select tracks and start scrobbling
    const scrobbleButton = screen.getByRole('button', {
      name: /Scrobble 3 Tracks/,
    });
    await user.click(scrobbleButton);

    // Wait for results to be displayed
    await waitFor(() => {
      expect(screen.getByText('Scrobble Results:')).toBeInTheDocument();
      expect(screen.getByText(/1 failed/)).toBeInTheDocument();
      expect(screen.getByText('Details:')).toBeInTheDocument();
      expect(screen.getByText('API Error')).toBeInTheDocument();
    });

    // Should have error styling
    const resultsContainer = screen
      .getByText('Scrobble Results:')
      .closest('.message');
    expect(resultsContainer).toHaveClass('error');
  });
});

describe('ReleaseDetailsPage Last.fm Connection Testing', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
    mockLocalStorage.clear();
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
    jest.spyOn(Date, 'now').mockReturnValue(1640995200000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should test Last.fm connection successfully', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    mockApiService.testLastfmConnection.mockResolvedValue({
      success: true,
      message: 'Connection successful',
    });

    const testButton = screen.getByRole('button', {
      name: /Test Last\.fm Connection/,
    });
    await user.click(testButton);

    await waitFor(() => {
      expect(screen.getByText('Connection successful')).toBeInTheDocument();
    });

    const messageContainer = screen
      .getByText('Connection successful')
      .closest('.message');
    expect(messageContainer).toHaveClass('success');
  });

  it('should handle Last.fm connection test failure', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    mockApiService.testLastfmConnection.mockRejectedValue(
      new Error('Connection failed')
    );

    const testButton = screen.getByRole('button', {
      name: /Test Last\.fm Connection/,
    });
    await user.click(testButton);

    await waitFor(() => {
      expect(screen.getByText('Connection failed')).toBeInTheDocument();
    });

    const messageContainer = screen
      .getByText('Connection failed')
      .closest('.message');
    expect(messageContainer).toHaveClass('warning');
  });

  it('should get Last.fm session key successfully', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    mockApiService.getLastfmSessionKey.mockResolvedValue({
      sessionKey: 'test-session-key-123',
    });

    const sessionKeyButton = screen.getByRole('button', {
      name: /Get Session Key/,
    });
    await user.click(sessionKeyButton);

    await waitFor(() => {
      expect(screen.getByText('Session Key:')).toBeInTheDocument();
      expect(screen.getByText('test-session-key-123')).toBeInTheDocument();
      expect(
        screen.getByText('Use this in the debug script to test scrobbling')
      ).toBeInTheDocument();
    });
  });

  it('should handle Last.fm session key error', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    mockApiService.getLastfmSessionKey.mockRejectedValue(
      new Error('Session key error')
    );

    const sessionKeyButton = screen.getByRole('button', {
      name: /Get Session Key/,
    });
    await user.click(sessionKeyButton);

    await waitFor(() => {
      expect(screen.getByText('Error: Session key error')).toBeInTheDocument();
    });
  });

  it('should handle Last.fm session key error with non-Error exception', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    mockApiService.getLastfmSessionKey.mockRejectedValue('String error');

    const sessionKeyButton = screen.getByRole('button', {
      name: /Get Session Key/,
    });
    await user.click(sessionKeyButton);

    await waitFor(() => {
      expect(screen.getByText('Error: Unknown error')).toBeInTheDocument();
    });
  });

  it('should show authentication warning when Last.fm is not authenticated', async () => {
    renderWithProviders(<ReleaseDetailsPage />, mockUnauthenticatedAuthContext);

    await waitFor(() => {
      expect(screen.getByText('Test Album')).toBeInTheDocument();
    });

    expect(
      screen.getByText('Please authenticate with Last.fm to scrobble tracks.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Connect Last\.fm/ })
    ).toBeInTheDocument();

    // Should not show Last.fm connection buttons
    expect(
      screen.queryByText('Test Last.fm Connection')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Get Session Key')).not.toBeInTheDocument();
  });
});

describe('ReleaseDetailsPage Track Filtering and Interactions', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
    mockLocalStorage.clear();
    mockLocalStorage.setItem(
      'selectedRelease',
      JSON.stringify(mockDetailedRelease)
    );
    mockApiService.getReleaseDetails.mockResolvedValue(mockDetailedRelease);
    jest.spyOn(Date, 'now').mockReturnValue(1640995200000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should display detailed release information correctly', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    // Check for detailed release info
    expect(screen.getByText('Test Artist')).toBeInTheDocument();
    // Year, formats, labels and catalog number share one line, as on the
    // album page
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'P' &&
          el.textContent ===
            '2023 · Vinyl, LP · Label 1, Label 2 · Catalog: CAT-001'
      )
    ).toBeInTheDocument();
  });

  it('goes back to the album page when opened from it', async () => {
    window.location.hash = '#release-details?from=album';
    renderWithProviders(<ReleaseDetailsPage />);
    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'Back to Album' })
    );

    expect(window.location.hash).toBe('#album');
    window.location.hash = '';
  });

  it("opens the album's listening page from Listening stats", async () => {
    renderWithProviders(<ReleaseDetailsPage />);
    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    await userEvent.click(
      screen.getByRole('button', { name: /Listening stats/ })
    );

    expect(mockLocalStorage.getItem('selectedAlbum')).toBe(
      JSON.stringify({ artist: 'Test Artist', album: 'Detailed Album' })
    );
    const params = new URLSearchParams(window.location.hash.split('?')[1]);
    expect(window.location.hash.startsWith('#album?')).toBe(true);
    expect(params.get('artist')).toBe('Test Artist');
    expect(params.get('album')).toBe('Detailed Album');
    expect(params.get('from')).toBe('release-details');
    window.location.hash = '';
  });

  it('comes back to this record from the album page', async () => {
    window.location.hash = '#release-details?id=789';
    renderWithProviders(<ReleaseDetailsPage />);
    await screen.findByText('Detailed Album');

    await userEvent.click(
      screen.getByRole('button', { name: /Listening stats/ })
    );

    const params = new URLSearchParams(window.location.hash.split('?')[1]);
    expect(params.get('returnTo')).toBe('release-details?id=789');
    window.location.hash = '';
  });

  it('goes back to the exact album it was opened from', async () => {
    window.location.hash =
      '#release-details?id=123&from=album&returnTo=album%3Fartist%3DWeezer%26album%3DPinkerton';
    renderWithProviders(<ReleaseDetailsPage />);
    await screen.findByText('Detailed Album');

    await userEvent.click(
      screen.getByRole('button', { name: 'Back to Album' })
    );

    expect(window.location.hash).toBe('#album?artist=Weezer&album=Pinkerton');
    window.location.hash = '';
  });

  it('names the back button after the page it was opened from', async () => {
    window.location.hash = '#release-details?id=123&from=history';
    renderWithProviders(<ReleaseDetailsPage />);
    await screen.findByText('Detailed Album');

    await userEvent.click(
      screen.getByRole('button', { name: 'Back to History' })
    );

    expect(window.location.hash).toBe('#history');
    window.location.hash = '';
  });

  it('should handle individual track selection and deselection', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    // Initially all tracks should be selected
    expect(screen.getByText('Tracks (3 selected)')).toBeInTheDocument();

    // Deselect all tracks first
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    await waitFor(() => {
      expect(screen.getByText('Tracks (0 selected)')).toBeInTheDocument();
    });

    // Select individual tracks by clicking checkboxes
    const checkboxes = screen.getAllByRole('checkbox');

    // Select first track
    await user.click(checkboxes[0]);
    await waitFor(() => {
      expect(screen.getByText('Tracks (1 selected)')).toBeInTheDocument();
    });

    // Select second track
    await user.click(checkboxes[1]);
    await waitFor(() => {
      expect(screen.getByText('Tracks (2 selected)')).toBeInTheDocument();
    });

    // Deselect first track
    await user.click(checkboxes[0]);
    await waitFor(() => {
      expect(screen.getByText('Tracks (1 selected)')).toBeInTheDocument();
    });
  });

  it('should display track information with featured artists', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    // Check for track with featured artist
    expect(screen.getByText('1 Track 1')).toBeInTheDocument();
    expect(screen.getByText('Featured Artist')).toBeInTheDocument();
    expect(screen.getByText('3:30')).toBeInTheDocument();

    // Check for track without featured artist
    expect(screen.getByText('2 Track 2')).toBeInTheDocument();
    expect(screen.getByText('4:00')).toBeInTheDocument();
  });

  it('should handle track selection by clicking track container', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    // Deselect all tracks first
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    await waitFor(() => {
      expect(screen.getByText('Tracks (0 selected)')).toBeInTheDocument();
    });

    // Find track containers (they have onClick handlers)
    const trackContainers = screen.getAllByText(/Track \d/);

    // Click on first track container
    await user.click(trackContainers[0]);
    await waitFor(() => {
      expect(screen.getByText('Tracks (1 selected)')).toBeInTheDocument();
    });

    // Click on second track container
    await user.click(trackContainers[1]);
    await waitFor(() => {
      expect(screen.getByText('Tracks (2 selected)')).toBeInTheDocument();
    });
  });

  it('should handle select all/deselect all functionality', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    // Initially all tracks should be selected
    expect(screen.getByText('Tracks (3 selected)')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Deselect All/ })
    ).toBeInTheDocument();

    // Deselect all
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    await waitFor(() => {
      expect(screen.getByText('Tracks (0 selected)')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Select All/ })
      ).toBeInTheDocument();
    });

    // Select all
    const selectAllButton = screen.getByRole('button', { name: /Select All/ });
    await user.click(selectAllButton);

    await waitFor(() => {
      expect(screen.getByText('Tracks (3 selected)')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Deselect All/ })
      ).toBeInTheDocument();
    });
  });

  it('should disable scrobble button when no tracks are selected', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    // Initially scrobble button should be enabled
    const scrobbleButton = screen.getByRole('button', {
      name: /Scrobble 3 Tracks/,
    });
    expect(scrobbleButton).not.toBeDisabled();

    // Deselect all tracks
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    await waitFor(() => {
      expect(screen.getByText('Tracks (0 selected)')).toBeInTheDocument();
    });

    // Scrobble button should be disabled
    const disabledScrobbleButton = screen.getByRole('button', {
      name: /Scrobble 0 Tracks/,
    });
    expect(disabledScrobbleButton).toBeDisabled();
  });

  it('should handle custom start time input', async () => {
    renderWithProviders(<ReleaseDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Detailed Album')).toBeInTheDocument();
    });

    // Deselect all tracks, then select one
    const deselectAllButton = screen.getByRole('button', {
      name: /Deselect All/,
    });
    await user.click(deselectAllButton);

    const checkboxes = screen.getAllByRole('checkbox');
    await user.click(checkboxes[0]);

    await waitFor(() => {
      expect(screen.getByText('Tracks (1 selected)')).toBeInTheDocument();
    });

    // Find the datetime-local input
    const startTimeInput = screen.getByLabelText('Start Time:') as any;
    expect(startTimeInput.type).toBe('datetime-local');

    // Set a custom start time
    const customTime = '2023-12-01T14:30';
    await user.clear(startTimeInput);
    await user.type(startTimeInput, customTime);

    await waitFor(() => {
      expect(startTimeInput.value).toBe(customTime);
    });

    // Should show the formatted time
    expect(
      screen.getByText(/Tracks will be scrobbled starting from:/)
    ).toBeInTheDocument();
  });
});

describe('ReleaseDetailsPage tracks with parts', () => {
  const liveRelease = {
    ...mockRelease,
    id: 1187012,
    title: 'Rock N Roll Animal',
    artist: 'Lou Reed',
    tracklist: [
      {
        position: 'A1',
        title: 'Intro / Sweet Jane',
        duration: '7:55',
        subTracks: [
          { position: 'A1a', title: 'Intro' },
          { position: 'A1b', title: 'Sweet Jane' },
        ],
      },
      { position: 'A2', title: 'Heroin', duration: '13:11' },
      { position: 'B1', title: 'White Light/White Heat', duration: '5:15' },
    ],
  };
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
    mockLocalStorage.clear();
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(liveRelease));
    mockApiService.getReleaseDetails.mockResolvedValue(liveRelease);
    mockApiService.getAlbumHistory.mockResolvedValue({
      success: true,
      data: { found: false, plays: [] },
    });
    mockApiService.prepareTracksFromRelease.mockResolvedValue({ tracks: [] });
    mockApiService.scrobbleBatch.mockResolvedValue({ sessionId: 's' });
    mockApiService.getScrobbleProgress.mockResolvedValue({
      status: 'completed',
      progress: { current: 0, total: 0, success: 0, failed: 0, ignored: 0 },
    });
  });

  it('shows a track with parts as a selectable track in its side', async () => {
    renderWithProviders(<ReleaseDetailsPage />);
    await waitFor(() => {
      expect(screen.getByText(/A1 Intro \/ Sweet Jane/)).toBeInTheDocument();
    });
    expect(screen.getByText('Parts: Intro / Sweet Jane')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Scrobble 3 Tracks/ })
    ).toBeInTheDocument();
  });

  it('scrobbles a split track as its parts and remembers the choice', async () => {
    renderWithProviders(<ReleaseDetailsPage />);
    await waitFor(() => {
      expect(screen.getByText(/A1 Intro \/ Sweet Jane/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Split/ }));
    expect(
      screen.getByText('Scrobbled as Intro / Sweet Jane')
    ).toBeInTheDocument();
    expect(mockLocalStorage.getItem('listenography.splitTracks.1187012')).toBe(
      '[0]'
    );

    await user.click(screen.getByRole('button', { name: /Scrobble 4 Tracks/ }));
    await waitFor(() => {
      expect(mockApiService.prepareTracksFromRelease).toHaveBeenCalledWith(
        liveRelease,
        [0, 1, 2],
        expect.any(Number),
        [0]
      );
    });
  });
});

describe('ReleaseDetailsPage per-track play counts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      writable: true,
      configurable: true,
    });
    const release = {
      ...mockRelease,
      title: 'Good Time Boy',
      artist: 'Prof',
      tracklist: [
        { position: 'A1', title: 'Jewelry Duty feat. T-Pain', duration: '' },
        { position: 'A2', title: 'Dirt Work', duration: '' },
        { position: 'A3', title: 'Fighter', duration: '' },
      ],
    };
    mockLocalStorage.clear();
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(release));
    mockApiService.getReleaseDetails.mockResolvedValue(release);
  });

  afterEach(() => {
    mockApiService.getAlbumHistory.mockReset();
  });

  it('uses the server counts and follows track mappings for tracklist titles', async () => {
    mockApiService.getAlbumHistory.mockResolvedValue({
      found: true,
      artist: 'Prof',
      album: 'Good Time Boy',
      lastPlayed: 1640000000,
      playCount: 65,
      plays: [{ timestamp: 1640000000, track: 'Jewelry Duty (with T-Pain)' }],
      trackStats: {
        jewelryduty: { count: 57, lastPlayed: 1640000000 },
        dirtywork: { count: 8, lastPlayed: 1630000000 },
      },
      trackAliases: { dirtwork: 'dirtywork' },
    });

    renderWithProviders(<ReleaseDetailsPage />);

    expect(await screen.findByText('57 plays')).toBeInTheDocument();
    expect(screen.getByText('8 plays')).toBeInTheDocument();
    expect(screen.getAllByText(/\d+ plays?$/)).toHaveLength(2);
  });

  it('ignores inherited keys when following track aliases', async () => {
    const release = {
      ...mockRelease,
      tracklist: [{ position: 'A1', title: 'Constructor', duration: '' }],
    };
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(release));
    mockApiService.getReleaseDetails.mockResolvedValue(release);
    mockApiService.getAlbumHistory.mockResolvedValue({
      found: true,
      artist: 'Test Artist',
      album: 'Test Album',
      lastPlayed: 1640000000,
      playCount: 3,
      plays: [],
      trackStats: { constructor: { count: 3, lastPlayed: 1640000000 } },
      trackAliases: {},
    });

    renderWithProviders(<ReleaseDetailsPage />);

    expect(await screen.findByText('3 plays')).toBeInTheDocument();
  });

  it('counts from the plays list when the server sends no counts', async () => {
    mockApiService.getAlbumHistory.mockResolvedValue({
      found: true,
      artist: 'Prof',
      album: 'Good Time Boy',
      lastPlayed: 1640000000,
      playCount: 3,
      plays: [
        { timestamp: 1640000000, track: 'Jewelry Duty (with T-Pain)' },
        { timestamp: 1639000000, track: 'Jewelry Duty feat. T-Pain' },
        { timestamp: 1638000000, track: 'Fighter' },
      ],
    });

    renderWithProviders(<ReleaseDetailsPage />);

    expect(await screen.findByText('2 plays')).toBeInTheDocument();
    expect(screen.getByText('1 play')).toBeInTheDocument();
  });
});

describe('ReleaseDetailsPage records by several artists', () => {
  const api = mockApiService as typeof mockApiService & {
    getCompoundArtistMappings: jest.Mock;
    addCompoundArtistMapping: jest.Mock;
  };

  const showRecordBy = (artist: string) => {
    const release = { ...mockRelease, artist };
    mockLocalStorage.clear();
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(release));
    mockApiService.getReleaseDetails.mockResolvedValue(release);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      writable: true,
      configurable: true,
    });
    mockApiService.getAlbumHistory.mockResolvedValue({ found: false });
    forgetSplitCredits();
    api.getCompoundArtistMappings = jest.fn().mockResolvedValue({
      mappings: [
        {
          compoundName: 'Aesop Rock, Blockhead',
          components: ['Aesop Rock', 'Blockhead'],
          autoDetected: false,
          createdAt: 1,
        },
      ],
      total: 1,
    });
    api.addCompoundArtistMapping = jest.fn().mockResolvedValue({});
  });

  it('says a split record counts for each of its artists', async () => {
    showRecordBy('Aesop Rock, Blockhead');

    renderWithProviders(<ReleaseDetailsPage />);

    expect(
      await screen.findByText(/counts for Aesop Rock and Blockhead/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /count for each artist/i })
    ).not.toBeInTheDocument();
  });

  it('shows a record under another name as credited, linking to and counting for the artist behind it', async () => {
    api.getCompoundArtistMappings = jest.fn().mockResolvedValue({
      mappings: [
        {
          compoundName: 'Viktor Vaughn',
          components: ['MF Doom'],
          autoDetected: false,
          createdAt: 1,
        },
      ],
      total: 1,
    });
    showRecordBy('Viktor Vaughn');

    renderWithProviders(<ReleaseDetailsPage />);

    expect(await screen.findByText(/counts for MF Doom/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('link', {
        name: 'View artist details for Viktor Vaughn',
      })
    );
    expect(mockLocalStorage.getItem('selectedArtist')).toBe('MF Doom');
    expect(
      screen.queryByRole('link', { name: 'View artist details for MF Doom' })
    ).not.toBeInTheDocument();
  });

  it("links to each artist's page on a split record, not the credit's", async () => {
    showRecordBy('Aesop Rock, Blockhead');

    renderWithProviders(<ReleaseDetailsPage />);
    await screen.findByText(/counts for Aesop Rock and Blockhead/);

    expect(
      screen.getByRole('link', { name: 'View artist details for Aesop Rock' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', {
        name: 'View artist details for Aesop Rock, Blockhead',
      })
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('link', { name: 'View artist details for Blockhead' })
    );
    expect(mockLocalStorage.getItem('selectedArtist')).toBe('Blockhead');
  });

  it("names a split record's artists as the credit spells them", async () => {
    api.getCompoundArtistMappings = jest.fn().mockResolvedValue({
      mappings: [
        {
          compoundName: 'dr. dre, ice cube',
          components: ['dr. dre', 'ice cube'],
          autoDetected: true,
          createdAt: 1,
        },
      ],
      total: 1,
    });
    showRecordBy('Dr. Dre, Ice Cube');

    renderWithProviders(<ReleaseDetailsPage />);

    expect(
      await screen.findByRole('link', {
        name: 'View artist details for Ice Cube',
      })
    ).toBeInTheDocument();
  });

  it('offers to count a collaboration for each of its artists', async () => {
    showRecordBy('Billy Woods, Kenny Segal (2)');

    renderWithProviders(<ReleaseDetailsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: /count for each artist/i })
    );

    expect(api.addCompoundArtistMapping).toHaveBeenCalledWith(
      'Billy Woods, Kenny Segal (2)',
      ['Billy Woods', 'Kenny Segal']
    );
    expect(
      await screen.findByText(/counts for Billy Woods and Kenny Segal/)
    ).toBeInTheDocument();
  });

  it.each(['Test Artist', 'Bobby Bare, Jr.'])(
    'offers nothing for one artist (%s)',
    async artist => {
      showRecordBy(artist);

      renderWithProviders(<ReleaseDetailsPage />);
      await screen.findByRole('heading', { name: mockRelease.title });

      expect(
        screen.queryByRole('button', { name: /count for each artist/i })
      ).not.toBeInTheDocument();
    }
  );
});

describe('ReleaseDetailsPage refresh from Discogs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocalStorage.clear();
    mockLocalStorage.setItem('selectedRelease', JSON.stringify(mockRelease));
    mockApiService.getReleaseDetails.mockResolvedValue(mockRelease);
  });

  const refresh = async (fresh: unknown) => {
    const user = userEvent.setup();
    mockApiService.refreshRelease.mockResolvedValue(fresh);
    renderWithProviders(<ReleaseDetailsPage />);
    await user.click((await screen.findAllByRole('checkbox'))[0]);
    expect(screen.getByText('Tracks (2 selected)')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Refresh from Discogs' })
    );
  };

  it('shows the new sides, with every track selected', async () => {
    await refresh({
      ...mockRelease,
      tracklist: mockMultiSideRelease.tracklist,
    });

    expect(
      await screen.findByRole('button', {
        name: 'Deselect side D with 2 tracks',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Tracks (8 selected)')).toBeInTheDocument();
  });

  it("can't scrobble the old tracks while refreshing", async () => {
    let answer: (r: unknown) => void = () => undefined;
    mockApiService.refreshRelease.mockReturnValue(
      new Promise(resolve => (answer = resolve))
    );
    renderWithProviders(<ReleaseDetailsPage />);
    const scrobble = await screen.findByRole('button', {
      name: 'Scrobble 3 Tracks',
    });
    expect(scrobble).toBeEnabled();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Refresh from Discogs' }));
    expect(scrobble).toBeDisabled();

    await act(async () => answer(mockRelease));
    expect(scrobble).toBeEnabled();
  });

  it('keeps your selection when the tracklist is the same', async () => {
    await refresh({ ...mockRelease, year: 1999 });

    expect(await screen.findByText(/1999/)).toBeInTheDocument();
    expect(screen.getByText('Tracks (2 selected)')).toBeInTheDocument();
  });
});
