/**
 * Contract: one set of scrobbles counts the same on every page that lists
 * plays. If this fails, a page is grouping plays its own way instead of by
 * play identity (services/playIdentity). See .plan/play-identity-plan.md.
 */
import { getAlbumPlayCounts } from '../../src/backend/services/albumPlayCountService';
import { ArtistNameResolver } from '../../src/backend/services/artistNameResolver';
import { DataQualityService } from '../../src/backend/services/dataQuality/dataQualityService';
import { GenreService } from '../../src/backend/services/genres/genreService';
import { MappingService } from '../../src/backend/services/mappingService';
import { PlaylistService } from '../../src/backend/services/playlists/playlistService';
import { RankingsService } from '../../src/backend/services/rankingsService';
import { ScrobbleHistoryStorage } from '../../src/backend/services/scrobbleHistoryStorage';
import { StatsService } from '../../src/backend/services/statsService';
import { TrackMappingService } from '../../src/backend/services/trackMappingService';
import { FileStorage } from '../../src/backend/utils/fileStorage';
import { ScrobbleHistoryIndex, StatsCache } from '../../src/shared/types';

const DAY = 24 * 60 * 60;
const now = Math.floor(Date.now() / 1000);
const longAgo = now - 1000 * DAY;

const plays = (timestamps: number[], track: string) =>
  timestamps.map(timestamp => ({ timestamp, track }));

// The Format's "Time Bomb", scrobbled six times as Dog Problems:
// - 3 old plays on Dog Problems
// - 1 recent play on the bonus-track version (joined by an album mapping)
// - 1 recent demo on a b-sides album (moved by a track mapping)
// - 1 recent play under a misspelled artist (moved by a track mapping)
// and two ways that are not: a live album, and a play with no album.
const index: ScrobbleHistoryIndex = {
  albums: {
    'the format|dog problems': {
      lastPlayed: longAgo,
      playCount: 3,
      plays: plays([longAgo, longAgo - 1, longAgo - 2], 'Time Bomb'),
    },
    'the format|dog problems (bonus track version)': {
      lastPlayed: now - DAY,
      playCount: 1,
      plays: plays([now - DAY], 'Time Bomb'),
    },
    'the format|b-sides': {
      lastPlayed: now - 2 * DAY,
      playCount: 1,
      plays: plays([now - 2 * DAY], 'Time Bomb (Demo)'),
    },
    // A misspelled artist, moved to The Format by a track mapping
    'teh format|singles': {
      lastPlayed: now - 3 * DAY,
      playCount: 1,
      plays: plays([now - 3 * DAY], 'Time Bomb'),
    },
    'the format|live': {
      lastPlayed: longAgo,
      playCount: 1,
      plays: plays([longAgo], 'Time Bomb'),
    },
  },
  unresolved: {
    'the format': {
      lastPlayed: longAgo,
      playCount: 1,
      plays: plays([longAgo], 'Time Bomb'),
    },
  },
  totalScrobbles: 8,
  lastSyncTimestamp: now,
  oldestScrobbleDate: longAgo,
} as ScrobbleHistoryIndex;

const historyStorage = {
  getIndex: jest.fn().mockResolvedValue(index),
  getAlbumHistoryFuzzy: jest
    .fn()
    .mockResolvedValue({ entry: null, matchType: 'none' }),
  fuzzyNormalizeKey: (artist: string, album: string) =>
    `${artist.toLowerCase()}|${album.toLowerCase()}`,
  normalizeKey: (artist: string, album: string) =>
    `${artist.toLowerCase().trim()}|${album.toLowerCase().trim()}`,
} as unknown as ScrobbleHistoryStorage;

const mappingService = {
  getAllAlbumMappings: jest.fn().mockResolvedValue([
    {
      historyArtist: 'the format',
      historyAlbum: 'dog problems (bonus track version)',
      collectionArtist: 'The Format (2)',
      collectionAlbum: 'Dog Problems',
      collectionId: 5403896,
      createdAt: 1,
    },
  ]),
  getAlbumMapping: jest.fn().mockResolvedValue(null),
} as unknown as MappingService;

const trackMappingService = new TrackMappingService({
  readJSON: jest.fn().mockResolvedValue({
    schemaVersion: 1,
    mappings: [
      {
        historyArtist: 'the format',
        historyAlbum: 'b-sides',
        historyTrack: 'Time Bomb (Demo)',
        cacheArtist: 'the format',
        cacheAlbum: 'dog problems',
        cacheTrack: 'Time Bomb',
        createdAt: 1,
      },
      {
        historyArtist: 'teh format',
        historyAlbum: 'singles',
        historyTrack: 'Time Bomb',
        cacheArtist: 'the format',
        cacheAlbum: 'dog problems',
        cacheTrack: 'Time Bomb',
        createdAt: 1,
      },
    ],
  }),
  writeJSONWithBackup: jest.fn(),
} as unknown as FileStorage);

const fileStorage = {
  readJSON: jest.fn().mockResolvedValue(null),
  writeJSON: jest.fn().mockResolvedValue(undefined),
  writeJSONWithBackup: jest.fn().mockResolvedValue(undefined),
} as unknown as FileStorage;

// Owned: the collection's own spelling, linked by the album mapping
const dogProblems = {
  id: 5403896,
  date_added: '2024-01-01T00:00:00Z',
  release: {
    id: 5403896,
    title: 'Dog Problems',
    artist: 'The Format (2)',
    format: ['Vinyl'],
    label: [],
    resource_url: '',
  },
};
const collection = [dogProblems];

const query = {
  page: 1,
  perPage: 50,
  sortBy: 'playCount',
  sortOrder: 'desc',
} as const;

const isDogProblems = (album: string | undefined) =>
  album?.toLowerCase() === 'dog problems';

/** Data Quality on the same plays and rules as the stats */
const dataQualityFor = (
  stats: StatsService,
  storage: ScrobbleHistoryStorage,
  mappings: MappingService,
  owned = collection
) =>
  new DataQualityService({
    fileStorage,
    historyStorage: storage,
    playIdentity: stats.getPlayIdentityService(),
    loadCollection: async () => owned,
    mappingService: mappings,
    trackMappingService,
    afterRulesChange: async () => undefined,
  });

