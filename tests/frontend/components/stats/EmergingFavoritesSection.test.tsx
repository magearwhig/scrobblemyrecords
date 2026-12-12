import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';
import { EmergingFavoritesSection } from '../../../../src/renderer/components/stats/EmergingFavoritesSection';
import { getApiService } from '../../../../src/renderer/services/api';
import {
  imagesApi,
  statsApi,
} from '../../../../src/renderer/services/statsApi';
import {
  CollectionItem,
  EmergingFavorite,
  EmergingFavoritesResult,
} from '../../../../src/shared/types';

jest.mock('../../../../src/renderer/services/statsApi', () => ({
  statsApi: { getEmergingFavorites: jest.fn() },
  imagesApi: {
    batchGetArtistImages: jest.fn(),
    batchGetAlbumCovers: jest.fn(),
  },
}));
jest.mock('../../../../src/renderer/services/api', () => ({
  getApiService: jest.fn(),
}));
jest.mock('../../../../src/renderer/utils/detailLinks', () => ({
  ...jest.requireActual('../../../../src/renderer/utils/detailLinks'),
  openRecord: jest.fn(),
}));

const mockStatsApi = statsApi as jest.Mocked<typeof statsApi>;
const mockImagesApi = imagesApi as jest.Mocked<typeof imagesApi>;
const api = {
  getLocalWantList: jest.fn(),
  getWishlist: jest.fn(),
  addToLocalWantList: jest.fn(),
  hideArtist: jest.fn(),
};

const DAY = 24 * 60 * 60;
const now = Math.floor(Date.now() / 1000);

const record = (id: number, artist: string, title: string, added: number) =>
  ({
    id,
    date_added: new Date((now - added * DAY) * 1000).toISOString(),
    release: {
      id,
      artist,
      title,
      format: ['Vinyl'],
      label: [],
      cover_image: `https://img/${id}.jpg`,
      resource_url: '',
    },
  }) as CollectionItem;

const weeks = (...recent: number[]) => [
  ...new Array<number>(13 - recent.length).fill(0),
  ...recent,
];

const souls: EmergingFavorite = {
  artist: 'Thee Sacred Souls',
  plays: 26,
  playsBefore: 0,
  firstPlayed: now - 50 * DAY,
  lastPlayed: now - DAY,
  listeningDays: 9,
  weeks: weeks(4, 0, 6, 3, 0, 5, 4, 4),
  topAlbum: {
    artist: 'Thee Sacred Souls',
    album: 'Got a Story to Tell',
    plays: 16,
  },
  topTrack: {
    artist: 'Thee Sacred Souls',
    album: 'Got a Story to Tell',
    track: 'Will I See You Again?',
    plays: 7,
  },
  ownedRecord: record(1, 'Thee Sacred Souls', 'Got a Story to Tell', 21),
  ownedCount: 2,
};

const manchester: EmergingFavorite = {
  artist: 'Manchester Orchestra',
  plays: 34,
  playsBefore: 1,
  firstPlayed: now - 900 * DAY,
  lastPlayed: now - 2 * DAY,
  listeningDays: 12,
  weeks: weeks(10, 10, 14),
  ownedCount: 0,
};

const goodAmerican: EmergingFavorite = {
  artist: 'Spanish Love Songs',
  album: 'Good American',
  plays: 17,
  playsBefore: 0,
  firstPlayed: now - 30 * DAY,
  lastPlayed: now - 3 * DAY,
  listeningDays: 5,
  weeks: weeks(5, 0, 6, 6),
  knownArtist: true,
};

const goodAlbum: EmergingFavorite = {
  artist: 'Morphine',
  album: 'Good',
  plays: 13,
  playsBefore: 0,
  firstPlayed: now - 20 * DAY,
  lastPlayed: now - 4 * DAY,
  listeningDays: 4,
  weeks: weeks(6, 7),
  knownArtist: false,
  ownedRecord: record(2, 'Morphine', 'Good', 25),
};

const pressGang: EmergingFavorite = {
  artist: 'The Murder City Devils',
  album: 'In Name and Blood',
  track: 'Press Gang',
  plays: 14,
  playsBefore: 0,
  firstPlayed: now - 40 * DAY,
  lastPlayed: now - DAY,
  listeningDays: 6,
  weeks: weeks(4, 4, 6),
  knownArtist: false,
};

