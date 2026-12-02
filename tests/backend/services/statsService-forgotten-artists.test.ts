import { MappingService } from '../../../src/backend/services/mappingService';
import { ScrobbleHistoryStorage } from '../../../src/backend/services/scrobbleHistoryStorage';
import { StatsService } from '../../../src/backend/services/statsService';
import { FileStorage } from '../../../src/backend/utils/fileStorage';
import {
  CollectionItem,
  ScrobbleHistoryIndex,
} from '../../../src/shared/types';

const DAY = 24 * 60 * 60;
const now = Math.floor(Date.now() / 1000);

/** Midday on a date, so the local year and day never shift */
const at = (year: number, month: number, day: number) =>
  Math.floor(new Date(year, month - 1, day, 12).getTime() / 1000);

/** `perDay` plays of `track` on each of `days` consecutive days */
const playsOn = (
  year: number,
  month: number,
  firstDay: number,
  days: number,
  perDay: number,
  track: string
) =>
  Array.from({ length: days * perDay }, (_, i) => ({
    timestamp:
      at(year, month, firstDay + Math.floor(i / perDay)) + (i % perDay),
    track,
  }));

const entry = (plays: Array<{ timestamp: number; track?: string }>) => ({
  lastPlayed: Math.max(...plays.map(p => p.timestamp)),
  playCount: plays.length,
  plays,
});

// The Long Winters: 62 plays, last in 2010. Most in 2007 (30), and 2008 (20)
// is within half of that, so the peak is 2007-2008. Another artist played
// more in 2007, so The Long Winters ranks second that year.
const index = {
  albums: {
    'the long winters|ultimatum': entry([
      ...playsOn(2006, 6, 1, 5, 2, 'Cinnamon'), // 10 plays on 5 days
      ...playsOn(2007, 6, 1, 5, 3, 'Cinnamon'), // 15 plays on 5 days
      ...playsOn(2007, 7, 1, 5, 3, 'Ultimatum'), // 15 plays on 5 days
    ]),
    'the long winters|putting the days to bed': entry([
      ...playsOn(2008, 6, 1, 4, 5, 'Pushover'), // 20 plays on 4 days
      ...playsOn(2010, 6, 1, 1, 2, 'Hindsight'), // 2 plays on 1 day
    ]),
    'other artist|big album': entry([
      ...playsOn(2007, 3, 1, 10, 5, 'Hit'),
      { timestamp: now - DAY, track: 'Hit' },
    ]),
    'small band|tiny ep': entry(playsOn(2005, 1, 1, 1, 5, 'Song')),
    'podcast guy|episodes': entry(playsOn(2009, 1, 1, 4, 5, 'Episode')),
  },
  unresolved: {},
  totalScrobbles: 0,
  lastSyncTimestamp: now,
  oldestScrobbleDate: at(2005, 1, 1),
} as unknown as ScrobbleHistoryIndex;

const historyStorage = {
  getIndex: jest.fn().mockResolvedValue(index),
  getAlbumHistoryFuzzy: jest
    .fn()
    .mockResolvedValue({ entry: null, matchType: 'none' }),
  fuzzyNormalizeKey: (artist: string, album: string) =>
    `${artist.toLowerCase()}|${album.toLowerCase()}`,
} as unknown as ScrobbleHistoryStorage;

const fileStorage = {
  readJSON: jest.fn().mockResolvedValue(null),
  writeJSON: jest.fn().mockResolvedValue(undefined),
  writeJSONWithBackup: jest.fn().mockResolvedValue(undefined),
} as unknown as FileStorage;

const noMappings = {
  getAllAlbumMappings: jest.fn().mockResolvedValue([]),
  getAllArtistMappings: jest.fn().mockResolvedValue([]),
  getAlbumMapping: jest.fn().mockResolvedValue(null),
} as unknown as MappingService;

const daysToBed = {
  id: 111,
  date_added: '2020-01-01T00:00:00Z',
  release: {
    id: 111,
    title: 'Putting the Days to Bed',
    artist: 'The Long Winters',
    format: ['Vinyl'],
    label: ['Barsuk'],
    cover_image: 'https://img/days.jpg',
    resource_url: '',
  },
} as CollectionItem;