describe('play identity contract', () => {
  let stats: StatsService;
  let rankings: RankingsService;

  beforeEach(() => {
    stats = new StatsService(fileStorage, historyStorage);
    stats.setMappingService(mappingService);
    stats.setTrackMappingService(trackMappingService);
    rankings = new RankingsService(historyStorage);
    rankings.setMappingService(mappingService);
    rankings.setTrackMappingService(trackMappingService);
  });

  it('Top Tracks counts 6 plays of Time Bomb on Dog Problems', async () => {
    const top = await stats.getTopTracks('all', 50);
    const rows = top.filter(t => t.track === 'Time Bomb');

    expect(
      rows.filter(t => isDogProblems(t.album)).map(t => t.playCount)
    ).toEqual([6]);
    // The live album and the albumless play stay their own rows
    expect(rows).toHaveLength(3);
  });

  it('the artist page agrees', async () => {
    const detail = await stats.getArtistDetail('The Format', 'month', []);
    const rows = detail.topTracks.filter(t => t.track === 'Time Bomb');

    expect(
      rows.filter(t => isDogProblems(t.album)).map(t => t.playCount)
    ).toEqual([6]);
    expect(rows).toHaveLength(3);
  });

  it('the artist and album pages agree on the first and most recent track', async () => {
    const artist = await stats.getArtistDetail('The Format', 'month', []);
    const album = await stats.getAlbumDetail('The Format', 'Dog Problems');

    // The latest play is on the bonus-track version, which counts as
    // Dog Problems
    expect(artist.lastTrack).toEqual({
      track: 'Time Bomb',
      artist: 'The Format',
      album: 'Dog Problems',
      timestamp: now - DAY,
    });
    expect(album.lastTrack).toEqual(artist.lastTrack);
    expect(artist.firstTrack?.timestamp).toBe(longAgo - 2);
    expect(album.firstTrack).toEqual(artist.firstTrack);
  });

  it('the track page agrees, for the album and for the track as a whole', async () => {
    const onAlbum = await stats.getTrackDetail(
      'The Format',
      'Time Bomb',
      'Dog Problems'
    );
    const overall = await stats.getTrackDetail('The Format', 'Time Bomb');

    expect(onAlbum.totalPlayCount).toBe(6);
    expect(overall.totalPlayCount).toBe(8);
    expect(
      overall.appearsOn
        .filter(a => isDogProblems(a.album))
        .map(a => a.playCount)
    ).toEqual([6]);
  });

  it("the collection card shows the record page's count", async () => {
    const playIdentity = stats.getPlayIdentityService();
    const [card] = await getAlbumPlayCounts(
      [{ artist: 'The Format (2)', title: 'Dog Problems' }],
      { playIdentity, collection }
    );
    const page = (
      await playIdentity.readModel(collection)
    ).discogsAlbumPlayList('The Format (2)', 'Dog Problems');

    expect(card.playCount).toBe(6);
    expect(page.plays).toHaveLength(6);
  });

  it('the demo no longer counts on the album it was moved from', async () => {
    const detail = await stats.getTrackDetail(
      'The Format',
      'Time Bomb (Demo)',
      'B-Sides'
    );

    expect(detail.totalPlayCount).toBe(0);
  });

  it('Forgotten Favorites agrees: played this week, so not forgotten', async () => {
    const { tracks } = await stats.getForgottenFavorites(90, 1, 100);
    const rows = tracks.filter(t => t.track === 'Time Bomb');

    expect(rows.some(t => isDogProblems(t.album))).toBe(false);
    // The old live play and the old albumless play are forgotten
    expect(rows).toHaveLength(2);
  });

  it('Forgotten Artists agrees: played this week, so not forgotten', async () => {
    const { artists } = await stats.getForgottenArtists(90, 1, collection);

    expect(artists.some(a => a.artist.toLowerCase() === 'the format')).toBe(
      false
    );
  });

  it('Emerging Favorites agrees: recent plays joined to an old album are neither new nor rising', async () => {
    const result = await stats.getEmergingFavorites({
      windowDays: 90,
      collection,
      minPlays: { artists: 1, albums: 1, tracks: 1 },
    });
    const rows = [
      ...result.artists.new,
      ...result.artists.rising,
      ...result.albums.new,
      ...result.albums.rising,
      ...result.tracks.new,
      ...result.tracks.rising,
    ];

    // Not "teh format", "b-sides" or the bonus-track version on their own
    expect(rows).toEqual([]);
  });

  it('Emerging Favorites counts The Format like History, with its record', async () => {
    const result = await stats.getEmergingFavorites({
      windowDays: 2000,
      collection,
      minPlays: { artists: 1, albums: 1, tracks: 1 },
    });

    expect(
      result.artists.new.map(a => [a.artist.toLowerCase(), a.plays])
    ).toEqual([['the format', 8]]);
    expect(result.artists.new[0].ownedCount).toBe(1);
    const albums = result.albums.new.filter(a => isDogProblems(a.album ?? ''));
    expect(albums.map(a => a.plays)).toEqual([6]);
    expect(albums[0].ownedRecord?.id).toBe(5403896);
    const timeBomb = result.tracks.new.filter(
      t => t.track === 'Time Bomb' && isDogProblems(t.album ?? '')
    );
    expect(timeBomb.map(t => t.plays)).toEqual([6]);
  });

  it('Forgotten Artists counts The Format like History, with its record', async () => {
    const { artists } = await stats.getForgottenArtists(0, 1, collection);
    const format = artists.find(a => a.artist.toLowerCase() === 'the format');

    expect(format?.allTimePlayCount).toBe(8);
    expect(format?.ownedCount).toBe(1);
    expect(format?.topAlbum?.album.toLowerCase()).toBe('dog problems');
    expect(format?.topAlbum?.plays).toBe(6);
    expect(format?.ownedAlbum?.collectionItem.id).toBe(5403896);
    // The misspelled artist's only play moved to The Format
    expect(artists.some(a => a.artist.toLowerCase() === 'teh format')).toBe(
      false
    );
  });

  it('Data Quality finds nothing to fix: the mappings already count The Format as one', async () => {
    const report = await dataQualityFor(
      stats,
      historyStorage,
      mappingService
    ).getReport();

    expect(report.open).toEqual([]);
  });

  it('Rankings agree', async () => {
    const result = await rankings.getRankingsOverTime('tracks', 10);
    const latest = result.snapshots[result.snapshots.length - 1].rankings;
    const counts = latest
      .filter(r => r.name === 'Time Bomb')
      .map(r => r.count)
      .sort((a, b) => b - a);

    expect(counts).toEqual([6, 1, 1]);
  });

  it("History's Tracks list agrees, and says it's owned", async () => {
    const { items } = await stats.getHistoryTracks(query, collection);
    const rows = items.filter(t => t.track === 'Time Bomb');

    const onDogProblems = rows.filter(t => isDogProblems(t.album));
    expect(onDogProblems.map(t => t.playCount)).toEqual([6]);
    expect(onDogProblems[0].collectionItem?.id).toBe(5403896);
    expect(rows).toHaveLength(3);
  });

  it("History's Albums list and Top Albums agree on Dog Problems", async () => {
    const history = await stats.getHistoryAlbums(query, collection);
    const top = await stats.getTopAlbums(
      'all',
      50,
      undefined,
      undefined,
      collection
    );

    const historyRow = history.items.find(a => isDogProblems(a.album));
    const topRow = top.find(a => isDogProblems(a.album));
    expect(historyRow?.playCount).toBe(6);
    expect(topRow?.playCount).toBe(6);
    expect(historyRow?.collectionItem?.id).toBe(5403896);
    expect(topRow?.inCollection).toBe(true);
    // The b-sides album lost its only play to Dog Problems
    expect(history.items.some(a => a.album.toLowerCase() === 'b-sides')).toBe(
      false
    );
    expect(top.some(a => a.album.toLowerCase() === 'b-sides')).toBe(false);
  });

  it('Forgotten Favorites and History agree on what is owned', async () => {
    const { tracks } = await stats.getForgottenFavorites(0, 1, 100, collection);

    expect(
      tracks.find(t => t.track === 'Time Bomb' && isDogProblems(t.album))
        ?.collectionItem?.id
    ).toBe(5403896);
  });

  it("History's Artists list and Top Artists agree on what The Format owns", async () => {
    const history = await stats.getHistoryArtists(query, collection);
    const top = await stats.withArtistOwnership(
      await stats.getTopArtists('all', 10),
      collection
    );

    expect(history.items[0].ownedCount).toBe(1);
    expect(
      top.find(a => a.artist.toLowerCase() === 'the format')?.ownedCount
    ).toBe(1);
  });

  it("the artist page's totals and albums agree with History", async () => {
    const detail = await stats.getArtistDetail(
      'The Format',
      'month',
      collection
    );
    const history = await stats.getHistoryArtists(query, collection);

    // Every play that counts as The Format, including the one a track
    // mapping moved from a misspelled artist
    expect(detail.totalPlayCount).toBe(8);
    expect(history.items[0].playCount).toBe(8);

    const albums = detail.albums.map(a => [a.album.toLowerCase(), a.playCount]);
    expect(albums).toEqual([
      ['dog problems', 6],
      ['live', 1],
    ]);
    expect(detail.albums[0].inCollection).toBe(true);
  });

  it('Top Artists, artist rankings and History count The Format the same', async () => {
    const top = await stats.getTopArtists('all', 10);
    const ranked = await rankings.getRankingsOverTime('artists', 10);
    const latest = ranked.snapshots[ranked.snapshots.length - 1].rankings;

    const isTheFormat = (name: string | undefined) =>
      name?.toLowerCase() === 'the format';
    expect(top.find(a => isTheFormat(a.artist))?.playCount).toBe(8);
    expect(latest.find(r => isTheFormat(r.name))?.count).toBe(8);
    // The misspelled artist's only play moved to The Format
    expect(top.some(a => a.artist.toLowerCase() === 'teh format')).toBe(false);
    expect(latest.some(r => r.name.toLowerCase() === 'teh format')).toBe(false);
  });

  it('album rankings agree with Top Albums', async () => {
    const ranked = await rankings.getRankingsOverTime('albums', 10);
    const latest = ranked.snapshots[ranked.snapshots.length - 1].rankings;

    expect(
      latest.find(r => r.name.toLowerCase() === 'dog problems')?.count
    ).toBe(6);
    expect(latest.some(r => r.name.toLowerCase() === 'b-sides')).toBe(false);
  });
});

