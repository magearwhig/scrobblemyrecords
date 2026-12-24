/**
 * The Stats rankings' "View all" pages: each list paged, with a total, in
 * the same order as the box on the Stats page.
 */
import { ScrobbleHistoryStorage } from '../../src/backend/services/scrobbleHistoryStorage';
import {
  RankingPage,
  StatsService,
} from '../../src/backend/services/statsService';
import { FileStorage } from '../../src/backend/utils/fileStorage';
import { ScrobbleHistoryIndex } from '../../src/shared/types';

const now = Math.floor(Date.now() / 1000);
const plays = (count: number, track: string) =>
  Array.from({ length: count }, (_, i) => ({
    timestamp: now - 3600 - i,
    track,
  }));

// Plays: Delta 4, Alpha 2, Charlie 2, Bravo 1 (a tie between Alpha and
// Charlie, broken by name)
const index = {
  albums: {
    'delta|d1': { lastPlayed: now, playCount: 4, plays: plays(4, 'D Song') },
    'charlie|c1': { lastPlayed: now, playCount: 2, plays: plays(2, 'C Song') },
    'alpha|a1': { lastPlayed: now, playCount: 2, plays: plays(2, 'A Song') },
    'bravo|b1': { lastPlayed: now, playCount: 1, plays: plays(1, 'B Song') },
  },
  totalScrobbles: 9,
  lastSyncTimestamp: now,
  oldestScrobbleDate: now - 100000,
} as unknown as ScrobbleHistoryIndex;

const stats = () =>
  new StatsService(
    {
      readJSON: jest.fn().mockResolvedValue(null),
      writeJSON: jest.fn().mockResolvedValue(undefined),
      writeJSONWithBackup: jest.fn().mockResolvedValue(undefined),
    } as unknown as FileStorage,
    {
      getIndex: jest.fn().mockResolvedValue(index),
      getAlbumHistoryFuzzy: jest
        .fn()
        .mockResolvedValue({ entry: null, matchType: 'none' }),
      fuzzyNormalizeKey: (a: string, b: string) =>
        `${a.toLowerCase()}|${b.toLowerCase()}`,
      normalizeKey: (a: string, b: string) =>
        `${a.toLowerCase().trim()}|${b.toLowerCase().trim()}`,
    } as unknown as ScrobbleHistoryStorage
  );

describe('ranking pages', () => {
  it('artists: ties broken by name, a page from an offset, and the total', async () => {
    const service = stats();
    expect((await service.getTopArtists('all', 10)).map(a => a.artist)).toEqual(
      ['Delta', 'Alpha', 'Charlie', 'Bravo']
    );

    const page: RankingPage = { offset: 1 };
    const rows = await service.getTopArtists(
      'all',
      2,
      undefined,
      undefined,
      page
    );

    expect(rows.map(a => a.artist)).toEqual(['Alpha', 'Charlie']);
    expect(page.total).toBe(4);
  });

  it('albums and tracks page the same way', async () => {
    const service = stats();
    const albums: RankingPage = { offset: 2 };
    const tracks: RankingPage = { offset: 3 };

    expect(
      (
        await service.getTopAlbums(
          'all',
          5,
          undefined,
          undefined,
          undefined,
          albums
        )
      ).map(a => a.artist)
    ).toEqual(['Charlie', 'Bravo']);
    expect(albums.total).toBe(4);
    expect(
      (await service.getTopTracks('all', 5, undefined, undefined, tracks)).map(
        t => t.track
      )
    ).toEqual(['B Song']);
    expect(tracks.total).toBe(4);
  });
});
