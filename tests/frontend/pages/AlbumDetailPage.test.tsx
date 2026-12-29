import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';
import AlbumDetailPage from '../../../src/renderer/pages/AlbumDetailPage';
import { imagesApi, statsApi } from '../../../src/renderer/services/statsApi';
import {
  AlbumDetailRecord as AlbumRecord,
  AlbumDetailResponse,
} from '../../../src/shared/types';

// Mock recharts to avoid rendering issues in jsdom (used by AlbumListeningArc)
jest.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='responsive-container'>{children}</div>
  ),
  AreaChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='area-chart'>{children}</div>
  ),
  Area: () => <div data-testid='area' />,
  XAxis: () => <div data-testid='x-axis' />,
  YAxis: () => <div data-testid='y-axis' />,
  CartesianGrid: () => <div data-testid='cartesian-grid' />,
  Tooltip: () => <div data-testid='tooltip' />,
}));

// Mock statsApi (both methods that the page transitively uses)
jest.mock('../../../src/renderer/services/statsApi', () => ({
  statsApi: {
    getAlbumDetail: jest.fn(),
    getAlbumListeningArc: jest.fn(),
  },
  imagesApi: {
    batchGetAlbumCovers: jest.fn(),
  },
}));

// Mock spotifyUtils so the Play button doesn't try to open URIs in jsdom
jest.mock('../../../src/renderer/utils/spotifyUtils', () => ({
  playAlbumOnSpotify: jest.fn(),
  playTrackOnSpotify: jest.fn(),
}));

const mockStatsApi = statsApi as jest.Mocked<typeof statsApi>;
const mockImagesApi = imagesApi as jest.Mocked<typeof imagesApi>;

const baseAlbumData: AlbumDetailResponse = {
  artist: 'Radiohead',
  album: 'Kid A',
  playCount: 312,
  firstPlayed: 1553040000,
  lastPlayed: 1706745600,
  tracks: [
    {
      track: 'Everything In Its Right Place',
      playCount: 87,
      lastPlayed: 1706745600,
    },
    { track: 'Kid A', playCount: 64, lastPlayed: 1706659200 },
    { track: 'Idioteque', playCount: 52, lastPlayed: 1706572800 },
  ],
  arc: [
    { period: '2024-01', playCount: 35, trackCount: 4 },
    { period: '2024-02', playCount: 42, trackCount: 5 },
  ],
  inCollection: false,
  records: [],
  mappings: {},
};

const record = (releaseId: number, extra: Partial<AlbumRecord> = {}) => ({
  releaseId,
  artist: 'Radiohead',
  title: 'Kid A',
  format: ['Vinyl', 'LP'],
  label: ['XL Recordings'],
  ...extra,
});

const setSelectedAlbum = (
  value: { artist: string; album: string } | string | null
) => {
  (localStorage.getItem as jest.Mock).mockImplementation((key: string) => {
    if (key !== 'selectedAlbum') return null;
    if (value === null) return null;
    if (typeof value === 'string') return value;
    return JSON.stringify(value);
  });
};

const mockCreateAlbumMappingsBatch = jest.fn();
const mockRemoveDiscoveryAlbumMapping = jest.fn();
const mockAddNotification = jest.fn();
const mockGetCratesForRelease = jest.fn();
const mockMergeTracks = jest.fn();
const mockRemoveTrackMapping = jest.fn();

jest.mock('../../../src/renderer/context/AppContext', () => ({
  useApp: () => ({ state: { serverUrl: 'http://localhost:3001' } }),
}));

jest.mock('../../../src/renderer/hooks/useNotifications', () => ({
  useNotifications: () => ({ addNotification: mockAddNotification }),
}));

// Loads its own data; tested in GenreLine.test.tsx
jest.mock('../../../src/renderer/components/GenreLine', () => ({
  __esModule: true,
  default: ({ artist, album }: { artist: string; album?: string }) => (
    <div data-testid='genre-line'>{`${artist}|${album ?? ''}`}</div>
  ),
}));

jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => ({
    createAlbumMappingsBatch: mockCreateAlbumMappingsBatch,
    removeDiscoveryAlbumMapping: mockRemoveDiscoveryAlbumMapping,
    getCrates: jest.fn().mockResolvedValue([]),
    getCratesForRelease: mockGetCratesForRelease,
    setCrateOverride: jest.fn(),
    mergeTracks: mockMergeTracks,
    removeTrackMapping: mockRemoveTrackMapping,
  }),
}));