// "Mehan", scrobbled under three spellings of one artist: 16 plays long ago,
// 5 a little later, and 1 yesterday. Every page counts them as one track.
describe('play identity contract: spellings of one artist', () => {
  const album = "young criminals' starvation league";
  const spellingsIndex = {
    albums: {
      // Yesterday's spelling read first
      [`bobby bare jr.|${album}`]: {
        lastPlayed: now - DAY,
        playCount: 1,
        plays: plays([now - DAY], 'Mehan'),
      },
      [`bobby bare, jr.|${album}`]: {
        lastPlayed: longAgo,
        playCount: 16,
        plays: plays(
          Array.from({ length: 16 }, (_, i) => longAgo - i),
          'Mehan'
        ),
      },
      [`bobby bare jr|${album}`]: {
        lastPlayed: longAgo + DAY,
        playCount: 5,
        plays: plays(
          Array.from({ length: 5 }, (_, i) => longAgo + DAY - i),
          'Mehan'
        ),
      },
    },
    unresolved: {},
    totalScrobbles: 22,
    lastSyncTimestamp: now,
    oldestScrobbleDate: longAgo - 15,
  } as unknown as ScrobbleHistoryIndex;

  let stats: StatsService;

  beforeEach(async () => {
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(spellingsIndex),
    } as unknown as ScrobbleHistoryStorage;
    const noMappings = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      getAllArtistMappings: jest.fn().mockResolvedValue([]),
      getAlbumMapping: jest.fn().mockResolvedValue(null),
    } as unknown as MappingService;
    stats = new StatsService(fileStorage, storage);
    stats.setMappingService(noMappings);
    const artists = new ArtistNameResolver(
      { getAllMappings: () => [], hasMapping: () => false },
      noMappings
    );
    await artists.rebuild(await stats.buildArtistPlayCountMap());
    stats.setArtistNameResolver(artists);
  });

  it('Forgotten Favorites agrees: played yesterday, so not forgotten', async () => {
    const { tracks } = await stats.getForgottenFavorites(90, 1, 100);

    expect(tracks.filter(t => t.track === 'Mehan')).toEqual([]);
  });

  it('Forgotten Artists agrees: one artist, played yesterday', async () => {
    expect((await stats.getForgottenArtists(90, 1)).artists).toEqual([]);

    const { artists } = await stats.getForgottenArtists(0, 1);
    expect(artists.map(a => [a.artist, a.allTimePlayCount])).toEqual([
      ['Bobby Bare, Jr.', 22],
    ]);
  });

  it('Forgotten Artists hides the artist under any spelling of it', async () => {
    // Not a spelling in the history, but the same artist to play identity
    const { artists, hiddenCount } = await stats.getForgottenArtists(
      0,
      1,
      [],
      ['Bobby Bare, Jr']
    );

    expect(artists).toEqual([]);
    expect(hiddenCount).toBe(1);
  });

  it('Data Quality agrees: the spellings are already one artist', async () => {
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(spellingsIndex),
    } as unknown as ScrobbleHistoryStorage;
    const noMappings = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([]),
    } as unknown as MappingService;

    const report = await dataQualityFor(
      stats,
      storage,
      noMappings,
      []
    ).getReport();

    expect(report.open).toEqual([]);
  });

  it('the track page counts all 22 plays, whichever spelling it opens with', async () => {
    for (const artist of [
      'Bobby Bare Jr.',
      'Bobby Bare, Jr.',
      'Bobby Bare Jr',
    ]) {
      const detail = await stats.getTrackDetail(artist, 'Mehan');
      expect(detail.totalPlayCount).toBe(22);
      expect(detail.lastPlayed).toBe(now - DAY);
      // Named by the spelling with the most plays
      expect(detail.appearsOn.map(a => [a.artist, a.playCount])).toEqual([
        ['Bobby Bare, Jr.', 22],
      ]);
    }
  });

  it('Top Tracks has one row', async () => {
    const top = await stats.getTopTracks('all', 50);

    expect(top.filter(t => t.track === 'Mehan').map(t => t.playCount)).toEqual([
      22,
    ]);
  });
});