const result = (
  overrides: Partial<EmergingFavoritesResult> = {}
): EmergingFavoritesResult => ({
  windowDays: 90,
  artists: { new: [souls], rising: [manchester] },
  albums: { new: [goodAmerican, goodAlbum], rising: [] },
  tracks: { new: [pressGang], rising: [] },
  minPlays: { artists: 10, albums: 10, tracks: 5 },
  hiddenCount: 0,
  ...overrides,
});

describe('EmergingFavoritesSection', () => {
  let intersect: () => void;

  beforeEach(() => {
    jest.clearAllMocks();
    global.IntersectionObserver = jest.fn(
      (
        cb: (
          entries: IntersectionObserverEntry[],
          observer: IntersectionObserver
        ) => void
      ) => {
        intersect = () =>
          cb(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            {} as IntersectionObserver
          );
        return {
          observe: jest.fn(),
          disconnect: jest.fn(),
          unobserve: jest.fn(),
        } as unknown as IntersectionObserver;
      }
    ) as unknown as typeof IntersectionObserver;
    mockStatsApi.getEmergingFavorites.mockResolvedValue({
      success: true,
      data: result(),
    });
    mockImagesApi.batchGetArtistImages.mockResolvedValue({
      success: true,
      data: {},
    });
    mockImagesApi.batchGetAlbumCovers.mockResolvedValue({
      success: true,
      data: {},
    });
    api.getLocalWantList.mockResolvedValue([]);
    api.getWishlist.mockResolvedValue([]);
    api.addToLocalWantList.mockResolvedValue({});
    api.hideArtist.mockResolvedValue(undefined);
    (getApiService as jest.Mock).mockReturnValue(api);
  });

  const show = async () => {
    render(<EmergingFavoritesSection />);
    intersect();
    return screen.findByRole('list', { name: 'Emerging favorites' });
  };

  it('loads when scrolled into view and starts with new artists in 90 days', async () => {
    render(<EmergingFavoritesSection />);
    expect(mockStatsApi.getEmergingFavorites).not.toHaveBeenCalled();

    intersect();
    const list = await screen.findByRole('list', {
      name: 'Emerging favorites',
    });

    expect(mockStatsApi.getEmergingFavorites).toHaveBeenCalledWith(90);
    expect(screen.getByRole('button', { name: 'Artists' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'New (1)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Rising (1)' })).toBeEnabled();
    const row = within(list).getAllByRole('listitem')[0];
    expect(row).toHaveTextContent('Thee Sacred Souls');
    expect(row).toHaveTextContent(/26 scrobbles · first scrobbled /);
    // Weeks counted from the first scrobble: 6 of the last 8 had plays
    expect(row).toHaveTextContent('On 9 days · 6 of the 8 weeks since');
    expect(row).toHaveTextContent('Start with');
    expect(row).toHaveTextContent('Got a Story to Tell');
    expect(row).toHaveTextContent('Will I See You Again?');
    expect(row).toHaveTextContent('On your shelf');
    expect(row).toHaveTextContent('added 3 weeks ago');
    expect(row).toHaveTextContent('2 records');
  });

  it('Rising shows how much more you scrobble them now', async () => {
    await show();

    await userEvent.click(screen.getByRole('button', { name: 'Rising (1)' }));

    const row = screen.getAllByRole('listitem')[0];
    expect(row).toHaveTextContent('Manchester Orchestra');
    expect(row).toHaveTextContent('34 scrobbles in 90 days · 1 before');
    expect(row).toHaveTextContent('On 12 days · 3 of the last 13 weeks');
  });

  it('albums say whether the artist is new to you, and offer Monitor when not owned', async () => {
    await show();

    await userEvent.click(screen.getByRole('button', { name: 'Albums' }));

    const [american, good] = screen.getAllByRole('listitem');
    expect(american).toHaveTextContent('Good American');
    expect(american).toHaveTextContent('From an artist you know');
    expect(good).toHaveTextContent('New artist');
    expect(good).toHaveTextContent('On your shelf');
    expect(
      within(good).queryByRole('button', { name: /Monitor/ })
    ).not.toBeInTheDocument();

    await userEvent.click(
      within(american).getByRole('button', {
        name: 'Monitor Good American for vinyl',
      })
    );

    expect(api.addToLocalWantList).toHaveBeenCalledWith({
      artist: 'Spanish Love Songs',
      album: 'Good American',
      playCount: 17,
      lastPlayed: goodAmerican.lastPlayed,
    });
    expect(await within(american).findByText('Monitoring')).toBeInTheDocument();
  });

  it('says when an album is already monitored or on your wishlist', async () => {
    api.getLocalWantList.mockResolvedValue([
      { artist: 'Spanish Love Songs', album: 'Good American' },
    ]);
    await show();

    await userEvent.click(screen.getByRole('button', { name: 'Albums' }));

    const american = screen.getAllByRole('listitem')[0];
    expect(await within(american).findByText('Monitoring')).toBeInTheDocument();
  });

  it('tracks show the album they are on', async () => {
    await show();

    await userEvent.click(screen.getByRole('button', { name: 'Tracks' }));

    const row = screen.getAllByRole('listitem')[0];
    expect(row).toHaveTextContent('Press Gang');
    expect(row).toHaveTextContent('The Murder City Devils');
    expect(within(row).getByText('From')).toBeInTheDocument();
    expect(within(row).getByText('In Name and Blood')).toBeInTheDocument();
  });

  it('a list with nothing in it says so, and the other is still there', async () => {
    await show();
    await userEvent.click(screen.getByRole('button', { name: 'Albums' }));

    expect(screen.getByRole('button', { name: 'Rising (0)' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Rising (0)' }));

    expect(
      screen.getByText(/No albums rising in the last 90 days/)
    ).toBeInTheDocument();
  });

  it('another window loads again', async () => {
    await show();

    await userEvent.selectOptions(screen.getByLabelText('In the last'), '30');

    expect(mockStatsApi.getEmergingFavorites).toHaveBeenLastCalledWith(30);
  });

  it('Hide takes an artist off the list', async () => {
    await show();

    await userEvent.click(
      screen.getByRole('button', { name: 'Hide Thee Sacred Souls' })
    );

    expect(api.hideArtist).toHaveBeenCalledWith('Thee Sacred Souls');
    expect(screen.queryByText('Thee Sacred Souls')).not.toBeInTheDocument();
    // Loaded again, so the server leaves out every spelling of the artist
    expect(mockStatsApi.getEmergingFavorites).toHaveBeenCalledTimes(2);
  });

  it('knows an album is monitored whatever its case', async () => {
    api.getLocalWantList.mockResolvedValue([
      { artist: 'spanish love songs', album: 'GOOD AMERICAN' },
    ]);
    await show();

    await userEvent.click(screen.getByRole('button', { name: 'Albums' }));

    const american = screen.getAllByRole('listitem')[0];
    expect(await within(american).findByText('Monitoring')).toBeInTheDocument();
  });

  it('a Monitor made while the want list loads stays monitored', async () => {
    let finishWishlist: (items: never[]) => void = () => undefined;
    api.getWishlist.mockReturnValue(
      new Promise(resolve => {
        finishWishlist = resolve;
      })
    );
    await show();
    await userEvent.click(screen.getByRole('button', { name: 'Albums' }));
    const american = screen.getAllByRole('listitem')[0];

    await userEvent.click(
      within(american).getByRole('button', {
        name: 'Monitor Good American for vinyl',
      })
    );
    expect(await within(american).findByText('Monitoring')).toBeInTheDocument();

    await act(async () => finishWishlist([]));

    expect(within(american).getByText('Monitoring')).toBeInTheDocument();
  });

  it('shows six at first, with a way to see the rest', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      ...souls,
      artist: `Band ${i + 1}`,
    }));
    mockStatsApi.getEmergingFavorites.mockResolvedValue({
      success: true,
      data: result({ artists: { new: many, rising: [] } }),
    });
    await show();

    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 8' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    await userEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
  });

  it('says so when the lists cannot be loaded', async () => {
    mockStatsApi.getEmergingFavorites.mockRejectedValue(new Error('down'));
    render(<EmergingFavoritesSection />);
    intersect();

    expect(
      await screen.findByText("Couldn't load emerging favorites.")
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
