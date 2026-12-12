import { MappingService } from '../../../src/backend/services/mappingService';
import { ScrobbleHistoryStorage } from '../../../src/backend/services/scrobbleHistoryStorage';
import { StatsService } from '../../../src/backend/services/statsService';
import { FileStorage } from '../../../src/backend/utils/fileStorage';
import {
  CollectionItem,
  ScrobbleHistoryIndex,
} from '../../../src/shared/types';

const DAY = 24 * 60 * 60;

/** Midday `days` ago (local time), so a day never shifts */
const daysAgo = (days: number) => {
  const d = new Date();
  return Math.floor(
    new Date(d.getFullYear(), d.getMonth(), d.getDate() - days, 12).getTime() /
      1000
  );
};

/** `perDay` plays of `track`, on `days` days starting `from` days ago */
const playsFrom = (from: number, days: number, perDay: number, track: string) =>
  Array.from({ length: days * perDay }, (_, i) => ({
    timestamp: daysAgo(from - Math.floor(i / perDay)) + (i % perDay),
    track,
  }));

const entry = (plays: Array<{ timestamp: number; track?: string }>) => ({
  lastPlayed: Math.max(...plays.map(p => p.timestamp)),
  playCount: plays.length,
  plays,
});

const index = (extra: Record<string, ReturnType<typeof entry>> = {}) =>
  ({
    albums: {
      // New: first scrobbled 30 days ago, 12 plays on 6 days
      'new band|first lp': entry([
        ...playsFrom(30, 4, 2, 'Opener'), // 8 plays, 30..27 days ago
        ...playsFrom(5, 2, 2, 'Closer'), // 4 plays, 5..4 days ago
      ]),
      // An artist you know, with a new album
      'old fave|classic': entry(playsFrom(2000, 20, 5, 'Oldie')),
      'old fave|new record': entry(playsFrom(14, 11, 1, 'Single')),
      // Rising: 2 plays two years ago, 15 now
      'rising star|debut': entry([
        ...playsFrom(730, 1, 2, 'Hook'),
        ...playsFrom(20, 5, 3, 'Hook'),
      ]),
      // Steady: played a lot before, so not rising
      'steady|album': entry([
        ...playsFrom(500, 10, 5, 'Staple'),
        ...playsFrom(10, 5, 3, 'Staple'),
      ]),
      // Too few plays to list
      'too few|ep': entry(playsFrom(3, 2, 2, 'Song')),
      // Hidden in Discovery
      'podcast guy|episodes': entry(playsFrom(40, 10, 2, 'Episode')),
      ...extra,
    },
    unresolved: {},
    totalScrobbles: 0,
    lastSyncTimestamp: 1,
    oldestScrobbleDate: daysAgo(2000),
  }) as unknown as ScrobbleHistoryIndex;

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

const firstLp = {
  id: 201,
  date_added: '2026-11-10T10:00:00-08:00',
  release: {
    id: 201,
    title: 'First LP',
    artist: 'New Band',
    format: ['Vinyl'],
    label: ['Indie'],
    cover_image: 'https://img/first.jpg',
    resource_url: '',
  },
} as CollectionItem;

const historyOf = (value: ScrobbleHistoryIndex) =>
  ({
    getIndex: jest.fn().mockResolvedValue(value),
    getAlbumHistoryFuzzy: jest
      .fn()
      .mockResolvedValue({ entry: null, matchType: 'none' }),
    fuzzyNormalizeKey: (artist: string, album: string) =>
      `${artist.toLowerCase()}|${album.toLowerCase()}`,
  }) as unknown as ScrobbleHistoryStorage;