// A collaboration, "Aesop Rock, Blockhead", split by a compound artist
// mapping and also scrobbled as Aesop Rock (an artist mapping: "Both").
// 11 plays this month:
// - 3 of Garbology scrobbled as Aesop Rock (linked to the record)
// - 2 of Garbology scrobbled under the full credit
// - 4 of Aesop Rock's own Skelethon
// - 1 of Blockhead's own Music By Cavelight
// - 1 with no album under the full credit
// "M Slago, Homeboy Sandman" is owned and split, and never played.
describe('play identity contract: a collaboration counts for each artist', () => {
  const recent = (n: number, track: string, from: number) =>
    Array.from({ length: n }, (_, i) => ({
      timestamp: now - (from + i) * 60,
      track,
    }));
  const collabIndex = {
    albums: {
      'aesop rock|garbology': {
        lastPlayed: now - 60,
        playCount: 3,
        plays: recent(3, 'Jazz Hands', 1),
      },
      'aesop rock, blockhead|garbology': {
        lastPlayed: now - 4 * 60,
        playCount: 2,
        plays: recent(2, 'Jazz Hands', 4),
      },
      'aesop rock|skelethon': {
        lastPlayed: now - 6 * 60,
        playCount: 4,
        plays: recent(4, 'Zero Dark Thirty', 6),
      },
      'blockhead|music by cavelight': {
        lastPlayed: now - 10 * 60,
        playCount: 1,
        plays: recent(1, 'Carnivores Unite', 10),
      },
    },
    unresolved: {
      'aesop rock, blockhead': {
        lastPlayed: now - 11 * 60,
        playCount: 1,
        plays: recent(1, 'Loose', 11),
      },
    },
    totalScrobbles: 11,
    lastSyncTimestamp: now,
    oldestScrobbleDate: now - 11 * 60,
  } as unknown as ScrobbleHistoryIndex;

  const record = (id: number, artist: string, title: string) => ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: {
      id,
      title,
      artist,
      format: ['Vinyl'],
      label: [],
      resource_url: '',
    },
  });
  const garbology = record(1, 'Aesop Rock, Blockhead', 'Garbology');
  const skelethon = record(2, 'Aesop Rock', 'Skelethon');
  const andWeAreHere = record(3, 'M Slago, Homeboy Sandman', 'And We Are Here');
  const owned = [garbology, skelethon, andWeAreHere];

  const is = (name: string) => (row: { artist?: string; name?: string }) =>
    (row.artist ?? row.name)?.toLowerCase() === name;

  let stats: StatsService;
  let rankings: RankingsService;

  beforeEach(async () => {
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(collabIndex),
    } as unknown as ScrobbleHistoryStorage;
    const mappings = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([
        {
          historyArtist: 'aesop rock',
          historyAlbum: 'garbology',
          collectionArtist: 'Aesop Rock, Blockhead',
          collectionAlbum: 'Garbology',
          collectionId: 1,
          createdAt: 1,
        },
      ]),
      getAllArtistMappings: jest.fn().mockResolvedValue([]),
      getAlbumMapping: jest.fn().mockResolvedValue(null),
    } as unknown as MappingService;
    const noTrackMappings = new TrackMappingService({
      readJSON: jest.fn().mockResolvedValue({ schemaVersion: 1, mappings: [] }),
      writeJSONWithBackup: jest.fn(),
    } as unknown as FileStorage);
    stats = new StatsService(fileStorage, storage);
    stats.setMappingService(mappings);
    stats.setTrackMappingService(noTrackMappings);
    stats.setCollectionLoader(async () => owned);
    const artists = new ArtistNameResolver(
      {
        getAllMappings: () => [
          {
            discogsName: 'Aesop Rock, Blockhead',
            lastfmName: 'aesop rock',
            dateAdded: 1,
          },
        ],
        hasMapping: () => true,
      },
      mappings,
      {
        getAllMappings: jest.fn().mockResolvedValue([
          {
            compoundName: 'Aesop Rock, Blockhead',
            components: ['Aesop Rock', 'Blockhead'],
            autoDetected: false,
            createdAt: 1,
          },
          {
            compoundName: 'M Slago, Homeboy Sandman',
            components: ['M Slago', 'Homeboy Sandman'],
            autoDetected: false,
            createdAt: 1,
          },
        ]),
        getMapping: jest.fn().mockResolvedValue(null),
      }
    );
    await artists.rebuild(await stats.buildArtistPlayCountMap());
    stats.setArtistNameResolver(artists);
    rankings = new RankingsService(storage);
    rankings.setArtistNameResolver(artists);
    rankings.setPlayIdentity(stats.getPlayIdentityService(), async () => owned);
  });

  it('totals count each play once', async () => {
    const counts = await stats.getScrobbleCounts();
    const top = await stats.getTopAlbums(
      'all',
      10,
      undefined,
      undefined,
      owned
    );

    expect(counts.allTime).toBe(11);
    expect(
      top.find(a => a.album.toLowerCase() === 'garbology')?.playCount
    ).toBe(5);
  });

  it('Top Artists credits both artists and never the credit itself', async () => {
    const top = await stats.getTopArtists('all', 10);

    expect(top.find(is('aesop rock'))?.playCount).toBe(10);
    expect(top.find(is('blockhead'))?.playCount).toBe(7);
    expect(top.some(is('aesop rock, blockhead'))).toBe(false);
  });

  it('artist rankings agree with Top Artists', async () => {
    const ranked = await rankings.getRankingsOverTime('artists', 10);
    const latest = ranked.snapshots[ranked.snapshots.length - 1].rankings;

    expect(latest.find(is('aesop rock'))?.count).toBe(10);
    expect(latest.find(is('blockhead'))?.count).toBe(7);
  });

  it("History's Artists list agrees, with each artist's records", async () => {
    const { items } = await stats.getHistoryArtists(query, owned);

    expect(items.find(is('aesop rock'))?.playCount).toBe(10);
    expect(items.find(is('aesop rock'))?.ownedCount).toBe(2);
    expect(items.find(is('blockhead'))?.playCount).toBe(7);
    expect(items.find(is('blockhead'))?.ownedCount).toBe(1);
    expect(items.some(is('aesop rock, blockhead'))).toBe(false);
  });

  it("Blockhead's page counts the record's plays, whatever they were scrobbled as", async () => {
    const detail = await stats.getArtistDetail('Blockhead', 'month', owned);

    expect(detail.totalPlayCount).toBe(7);
    const albums = detail.albums.map(a => [
      a.album.toLowerCase(),
      a.playCount,
      a.inCollection,
    ]);
    expect(albums).toEqual([
      ['garbology', 5, true],
      ['music by cavelight', 1, false],
    ]);
    expect(
      detail.topTracks.find(t => t.track.toLowerCase() === 'jazz hands')
        ?.playCount
    ).toBe(5);
  });

  it("Aesop Rock's page agrees with History", async () => {
    const detail = await stats.getArtistDetail('Aesop Rock', 'month', owned);

    expect(detail.totalPlayCount).toBe(10);
    expect(
      detail.albums.find(a => a.album.toLowerCase() === 'garbology')?.playCount
    ).toBe(5);
  });

  it("a split record nobody played is on each artist's page", async () => {
    for (const artist of ['M Slago', 'Homeboy Sandman']) {
      const detail = await stats.getArtistDetail(artist, 'month', owned);
      expect(
        detail.albums.map(a => [a.album, a.playCount, a.inCollection])
      ).toEqual([['And We Are Here', 0, true]]);
    }
  });

  it('the track page counts the track for either artist', async () => {
    for (const artist of ['Blockhead', 'Aesop Rock']) {
      const detail = await stats.getTrackDetail(artist, 'Jazz Hands');
      expect(detail.totalPlayCount).toBe(5);
    }
  });

  it("the track page from a collaborator's page counts the track on the record", async () => {
    // Blockhead's page links Jazz Hands with Blockhead and Garbology
    for (const artist of ['Blockhead', 'Aesop Rock']) {
      const detail = await stats.getTrackDetail(
        artist,
        'Jazz Hands',
        'Garbology'
      );
      expect(detail.totalPlayCount).toBe(5);
    }
  });

  it('new artists this month: both, each with their plays', async () => {
    const fresh = await stats.getNewArtistsDetails();

    expect(fresh.find(is('aesop rock'))?.playCount).toBe(10);
    expect(fresh.find(is('blockhead'))?.playCount).toBe(7);
    expect(fresh.some(is('aesop rock, blockhead'))).toBe(false);
  });

  it('Forgotten Artists credits both artists', async () => {
    const { artists } = await stats.getForgottenArtists(0, 1, owned);

    expect(artists.find(is('blockhead'))?.allTimePlayCount).toBe(7);
    expect(artists.find(is('blockhead'))?.ownedCount).toBe(1);
    expect(artists.find(is('aesop rock'))?.allTimePlayCount).toBe(10);
  });

  it('Emerging Favorites credits both artists', async () => {
    const result = await stats.getEmergingFavorites({
      windowDays: 2000,
      collection: owned,
      minPlays: { artists: 1, albums: 1, tracks: 1 },
    });
    const artists = result.artists.new.map(a => [
      a.artist.toLowerCase(),
      a.plays,
    ]);

    expect(artists).toEqual(
      expect.arrayContaining([
        ['aesop rock', 10],
        ['blockhead', 7],
      ])
    );
    expect(artists.some(([a]) => a === 'aesop rock, blockhead')).toBe(false);
  });

  it("Playlists count a song's plays under either credit, and list songs never played", async () => {
    const tracklists: Record<string, unknown> = {
      'collections/release-1.json': {
        tracklist: [
          { position: 'A1', title: 'Jazz Hands' },
          { position: 'A2', title: 'Wolf Piss' },
        ],
      },
    };
    const playlists = new PlaylistService({
      fileStorage: {
        readJSON: jest.fn(async (path: string) => tracklists[path] ?? null),
        writeJSONWithBackup: jest.fn(),
      } as never,
      historyStorage: { getIndex: async () => collabIndex },
      playIdentity: stats.getPlayIdentityService(),
      loadCollection: async () => owned,
      discography: { get: jest.fn() },
      displayArtist: (_key, name) => name,
    });
    const rare = await playlists.preview({
      name: 'Rarely played',
      source: 'owned+played',
      rules: [
        { id: 'a', field: 'artist', op: 'anyOf', values: ['Aesop Rock'] },
        { id: 'p', field: 'plays', op: 'atMost', value: 4 },
      ],
    });
    const all = await playlists.preview({
      name: 'All',
      source: 'owned+played',
      rules: [
        { id: 'a', field: 'artist', op: 'anyOf', values: ['Aesop Rock'] },
      ],
    });
    const plays = (songs: typeof all.songs) =>
      Object.fromEntries(songs.map(s => [s.title.toLowerCase(), s.plays]));

    // Jazz Hands: 3 plays as Aesop Rock's, 2 as Aesop Rock, Blockhead's;
    // Zero Dark Thirty: 4, like Top Tracks
    expect(plays(all.songs)).toEqual({
      'jazz hands': 5,
      'zero dark thirty': 4,
      'wolf piss': 0,
      loose: 1,
    });
    expect(plays(rare.songs)).toEqual({
      'wolf piss': 0,
      loose: 1,
      'zero dark thirty': 4,
    });
  });
});

