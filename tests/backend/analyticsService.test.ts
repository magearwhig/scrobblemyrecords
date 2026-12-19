import { AnalyticsService } from '../../src/backend/services/analyticsService';
import { LastFmService } from '../../src/backend/services/lastfmService';
import { MappingService } from '../../src/backend/services/mappingService';
import { ScrobbleHistoryStorage } from '../../src/backend/services/scrobbleHistoryStorage';
import { CollectionItem } from '../../src/shared/types';

// Mock dependencies
jest.mock('../../src/backend/services/scrobbleHistoryStorage');
jest.mock('../../src/backend/services/lastfmService');
jest.mock('../../src/backend/services/mappingService');

describe('AnalyticsService', () => {
  let analyticsService: AnalyticsService;
  let mockHistoryStorage: jest.Mocked<ScrobbleHistoryStorage>;
  let mockLastFmService: jest.Mocked<LastFmService>;
  let mockMappingService: jest.Mocked<MappingService>;

  // Factory for creating mock collection items
  const createMockCollectionItem = (
    overrides: Partial<{
      id: number;
      artist: string;
      title: string;
    }> = {}
  ): CollectionItem => ({
    id: overrides.id ?? 123,
    date_added: '2024-01-15T00:00:00Z',
    rating: 0,
    release: {
      id: overrides.id ?? 123,
      title: overrides.title ?? 'Test Album',
      artist: overrides.artist ?? 'Test Artist',
      year: 2021,
      format: ['Vinyl', 'LP'],
      label: ['Test Label'],
      cover_image: 'https://example.com/cover.jpg',
      resource_url: 'https://api.discogs.com/releases/123',
    },
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockHistoryStorage = {
      getIndex: jest.fn().mockResolvedValue(null),
      getAlbumHistory: jest.fn().mockResolvedValue(null),
      getHourlyDistribution: jest.fn().mockResolvedValue(new Map()),
      getDayOfWeekDistribution: jest.fn().mockResolvedValue(new Map()),
      getAllAlbums: jest.fn().mockResolvedValue([]),
      getUniqueArtists: jest.fn().mockResolvedValue(new Map()),
      getStorageStats: jest.fn().mockResolvedValue({
        totalAlbums: 0,
        totalScrobbles: 0,
        oldestScrobble: null,
        newestScrobble: null,
        lastSync: null,
        estimatedSizeBytes: 0,
      }),
    } as unknown as jest.Mocked<ScrobbleHistoryStorage>;

    mockLastFmService = {
      getTopArtists: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<LastFmService>;

    mockMappingService = {
      getAlbumMapping: jest.fn().mockResolvedValue(null),
      getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      getArtistMapping: jest.fn().mockResolvedValue(null),
    } as unknown as jest.Mocked<MappingService>;

    analyticsService = new AnalyticsService(
      mockHistoryStorage,
      mockLastFmService
    );
  });

  describe('setMappingService', () => {
    it('should set the mapping service', () => {
      // Act
      analyticsService.setMappingService(mockMappingService);

      // Assert - no error thrown
      expect(true).toBe(true);
    });
  });

  describe('getTopArtistsMap', () => {
    it('should return empty map when no artists from Last.fm', async () => {
      // Arrange
      mockLastFmService.getTopArtists.mockResolvedValue([]);

      // Act
      const artists = await analyticsService.getTopArtistsMap();

      // Assert
      expect(artists.size).toBe(0);
    });

    it('should combine artists from multiple time periods', async () => {
      // Arrange
      mockLastFmService.getTopArtists
        .mockResolvedValueOnce([
          {
            name: 'Radiohead',
            playcount: '10',
            url: 'https://last.fm/music/Radiohead',
          },
        ]) // 7day
        .mockResolvedValueOnce([
          {
            name: 'Radiohead',
            playcount: '20',
            url: 'https://last.fm/music/Radiohead',
          },
        ]) // 1month
        .mockResolvedValueOnce([
          {
            name: 'Radiohead',
            playcount: '100',
            url: 'https://last.fm/music/Radiohead',
          },
        ]); // 12month

      // Act
      const artists = await analyticsService.getTopArtistsMap();

      // Assert
      // Expected: 10*3 + 20*2 + 100*1 = 30 + 40 + 100 = 170
      expect(artists.get('radiohead')).toBe(170);
    });

    it('should cache results', async () => {
      // Arrange
      mockLastFmService.getTopArtists.mockResolvedValue([
        {
          name: 'Artist',
          playcount: '10',
          url: 'https://last.fm/music/Artist',
        },
      ]);

      // Act
      await analyticsService.getTopArtistsMap();
      await analyticsService.getTopArtistsMap();

      // Assert - should only call Last.fm once per period (3 calls total)
      expect(mockLastFmService.getTopArtists).toHaveBeenCalledTimes(3);
    });
  });

  describe('getArtistAffinity', () => {
    it('should return 0 when no top artists', async () => {
      // Arrange
      mockLastFmService.getTopArtists.mockResolvedValue([]);

      // Act
      const affinity = await analyticsService.getArtistAffinity('Unknown');

      // Assert
      expect(affinity).toBe(0);
    });

    it('should return 0 for unknown artist', async () => {
      // Arrange
      mockLastFmService.getTopArtists.mockResolvedValue([
        {
          name: 'Radiohead',
          playcount: '100',
          url: 'https://last.fm/music/Radiohead',
        },
      ]);

      // Act
      const affinity =
        await analyticsService.getArtistAffinity('Unknown Artist');

      // Assert
      expect(affinity).toBe(0);
    });

    it('should return 1 for top artist', async () => {
      // Arrange - set all periods to same artist so they combine
      mockLastFmService.getTopArtists.mockResolvedValue([
        {
          name: 'Radiohead',
          playcount: '100',
          url: 'https://last.fm/music/Radiohead',
        },
      ]);

      // Act
      const affinity = await analyticsService.getArtistAffinity('Radiohead');

      // Assert
      expect(affinity).toBe(1);
    });

    it('should return proportional score for other artists', async () => {
      // Arrange
      mockLastFmService.getTopArtists.mockResolvedValue([
        {
          name: 'Radiohead',
          playcount: '100',
          url: 'https://last.fm/music/Radiohead',
        },
        {
          name: 'Pink Floyd',
          playcount: '50',
          url: 'https://last.fm/music/Pink+Floyd',
        },
      ]);

      // Act
      const affinity = await analyticsService.getArtistAffinity('Pink Floyd');

      // Assert
      expect(affinity).toBeLessThan(1);
      expect(affinity).toBeGreaterThan(0);
    });
  });

  describe('getEraPreference', () => {
    it('should return 0.5 when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act - year 1985 falls in the 1980s decade which returns 0.5
      const preference = await analyticsService.getEraPreference(1985);

      // Assert
      expect(preference).toBe(0.5);
    });

    it('should prefer newer releases', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {},
        totalScrobbles: 100,
        lastSyncTimestamp: Date.now(),
        oldestScrobbleDate: 0,
      });

      // Act
      const pref2020 = await analyticsService.getEraPreference(2020);
      const pref1970 = await analyticsService.getEraPreference(1970);

      // Assert
      expect(pref2020).toBeGreaterThan(pref1970);
    });
  });

  describe('getTimeOfDayPreference', () => {
    it('should return 0.5 when no hourly distribution', async () => {
      // Arrange
      mockHistoryStorage.getHourlyDistribution.mockResolvedValue(new Map());

      // Act
      const preference = await analyticsService.getTimeOfDayPreference();

      // Assert
      expect(preference).toBe(0.5);
    });

    it('should return higher score for peak listening hours', async () => {
      // Arrange
      const currentHour = new Date().getHours();
      const hourlyDist = new Map([[currentHour, 100]]);
      mockHistoryStorage.getHourlyDistribution.mockResolvedValue(hourlyDist);
      mockHistoryStorage.getDayOfWeekDistribution.mockResolvedValue(new Map());

      // Act
      const preference = await analyticsService.getTimeOfDayPreference();

      // Assert
      expect(preference).toBeGreaterThan(0);
    });
  });

  describe('getAlbumCompleteness', () => {
    it('should return 0.5 when no track info', async () => {
      // Act
      const completeness = await analyticsService.getAlbumCompleteness(
        'Artist',
        'Album',
        0
      );

      // Assert
      expect(completeness).toBe(0.5);
    });

    it('should return 0.5 when never played', async () => {
      // Arrange
      mockHistoryStorage.getAlbumHistory.mockResolvedValue(null);

      // Act
      const completeness = await analyticsService.getAlbumCompleteness(
        'Artist',
        'Album',
        10
      );

      // Assert
      expect(completeness).toBe(0.5);
    });

    it('should calculate completeness based on plays per session', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getAlbumHistory.mockResolvedValue({
        lastPlayed: now,
        playCount: 10,
        plays: [
          { timestamp: now },
          { timestamp: now + 60 },
          { timestamp: now + 120 },
          { timestamp: now + 180 },
          { timestamp: now + 240 },
          // New session (more than 2 hours later)
          { timestamp: now + 10000 },
          { timestamp: now + 10060 },
          { timestamp: now + 10120 },
          { timestamp: now + 10180 },
          { timestamp: now + 10240 },
        ],
      });

      // Act
      const completeness = await analyticsService.getAlbumCompleteness(
        'Artist',
        'Album',
        10 // 10 track album
      );

      // Assert - 10 plays / 2 sessions = 5 tracks per session / 10 total = 0.5
      expect(completeness).toBeCloseTo(0.5, 1);
    });
  });

  describe('getTopArtistsMap exclusions', () => {
    it('leaves out excluded artists on every read, including cached results', async () => {
      mockLastFmService.getTopArtists = jest.fn().mockResolvedValue([
        { name: 'The Onion', playcount: '100' },
        { name: 'Radiohead', playcount: '50' },
      ]);
      let excluded = true;
      (
        mockHistoryStorage as unknown as { getExclusionMatcher: jest.Mock }
      ).getExclusionMatcher = jest.fn(async () =>
        excluded ? (name: string) => (name === 'the onion' ? name : null) : null
      );

      const first = await analyticsService.getTopArtistsMap();
      excluded = false;
      const second = await analyticsService.getTopArtistsMap();

      expect([...first.keys()]).toEqual(['radiohead']);
      expect([...second.keys()].sort()).toEqual(['radiohead', 'the onion']);
      expect(mockLastFmService.getTopArtists).toHaveBeenCalledTimes(3);
    });
  });

  describe('getMissingAlbums', () => {
    // Missing albums read the history index (play identity); build it from
    // the albums each test lists, one play per counted play
    beforeEach(() => {
      mockHistoryStorage.getIndex.mockImplementation(async () => {
        const albums = (await mockHistoryStorage.getAllAlbums()) as Array<{
          artist: string;
          album: string;
          history: { lastPlayed: number; playCount: number };
        }>;
        if (albums.length === 0) return null;
        return {
          albums: Object.fromEntries(
            albums.map(a => [
              `${a.artist}|${a.album}`,
              {
                ...a.history,
                plays: Array.from({ length: a.history.playCount }, () => ({
                  timestamp: a.history.lastPlayed,
                })),
              },
            ])
          ),
          totalScrobbles: albums.reduce((n, a) => n + a.history.playCount, 0),
          lastSyncTimestamp: 1,
          oldestScrobbleDate: 0,
        } as never;
      });
    });

    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getAllAlbums.mockResolvedValue([]);

      // Act
      const missing = await analyticsService.getMissingAlbums([]);

      // Assert
      expect(missing).toEqual([]);
    });

    it('should filter out albums with low play counts', async () => {
      // Arrange
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'radiohead|kid a',
          artist: 'radiohead',
          album: 'kid a',
          history: { lastPlayed: 0, playCount: 2, plays: [] }, // Less than 3
        },
      ]);

      // Act
      const missing = await analyticsService.getMissingAlbums([]);

      // Assert
      expect(missing).toEqual([]);
    });

    it('should return albums not in collection', async () => {
      // Arrange
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'radiohead|kid a',
          artist: 'radiohead',
          album: 'kid a',
          history: { lastPlayed: 1000000, playCount: 50, plays: [] },
        },
      ]);

      // Act
      const missing = await analyticsService.getMissingAlbums([]);

      // Assert
      expect(missing).toHaveLength(1);
      expect(missing[0].artist).toBe('radiohead');
      expect(missing[0].album).toBe('kid a');
    });

    it('should match albums in collection (exact match)', async () => {
      // Arrange
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'radiohead|kid a',
          artist: 'radiohead',
          album: 'kid a',
          history: { lastPlayed: 0, playCount: 50, plays: [] },
        },
      ]);
      const collection = [
        createMockCollectionItem({ artist: 'Radiohead', title: 'Kid A' }),
      ];

      // Act
      const missing = await analyticsService.getMissingAlbums(collection);

      // Assert
      expect(missing).toEqual([]);
    });

    it('should treat an album as owned when any merged spelling matches the collection', async () => {
      // Arrange: the first spelling seen doesn't match the owned copy
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'afghan whigs|1965',
          artist: 'afghan whigs',
          album: '1965',
          history: { lastPlayed: 0, playCount: 2, plays: [] },
        },
        {
          key: 'the afghan whigs|1965',
          artist: 'the afghan whigs',
          album: '1965',
          history: { lastPlayed: 0, playCount: 2, plays: [] },
        },
      ]);
      analyticsService.setArtistNameResolver({
        resolveArtist: (name: string) =>
          name === 'afghan whigs' ? 'the afghan whigs' : name,
      });
      const collection = [
        createMockCollectionItem({ artist: 'The Afghan Whigs', title: '1965' }),
      ];

      // Act
      const missing = await analyticsService.getMissingAlbums(collection);

      // Assert
      expect(missing).toEqual([]);
    });

    it('should match albums with disambiguation suffix', async () => {
      // Arrange
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'radiohead|kid a',
          artist: 'radiohead',
          album: 'kid a',
          history: { lastPlayed: 0, playCount: 50, plays: [] },
        },
      ]);
      const collection = [
        createMockCollectionItem({ artist: 'Radiohead (2)', title: 'Kid A' }),
      ];

      // Act
      const missing = await analyticsService.getMissingAlbums(collection);

      // Assert - should match despite "(2)" suffix
      expect(missing).toEqual([]);
    });

    it('should sort by play count descending', async () => {
      // Arrange
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'a|a',
          artist: 'artist a',
          album: 'album a',
          history: { lastPlayed: 0, playCount: 10, plays: [] },
        },
        {
          key: 'b|b',
          artist: 'artist b',
          album: 'album b',
          history: { lastPlayed: 0, playCount: 50, plays: [] },
        },
        {
          key: 'c|c',
          artist: 'artist c',
          album: 'album c',
          history: { lastPlayed: 0, playCount: 30, plays: [] },
        },
      ]);

      // Act
      const missing = await analyticsService.getMissingAlbums([]);

      // Assert
      expect(missing[0].playCount).toBe(50);
      expect(missing[1].playCount).toBe(30);
      expect(missing[2].playCount).toBe(10);
    });

    it('should respect limit parameter', async () => {
      // Arrange
      mockHistoryStorage.getAllAlbums.mockResolvedValue(
        Array.from({ length: 50 }, (_, i) => ({
          key: `artist${i}|album${i}`,
          artist: `artist${i}`,
          album: `album${i}`,
          history: { lastPlayed: 0, playCount: 10 + i, plays: [] },
        }))
      );

      // Act
      const missing = await analyticsService.getMissingAlbums([], 10);

      // Assert
      expect(missing).toHaveLength(10);
    });

    it('should skip albums with manual mappings', async () => {
      // Arrange
      analyticsService.setMappingService(mockMappingService);
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        {
          historyArtist: 'radiohead',
          historyAlbum: 'kid a',
          collectionId: 123,
          collectionArtist: 'Radiohead',
          collectionAlbum: 'Kid A',
          createdAt: Date.now(),
        },
      ]);
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'radiohead|kid a',
          artist: 'radiohead',
          album: 'kid a',
          history: { lastPlayed: 0, playCount: 50, plays: [] },
        },
      ]);

      // The linked record, as the route passes the collection
      const collection = [
        createMockCollectionItem({
          id: 123,
          artist: 'Radiohead',
          title: 'Kid A',
        }),
      ];

      // Act
      const missing = await analyticsService.getMissingAlbums(collection);

      // Assert - owned through the linked mapping
      expect(missing).toEqual([]);
    });

    it('should merge unlinked mapped versions into their album before thresholds', async () => {
      // Arrange - a 100-play live version merged into a 1-play album name
      analyticsService.setMappingService(mockMappingService);
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        {
          historyArtist: 'the go-betweens',
          historyAlbum: 'that striped sunlight sound (live)',
          collectionId: 0,
          collectionArtist: 'the go-betweens',
          collectionAlbum: 'that striped sunlight sound',
          createdAt: Date.now(),
        },
      ]);
      mockHistoryStorage.getAllAlbums.mockResolvedValue([
        {
          key: 'the go-betweens|that striped sunlight sound (live)',
          artist: 'the go-betweens',
          album: 'that striped sunlight sound (live)',
          history: { lastPlayed: 2000, playCount: 100, plays: [] },
        },
        {
          key: 'the go-betweens|that striped sunlight sound',
          artist: 'the go-betweens',
          album: 'that striped sunlight sound',
          history: { lastPlayed: 1000, playCount: 1, plays: [] },
        },
      ]);

      // Act
      const missing = await analyticsService.getMissingAlbums([]);

      // Assert
      expect(missing).toEqual([
        {
          artist: 'the go-betweens',
          album: 'that striped sunlight sound',
          playCount: 101,
          lastPlayed: 2000,
        },
      ]);
    });
  });

  /**
   * History with these artists' plays (play identity counts them), as the
   * name-level getUniqueArtists used to report them
   */
  const useArtists = (
    artists: Map<
      string,
      { playCount: number; albumCount: number; lastPlayed: number }
    >
  ) => {
    const albums: Record<string, unknown> = {};
    for (const [artist, { playCount, albumCount, lastPlayed }] of artists) {
      const count = Math.max(1, albumCount);
      for (let a = 0; a < count; a++) {
        const n =
          Math.floor(playCount / count) + (a < playCount % count ? 1 : 0);
        if (n === 0) continue;
        albums[`${artist}|album ${a + 1}`] = {
          lastPlayed,
          playCount: n,
          plays: Array.from({ length: n }, () => ({
            timestamp: lastPlayed,
            track: 'Track',
          })),
        };
      }
    }
    mockHistoryStorage.getIndex.mockResolvedValue({
      albums,
      unresolved: {},
      totalScrobbles: 0,
      lastSyncTimestamp: 1,
      oldestScrobbleDate: 0,
    } as never);
  };

  describe('artist counts follow play identity', () => {
    const splitResolver = {
      resolveArtist: (name: string) => name.toLowerCase(),
      splitCredit: (name: string) =>
        name.toLowerCase() === 'aesop rock, blockhead'
          ? ['aesop rock', 'blockhead']
          : undefined,
    };

    it('a split credit adds each of its artists to the unique artists', async () => {
      analyticsService.setArtistNameResolver(splitResolver);
      useArtists(
        new Map([
          [
            'aesop rock, blockhead',
            { playCount: 12, albumCount: 1, lastPlayed: 5 },
          ],
        ])
      );

      const summary = await analyticsService.getAnalyticsSummary();

      expect(summary.uniqueArtists).toBe(2);
    });

    it('Missing Artists counts a split credit for each artist', async () => {
      analyticsService.setArtistNameResolver(splitResolver);
      useArtists(
        new Map([
          [
            'aesop rock, blockhead',
            { playCount: 12, albumCount: 1, lastPlayed: 5 },
          ],
        ])
      );

      const missing = await analyticsService.getMissingArtists([]);

      expect(missing.map(a => [a.artist, a.playCount]).sort()).toEqual([
        ['aesop rock', 12],
        ['blockhead', 12],
      ]);
    });
  });

  describe('getMissingArtists', () => {
    it('should return empty array when no history', async () => {
      // Arrange
      useArtists(new Map());

      // Act
      const missing = await analyticsService.getMissingArtists([]);

      // Assert
      expect(missing).toEqual([]);
    });

    it('should filter out artists with low play counts', async () => {
      // Arrange
      useArtists(
        new Map([['radiohead', { playCount: 5, albumCount: 1, lastPlayed: 0 }]]) // Less than 10
      );

      // Act
      const missing = await analyticsService.getMissingArtists([]);

      // Assert
      expect(missing).toEqual([]);
    });

    it('should return artists not in collection', async () => {
      // Arrange
      useArtists(
        new Map([
          ['radiohead', { playCount: 100, albumCount: 5, lastPlayed: 1000 }],
        ])
      );

      // Act
      const missing = await analyticsService.getMissingArtists([]);

      // Assert
      expect(missing).toHaveLength(1);
      expect(missing[0].artist).toBe('radiohead');
    });

    it('should match artists in collection', async () => {
      // Arrange
      useArtists(
        new Map([
          ['radiohead', { playCount: 100, albumCount: 5, lastPlayed: 0 }],
        ])
      );
      const collection = [createMockCollectionItem({ artist: 'Radiohead' })];

      // Act
      const missing = await analyticsService.getMissingArtists(collection);

      // Assert
      expect(missing).toEqual([]);
    });

    it('counts artists joined by artist or album mappings as owned', async () => {
      const aliases: Record<string, string> = {
        'the afghan whigs': 'afghan whigs',
        'arcade fire': 'the arcade fire',
        'turnstile (2)': 'turnstile',
      };
      analyticsService.setArtistNameResolver({
        resolveArtist: name =>
          aliases[name.toLowerCase()] ?? name.toLowerCase(),
      });
      useArtists(
        new Map([
          ['afghan whigs', { playCount: 700, albumCount: 5, lastPlayed: 0 }],
          ['the arcade fire', { playCount: 200, albumCount: 3, lastPlayed: 0 }],
          ['turnstile', { playCount: 50, albumCount: 2, lastPlayed: 0 }],
          ['beulah', { playCount: 40, albumCount: 2, lastPlayed: 0 }],
        ])
      );
      const collection = [
        createMockCollectionItem({ artist: 'The Afghan Whigs' }),
        createMockCollectionItem({ artist: 'Arcade Fire' }),
        createMockCollectionItem({ artist: 'Turnstile (2), Someone' }),
      ];

      const missing = await analyticsService.getMissingArtists(collection);

      expect(missing.map(a => a.artist)).toEqual(['beulah']);
    });
    it('counts each artist of a split compound name as owned', async () => {
      analyticsService.setArtistNameResolver({
        resolveArtist: name =>
          name.toLowerCase() === 'ted leo / pharmacists'
            ? 'ted leo and the pharmacists'
            : name.toLowerCase(),
        resolveArtistMulti: name =>
          ['ted leo / pharmacists', 'ted leo and the pharmacists'].includes(
            name.toLowerCase()
          )
            ? ['ted leo', 'the pharmacists']
            : [name.toLowerCase()],
      });
      useArtists(
        new Map([
          ['ted leo', { playCount: 300, albumCount: 6, lastPlayed: 0 }],
          ['the pharmacists', { playCount: 177, albumCount: 6, lastPlayed: 0 }],
        ])
      );
      const collection = [
        createMockCollectionItem({ artist: 'Ted Leo / Pharmacists' }),
      ];

      const missing = await analyticsService.getMissingArtists(collection);

      expect(missing).toEqual([]);
    });
  });

  describe('getAnalyticsSummary', () => {
    it('should return summary with no history', async () => {
      // Act
      const summary = await analyticsService.getAnalyticsSummary();

      // Assert
      expect(summary.hasHistory).toBe(false);
      expect(summary.totalScrobbles).toBe(0);
      expect(summary.uniqueAlbums).toBe(0);
    });

    it('should return complete summary with history', async () => {
      // Arrange
      mockHistoryStorage.getStorageStats.mockResolvedValue({
        totalAlbums: 100,
        totalScrobbles: 5000,
        oldestScrobble: new Date('2020-01-01'),
        newestScrobble: new Date(),
        lastSync: new Date(),
        estimatedSizeBytes: 500000,
      });
      useArtists(
        new Map([
          ['radiohead', { playCount: 100, albumCount: 5, lastPlayed: 0 }],
          ['pink floyd', { playCount: 50, albumCount: 3, lastPlayed: 0 }],
        ])
      );
      mockHistoryStorage.getHourlyDistribution.mockResolvedValue(
        new Map([
          [20, 500],
          [21, 1000],
          [22, 800],
        ])
      );
      mockHistoryStorage.getDayOfWeekDistribution.mockResolvedValue(
        new Map([
          [5, 1000], // Friday
          [6, 1500], // Saturday
        ])
      );
      mockLastFmService.getTopArtists.mockResolvedValue([
        {
          name: 'Radiohead',
          playcount: '200',
          url: 'https://last.fm/music/Radiohead',
        },
      ]);

      // Act
      const summary = await analyticsService.getAnalyticsSummary();

      // Assert
      expect(summary.hasHistory).toBe(true);
      expect(summary.totalScrobbles).toBe(5000);
      expect(summary.uniqueAlbums).toBe(100);
      expect(summary.uniqueArtists).toBe(2);
      expect(summary.listeningPatterns.peakHour).toBe(21);
      expect(summary.listeningPatterns.peakDay).toBe('Saturday');
    });
  });
});