describe('StatsService.getEmergingFavorites', () => {
  let stats: StatsService;
  let history: ScrobbleHistoryStorage;

  beforeEach(() => {
    history = historyOf(index());
    stats = new StatsService(fileStorage, history);
    stats.setMappingService(noMappings);
  });

  const run = (options: Parameters<StatsService['getEmergingFavorites']>[0]) =>
    stats.getEmergingFavorites({
      collection: [firstLp],
      hiddenArtists: ['Podcast Guy'],
      ...options,
    });

  it('New artists: first scrobbled in the window, with enough plays', async () => {
    const result = await run({ windowDays: 90 });

    expect(result.windowDays).toBe(90);
    expect(result.minPlays).toEqual({ artists: 10, albums: 10, tracks: 5 });
    expect(result.artists.new.map(a => [a.artist, a.plays])).toEqual([
      ['New Band', 12],
    ]);
  });

  it("describes a new artist's listening, where to start and the record you own", async () => {
    const result = await run({ windowDays: 90 });
    const band = result.artists.new[0];

    expect(band.playsBefore).toBe(0);
    expect(band.firstPlayed).toBe(daysAgo(30));
    expect(band.lastPlayed).toBe(daysAgo(4) + 1);
    expect(band.listeningDays).toBe(6);
    // 13 weeks for 90 days, oldest first: 30..27 days ago, then 5..4
    expect(band.weeks).toHaveLength(13);
    expect(band.weeks.reduce((a, b) => a + b, 0)).toBe(12);
    expect(band.weeks[12]).toBe(4);
    expect(band.topAlbum).toEqual({
      artist: 'New Band',
      album: 'First Lp',
      plays: 12,
    });
    expect(band.topTrack).toEqual({
      artist: 'New Band',
      album: 'First Lp',
      track: 'Opener',
      plays: 8,
    });
    expect(band.ownedRecord?.id).toBe(201);
    expect(band.ownedCount).toBe(1);
  });

  it('Rising artists: barely played before, many times more now', async () => {
    const result = await run({ windowDays: 90 });

    // Steady played 50 before: 15 now isn't rising
    expect(
      result.artists.rising.map(a => [a.artist, a.plays, a.playsBefore])
    ).toEqual([['Rising Star', 15, 2]]);
    expect(result.artists.rising[0].ownedRecord).toBeUndefined();
    expect(result.artists.rising[0].ownedCount).toBe(0);
  });

  it('New albums say when the artist is one you already know', async () => {
    const result = await run({ windowDays: 90 });

    expect(
      result.albums.new.map(a => [a.artist, a.album, a.plays, a.knownArtist])
    ).toEqual([
      ['New Band', 'First Lp', 12, false],
      ['Old Fave', 'New Record', 11, true],
    ]);
    expect(result.albums.new[0].ownedRecord?.id).toBe(201);
    expect(result.albums.new[0].topTrack?.track).toBe('Opener');
    expect(result.albums.rising.map(a => a.album)).toEqual(['Debut']);
  });

  it('New tracks need fewer plays, and carry their album', async () => {
    const result = await run({ windowDays: 90 });

    expect(
      result.tracks.new.map(t => [t.track, t.album, t.plays, t.knownArtist])
    ).toEqual([
      ['Single', 'New Record', 11, true],
      ['Opener', 'First Lp', 8, false],
    ]);
    expect(result.tracks.new[1].ownedRecord?.id).toBe(201);
    expect(result.tracks.rising.map(t => [t.track, t.plays])).toEqual([
      ['Hook', 15],
    ]);
  });

  it('leaves out hidden artists, whatever their case, and hidden albums', async () => {
    const shown = await run({ windowDays: 90, hiddenArtists: [] });
    expect(shown.artists.new.map(a => a.artist)).toContain('Podcast Guy');

    const result = await run({
      windowDays: 90,
      hiddenArtists: ['podcast GUY'],
      hiddenAlbums: [{ artist: 'Old Fave', album: 'new record' }],
    });

    const all = [
      ...result.artists.new,
      ...result.albums.new,
      ...result.tracks.new,
    ];
    expect(all.some(r => r.artist === 'Podcast Guy')).toBe(false);
    expect(result.albums.new.map(a => a.album)).toEqual(['First Lp']);
    // Podcast Guy as an artist, album and track, and the hidden album
    expect(result.hiddenCount).toBe(4);
  });

  it('a shorter window changes who is new', async () => {
    const result = await run({ windowDays: 21 });

    // New Band's first plays were 30 days ago: before a 3-week window
    expect(result.artists.new).toEqual([]);
    expect(result.albums.new.map(a => a.album)).toEqual(['New Record']);
    expect(result.albums.new[0].weeks).toHaveLength(3);
  });

  it('plays moved to another album without a sync are counted at once', async () => {
    await run({ windowDays: 90 });
    // An Unresolved rule moves plays: same sync time and total, new index
    const moved = index();
    const albums = moved.albums as Record<string, unknown>;
    albums['new band|second lp'] = albums['new band|first lp'];
    delete albums['new band|first lp'];
    (history.getIndex as jest.Mock).mockResolvedValue(moved);

    const result = await run({ windowDays: 90 });
    expect(result.albums.new.map(a => a.album)).toContain('Second Lp');
  });

  it('a play on the first second of the window is in the first week', async () => {
    const windowStart = Math.floor(Date.now() / 1000) - 7 * DAY;
    (history.getIndex as jest.Mock).mockResolvedValue({
      ...index({
        'edge|ep': entry(
          Array.from({ length: 5 }, (_, i) => ({
            timestamp: windowStart + (i === 0 ? 0 : 3 * DAY + i),
            track: 'Edge',
          }))
        ),
      }),
      lastSyncTimestamp: 3,
    });
    // Let the clock stand still while the window is worked out
    const realNow = Date.now;
    Date.now = () => windowStart * 1000 + 7 * DAY * 1000;
    try {
      const result = await run({
        windowDays: 7,
        minPlays: { tracks: 5 },
      });
      const edge = result.tracks.new.find(t => t.track === 'Edge');
      expect(edge?.plays).toBe(5);
      expect(edge?.weeks).toEqual([5]);
    } finally {
      Date.now = realNow;
    }
  });

  it('a sync that adds scrobbles is counted at once', async () => {
    await run({ windowDays: 90 });
    (history.getIndex as jest.Mock).mockResolvedValue({
      ...index({ 'fresh face|demo': entry(playsFrom(2, 1, 10, 'Demo')) }),
      lastSyncTimestamp: 2,
    });

    const result = await run({ windowDays: 90 });
    expect(result.artists.new.map(a => a.artist)).toContain('Fresh Face');
  });
});