// A record under another name of one artist, "Viktor Vaughn" (MF Doom),
// split to MF Doom alone: it counts for MF Doom and still scrobbles as
// Viktor Vaughn (no artist mapping). 7 plays this month:
// - 4 of Vaudeville Villain, owned, scrobbled as Viktor Vaughn
// - 2 of MF Doom's own MM..Food, owned
// - 1 of Madvillainy credited "Madvillain, Viktor Vaughn", split: it counts
//   for Madvillain and, through the other name, MF Doom
describe("play identity contract: a record under one artist's other name", () => {
  const recent = (n: number, track: string, from: number) =>
    Array.from({ length: n }, (_, i) => ({
      timestamp: now - (from + i) * 60,
      track,
    }));
  const aliasIndex = {
    albums: {
      'viktor vaughn|vaudeville villain': {
        lastPlayed: now - 60,
        playCount: 4,
        plays: recent(4, 'Lickupon', 1),
      },
      'mf doom|mm..food': {
        lastPlayed: now - 5 * 60,
        playCount: 2,
        plays: recent(2, 'Beef Rapp', 5),
      },
      'madvillain, viktor vaughn|madvillainy': {
        lastPlayed: now - 7 * 60,
        playCount: 1,
        plays: recent(1, 'Accordion', 7),
      },
    },
    unresolved: {},
    totalScrobbles: 7,
    lastSyncTimestamp: now,
    oldestScrobbleDate: now - 7 * 60,
  } as unknown as ScrobbleHistoryIndex;

  const record = (id: number, artist: string, title: string) => ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: {
      id,
      title,
      artist,
      format: ['Vinyl'],
      label: [],
      resource_url: '',
    },
  });
  const owned = [
    record(1, 'Viktor Vaughn', 'Vaudeville Villain'),
    record(2, 'MF Doom', 'MM..Food'),
  ];

  const is = (name: string) => (row: { artist?: string; name?: string }) =>
    (row.artist ?? row.name)?.toLowerCase() === name;

  let stats: StatsService;
  let rankings: RankingsService;

  beforeEach(async () => {
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(aliasIndex),
    } as unknown as ScrobbleHistoryStorage;
    const mappings = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      getAllArtistMappings: jest.fn().mockResolvedValue([]),
      getAlbumMapping: jest.fn().mockResolvedValue(null),
    } as unknown as MappingService;
    const noTrackMappings = new TrackMappingService({
      readJSON: jest.fn().mockResolvedValue({ schemaVersion: 1, mappings: [] }),
      writeJSONWithBackup: jest.fn(),
    } as unknown as FileStorage);
    stats = new StatsService(fileStorage, storage);
    stats.setMappingService(mappings);
    stats.setTrackMappingService(noTrackMappings);
    stats.setCollectionLoader(async () => owned);
    const artists = new ArtistNameResolver(
      { getAllMappings: () => [], hasMapping: () => false },
      mappings,
      {
        getAllMappings: jest.fn().mockResolvedValue([
          {
            compoundName: 'Viktor Vaughn',
            components: ['MF Doom'],
            autoDetected: false,
            createdAt: 1,
          },
          {
            compoundName: 'Madvillain, Viktor Vaughn',
            components: ['Madvillain', 'Viktor Vaughn'],
            autoDetected: false,
            createdAt: 1,
          },
        ]),
        getMapping: jest.fn().mockResolvedValue(null),
      }
    );
    await artists.rebuild(await stats.buildArtistPlayCountMap());
    stats.setArtistNameResolver(artists);
    rankings = new RankingsService(storage);
    rankings.setArtistNameResolver(artists);
    rankings.setPlayIdentity(stats.getPlayIdentityService(), async () => owned);
  });

  it('totals count each play once', async () => {
    const counts = await stats.getScrobbleCounts();

    expect(counts.allTime).toBe(7);
  });

  it('Top Artists counts the record for MF Doom, never under the other name', async () => {
    const top = await stats.getTopArtists('all', 10);

    expect(top.find(is('mf doom'))?.playCount).toBe(7);
    expect(top.find(is('madvillain'))?.playCount).toBe(1);
    expect(top.some(is('viktor vaughn'))).toBe(false);
    expect(top.some(is('madvillain, viktor vaughn'))).toBe(false);
  });

  it('artist rankings agree with Top Artists', async () => {
    const ranked = await rankings.getRankingsOverTime('artists', 10);
    const latest = ranked.snapshots[ranked.snapshots.length - 1].rankings;

    expect(latest.find(is('mf doom'))?.count).toBe(7);
    expect(latest.some(is('viktor vaughn'))).toBe(false);
  });

  it("History's Artists list agrees, with both records", async () => {
    const { items } = await stats.getHistoryArtists(query, owned);

    expect(items.find(is('mf doom'))?.playCount).toBe(7);
    expect(items.find(is('mf doom'))?.ownedCount).toBe(2);
    expect(items.some(is('viktor vaughn'))).toBe(false);
  });

  it("MF Doom's page lists the record with its plays", async () => {
    const detail = await stats.getArtistDetail('MF Doom', 'month', owned);

    expect(detail.totalPlayCount).toBe(7);
    expect(
      detail.albums.map(a => [
        a.album.toLowerCase(),
        a.playCount,
        a.inCollection,
      ])
    ).toEqual([
      ['vaudeville villain', 4, true],
      ['mm..food', 2, true],
      ['madvillainy', 1, false],
    ]);
  });

  it("the album page, opened under the record's credit, counts its plays", async () => {
    // MF Doom's page opens it under its credit
    const detail = await stats.getAlbumDetail(
      'Viktor Vaughn',
      'Vaudeville Villain',
      owned
    );

    expect(detail.playCount).toBe(4);
  });

  it('the track page counts the track for MF Doom', async () => {
    const detail = await stats.getTrackDetail('MF Doom', 'Lickupon');

    expect(detail.totalPlayCount).toBe(4);
  });
});