jest.mock('../../../src/renderer/components/AlbumLabelLine', () => ({
  __esModule: true,
  default: ({ artist, album }: { artist: string; album: string }) => (
    <div data-testid='album-label-line'>{`${artist}|${album}`}</div>
  ),
}));

describe('AlbumDetailPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCratesForRelease.mockResolvedValue([]);
    setSelectedAlbum({ artist: 'Radiohead', album: 'Kid A' });
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: baseAlbumData,
    });
    // AlbumListeningArc fetches its own data — keep it from rejecting noisily.
    mockStatsApi.getAlbumListeningArc.mockResolvedValue({
      success: true,
      data: baseAlbumData.arc,
    });
    mockImagesApi.batchGetAlbumCovers.mockResolvedValue({
      success: true,
      data: {},
    });
    // Reset hash so each test starts clean.
    window.location.hash = '';
  });

  afterEach(() => {
    (localStorage.getItem as jest.Mock).mockReset();
    window.location.hash = '';
  });

  // -------------------------------------------------------------- loading

  it('renders skeleton/back-button while loading', () => {
    mockStatsApi.getAlbumDetail.mockReturnValue(new Promise(() => {}));
    render(<AlbumDetailPage />);
    expect(
      screen.getByRole('button', { name: /back to stats/i })
    ).toBeInTheDocument();
    // Album title not yet rendered
    expect(screen.queryByText('Kid A')).not.toBeInTheDocument();
  });

  // -------------------------------------------------------------- cover

  it("looks up a cover for an album you don't own", async () => {
    mockImagesApi.batchGetAlbumCovers.mockResolvedValue({
      success: true,
      data: { 'radiohead|kid a': 'https://example.com/kid-a.jpg' },
    });

    render(<AlbumDetailPage />);

    const cover = await screen.findByAltText('Kid A cover');
    expect(cover).toHaveAttribute('src', 'https://example.com/kid-a.jpg');
    expect(mockImagesApi.batchGetAlbumCovers).toHaveBeenCalledWith([
      { artist: 'Radiohead', album: 'Kid A' },
    ]);
  });

  it('keeps the collection cover without looking one up', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: { ...baseAlbumData, coverUrl: 'https://example.com/owned.jpg' },
    });

    render(<AlbumDetailPage />);

    const cover = await screen.findByAltText('Kid A cover');
    expect(cover).toHaveAttribute('src', 'https://example.com/owned.jpg');
    expect(mockImagesApi.batchGetAlbumCovers).not.toHaveBeenCalled();
  });

  it("shows the placeholder when the cover image doesn't load", async () => {
    mockImagesApi.batchGetAlbumCovers.mockResolvedValue({
      success: true,
      data: { 'radiohead|kid a': 'https://example.com/gone.jpg' },
    });

    const { container } = render(<AlbumDetailPage />);

    fireEvent.error(await screen.findByAltText('Kid A cover'));

    expect(screen.queryByAltText('Kid A cover')).not.toBeInTheDocument();
    expect(
      container.querySelector('.album-detail-cover-placeholder')
    ).toBeInTheDocument();
  });

  it("shows the empty record cover when a record's image doesn't load", async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 12345,
        coverUrl: 'https://example.com/owned.jpg',
        records: [record(12345, { coverUrl: 'https://example.com/gone.jpg' })],
      },
    });

    const { container } = render(<AlbumDetailPage />);
    await screen.findByAltText('Kid A cover');
    const recordCover = container.querySelector(
      'img.album-detail-record-cover'
    );
    if (!recordCover) throw new Error('record cover not shown');
    expect(recordCover).toHaveAttribute('src', 'https://example.com/gone.jpg');

    fireEvent.error(recordCover);

    expect(
      container.querySelector('img.album-detail-record-cover')
    ).not.toBeInTheDocument();
    expect(
      container.querySelector('.album-detail-record-cover--empty')
    ).toBeInTheDocument();
  });

  // -------------------------------------------------------------- happy path

  it('renders album, artist, scrobble count, and tracks on success', async () => {
    render(<AlbumDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });

    // ArtistLink renders with an aria-label 'View artist details for ...'
    expect(
      screen.getByRole('link', { name: /view artist details for radiohead/i })
    ).toBeInTheDocument();

    expect(screen.getByText(/312 scrobbles/)).toBeInTheDocument();

    // Tracks list — TrackLink wraps each title
    expect(
      screen.getByRole('link', {
        name: /view track details for everything in its right place/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /view track details for idioteque/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/87 plays/)).toBeInTheDocument();
    expect(screen.getByText(/52 plays/)).toBeInTheDocument();
  });

  it('pluralises "scrobble" correctly when playCount is 1', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: { ...baseAlbumData, playCount: 1 },
    });
    render(<AlbumDetailPage />);
    // Match "1 scrobble" *not* followed by an "s" — guards against the
    // "1 scrobbles" pluralization regression.
    await waitFor(() => {
      expect(screen.getByText(/^1 scrobble(\s|$|[^s])/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/1 scrobbles/)).not.toBeInTheDocument();
  });

  it('calls statsApi.getAlbumDetail with the correct artist + album', async () => {
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(mockStatsApi.getAlbumDetail).toHaveBeenCalledWith(
        'Radiohead',
        'Kid A'
      );
    });
  });

  it('renders the listening arc section', async () => {
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: /listening arc over time/i })
      ).toBeInTheDocument();
    });
  });

  // -------------------------------------------------------------- empty / malformed

  it('renders empty state when selectedAlbum is missing', async () => {
    setSelectedAlbum(null);
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('No album selected')).toBeInTheDocument();
    });
    expect(mockStatsApi.getAlbumDetail).not.toHaveBeenCalled();
  });

  it('renders empty state when selectedAlbum is malformed JSON', async () => {
    setSelectedAlbum('not-json');
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('No album selected')).toBeInTheDocument();
    });
    expect(mockStatsApi.getAlbumDetail).not.toHaveBeenCalled();
  });

  it('renders empty state when selectedAlbum is missing required fields', async () => {
    // Object that parses fine but lacks .artist
    (localStorage.getItem as jest.Mock).mockImplementation((key: string) =>
      key === 'selectedAlbum' ? JSON.stringify({ album: 'Kid A' }) : null
    );
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('No album selected')).toBeInTheDocument();
    });
  });

  // -------------------------------------------------------------- error path

  it('renders error state when API returns success: false', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: false,
      error: 'Server exploded',
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Could not load album')).toBeInTheDocument();
      expect(screen.getByText('Server exploded')).toBeInTheDocument();
    });
  });

  it('renders error state when API throws', async () => {
    mockStatsApi.getAlbumDetail.mockRejectedValue(new Error('Network down'));
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Could not load album')).toBeInTheDocument();
      expect(screen.getByText('Network down')).toBeInTheDocument();
    });
  });

  // -------------------------------------------------------------- collection / nav

  it("shows the label line for an album you don't own, by the names it was opened with", async () => {
    // The page may show other names (e.g. a mapping's target album); the
    // label key is worked out from the names the album was opened with
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: { ...baseAlbumData, artist: 'RADIOHEAD', album: 'Kid A (Mapped)' },
    });

    render(<AlbumDetailPage />);

    expect(await screen.findByTestId('album-label-line')).toHaveTextContent(
      'Radiohead|Kid A'
    );
  });

  it('leaves the label line out for an owned album', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: { ...baseAlbumData, inCollection: true, collectionReleaseId: 1 },
    });

    render(<AlbumDetailPage />);
    await screen.findByRole('heading', { level: 1 });

    expect(screen.queryByTestId('album-label-line')).not.toBeInTheDocument();
  });

  it('has no record button when the album is not owned', async () => {
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', {
        name: /scrobble this record|choose a record/i,
      })
    ).not.toBeInTheDocument();
    // Crates only hold owned albums
    expect(
      screen.queryByRole('button', { name: /to a crate/i })
    ).not.toBeInTheDocument();
  });

  it('prefers collectionArtist for visible casing when in collection', async () => {
    // Mirrors the resolver behaviour where data.artist is a lowercased
    // canonical key but data.collectionArtist is the proper-cased Discogs
    // name. The H1-area artist link should show the cased version.
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        artist: 'ted leo / pharmacists',
        album: 'Hearts of Oak',
        inCollection: true,
        collectionReleaseId: 4242,
        collectionArtist: 'Ted Leo / Pharmacists',
        collectionAlbum: 'Hearts of Oak',
      },
    });
    render(<AlbumDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Hearts of Oak' })
      ).toBeInTheDocument();
    });

    // Visible H1-area artist link uses the cased name
    expect(
      screen.getByRole('link', {
        name: /view artist details for ted leo \/ pharmacists/i,
      })
    ).toBeInTheDocument();

    // Lowercased name should not appear as a visible artist link
    const lowercasedLink = screen.queryByRole('link', {
      name: 'View artist details for ted leo / pharmacists',
    });
    // The matcher is case-insensitive above; here we check the literal text
    // content of links, which should be the cased version, not the lowercased one.
    expect(lowercasedLink?.textContent).not.toBe('ted leo / pharmacists');
  });

  it('falls back to data.artist for display when not in collection', async () => {
    // Without a collectionArtist override, the canonical artist key is what
    // we have to display. (Resolver gives back whatever it has.)
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        artist: 'Some Artist',
        inCollection: false,
      },
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('link', {
          name: /view artist details for some artist/i,
        })
      ).toBeInTheDocument();
    });
  });

  describe('Discogs link', () => {
    const discogsLink = () =>
      screen.findByRole('link', { name: /on discogs$/i });

    it('searches Discogs for an album you do not own', async () => {
      mockStatsApi.getAlbumDetail.mockResolvedValue({
        success: true,
        data: {
          ...baseAlbumData,
          artist: 'king geedorah',
          album: 'Take Me to Your Leader',
        },
      });
      render(<AlbumDetailPage />);

      const href = (await discogsLink()).getAttribute('href') ?? '';
      const url = new URL(href);
      expect(url.origin + url.pathname).toBe('https://www.discogs.com/search/');
      expect(url.searchParams.get('q')).toBe(
        'king geedorah Take Me to Your Leader'
      );
      expect(url.searchParams.get('type')).toBe('master');
      expect(await discogsLink()).toHaveAttribute('target', '_blank');
    });

    it('opens the release for the one record you own', async () => {
      mockStatsApi.getAlbumDetail.mockResolvedValue({
        success: true,
        data: {
          ...baseAlbumData,
          inCollection: true,
          collectionReleaseId: 12345,
          collectionArtist: 'Radiohead',
          collectionAlbum: 'Kid A',
          records: [record(12345)],
        },
      });
      render(<AlbumDetailPage />);

      expect(await discogsLink()).toHaveAttribute(
        'href',
        'https://www.discogs.com/release/12345'
      );
    });

    it('searches when you own several records of it', async () => {
      mockStatsApi.getAlbumDetail.mockResolvedValue({
        success: true,
        data: {
          ...baseAlbumData,
          inCollection: true,
          collectionReleaseId: 1,
          collectionArtist: 'Radiohead (2)',
          collectionAlbum: 'Kid A',
          records: [record(1), record(2)],
        },
      });
      render(<AlbumDetailPage />);

      const url = new URL((await discogsLink()).getAttribute('href') ?? '');
      expect(url.searchParams.get('q')).toBe('Radiohead Kid A');
    });
  });

  it('offers Scrobble this record in the header for an album with one record', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 12345,
        collectionArtist: 'Radiohead',
        collectionAlbum: 'Kid A',
        records: [record(12345)],
      },
    });
    render(<AlbumDetailPage />);
    const user = userEvent.setup();
    const header = await screen.findByRole('button', {
      name: /^scrobble this record$/i,
    });
    await user.click(header);
    expect(window.location.hash).toMatch(/^#release-details\?id=12345&/);

    expect(
      screen.getByRole('button', { name: 'Add Kid A to a crate' })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(mockGetCratesForRelease).toHaveBeenCalledWith(12345)
    );
  });

  it("an owned album shows its records' labels, each once, as links", async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 1,
        collectionArtist: 'Radiohead',
        collectionAlbum: 'Kid A',
        records: [
          record(1, { label: ['XL Recordings', 'Capitol'] }),
          record(2, { label: ['XL Recordings (2)', 'Not On Label'] }),
        ],
      },
    });
    window.location.hash = '#album';
    render(<AlbumDetailPage />);

    const xl = await screen.findByRole('link', {
      name: 'View label details for XL Recordings',
    });
    expect(
      screen.getAllByRole('link', { name: /^View label details for/ })
    ).toHaveLength(2);
    expect(
      screen.getByRole('link', { name: 'View label details for Capitol' })
    ).toBeInTheDocument();
    // The looked-up label line is for albums you don't own
    expect(screen.queryByTestId('album-label-line')).not.toBeInTheDocument();

    await userEvent.click(xl);
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'selectedLabel',
      'XL Recordings'
    );
    expect(window.location.hash).toBe('#label?from=album');
  });

  it('an owned album with no real label shows no label line', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 1,
        collectionArtist: 'Radiohead',
        collectionAlbum: 'Kid A',
        records: [record(1, { label: ['Not On Label'] })],
      },
    });
    render(<AlbumDetailPage />);

    await screen.findByRole('region', { name: 'Your record' });
    expect(
      screen.queryByRole('link', { name: /^View label details for/ })
    ).not.toBeInTheDocument();
  });

  it('lists every record you own, each opening its own Release Details', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 1,
        collectionArtist: 'Radiohead',
        collectionAlbum: 'Kid A',
        records: [
          record(1, { year: 2000, catalogNumber: 'XLLP 782' }),
          record(2, { year: 0, format: ['CD'], label: [] }),
        ],
      },
    });
    render(<AlbumDetailPage />);

    const card = await screen.findByRole('region', { name: 'Your records' });
    const items = within(card).getAllByRole('listitem');
    expect(
      within(items[0]).getByText('2000 · Vinyl, LP · XL Recordings · XLLP 782')
    ).toBeInTheDocument();
    // An unknown year (Discogs 0) and no label are left out
    expect(within(items[1]).getByText('CD')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', {
      name: /^scrobble this record/i,
    });
    expect(buttons).toHaveLength(2);

    await userEvent.click(buttons[1]);

    expect(localStorage.setItem).toHaveBeenCalledWith(
      'selectedRelease',
      JSON.stringify({ id: 2, artist: 'Radiohead', title: 'Kid A' })
    );
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'selectedCollectionItemId',
      '2'
    );
    // The record by id, and the way back to this exact album
    const params = new URLSearchParams(window.location.hash.split('?')[1]);
    expect(window.location.hash.startsWith('#release-details?')).toBe(true);
    expect(params.get('id')).toBe('2');
    expect(params.get('from')).toBe('album');
    expect(params.get('returnTo')).toBe('album?artist=Radiohead&album=Kid+A');
  });

  it('with several records, Choose a record takes you to the list', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 1,
        records: [record(1), record(2)],
      },
    });
    const user = userEvent.setup();
    render(<AlbumDetailPage />);

    await user.click(
      await screen.findByRole('button', { name: 'Choose a record' })
    );

    const list = screen.getByRole('region', { name: 'Your records' });
    expect(list).toHaveFocus();
    expect(window.location.hash).toBe('');
  });

  it('calls a single record "Your record"', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 1,
        records: [record(1)],
      },
    });
    render(<AlbumDetailPage />);

    expect(
      await screen.findByRole('region', { name: 'Your record' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Scrobble this record: Kid A' })
    ).toBeInTheDocument();
  });

  it('has no records card for an album you do not own', async () => {
    render(<AlbumDetailPage />);

    await screen.findByText('Kid A', { selector: 'h1' });
    expect(screen.queryByText(/^your records?$/i)).not.toBeInTheDocument();
  });

  it('opens the album named in the URL, ahead of the stored one', async () => {
    window.location.hash = '#album?artist=Weezer&album=Pinkerton&from=stats';
    render(<AlbumDetailPage />);

    await waitFor(() =>
      expect(mockStatsApi.getAlbumDetail).toHaveBeenCalledWith(
        'Weezer',
        'Pinkerton'
      )
    );
    expect(mockStatsApi.getAlbumDetail).not.toHaveBeenCalledWith(
      'Radiohead',
      'Kid A'
    );
  });

  it('stores the album opened from its URL, for pages that come back by route', async () => {
    // Storage still holds Kid A (beforeEach); the URL names Pinkerton
    window.location.hash = '#album?artist=Weezer&album=Pinkerton&from=stats';
    render(<AlbumDetailPage />);

    await waitFor(() =>
      expect(localStorage.setItem).toHaveBeenCalledWith(
        'selectedAlbum',
        JSON.stringify({ artist: 'Weezer', album: 'Pinkerton' })
      )
    );
  });

  it('shows no album for a URL naming only half of one', async () => {
    window.location.hash = '#album?artist=Weezer&from=stats';
    render(<AlbumDetailPage />);

    expect(await screen.findByText('No album selected')).toBeInTheDocument();
    expect(mockStatsApi.getAlbumDetail).not.toHaveBeenCalled();
  });

  it('loads another album when the URL changes on the same page', async () => {
    window.location.hash = '#album?artist=Radiohead&album=Kid%20A';
    render(<AlbumDetailPage />);
    await screen.findByRole('heading', { level: 1, name: 'Kid A' });

    window.location.hash = '#album?artist=Weezer&album=Pinkerton';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));

    await waitFor(() =>
      expect(mockStatsApi.getAlbumDetail).toHaveBeenLastCalledWith(
        'Weezer',
        'Pinkerton'
      )
    );
  });

  it('goes back to the exact page it came from', async () => {
    window.location.hash =
      '#album?artist=Radiohead&album=Kid%20A&from=release-details&returnTo=release-details%3Fid%3D42';
    const user = userEvent.setup();
    render(<AlbumDetailPage />);
    await screen.findByRole('heading', { level: 1, name: 'Kid A' });

    await user.click(
      screen.getByRole('button', { name: 'Back to Release Details' })
    );

    expect(window.location.hash).toBe('#release-details?id=42');
  });

  it('back button navigates to the ?from= page', async () => {
    window.location.hash = '#album?from=history';
    const user = userEvent.setup();
    render(<AlbumDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });

    const back = screen.getByRole('button', { name: /back to history/i });
    await user.click(back);
    expect(window.location.hash).toBe('#history');
  });

  it('back button defaults to #stats when no ?from= is present', async () => {
    const user = userEvent.setup();
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });
    const back = screen.getByRole('button', { name: /back to stats/i });
    await user.click(back);
    expect(window.location.hash).toBe('#stats');
  });

  // -------------------------------------------------------------- mappings

  it('renders no mapping cards when mappings object is empty', async () => {
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Album Mapping')).not.toBeInTheDocument();
    expect(screen.queryByText('Artist Mapping')).not.toBeInTheDocument();
    expect(screen.queryByText('Compound Artist')).not.toBeInTheDocument();
    expect(screen.queryByText('Merged Versions')).not.toBeInTheDocument();
    // With no mappings + not in collection, we render a friendly fallback card
    expect(
      screen.getByText(/no special mappings or collection link/i)
    ).toBeInTheDocument();
  });

  it('renders only the album mapping card when only that mapping exists', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        mappings: {
          albumMapping: {
            historyArtist: 'Radiohead',
            historyAlbum: 'kid a',
            collectionArtist: 'Radiohead',
            collectionAlbum: 'Kid A',
          },
        },
      },
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Album Mapping')).toBeInTheDocument();
    });
    expect(screen.queryByText('Artist Mapping')).not.toBeInTheDocument();
    expect(screen.queryByText('Compound Artist')).not.toBeInTheDocument();
  });

  it('renders only the artist mapping card when only that mapping exists', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        mappings: {
          artistMapping: {
            discogsName: 'Danny Brown (2)',
            lastfmName: 'Danny Brown',
          },
        },
      },
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Artist Mapping')).toBeInTheDocument();
    });
    expect(screen.getByText('Danny Brown (2)')).toBeInTheDocument();
    expect(screen.getByText('Danny Brown')).toBeInTheDocument();
    expect(screen.queryByText('Album Mapping')).not.toBeInTheDocument();
  });

  it('renders only the compound artist card when only that mapping exists', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        mappings: {
          compoundArtist: {
            compoundName: 'Danny Brown & Jane Remover',
            components: ['Danny Brown', 'Jane Remover'],
          },
        },
      },
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Compound Artist')).toBeInTheDocument();
    });
    // Each component renders as a clickable ArtistLink
    expect(
      screen.getByRole('link', { name: /view artist details for danny brown/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: /view artist details for jane remover/i,
      })
    ).toBeInTheDocument();
  });

  it('says a record under another name counts for the artist behind it', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        mappings: {
          compoundArtist: {
            compoundName: 'Viktor Vaughn',
            components: ['MF Doom'],
          },
        },
      },
    });
    render(<AlbumDetailPage />);

    expect(await screen.findByText('Another name')).toBeInTheDocument();
    expect(screen.queryByText('Compound Artist')).not.toBeInTheDocument();
    expect(screen.getByText(/is another name of/)).toHaveTextContent(
      'Viktor Vaughn is another name of MF Doom'
    );
    expect(
      screen.getByRole('link', { name: /view artist details for mf doom/i })
    ).toBeInTheDocument();
  });

  it('renders all mapping cards when all are present', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        inCollection: true,
        collectionReleaseId: 999,
        collectionArtist: 'Danny Brown',
        collectionAlbum: 'XXX',
        mappings: {
          albumMapping: {
            historyArtist: 'Danny Brown',
            historyAlbum: 'xxx',
            collectionArtist: 'Danny Brown',
            collectionAlbum: 'XXX',
          },
          artistMapping: {
            discogsName: 'Danny Brown (2)',
            lastfmName: 'Danny Brown',
          },
          compoundArtist: {
            compoundName: 'Danny Brown & Jane Remover',
            components: ['Danny Brown', 'Jane Remover'],
          },
        },
      },
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Album Mapping')).toBeInTheDocument();
    });
    expect(screen.getByText('Artist Mapping')).toBeInTheDocument();
    expect(screen.getByText('Compound Artist')).toBeInTheDocument();
  });

  // -------------------------------------------------------------- forward-compat

  it('renders no merged-versions card when mergedVersions is undefined', async () => {
    // baseAlbumData.mappings has no mergedVersions key — guard against rendering
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Merged Versions')).not.toBeInTheDocument();
  });

  it('renders a merged-versions card and unmerges a version', async () => {
    const user = userEvent.setup();
    mockRemoveDiscoveryAlbumMapping.mockResolvedValue(undefined);
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        mappings: {
          mergedVersions: [
            {
              historyArtist: 'radiohead',
              historyAlbum: 'kid a (deluxe)',
              collectionArtist: 'Radiohead',
              collectionAlbum: 'Kid A',
            },
          ],
        },
      },
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Merged Versions')).toBeInTheDocument();
    });
    expect(screen.getByText(/kid a \(deluxe\)/)).toBeInTheDocument();

    await user.click(screen.getByLabelText('Unmerge kid a (deluxe)'));

    expect(mockRemoveDiscoveryAlbumMapping).toHaveBeenCalledWith(
      'radiohead',
      'kid a (deluxe)'
    );
    await waitFor(() =>
      expect(mockStatsApi.getAlbumDetail).toHaveBeenCalledTimes(2)
    );
  });

  // -------------------------------------------------------------- track merges

  it('merges ticked tracks under the chosen name', async () => {
    const user = userEvent.setup();
    mockMergeTracks.mockResolvedValue(2);
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        artist: 'Prof',
        album: 'Good Time Boy',
        trackMappingAlbum: { artist: 'prof', album: 'good time boy' },
        tracks: [
          {
            track: 'Dirty Work',
            playCount: 7,
            lastPlayed: 1706745600,
            spellings: ['Dirty Work', 'Dirty work'],
          },
          { track: 'Kia Boy', playCount: 5, lastPlayed: 1706659200 },
          {
            track: 'Dirt Work',
            playCount: 1,
            lastPlayed: 1706572800,
            spellings: ['Dirt Work'],
          },
        ],
      },
    });
    render(<AlbumDetailPage />);

    await user.click(
      await screen.findByRole('button', { name: /Merge tracks/ })
    );
    expect(
      screen.getByText(/Tick the tracks that are the same song/)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Merge$/ })).toBeDisabled();

    await user.click(screen.getByLabelText('Select Dirt Work'));
    await user.click(screen.getByLabelText('Select Dirty Work'));
    // Defaults to the most-played row's name
    expect(screen.getByRole('combobox')).toHaveValue('Dirty Work');
    await user.click(screen.getByRole('button', { name: /^Merge$/ }));

    expect(mockMergeTracks).toHaveBeenCalledWith(
      'prof',
      'good time boy',
      ['Dirt Work', 'Dirty Work', 'Dirty work'],
      'Dirty Work'
    );
    await waitFor(() =>
      expect(mockStatsApi.getAlbumDetail).toHaveBeenCalledTimes(2)
    );
    expect(mockAddNotification).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'success', title: 'Tracks merged' })
    );
    expect(screen.queryByLabelText('Select Dirt Work')).not.toBeInTheDocument();
  });

  it('lets you pick another name and cancel', async () => {
    const user = userEvent.setup();
    render(<AlbumDetailPage />);

    await user.click(
      await screen.findByRole('button', { name: /Merge tracks/ })
    );
    await user.click(screen.getByLabelText('Select Kid A'));
    await user.click(screen.getByLabelText('Select Idioteque'));
    await user.selectOptions(screen.getByRole('combobox'), 'Idioteque');
    expect(screen.getByRole('combobox')).toHaveValue('Idioteque');

    await user.click(screen.getByRole('button', { name: /Cancel/ }));
    expect(screen.queryByLabelText('Select Kid A')).not.toBeInTheDocument();
    expect(mockMergeTracks).not.toHaveBeenCalled();
  });

  it('reports a failed merge', async () => {
    const user = userEvent.setup();
    mockMergeTracks.mockRejectedValue(new Error('disk full'));
    render(<AlbumDetailPage />);

    await user.click(
      await screen.findByRole('button', { name: /Merge tracks/ })
    );
    await user.click(screen.getByLabelText('Select Kid A'));
    await user.click(screen.getByLabelText('Select Idioteque'));
    await user.click(screen.getByRole('button', { name: /^Merge$/ }));

    await waitFor(() =>
      expect(mockAddNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'alert', message: 'disk full' })
      )
    );
    expect(screen.getByLabelText('Select Kid A')).toBeInTheDocument();
  });

  it('renders a merged-tracks card and unmerges a track', async () => {
    const user = userEvent.setup();
    mockRemoveTrackMapping.mockResolvedValue(undefined);
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: {
        ...baseAlbumData,
        mappings: {
          mergedTracks: [
            {
              historyArtist: 'radiohead',
              historyAlbum: 'kid a',
              historyTrack: 'Idiotheque',
              cacheTrack: 'Idioteque',
            },
          ],
        },
      },
    });
    render(<AlbumDetailPage />);

    expect(await screen.findByText('Merged Tracks')).toBeInTheDocument();
    expect(screen.getByText(/Idiotheque → Idioteque/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Unmerge Idiotheque'));

    expect(mockRemoveTrackMapping).toHaveBeenCalledWith(
      'radiohead',
      'kid a',
      'Idiotheque'
    );
    await waitFor(() =>
      expect(mockStatsApi.getAlbumDetail).toHaveBeenCalledTimes(2)
    );
  });

  // -------------------------------------------------------------- scale

  it('renders cleanly with a 100-track album', async () => {
    const longTracks = Array.from({ length: 100 }, (_, i) => ({
      track: `Track ${i + 1}`,
      playCount: 100 - i,
      lastPlayed: 1706745600 - i * 3600,
    }));
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: { ...baseAlbumData, tracks: longTracks },
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });
    // First and last tracks both rendered — confirms layout doesn't truncate
    expect(
      screen.getByRole('link', { name: /view track details for track 1$/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /view track details for track 100$/i })
    ).toBeInTheDocument();
  });

  it('renders an empty arc gracefully', async () => {
    mockStatsApi.getAlbumDetail.mockResolvedValue({
      success: true,
      data: { ...baseAlbumData, arc: [] },
    });
    mockStatsApi.getAlbumListeningArc.mockResolvedValue({
      success: true,
      data: [],
    });
    render(<AlbumDetailPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Kid A' })
      ).toBeInTheDocument();
    });
    // Page still renders — arc area shows its own empty state internally
    expect(
      screen.getByRole('region', { name: /listening arc over time/i })
    ).toBeInTheDocument();
  });
});