describe('StatsService.getForgottenArtists', () => {
  let stats: StatsService;

  beforeEach(() => {
    stats = new StatsService(fileStorage, historyStorage);
    stats.setMappingService(noMappings);
  });

  it('lists artists with enough plays and none in the dormant period, most played first', async () => {
    const { artists, totalMatching } = await stats.getForgottenArtists(
      365,
      10,
      [daysToBed]
    );

    // Other Artist played yesterday; Small Band has too few plays
    expect(artists.map(a => [a.artist, a.allTimePlayCount])).toEqual([
      ['The Long Winters', 62],
      ['Podcast Guy', 20],
    ]);
    expect(totalMatching).toBe(2);
  });

  it("describes the artist's listening: last scrobble, listening days, years, peak", async () => {
    const { artists } = await stats.getForgottenArtists(365, 10, [daysToBed]);
    const lw = artists[0];

    expect(lw.lastPlayed).toBe(at(2010, 6, 1) + 1);
    expect(lw.firstPlayed).toBe(at(2006, 6, 1));
    expect(lw.daysSincePlay).toBe(Math.floor((now - lw.lastPlayed) / DAY));
    expect(lw.listeningDays).toBe(20);
    expect(lw.yearsPlayed).toBe(4);
    expect(lw.peak).toEqual({
      year: 2007,
      from: 2007,
      to: 2008,
      plays: 30,
      rank: 2,
    });
  });

  it('suggests where to start, and the record to pull from your shelf', async () => {
    const { artists } = await stats.getForgottenArtists(365, 10, [daysToBed]);
    const lw = artists[0];

    expect(lw.topAlbum).toEqual({
      artist: 'The Long Winters',
      album: 'Ultimatum',
      plays: 40,
    });
    expect(lw.topTrack).toEqual({
      artist: 'The Long Winters',
      album: 'Ultimatum',
      track: 'Cinnamon',
      plays: 25,
    });
    expect(lw.ownedAlbum?.album).toBe('Putting the Days to Bed');
    expect(lw.ownedAlbum?.plays).toBe(22);
    expect(lw.ownedAlbum?.collectionItem.id).toBe(111);
    expect(lw.ownedCount).toBe(1);
    expect(lw.ownedCoverUrl).toBe('https://img/days.jpg');

    const podcast = artists[1];
    expect(podcast.ownedCount).toBe(0);
    expect(podcast.ownedAlbum).toBeUndefined();
  });

  it('an owned record with no plays is still the one to pull', async () => {
    const unplayed = {
      ...daysToBed,
      id: 222,
      release: {
        ...daysToBed.release,
        id: 222,
        title: 'When I Pretend to Fall',
      },
    } as CollectionItem;
    const { artists } = await stats.getForgottenArtists(365, 10, [unplayed]);

    expect(artists[0].ownedAlbum).toEqual({
      artist: 'The Long Winters',
      album: 'When I Pretend to Fall',
      plays: 0,
      collectionItem: unplayed,
    });
  });

  it('leaves out hidden artists, whatever their case, and counts them', async () => {
    const { artists, totalMatching, hiddenCount } =
      await stats.getForgottenArtists(365, 10, [], ['PODCAST GUY ']);

    expect(artists.map(a => a.artist)).toEqual(['The Long Winters']);
    expect(totalMatching).toBe(1);
    expect(hiddenCount).toBe(1);
  });

  it('a shorter dormant period or lower minimum changes who qualifies', async () => {
    const lower = await stats.getForgottenArtists(365, 1, []);
    expect(lower.artists.map(a => a.artist)).toContain('Small Band');

    // With no dormant period, every artist with a play qualifies
    const all = await stats.getForgottenArtists(0, 1, []);
    expect(all.artists.map(a => a.artist)).toContain('Other Artist');
  });

  it('counts a record credited to a collaboration as owned by the artist', async () => {
    const garbology = {
      id: 333,
      date_added: '2020-01-01T00:00:00Z',
      release: {
        id: 333,
        title: 'Garbology',
        artist: 'Aesop Rock, Blockhead',
        format: ['Vinyl'],
        label: [],
        resource_url: '',
      },
    } as CollectionItem;
    const collabIndex = {
      ...index,
      albums: {
        'aesop rock|garbology': entry(playsOn(2021, 3, 1, 12, 5, 'Jazz Hands')),
      },
    } as unknown as ScrobbleHistoryIndex;
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(collabIndex),
    } as unknown as ScrobbleHistoryStorage;
    const collabStats = new StatsService(fileStorage, storage);
    collabStats.setMappingService(noMappings);

    const { artists } = await collabStats.getForgottenArtists(365, 10, [
      garbology,
    ]);

    expect(artists[0].ownedAlbum?.collectionItem.id).toBe(333);
    expect(artists[0].ownedCount).toBe(1);
  });

  it('a new scrobble after a sync takes the artist off the list at once', async () => {
    const first = await stats.getForgottenArtists(365, 10, []);
    expect(first.artists.map(a => a.artist)).toContain('The Long Winters');

    const synced = {
      ...index,
      albums: {
        ...index.albums,
        'the long winters|ultimatum': entry([
          ...index.albums['the long winters|ultimatum'].plays,
          { timestamp: now - DAY, track: 'Cinnamon' },
        ]),
      },
      lastSyncTimestamp: now + 1,
    } as unknown as ScrobbleHistoryIndex;
    (historyStorage.getIndex as jest.Mock).mockResolvedValueOnce(synced);

    const second = await stats.getForgottenArtists(365, 10, []);
    expect(second.artists.map(a => a.artist)).not.toContain('The Long Winters');
  });
});