describe('play identity contract: a split record scrobbled under each artist', () => {
  // A four-band split 7'' scrobbled once under each band's own name, and
  // The Planets: John Williams/Boston Pops plays linked (not the same artist)
  // to a record split into Gustav Holst and the LSO
  const split = "Screaming Females, Swearin', Upset (5), Waxahatchee";
  const bands = ['screaming females', "swearin'", 'upset', 'waxahatchee'];
  const splitIndex = {
    albums: {
      ...Object.fromEntries(
        bands.map((band, i) => [
          `${band}|guided by voices tribute 7''`,
          {
            lastPlayed: now - (i + 1) * 60,
            playCount: 1,
            plays: [{ timestamp: now - (i + 1) * 60, track: `Song ${i + 1}` }],
          },
        ])
      ),
      'john williams/boston pops|the planets': {
        lastPlayed: now - 10 * 60,
        playCount: 2,
        plays: [
          { timestamp: now - 10 * 60, track: 'Mars' },
          { timestamp: now - 11 * 60, track: 'Mars' },
        ],
      },
    },
    unresolved: {},
    totalScrobbles: 6,
    lastSyncTimestamp: now,
    oldestScrobbleDate: now - 11 * 60,
  } as unknown as ScrobbleHistoryIndex;

  const record = (id: number, artist: string, title: string) => ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: {
      id,
      title,
      artist,
      format: ['Vinyl'],
      label: [],
      resource_url: '',
    },
  });
  const tribute = record(10, split, "Guided By Voices Tribute 7''");
  const planets = record(
    11,
    'Gustav Holst, London Symphony Orchestra',
    'The Planets'
  );
  const owned = [tribute, planets];

  let stats: StatsService;

  beforeEach(async () => {
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(splitIndex),
    } as unknown as ScrobbleHistoryStorage;
    const mappings = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([
        {
          historyArtist: 'john williams/boston pops',
          historyAlbum: 'the planets',
          collectionArtist: 'Gustav Holst, London Symphony Orchestra',
          collectionAlbum: 'The Planets',
          collectionId: 11,
          sameArtist: false,
          createdAt: 1,
        },
      ]),
      getAllArtistMappings: jest.fn().mockResolvedValue([]),
      getAlbumMapping: jest.fn().mockResolvedValue(null),
    } as unknown as MappingService;
    stats = new StatsService(fileStorage, storage);
    stats.setMappingService(mappings);
    stats.setTrackMappingService(
      new TrackMappingService({
        readJSON: jest
          .fn()
          .mockResolvedValue({ schemaVersion: 1, mappings: [] }),
        writeJSONWithBackup: jest.fn(),
      } as unknown as FileStorage)
    );
    stats.setCollectionLoader(async () => owned);
    const artists = new ArtistNameResolver(
      { getAllMappings: () => [], hasMapping: () => false },
      mappings,
      {
        getAllMappings: jest.fn().mockResolvedValue([
          {
            compoundName: split,
            components: [
              'Screaming Females',
              "Swearin'",
              'Upset',
              'Waxahatchee',
            ],
            autoDetected: false,
            createdAt: 1,
          },
          {
            compoundName: 'Gustav Holst, London Symphony Orchestra',
            components: ['Gustav Holst', 'London Symphony Orchestra'],
            autoDetected: false,
            createdAt: 1,
          },
        ]),
        getMapping: jest.fn().mockResolvedValue(null),
      }
    );
    await artists.rebuild(await stats.buildArtistPlayCountMap());
    stats.setArtistNameResolver(artists);
  });

  it("each band's page lists the record once, with all its plays", async () => {
    for (const band of ['Screaming Females', 'Waxahatchee']) {
      const detail = await stats.getArtistDetail(band, 'month', owned);
      expect(detail.totalPlayCount).toBe(4);
      expect(
        detail.albums.map(a => [
          a.album.toLowerCase(),
          a.playCount,
          a.collectionItemId,
        ])
      ).toEqual([["guided by voices tribute 7''", 4, 10]]);
    }
  });

  it("History's Artists counts the record as one album for each band", async () => {
    const { items } = await stats.getHistoryArtists(query, owned);
    for (const band of bands) {
      const row = items.find(
        r => r.artist.toLowerCase() === band.toLowerCase()
      );
      expect([row?.playCount, row?.albumCount]).toEqual([4, 1]);
    }
  });

  it('the track page counts a play by the artist it was scrobbled as', async () => {
    // Top Tracks names the play John Williams/Boston Pops; the record it
    // counts toward is credited to Holst and the LSO
    const detail = await stats.getTrackDetail(
      'John Williams/Boston Pops',
      'Mars'
    );
    expect(detail.totalPlayCount).toBe(2);
    const holst = await stats.getTrackDetail('Gustav Holst', 'Mars');
    expect(holst.totalPlayCount).toBe(2);
  });

  it('the artist page still counts by credit, not the scrobbled name', async () => {
    const holst = await stats.getArtistDetail('Gustav Holst', 'month', owned);
    expect(holst.totalPlayCount).toBe(2);
  });
});

