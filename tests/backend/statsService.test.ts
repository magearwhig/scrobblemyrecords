import { ArtistNameResolver } from '../../src/backend/services/artistNameResolver';
import { MappingService } from '../../src/backend/services/mappingService';
import { ScrobbleHistoryStorage } from '../../src/backend/services/scrobbleHistoryStorage';
import {
  computeHistoryFingerprint,
  StatsService,
  UNKNOWN_ALBUM_LABEL,
} from '../../src/backend/services/statsService';
import { TrackMappingService } from '../../src/backend/services/trackMappingService';
import { FileStorage } from '../../src/backend/utils/fileStorage';
import {
  CollectionItem,
  ScrobbleHistoryIndex,
  TrackMapping,
} from '../../src/shared/types';

// Mock dependencies
jest.mock('../../src/backend/services/scrobbleHistoryStorage');
jest.mock('../../src/backend/utils/fileStorage');
// Only the service class is mocked; createTrackMapper is the real helper
jest.mock('../../src/backend/services/trackMappingService', () => ({
  ...jest.requireActual('../../src/backend/services/trackMappingService'),
  TrackMappingService: jest.fn(),
}));
jest.mock('../../src/backend/services/mappingService');
jest.mock('../../src/backend/services/artistNameResolver');

describe('StatsService', () => {
  // Some tests pin the clock; always restore it, even if an assertion fails
  afterEach(() => {
    jest.useRealTimers();
  });

  let statsService: StatsService;
  let mockFileStorage: jest.Mocked<FileStorage>;
  let mockHistoryStorage: jest.Mocked<ScrobbleHistoryStorage>;

  // Factory for creating mock collection items
  const createMockCollectionItem = (
    overrides: Partial<{
      id: number;
      artist: string;
      title: string;
      coverImage: string;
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
      cover_image: overrides.coverImage ?? 'https://example.com/cover.jpg',
      resource_url: 'https://api.discogs.com/releases/123',
    },
  });

  // Helper to create a mock history index
  const createMockIndex = (
    albums: Record<
      string,
      { lastPlayed: number; playCount: number; plays: { timestamp: number }[] }
    > = {}
  ): ScrobbleHistoryIndex => ({
    albums,
    totalScrobbles: Object.values(albums).reduce(
      (sum, a) => sum + a.playCount,
      0
    ),
    lastSyncTimestamp: Math.floor(Date.now() / 1000),
    oldestScrobbleDate: 0,
  });

  /** A history entry with one play at each timestamp */
  const entryAt = (...timestamps: number[]) => ({
    lastPlayed: Math.max(...timestamps),
    playCount: timestamps.length,
    plays: timestamps.map(timestamp => ({ timestamp })),
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockFileStorage = {
      readJSON: jest.fn().mockResolvedValue(null),
      writeJSON: jest.fn().mockResolvedValue(undefined),
      writeJSONWithBackup: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<FileStorage>;

    mockHistoryStorage = {
      getIndex: jest.fn().mockResolvedValue(null),
      getAlbumHistoryFuzzy: jest.fn().mockResolvedValue({
        entry: null,
        matchType: 'none',
      }),
      getTotalScrobbles: jest.fn().mockResolvedValue(0),
      getLastSyncTimestamp: jest.fn().mockResolvedValue(null),
      fuzzyNormalizeKey: jest
        .fn()
        .mockImplementation((artist: string, album: string) => {
          const norm = (s: string) =>
            s
              .replace(/\s*\(\d+\)\s*$/g, '')
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '');
          return `${norm(artist)}|${norm(album)}`;
        }),
      normalizeKey: jest
        .fn()
        .mockImplementation(
          (artist: string, album: string) =>
            `${artist.toLowerCase().trim()}|${album.toLowerCase().trim()}`
        ),
      // batchLookup delegates to getAlbumHistoryFuzzy so existing test setups still work
      batchLookup: jest
        .fn()
        .mockImplementation(
          async (
            keys: Array<{ artist: string; album: string }>,
            options?: { countsOnly?: boolean }
          ) => {
            const result = new Map();
            for (const { artist, album } of keys) {
              const mapKey = `${artist.toLowerCase().trim()}|${album.toLowerCase().trim()}`;
              const fuzzyResult = await mockHistoryStorage.getAlbumHistoryFuzzy(
                artist,
                album,
                options
              );
              result.set(mapKey, fuzzyResult);
            }
            return result;
          }
        ),
      getHourlyDistribution: jest.fn().mockResolvedValue(new Map()),
      getDayOfWeekDistribution: jest.fn().mockResolvedValue(new Map()),
    } as unknown as jest.Mocked<ScrobbleHistoryStorage>;

    statsService = new StatsService(mockFileStorage, mockHistoryStorage);
  });

  describe('calculateStreaks', () => {
    it('should return zeros when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const streaks = await statsService.calculateStreaks();

      // Assert
      expect(streaks.currentStreak).toBe(0);
      expect(streaks.longestStreak).toBe(0);
    });

    it('should return zeros when no plays', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));

      // Act
      const streaks = await statsService.calculateStreaks();

      // Assert
      expect(streaks.currentStreak).toBe(0);
      expect(streaks.longestStreak).toBe(0);
    });

    it('should calculate a single day streak', async () => {
      // Arrange
      const today = new Date();
      today.setHours(12, 0, 0, 0);
      const todayTimestamp = Math.floor(today.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: todayTimestamp,
            playCount: 1,
            plays: [{ timestamp: todayTimestamp }],
          },
        })
      );

      // Act
      const streaks = await statsService.calculateStreaks();

      // Assert
      expect(streaks.currentStreak).toBe(1);
      expect(streaks.longestStreak).toBe(1);
    });

    it('should calculate consecutive day streaks', async () => {
      // Arrange
      const now = new Date();
      now.setHours(12, 0, 0, 0);

      // Create plays for 5 consecutive days ending today
      const plays: { timestamp: number }[] = [];
      for (let i = 0; i < 5; i++) {
        const date = new Date(now);
        date.setDate(date.getDate() - i);
        plays.push({ timestamp: Math.floor(date.getTime() / 1000) });
      }

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: plays[0].timestamp,
            playCount: plays.length,
            plays,
          },
        })
      );

      // Act
      const streaks = await statsService.calculateStreaks();

      // Assert
      expect(streaks.currentStreak).toBe(5);
      expect(streaks.longestStreak).toBe(5);
    });

    it('should detect broken streaks', async () => {
      // Arrange
      const now = new Date();
      now.setHours(12, 0, 0, 0);

      // 3 days ago, 2 days ago (current streak = 2)
      // Gap
      // 10 days ago to 7 days ago (old streak = 4)
      const plays: { timestamp: number }[] = [];

      // Current streak
      for (let i = 2; i <= 3; i++) {
        const date = new Date(now);
        date.setDate(date.getDate() - i);
        plays.push({ timestamp: Math.floor(date.getTime() / 1000) });
      }

      // Old longer streak
      for (let i = 7; i <= 10; i++) {
        const date = new Date(now);
        date.setDate(date.getDate() - i);
        plays.push({ timestamp: Math.floor(date.getTime() / 1000) });
      }

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: plays[0].timestamp,
            playCount: plays.length,
            plays,
          },
        })
      );

      // Act
      const streaks = await statsService.calculateStreaks();

      // Assert
      // Current streak should be 0 (nothing today or yesterday)
      expect(streaks.currentStreak).toBe(0);
      // Longest streak should be 4 (the older streak)
      expect(streaks.longestStreak).toBe(4);
    });
  });

  describe('getScrobbleCounts', () => {
    it('should return zeros when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const counts = await statsService.getScrobbleCounts();

      // Assert
      expect(counts.today).toBe(0);
      expect(counts.thisWeek).toBe(0);
      expect(counts.thisMonth).toBe(0);
      expect(counts.thisYear).toBe(0);
      expect(counts.allTime).toBe(0);
    });

    it('should count scrobbles correctly', async () => {
      // Arrange - Use noon to avoid midnight boundary issues
      const today = new Date();
      today.setHours(12, 0, 0, 0);
      const todayTimestamp = Math.floor(today.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: todayTimestamp,
            playCount: 5,
            plays: [
              { timestamp: todayTimestamp },
              { timestamp: todayTimestamp - 3600 }, // 1 hour ago (11am)
              { timestamp: todayTimestamp - 7200 }, // 2 hours ago (10am)
              { timestamp: todayTimestamp - 86400 * 3 }, // 3 days ago
              { timestamp: todayTimestamp - 86400 * 40 }, // 40 days ago
            ],
          },
        })
      );

      // Act
      const counts = await statsService.getScrobbleCounts();

      // Assert
      expect(counts.today).toBe(3); // 3 scrobbles today
      expect(counts.allTime).toBe(5);
    });
  });

  describe('getListeningHours', () => {
    it('should return zeros when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const hours = await statsService.getListeningHours();

      // Assert
      expect(hours.today).toBe(0);
      expect(hours.thisWeek).toBe(0);
      expect(hours.thisMonth).toBe(0);
    });

    it('should estimate listening hours based on track counts', async () => {
      // Arrange — fixed midday clock, so "today" can hold all 10 plays
      // (just after midnight, most of them would fall on yesterday)
      jest.useFakeTimers({ now: new Date(2026, 5, 15, 12, 0, 0) });
      const now = new Date();
      const todayTimestamp = Math.floor(now.getTime() / 1000);

      // 10 scrobbles today = 10 * 3.5 min = 35 min = 0.6 hours
      const plays = Array.from({ length: 10 }, (_, i) => ({
        timestamp: todayTimestamp - i * 300,
      }));

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: todayTimestamp,
            playCount: 10,
            plays,
          },
        })
      );

      // Act
      const hours = await statsService.getListeningHours();

      // Assert
      expect(hours.today).toBeCloseTo(0.6, 1); // 10 * 210 sec / 3600 = 0.58
      jest.useRealTimers();
    });
  });

  describe('getTopArtists', () => {
    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const topArtists = await statsService.getTopArtists('all', 10);

      // Assert
      expect(topArtists).toEqual([]);
    });

    it('should return top artists sorted by play count', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|kid a': {
            lastPlayed: now,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({ timestamp: now })),
          },
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 30,
            plays: Array.from({ length: 30 }, () => ({ timestamp: now })),
          },
          'pink floyd|the wall': {
            lastPlayed: now,
            playCount: 40,
            plays: Array.from({ length: 40 }, () => ({ timestamp: now })),
          },
        })
      );

      // Act
      const topArtists = await statsService.getTopArtists('all', 10);

      // Assert
      expect(topArtists).toHaveLength(2);
      expect(topArtists[0].artist).toBe('Radiohead');
      expect(topArtists[0].playCount).toBe(80); // Combined from both albums
      expect(topArtists[1].artist).toBe('Pink Floyd');
      expect(topArtists[1].playCount).toBe(40);
    });

    it('should respect limit parameter', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const albums: Record<string, any> = {};

      for (let i = 0; i < 20; i++) {
        albums[`artist${i}|album`] = {
          lastPlayed: now,
          playCount: 10,
          plays: Array.from({ length: 10 }, () => ({ timestamp: now })),
        };
      }

      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex(albums));

      // Act
      const topArtists = await statsService.getTopArtists('all', 5);

      // Assert
      expect(topArtists).toHaveLength(5);
    });
  });

  describe('getTopAlbums', () => {
    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const topAlbums = await statsService.getTopAlbums('all', 10);

      // Assert
      expect(topAlbums).toEqual([]);
    });

    it('should return top albums sorted by play count', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|kid a': {
            lastPlayed: now,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({ timestamp: now })),
          },
          'pink floyd|the wall': {
            lastPlayed: now,
            playCount: 30,
            plays: Array.from({ length: 30 }, () => ({ timestamp: now })),
          },
        })
      );

      // Act
      const topAlbums = await statsService.getTopAlbums('all', 10);

      // Assert
      expect(topAlbums).toHaveLength(2);
      expect(topAlbums[0].album).toBe('Kid A');
      expect(topAlbums[0].playCount).toBe(50);
      expect(topAlbums[1].album).toBe('The Wall');
      expect(topAlbums[1].playCount).toBe(30);
    });

    it('should filter by time period', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const oneMonthAgo = now - 35 * 24 * 60 * 60; // 35 days ago

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|kid a': {
            lastPlayed: now,
            playCount: 30,
            plays: Array.from({ length: 30 }, () => ({ timestamp: now })),
          },
          'pink floyd|the wall': {
            lastPlayed: oneMonthAgo,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({
              timestamp: oneMonthAgo,
            })),
          },
        })
      );

      // Act
      const topAlbums = await statsService.getTopAlbums('month', 10);

      // Assert
      // Only Kid A should be in this month
      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0].album).toBe('Kid A');
    });
  });

  describe('getTopAlbums collection enrichment', () => {
    it('should set inCollection when album matches collection item', async () => {
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({ timestamp: now })),
          },
        })
      );
      mockHistoryStorage.fuzzyNormalizeKey.mockImplementation(
        (artist: string, album: string) => {
          return `${artist.toLowerCase().replace(/[^a-z0-9]/g, '')}|${album.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        }
      );

      const collection = [
        createMockCollectionItem({
          artist: 'Radiohead',
          title: 'OK Computer',
          id: 456,
        }),
      ];

      const topAlbums = await statsService.getTopAlbums(
        'all',
        10,
        undefined,
        undefined,
        collection
      );

      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0].inCollection).toBe(true);
      expect(topAlbums[0].collectionReleaseId).toBe(456);
    });

    it('should not set inCollection when album is not in collection', async () => {
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({ timestamp: now })),
          },
        })
      );
      mockHistoryStorage.fuzzyNormalizeKey.mockImplementation(
        (artist: string, album: string) => {
          return `${artist.toLowerCase().replace(/[^a-z0-9]/g, '')}|${album.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        }
      );

      const collection = [
        createMockCollectionItem({
          artist: 'Pink Floyd',
          title: 'The Wall',
        }),
      ];

      const topAlbums = await statsService.getTopAlbums(
        'all',
        10,
        undefined,
        undefined,
        collection
      );

      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0].inCollection).toBeUndefined();
    });

    it('should match Discogs disambiguation artist via fuzzy key', async () => {
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'nirvana|nevermind': {
            lastPlayed: now,
            playCount: 100,
            plays: Array.from({ length: 100 }, () => ({ timestamp: now })),
          },
        })
      );
      mockHistoryStorage.fuzzyNormalizeKey.mockImplementation(
        (artist: string, album: string) => {
          // Simulate fuzzy normalization that strips disambiguation numbers
          const norm = (s: string) =>
            s
              .replace(/\s*\(\d+\)\s*$/g, '')
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '');
          return `${norm(artist)}|${norm(album)}`;
        }
      );

      // Discogs has "Nirvana (2)" but Last.fm history has "nirvana"
      const collection = [
        createMockCollectionItem({
          artist: 'Nirvana (2)',
          title: 'Nevermind',
          id: 789,
        }),
      ];

      const topAlbums = await statsService.getTopAlbums(
        'all',
        10,
        undefined,
        undefined,
        collection
      );

      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0].inCollection).toBe(true);
      expect(topAlbums[0].collectionReleaseId).toBe(789);
    });

    it('should set coverUrl from collection item', async () => {
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({ timestamp: now })),
          },
        })
      );
      mockHistoryStorage.fuzzyNormalizeKey.mockImplementation(
        (artist: string, album: string) => {
          return `${artist.toLowerCase().replace(/[^a-z0-9]/g, '')}|${album.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        }
      );

      const collection = [
        createMockCollectionItem({
          artist: 'Radiohead',
          title: 'OK Computer',
          coverImage: 'https://example.com/ok-computer-cover.jpg',
        }),
      ];

      const topAlbums = await statsService.getTopAlbums(
        'all',
        10,
        undefined,
        undefined,
        collection
      );

      expect(topAlbums[0].coverUrl).toBe(
        'https://example.com/ok-computer-cover.jpg'
      );
    });

    it('should work without collection parameter (backward compatible)', async () => {
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({ timestamp: now })),
          },
        })
      );

      const topAlbums = await statsService.getTopAlbums('all', 10);

      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0].inCollection).toBeUndefined();
    });
  });

  describe('getCollectionCoverage', () => {
    it('should return zeros for empty collection', async () => {
      // Act
      const coverage = await statsService.getCollectionCoverage([]);

      // Assert
      expect(coverage.thisMonth).toBe(0);
      expect(coverage.thisYear).toBe(0);
      expect(coverage.albumsPlayedThisMonth).toBe(0);
      expect(coverage.albumsPlayedThisYear).toBe(0);
      expect(coverage.totalAlbums).toBe(0);
    });

    it('should calculate coverage correctly', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const collection = [
        createMockCollectionItem({
          id: 1,
          artist: 'Artist 1',
          title: 'Album 1',
        }),
        createMockCollectionItem({
          id: 2,
          artist: 'Artist 2',
          title: 'Album 2',
        }),
        createMockCollectionItem({
          id: 3,
          artist: 'Artist 3',
          title: 'Album 3',
        }),
      ];

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist 1|album 1': entryAt(now),
          'artist 2|album 2': entryAt(now - 40 * 24 * 60 * 60), // 40 days ago
        })
      );

      // Act
      const coverage = await statsService.getCollectionCoverage(collection);

      // Assert
      expect(coverage.totalAlbums).toBe(3);
      expect(coverage.albumsPlayedThisMonth).toBe(1); // Only Album 1
      expect(coverage.thisMonth).toBe(33); // 1/3 = 33%
    });
  });

  describe('getDustyCorners', () => {
    it('should return empty array for empty collection', async () => {
      // Act
      const dusty = await statsService.getDustyCorners([]);

      // Assert
      expect(dusty).toEqual([]);
    });

    it('should return albums not played in 6+ months', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sevenMonthsAgo = now - 210 * 24 * 60 * 60;

      const collection = [
        createMockCollectionItem({
          id: 1,
          artist: 'Artist 1',
          title: 'Recent Album',
        }),
        createMockCollectionItem({
          id: 2,
          artist: 'Artist 2',
          title: 'Dusty Album',
        }),
        createMockCollectionItem({
          id: 3,
          artist: 'Artist 3',
          title: 'Never Played',
        }),
      ];

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist 1|recent album': entryAt(now - 10 * 24 * 60 * 60), // 10 days ago
          'artist 2|dusty album': entryAt(sevenMonthsAgo),
        })
      );

      // Act
      const dusty = await statsService.getDustyCorners(collection, 10);

      // Assert
      expect(dusty).toHaveLength(2);
      // Never played should come first
      expect(dusty[0].album).toBe('Never Played');
      expect(dusty[0].daysSincePlay).toBe(-1);
      // Then dusty album
      expect(dusty[1].album).toBe('Dusty Album');
    });
  });

  describe('getHeavyRotation', () => {
    it('should return empty array for empty collection', async () => {
      // Act
      const heavy = await statsService.getHeavyRotation([]);

      // Assert
      expect(heavy).toEqual([]);
    });

    it('should return most played albums from collection', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      const collection = [
        createMockCollectionItem({
          id: 1,
          artist: 'Artist 1',
          title: 'Album 1',
        }),
        createMockCollectionItem({
          id: 2,
          artist: 'Artist 2',
          title: 'Album 2',
        }),
      ];

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist 1|album 1': entryAt(...Array(100).fill(now)),
          'artist 2|album 2': entryAt(...Array(50).fill(now)),
        })
      );

      // Act
      const heavy = await statsService.getHeavyRotation(collection, 10);

      // Assert
      expect(heavy).toHaveLength(2);
      expect(heavy[0].playCount).toBe(100);
      expect(heavy[1].playCount).toBe(50);
    });
  });

  describe('getCalendarHeatmap', () => {
    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const heatmap = await statsService.getCalendarHeatmap();

      // Assert
      expect(heatmap).toEqual([]);
    });

    it('should return day counts for the year', async () => {
      // Arrange
      const year = new Date().getFullYear();
      const jan15 = new Date(year, 0, 15, 12, 0, 0);
      const jan16 = new Date(year, 0, 16, 12, 0, 0);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: Math.floor(jan16.getTime() / 1000),
            playCount: 5,
            plays: [
              { timestamp: Math.floor(jan15.getTime() / 1000) },
              { timestamp: Math.floor(jan15.getTime() / 1000) + 300 },
              { timestamp: Math.floor(jan15.getTime() / 1000) + 600 },
              { timestamp: Math.floor(jan16.getTime() / 1000) },
              { timestamp: Math.floor(jan16.getTime() / 1000) + 300 },
            ],
          },
        })
      );

      // Act
      const heatmap = await statsService.getCalendarHeatmap(year);

      // Assert
      expect(heatmap).toHaveLength(2);
      const jan15Data = heatmap.find(d => d.date === `${year}-01-15`);
      const jan16Data = heatmap.find(d => d.date === `${year}-01-16`);
      expect(jan15Data?.count).toBe(3);
      expect(jan16Data?.count).toBe(2);
    });
  });

  describe('getMilestones', () => {
    it('should return milestone info', async () => {
      // Arrange
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(4500);
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      const milestones = await statsService.getMilestones();

      // Assert
      expect(milestones.total).toBe(4500);
      expect(milestones.nextMilestone).toBe(5000);
      expect(milestones.scrobblesToNext).toBe(500);
      expect(milestones.progressPercent).toBeGreaterThan(0);
    });

    it('should drop recorded milestones above the current total', async () => {
      // e.g. excluding a podcast took the total back below 1,000
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(900);
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 0,
        streaks: { currentStreak: 0, longestStreak: 0 },
        milestoneHistory: [{ milestone: 1000, reachedAt: 1000000 }],
      });

      const milestones = await statsService.getMilestones();

      expect(milestones.history).toEqual([]);
      expect(milestones.nextMilestone).toBe(1000);
      expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ milestoneHistory: [] })
      );
    });

    it('should record new milestones', async () => {
      // Arrange
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(5100);
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 0,
        streaks: { currentStreak: 0, longestStreak: 0 },
        milestoneHistory: [{ milestone: 1000, reachedAt: 1000000 }],
      });

      // Act
      const milestones = await statsService.getMilestones();

      // Assert
      expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalled();
      // Should have added 2500 and 5000 milestones
      expect(milestones.history).toContainEqual(
        expect.objectContaining({ milestone: 1000 })
      );
    });
  });

  describe('getNewArtistsThisMonth', () => {
    it('should return 0 when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const count = await statsService.getNewArtistsThisMonth();

      // Assert
      expect(count).toBe(0);
    });

    it('should count new artists this month', async () => {
      // Arrange
      const now = new Date();
      const thisMonthTimestamp = Math.floor(now.getTime() / 1000);
      const lastYearTimestamp = Math.floor(
        new Date(now.getFullYear() - 1, 0, 1).getTime() / 1000
      );

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'new artist|album': {
            lastPlayed: thisMonthTimestamp,
            playCount: 1,
            plays: [{ timestamp: thisMonthTimestamp }],
          },
          'old artist|album': {
            lastPlayed: thisMonthTimestamp,
            playCount: 10,
            plays: [
              { timestamp: lastYearTimestamp }, // First play was last year
              { timestamp: thisMonthTimestamp },
            ],
          },
        })
      );

      // Act
      const count = await statsService.getNewArtistsThisMonth();

      // Assert
      expect(count).toBe(1); // Only new artist counts
    });
  });

  describe('getNewArtistsDetails', () => {
    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const details = await statsService.getNewArtistsDetails();

      // Assert
      expect(details).toEqual([]);
    });

    it('should return detailed info for new artists this month', async () => {
      // Arrange
      const now = new Date();
      const thisMonthTimestamp = Math.floor(now.getTime() / 1000);
      const lastYearTimestamp = Math.floor(
        new Date(now.getFullYear() - 1, 0, 1).getTime() / 1000
      );

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'New Artist|Album 1': {
            lastPlayed: thisMonthTimestamp,
            playCount: 5,
            plays: [
              { timestamp: thisMonthTimestamp },
              { timestamp: thisMonthTimestamp + 100 },
              { timestamp: thisMonthTimestamp + 200 },
              { timestamp: thisMonthTimestamp + 300 },
              { timestamp: thisMonthTimestamp + 400 },
            ],
          },
          'New Artist|Album 2': {
            lastPlayed: thisMonthTimestamp + 500,
            playCount: 2,
            plays: [
              { timestamp: thisMonthTimestamp + 500 },
              { timestamp: thisMonthTimestamp + 600 },
            ],
          },
          'Old Artist|Album': {
            lastPlayed: thisMonthTimestamp,
            playCount: 3,
            plays: [
              { timestamp: lastYearTimestamp }, // First play was last year
              { timestamp: thisMonthTimestamp },
              { timestamp: thisMonthTimestamp + 50 },
            ],
          },
        })
      );

      // Act
      const details = await statsService.getNewArtistsDetails();

      // Assert
      expect(details).toHaveLength(1);
      expect(details[0]).toEqual({
        artist: 'New Artist',
        firstPlayed: thisMonthTimestamp * 1000, // Converted to milliseconds
        playCount: 7, // Total plays for all albums by this artist this month
      });
    });

    it('should sort by first played time (most recent first)', async () => {
      // Arrange
      const now = new Date();
      const thisMonthTimestamp = Math.floor(now.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'Artist A|Album': {
            lastPlayed: thisMonthTimestamp,
            playCount: 1,
            plays: [{ timestamp: thisMonthTimestamp }],
          },
          'Artist B|Album': {
            lastPlayed: thisMonthTimestamp + 1000,
            playCount: 1,
            plays: [{ timestamp: thisMonthTimestamp + 1000 }],
          },
          'Artist C|Album': {
            lastPlayed: thisMonthTimestamp + 500,
            playCount: 1,
            plays: [{ timestamp: thisMonthTimestamp + 500 }],
          },
        })
      );

      // Act
      const details = await statsService.getNewArtistsDetails();

      // Assert
      expect(details).toHaveLength(3);
      expect(details[0].artist).toBe('Artist B'); // Most recent
      expect(details[1].artist).toBe('Artist C');
      expect(details[2].artist).toBe('Artist A'); // Oldest
    });

    it('should preserve original artist name casing', async () => {
      // Arrange
      const now = new Date();
      const thisMonthTimestamp = Math.floor(now.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'The Beatles|Abbey Road': {
            lastPlayed: thisMonthTimestamp,
            playCount: 1,
            plays: [{ timestamp: thisMonthTimestamp }],
          },
          'THE BEATLES|White Album': {
            lastPlayed: thisMonthTimestamp + 100,
            playCount: 1,
            plays: [{ timestamp: thisMonthTimestamp + 100 }],
          },
        })
      );

      // Act
      const details = await statsService.getNewArtistsDetails();

      // Assert - Should count as one artist with first encountered casing
      expect(details).toHaveLength(1);
      expect(details[0].artist).toBe('The Beatles');
      expect(details[0].playCount).toBe(2);
    });
  });

  describe('getStatsOverview', () => {
    it('should return complete overview', async () => {
      // Arrange
      const collection = [createMockCollectionItem()];
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(0);
      mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
        entry: null,
        matchType: 'none',
      });

      // Act
      const overview = await statsService.getStatsOverview(collection);

      // Assert
      expect(overview).toHaveProperty('streaks');
      expect(overview).toHaveProperty('counts');
      expect(overview).toHaveProperty('listeningHours');
      expect(overview).toHaveProperty('collectionCoverage');
      expect(overview).toHaveProperty('milestones');
      expect(overview).toHaveProperty('newArtistsThisMonth');
    });

    it('should serve warm cached data via individual methods when syncTimestamp matches', async () => {
      // Arrange — warm cache present with matching syncTimestamp
      const syncTimestamp = 1700000000000;
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(0);
      mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
        entry: null,
        matchType: 'none',
      });

      const warmBlock = {
        warmedAt: Math.floor(Date.now() / 1000),
        syncTimestamp,
        version: 13,
        artistAliasFingerprint: '',
        historyFingerprint: computeHistoryFingerprint(createMockIndex({})),
        streaks: { currentStreak: 5, longestStreak: 10 },
        counts: {
          today: 3,
          thisWeek: 20,
          thisMonth: 80,
          thisYear: 900,
          allTime: 5000,
        },
        listeningHours: { today: 0.2, thisWeek: 1.5, thisMonth: 5 },
        newArtistsThisMonth: 4,
        milestones: {
          total: 5000,
          nextMilestone: 10000,
          scrobblesToNext: 5000,
          progressPercent: 50,
          history: [],
        },
        topArtists: {},
        topAlbums: {},
        topTracks: {},
        hourlyDistribution: {
          distribution: [],
          peakHour: 0,
          totalScrobbles: 0,
        },
        dayOfWeekDistribution: { distribution: [], peakDay: 0 },
      };

      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: Math.floor(Date.now() / 1000),
        streaks: { currentStreak: 5, longestStreak: 10 },
        milestoneHistory: [],
        warm: warmBlock,
      });

      const collection = [createMockCollectionItem()];

      // Act — individual cached methods are called via getStatsOverview
      const overview = await statsService.getStatsOverview(collection);

      // Assert — cached values returned by individual methods
      expect(overview.streaks.currentStreak).toBe(5);
      expect(overview.counts.today).toBe(3);
      expect(overview.newArtistsThisMonth).toBe(4);
    });

    it.each([
      ['was built by older code', { version: 1 }],
      ['was built before unresolved plays were counted', { version: 2 }],
      ['was built before track spellings were merged', { version: 3 }],
      ['predates the track mappings', { trackMappingFingerprint: 'old' }],
      ['predates the artist aliases', { artistAliasFingerprint: 'old' }],
      [
        'was built from different history contents',
        { historyFingerprint: 'scrobbles:0;unresolved:5' },
      ],
      ['has no history fingerprint', { historyFingerprint: undefined }],
      [
        'was built in an earlier month (its month and year lists are another period)',
        {
          warmedAt:
            new Date(
              new Date().getFullYear(),
              new Date().getMonth(),
              1
            ).getTime() /
              1000 -
            60,
        },
      ],
    ])('should ignore a warm cache that %s', async (_reason, overrides) => {
      // Arrange
      const syncTimestamp = 1700000000000;
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 0,
        streaks: { currentStreak: 5, longestStreak: 10 },
        milestoneHistory: [],
        warm: {
          warmedAt: Math.floor(Date.now() / 1000),
          syncTimestamp,
          version: 13,
          artistAliasFingerprint: '',
          historyFingerprint: computeHistoryFingerprint(createMockIndex({})),
          topAlbums: { all: [{ artist: 'cached', album: 'cached' }] },
          ...overrides,
        },
      });

      // Act
      const topAlbums = await statsService.getTopAlbums('all', 10);

      // Assert — recomputed live from the (empty) index
      expect(topAlbums).toEqual([]);
      expect(mockHistoryStorage.getIndex).toHaveBeenCalled();
    });

    it('should ignore a warm cache built from another collection', async () => {
      // A split record's plays count for each of its artists in Top
      // Artists, so the collection is part of what the cache was built from
      const syncTimestamp = 1700000000000;
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 0,
        streaks: { currentStreak: 5, longestStreak: 10 },
        milestoneHistory: [],
        warm: {
          warmedAt: Math.floor(Date.now() / 1000),
          syncTimestamp,
          version: 13,
          artistAliasFingerprint: '',
          historyFingerprint: computeHistoryFingerprint(createMockIndex({})),
          // Built with no collection
          topArtists: { all: [{ artist: 'cached', playCount: 1 }] },
        },
      });
      statsService.setCollectionLoader(async () => [
        createMockCollectionItem(),
      ]);

      const topArtists = await statsService.getTopArtists('all', 10);

      expect(topArtists).toEqual([]);
    });

    it('should ignore a warm cache built before a resolution rule changed', async () => {
      const syncTimestamp = 1700000000000;
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      (
        mockHistoryStorage as unknown as {
          getResolutionRulesFingerprint: jest.Mock;
        }
      ).getResolutionRulesFingerprint = jest.fn().mockResolvedValue('rules-v2');
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 0,
        streaks: { currentStreak: 0, longestStreak: 0 },
        milestoneHistory: [],
        warm: {
          warmedAt: Math.floor(Date.now() / 1000),
          syncTimestamp,
          version: 13,
          artistAliasFingerprint: '',
          // Built when a rule pointed somewhere else (same counts)
          historyFingerprint: computeHistoryFingerprint(
            createMockIndex({}),
            'rules-v1'
          ),
          topAlbums: { all: [{ artist: 'cached', album: 'cached' }] },
        },
      });

      await expect(statsService.getTopAlbums('all', 10)).resolves.toEqual([]);
      expect(computeHistoryFingerprint(createMockIndex({}), 'x')).toContain(
        ';rules:x'
      );
    });

    it('should ignore a warm cache built before an album mapping change, and serve it once warmed again', async () => {
      // Arrange
      const syncTimestamp = 1700000000000;
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      const cached = [{ artist: 'cached', album: 'cached' }];
      const warmBlock = {
        warmedAt: Math.floor(Date.now() / 1000),
        syncTimestamp,
        version: 13,
        artistAliasFingerprint: '',
        historyFingerprint: computeHistoryFingerprint(createMockIndex({})),
        // Built when there were no album mappings
        topAlbums: { all: cached },
      };
      let stored: unknown = {
        schemaVersion: 1,
        lastUpdated: 0,
        streaks: { currentStreak: 0, longestStreak: 0 },
        milestoneHistory: [],
        warm: warmBlock,
      };
      mockFileStorage.readJSON.mockImplementation(async () => stored);
      mockFileStorage.writeJSONWithBackup.mockImplementation(
        async (_p, data) => {
          stored = data;
        }
      );
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'a',
            historyAlbum: 'b (deluxe)',
            collectionId: 0,
            collectionArtist: 'a',
            collectionAlbum: 'b',
            createdAt: 0,
          },
        ]),
        getAlbumMapping: jest.fn().mockResolvedValue(null),
      } as unknown as MappingService);

      // Act + Assert — a mapping now exists, so the cache is stale
      await expect(statsService.getTopAlbums('all', 10)).resolves.toEqual([]);

      // Re-warm with the mapping in place; the new cache is served
      await statsService.warmCache();
      const rewarmed = stored as { warm: { albumMappingFingerprint?: string } };
      expect(rewarmed.warm.albumMappingFingerprint).toMatch(/^[0-9a-f]{40}$/);
      (rewarmed.warm as { topAlbums: Record<string, unknown> }).topAlbums.all =
        cached;
      await expect(statsService.getTopAlbums('all', 10)).resolves.toEqual(
        cached
      );
    });

    it('should fall back to live computation when no cache exists', async () => {
      // Arrange
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(null);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(0);
      mockFileStorage.readJSON.mockResolvedValue(null); // no cache

      const collection = [createMockCollectionItem()];

      // Act
      const overview = await statsService.getStatsOverview(collection);

      // Assert — live computation ran
      expect(overview).toHaveProperty('streaks');
      expect(mockHistoryStorage.getIndex).toHaveBeenCalled();
    });
  });

  describe('warmCache', () => {
    it('should persist warm stats to cache file', async () => {
      // Arrange
      const syncTimestamp = 1700000000000;
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(100);
      mockFileStorage.readJSON.mockResolvedValue(null); // no existing cache

      // Act
      await statsService.warmCache();

      // Assert — writeJSONWithBackup should have been called with a cache including warm block
      expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalledWith(
        expect.stringContaining('stats-cache'),
        expect.objectContaining({
          schemaVersion: 1,
          warm: expect.objectContaining({
            syncTimestamp,
            streaks: expect.any(Object),
            counts: expect.any(Object),
            listeningHours: expect.any(Object),
            newArtistsThisMonth: expect.any(Number),
            milestones: expect.any(Object),
            topArtists: expect.any(Object),
            topAlbums: expect.any(Object),
            topTracks: expect.any(Object),
            hourlyDistribution: expect.any(Object),
            dayOfWeekDistribution: expect.any(Object),
          }),
        })
      );
    });

    it('should not throw and not write when no sync timestamp exists', async () => {
      // Arrange — no sync timestamp means no history yet
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(null);

      // Act
      await statsService.warmCache();

      // Assert — writeJSONWithBackup not called
      expect(mockFileStorage.writeJSONWithBackup).not.toHaveBeenCalled();
    });

    it('should preserve existing milestoneHistory when writing cache', async () => {
      // Arrange
      const syncTimestamp = 1700000000000;
      const existingHistory = [{ milestone: 1000, reachedAt: 1234567 }];
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(5000);
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 123,
        streaks: { currentStreak: 0, longestStreak: 0 },
        milestoneHistory: existingHistory,
      });

      // Act
      await statsService.warmCache();

      // Assert — milestoneHistory is preserved
      expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalledWith(
        expect.stringContaining('stats-cache'),
        expect.objectContaining({
          milestoneHistory: existingHistory,
        })
      );
    });

    it('should not throw when computation fails', async () => {
      // Arrange — simulate getIndex throwing
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(1700000000000);
      mockHistoryStorage.getIndex.mockRejectedValue(new Error('disk error'));

      // Act & Assert — must not throw
      await expect(statsService.warmCache()).resolves.toBeUndefined();
    });
  });

  describe('invalidateStatsCache', () => {
    it('should remove overview from existing cache', async () => {
      // Arrange — cache with a warm block
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 123,
        streaks: { currentStreak: 5, longestStreak: 10 },
        milestoneHistory: [],
        warm: {
          warmedAt: 100,
          syncTimestamp: 999,
          streaks: { currentStreak: 5, longestStreak: 10 },
          counts: {
            today: 1,
            thisWeek: 7,
            thisMonth: 30,
            thisYear: 365,
            allTime: 1000,
          },
          listeningHours: {
            today: 0.1,
            thisWeek: 0.5,
            thisMonth: 2,
            allTime: 100,
          },
          newArtistsThisMonth: 1,
          milestones: {
            totalScrobbles: 1000,
            nextMilestone: 2500,
            previousMilestone: 0,
            progressPercent: 40,
            milestoneHistory: [],
          },
          topArtists: {},
          topAlbums: {},
          topTracks: {},
          hourlyDistribution: { hours: [] },
          dayOfWeekDistribution: { days: [] },
        },
      });

      // Act
      await statsService.invalidateStatsCache();

      // Assert — written cache has no warm block
      expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalledWith(
        expect.stringContaining('stats-cache'),
        expect.objectContaining({ warm: undefined })
      );
    });

    it('should do nothing when no cache exists', async () => {
      // Arrange
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      await statsService.invalidateStatsCache();

      // Assert — writeJSONWithBackup not called
      expect(mockFileStorage.writeJSONWithBackup).not.toHaveBeenCalled();
    });

    it('should do nothing when cache has no warm block', async () => {
      // Arrange — cache without warm
      mockFileStorage.readJSON.mockResolvedValue({
        schemaVersion: 1,
        lastUpdated: 123,
        streaks: { currentStreak: 0, longestStreak: 0 },
        milestoneHistory: [],
      });

      // Act
      await statsService.invalidateStatsCache();

      // Assert — writeJSONWithBackup not called (nothing to invalidate)
      expect(mockFileStorage.writeJSONWithBackup).not.toHaveBeenCalled();
    });
  });

  describe('warm cache serving in individual methods', () => {
    const syncTimestamp = 1700000000000;

    const buildWarmCache = (overrides: object = {}) => ({
      schemaVersion: 1 as const,
      lastUpdated: Math.floor(Date.now() / 1000),
      streaks: { currentStreak: 0, longestStreak: 0 },
      milestoneHistory: [],
      warm: {
        warmedAt: Math.floor(Date.now() / 1000),
        syncTimestamp,
        version: 13,
        artistAliasFingerprint: '',
        historyFingerprint: computeHistoryFingerprint(createMockIndex({})),
        streaks: { currentStreak: 7, longestStreak: 21 },
        counts: {
          today: 5,
          thisWeek: 30,
          thisMonth: 100,
          thisYear: 1200,
          allTime: 9999,
        },
        listeningHours: { today: 0.5, thisWeek: 2, thisMonth: 8 },
        newArtistsThisMonth: 3,
        milestones: {
          total: 9999,
          nextMilestone: 10000,
          scrobblesToNext: 1,
          progressPercent: 99,
          history: [],
        },
        topArtists: {
          month: [{ artist: 'Cached Artist', playCount: 50 }],
          year: [{ artist: 'Cached Year Artist', playCount: 300 }],
          all: [{ artist: 'Cached All Artist', playCount: 9000 }],
        },
        topAlbums: {
          month: [
            {
              artist: 'A',
              album: 'Cached Month Album',
              playCount: 20,
              lastPlayed: 0,
            },
          ],
          year: [],
          all: [],
        },
        topTracks: {
          month: [
            {
              artist: 'A',
              album: 'B',
              track: 'Cached Track',
              playCount: 15,
              lastPlayed: 0,
            },
          ],
          year: [],
          all: [],
        },
        hourlyDistribution: {
          distribution: [{ hour: 22, count: 99, percentage: 99 }],
          peakHour: 22,
          totalScrobbles: 99,
        },
        dayOfWeekDistribution: {
          distribution: [
            { day: 0, dayName: 'Sunday', count: 50, percentage: 50 },
          ],
          peakDay: 0,
        },
        ...overrides,
      },
    });

    beforeEach(() => {
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(syncTimestamp);
      // The warm cache reads the index to check the history fingerprint, so
      // "served from cache" is shown by the cached values, not by getIndex
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
    });

    it('calculateStreaks serves from warm cache', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.calculateStreaks();

      expect(result.currentStreak).toBe(7);
      expect(result.longestStreak).toBe(21);
    });

    it('getScrobbleCounts serves from warm cache', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getScrobbleCounts();

      expect(result.today).toBe(5);
      expect(result.allTime).toBe(9999);
    });

    it('getListeningHours serves from warm cache', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getListeningHours();

      expect(result.today).toBe(0.5);
      expect(result.thisMonth).toBe(8);
    });

    it('getNewArtistsThisMonth serves from warm cache', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getNewArtistsThisMonth();

      expect(result).toBe(3);
    });

    it('getMilestones serves from warm cache', async () => {
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(9999);
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getMilestones();

      expect(result.progressPercent).toBe(99);
    });

    it('getTopArtists(month) serves from warm cache at default limit', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getTopArtists('month', 10);

      expect(result[0].artist).toBe('Cached Artist');
    });

    it('getTopArtists(week) skips cache — not a cached period', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      await statsService.getTopArtists('week', 10);

      expect(mockHistoryStorage.getIndex).toHaveBeenCalled();
    });

    it('getTopAlbums(month) serves from warm cache at default limit without collection', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getTopAlbums('month', 10);

      expect(result[0].album).toBe('Cached Month Album');
    });

    it('getTopAlbums with collection bypasses cache for live enrichment', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      await statsService.getTopAlbums('month', 10, undefined, undefined, [
        createMockCollectionItem(),
      ]);

      expect(mockHistoryStorage.getIndex).toHaveBeenCalled();
    });

    it('getTopTracks(month) serves from warm cache at default limit', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getTopTracks('month', 10);

      expect(result[0].track).toBe('Cached Track');
    });

    it('getHourlyDistribution serves from warm cache', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getHourlyDistribution();

      expect(result.peakHour).toBe(22);
      expect(result.totalScrobbles).toBe(99);
    });

    it('getDayOfWeekDistribution serves from warm cache', async () => {
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.getDayOfWeekDistribution();

      expect(result.peakDay).toBe(0);
    });

    it('falls back to live when syncTimestamp does not match', async () => {
      mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(9999999999999);
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockFileStorage.readJSON.mockResolvedValue(buildWarmCache());

      const result = await statsService.calculateStreaks();

      expect(mockHistoryStorage.getIndex).toHaveBeenCalled();
      expect(result.currentStreak).toBe(0);
    });

    it('falls back to live when no cache file exists', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockFileStorage.readJSON.mockResolvedValue(null);

      const result = await statsService.calculateStreaks();

      expect(mockHistoryStorage.getIndex).toHaveBeenCalled();
      expect(result.currentStreak).toBe(0);
    });
  });

  describe('getTopArtists with periods', () => {
    it('should filter by week period', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const twoWeeksAgo = now - 14 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'recent artist|album': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({ timestamp: now })),
          },
          'old artist|album': {
            lastPlayed: twoWeeksAgo,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: twoWeeksAgo,
            })),
          },
        })
      );

      // Act
      const topArtists = await statsService.getTopArtists('week', 10);

      // Assert
      expect(topArtists).toHaveLength(1);
      expect(topArtists[0].artist).toBe('Recent Artist');
    });

    it('should filter by year period', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const twoYearsAgo = now - 730 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'this year artist|album': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({ timestamp: now })),
          },
          'old artist|album': {
            lastPlayed: twoYearsAgo,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: twoYearsAgo,
            })),
          },
        })
      );

      // Act
      const topArtists = await statsService.getTopArtists('year', 10);

      // Assert
      expect(topArtists).toHaveLength(1);
      expect(topArtists[0].artist).toBe('This Year Artist');
    });
  });

  describe('getTopAlbums with periods', () => {
    it('should filter by week period', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const twoWeeksAgo = now - 14 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|recent album': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({ timestamp: now })),
          },
          'artist|old album': {
            lastPlayed: twoWeeksAgo,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: twoWeeksAgo,
            })),
          },
        })
      );

      // Act
      const topAlbums = await statsService.getTopAlbums('week', 10);

      // Assert
      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0].album).toBe('Recent Album');
    });

    it('should filter by year period', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const twoYearsAgo = now - 730 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|this year album': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({ timestamp: now })),
          },
          'artist|old album': {
            lastPlayed: twoYearsAgo,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: twoYearsAgo,
            })),
          },
        })
      );

      // Act
      const topAlbums = await statsService.getTopAlbums('year', 10);

      // Assert
      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0].album).toBe('This Year Album');
    });
  });

  describe('getMilestones edge cases', () => {
    it('should calculate progress when no previous milestone', async () => {
      // Arrange
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(500);
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      const milestones = await statsService.getMilestones();

      // Assert
      expect(milestones.total).toBe(500);
      expect(milestones.nextMilestone).toBe(1000);
      expect(milestones.progressPercent).toBe(50); // 500/1000 = 50%
    });

    it('should handle very high scrobble counts', async () => {
      // Arrange - beyond all milestones
      mockHistoryStorage.getTotalScrobbles.mockResolvedValue(2000000);
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      const milestones = await statsService.getMilestones();

      // Assert
      expect(milestones.total).toBe(2000000);
      // Should use highest milestone as next
      expect(milestones.nextMilestone).toBe(1000000);
    });
  });

  describe('getCollectionCoverage edge cases', () => {
    it('should count albums played this year but not this month', async () => {
      // Arrange - Use a timestamp that's definitely this year but not this month
      const now = new Date();
      // Go back to start of this year, then add 15 days to be safely in January
      const thisYearStart = new Date(now.getFullYear(), 0, 15, 12, 0, 0);
      const thisYearTimestamp = Math.floor(thisYearStart.getTime() / 1000);

      // Only run this test logic if we're past January, otherwise the timestamp
      // would be in this month
      const isAfterJanuary = now.getMonth() > 0;

      const collection = [
        createMockCollectionItem({ id: 1, artist: 'Artist', title: 'Album' }),
      ];

      if (isAfterJanuary) {
        mockHistoryStorage.getIndex.mockResolvedValue(
          createMockIndex({ 'artist|album': entryAt(thisYearTimestamp) })
        );

        // Act
        const coverage = await statsService.getCollectionCoverage(collection);

        // Assert
        expect(coverage.albumsPlayedThisMonth).toBe(0);
        expect(coverage.albumsPlayedThisYear).toBe(1);
      } else {
        // In January, just verify the method works with this month data
        const nowTimestamp = Math.floor(now.getTime() / 1000);
        mockHistoryStorage.getIndex.mockResolvedValue(
          createMockIndex({ 'artist|album': entryAt(nowTimestamp) })
        );

        const coverage = await statsService.getCollectionCoverage(collection);
        expect(coverage.albumsPlayedThisMonth).toBe(1);
        expect(coverage.albumsPlayedThisYear).toBe(1);
      }
    });
  });

  describe('calculateStreaks edge cases', () => {
    it('should handle streak ending yesterday', async () => {
      // Arrange
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(12, 0, 0, 0);

      const plays: { timestamp: number }[] = [];
      // 3 consecutive days ending yesterday
      for (let i = 1; i <= 3; i++) {
        const date = new Date(yesterday);
        date.setDate(date.getDate() - (i - 1));
        plays.push({ timestamp: Math.floor(date.getTime() / 1000) });
      }

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: plays[0].timestamp,
            playCount: plays.length,
            plays,
          },
        })
      );

      // Act
      const streaks = await statsService.calculateStreaks();

      // Assert
      expect(streaks.currentStreak).toBe(3);
    });
  });

  describe('getForgottenFavorites', () => {
    // Helper to create index with track info
    const createMockIndexWithTracks = (
      albums: Record<
        string,
        {
          lastPlayed: number;
          playCount: number;
          plays: { timestamp: number; track?: string }[];
        }
      >
    ): ScrobbleHistoryIndex => ({
      albums,
      totalScrobbles: Object.values(albums).reduce(
        (sum, a) => sum + a.playCount,
        0
      ),
      lastSyncTimestamp: Math.floor(Date.now() / 1000),
      oldestScrobbleDate: 0,
    });

    describe('album versions merged by an album mapping', () => {
      const dogProblemsMapping = {
        historyArtist: 'the format',
        historyAlbum: 'dog problems (bonus track version)',
        collectionId: 5403896,
        collectionArtist: 'The Format (2)',
        collectionAlbum: 'Dog Problems',
        createdAt: 1,
      };
      const day = 24 * 60 * 60;
      const plays = (count: number, timestamp: number) =>
        Array.from({ length: count }, () => ({
          timestamp,
          track: 'Time Bomb',
        }));

      beforeEach(() => {
        statsService.setMappingService({
          getAllAlbumMappings: jest
            .fn()
            .mockResolvedValue([dogProblemsMapping]),
        } as unknown as MappingService);
      });

      it('is not forgotten when played recently on another version', async () => {
        const now = Math.floor(Date.now() / 1000);
        const longAgo = now - 3 * 365 * day;
        mockHistoryStorage.getIndex.mockResolvedValue(
          createMockIndexWithTracks({
            'the format|dog problems': {
              lastPlayed: longAgo,
              playCount: 15,
              plays: plays(15, longAgo),
            },
            'the format|dog problems (bonus track version)': {
              lastPlayed: now - day,
              playCount: 2,
              plays: plays(2, now - day),
            },
          })
        );

        const result = await statsService.getForgottenFavorites(1095, 10, 100);

        expect(result.tracks).toEqual([]);
      });

      it('counts the versions as one track', async () => {
        const now = Math.floor(Date.now() / 1000);
        const longAgo = now - 3 * 365 * day;
        mockHistoryStorage.getIndex.mockResolvedValue(
          createMockIndexWithTracks({
            'the format|dog problems': {
              lastPlayed: longAgo,
              playCount: 6,
              plays: plays(6, longAgo),
            },
            'the format|dog problems (bonus track version)': {
              lastPlayed: longAgo,
              playCount: 6,
              plays: plays(6, longAgo),
            },
          })
        );

        const result = await statsService.getForgottenFavorites(90, 10, 100);

        expect(result.tracks).toHaveLength(1);
        expect(result.tracks[0]).toMatchObject({
          artist: 'The Format',
          album: 'Dog Problems',
          track: 'Time Bomb',
          allTimePlayCount: 12,
        });
      });
    });

    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toEqual([]);
      expect(result.totalMatching).toBe(0);
    });

    it('should return empty array when no tracks meet criteria', async () => {
      // Arrange - Recent plays with few plays
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album': {
            lastPlayed: now,
            playCount: 5,
            plays: Array.from({ length: 5 }, (_, i) => ({
              timestamp: now - i * 86400,
              track: 'Track 1',
            })),
          },
        })
      );

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toEqual([]);
      expect(result.totalMatching).toBe(0);
    });

    it('should return forgotten tracks that meet criteria', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: sixMonthsAgo,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Paranoid Android',
            })),
          },
        })
      );

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toHaveLength(1);
      expect(result.tracks[0].artist).toBe('Radiohead');
      expect(result.tracks[0].track).toBe('Paranoid Android');
      expect(result.tracks[0].allTimePlayCount).toBe(20);
      expect(result.tracks[0].daysSincePlay).toBeGreaterThanOrEqual(179);
    });

    it('should exclude tracks played recently', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const oneMonthAgo = now - 30 * 24 * 60 * 60;
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album1': {
            lastPlayed: oneMonthAgo, // Recent - should be excluded
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({
              timestamp: oneMonthAgo,
              track: 'Recent Track',
            })),
          },
          'artist|album2': {
            lastPlayed: sixMonthsAgo, // Dormant - should be included
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Old Track',
            })),
          },
        })
      );

      // Act - 90 day dormant period
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toHaveLength(1);
      expect(result.tracks[0].track).toBe('Old Track');
    });

    it('should exclude tracks with insufficient plays', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album1': {
            lastPlayed: sixMonthsAgo,
            playCount: 5, // Below threshold
            plays: Array.from({ length: 5 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Low Play Track',
            })),
          },
          'artist|album2': {
            lastPlayed: sixMonthsAgo,
            playCount: 15, // Above threshold
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'High Play Track',
            })),
          },
        })
      );

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toHaveLength(1);
      expect(result.tracks[0].track).toBe('High Play Track');
    });

    it('should sort by play count descending', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album1': {
            lastPlayed: sixMonthsAgo,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Medium Track',
            })),
          },
          'artist|album2': {
            lastPlayed: sixMonthsAgo,
            playCount: 50,
            plays: Array.from({ length: 50 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Popular Track',
            })),
          },
          'artist|album3': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Less Popular Track',
            })),
          },
        })
      );

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toHaveLength(3);
      expect(result.tracks[0].track).toBe('Popular Track');
      expect(result.tracks[0].allTimePlayCount).toBe(50);
      expect(result.tracks[1].track).toBe('Medium Track');
      expect(result.tracks[2].track).toBe('Less Popular Track');
    });

    it('should respect limit parameter', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      const albums: Record<string, any> = {};
      for (let i = 0; i < 20; i++) {
        albums[`artist|album${i}`] = {
          lastPlayed: sixMonthsAgo,
          playCount: 15 + i,
          plays: Array.from({ length: 15 + i }, () => ({
            timestamp: sixMonthsAgo,
            track: `Track ${i}`,
          })),
        };
      }

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks(albums)
      );

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 5);

      // Assert
      expect(result.tracks).toHaveLength(5);
      expect(result.totalMatching).toBe(20);
    });

    it('should cap limit at 100', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      const albums: Record<string, any> = {};
      for (let i = 0; i < 150; i++) {
        albums[`artist${i}|album`] = {
          lastPlayed: sixMonthsAgo,
          playCount: 15,
          plays: Array.from({ length: 15 }, () => ({
            timestamp: sixMonthsAgo,
            track: `Track ${i}`,
          })),
        };
      }

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks(albums)
      );

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 500); // Request more than cap

      // Assert
      expect(result.tracks.length).toBeLessThanOrEqual(100);
      expect(result.totalMatching).toBe(150);
    });

    it('should aggregate plays for same track across plays array', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: [
              // Same track played multiple times
              { timestamp: sixMonthsAgo, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 1000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 2000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 3000, track: 'repeated track' }, // Different case
              { timestamp: sixMonthsAgo - 4000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 5000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 6000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 7000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 8000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 9000, track: 'Repeated Track' },
              { timestamp: sixMonthsAgo - 10000, track: 'Other Track' },
              { timestamp: sixMonthsAgo - 11000, track: 'Other Track' },
              { timestamp: sixMonthsAgo - 12000, track: 'Other Track' },
              { timestamp: sixMonthsAgo - 13000, track: 'Other Track' },
              { timestamp: sixMonthsAgo - 14000, track: 'Other Track' },
            ],
          },
        })
      );

      // Act - Need at least 10 plays per track
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toHaveLength(1);
      expect(result.tracks[0].track).toBe('Repeated Track');
      expect(result.tracks[0].allTimePlayCount).toBe(10); // 9 + 1 case-insensitive match
    });

    it('should skip plays without track info', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: [
              // Plays without track names
              { timestamp: sixMonthsAgo },
              { timestamp: sixMonthsAgo - 1000 },
              { timestamp: sixMonthsAgo - 2000 },
              // Plays with track names
              ...Array.from({ length: 12 }, (_, i) => ({
                timestamp: sixMonthsAgo - (3000 + i * 1000),
                track: 'Named Track',
              })),
            ],
          },
        })
      );

      // Act
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert
      expect(result.tracks).toHaveLength(1);
      expect(result.tracks[0].allTimePlayCount).toBe(12); // Only plays with track names
    });

    it('should use cache for repeated calls with same parameters', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Track',
            })),
          },
        })
      );

      // Act - Call twice with same parameters
      await statsService.getForgottenFavorites(90, 10, 100);
      await statsService.getForgottenFavorites(90, 10, 100);

      // Assert - getIndex should only be called once due to caching
      expect(mockHistoryStorage.getIndex).toHaveBeenCalledTimes(1);
    });

    it('should invalidate cache when parameters change', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Track',
            })),
          },
        })
      );

      // Act - Call with different parameters
      await statsService.getForgottenFavorites(90, 10, 100);
      await statsService.getForgottenFavorites(180, 10, 100); // Different dormant period

      // Assert - getIndex should be called twice (different params = cache miss)
      expect(mockHistoryStorage.getIndex).toHaveBeenCalledTimes(2);
    });

    it('should invalidate cache after TTL expires', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'artist|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Track',
            })),
          },
        })
      );

      // Act - First call populates cache
      await statsService.getForgottenFavorites(90, 10, 100);

      // Simulate TTL expiry by manipulating the cache timestamp
      // Access private cache property for testing
      const service = statsService as any;
      service.forgottenFavoritesCache.timestamp = Date.now() - 6 * 60 * 1000; // 6 minutes ago (TTL is 5 min)

      // Second call should refetch due to expired TTL
      await statsService.getForgottenFavorites(90, 10, 100);

      // Assert - getIndex should be called twice (TTL expired)
      expect(mockHistoryStorage.getIndex).toHaveBeenCalledTimes(2);
    });

    it('should handle malformed album keys gracefully', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      // Create index with various malformed keys
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          // Normal key
          'artist|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Normal Track',
            })),
          },
          // Key with empty artist (malformed)
          '|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 12,
            plays: Array.from({ length: 12 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'No Artist Track',
            })),
          },
          // Key with empty album (single)
          'artist|': {
            lastPlayed: sixMonthsAgo,
            playCount: 11,
            plays: Array.from({ length: 11 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Single Track',
            })),
          },
          // Key with only pipe (very malformed)
          '|': {
            lastPlayed: sixMonthsAgo,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Malformed Track',
            })),
          },
        })
      );

      // Act - Should not throw
      const result = await statsService.getForgottenFavorites(90, 10, 100);

      // Assert - Should return results without crashing
      expect(result.tracks.length).toBeGreaterThan(0);
      // Normal track should be included
      expect(result.tracks.some(t => t.track === 'Normal Track')).toBe(true);
    });
  });

  describe('getAlbumTracksPlayed', () => {
    const tracksIndex = (
      albums: Record<string, Array<{ timestamp: number; track?: string }>>
    ) =>
      ({
        albums: Object.fromEntries(
          Object.entries(albums).map(([key, plays]) => [
            key,
            {
              lastPlayed: Math.max(...plays.map(p => p.timestamp)),
              playCount: plays.length,
              plays,
            },
          ])
        ),
        totalScrobbles: 0,
        lastSyncTimestamp: 1700000000,
        oldestScrobbleDate: 0,
      }) as ScrobbleHistoryIndex;

    it('should return empty array when album has no plays', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(tracksIndex({}));

      const result = await statsService.getAlbumTracksPlayed(
        'Unknown Artist',
        'Unknown Album'
      );

      expect(result).toEqual([]);
    });

    it('should return unique track names from album plays', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(
        tracksIndex({
          'radiohead|ok computer': [
            { timestamp: 1700000000, track: 'Airbag' },
            { timestamp: 1699999000, track: 'Paranoid Android' },
            { timestamp: 1699998000, track: 'Airbag' },
            { timestamp: 1699997000, track: 'Subterranean Homesick Alien' },
            { timestamp: 1699996000, track: 'Paranoid Android' },
          ],
        })
      );

      const result = await statsService.getAlbumTracksPlayed(
        'Radiohead',
        'OK Computer'
      );

      expect(result).toHaveLength(3);
      expect(result).toContain('Airbag');
      expect(result).toContain('Paranoid Android');
      expect(result).toContain('Subterranean Homesick Alien');
    });

    it('should skip plays without track names', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(
        tracksIndex({
          'artist|album': [
            { timestamp: 1700000000, track: 'Track A' },
            { timestamp: 1699999000 },
            { timestamp: 1699998000, track: 'Track B' },
            { timestamp: 1699997000 },
          ],
        })
      );

      const result = await statsService.getAlbumTracksPlayed('Artist', 'Album');

      expect(result).toHaveLength(2);
      expect(result).toContain('Track A');
      expect(result).toContain('Track B');
    });

    it('for an owned record, includes versions that resolve to it by name', async () => {
      // "Album" owned; plays scrobbled on "Album (Deluxe Edition)", which the
      // spelling-tolerant match ties to the record
      mockHistoryStorage.getIndex.mockResolvedValue(
        tracksIndex({
          'artist|album (deluxe edition)': [
            { timestamp: 1700000000, track: 'Song 1' },
            { timestamp: 1699999000, track: 'Song 2' },
          ],
        })
      );
      const owned = createMockCollectionItem({
        id: 1,
        artist: 'Artist',
        title: 'Album',
      });
      // Like the real key: edition words don't count
      mockHistoryStorage.fuzzyNormalizeKey.mockImplementation(
        (artist: string, album: string) =>
          `${artist.toLowerCase()}|${album.toLowerCase().replace(/\s*\(deluxe edition\)$/, '')}`
      );

      const result = await statsService.getAlbumTracksPlayed(
        'Artist',
        'Album',
        [owned]
      );

      expect(result).toHaveLength(2);
      expect(result).toContain('Song 1');
      expect(result).toContain('Song 2');
    });

    it('should return empty array when album has plays but no track names', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(
        tracksIndex({
          'artist|album': [
            { timestamp: 1700000000 },
            { timestamp: 1699999000 },
            { timestamp: 1699998000 },
          ],
        })
      );

      const result = await statsService.getAlbumTracksPlayed('Artist', 'Album');

      expect(result).toEqual([]);
    });
  });

  describe('getTopTracks', () => {
    // Helper to create index with track data
    const createIndexWithTracks = (
      albums: Record<
        string,
        {
          lastPlayed: number;
          playCount: number;
          plays: { timestamp: number; track?: string }[];
        }
      >
    ): ScrobbleHistoryIndex => ({
      albums,
      totalScrobbles: Object.values(albums).reduce(
        (sum, a) => sum + a.playCount,
        0
      ),
      lastSyncTimestamp: Math.floor(Date.now() / 1000),
      oldestScrobbleDate: 0,
    });

    it('counts a track on album versions merged by a mapping as one row', async () => {
      const now = Math.floor(Date.now() / 1000);
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'the format',
            historyAlbum: 'dog problems (bonus track version)',
            collectionId: 5403896,
            collectionArtist: 'The Format (2)',
            collectionAlbum: 'Dog Problems',
            createdAt: 1,
          },
        ]),
      } as unknown as MappingService);
      const plays = (count: number) =>
        Array.from({ length: count }, () => ({
          timestamp: now,
          track: 'Time Bomb',
        }));
      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'the format|dog problems': {
            lastPlayed: now,
            playCount: 7,
            plays: plays(7),
          },
          'the format|dog problems (bonus track version)': {
            lastPlayed: now,
            playCount: 2,
            plays: plays(2),
          },
        })
      );

      const topTracks = await statsService.getTopTracks('all', 10);

      expect(topTracks).toHaveLength(1);
      expect(topTracks[0]).toMatchObject({
        artist: 'The Format',
        album: 'Dog Problems',
        track: 'Time Bomb',
        playCount: 9,
      });
    });

    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const topTracks = await statsService.getTopTracks('all', 10);

      // Assert
      expect(topTracks).toEqual([]);
    });

    it('should return top tracks sorted by play count', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 60,
            plays: [
              ...Array.from({ length: 30 }, () => ({
                timestamp: now,
                track: 'Paranoid Android',
              })),
              ...Array.from({ length: 20 }, () => ({
                timestamp: now,
                track: 'Karma Police',
              })),
              ...Array.from({ length: 10 }, () => ({
                timestamp: now,
                track: 'No Surprises',
              })),
            ],
          },
        })
      );

      // Act
      const topTracks = await statsService.getTopTracks('all', 10);

      // Assert
      expect(topTracks).toHaveLength(3);
      expect(topTracks[0].track).toBe('Paranoid Android');
      expect(topTracks[0].playCount).toBe(30);
      expect(topTracks[1].track).toBe('Karma Police');
      expect(topTracks[1].playCount).toBe(20);
      expect(topTracks[2].track).toBe('No Surprises');
      expect(topTracks[2].playCount).toBe(10);
    });

    it('should respect limit parameter', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const plays = Array.from({ length: 20 }, (_, i) => ({
        timestamp: now,
        track: `Track ${i}`,
      }));

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'artist|album': {
            lastPlayed: now,
            playCount: 20,
            plays,
          },
        })
      );

      // Act
      const topTracks = await statsService.getTopTracks('all', 5);

      // Assert
      expect(topTracks).toHaveLength(5);
    });

    it('should filter by time period', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const oneMonthAgo = now - 35 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'artist|album': {
            lastPlayed: now,
            playCount: 20,
            plays: [
              ...Array.from({ length: 10 }, () => ({
                timestamp: now,
                track: 'Recent Track',
              })),
              ...Array.from({ length: 10 }, () => ({
                timestamp: oneMonthAgo,
                track: 'Old Track',
              })),
            ],
          },
        })
      );

      // Act
      const topTracks = await statsService.getTopTracks('month', 10);

      // Assert
      expect(topTracks).toHaveLength(1);
      expect(topTracks[0].track).toBe('Recent Track');
    });

    it('should skip plays without track info', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'artist|album': {
            lastPlayed: now,
            playCount: 15,
            plays: [
              { timestamp: now },
              { timestamp: now },
              ...Array.from({ length: 13 }, () => ({
                timestamp: now,
                track: 'Named Track',
              })),
            ],
          },
        })
      );

      // Act
      const topTracks = await statsService.getTopTracks('all', 10);

      // Assert
      expect(topTracks).toHaveLength(1);
      expect(topTracks[0].playCount).toBe(13);
    });

    it('should support custom date range', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const customStart = now - 60 * 24 * 60 * 60;
      const customEnd = now - 30 * 24 * 60 * 60;
      const inRange = customStart + 10 * 24 * 60 * 60;
      const outOfRange = now - 5 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'artist|album': {
            lastPlayed: now,
            playCount: 20,
            plays: [
              ...Array.from({ length: 10 }, () => ({
                timestamp: inRange,
                track: 'In Range Track',
              })),
              ...Array.from({ length: 10 }, () => ({
                timestamp: outOfRange,
                track: 'Out Of Range Track',
              })),
            ],
          },
        })
      );

      // Act
      const topTracks = await statsService.getTopTracks(
        'custom',
        10,
        customStart,
        customEnd
      );

      // Assert
      expect(topTracks).toHaveLength(1);
      expect(topTracks[0].track).toBe('In Range Track');
    });
  });

  describe('getSourceBreakdown', () => {
    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const breakdown = await statsService.getSourceBreakdown();

      // Assert
      expect(breakdown).toEqual([]);
    });

    it('should return empty array when no scrobbles', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));
      mockFileStorage.listFiles = jest.fn().mockResolvedValue([]);

      // Act
      const breakdown = await statsService.getSourceBreakdown();

      // Assert
      expect(breakdown).toEqual([]);
    });

    it('should classify scrobbles as Other when no sessions available', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, (_, i) => ({
              timestamp: now - i * 300,
            })),
          },
        })
      );
      mockFileStorage.listFiles = jest.fn().mockResolvedValue([]);

      // Act
      const breakdown = await statsService.getSourceBreakdown();

      // Assert
      expect(breakdown).toHaveLength(1);
      expect(breakdown[0].source).toBe('Other');
      expect(breakdown[0].count).toBe(10);
      expect(breakdown[0].percentage).toBe(100);
    });

    it('should handle file storage errors gracefully', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: now,
            playCount: 5,
            plays: Array.from({ length: 5 }, () => ({ timestamp: now })),
          },
        })
      );
      mockFileStorage.listFiles = jest
        .fn()
        .mockRejectedValue(new Error('File system error'));

      // Act
      const breakdown = await statsService.getSourceBreakdown();

      // Assert - Should not throw, all scrobbles should be "Other"
      expect(breakdown).toHaveLength(1);
      expect(breakdown[0].source).toBe('Other');
    });
  });

  describe('getListeningTimeline', () => {
    it('should return empty array when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const timeline = await statsService.getListeningTimeline('year', 'week');

      // Assert
      expect(timeline).toEqual([]);
    });

    it('should aggregate scrobbles by day', async () => {
      // Arrange — fixed midday clock, so the plays at midnight + 2000s are not
      // in the future
      jest.useFakeTimers({ now: new Date(2026, 5, 15, 12, 0, 0) });
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: Math.floor(today.getTime() / 1000),
            playCount: 5,
            plays: [
              { timestamp: Math.floor(today.getTime() / 1000) },
              { timestamp: Math.floor(today.getTime() / 1000) + 1000 },
              { timestamp: Math.floor(today.getTime() / 1000) + 2000 },
              { timestamp: Math.floor(yesterday.getTime() / 1000) },
              { timestamp: Math.floor(yesterday.getTime() / 1000) + 1000 },
            ],
          },
        })
      );

      // Act
      const timeline = await statsService.getListeningTimeline('week', 'day');

      // Assert
      expect(timeline.length).toBeGreaterThan(0);
      const todayData = timeline.find(
        t =>
          t.date ===
          `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
      );
      expect(todayData?.count).toBe(3);
      jest.useRealTimers();
    });

    it('should aggregate scrobbles by week', async () => {
      // Arrange
      const now = new Date();
      const nowSeconds = Math.floor(now.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: nowSeconds,
            playCount: 10,
            plays: Array.from({ length: 10 }, (_, i) => ({
              timestamp: nowSeconds - i * 86400,
            })),
          },
        })
      );

      // Act
      const timeline = await statsService.getListeningTimeline('month', 'week');

      // Assert
      expect(timeline.length).toBeGreaterThan(0);
      expect(timeline.every(t => t.count > 0)).toBe(true);
    });

    it('should aggregate scrobbles by month', async () => {
      // Arrange
      const now = new Date();
      const nowSeconds = Math.floor(now.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: nowSeconds,
            playCount: 100,
            plays: Array.from({ length: 100 }, (_, i) => ({
              timestamp: nowSeconds - i * 86400,
            })),
          },
        })
      );

      // Act
      const timeline = await statsService.getListeningTimeline('year', 'month');

      // Assert
      expect(timeline.length).toBeGreaterThan(0);
      expect(timeline[0]).toHaveProperty('date');
      expect(timeline[0]).toHaveProperty('count');
    });

    it('should support custom date range', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const customStart = now - 60 * 24 * 60 * 60;
      const customEnd = now - 30 * 24 * 60 * 60;
      const inRange = customStart + 10 * 24 * 60 * 60;
      const outOfRange = now - 5 * 24 * 60 * 60;

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: now,
            playCount: 20,
            plays: [
              ...Array.from({ length: 10 }, () => ({ timestamp: inRange })),
              ...Array.from({ length: 10 }, () => ({
                timestamp: outOfRange,
              })),
            ],
          },
        })
      );

      // Act
      const timeline = await statsService.getListeningTimeline(
        'custom',
        'day',
        customStart,
        customEnd
      );

      // Assert
      expect(timeline.length).toBeGreaterThan(0);
      const totalCount = timeline.reduce((sum, t) => sum + t.count, 0);
      expect(totalCount).toBe(10);
    });
  });

  describe('getHourlyDistribution', () => {
    it('should return hourly distribution from historyStorage', async () => {
      // Arrange
      const hourlyMap = new Map<number, number>([
        [0, 5],
        [6, 10],
        [12, 20],
        [18, 15],
        [23, 3],
      ]);
      mockHistoryStorage.getHourlyDistribution = jest
        .fn()
        .mockResolvedValue(hourlyMap);

      // Act
      const result = await statsService.getHourlyDistribution();

      // Assert
      expect(result.distribution).toHaveLength(24);
      expect(result.distribution[0].count).toBe(5);
      expect(result.distribution[12].count).toBe(20);
      expect(result.peakHour).toBe(12);
      expect(result.totalScrobbles).toBe(53);
    });

    it('should handle empty distribution', async () => {
      // Arrange
      mockHistoryStorage.getHourlyDistribution = jest
        .fn()
        .mockResolvedValue(new Map());

      // Act
      const result = await statsService.getHourlyDistribution();

      // Assert
      expect(result.distribution).toHaveLength(24);
      expect(result.totalScrobbles).toBe(0);
      expect(result.peakHour).toBe(0);
    });

    it('should identify morning insight', async () => {
      // Arrange - Heavy listening between 6-11am
      const hourlyMap = new Map<number, number>([
        [6, 100],
        [7, 100],
        [8, 100],
        [9, 100],
        [10, 100],
        [11, 100],
      ]);
      mockHistoryStorage.getHourlyDistribution = jest
        .fn()
        .mockResolvedValue(hourlyMap);

      // Act
      const result = await statsService.getHourlyDistribution();

      // Assert
      expect(result.insight).toBe('morning');
    });

    it('should identify afternoon insight', async () => {
      // Arrange - Heavy listening between 12-17
      const hourlyMap = new Map<number, number>([
        [12, 100],
        [13, 100],
        [14, 100],
        [15, 100],
        [16, 100],
        [17, 100],
      ]);
      mockHistoryStorage.getHourlyDistribution = jest
        .fn()
        .mockResolvedValue(hourlyMap);

      // Act
      const result = await statsService.getHourlyDistribution();

      // Assert
      expect(result.insight).toBe('afternoon');
    });

    it('should identify evening insight', async () => {
      // Arrange - Heavy listening between 18-23
      const hourlyMap = new Map<number, number>([
        [18, 100],
        [19, 100],
        [20, 100],
        [21, 100],
        [22, 100],
        [23, 100],
      ]);
      mockHistoryStorage.getHourlyDistribution = jest
        .fn()
        .mockResolvedValue(hourlyMap);

      // Act
      const result = await statsService.getHourlyDistribution();

      // Assert
      expect(result.insight).toBe('evening');
    });

    it('should identify night insight', async () => {
      // Arrange - Heavy listening between 0-5
      const hourlyMap = new Map<number, number>([
        [0, 100],
        [1, 100],
        [2, 100],
        [3, 100],
        [4, 100],
        [5, 100],
      ]);
      mockHistoryStorage.getHourlyDistribution = jest
        .fn()
        .mockResolvedValue(hourlyMap);

      // Act
      const result = await statsService.getHourlyDistribution();

      // Assert
      expect(result.insight).toBe('night');
    });
  });

  describe('getDayOfWeekDistribution', () => {
    it('should return day of week distribution from historyStorage', async () => {
      // Arrange
      const dayMap = new Map<number, number>([
        [0, 10], // Sunday
        [1, 20], // Monday
        [2, 15],
        [3, 25],
        [4, 30],
        [5, 18],
        [6, 12], // Saturday
      ]);
      mockHistoryStorage.getDayOfWeekDistribution = jest
        .fn()
        .mockResolvedValue(dayMap);

      // Act
      const result = await statsService.getDayOfWeekDistribution();

      // Assert
      expect(result.distribution).toHaveLength(7);
      expect(result.distribution[0].dayName).toBe('Sunday');
      expect(result.distribution[0].count).toBe(10);
      expect(result.distribution[1].count).toBe(20);
      expect(result.peakDay).toBe(4); // Thursday with 30
    });

    it('should handle empty distribution', async () => {
      // Arrange
      mockHistoryStorage.getDayOfWeekDistribution = jest
        .fn()
        .mockResolvedValue(new Map());

      // Act
      const result = await statsService.getDayOfWeekDistribution();

      // Assert
      expect(result.distribution).toHaveLength(7);
      expect(result.peakDay).toBe(0);
      expect(result.weekdayAvg).toBe(0);
      expect(result.weekendAvg).toBe(0);
    });

    it('should identify weekday insight', async () => {
      // Arrange - Heavy weekday listening
      const dayMap = new Map<number, number>([
        [0, 5], // Sunday
        [1, 50], // Monday
        [2, 50],
        [3, 50],
        [4, 50],
        [5, 50],
        [6, 5], // Saturday
      ]);
      mockHistoryStorage.getDayOfWeekDistribution = jest
        .fn()
        .mockResolvedValue(dayMap);

      // Act
      const result = await statsService.getDayOfWeekDistribution();

      // Assert
      expect(result.insight).toBe('weekday');
      expect(result.weekdayAvg).toBeGreaterThan(result.weekendAvg);
    });

    it('should identify weekend insight', async () => {
      // Arrange - Heavy weekend listening
      const dayMap = new Map<number, number>([
        [0, 100], // Sunday
        [1, 10], // Monday
        [2, 10],
        [3, 10],
        [4, 10],
        [5, 10],
        [6, 100], // Saturday
      ]);
      mockHistoryStorage.getDayOfWeekDistribution = jest
        .fn()
        .mockResolvedValue(dayMap);

      // Act
      const result = await statsService.getDayOfWeekDistribution();

      // Assert
      expect(result.insight).toBe('weekend');
      expect(result.weekendAvg).toBeGreaterThan(result.weekdayAvg);
    });
  });

  describe('getAlbumsForDate', () => {
    it('should return albums played on a specific date', async () => {
      // Arrange
      const date = new Date(2024, 0, 15, 12, 0, 0); // Jan 15, 2024 noon
      const dateStr = '2024-01-15';
      const timestamp = Math.floor(date.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: timestamp,
            playCount: 5,
            plays: Array.from({ length: 5 }, () => ({ timestamp })),
          },
          'pink floyd|the wall': {
            lastPlayed: timestamp,
            playCount: 3,
            plays: Array.from({ length: 3 }, () => ({ timestamp })),
          },
        })
      );

      // Act
      const result = await statsService.getAlbumsForDate(dateStr);

      // Assert
      expect(result.date).toBe(dateStr);
      expect(result.totalScrobbles).toBe(8);
      expect(result.albums).toHaveLength(2);
      expect(result.albums[0].artist).toBe('Radiohead');
      expect(result.albums[0].playCount).toBe(5);
    });

    it('should return empty result when no plays on date', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));

      // Act
      const result = await statsService.getAlbumsForDate('2024-01-15');

      // Assert
      expect(result.date).toBe('2024-01-15');
      expect(result.totalScrobbles).toBe(0);
      expect(result.albums).toEqual([]);
    });

    it('should return empty result when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const result = await statsService.getAlbumsForDate('2024-01-15');

      // Assert
      expect(result.totalScrobbles).toBe(0);
      expect(result.albums).toEqual([]);
    });

    it('should filter plays to only the specified date', async () => {
      // Arrange
      const targetDate = new Date(2024, 0, 15, 12, 0, 0);
      const otherDate = new Date(2024, 0, 16, 12, 0, 0);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: Math.floor(otherDate.getTime() / 1000),
            playCount: 10,
            plays: [
              ...Array.from({ length: 5 }, () => ({
                timestamp: Math.floor(targetDate.getTime() / 1000),
              })),
              ...Array.from({ length: 5 }, () => ({
                timestamp: Math.floor(otherDate.getTime() / 1000),
              })),
            ],
          },
        })
      );

      // Act
      const result = await statsService.getAlbumsForDate('2024-01-15');

      // Assert
      expect(result.totalScrobbles).toBe(5);
    });
  });

  describe('getOnThisDay', () => {
    it('should return plays from this date across multiple years', async () => {
      // Arrange
      const date2023 = new Date(2023, 0, 15, 12, 0, 0);
      const date2024 = new Date(2024, 0, 15, 12, 0, 0);
      const otherDate = new Date(2024, 0, 20, 12, 0, 0);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: Math.floor(date2024.getTime() / 1000),
            playCount: 8,
            plays: [
              ...Array.from({ length: 5 }, () => ({
                timestamp: Math.floor(date2024.getTime() / 1000),
              })),
              ...Array.from({ length: 3 }, () => ({
                timestamp: Math.floor(date2023.getTime() / 1000),
              })),
            ],
          },
          'pink floyd|the wall': {
            lastPlayed: Math.floor(otherDate.getTime() / 1000),
            playCount: 2,
            plays: Array.from({ length: 2 }, () => ({
              timestamp: Math.floor(otherDate.getTime() / 1000),
            })),
          },
        })
      );

      // Act
      const result = await statsService.getOnThisDay(1, 15);

      // Assert
      expect(result.date).toEqual({ month: 1, day: 15 });
      expect(result.years).toHaveLength(2);
      expect(result.years[0].year).toBe(2024);
      expect(result.years[0].totalScrobbles).toBe(5);
      expect(result.years[1].year).toBe(2023);
      expect(result.years[1].totalScrobbles).toBe(3);
    });

    it('should return empty result when no plays on this date', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(createMockIndex({}));

      // Act
      const result = await statsService.getOnThisDay(12, 25);

      // Assert
      expect(result.date).toEqual({ month: 12, day: 25 });
      expect(result.years).toEqual([]);
    });

    it('should return empty result when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const result = await statsService.getOnThisDay(6, 1);

      // Assert
      expect(result.years).toEqual([]);
    });

    it('should sort years in descending order', async () => {
      // Arrange
      const date2020 = new Date(2020, 5, 10, 12, 0, 0);
      const date2022 = new Date(2022, 5, 10, 12, 0, 0);
      const date2024 = new Date(2024, 5, 10, 12, 0, 0);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: Math.floor(date2024.getTime() / 1000),
            playCount: 6,
            plays: [
              { timestamp: Math.floor(date2020.getTime() / 1000) },
              { timestamp: Math.floor(date2020.getTime() / 1000) },
              { timestamp: Math.floor(date2022.getTime() / 1000) },
              { timestamp: Math.floor(date2022.getTime() / 1000) },
              { timestamp: Math.floor(date2024.getTime() / 1000) },
              { timestamp: Math.floor(date2024.getTime() / 1000) },
            ],
          },
        })
      );

      // Act
      const result = await statsService.getOnThisDay(6, 10);

      // Assert
      expect(result.years).toHaveLength(3);
      expect(result.years[0].year).toBe(2024);
      expect(result.years[1].year).toBe(2022);
      expect(result.years[2].year).toBe(2020);
    });

    it('should calculate years ago correctly', async () => {
      // Arrange
      const currentYear = new Date().getFullYear();
      const twoYearsAgo = new Date(currentYear - 2, 2, 15, 12, 0, 0);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'artist|album': {
            lastPlayed: Math.floor(twoYearsAgo.getTime() / 1000),
            playCount: 1,
            plays: [{ timestamp: Math.floor(twoYearsAgo.getTime() / 1000) }],
          },
        })
      );

      // Act
      const result = await statsService.getOnThisDay(3, 15);

      // Assert
      expect(result.years).toHaveLength(1);
      expect(result.years[0].yearsAgo).toBe(2);
    });
  });

  describe('getArtistDetail', () => {
    it('should return default response when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const result = await statsService.getArtistDetail(
        'Radiohead',
        'month',
        []
      );

      // Assert
      expect(result.artist).toBe('Radiohead');
      expect(result.totalPlayCount).toBe(0);
      expect(result.firstPlayed).toBeNull();
      expect(result.lastPlayed).toBeNull();
      expect(result.periodCounts.allTime).toBe(0);
      expect(result.topTracks).toEqual([]);
      expect(result.albums).toEqual([]);
    });

    it('should aggregate plays across all albums by an artist', async () => {
      // Arrange
      const now = new Date();
      const nowSeconds = Math.floor(now.getTime() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: nowSeconds,
            playCount: 30,
            plays: Array.from({ length: 30 }, () => ({
              timestamp: nowSeconds,
            })),
          },
          'radiohead|kid a': {
            lastPlayed: nowSeconds,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: nowSeconds,
            })),
          },
          'pink floyd|the wall': {
            lastPlayed: nowSeconds,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({
              timestamp: nowSeconds,
            })),
          },
        })
      );

      // Act
      const result = await statsService.getArtistDetail(
        'Radiohead',
        'month',
        []
      );

      // Assert
      expect(result.artist).toBe('Radiohead');
      expect(result.totalPlayCount).toBe(50);
      expect(result.albums).toHaveLength(2);
    });

    it('should filter by artist name case-insensitively', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'RADIOHEAD|ok computer': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({ timestamp: now })),
          },
        })
      );

      // Act
      const result = await statsService.getArtistDetail(
        'radiohead',
        'month',
        []
      );

      // Assert
      expect(result.totalPlayCount).toBe(10);
    });

    it('should return empty result when artist not found', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'other artist|album': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({ timestamp: now })),
          },
        })
      );

      // Act
      const result = await statsService.getArtistDetail(
        'Radiohead',
        'month',
        []
      );

      // Assert
      expect(result.totalPlayCount).toBe(0);
      expect(result.albums).toEqual([]);
    });

    describe('records you own', () => {
      const now = Math.floor(Date.now() / 1000);
      const played = createMockCollectionItem({
        id: 1,
        artist: 'Radiohead',
        title: 'OK Computer',
      });
      const unplayed = createMockCollectionItem({
        id: 2,
        artist: 'Radiohead',
        title: 'Amnesiac',
        coverImage: 'https://example.com/amnesiac.jpg',
      });
      const history = () =>
        createMockIndex({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 3,
            plays: Array.from({ length: 3 }, () => ({ timestamp: now })),
          },
        });

      it('lists an owned record never played, after the played ones', async () => {
        mockHistoryStorage.getIndex.mockResolvedValue(history());

        const result = await statsService.getArtistDetail(
          'Radiohead',
          'month',
          [played, unplayed]
        );

        expect(
          result.albums.map(a => [a.album, a.playCount, a.inCollection])
        ).toEqual([
          ['Ok Computer', 3, true],
          ['Amnesiac', 0, true],
        ]);
        const amnesiac = result.albums[1];
        expect(amnesiac.lastPlayed).toBeNull();
        expect(amnesiac.coverUrl).toBe('https://example.com/amnesiac.jpg');
        expect(amnesiac.collectionItemId).toBe(2);
        expect(amnesiac.historyEntries).toEqual([]);
        // Owning a record adds no plays
        expect(result.totalPlayCount).toBe(3);
      });

      it('lists a played record once, even with a second copy', async () => {
        mockHistoryStorage.getIndex.mockResolvedValue(history());

        const result = await statsService.getArtistDetail(
          'Radiohead',
          'month',
          [
            played,
            createMockCollectionItem({
              id: 3,
              artist: 'Radiohead',
              title: 'OK Computer',
            }),
            // The cached collection can repeat an item
            unplayed,
            unplayed,
          ]
        );

        expect(result.albums.map(a => a.album)).toEqual([
          'Ok Computer',
          'Amnesiac',
        ]);
      });

      it("counts a record's plays scrobbled under another artist", async () => {
        // Scrobbled as Aesop Rock; the record is credited to the duo
        mockHistoryStorage.getIndex.mockResolvedValue(
          createMockIndex({
            'aesop rock|garbology': {
              lastPlayed: now,
              playCount: 2,
              plays: Array.from({ length: 2 }, () => ({ timestamp: now })),
            },
          })
        );
        const garbology = createMockCollectionItem({
          id: 9,
          artist: 'Aesop Rock, Blockhead',
          title: 'Garbology',
        });

        const result = await statsService.getArtistDetail(
          'Aesop Rock, Blockhead',
          'month',
          [garbology]
        );

        expect(result.albums.map(a => [a.album, a.playCount])).toEqual([
          ['Garbology', 2],
        ]);
        expect(result.albums[0].lastPlayed).toBe(now);
      });

      it("lists an artist's records when there's no listening history", async () => {
        mockHistoryStorage.getIndex.mockResolvedValue(null);

        const result = await statsService.getArtistDetail(
          'Radiohead (2)',
          'month',
          [unplayed]
        );

        expect(result.albums.map(a => [a.album, a.playCount])).toEqual([
          ['Amnesiac', 0],
        ]);
        expect(result.totalPlayCount).toBe(0);
      });
    });
  });

  describe('getTrackDetail', () => {
    it('should return default response when no history', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(null);

      // Act
      const result = await statsService.getTrackDetail(
        'Radiohead',
        'Paranoid Android',
        undefined,
        'month',
        []
      );

      // Assert
      expect(result.artist).toBe('Radiohead');
      expect(result.track).toBe('Paranoid Android');
      expect(result.totalPlayCount).toBe(0);
      expect(result.firstPlayed).toBeNull();
      expect(result.lastPlayed).toBeNull();
      expect(result.playTrend).toEqual([]);
      expect(result.appearsOn).toEqual([]);
    });

    it('should aggregate plays for a track across albums', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      const createIndexWithTracks = (
        albums: Record<
          string,
          {
            lastPlayed: number;
            playCount: number;
            plays: { timestamp: number; track?: string }[];
          }
        >
      ): ScrobbleHistoryIndex => ({
        albums,
        totalScrobbles: Object.values(albums).reduce(
          (sum, a) => sum + a.playCount,
          0
        ),
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
          'radiohead|live album': {
            lastPlayed: now,
            playCount: 5,
            plays: Array.from({ length: 5 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
        })
      );

      // Act
      const result = await statsService.getTrackDetail(
        'Radiohead',
        'Paranoid Android',
        undefined,
        'month',
        []
      );

      // Assert
      expect(result.totalPlayCount).toBe(15);
      expect(result.appearsOn).toHaveLength(2);
    });

    it('should filter by album when provided', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      const createIndexWithTracks = (
        albums: Record<
          string,
          {
            lastPlayed: number;
            playCount: number;
            plays: { timestamp: number; track?: string }[];
          }
        >
      ): ScrobbleHistoryIndex => ({
        albums,
        totalScrobbles: Object.values(albums).reduce(
          (sum, a) => sum + a.playCount,
          0
        ),
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
          'radiohead|live album': {
            lastPlayed: now,
            playCount: 5,
            plays: Array.from({ length: 5 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
        })
      );

      // Act
      const result = await statsService.getTrackDetail(
        'Radiohead',
        'Paranoid Android',
        'OK Computer',
        'month',
        []
      );

      // Assert
      expect(result.totalPlayCount).toBe(10);
      expect(result.appearsOn).toHaveLength(1);
      expect(result.appearsOn[0].album).toBe('Ok Computer');
    });

    it('should match track names case-insensitively', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      const createIndexWithTracks = (
        albums: Record<
          string,
          {
            lastPlayed: number;
            playCount: number;
            plays: { timestamp: number; track?: string }[];
          }
        >
      ): ScrobbleHistoryIndex => ({
        albums,
        totalScrobbles: Object.values(albums).reduce(
          (sum, a) => sum + a.playCount,
          0
        ),
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({
              timestamp: now,
              track: 'PARANOID ANDROID',
            })),
          },
        })
      );

      // Act
      const result = await statsService.getTrackDetail(
        'Radiohead',
        'paranoid android',
        undefined,
        'month',
        []
      );

      // Assert
      expect(result.totalPlayCount).toBe(10);
    });
  });

  describe('clearForgottenFavoritesCache', () => {
    it('should clear the forgotten favorites cache', async () => {
      // Arrange - First populate the cache
      const now = Math.floor(Date.now() / 1000);
      const sixMonthsAgo = now - 180 * 24 * 60 * 60;

      const createIndexWithTracks = (
        albums: Record<
          string,
          {
            lastPlayed: number;
            playCount: number;
            plays: { timestamp: number; track?: string }[];
          }
        >
      ): ScrobbleHistoryIndex => ({
        albums,
        totalScrobbles: Object.values(albums).reduce(
          (sum, a) => sum + a.playCount,
          0
        ),
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });

      mockHistoryStorage.getIndex.mockResolvedValue(
        createIndexWithTracks({
          'artist|album': {
            lastPlayed: sixMonthsAgo,
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: sixMonthsAgo,
              track: 'Track',
            })),
          },
        })
      );

      // First call to populate cache
      await statsService.getForgottenFavorites(90, 10, 100);
      expect(mockHistoryStorage.getIndex).toHaveBeenCalledTimes(1);

      // Act - Clear the cache
      statsService.clearForgottenFavoritesCache();

      // Second call should refetch (not use cache)
      await statsService.getForgottenFavorites(90, 10, 100);

      // Assert - getIndex should be called twice (cache was cleared)
      expect(mockHistoryStorage.getIndex).toHaveBeenCalledTimes(2);
    });
  });

  describe('setTrackMappingService', () => {
    it('should set the track mapping service', () => {
      // Arrange
      const mockTrackMappingService = {
        getTrackMapping: jest.fn(),
      } as unknown as TrackMappingService;

      // Act
      statsService.setTrackMappingService(mockTrackMappingService);

      // Assert - Service should be set (verify by checking it's used in forgotten favorites)
      // No direct way to assert, but the method should execute without error
      expect(() =>
        statsService.setTrackMappingService(mockTrackMappingService)
      ).not.toThrow();
    });
  });

  describe('setMappingService', () => {
    it('should set the mapping service', () => {
      // Arrange
      const mockMappingService = {
        getAlbumMappingForCollection: jest.fn(),
      } as unknown as MappingService;

      // Act
      statsService.setMappingService(mockMappingService);

      // Assert - Service should be set (verify by checking it's used)
      expect(() =>
        statsService.setMappingService(mockMappingService)
      ).not.toThrow();
    });
  });

  describe('setArtistNameResolver', () => {
    it('should set the artist name resolver', () => {
      // Arrange
      const mockResolver = {
        resolveArtist: jest.fn().mockReturnValue('resolved artist'),
        areSameArtist: jest.fn().mockReturnValue(true),
        getDisplayName: jest.fn().mockReturnValue('Display Name'),
      } as unknown as ArtistNameResolver;

      // Act
      statsService.setArtistNameResolver(mockResolver);

      // Assert - Resolver should be set
      expect(() =>
        statsService.setArtistNameResolver(mockResolver)
      ).not.toThrow();
    });
  });

  describe('getArtistDetail mapping service integration', () => {
    // Helper to create a mock index with track info for artist detail tests
    const createMockIndexWithTracks = (
      albums: Record<
        string,
        {
          lastPlayed: number;
          playCount: number;
          plays: { timestamp: number; track?: string }[];
        }
      >
    ): ScrobbleHistoryIndex => ({
      albums,
      totalScrobbles: Object.values(albums).reduce(
        (sum, a) => sum + a.playCount,
        0
      ),
      lastSyncTimestamp: Math.floor(Date.now() / 1000),
      oldestScrobbleDate: 0,
    });

    it('should use mapping service to match collection items when mapping exists', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      // History has Last.fm name "Bestiary (Bonus Track Version)"
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'hail mary mallon|bestiary (bonus track version)': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({
              timestamp: now,
              track: 'Whales',
            })),
          },
        })
      );

      // Collection has Discogs name "Bestiary"
      const collection = [
        createMockCollectionItem({
          id: 999,
          artist: 'Hail Mary Mallon',
          title: 'Bestiary',
          coverImage: 'https://example.com/bestiary.jpg',
        }),
      ];

      // Mapping service maps Discogs -> Last.fm names
      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'hail mary mallon',
            historyAlbum: 'bestiary (bonus track version)',
            collectionId: 999,
            collectionArtist: 'Hail Mary Mallon',
            collectionAlbum: 'Bestiary',
            createdAt: Date.now(),
          },
        ]),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getArtistDetail(
        'Hail Mary Mallon',
        'month',
        collection
      );

      // Assert
      expect(mockMappingService.getAllAlbumMappings).toHaveBeenCalled();
      expect(result.albums).toHaveLength(1);
      expect(result.albums[0].inCollection).toBe(true);
      expect(result.albums[0].collectionReleaseId).toBe(999);
      expect(result.albums[0].coverUrl).toBe(
        'https://example.com/bestiary.jpg'
      );
    });

    it('should fall back to fuzzy matching when mapping service returns null', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 20,
            plays: Array.from({ length: 20 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
        })
      );

      const collection = [
        createMockCollectionItem({
          id: 456,
          artist: 'Radiohead',
          title: 'OK Computer',
        }),
      ];

      // Mapping service returns null (no mapping needed, names match)
      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getArtistDetail(
        'Radiohead',
        'month',
        collection
      );

      // Assert
      expect(mockMappingService.getAllAlbumMappings).toHaveBeenCalled();
      expect(result.albums).toHaveLength(1);
      // Should still match via fuzzy normalization since names are identical
      expect(result.albums[0].inCollection).toBe(true);
      expect(result.albums[0].collectionReleaseId).toBe(456);
    });

    it('should use fuzzy matching only when mapping service is not set', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 15,
            plays: Array.from({ length: 15 }, () => ({
              timestamp: now,
              track: 'Karma Police',
            })),
          },
        })
      );

      const collection = [
        createMockCollectionItem({
          id: 789,
          artist: 'Radiohead',
          title: 'OK Computer',
        }),
      ];

      // Do NOT set mapping service (it remains null)

      // Act
      const result = await statsService.getArtistDetail(
        'Radiohead',
        'month',
        collection
      );

      // Assert - should still match via fuzzy key since names are the same
      expect(result.albums).toHaveLength(1);
      expect(result.albums[0].inCollection).toBe(true);
    });

    it('should match Discogs "Tobacco (3)" to Last.fm "tobacco" via fuzzy normalization', async () => {
      // Arrange - Real-world edge case: Discogs uses disambiguation numbers
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'tobacco|fucked up friends': {
            lastPlayed: now,
            playCount: 25,
            plays: Array.from({ length: 25 }, () => ({
              timestamp: now,
              track: 'Tape Hiss Orgy',
            })),
          },
        })
      );

      // Discogs has "Tobacco (3)" but Last.fm has "tobacco"
      const collection = [
        createMockCollectionItem({
          id: 555,
          artist: 'Tobacco (3)',
          title: 'Fucked Up Friends',
        }),
      ];

      // No mapping needed - fuzzyNormalizeKey strips "(3)" suffix
      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getArtistDetail(
        'Tobacco',
        'month',
        collection
      );

      // Assert - fuzzyNormalizeKey strips "(3)", so "Tobacco (3)" -> "tobacco"
      expect(result.albums).toHaveLength(1);
      expect(result.albums[0].inCollection).toBe(true);
      expect(result.albums[0].collectionReleaseId).toBe(555);
    });

    it('should match "Bestiary" in Discogs to "Bestiary (Bonus Track Version)" via mapping', async () => {
      // Arrange - Real-world edge case: album edition differences
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'hail mary mallon|bestiary (bonus track version)': {
            lastPlayed: now,
            playCount: 30,
            plays: Array.from({ length: 30 }, () => ({
              timestamp: now,
              track: 'Dollywood',
            })),
          },
        })
      );

      const collection = [
        createMockCollectionItem({
          id: 777,
          artist: 'Hail Mary Mallon',
          title: 'Bestiary',
        }),
      ];

      // Mapping service provides the Last.fm name
      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'hail mary mallon',
            historyAlbum: 'bestiary (bonus track version)',
            collectionId: 777,
            collectionArtist: 'Hail Mary Mallon',
            collectionAlbum: 'Bestiary',
            createdAt: Date.now(),
          },
        ]),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getArtistDetail(
        'Hail Mary Mallon',
        'month',
        collection
      );

      // Assert
      expect(result.albums).toHaveLength(1);
      expect(result.albums[0].inCollection).toBe(true);
      expect(result.albums[0].collectionReleaseId).toBe(777);
    });

    it('should merge history album versions that are mapped to the same album', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'the go-betweens|before hollywood': {
            lastPlayed: now - 100,
            playCount: 41,
            plays: Array.from({ length: 41 }, () => ({
              timestamp: now - 100,
              track: 'Cattle and Cane',
            })),
          },
          'the go-betweens|before hollywood (2 of 2)': {
            lastPlayed: now,
            playCount: 2,
            plays: Array.from({ length: 2 }, () => ({
              timestamp: now,
              track: 'Cattle and Cane',
            })),
          },
          'the go-betweens|before hollywood (1 of 2)': {
            lastPlayed: now - 50,
            playCount: 2,
            plays: Array.from({ length: 2 }, () => ({
              timestamp: now - 50,
              track: 'A Bad Debt Follows You',
            })),
          },
          'the go-betweens|spring hill fair': {
            lastPlayed: now,
            playCount: 3,
            plays: Array.from({ length: 3 }, () => ({ timestamp: now })),
          },
        })
      );

      const collection = [
        createMockCollectionItem({
          id: 555,
          artist: 'The Go-Betweens',
          title: 'Before Hollywood',
        }),
      ];

      const mappings = [
        {
          historyArtist: 'the go-betweens',
          historyAlbum: 'before hollywood (2 of 2)',
          collectionId: 0,
          collectionArtist: 'The Go-Betweens',
          collectionAlbum: 'Before Hollywood',
          createdAt: Date.now(),
        },
        {
          historyArtist: 'the go-betweens',
          historyAlbum: 'before hollywood (1 of 2)',
          collectionId: 0,
          collectionArtist: 'The Go-Betweens',
          collectionAlbum: 'Before Hollywood',
          createdAt: Date.now(),
        },
      ];
      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue(mappings),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getArtistDetail(
        'The Go-Betweens',
        'month',
        collection
      );

      // Assert
      expect(result.albums).toHaveLength(2);
      expect(result.albums[0].album).toBe('Before Hollywood');
      expect(result.albums[0].playCount).toBe(45);
      expect(result.albums[0].lastPlayed).toBe(now);
      expect(result.albums[0].inCollection).toBe(true);
      expect(result.albums[0].collectionReleaseId).toBe(555);
      expect(result.topTracks[0]).toMatchObject({
        track: 'Cattle and Cane',
        album: 'Before Hollywood',
        playCount: 43,
      });
    });

    it('should merge history albums mapped to another history album (unlinked)', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const liveAlbum =
        'that striped sunlight sound (live at the tivoli, brisbane)';

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'the go-betweens|that striped sunlight sound': {
            lastPlayed: now - 100,
            playCount: 7,
            plays: Array.from({ length: 7 }, () => ({
              timestamp: now - 100,
            })),
          },
          [`the go-betweens|${liveAlbum}`]: {
            lastPlayed: now,
            playCount: 11,
            plays: Array.from({ length: 11 }, () => ({ timestamp: now })),
          },
        })
      );

      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'the go-betweens',
            historyAlbum: liveAlbum,
            collectionId: 0,
            collectionArtist: 'the go-betweens',
            collectionAlbum: 'that striped sunlight sound',
            createdAt: Date.now(),
          },
        ]),
      } as unknown as MappingService);

      // Act
      const result = await statsService.getArtistDetail(
        'The Go-Betweens',
        'month',
        []
      );

      // Assert
      expect(result.albums).toHaveLength(1);
      expect(result.albums[0]).toMatchObject({
        album: 'That Striped Sunlight Sound',
        playCount: 18,
        lastPlayed: now,
        inCollection: false,
      });
      expect(result.albums[0].historyEntries).toEqual(
        expect.arrayContaining([
          { artist: 'the go-betweens', album: 'that striped sunlight sound' },
          { artist: 'the go-betweens', album: liveAlbum },
        ])
      );
    });
  });

  describe('History lists (play identity)', () => {
    const now = Math.floor(Date.now() / 1000);
    const dogProblems = createMockCollectionItem({
      id: 5403896,
      artist: 'The Format (2)',
      title: 'Dog Problems',
    });
    const query = {
      page: 1,
      perPage: 50,
      sortBy: 'playCount',
      sortOrder: 'desc',
    } as const;

    beforeEach(() => {
      statsService.setMappingService({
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
      } as unknown as MappingService);
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'the format|dog problems': {
            lastPlayed: now - 100,
            playCount: 3,
            plays: [
              { timestamp: now - 100, track: 'Time Bomb' },
              { timestamp: now - 101, track: 'Time Bomb' },
              { timestamp: now - 102, track: 'Pick Me Up' },
            ],
          },
          'the format|dog problems (bonus track version)': {
            lastPlayed: now,
            playCount: 2,
            plays: [
              { timestamp: now, track: 'Time Bomb' },
              { timestamp: now - 1 },
            ],
          },
          'the format|interventions + lullabies': {
            lastPlayed: now - 500,
            playCount: 1,
            plays: [{ timestamp: now - 500, track: 'The First Single' }],
          },
        },
        unresolved: {
          'the format': {
            lastPlayed: now - 900,
            playCount: 1,
            plays: [{ timestamp: now - 900, track: 'Time Bomb' }],
          },
        },
        totalScrobbles: 7,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
    });

    it('tracks: one row per track on an album, owned record attached', async () => {
      const result = await statsService.getHistoryTracks(query, [dogProblems]);

      expect(
        result.items.map(t => [
          t.track,
          t.album,
          t.playCount,
          !!t.collectionItem,
        ])
      ).toEqual([
        ['Time Bomb', 'Dog Problems', 3, true],
        ['Pick Me Up', 'Dog Problems', 1, true],
        ['The First Single', 'interventions + lullabies', 1, false],
        ['Time Bomb', 'Unknown album', 1, false],
      ]);
      expect(result.items[3].albumUnknown).toBe(true);
      expect(result.total).toBe(4);
      expect(result.maxPlayCount).toBe(3);
    });

    it('albums: versions joined by a mapping are one album', async () => {
      const result = await statsService.getHistoryAlbums(query, [dogProblems]);

      expect(
        result.items.map(a => [a.album, a.playCount, a.collectionItem?.id])
      ).toEqual([
        ['Dog Problems', 5, 5403896],
        ['interventions + lullabies', 1, undefined],
      ]);
    });

    it('artists: albums counted once per merged album, owned records counted', async () => {
      const result = await statsService.getHistoryArtists(query, [dogProblems]);

      expect(result.items).toEqual([
        expect.objectContaining({
          playCount: 7,
          albumCount: 2,
          ownedCount: 1,
        }),
      ]);
    });

    it('a collection refresh that changes a record takes effect', async () => {
      const first = await statsService.getHistoryAlbums(query, [dogProblems]);
      expect(first.items[0].collectionItem?.release.cover_image).toBe(
        dogProblems.release.cover_image
      );

      const refreshed = {
        ...dogProblems,
        release: { ...dogProblems.release, cover_image: 'https://new.jpg' },
      };
      const second = await statsService.getHistoryAlbums(query, [refreshed]);

      expect(second.items[0].collectionItem?.release.cover_image).toBe(
        'https://new.jpg'
      );
    });

    it('Forgotten Favorites keeps ownership found through a cross-artist merge', async () => {
      const owned = createMockCollectionItem({
        id: 9,
        artist: 'B',
        title: 'New',
      });
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'a',
            historyAlbum: 'old',
            collectionArtist: 'B',
            collectionAlbum: 'New',
            collectionId: 0,
            createdAt: 1,
          },
        ]),
      } as unknown as MappingService);
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'a|old': {
            lastPlayed: now - 1000,
            playCount: 1,
            plays: [{ timestamp: now - 1000, track: 'Song' }],
          },
        },
        totalScrobbles: 1,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });

      const history = await statsService.getHistoryTracks(query, [owned]);
      const forgotten = await statsService.getForgottenFavorites(0, 1, 100, [
        owned,
      ]);

      expect(history.items[0].collectionItem?.id).toBe(9);
      expect(forgotten.tracks[0].collectionItem?.id).toBe(9);
    });

    it('a mapping change takes effect on the next request', async () => {
      const before = await statsService.getHistoryAlbums(query, []);
      expect(before.items).toHaveLength(2);

      // Drop the mapping: the bonus-track version is its own album again
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      } as unknown as MappingService);
      const after = await statsService.getHistoryAlbums(query, []);

      expect(after.items).toHaveLength(3);
    });

    it('Forgotten Favorites rows carry the owned record', async () => {
      const result = await statsService.getForgottenFavorites(0, 1, 100, [
        dogProblems,
      ]);

      const timeBomb = result.tracks.find(
        t => t.track === 'Time Bomb' && t.album === 'Dog Problems'
      );
      expect(timeBomb?.collectionItem?.id).toBe(5403896);
      expect(
        result.tracks.find(t => t.track === 'The First Single')?.collectionItem
      ).toBeUndefined();
    });

    it('search and sort work on the merged rows', async () => {
      const result = await statsService.getHistoryTracks(
        { ...query, sortBy: 'track', sortOrder: 'asc', search: 'time' },
        []
      );

      expect(result.items.map(t => [t.track, t.album])).toEqual([
        ['Time Bomb', 'Dog Problems'],
        ['Time Bomb', 'Unknown album'],
      ]);
    });
  });

  describe('a track mapping that moves plays to another album', () => {
    const now = Math.floor(Date.now() / 1000);
    // Two plays of a demo on a b-sides album, mapped to the album track
    const moved: TrackMapping = {
      historyArtist: 'the format',
      historyAlbum: 'b-sides',
      historyTrack: 'Time Bomb (Demo)',
      cacheArtist: 'the format',
      cacheAlbum: 'dog problems',
      cacheTrack: 'Time Bomb',
      createdAt: 1,
    };

    beforeEach(() => {
      const { TrackMappingService: RealTrackMappingService } =
        jest.requireActual<
          typeof import('../../src/backend/services/trackMappingService')
        >('../../src/backend/services/trackMappingService');
      statsService.setTrackMappingService(
        new RealTrackMappingService({
          readJSON: jest
            .fn()
            .mockResolvedValue({ schemaVersion: 1, mappings: [moved] }),
          writeJSONWithBackup: jest.fn().mockResolvedValue(undefined),
        } as unknown as FileStorage)
      );
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'the format|b-sides': {
            lastPlayed: now,
            playCount: 2,
            plays: [
              { timestamp: now, track: 'Time Bomb (Demo)' },
              { timestamp: now - 1, track: 'Time Bomb (Demo)' },
            ],
          },
          'the format|dog problems': {
            lastPlayed: now - 10,
            playCount: 3,
            plays: [
              { timestamp: now - 10, track: 'Time Bomb' },
              { timestamp: now - 11, track: 'Time Bomb' },
              { timestamp: now - 12, track: 'Time Bomb' },
            ],
          },
        },
        totalScrobbles: 5,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
    });

    it('artist page counts them on the album they moved to', async () => {
      const result = await statsService.getArtistDetail(
        'The Format',
        'month',
        []
      );

      expect(
        result.topTracks.map(t => [t.track, t.album, t.playCount])
      ).toEqual([['Time Bomb', 'Dog Problems', 5]]);
    });

    it('track page counts them when opened from the album they moved to', async () => {
      const result = await statsService.getTrackDetail(
        'The Format',
        'Time Bomb',
        'Dog Problems'
      );

      expect(result.totalPlayCount).toBe(5);
      expect(result.appearsOn.map(a => [a.album, a.playCount])).toEqual([
        ['Dog Problems', 5],
      ]);
    });

    it('track page no longer counts them on the album they left', async () => {
      const result = await statsService.getTrackDetail(
        'The Format',
        'Time Bomb (Demo)',
        'B-Sides'
      );

      expect(result.totalPlayCount).toBe(0);
    });

    it("track page doesn't count a moved song as another song on that album", async () => {
      // The demo plays moved to Dog Problems count as Time Bomb there, so
      // asking for "Time Bomb (Demo)" on Dog Problems finds none
      const result = await statsService.getTrackDetail(
        'The Format',
        'Time Bomb (Demo)',
        'Dog Problems'
      );

      expect(result.totalPlayCount).toBe(0);
    });

    it('top tracks agree with the artist page', async () => {
      const top = await statsService.getTopTracks('all', 10);

      expect(top.map(t => [t.track, t.album, t.playCount])).toEqual([
        ['Time Bomb', 'Dog Problems', 5],
      ]);
    });
  });

  describe('track spellings and track mappings', () => {
    const now = Math.floor(Date.now() / 1000);
    const plays = (track: string, count: number, offset = 0) =>
      Array.from({ length: count }, (_, i) => ({
        timestamp: now - offset - i,
        track,
      }));
    const profEntry = {
      lastPlayed: now,
      playCount: 9,
      plays: [
        ...plays('Jewelry Duty (with T-Pain)', 4),
        ...plays('Jewelry Duty feat. T-Pain', 1, 10),
        ...plays('Dirty Work', 3, 20),
        ...plays('Dirt Work', 1, 30),
      ],
    };

    /** A real TrackMappingService over the given mappings */
    const useTrackMappings = (mappings: TrackMapping[]) => {
      const { TrackMappingService: RealTrackMappingService } =
        jest.requireActual<
          typeof import('../../src/backend/services/trackMappingService')
        >('../../src/backend/services/trackMappingService');
      const storage = {
        readJSON: jest.fn().mockResolvedValue({ schemaVersion: 1, mappings }),
        writeJSONWithBackup: jest.fn().mockResolvedValue(undefined),
      } as unknown as FileStorage;
      statsService.setTrackMappingService(new RealTrackMappingService(storage));
    };
    const dirtWork: TrackMapping = {
      historyArtist: 'prof',
      historyAlbum: 'good time boy',
      historyTrack: 'Dirt Work',
      cacheArtist: 'prof',
      cacheAlbum: 'good time boy',
      cacheTrack: 'Dirty Work',
      createdAt: 1,
    };

    beforeEach(() => {
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: { 'prof|good time boy': profEntry },
        totalScrobbles: 9,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
        entry: profEntry,
        matchType: 'exact',
        matchedKeys: ['prof|good time boy'],
      });
    });

    it('album detail merges spellings, names rows by the most-played one and lists what was scrobbled', async () => {
      const result = await statsService.getAlbumDetail('Prof', 'Good Time Boy');

      expect(result.tracks).toEqual([
        expect.objectContaining({
          track: 'Jewelry Duty (with T-Pain)',
          playCount: 5,
          spellings: [
            'Jewelry Duty (with T-Pain)',
            'Jewelry Duty feat. T-Pain',
          ],
        }),
        expect.objectContaining({ track: 'Dirty Work', playCount: 3 }),
        expect.objectContaining({ track: 'Dirt Work', playCount: 1 }),
      ]);
      expect(result.trackMappingAlbum).toEqual({
        artist: 'Prof',
        album: 'Good Time Boy',
      });
    });

    it('album detail applies track mappings and lists them', async () => {
      useTrackMappings([dirtWork]);

      const result = await statsService.getAlbumDetail('Prof', 'Good Time Boy');

      expect(result.tracks.map(t => [t.track, t.playCount])).toEqual([
        ['Jewelry Duty (with T-Pain)', 5],
        ['Dirty Work', 4],
      ]);
      expect(result.tracks[1].spellings).toEqual(['Dirty Work', 'Dirt Work']);
      expect(result.mappings.mergedTracks).toEqual([
        {
          historyArtist: 'prof',
          historyAlbum: 'good time boy',
          historyTrack: 'Dirt Work',
          cacheTrack: 'Dirty Work',
        },
      ]);
    });

    it('top tracks merge spellings and apply track mappings', async () => {
      useTrackMappings([dirtWork]);

      const top = await statsService.getTopTracks('all', 10);

      expect(top.map(t => [t.track, t.playCount])).toEqual([
        ['Jewelry Duty (with T-Pain)', 5],
        ['Dirty Work', 4],
      ]);
    });

    it('artist detail top tracks merge spellings and apply track mappings', async () => {
      useTrackMappings([dirtWork]);

      const detail = await statsService.getArtistDetail('Prof', 'month', []);

      expect(detail.topTracks.map(t => [t.track, t.playCount])).toEqual([
        ['Jewelry Duty (with T-Pain)', 5],
        ['Dirty Work', 4],
      ]);
    });

    it('top tracks merge plays recorded under artist aliases', async () => {
      // "Homeboy Sandman, SonnyJim" is mapped to "Homeboy Sandman"
      const resolveArtist = (name: string) =>
        name.toLowerCase() === 'homeboy sandman, sonnyjim'
          ? 'homeboy sandman'
          : name.toLowerCase();
      statsService.setArtistNameResolver({
        resolveArtist,
        resolveArtistMulti: (name: string) => [resolveArtist(name)],
        areSameArtist: (a: string, b: string) =>
          resolveArtist(a) === resolveArtist(b),
        getDisplayName: (name: string) =>
          resolveArtist(name) === 'homeboy sandman' ? 'Homeboy Sandman' : name,
        getFingerprint: () => 'test',
      } as unknown as ArtistNameResolver);
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'homeboy sandman|soli deo gloria': {
            lastPlayed: now,
            playCount: 4,
            plays: [...plays('Do You Love Me', 3), ...plays('Books', 1, 10)],
          },
          'homeboy sandman, sonnyjim|soli deo gloria': {
            lastPlayed: now,
            playCount: 4,
            plays: plays('Do You Love Me?', 4, 20),
          },
        },
        totalScrobbles: 8,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });

      const top = await statsService.getTopTracks('all', 10);
      const detail = await statsService.getArtistDetail(
        'Homeboy Sandman',
        'month',
        []
      );

      // A merged row is named by its most-played artist spelling
      expect(top.map(t => [t.artist, t.track, t.playCount])).toEqual([
        ['Homeboy Sandman, Sonnyjim', 'Do You Love Me?', 7],
        ['Homeboy Sandman', 'Books', 1],
      ]);
      expect(detail.topTracks.map(t => [t.track, t.playCount])).toEqual([
        ['Do You Love Me?', 7],
        ['Books', 1],
      ]);
    });

    it('track detail counts every spelling of the track', async () => {
      useTrackMappings([dirtWork]);

      const featured = await statsService.getTrackDetail(
        'Prof',
        'Jewelry Duty feat. T-Pain'
      );
      const typo = await statsService.getTrackDetail(
        'Prof',
        'Dirty Work',
        'Good Time Boy'
      );

      expect(featured.totalPlayCount).toBe(5);
      expect(typo.totalPlayCount).toBe(4);
    });

    describe('with an album mapping (old album merged into new album)', () => {
      const oldEntry = {
        lastPlayed: now,
        playCount: 2,
        plays: [
          { timestamp: now, track: 'Dirty Work' },
          { timestamp: now - 1, track: 'Dirt Work' },
        ],
      };
      const newEntry = {
        lastPlayed: now - 5,
        playCount: 1,
        plays: [{ timestamp: now - 5, track: 'Kia Boy' }],
      };

      beforeEach(() => {
        mockHistoryStorage.getIndex.mockResolvedValue({
          albums: {
            'prof|old album': oldEntry,
            'prof|new album': newEntry,
          },
          totalScrobbles: 3,
          lastSyncTimestamp: now,
          oldestScrobbleDate: 0,
        });
        mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
          entry: newEntry,
          matchType: 'exact',
          matchedKeys: ['prof|new album'],
        });
        statsService.setMappingService({
          getAllAlbumMappings: jest.fn().mockResolvedValue([
            {
              historyArtist: 'prof',
              historyAlbum: 'old album',
              collectionArtist: 'prof',
              collectionAlbum: 'new album',
              collectionId: 0,
              createdAt: 1,
            },
          ]),
          getAlbumMapping: jest.fn().mockResolvedValue(null),
        } as unknown as MappingService);
      });

      it('top tracks keep a merge saved on the new album with the other plays of the old one, under the album they merge into', async () => {
        useTrackMappings([
          { ...dirtWork, historyAlbum: 'new album', cacheAlbum: 'new album' },
        ]);

        const top = await statsService.getTopTracks('all', 10);

        expect(top.map(t => [t.track, t.album, t.playCount])).toEqual([
          ['Dirty Work', 'New Album', 2],
          ['Kia Boy', 'New Album', 1],
        ]);
      });

      it('album detail finds a merge saved under the old album', async () => {
        useTrackMappings([
          { ...dirtWork, historyAlbum: 'old album', cacheAlbum: 'old album' },
        ]);

        const result = await statsService.getAlbumDetail('Prof', 'New Album');

        expect(result.tracks.map(t => [t.track, t.playCount])).toEqual([
          ['Dirty Work', 2],
          ['Kia Boy', 1],
        ]);
        expect(result.mappings.mergedTracks).toEqual([
          expect.objectContaining({
            historyAlbum: 'old album',
            historyTrack: 'Dirt Work',
          }),
        ]);
      });
    });

    it('forgotten favorites merge spellings', async () => {
      const old = now - 200 * 24 * 60 * 60;
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'prof|good time boy': {
            lastPlayed: old,
            playCount: 10,
            plays: [
              ...Array.from({ length: 6 }, () => ({
                timestamp: old,
                track: 'Brrrr (with E-40)',
              })),
              ...Array.from({ length: 4 }, () => ({
                timestamp: old,
                track: 'Brrrr feat. E-40',
              })),
            ],
          },
        },
        totalScrobbles: 10,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });

      const result = await statsService.getForgottenFavorites(90, 10, 100);

      expect(result.tracks).toEqual([
        expect.objectContaining({
          track: 'Brrrr (with E-40)',
          allTimePlayCount: 10,
        }),
      ]);
    });
  });

  describe('getAlbumDetail merged versions', () => {
    it('should include plays from history albums mapped into it and list them', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const studioEntry = {
        lastPlayed: now - 100,
        playCount: 2,
        plays: [
          { timestamp: now - 200, track: 'Cattle and Cane' },
          { timestamp: now - 100, track: 'Cattle and Cane' },
        ],
      };
      const liveEntry = {
        lastPlayed: now,
        playCount: 1,
        plays: [{ timestamp: now, track: 'Cattle and Cane' }],
      };
      mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
        entry: studioEntry,
        matchType: 'exact',
        matchedKeys: ['the go-betweens|that striped sunlight sound'],
      });
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'the go-betweens|that striped sunlight sound': studioEntry,
          'the go-betweens|that striped sunlight sound (live)': liveEntry,
        },
        totalScrobbles: 3,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      const merged = {
        historyArtist: 'the go-betweens',
        historyAlbum: 'that striped sunlight sound (live)',
        collectionArtist: 'the go-betweens',
        collectionAlbum: 'that striped sunlight sound',
      };
      statsService.setMappingService({
        getAllAlbumMappings: jest
          .fn()
          .mockResolvedValue([
            { ...merged, collectionId: 0, createdAt: Date.now() },
          ]),
        getAlbumMapping: jest.fn().mockResolvedValue(null),
      } as unknown as MappingService);

      // Act
      const result = await statsService.getAlbumDetail(
        'The Go-Betweens',
        'That Striped Sunlight Sound'
      );

      // Assert
      expect(result.playCount).toBe(3);
      expect(result.lastPlayed).toBe(now);
      expect(result.tracks[0]).toMatchObject({
        track: 'Cattle and Cane',
        playCount: 3,
      });
      expect(result.arc.reduce((sum, b) => sum + b.playCount, 0)).toBe(3);
      expect(result.mappings.mergedVersions).toEqual([
        { ...merged, collectionLinked: false },
      ]);
    });

    it('should show the canonical album when opened through a merged version', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const studio = {
        lastPlayed: now - 100,
        playCount: 2,
        plays: [
          { timestamp: now - 200, track: 'One' },
          { timestamp: now - 100, track: 'One' },
        ],
      };
      const live = {
        lastPlayed: now,
        playCount: 3,
        plays: [
          { timestamp: now, track: 'One' },
          { timestamp: now, track: 'Two' },
          { timestamp: now, track: 'Two' },
        ],
      };
      mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
        entry: studio,
        matchType: 'exact',
        matchedKeys: ['artist|studio'],
      });
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: { 'artist|studio': studio, 'artist|studio (live)': live },
        totalScrobbles: 5,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      const mapping = {
        historyArtist: 'artist',
        historyAlbum: 'studio (live)',
        collectionId: 0,
        collectionArtist: 'artist',
        collectionAlbum: 'studio',
        createdAt: Date.now(),
      };
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([mapping]),
        getAlbumMapping: jest.fn().mockResolvedValue(mapping),
      } as unknown as MappingService);

      // Act
      const result = await statsService.getAlbumDetail(
        'Artist',
        'Studio (Live)'
      );

      // Assert
      expect(result.album).toBe('Studio');
      expect(result.playCount).toBe(5);
      expect(result.mappings.albumMapping?.collectionLinked).toBe(false);
    });

    it('should include a same-title version mapped from another artist spelling', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);
      const target = {
        lastPlayed: now,
        playCount: 2,
        plays: [{ timestamp: now }, { timestamp: now }],
      };
      const aliasEntry = {
        lastPlayed: now,
        playCount: 3,
        plays: [{ timestamp: now }, { timestamp: now }, { timestamp: now }],
      };
      mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
        entry: target,
        matchType: 'exact',
        matchedKeys: ['artist|x'],
      });
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: { 'artist|x': target, 'artistalias|x': aliasEntry },
        totalScrobbles: 5,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'artistalias',
            historyAlbum: 'x',
            collectionId: 0,
            collectionArtist: 'artist',
            collectionAlbum: 'x',
            createdAt: Date.now(),
          },
        ]),
        getAlbumMapping: jest.fn().mockResolvedValue(null),
      } as unknown as MappingService);

      // Act
      const result = await statsService.getAlbumDetail('artist', 'x');

      // Assert
      expect(result.playCount).toBe(5);
      expect(result.mappings.mergedVersions).toHaveLength(1);
    });
  });

  describe('getAlbumDetail for a record never played', () => {
    const now = Math.floor(Date.now() / 1000);
    const history = () =>
      createMockIndex({
        'luna|penthouse': {
          lastPlayed: now,
          playCount: 1,
          plays: [{ timestamp: now }],
        },
      });
    const days = createMockCollectionItem({
      id: 77,
      artist: 'Luna (5)',
      title: 'The Days Of Our Nights',
      coverImage: 'https://example.com/days.jpg',
    });

    it('opens an owned record with no plays', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(history());

      const result = await statsService.getAlbumDetail(
        'Luna',
        'The Days Of Our Nights',
        [days]
      );

      expect(result.playCount).toBe(0);
      expect(result.firstPlayed).toBeNull();
      expect(result.lastPlayed).toBeNull();
      expect(result.tracks).toEqual([]);
      expect(result.inCollection).toBe(true);
      expect(result.collectionReleaseId).toBe(77);
    });

    it('is still not found when neither played nor owned', async () => {
      mockHistoryStorage.getIndex.mockResolvedValue(history());

      await expect(
        statsService.getAlbumDetail('Luna', 'Bewitched', [days])
      ).rejects.toThrow('ALBUM_NOT_FOUND');
    });
  });

  describe('getAlbumDetail lists every record you own of the album', () => {
    const now = Math.floor(Date.now() / 1000);
    const pressing = (id: number, artist = 'Luna') =>
      createMockCollectionItem({
        id,
        artist,
        title: 'Penthouse',
        coverImage: `https://example.com/${id}.jpg`,
      });

    beforeEach(() => {
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'luna|penthouse': {
            lastPlayed: now,
            playCount: 3,
            plays: [{ timestamp: now }, { timestamp: now }, { timestamp: now }],
          },
        })
      );
    });

    it('returns each pressing once, with what tells them apart', async () => {
      const first = pressing(1);
      const second = pressing(2, 'Luna (5)');
      const other = createMockCollectionItem({
        id: 3,
        artist: 'Luna',
        title: 'Bewitched',
      });

      const result = await statsService.getAlbumDetail('Luna', 'Penthouse', [
        first,
        second,
        { ...first },
        other,
      ]);

      expect(result.records).toEqual([
        {
          releaseId: 1,
          artist: 'Luna',
          title: 'Penthouse',
          year: 2021,
          format: ['Vinyl', 'LP'],
          label: ['Test Label'],
          coverUrl: 'https://example.com/1.jpg',
        },
        expect.objectContaining({ releaseId: 2, artist: 'Luna (5)' }),
      ]);
      // Plays belong to the album, never to a copy
      expect(result.playCount).toBe(3);
      expect(result.collectionReleaseId).toBe(1);
    });

    it("shows a record's details as they are now, after a collection refresh", async () => {
      const before = pressing(1);
      await statsService.getAlbumDetail('Luna', 'Penthouse', [before]);

      const refreshed = {
        ...before,
        release: { ...before.release, year: 1995, label: ['Elektra'] },
      };
      const result = await statsService.getAlbumDetail('Luna', 'Penthouse', [
        refreshed,
      ]);

      expect(result.records[0]).toMatchObject({
        year: 1995,
        label: ['Elektra'],
      });
    });

    it('is empty for an album you do not own', async () => {
      const result = await statsService.getAlbumDetail('Luna', 'Penthouse', [
        createMockCollectionItem({ id: 3, artist: 'Luna', title: 'Bewitched' }),
      ]);

      expect(result.records).toEqual([]);
      expect(result.inCollection).toBe(false);
    });
  });

  describe('getTrackDetail mapping service integration', () => {
    // Helper to create a mock index with track info
    const createMockIndexWithTracks = (
      albums: Record<
        string,
        {
          lastPlayed: number;
          playCount: number;
          plays: { timestamp: number; track?: string }[];
        }
      >
    ): ScrobbleHistoryIndex => ({
      albums,
      totalScrobbles: Object.values(albums).reduce(
        (sum, a) => sum + a.playCount,
        0
      ),
      lastSyncTimestamp: Math.floor(Date.now() / 1000),
      oldestScrobbleDate: 0,
    });

    it('should use mapping service to set inCollection on appearsOn albums', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'hail mary mallon|bestiary (bonus track version)': {
            lastPlayed: now,
            playCount: 5,
            plays: Array.from({ length: 5 }, () => ({
              timestamp: now,
              track: 'Whales',
            })),
          },
        })
      );

      const collection = [
        createMockCollectionItem({
          id: 888,
          artist: 'Hail Mary Mallon',
          title: 'Bestiary',
          coverImage: 'https://example.com/bestiary-cover.jpg',
        }),
      ];

      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue([
          {
            historyArtist: 'hail mary mallon',
            historyAlbum: 'bestiary (bonus track version)',
            collectionId: 888,
            collectionArtist: 'Hail Mary Mallon',
            collectionAlbum: 'Bestiary',
            createdAt: Date.now(),
          },
        ]),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getTrackDetail(
        'Hail Mary Mallon',
        'Whales',
        undefined,
        'month',
        collection
      );

      // Assert
      expect(mockMappingService.getAllAlbumMappings).toHaveBeenCalled();
      expect(result.appearsOn).toHaveLength(1);
      expect(result.appearsOn[0].inCollection).toBe(true);
      expect(result.appearsOn[0].collectionReleaseId).toBe(888);
      expect(result.appearsOn[0].coverUrl).toBe(
        'https://example.com/bestiary-cover.jpg'
      );
    });

    it('should fall back to fuzzy matching when mapping returns null', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 8,
            plays: Array.from({ length: 8 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
        })
      );

      const collection = [
        createMockCollectionItem({
          id: 111,
          artist: 'Radiohead',
          title: 'OK Computer',
        }),
      ];

      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getTrackDetail(
        'Radiohead',
        'Paranoid Android',
        undefined,
        'month',
        collection
      );

      // Assert
      expect(mockMappingService.getAllAlbumMappings).toHaveBeenCalled();
      expect(result.appearsOn).toHaveLength(1);
      expect(result.appearsOn[0].inCollection).toBe(true);
    });

    it('should use fuzzy matching only when mapping service is not set', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 12,
            plays: Array.from({ length: 12 }, () => ({
              timestamp: now,
              track: 'Karma Police',
            })),
          },
        })
      );

      const collection = [
        createMockCollectionItem({
          id: 222,
          artist: 'Radiohead',
          title: 'OK Computer',
        }),
      ];

      // Do NOT set mapping service

      // Act
      const result = await statsService.getTrackDetail(
        'Radiohead',
        'Karma Police',
        undefined,
        'month',
        collection
      );

      // Assert
      expect(result.appearsOn).toHaveLength(1);
      expect(result.appearsOn[0].inCollection).toBe(true);
    });

    it('should correctly mark inCollection for multiple appearsOn albums with mapping', async () => {
      // Arrange
      const now = Math.floor(Date.now() / 1000);

      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndexWithTracks({
          'radiohead|ok computer': {
            lastPlayed: now,
            playCount: 10,
            plays: Array.from({ length: 10 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
          'radiohead|live at glastonbury': {
            lastPlayed: now,
            playCount: 3,
            plays: Array.from({ length: 3 }, () => ({
              timestamp: now,
              track: 'Paranoid Android',
            })),
          },
        })
      );

      // Only OK Computer is in the collection
      const collection = [
        createMockCollectionItem({
          id: 333,
          artist: 'Radiohead',
          title: 'OK Computer',
        }),
      ];

      const mockMappingService = {
        getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      } as unknown as MappingService;

      statsService.setMappingService(mockMappingService);

      // Act
      const result = await statsService.getTrackDetail(
        'Radiohead',
        'Paranoid Android',
        undefined,
        'month',
        collection
      );

      // Assert
      expect(result.appearsOn).toHaveLength(2);
      const okComputer = result.appearsOn.find(a => a.album === 'Ok Computer');
      const live = result.appearsOn.find(
        a => a.album === 'Live at Glastonbury'
      );
      expect(okComputer?.inCollection).toBe(true);
      expect(live?.inCollection).toBe(false);
    });
  });

  describe('merged album versions (album mappings)', () => {
    const now = Math.floor(Date.now() / 1000);
    const plays = (count: number, track?: string) =>
      Array.from({ length: count }, () => ({ timestamp: now, track }));
    const unlinked = {
      historyArtist: 'the go-betweens',
      historyAlbum: 'tallulah (live)',
      collectionId: 0,
      collectionArtist: 'the go-betweens',
      collectionAlbum: 'tallulah',
      createdAt: 0,
    };
    const linked = {
      historyArtist: 'the go-betweens',
      historyAlbum: 'tallulah (remastered)',
      collectionId: 55,
      collectionArtist: 'The Go-Betweens',
      collectionAlbum: 'Tallulah',
      createdAt: 0,
    };
    const useMappings = (mappings: unknown[]) =>
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue(mappings),
        getAlbumMapping: jest.fn().mockResolvedValue(null),
      } as unknown as MappingService);

    it('getTopAlbums counts mapped versions as one album', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'the go-betweens|tallulah': {
            lastPlayed: now,
            playCount: 3,
            plays: plays(3),
          },
          'the go-betweens|tallulah (live)': {
            lastPlayed: now,
            playCount: 4,
            plays: plays(4),
          },
          'radiohead|kid a': { lastPlayed: now, playCount: 5, plays: plays(5) },
        })
      );
      useMappings([unlinked]);

      // Act
      const topAlbums = await statsService.getTopAlbums('days30', 10);

      // Assert
      expect(topAlbums).toHaveLength(2);
      expect(topAlbums[0]).toMatchObject({
        album: 'Tallulah',
        playCount: 7,
      });
    });

    it('getTopAlbums groups spellings the artist resolver treats as one artist', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'the afghan whigs|1965': {
            lastPlayed: now,
            playCount: 4,
            plays: plays(4),
          },
          'afghan whigs|1965': {
            lastPlayed: now,
            playCount: 1,
            plays: plays(1),
          },
        })
      );
      useMappings([]);
      statsService.setArtistNameResolver({
        resolveArtist: (name: string) =>
          name.toLowerCase() === 'afghan whigs'
            ? 'the afghan whigs'
            : name.toLowerCase(),
      } as unknown as ArtistNameResolver);

      // Act
      const topAlbums = await statsService.getTopAlbums('days30', 10);

      // Assert
      expect(topAlbums).toHaveLength(1);
      expect(topAlbums[0]).toMatchObject({ playCount: 5 });
    });

    it('getTopAlbums uses a linked mapping to mark the album as owned', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'the go-betweens|tallulah (remastered)': {
            lastPlayed: now,
            playCount: 2,
            plays: plays(2),
          },
        })
      );
      useMappings([linked]);
      const collection = [
        createMockCollectionItem({
          id: 55,
          artist: 'The Go-Betweens',
          title: 'Tallulah',
          coverImage: 'https://example.com/tallulah.jpg',
        }),
      ];

      // Act
      const topAlbums = await statsService.getTopAlbums(
        'days30',
        10,
        undefined,
        undefined,
        collection
      );

      // Assert
      expect(topAlbums[0]).toMatchObject({
        album: 'Tallulah',
        inCollection: true,
        collectionReleaseId: 55,
        coverUrl: 'https://example.com/tallulah.jpg',
      });
    });

    it('getHeavyRotation sums the collection title and its linked versions', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue(
        createMockIndex({
          'the go-betweens|tallulah': entryAt(now, now, now),
          'the go-betweens|tallulah (remastered)': entryAt(now, now),
        })
      );
      useMappings([linked]);
      const collection = [
        createMockCollectionItem({
          id: 55,
          artist: 'The Go-Betweens',
          title: 'Tallulah',
        }),
      ];

      // Act
      const heavy = await statsService.getHeavyRotation(collection);

      // Assert
      expect(heavy).toHaveLength(1);
      expect(heavy[0].playCount).toBe(5);
    });

    it('getTrackDetail lists mapped versions as one appearance', async () => {
      // Arrange
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'the go-betweens|tallulah': {
            lastPlayed: now,
            playCount: 2,
            plays: plays(2, 'Right Here'),
          },
          'the go-betweens|tallulah (live)': {
            lastPlayed: now,
            playCount: 1,
            plays: plays(1, 'Right Here'),
          },
        },
        totalScrobbles: 3,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      useMappings([unlinked]);

      // Act
      const all = await statsService.getTrackDetail(
        'The Go-Betweens',
        'Right Here'
      );
      const filteredByVersion = await statsService.getTrackDetail(
        'The Go-Betweens',
        'Right Here',
        'Tallulah (Live)'
      );

      // Assert
      expect(all.appearsOn).toHaveLength(1);
      expect(all.appearsOn[0]).toMatchObject({
        album: 'Tallulah',
        playCount: 3,
      });
      expect(filteredByVersion.totalPlayCount).toBe(3);
    });

    it('getAlbumDetail opened via a version mapped to another artist shows the target', async () => {
      // Arrange - unlinked "a|old" merged into "b|new"
      const oldEntry = { lastPlayed: now, playCount: 2, plays: plays(2) };
      const newEntry = { lastPlayed: now, playCount: 3, plays: plays(3) };
      const mapping = {
        historyArtist: 'a',
        historyAlbum: 'old',
        collectionId: 0,
        collectionArtist: 'b',
        collectionAlbum: 'new',
        createdAt: 0,
      };
      mockHistoryStorage.getAlbumHistoryFuzzy.mockImplementation(
        async (artist: string, album: string) =>
          artist === 'b' && album === 'new'
            ? { entry: newEntry, matchType: 'exact', matchedKeys: ['b|new'] }
            : { entry: null, matchType: 'none' }
      );
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: { 'a|old': oldEntry, 'b|new': newEntry },
        totalScrobbles: 5,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([mapping]),
        getAlbumMapping: jest.fn().mockResolvedValue(mapping),
      } as unknown as MappingService);

      // Act
      const result = await statsService.getAlbumDetail('a', 'old');

      // Assert
      expect(result.album).toBe('New');
      expect(result.playCount).toBe(5);
    });

    it('getAlbumTracksPlayed resolves a requested version to its merged album', async () => {
      // Arrange - "tallulah (live)" merged into "tallulah"
      mockHistoryStorage.getAlbumHistoryFuzzy.mockImplementation(
        async (_artist: string, album: string) =>
          album === 'tallulah'
            ? {
                entry: {
                  playCount: 1,
                  lastPlayed: now,
                  plays: plays(1, 'Bye Bye'),
                },
                matchType: 'exact',
                matchedKeys: ['the go-betweens|tallulah'],
              }
            : { entry: null, matchType: 'none' }
      );
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'the go-betweens|tallulah': {
            lastPlayed: now,
            playCount: 1,
            plays: plays(1, 'Bye Bye'),
          },
          'the go-betweens|tallulah (live)': {
            lastPlayed: now,
            playCount: 1,
            plays: plays(1, 'Live Track'),
          },
        },
        totalScrobbles: 2,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      statsService.setMappingService({
        getAllAlbumMappings: jest.fn().mockResolvedValue([unlinked]),
        getAlbumMapping: jest.fn().mockResolvedValue(unlinked),
      } as unknown as MappingService);

      // Act
      const tracks = await statsService.getAlbumTracksPlayed(
        'the go-betweens',
        'tallulah (live)'
      );

      // Assert
      expect(tracks.sort()).toEqual(['Bye Bye', 'Live Track']);
    });

    it('getAlbumTracksPlayed includes tracks from mapped versions', async () => {
      // Arrange
      mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
        entry: { playCount: 1, lastPlayed: now, plays: plays(1, 'Bye Bye') },
        matchType: 'exact',
        matchedKeys: ['the go-betweens|tallulah'],
      });
      mockHistoryStorage.getIndex.mockResolvedValue({
        albums: {
          'the go-betweens|tallulah': {
            lastPlayed: now,
            playCount: 1,
            plays: plays(1, 'Bye Bye'),
          },
          'the go-betweens|tallulah (remastered)': {
            lastPlayed: now,
            playCount: 1,
            plays: plays(1, 'Cut It Out'),
          },
        },
        totalScrobbles: 2,
        lastSyncTimestamp: now,
        oldestScrobbleDate: 0,
      });
      useMappings([linked]);

      // Act
      const tracks = await statsService.getAlbumTracksPlayed(
        'The Go-Betweens',
        'Tallulah'
      );

      // Assert
      expect(tracks.sort()).toEqual(['Bye Bye', 'Cut It Out']);
    });
  });
  describe('unresolved (albumless) plays', () => {
    // Monday 2026-06-15, noon local time
    const NOW = new Date(2026, 5, 15, 12, 0, 0);
    const at = (daysAgo: number, hour: number, extraSeconds = 0) =>
      new Date(2026, 5, 15 - daysAgo, hour, 0, 0).getTime() / 1000 +
      extraSeconds;

    const albumPlays = [
      { timestamp: at(0, 9), track: 'Airbag' },
      { timestamp: at(1, 9), track: 'Airbag' },
      { timestamp: at(1, 10), track: 'Lucky' },
    ];
    const radioheadUnresolved = [
      { timestamp: at(0, 10), track: 'Airbag' },
      // The only play on 2026-06-13
      { timestamp: at(2, 9), track: 'Creep' },
    ];
    const bocUnresolved = [
      { timestamp: at(0, 11), track: 'Roygbiv' },
      { timestamp: at(0, 11, 200), track: 'Roygbiv' },
      { timestamp: at(0, 11, 400), track: 'Roygbiv' },
    ];

    const entry = (plays: { timestamp: number; track: string }[]) => ({
      lastPlayed: Math.max(...plays.map(p => p.timestamp)),
      playCount: plays.length,
      plays,
    });

    // 3 album plays + 5 unresolved plays
    const buildIndex = (): ScrobbleHistoryIndex => ({
      albums: { 'radiohead|ok computer': entry(albumPlays) },
      unresolved: {
        radiohead: entry(radioheadUnresolved),
        'boards of canada': entry(bocUnresolved),
      },
      totalScrobbles: 8,
      lastSyncTimestamp: 1700000000000,
      oldestScrobbleDate: 0,
    });

    const withoutUnresolved = (): ScrobbleHistoryIndex => ({
      ...buildIndex(),
      unresolved: {},
      totalScrobbles: 3,
    });

    beforeEach(() => {
      jest.useFakeTimers({ now: NOW });
      mockHistoryStorage.getIndex.mockResolvedValue(buildIndex());
    });

    describe('listening stats include them', () => {
      it('getScrobbleCounts counts unresolved plays', async () => {
        const counts = await statsService.getScrobbleCounts();

        expect(counts).toEqual({
          today: 5,
          thisWeek: 5,
          thisMonth: 8,
          thisYear: 8,
          allTime: 8,
        });
      });

      it('calculateStreaks counts a day with only unresolved plays', async () => {
        const streaks = await statsService.calculateStreaks();
        expect(streaks.currentStreak).toBe(3);

        mockHistoryStorage.getIndex.mockResolvedValue(withoutUnresolved());
        const albumOnly = await statsService.calculateStreaks();
        expect(albumOnly.currentStreak).toBe(2);
      });

      it('getCalendarHeatmap counts unresolved plays per day', async () => {
        const heatmap = await statsService.getCalendarHeatmap(2026);

        expect(heatmap).toEqual([
          { date: '2026-06-13', count: 1 },
          { date: '2026-06-14', count: 2 },
          { date: '2026-06-15', count: 5 },
        ]);
      });

      it('getListeningTimeline counts unresolved plays', async () => {
        const timeline = await statsService.getListeningTimeline('week', 'day');

        expect(timeline).toEqual([
          { date: '2026-06-13', count: 1 },
          { date: '2026-06-14', count: 2 },
          { date: '2026-06-15', count: 5 },
        ]);
      });

      it('getTopArtists counts unresolved plays, including unresolved-only artists', async () => {
        const artists = await statsService.getTopArtists('all', 10);

        expect(artists).toEqual([
          { artist: 'Radiohead', playCount: 5 },
          { artist: 'Boards of Canada', playCount: 3 },
        ]);
      });

      it('buildArtistPlayCountMap counts unresolved plays', async () => {
        const counts = await statsService.buildArtistPlayCountMap();

        expect(Object.fromEntries(counts)).toEqual({
          radiohead: 5,
          'boards of canada': 3,
        });
      });

      it('getNewArtistsDetails finds an artist heard only without album info', async () => {
        const details = await statsService.getNewArtistsDetails();

        expect(details).toContainEqual(
          expect.objectContaining({ artist: 'boards of canada', playCount: 3 })
        );
      });

      it('getSourceBreakdown counts unresolved plays', async () => {
        mockFileStorage.listFiles = jest.fn().mockResolvedValue([]);

        const breakdown = await statsService.getSourceBreakdown();

        expect(breakdown).toEqual([
          { source: 'Other', count: 8, percentage: 100 },
        ]);
      });
    });

    describe('track stats show them under "Unknown album"', () => {
      it('getTopTracks gives unresolved plays their own Unknown album row', async () => {
        const tracks = await statsService.getTopTracks('all', 10);

        expect(UNKNOWN_ALBUM_LABEL).toBe('Unknown album');
        expect(tracks[0]).toEqual(
          expect.objectContaining({
            artist: 'Boards of Canada',
            album: 'Unknown album',
            track: 'Roygbiv',
            playCount: 3,
          })
        );
        const airbag = tracks
          .filter(t => t.track === 'Airbag')
          .map(t => [t.album, t.playCount]);
        expect(airbag).toEqual([
          ['Ok Computer', 2],
          ['Unknown album', 1],
        ]);
        expect(tracks.reduce((sum, t) => sum + t.playCount, 0)).toBe(8);
      });

      it('getTopTracks keeps unresolved plays apart from a real album named "Unknown Album"', async () => {
        const index = buildIndex();
        index.albums['boards of canada|unknown album'] = entry([
          { timestamp: at(0, 8), track: 'Roygbiv' },
        ]);
        mockHistoryStorage.getIndex.mockResolvedValue(index);

        const tracks = await statsService.getTopTracks('all', 10);

        const roygbiv = tracks
          .filter(t => t.track === 'Roygbiv')
          .map(t => [t.album, t.playCount]);
        expect(roygbiv).toEqual([
          ['Unknown album', 3],
          ['Unknown Album', 1],
        ]);
      });

      it('getForgottenFavorites includes unresolved tracks as Unknown album', async () => {
        const { tracks } = await statsService.getForgottenFavorites(0, 3);

        expect(tracks).toEqual([
          expect.objectContaining({
            artist: 'Boards of Canada',
            album: 'Unknown album',
            track: 'Roygbiv',
            allTimePlayCount: 3,
          }),
        ]);
      });

      it('getTrackDetail adds an Unknown album bucket to appearsOn', async () => {
        const detail = await statsService.getTrackDetail('radiohead', 'airbag');

        expect(detail.totalPlayCount).toBe(3);
        expect(
          detail.appearsOn.map(a => [a.album, a.playCount, a.inCollection])
        ).toEqual([
          ['Ok Computer', 2, false],
          ['Unknown album', 1, false],
        ]);
      });

      it('getTrackDetail album filters select album or unresolved plays', async () => {
        const album = await statsService.getTrackDetail(
          'radiohead',
          'airbag',
          'ok computer'
        );
        const unknown = await statsService.getTrackDetail(
          'radiohead',
          'airbag',
          UNKNOWN_ALBUM_LABEL
        );

        expect(album.totalPlayCount).toBe(2);
        expect(unknown.totalPlayCount).toBe(1);
        expect(unknown.appearsOn.map(a => a.album)).toEqual(['Unknown album']);
      });

      it('getArtistDetail counts unresolved plays but lists only real albums', async () => {
        const detail = await statsService.getArtistDetail(
          'radiohead',
          'month',
          []
        );

        expect(detail.totalPlayCount).toBe(5);
        expect(detail.periodCounts).toEqual({
          thisWeek: 2,
          thisMonth: 5,
          thisYear: 5,
          allTime: 5,
        });
        expect(detail.firstPlayed).toBe(at(2, 9));
        expect(detail.playTrend).toEqual([{ period: '2026-06', count: 5 }]);
        expect(detail.albums.map(a => [a.album, a.playCount])).toEqual([
          ['Ok Computer', 3],
        ]);
        expect(
          detail.topTracks.map(t => [t.track, t.album, t.playCount])
        ).toEqual(
          expect.arrayContaining([
            ['Airbag', 'Ok Computer', 2],
            ['Airbag', 'Unknown album', 1],
            ['Creep', 'Unknown album', 1],
          ])
        );
      });
    });

    describe('day views group them per artist', () => {
      it('getAlbumsForDate includes unresolved plays as Unknown album groups', async () => {
        const result = await statsService.getAlbumsForDate('2026-06-15');

        expect(result.totalScrobbles).toBe(5);
        expect(
          result.albums.map(a => [a.artist, a.album, a.playCount])
        ).toEqual([
          ['Boards of Canada', 'Unknown album', 3],
          ['Radiohead', 'Ok Computer', 1],
          ['Radiohead', 'Unknown album', 1],
        ]);
      });

      it('getOnThisDay includes unresolved plays in the day total', async () => {
        const result = await statsService.getOnThisDay(6, 15);

        expect(result.years).toHaveLength(1);
        expect(result.years[0].totalScrobbles).toBe(5);
        expect(result.years[0].albums).toContainEqual(
          expect.objectContaining({
            artist: 'Boards of Canada',
            album: 'Unknown album',
            playCount: 3,
          })
        );
      });
    });

    describe('album stats ignore them', () => {
      it('getTopAlbums is identical with and without unresolved plays', async () => {
        const withUnresolved = await statsService.getTopAlbums('all', 10);
        mockHistoryStorage.getIndex.mockResolvedValue(withoutUnresolved());
        const albumOnly = await statsService.getTopAlbums('all', 10);

        expect(withUnresolved).toEqual(albumOnly);
        expect(withUnresolved).toEqual([
          expect.objectContaining({ album: 'Ok Computer', playCount: 3 }),
        ]);
      });

      it('getAlbumListeningArc is identical with and without unresolved plays', async () => {
        const withUnresolved = await statsService.getAlbumListeningArc(
          'radiohead',
          'ok computer'
        );
        mockHistoryStorage.getIndex.mockResolvedValue(withoutUnresolved());
        const albumOnly = await statsService.getAlbumListeningArc(
          'radiohead',
          'ok computer'
        );

        expect(withUnresolved).toEqual(albumOnly);
        expect(withUnresolved).toEqual([
          { period: '2026-06', playCount: 3, trackCount: 2 },
        ]);
      });

      it('getAlbumDetail is identical with and without unresolved plays', async () => {
        const index = buildIndex();
        mockHistoryStorage.getAlbumHistoryFuzzy.mockResolvedValue({
          entry: index.albums['radiohead|ok computer'],
          matchType: 'exact',
          matchedKeys: ['radiohead|ok computer'],
        });

        const withUnresolved = await statsService.getAlbumDetail(
          'radiohead',
          'ok computer'
        );
        mockHistoryStorage.getIndex.mockResolvedValue(withoutUnresolved());
        const albumOnly = await statsService.getAlbumDetail(
          'radiohead',
          'ok computer'
        );

        expect(withUnresolved).toEqual(albumOnly);
        expect(withUnresolved.playCount).toBe(3);
      });
    });

    describe('warm cache', () => {
      it('records the history fingerprint when warming', async () => {
        mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(
          1700000000000
        );

        await statsService.warmCache();

        expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalledWith(
          expect.stringContaining('stats-cache'),
          expect.objectContaining({
            warm: expect.objectContaining({
              version: 13,
              historyFingerprint: 'scrobbles:8;unresolved:5',
            }),
          })
        );
      });

      it('rejects a cache built before plays were added below the newest timestamp', async () => {
        mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(
          1700000000000
        );
        let stored: unknown = null;
        mockFileStorage.readJSON.mockImplementation(async () => stored);
        mockFileStorage.writeJSONWithBackup.mockImplementation(
          async (_p, data) => {
            stored = data;
          }
        );
        await statsService.warmCache();
        expect((await statsService.getScrobbleCounts()).today).toBe(5);

        // A backfill adds an older-than-newest unresolved play; the sync
        // timestamp does not move
        const backfilled = buildIndex();
        backfilled.unresolved!['radiohead'] = entry([
          ...radioheadUnresolved,
          { timestamp: at(0, 8), track: 'Creep' },
        ]);
        backfilled.totalScrobbles = 9;
        mockHistoryStorage.getIndex.mockResolvedValue(backfilled);

        const counts = await statsService.getScrobbleCounts();

        expect(counts.today).toBe(6);
        expect(counts.allTime).toBe(9);
      });

      it('corrects recorded milestone dates from unresolved plays when warming', async () => {
        // 1000 album plays one minute apart, plus 5 earlier unresolved plays
        const base = at(10, 0);
        const plays = Array.from({ length: 1000 }, (_, i) => ({
          timestamp: base + i * 60,
          track: `Track ${i}`,
        }));
        const earlier = Array.from({ length: 5 }, (_, i) => ({
          timestamp: base - 3600 + i,
          track: 'Single',
        }));
        mockHistoryStorage.getIndex.mockResolvedValue({
          albums: { 'radiohead|ok computer': entry(plays) },
          unresolved: { radiohead: entry(earlier) },
          totalScrobbles: 1005,
          lastSyncTimestamp: 1700000000000,
          oldestScrobbleDate: 0,
        });
        mockHistoryStorage.getTotalScrobbles.mockResolvedValue(1005);
        mockHistoryStorage.getLastSyncTimestamp.mockResolvedValue(
          1700000000000
        );
        // Recorded by older code from album plays only: the 1000th album play
        let stored: unknown = {
          schemaVersion: 1,
          lastUpdated: 0,
          streaks: { currentStreak: 0, longestStreak: 0 },
          milestoneHistory: [
            { milestone: 1000, reachedAt: plays[999].timestamp },
          ],
        };
        mockFileStorage.readJSON.mockImplementation(async () => stored);
        mockFileStorage.writeJSONWithBackup.mockImplementation(
          async (_p, data) => {
            stored = data;
          }
        );

        await statsService.warmCache();

        // The 1000th listening event is now album play #995
        const saved = stored as {
          milestoneHistory: { milestone: number; reachedAt: number }[];
          warm: { milestones: { history: unknown[] } };
        };
        const expected = [{ milestone: 1000, reachedAt: plays[994].timestamp }];
        expect(saved.milestoneHistory).toEqual(expected);
        expect(saved.warm.milestones.history).toEqual(expected);
      });

      it('changes the fingerprint when plays move between unresolved and albums', async () => {
        const index = buildIndex();
        expect(computeHistoryFingerprint(index)).not.toBe(
          computeHistoryFingerprint({
            ...index,
            unresolved: { 'boards of canada': entry(bocUnresolved) },
          })
        );
        expect(computeHistoryFingerprint(null)).toBe('');
        expect(computeHistoryFingerprint({ totalScrobbles: 3 })).toBe(
          'scrobbles:3;unresolved:0'
        );
      });
    });
  });
});