describe("play identity contract: plays scrobbled under the wrong artist count for the record's", () => {
  // Run The Jewels' RTJ4: 3 plays under Run The Jewels, 2 that a streaming
  // service scrobbled as El-P's, linked to the record as "wrong artist
  // name". El-P's own Cancer 4 Cure has 4 plays.
  const recent = (n: number, track: string, from: number) =>
    Array.from({ length: n }, (_, i) => ({
      timestamp: now - (from + i) * 60,
      track,
    }));
  const rtjIndex = {
    albums: {
      'run the jewels|rtj4': {
        lastPlayed: now - 60,
        playCount: 3,
        plays: recent(3, 'Ooh La La', 1),
      },
      'el-p|rtj4': {
        lastPlayed: now - 4 * 60,
        playCount: 2,
        plays: recent(2, 'Ooh La La', 4),
      },
      'el-p|cancer 4 cure': {
        lastPlayed: now - 6 * 60,
        playCount: 4,
        plays: recent(4, 'Tougher Colder Killer', 6),
      },
    },
    unresolved: {},
    totalScrobbles: 9,
    lastSyncTimestamp: now,
    oldestScrobbleDate: now - 10 * 60,
  } as unknown as ScrobbleHistoryIndex;

  const record = (id: number, artist: string, title: string) => ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: {
      id,
      title,
      artist,
      format: ['Vinyl'],
      label: [],
      resource_url: '',
    },
  });
  const rtj4 = record(1, 'Run The Jewels', 'Run The Jewels 4');
  const cancer4Cure = record(2, 'EL-P', 'Cancer 4 Cure');
  const owned = [rtj4, cancer4Cure];
  const link = {
    historyArtist: 'el-p',
    historyAlbum: 'rtj4',
    collectionArtist: 'Run The Jewels',
    collectionAlbum: 'Run The Jewels 4',
    collectionId: 1,
    createdAt: 1,
  };

  const is = (name: string) => (row: { artist?: string; name?: string }) =>
    (row.artist ?? row.name)?.toLowerCase() === name;

  let stats: StatsService;
  let rankings: RankingsService;

  const build = async (linkKind: object) => {
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(rtjIndex),
      normalizeKey: (artist: string, album: string) =>
        `${artist.toLowerCase()}|${album.toLowerCase()}`,
    } as unknown as ScrobbleHistoryStorage;
    const mappings = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([
        { ...link, ...linkKind },
        {
          ...link,
          historyArtist: 'run the jewels',
        },
      ]),
      getAllArtistMappings: jest.fn().mockResolvedValue([]),
      getAlbumMapping: jest.fn(async (artist: string, album: string) =>
        artist.toLowerCase() === 'el-p' && album.toLowerCase() === 'rtj4'
          ? { ...link, ...linkKind }
          : null
      ),
    } as unknown as MappingService;
    stats = new StatsService(fileStorage, storage);
    stats.setMappingService(mappings);
    stats.setTrackMappingService(
      new TrackMappingService({
        readJSON: jest
          .fn()
          .mockResolvedValue({ schemaVersion: 1, mappings: [] }),
        writeJSONWithBackup: jest.fn(),
      } as unknown as FileStorage)
    );
    stats.setCollectionLoader(async () => owned);
    const artists = new ArtistNameResolver(
      { getAllMappings: () => [], hasMapping: () => false },
      mappings,
      {
        getAllMappings: jest.fn().mockResolvedValue([]),
        getMapping: jest.fn().mockResolvedValue(null),
      }
    );
    await artists.rebuild(await stats.buildArtistPlayCountMap());
    stats.setArtistNameResolver(artists);
    rankings = new RankingsService(storage);
    rankings.setArtistNameResolver(artists);
    rankings.setPlayIdentity(stats.getPlayIdentityService(), async () => owned);
  };

  beforeEach(() => build({ sameArtist: false, creditRecordArtist: true }));

  const albumsOn = async (artist: string) =>
    (await stats.getArtistDetail(artist, 'month', owned)).albums.map(a => [
      a.album.toLowerCase(),
      a.playCount,
      a.inCollection,
    ]);

  it("Run The Jewels' page counts all 5 plays of the record", async () => {
    const detail = await stats.getArtistDetail(
      'Run The Jewels',
      'month',
      owned
    );

    expect(detail.totalPlayCount).toBe(5);
    expect(await albumsOn('Run The Jewels')).toEqual([
      ['run the jewels 4', 5, true],
    ]);
    expect(
      detail.topTracks.find(t => t.track.toLowerCase() === 'ooh la la')
        ?.playCount
    ).toBe(5);
  });

  it("El-P's page has only his own album", async () => {
    const detail = await stats.getArtistDetail('El-P', 'month', owned);

    expect(detail.totalPlayCount).toBe(4);
    expect(await albumsOn('El-P')).toEqual([['cancer 4 cure', 4, true]]);
  });

  it('totals count each play once, and Top Tracks has one row', async () => {
    const counts = await stats.getScrobbleCounts();
    const top = await stats.getTopTracks('all', 50);

    expect(counts.allTime).toBe(9);
    expect(
      top
        .filter(t => t.track.toLowerCase() === 'ooh la la')
        .map(t => [t.artist.toLowerCase(), t.playCount])
    ).toEqual([['run the jewels', 5]]);
  });

  it('Top Artists, rankings and History agree', async () => {
    const top = await stats.getTopArtists('all', 10);
    const ranked = await rankings.getRankingsOverTime('artists', 10);
    const latest = ranked.snapshots[ranked.snapshots.length - 1].rankings;
    const { items } = await stats.getHistoryArtists(query, owned);

    expect(top.find(is('run the jewels'))?.playCount).toBe(5);
    expect(top.find(is('el-p'))?.playCount).toBe(4);
    expect(latest.find(is('run the jewels'))?.count).toBe(5);
    expect(latest.find(is('el-p'))?.count).toBe(4);
    expect(items.find(is('run the jewels'))?.playCount).toBe(5);
    expect(items.find(is('el-p'))?.playCount).toBe(4);
    expect(items.find(is('el-p'))?.ownedCount).toBe(1);
  });

  it("the album page opened under El-P's name is Run The Jewels' record", async () => {
    const detail = await stats.getAlbumDetail('El-P', 'RTJ4', owned);

    expect(detail.artist).toBe('Run The Jewels');
    expect(detail.playCount).toBe(5);
  });

  it('a different-artists link keeps the 2 plays with El-P', async () => {
    await build({ sameArtist: false });

    expect(await albumsOn('El-P')).toEqual([
      ['cancer 4 cure', 4, true],
      ['run the jewels 4', 2, true],
    ]);
  });
});

// Rankings filtered by genre count the same plays. All plays this month:
// - 3 of Skelethon (Hip Hop), 1 of them scrobbled on a b-sides album and
//   moved by a track mapping
// - 2 of Garbology by Aesop Rock & Blockhead (Hip Hop and Rock: both artists'
//   records are hip hop)
// - 1 by The Band on a Various Artists soundtrack (Stage & Screen), scrobbled
//   under the performer
// - 4 by The Band on an album you don't own (their records: Rock)
// - 1 by Aesop Rock with no album
// - 5 by an artist nothing is known about
describe("play identity contract: a wanted record you don't own", () => {
  const real = new ScrobbleHistoryStorage(fileStorage);
  const wanted = { artist: 'Method Man & Redman', title: 'Blackout!' };
  const album = (count: number, from: number) => ({
    lastPlayed: from,
    playCount: count,
    plays: plays(
      Array.from({ length: count }, (_, i) => from - i),
      'Da Rockwilder'
    ),
  });
  const storage = {
    ...historyStorage,
    getIndex: jest.fn().mockResolvedValue({
      albums: {
        'method man & redman|blackout! (deluxe edition)': album(2, 100),
        'method man & redman|blackout!': album(1, 200),
        'method man|blackout!': album(4, 300),
        'method man|tical': album(5, 400),
      },
      unresolved: {},
      totalScrobbles: 12,
      lastSyncTimestamp: now,
      oldestScrobbleDate: 1,
    }),
    fuzzyNormalizeKey: (artist: string, name: string) =>
      real.fuzzyNormalizeKey(artist, name),
  } as unknown as ScrobbleHistoryStorage;
  const stats = () => new StatsService(fileStorage, storage);

  it('the card and the record page agree', async () => {
    const service = stats();
    const playIdentity = service.getPlayIdentityService();
    const [card] = await getAlbumPlayCounts([wanted], {
      playIdentity,
      collection: [],
    });
    const record = (await playIdentity.readModel([])).discogsAlbumPlayList(
      wanted.artist,
      wanted.title
    );
    expect(card.playCount).toBe(7);
    expect(record.plays).toHaveLength(7);
  });

  it('Top Albums and the album page keep each spelling on its own', async () => {
    const top = await stats().getTopAlbums('all', 50);

    const page = await stats().getAlbumDetail(wanted.artist, wanted.title, []);

    expect(top.map(a => a.playCount).sort()).toEqual([1, 2, 4, 5]);
    expect(page.playCount).toBe(1);
  });
});

describe('play identity contract: rankings filtered by genre', () => {
  const recent = (n: number, track: string, from: number) =>
    Array.from({ length: n }, (_, i) => ({
      timestamp: now - (from + i) * 60,
      track,
    }));
  const entry = (list: Array<{ timestamp: number; track: string }>) => ({
    lastPlayed: list[0].timestamp,
    playCount: list.length,
    plays: list,
  });
  const genreIndex = {
    albums: {
      'aesop rock|skelethon': entry(recent(2, 'Zero Dark Thirty', 1)),
      'aesop rock|b-sides': entry(recent(1, 'ZDT (Demo)', 3)),
      'aesop rock, blockhead|garbology': entry(recent(2, 'Jazz Hands', 4)),
      'the band|the soundtrack': entry(recent(1, 'The Weight', 6)),
      'the band|cahoots': entry(recent(4, 'Life Is a Carnival', 7)),
      'nobody|nothing': entry(recent(5, 'Zero', 11)),
    },
    unresolved: { 'aesop rock': entry(recent(1, 'Loose', 16)) },
    totalScrobbles: 16,
    lastSyncTimestamp: now,
    oldestScrobbleDate: now - 16 * 60,
  } as unknown as ScrobbleHistoryIndex;

  const record = (
    id: number,
    artist: string,
    title: string,
    label: string
  ) => ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: {
      id,
      title,
      artist,
      format: ['Vinyl'],
      label: [label],
      resource_url: '',
    },
  });
  const owned = [
    record(1, 'Aesop Rock', 'Skelethon', 'Rhymesayers'),
    record(2, 'Aesop Rock, Blockhead', 'Garbology', 'Rhymesayers'),
    record(3, 'Blockhead', 'Music By Cavelight', 'Ninja Tune'),
    record(4, 'Various', 'The Soundtrack', 'Capitol'),
    record(5, 'The Band', 'Music From Big Pink', 'Capitol'),
  ];
  const discogsGenres: Record<string, string[]> = {
    'collections/release-1.json': ['Hip Hop'],
    'collections/release-2.json': ['Hip Hop', 'Rock'],
    'collections/release-3.json': ['Hip Hop'],
    'collections/release-4.json': ['Stage & Screen'],
    'collections/release-5.json': ['Rock'],
  };

  let stats: StatsService;
  let files: FileStorage;

  beforeEach(async () => {
    const storage = {
      ...historyStorage,
      getIndex: jest.fn().mockResolvedValue(genreIndex),
      getLastSyncTimestamp: jest.fn().mockResolvedValue(now),
      getTotalScrobbles: jest.fn().mockResolvedValue(16),
      getHourlyDistribution: jest.fn().mockResolvedValue(Array(24).fill(0)),
      getDayOfWeekDistribution: jest.fn().mockResolvedValue(Array(7).fill(0)),
    } as unknown as ScrobbleHistoryStorage;
    const mappings = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([
        {
          historyArtist: 'the band',
          historyAlbum: 'the soundtrack',
          collectionArtist: 'Various',
          collectionAlbum: 'The Soundtrack',
          collectionId: 4,
          createdAt: 1,
        },
      ]),
      getAllArtistMappings: jest.fn().mockResolvedValue([]),
      getAlbumMapping: jest.fn().mockResolvedValue(null),
    } as unknown as MappingService;
    const saved = new Map<string, unknown>();
    const save = async (path: string, data: unknown) => {
      saved.set(path, data);
    };
    files = {
      readJSON: jest.fn(async (path: string) =>
        discogsGenres[path]
          ? { genres: discogsGenres[path] }
          : (saved.get(path) ?? null)
      ),
      writeJSON: jest.fn(save),
      writeJSONWithBackup: jest.fn(save),
    } as unknown as FileStorage;
    stats = new StatsService(files, storage);
    stats.setMappingService(mappings);
    stats.setTrackMappingService(
      new TrackMappingService({
        readJSON: jest.fn().mockResolvedValue({
          schemaVersion: 1,
          mappings: [
            {
              historyArtist: 'aesop rock',
              historyAlbum: 'b-sides',
              historyTrack: 'ZDT (Demo)',
              cacheArtist: 'aesop rock',
              cacheAlbum: 'skelethon',
              cacheTrack: 'Zero Dark Thirty',
              createdAt: 1,
            },
          ],
        }),
        writeJSONWithBackup: jest.fn(),
      } as unknown as FileStorage)
    );
    stats.setCollectionLoader(async () => owned);
    const artists = new ArtistNameResolver(
      { getAllMappings: () => [], hasMapping: () => false },
      mappings,
      {
        getAllMappings: jest.fn().mockResolvedValue([
          {
            compoundName: 'Aesop Rock, Blockhead',
            components: ['Aesop Rock', 'Blockhead'],
            autoDetected: false,
            createdAt: 1,
          },
        ]),
        getMapping: jest.fn().mockResolvedValue(null),
      }
    );
    await artists.rebuild(await stats.buildArtistPlayCountMap());
    stats.setArtistNameResolver(artists);
    stats.setGenreService(
      new GenreService(files, {
        playIdentity: stats.getPlayIdentityService(),
        loadCollection: async () => owned,
        lookUpTags: async () => null,
        fetchRelease: async () => undefined,
      })
    );
  });

  const lists = async (genre: string) => {
    const none = undefined;
    const name = (s: string) => s.toLowerCase();
    return {
      artists: (
        await stats.getTopArtists('all', 50, none, none, none, genre)
      ).map(a => [name(a.artist), a.playCount]),
      albums: (
        await stats.getTopAlbums('all', 50, none, none, owned, none, genre)
      ).map(a => [name(a.album), a.playCount]),
      tracks: (
        await stats.getTopTracks('all', 50, none, none, none, genre)
      ).map(t => [name(t.track), t.playCount]),
      labels: (await stats.getTopLabels('all', 50, owned, { genre })).map(l => [
        name(l.label),
        l.playCount,
      ]),
    };
  };

  it('hip hop: every list counts the same plays', async () => {
    expect(await lists('Hip Hop')).toEqual({
      // The collaboration counts for both; the albumless play for its artist
      artists: [
        ['aesop rock', 6],
        ['blockhead', 2],
      ],
      albums: [
        ['skelethon', 3],
        ['garbology', 2],
      ],
      tracks: [
        ['zero dark thirty', 3],
        ['jazz hands', 2],
        ['loose', 1],
      ],
      labels: [['rhymesayers', 5]],
    });
  });

  it("rock: an album you don't own by its artist, never the soundtrack", async () => {
    const rock = await lists('Rock');

    expect(rock.artists).toEqual([['the band', 4]]);
    expect(rock.albums).toEqual([['cahoots', 4]]);
    expect(rock.tracks).toEqual([['life is a carnival', 4]]);
    expect((await lists('Stage & Screen')).tracks).toEqual([['the weight', 1]]);
  });

  it('the genre list adds up to the same plays, and says what is unknown', async () => {
    expect(await stats.getGenreSummary('all')).toEqual({
      genres: [
        { genre: 'Hip Hop', playCount: 6 },
        { genre: 'Rock', playCount: 4 },
        { genre: 'Stage & Screen', playCount: 1 },
      ],
      totalPlays: 16,
      unknownPlays: 5,
      pendingArtists: 1,
    });
  });

  it('pages and totals are of the filtered list', async () => {
    const page: { offset: number; total?: number } = { offset: 1 };

    const rows = await stats.getTopTracks(
      'all',
      1,
      undefined,
      undefined,
      page,
      'Hip Hop'
    );

    expect(rows.map(r => r.track)).toEqual(['Jazz Hands']);
    expect(page.total).toBe(3);
  });

  it('never answers from the cached, unfiltered top ten', async () => {
    await stats.warmCache();
    const cache = await files.readJSON<StatsCache>('stats/stats-cache.json');
    expect(cache?.warm?.topTracks.all[0].track).toBe('Zero');

    const none = undefined;
    const genre = 'Hip Hop';
    expect(
      (await stats.getTopTracks('all', 10, none, none, none, genre))[0].track
    ).toBe('Zero Dark Thirty');
    expect(
      (
        await stats.getTopArtists('all', 10, none, none, none, genre)
      )[0].artist.toLowerCase()
    ).toBe('aesop rock');
    expect(
      (await stats.getTopAlbums('all', 10, none, none, none, none, genre))[0]
        .album
    ).toBe('Skelethon');
  });

  it('artists whose tags would help are looked up, most played first', async () => {
    expect(await stats.getGenreLookupCandidates()).toEqual([
      { artistKey: 'nobody', name: 'nobody', playCount: 5 },
    ]);
  });
});
