import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import request from 'supertest';

import createStatsRouter from '../../../src/backend/routes/stats';
import { AuthService } from '../../../src/backend/services/authService';
import { GenreAnalysisService } from '../../../src/backend/services/genreAnalysisService';
import { MappingService } from '../../../src/backend/services/mappingService';
import { RankingsService } from '../../../src/backend/services/rankingsService';
import { ScrobbleHistoryStorage } from '../../../src/backend/services/scrobbleHistoryStorage';
import { StatsService } from '../../../src/backend/services/statsService';
import { FileStorage } from '../../../src/backend/utils/fileStorage';

// Mock dependencies
jest.mock('../../../src/backend/services/authService');
jest.mock('../../../src/backend/services/statsService');
jest.mock('../../../src/backend/services/rankingsService');
jest.mock('../../../src/backend/services/genreAnalysisService');
jest.mock('../../../src/backend/services/mappingService');
jest.mock('../../../src/backend/services/scrobbleHistoryStorage');
jest.mock('../../../src/backend/utils/fileStorage');

const MockedAuthService = AuthService as jest.MockedClass<typeof AuthService>;
const MockedStatsService = StatsService as jest.MockedClass<
  typeof StatsService
>;
const MockedRankingsService = RankingsService as jest.MockedClass<
  typeof RankingsService
>;
const MockedGenreAnalysisService = GenreAnalysisService as jest.MockedClass<
  typeof GenreAnalysisService
>;
const MockedFileStorage = FileStorage as jest.MockedClass<typeof FileStorage>;

describe('Stats Routes', () => {
  let app: express.Application;
  let mockFileStorage: jest.Mocked<FileStorage>;
  let mockAuthService: jest.Mocked<AuthService>;
  let mockStatsService: jest.Mocked<StatsService>;

  beforeEach(() => {
    jest.clearAllMocks();

    // Create mock instances
    mockFileStorage = new MockedFileStorage('test') as jest.Mocked<FileStorage>;
    mockAuthService = new MockedAuthService(
      mockFileStorage
    ) as jest.Mocked<AuthService>;
    mockStatsService = new MockedStatsService(
      mockFileStorage,
      {} as any
    ) as jest.Mocked<StatsService>;

    // Setup default mocks
    mockAuthService.getUserSettings = jest.fn().mockResolvedValue({
      discogs: { username: 'testuser' },
      lastfm: {},
      preferences: {
        defaultTimestamp: 'now' as const,
        batchSize: 50,
        autoScrobble: false,
      },
    });

    mockFileStorage.readJSON = jest.fn().mockResolvedValue(null);

    // Stats service mocks
    mockStatsService.getStatsOverview = jest.fn().mockResolvedValue({
      streaks: { currentStreak: 5, longestStreak: 10 },
      counts: {
        today: 10,
        thisWeek: 50,
        thisMonth: 200,
        thisYear: 1000,
        allTime: 5000,
      },
      listeningHours: { today: 0.5, thisWeek: 3, thisMonth: 12 },
      newArtistsThisMonth: 5,
      collectionCoverage: {
        thisMonth: 25,
        thisYear: 60,
        albumsPlayedThisMonth: 50,
        albumsPlayedThisYear: 120,
        totalAlbums: 200,
      },
      milestones: {
        total: 5000,
        nextMilestone: 10000,
        scrobblesToNext: 5000,
        progressPercent: 50,
        history: [],
      },
    });

    mockStatsService.calculateStreaks = jest.fn().mockResolvedValue({
      currentStreak: 5,
      longestStreak: 10,
    });

    mockStatsService.getScrobbleCounts = jest.fn().mockResolvedValue({
      today: 10,
      thisWeek: 50,
      thisMonth: 200,
      thisYear: 1000,
      allTime: 5000,
    });

    mockStatsService.getListeningHours = jest.fn().mockResolvedValue({
      today: 0.5,
      thisWeek: 3,
      thisMonth: 12,
    });

    mockStatsService.getTopArtists = jest.fn().mockResolvedValue([
      { artist: 'Radiohead', playCount: 100 },
      { artist: 'Pink Floyd', playCount: 80 },
    ]);

    mockStatsService.getTopAlbums = jest.fn().mockResolvedValue([
      {
        artist: 'Radiohead',
        album: 'Kid A',
        playCount: 50,
        lastPlayed: Date.now() / 1000,
      },
    ]);

    mockStatsService.getCollectionCoverage = jest.fn().mockResolvedValue({
      thisMonth: 25,
      thisYear: 60,
      albumsPlayedThisMonth: 50,
      albumsPlayedThisYear: 120,
      totalAlbums: 200,
    });

    mockStatsService.getDustyCorners = jest.fn().mockResolvedValue([
      {
        artist: 'Old Artist',
        album: 'Dusty Album',
        coverUrl: 'https://example.com/cover.jpg',
        lastPlayed: 0,
        daysSincePlay: -1,
        collectionId: 123,
      },
    ]);

    mockStatsService.getHeavyRotation = jest.fn().mockResolvedValue([
      {
        artist: 'Favorite Artist',
        album: 'Heavy Album',
        playCount: 200,
        lastPlayed: Date.now() / 1000,
      },
    ]);

    mockStatsService.getCalendarHeatmap = jest.fn().mockResolvedValue([
      { date: '2024-01-15', count: 10 },
      { date: '2024-01-16', count: 5 },
    ]);

    mockStatsService.getMilestones = jest.fn().mockResolvedValue({
      total: 5000,
      nextMilestone: 10000,
      scrobblesToNext: 5000,
      progressPercent: 50,
      history: [],
    });

    mockStatsService.getAlbumsForDate = jest.fn().mockResolvedValue({
      date: '2024-06-15',
      totalScrobbles: 12,
      albums: [
        {
          artist: 'Radiohead',
          album: 'OK Computer',
          playCount: 5,
          coverUrl: null,
        },
        {
          artist: 'Pink Floyd',
          album: 'The Wall',
          playCount: 7,
          coverUrl: null,
        },
      ],
    });

    mockStatsService.getOnThisDay = jest.fn().mockResolvedValue({
      date: { month: 6, day: 15 },
      years: [
        {
          year: 2023,
          yearsAgo: 1,
          totalScrobbles: 8,
          albums: [
            {
              artist: 'Radiohead',
              album: 'Kid A',
              playCount: 8,
              coverUrl: null,
            },
          ],
        },
      ],
    });

    mockStatsService.getHourlyDistribution = jest.fn().mockResolvedValue({
      distribution: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        count: hour === 21 ? 150 : 10,
      })),
      peakHour: 21,
      totalScrobbles: 380,
      insight: 'evening' as const,
    });

    mockStatsService.getDayOfWeekDistribution = jest.fn().mockResolvedValue({
      distribution: [
        { day: 0, dayName: 'Sunday', count: 80 },
        { day: 1, dayName: 'Monday', count: 50 },
        { day: 2, dayName: 'Tuesday', count: 55 },
        { day: 3, dayName: 'Wednesday', count: 60 },
        { day: 4, dayName: 'Thursday', count: 45 },
        { day: 5, dayName: 'Friday', count: 70 },
        { day: 6, dayName: 'Saturday', count: 90 },
      ],
      peakDay: 6,
      weekdayAvg: 56,
      weekendAvg: 85,
      insight: 'weekend' as const,
    });

    // Create Express app
    app = express();
    app.use(helmet());
    app.use(cors());
    app.use(express.json());
    app.use((_req, res, next) => {
      res.set('Connection', 'close');
      next();
    });

    // Mount stats routes
    app.use(
      '/api/v1/stats',
      createStatsRouter(mockFileStorage, mockAuthService, mockStatsService)
    );
  });

  describe('GET /api/v1/stats/overview', () => {
    it('should return 401 when not authenticated', async () => {
      // Arrange
      mockAuthService.getUserSettings.mockResolvedValue({
        discogs: { username: '' },
        lastfm: {},
        preferences: {
          defaultTimestamp: 'now' as const,
          batchSize: 50,
          autoScrobble: false,
        },
      });

      // Act
      const response = await request(app).get('/api/v1/stats/overview');

      // Assert
      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('authentication required');
    });

    it('should return stats overview when authenticated', async () => {
      // Arrange
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [{ id: 1, release: { artist: 'Test', title: 'Album' } }],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null); // No more pages

      // Act
      const response = await request(app).get('/api/v1/stats/overview');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('streaks');
      expect(response.body.data).toHaveProperty('counts');
      expect(mockStatsService.getStatsOverview).toHaveBeenCalled();
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getStatsOverview.mockRejectedValue(
        new Error('Stats error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/overview');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/streaks', () => {
    it('should return streak information', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/streaks');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.currentStreak).toBe(5);
      expect(response.body.data.longestStreak).toBe(10);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.calculateStreaks.mockRejectedValue(
        new Error('Streak error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/streaks');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/top/artists/:period', () => {
    it('a page of the ranking: from an offset, with the total', async () => {
      mockStatsService.getTopArtists.mockImplementationOnce(
        async (...args: unknown[]) => {
          const page = args[4] as { offset: number; total?: number };
          page.total = 230;
          return [];
        }
      );

      const response = await request(app).get(
        '/api/v1/stats/top/artists/year?limit=50&offset=100'
      );

      expect(mockStatsService.getTopArtists).toHaveBeenCalledWith(
        'year',
        50,
        undefined,
        undefined,
        expect.objectContaining({ offset: 100 }),
        undefined
      );
      expect(response.body).toEqual(
        expect.objectContaining({ total: 230, offset: 100 })
      );
    });

    it('a page asks for at least one row', async () => {
      await request(app).get('/api/v1/stats/top/artists/all?limit=-1&offset=0');

      expect(mockStatsService.getTopArtists).toHaveBeenCalledWith(
        'all',
        1,
        undefined,
        undefined,
        expect.objectContaining({ offset: 0 }),
        undefined
      );
    });

    it('a page asks for at most 200 rows', async () => {
      await request(app).get(
        '/api/v1/stats/top/artists/all?limit=5000&offset=0'
      );

      expect(mockStatsService.getTopArtists).toHaveBeenCalledWith(
        'all',
        200,
        undefined,
        undefined,
        expect.objectContaining({ offset: 0 }),
        undefined
      );
    });

    it('should return top artists for valid period', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/artists/month'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.period).toBe('month');
      expect(mockStatsService.getTopArtists).toHaveBeenCalledWith(
        'month',
        10,
        undefined,
        undefined,
        undefined, // not a page
        undefined
      );
    });

    it('should accept limit query parameter', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/artists/all?limit=5'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(mockStatsService.getTopArtists).toHaveBeenCalledWith(
        'all',
        5,
        undefined,
        undefined,
        undefined, // not a page
        undefined
      );
    });

    it('should accept custom period with startDate and endDate', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/artists/custom?startDate=1704067200&endDate=1706745600'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.period).toBe('custom');
      expect(response.body.startDate).toBe(1704067200);
      expect(response.body.endDate).toBe(1706745600);
      expect(mockStatsService.getTopArtists).toHaveBeenCalledWith(
        'custom',
        10,
        1704067200,
        1706745600,
        undefined, // not a page
        undefined
      );
    });

    it('should return 400 for custom period without dates', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/artists/custom'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain(
        'Custom period requires startDate and endDate'
      );
    });

    it('should return 400 for invalid period', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/artists/invalid'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid period');
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getTopArtists.mockRejectedValue(
        new Error('Artists error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/top/artists/week');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/top/albums/:period', () => {
    it('should return top albums for valid period', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/top/albums/year');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.period).toBe('year');
    });

    it('should accept custom period with startDate and endDate', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/albums/custom?startDate=1704067200&endDate=1706745600'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.period).toBe('custom');
      expect(response.body.startDate).toBe(1704067200);
      expect(response.body.endDate).toBe(1706745600);
      expect(mockStatsService.getTopAlbums).toHaveBeenCalledWith(
        'custom',
        10,
        1704067200,
        1706745600,
        [], // Empty collection from loadCollection (no cached data)
        undefined, // not a page
        undefined
      );
    });

    it('should return 400 for custom period without dates', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/albums/custom'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain(
        'Custom period requires startDate and endDate'
      );
    });

    it('should return 400 for invalid period', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/top/albums/invalid'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getTopAlbums.mockRejectedValue(
        new Error('Albums error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/top/albums/month');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/collection/coverage', () => {
    it('should return 401 when not authenticated', async () => {
      // Arrange
      mockAuthService.getUserSettings.mockResolvedValue({
        discogs: { username: '' },
        lastfm: {},
        preferences: {
          defaultTimestamp: 'now' as const,
          batchSize: 50,
          autoScrobble: false,
        },
      });

      // Act
      const response = await request(app).get(
        '/api/v1/stats/collection/coverage'
      );

      // Assert
      expect(response.status).toBe(401);
    });

    it('should return collection coverage when authenticated', async () => {
      // Arrange
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [{ id: 1, release: { artist: 'Test', title: 'Album' } }],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null);

      // Act
      const response = await request(app).get(
        '/api/v1/stats/collection/coverage'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.thisMonth).toBe(25);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getCollectionCoverage.mockRejectedValue(
        new Error('Coverage error')
      );

      // Act
      const response = await request(app).get(
        '/api/v1/stats/collection/coverage'
      );

      // Assert
      expect(response.status).toBe(500);
    });
  });

  describe('GET /api/v1/stats/dusty-corners', () => {
    it('should return 401 when not authenticated', async () => {
      // Arrange
      mockAuthService.getUserSettings.mockResolvedValue({
        discogs: { username: '' },
        lastfm: {},
        preferences: {
          defaultTimestamp: 'now' as const,
          batchSize: 50,
          autoScrobble: false,
        },
      });

      // Act
      const response = await request(app).get('/api/v1/stats/dusty-corners');

      // Assert
      expect(response.status).toBe(401);
    });

    it('should return dusty corners with default limit', async () => {
      // Arrange
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [{ id: 1, release: { artist: 'Test', title: 'Album' } }],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null);

      // Act
      const response = await request(app).get('/api/v1/stats/dusty-corners');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(mockStatsService.getDustyCorners).toHaveBeenCalledWith(
        expect.any(Array),
        20
      );
    });

    it('should accept custom limit', async () => {
      // Arrange
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null);

      // Act
      const response = await request(app).get(
        '/api/v1/stats/dusty-corners?limit=10'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(mockStatsService.getDustyCorners).toHaveBeenCalledWith(
        expect.any(Array),
        10
      );
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getDustyCorners.mockRejectedValue(
        new Error('Dusty error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/dusty-corners');

      // Assert
      expect(response.status).toBe(500);
    });
  });

  describe('GET /api/v1/stats/heavy-rotation', () => {
    it('should return 401 when not authenticated', async () => {
      // Arrange
      mockAuthService.getUserSettings.mockResolvedValue({
        discogs: { username: '' },
        lastfm: {},
        preferences: {
          defaultTimestamp: 'now' as const,
          batchSize: 50,
          autoScrobble: false,
        },
      });

      // Act
      const response = await request(app).get('/api/v1/stats/heavy-rotation');

      // Assert
      expect(response.status).toBe(401);
    });

    it('should return heavy rotation albums', async () => {
      // Arrange
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [{ id: 1, release: { artist: 'Test', title: 'Album' } }],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null);

      // Act
      const response = await request(app).get('/api/v1/stats/heavy-rotation');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getHeavyRotation.mockRejectedValue(
        new Error('Heavy error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/heavy-rotation');

      // Assert
      expect(response.status).toBe(500);
    });
  });

  describe('GET /api/v1/stats/heatmap', () => {
    it('should return heatmap data for current year', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/heatmap');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.year).toBe(new Date().getFullYear());
    });

    it('should accept year query parameter', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/heatmap?year=2023'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.year).toBe(2023);
      expect(mockStatsService.getCalendarHeatmap).toHaveBeenCalledWith(2023);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getCalendarHeatmap.mockRejectedValue(
        new Error('Heatmap error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/heatmap');

      // Assert
      expect(response.status).toBe(500);
    });
  });

  describe('GET /api/v1/stats/milestones', () => {
    it('should return milestone progress', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/milestones');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.total).toBe(5000);
      expect(response.body.data.nextMilestone).toBe(10000);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getMilestones.mockRejectedValue(
        new Error('Milestone error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/milestones');

      // Assert
      expect(response.status).toBe(500);
    });
  });

  describe('GET /api/v1/stats/counts', () => {
    it('should return scrobble counts', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/counts');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.today).toBe(10);
      expect(response.body.data.allTime).toBe(5000);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getScrobbleCounts.mockRejectedValue(
        new Error('Counts error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/counts');

      // Assert
      expect(response.status).toBe(500);
    });
  });

  describe('GET /api/v1/stats/listening-hours', () => {
    it('should return listening hours', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/listening-hours');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.today).toBe(0.5);
      expect(response.body.data.thisMonth).toBe(12);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getListeningHours.mockRejectedValue(
        new Error('Hours error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/listening-hours');

      // Assert
      expect(response.status).toBe(500);
    });
  });

  describe('Collection loading', () => {
    it('should load multiple collection pages', async () => {
      // Arrange
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [{ id: 1, release: { artist: 'Artist1', title: 'Album1' } }],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce({
          data: [{ id: 2, release: { artist: 'Artist2', title: 'Album2' } }],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null); // End of pages

      // Act
      const response = await request(app).get('/api/v1/stats/overview');

      // Assert
      expect(response.status).toBe(200);
      // StatsService should have been called with 2 collection items
      expect(mockStatsService.getStatsOverview).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ id: 1 }),
          expect.objectContaining({ id: 2 }),
        ])
      );
    });

    it('should handle empty collection', async () => {
      // Arrange
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      const response = await request(app).get('/api/v1/stats/overview');

      // Assert
      expect(response.status).toBe(200);
      expect(mockStatsService.getStatsOverview).toHaveBeenCalledWith([]);
    });
  });

  describe('GET /api/v1/stats/forgotten-artists', () => {
    const row = {
      artist: 'The Long Winters',
      allTimePlayCount: 248,
      lastPlayed: 1577836800,
      firstPlayed: 1136073600,
      daysSincePlay: 1800,
      listeningDays: 90,
      yearsPlayed: 6,
      peak: { year: 2007, from: 2006, to: 2008, plays: 120, rank: 4 },
      ownedCount: 4,
    };
    let appWithHidden: express.Application;
    const hiddenItemService = {
      getAllHiddenArtists: jest
        .fn()
        .mockResolvedValue([{ artist: 'Marc Maron', hiddenAt: 1 }]),
    };

    beforeEach(() => {
      mockStatsService.getForgottenArtists = jest.fn().mockResolvedValue({
        artists: [row],
        totalMatching: 1,
        hiddenCount: 1,
      });
      appWithHidden = express();
      appWithHidden.use(express.json());
      appWithHidden.use(
        '/api/v1/stats',
        createStatsRouter(
          mockFileStorage,
          mockAuthService,
          mockStatsService,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          hiddenItemService as any
        )
      );
    });

    it('defaults to a year dormant and 50 plays, leaving out hidden artists', async () => {
      const response = await request(appWithHidden).get(
        '/api/v1/stats/forgotten-artists'
      );

      expect(response.status).toBe(200);
      expect(response.body.data).toEqual([row]);
      expect(response.body.meta).toEqual({
        dormantDays: 365,
        minPlays: 50,
        totalMatching: 1,
        hiddenCount: 1,
      });
      expect(mockStatsService.getForgottenArtists).toHaveBeenCalledWith(
        365,
        50,
        expect.any(Array),
        ['Marc Maron']
      );
    });

    it('takes the dormant period and minimum plays from the query', async () => {
      const response = await request(appWithHidden).get(
        '/api/v1/stats/forgotten-artists?dormantDays=730&minPlays=100'
      );

      expect(response.body.meta.dormantDays).toBe(730);
      expect(response.body.meta.minPlays).toBe(100);
      expect(mockStatsService.getForgottenArtists).toHaveBeenCalledWith(
        730,
        100,
        expect.any(Array),
        ['Marc Maron']
      );
    });

    it('works without the hidden list', async () => {
      const response = await request(app).get(
        '/api/v1/stats/forgotten-artists'
      );

      expect(response.status).toBe(200);
      expect(mockStatsService.getForgottenArtists).toHaveBeenCalledWith(
        365,
        50,
        expect.any(Array),
        []
      );
    });

    it('returns 500 when the artists cannot be worked out', async () => {
      mockStatsService.getForgottenArtists = jest
        .fn()
        .mockRejectedValue(new Error('boom'));

      const response = await request(appWithHidden).get(
        '/api/v1/stats/forgotten-artists'
      );

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/emerging-favorites', () => {
    const empty = { new: [], rising: [] };
    const result = {
      windowDays: 90,
      artists: empty,
      albums: empty,
      tracks: empty,
      minPlays: { artists: 10, albums: 10, tracks: 5 },
      hiddenCount: 2,
    };
    let appWithHidden: express.Application;
    const hiddenItemService = {
      getAllHiddenArtists: jest
        .fn()
        .mockResolvedValue([{ artist: 'Marc Maron', hiddenAt: 1 }]),
      getAllHiddenAlbums: jest
        .fn()
        .mockResolvedValue([{ artist: 'Band', album: 'Skit', hiddenAt: 1 }]),
    };

    beforeEach(() => {
      mockStatsService.getEmergingFavorites = jest
        .fn()
        .mockResolvedValue(result);
      appWithHidden = express();
      appWithHidden.use(express.json());
      appWithHidden.use(
        '/api/v1/stats',
        createStatsRouter(
          mockFileStorage,
          mockAuthService,
          mockStatsService,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          hiddenItemService as any
        )
      );
    });

    it('defaults to 90 days, leaving out hidden artists and albums', async () => {
      const response = await request(appWithHidden).get(
        '/api/v1/stats/emerging-favorites'
      );

      expect(response.status).toBe(200);
      expect(response.body.data).toEqual(result);
      expect(mockStatsService.getEmergingFavorites).toHaveBeenCalledWith({
        windowDays: 90,
        collection: expect.any(Array),
        hiddenArtists: ['Marc Maron'],
        hiddenAlbums: [{ artist: 'Band', album: 'Skit' }],
      });
    });

    it('takes the window from the query, kept between a week and 10 years', async () => {
      await request(appWithHidden).get(
        '/api/v1/stats/emerging-favorites?windowDays=30'
      );
      await request(appWithHidden).get(
        '/api/v1/stats/emerging-favorites?windowDays=2'
      );
      await request(appWithHidden).get(
        '/api/v1/stats/emerging-favorites?windowDays=99999'
      );

      const calls = (mockStatsService.getEmergingFavorites as jest.Mock).mock
        .calls;
      expect(calls.map(([o]) => o.windowDays)).toEqual([30, 7, 3650]);
    });

    it('works without the hidden lists', async () => {
      const response = await request(app).get(
        '/api/v1/stats/emerging-favorites'
      );

      expect(response.status).toBe(200);
      expect(mockStatsService.getEmergingFavorites).toHaveBeenCalledWith(
        expect.objectContaining({ hiddenArtists: [], hiddenAlbums: [] })
      );
    });

    it('returns 500 when the lists cannot be worked out', async () => {
      mockStatsService.getEmergingFavorites = jest
        .fn()
        .mockRejectedValue(new Error('boom'));

      const response = await request(appWithHidden).get(
        '/api/v1/stats/emerging-favorites'
      );

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/forgotten-favorites', () => {
    beforeEach(() => {
      mockStatsService.getForgottenFavorites = jest.fn().mockResolvedValue({
        tracks: [
          {
            artist: 'Radiohead',
            album: 'OK Computer',
            track: 'Paranoid Android',
            allTimePlayCount: 50,
            lastPlayed: 1577836800, // Jan 1, 2020
            daysSincePlay: 1847,
          },
          {
            artist: 'Pink Floyd',
            album: 'The Wall',
            track: 'Comfortably Numb',
            allTimePlayCount: 35,
            lastPlayed: 1590969600, // June 1, 2020
            daysSincePlay: 1693,
          },
        ],
        totalMatching: 25,
      });
    });

    it('should return forgotten favorites with default parameters', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.meta.dormantDays).toBe(90);
      expect(response.body.meta.minPlays).toBe(10);
      expect(response.body.meta.limit).toBe(100);
      expect(response.body.meta.returned).toBe(2);
      expect(response.body.meta.totalMatching).toBe(25);
      expect(mockStatsService.getForgottenFavorites).toHaveBeenCalledWith(
        90,
        10,
        100,
        expect.any(Array)
      );
    });

    it('should accept dormantDays query parameter', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites?dormantDays=180'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.meta.dormantDays).toBe(180);
      expect(mockStatsService.getForgottenFavorites).toHaveBeenCalledWith(
        180,
        10,
        100,
        expect.any(Array)
      );
    });

    it('should accept minPlays query parameter', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites?minPlays=20'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.meta.minPlays).toBe(20);
      expect(mockStatsService.getForgottenFavorites).toHaveBeenCalledWith(
        90,
        20,
        100,
        expect.any(Array)
      );
    });

    it('should accept limit query parameter', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites?limit=50'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.meta.limit).toBe(50);
      expect(mockStatsService.getForgottenFavorites).toHaveBeenCalledWith(
        90,
        10,
        50,
        expect.any(Array)
      );
    });

    it('should accept all query parameters together', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites?dormantDays=365&minPlays=5&limit=25'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.meta.dormantDays).toBe(365);
      expect(response.body.meta.minPlays).toBe(5);
      expect(response.body.meta.limit).toBe(25);
      expect(mockStatsService.getForgottenFavorites).toHaveBeenCalledWith(
        365,
        5,
        25,
        expect.any(Array)
      );
    });

    it('should cap limit at 100', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites?limit=500'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.meta.limit).toBe(100);
      expect(mockStatsService.getForgottenFavorites).toHaveBeenCalledWith(
        90,
        10,
        100,
        expect.any(Array)
      );
    });

    it('should enforce minimum values for parameters', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites?dormantDays=-5&minPlays=-10&limit=-20'
      );

      // Assert
      expect(response.status).toBe(200);
      // Should be clamped to minimum of 1
      expect(response.body.meta.dormantDays).toBe(1);
      expect(response.body.meta.minPlays).toBe(1);
      expect(response.body.meta.limit).toBe(1);
    });

    it('should return track data with expected fields', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites'
      );

      // Assert
      expect(response.status).toBe(200);
      const firstTrack = response.body.data[0];
      expect(firstTrack).toHaveProperty('artist', 'Radiohead');
      expect(firstTrack).toHaveProperty('album', 'OK Computer');
      expect(firstTrack).toHaveProperty('track', 'Paranoid Android');
      expect(firstTrack).toHaveProperty('allTimePlayCount', 50);
      expect(firstTrack).toHaveProperty('lastPlayed');
      expect(firstTrack).toHaveProperty('daysSincePlay');
    });

    it('should handle empty results', async () => {
      // Arrange
      mockStatsService.getForgottenFavorites.mockResolvedValue({
        tracks: [],
        totalMatching: 0,
      });

      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual([]);
      expect(response.body.meta.returned).toBe(0);
      expect(response.body.meta.totalMatching).toBe(0);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getForgottenFavorites.mockRejectedValue(
        new Error('Forgotten favorites error')
      );

      // Act
      const response = await request(app).get(
        '/api/v1/stats/forgotten-favorites'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Forgotten favorites error');
    });
  });

  describe('POST /api/v1/stats/album-play-counts', () => {
    let appWithHistory: express.Application;
    let mockHistoryStorage: {
      getAlbumHistoryFuzzy: jest.Mock;
    };

    beforeEach(() => {
      // Create a mock history storage
      mockHistoryStorage = {
        getAlbumHistoryFuzzy: jest.fn(),
      };

      // Create Express app with history storage
      appWithHistory = express();
      appWithHistory.use(helmet());
      appWithHistory.use(cors());
      appWithHistory.use(express.json());

      // Mount stats routes with history storage
      appWithHistory.use(
        '/api/v1/stats',
        createStatsRouter(
          mockFileStorage,
          mockAuthService,
          mockStatsService,
          mockHistoryStorage as any
        )
      );
    });

    it('should return 400 when albums array is missing', async () => {
      // Act
      const response = await request(appWithHistory)
        .post('/api/v1/stats/album-play-counts')
        .send({});

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('albums array');
    });

    it('should return 400 when albums is not an array', async () => {
      // Act
      const response = await request(appWithHistory)
        .post('/api/v1/stats/album-play-counts')
        .send({ albums: 'not-an-array' });

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('albums array');
    });

    it('should return 400 when album is missing artist', async () => {
      // Act
      const response = await request(appWithHistory)
        .post('/api/v1/stats/album-play-counts')
        .send({ albums: [{ title: 'Kid A' }] });

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('artist and title');
    });

    it('should return 400 when album is missing title', async () => {
      // Act
      const response = await request(appWithHistory)
        .post('/api/v1/stats/album-play-counts')
        .send({ albums: [{ artist: 'Radiohead' }] });

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('artist and title');
    });

    it('should return 503 when history storage is not available', async () => {
      // Act - use the app without history storage
      const response = await request(app)
        .post('/api/v1/stats/album-play-counts')
        .send({ albums: [{ artist: 'Radiohead', title: 'Kid A' }] });

      // Assert
      expect(response.status).toBe(503);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Scrobble history not available');
    });

    it('returns counts from the shared play identity service', async () => {
      const discogsAlbumPlays = jest
        .fn()
        .mockReturnValue({ playCount: 7, lastPlayed: 1, matchType: 'exact' });
      mockStatsService.getPlayIdentityService = jest.fn().mockReturnValue({
        readModel: jest.fn().mockResolvedValue({ discogsAlbumPlays }),
      });

      const response = await request(appWithHistory)
        .post('/api/v1/stats/album-play-counts')
        .send({ albums: [{ artist: 'Radiohead', title: 'Kid A' }] });

      expect(response.status).toBe(200);
      expect(response.body.data.results).toEqual([
        {
          artist: 'Radiohead',
          title: 'Kid A',
          playCount: 7,
          lastPlayed: 1,
          matchType: 'exact',
        },
      ]);
      expect(discogsAlbumPlays).toHaveBeenCalledWith('Radiohead', 'Kid A');
    });

    it('should handle errors gracefully', async () => {
      mockStatsService.getPlayIdentityService = jest.fn().mockReturnValue({
        readModel: jest.fn().mockRejectedValue(new Error('Storage error')),
      });

      const response = await request(appWithHistory)
        .post('/api/v1/stats/album-play-counts')
        .send({ albums: [{ artist: 'Radiohead', title: 'Kid A' }] });

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/dashboard', () => {
    it('should return dashboard data with quick stats', async () => {
      // Arrange - mock collection page
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [
            {
              id: 1,
              release: {
                id: 123,
                artist: 'Test Artist',
                title: 'Test Album',
                cover_image: 'https://example.com/cover.jpg',
              },
            },
          ],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null); // No more pages

      mockStatsService.getNewArtistsThisMonth = jest.fn().mockResolvedValue(3);

      // Act
      const response = await request(app).get('/api/v1/stats/dashboard');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('quickStats');
      expect(response.body.data).toHaveProperty('quickActions');
      expect(response.body.data).toHaveProperty('recentAlbums');
      expect(response.body.data).toHaveProperty('monthlyTopArtists');
      expect(response.body.data).toHaveProperty('monthlyTopAlbums');
    });

    it('should return quick stats with correct values', async () => {
      // Arrange - mock collection page
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [
            {
              id: 1,
              release: {
                id: 123,
                artist: 'Test Artist',
                title: 'Test Album',
                cover_image: 'https://example.com/cover.jpg',
              },
            },
          ],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null); // No more pages

      mockStatsService.getNewArtistsThisMonth = jest.fn().mockResolvedValue(7);
      mockStatsService.getCollectionCoverage = jest.fn().mockResolvedValue({
        thisMonth: 30,
        thisYear: 60,
        allTime: 80,
        days30: 35,
        days90: 50,
        days365: 70,
        albumsPlayedThisMonth: 15,
        albumsPlayedThisYear: 30,
        albumsPlayedAllTime: 40,
        albumsPlayedDays30: 18,
        albumsPlayedDays90: 25,
        albumsPlayedDays365: 35,
        totalAlbums: 50,
      });

      // Act
      const response = await request(app).get('/api/v1/stats/dashboard');

      // Assert
      expect(response.status).toBe(200);
      const quickStats = response.body.data.quickStats;
      expect(quickStats).toBeDefined();
      expect(quickStats.currentStreak).toBe(5);
      expect(quickStats.longestStreak).toBe(10);
      expect(quickStats.scrobblesThisMonth).toBe(200);
      expect(quickStats.newArtistsThisMonth).toBe(7);
      expect(quickStats.collectionCoverageThisMonth).toBe(30);
    });

    it('should return monthly top artists and albums', async () => {
      // Arrange - mock collection page
      mockFileStorage.readJSON
        .mockResolvedValueOnce({
          data: [
            {
              id: 1,
              release: {
                id: 123,
                artist: 'radiohead',
                title: 'kid a',
                cover_image: 'https://example.com/cover.jpg',
              },
            },
          ],
          timestamp: Date.now(),
        })
        .mockResolvedValueOnce(null); // No more pages

      mockStatsService.getNewArtistsThisMonth = jest.fn().mockResolvedValue(2);
      mockStatsService.getTopArtists = jest.fn().mockResolvedValue([
        { artist: 'Radiohead', playCount: 100 },
        { artist: 'Pink Floyd', playCount: 80 },
      ]);
      mockStatsService.getTopAlbums = jest.fn().mockResolvedValue([
        {
          artist: 'Radiohead',
          album: 'Kid A',
          playCount: 50,
          lastPlayed: Date.now() / 1000,
        },
      ]);

      // Act
      const response = await request(app).get('/api/v1/stats/dashboard');

      // Assert
      expect(response.status).toBe(200);
      const { monthlyTopArtists, monthlyTopAlbums } = response.body.data;
      expect(monthlyTopArtists).toHaveLength(2);
      expect(monthlyTopArtists[0].name).toBe('Radiohead');
      expect(monthlyTopArtists[0].playCount).toBe(100);
      expect(monthlyTopAlbums).toHaveLength(1);
      expect(monthlyTopAlbums[0].album).toBe('Kid A');
      expect(monthlyTopAlbums[0].playCount).toBe(50);
    });

    it('should handle individual section errors gracefully', async () => {
      // Arrange - make one service fail
      mockStatsService.calculateStreaks.mockRejectedValue(
        new Error('Streak error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/dashboard');

      // Assert - should still succeed with error recorded
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.errors.quickStats).toBeDefined();
      // Other sections should still have data or be null
    });

    it('should handle complete failure gracefully', async () => {
      // Arrange - make auth fail
      mockAuthService.getUserSettings.mockRejectedValue(
        new Error('Auth error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/dashboard');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/stats/rankings-over-time', () => {
    let appWithRankings: express.Application;
    let mockRankingsService: jest.Mocked<RankingsService>;

    beforeEach(() => {
      // Create mock rankings service
      mockRankingsService = new MockedRankingsService(
        {} as any
      ) as jest.Mocked<RankingsService>;

      mockRankingsService.getRankingsOverTime = jest.fn().mockResolvedValue({
        snapshots: [
          {
            period: '2024-01',
            timestamp: 1704067200000,
            rankings: [
              { name: 'Artist 1', count: 10, rank: 1 },
              { name: 'Artist 2', count: 5, rank: 2 },
            ],
          },
        ],
        type: 'artists',
        topN: 10,
      });

      // Create Express app with rankings service
      appWithRankings = express();
      appWithRankings.use(helmet());
      appWithRankings.use(cors());
      appWithRankings.use(express.json());

      appWithRankings.use(
        '/api/v1/stats',
        createStatsRouter(
          mockFileStorage,
          mockAuthService,
          mockStatsService,
          undefined,
          undefined,
          undefined,
          undefined,
          mockRankingsService
        )
      );
    });

    it('should return 501 when rankings service is not available', async () => {
      // Use app without rankings service
      const response = await request(app).get(
        '/api/v1/stats/rankings-over-time'
      );

      expect(response.status).toBe(501);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Rankings service not available');
    });

    it('should return rankings over time with default parameters', async () => {
      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time'
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.type).toBe('artists');
      expect(response.body.data.topN).toBe(10);
      expect(response.body.data.snapshots).toHaveLength(1);
      expect(mockRankingsService.getRankingsOverTime).toHaveBeenCalledWith(
        'artists',
        10,
        undefined,
        undefined
      );
    });

    it('should accept type query parameter', async () => {
      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?type=tracks'
      );

      expect(response.status).toBe(200);
      expect(mockRankingsService.getRankingsOverTime).toHaveBeenCalledWith(
        'tracks',
        10,
        undefined,
        undefined
      );
    });

    it('should accept topN query parameter', async () => {
      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?topN=20'
      );

      expect(response.status).toBe(200);
      expect(mockRankingsService.getRankingsOverTime).toHaveBeenCalledWith(
        'artists',
        20,
        undefined,
        undefined
      );
    });

    it('should accept startDate and endDate parameters', async () => {
      const startDate = 1704067200000;
      const endDate = 1735689600000;

      const response = await request(appWithRankings).get(
        `/api/v1/stats/rankings-over-time?startDate=${startDate}&endDate=${endDate}`
      );

      expect(response.status).toBe(200);
      expect(mockRankingsService.getRankingsOverTime).toHaveBeenCalledWith(
        'artists',
        10,
        startDate,
        endDate
      );
    });

    it('should return 400 for invalid type', async () => {
      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?type=invalid'
      );

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid type');
    });

    it('should use default topN when given 0', async () => {
      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?topN=0'
      );

      // topN=0 is falsy, so || 10 makes it default to 10
      expect(response.status).toBe(200);
      expect(mockRankingsService.getRankingsOverTime).toHaveBeenCalledWith(
        'artists',
        10,
        undefined,
        undefined
      );
    });

    it('should return 400 for topN greater than 50', async () => {
      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?topN=51'
      );

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid topN');
    });

    it('should use default topN when given non-numeric value', async () => {
      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?topN=abc'
      );

      // parseInt('abc') returns NaN, which is falsy, so || 10 makes it default to 10
      expect(response.status).toBe(200);
      expect(mockRankingsService.getRankingsOverTime).toHaveBeenCalledWith(
        'artists',
        10,
        undefined,
        undefined
      );
    });

    it('should handle errors gracefully', async () => {
      mockRankingsService.getRankingsOverTime.mockRejectedValue(
        new Error('Rankings error')
      );

      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time'
      );

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Rankings error');
    });

    it('should return albums rankings', async () => {
      mockRankingsService.getRankingsOverTime.mockResolvedValue({
        snapshots: [
          {
            period: '2024-01',
            timestamp: 1704067200000,
            rankings: [
              { name: 'Album 1', artist: 'Artist 1', count: 10, rank: 1 },
              { name: 'Album 2', artist: 'Artist 2', count: 5, rank: 2 },
            ],
          },
        ],
        type: 'albums',
        topN: 10,
      });

      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?type=albums'
      );

      expect(response.status).toBe(200);
      expect(response.body.data.type).toBe('albums');
      expect(response.body.data.snapshots[0].rankings[0].artist).toBe(
        'Artist 1'
      );
    });

    it('should return tracks rankings', async () => {
      mockRankingsService.getRankingsOverTime.mockResolvedValue({
        snapshots: [
          {
            period: '2024-01',
            timestamp: 1704067200000,
            rankings: [
              { name: 'Track 1', artist: 'Artist 1', count: 10, rank: 1 },
              { name: 'Track 2', artist: 'Artist 2', count: 5, rank: 2 },
            ],
          },
        ],
        type: 'tracks',
        topN: 10,
      });

      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time?type=tracks'
      );

      expect(response.status).toBe(200);
      expect(response.body.data.type).toBe('tracks');
      expect(response.body.data.snapshots[0].rankings[0].artist).toBe(
        'Artist 1'
      );
    });

    it('should handle empty snapshots', async () => {
      mockRankingsService.getRankingsOverTime.mockResolvedValue({
        snapshots: [],
        type: 'artists',
        topN: 10,
      });

      const response = await request(appWithRankings).get(
        '/api/v1/stats/rankings-over-time'
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.snapshots).toEqual([]);
    });

    it('should accept all query parameters together', async () => {
      const startDate = 1704067200000;
      const endDate = 1735689600000;

      const response = await request(appWithRankings).get(
        `/api/v1/stats/rankings-over-time?type=albums&topN=15&startDate=${startDate}&endDate=${endDate}`
      );

      expect(response.status).toBe(200);
      expect(mockRankingsService.getRankingsOverTime).toHaveBeenCalledWith(
        'albums',
        15,
        startDate,
        endDate
      );
    });
  });

  describe('GET /api/v1/stats/new-artists/details', () => {
    beforeEach(() => {
      mockStatsService.getNewArtistsDetails = jest.fn().mockResolvedValue([
        {
          artist: 'Artist 1',
          firstPlayed: 1704067200000,
          playCount: 5,
        },
        {
          artist: 'Artist 2',
          firstPlayed: 1706745600000,
          playCount: 3,
        },
      ]);
    });

    it('should return detailed list of new artists', async () => {
      const response = await request(app).get(
        '/api/v1/stats/new-artists/details'
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.data[0]).toEqual({
        artist: 'Artist 1',
        firstPlayed: 1704067200000,
        playCount: 5,
      });
    });

    it('should return empty array when no new artists', async () => {
      mockStatsService.getNewArtistsDetails = jest.fn().mockResolvedValue([]);

      const response = await request(app).get(
        '/api/v1/stats/new-artists/details'
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual([]);
    });

    it('should handle errors', async () => {
      mockStatsService.getNewArtistsDetails = jest
        .fn()
        .mockRejectedValue(new Error('Database error'));

      const response = await request(app).get(
        '/api/v1/stats/new-artists/details'
      );

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Database error');
    });
  });

  describe('GET /api/v1/stats/hourly-distribution', () => {
    it('should return 200 with hourly distribution data', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/hourly-distribution'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.distribution).toHaveLength(24);
      expect(response.body.data.peakHour).toBe(21);
      expect(response.body.data.totalScrobbles).toBe(380);
      expect(response.body.data.insight).toBe('evening');
      expect(mockStatsService.getHourlyDistribution).toHaveBeenCalled();
    });

    it('should return distribution with correct hour range (0-23)', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/hourly-distribution'
      );

      // Assert
      const distribution = response.body.data.distribution;
      expect(distribution[0].hour).toBe(0);
      expect(distribution[23].hour).toBe(23);
      distribution.forEach(
        (point: { hour: number; count: number }, index: number) => {
          expect(point.hour).toBe(index);
          expect(typeof point.count).toBe('number');
        }
      );
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getHourlyDistribution.mockRejectedValue(
        new Error('Hourly distribution error')
      );

      // Act
      const response = await request(app).get(
        '/api/v1/stats/hourly-distribution'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Hourly distribution error');
    });
  });

  describe('GET /api/v1/stats/day-of-week-distribution', () => {
    it('should return 200 with day-of-week distribution data', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/day-of-week-distribution'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.distribution).toHaveLength(7);
      expect(response.body.data.peakDay).toBe(6);
      expect(response.body.data.weekdayAvg).toBe(56);
      expect(response.body.data.weekendAvg).toBe(85);
      expect(response.body.data.insight).toBe('weekend');
      expect(mockStatsService.getDayOfWeekDistribution).toHaveBeenCalled();
    });

    it('should return distribution with correct day range (0-6)', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/day-of-week-distribution'
      );

      // Assert
      const distribution = response.body.data.distribution;
      expect(distribution[0].day).toBe(0);
      expect(distribution[0].dayName).toBe('Sunday');
      expect(distribution[6].day).toBe(6);
      expect(distribution[6].dayName).toBe('Saturday');
      distribution.forEach(
        (point: { day: number; dayName: string; count: number }) => {
          expect(typeof point.day).toBe('number');
          expect(typeof point.dayName).toBe('string');
          expect(typeof point.count).toBe('number');
        }
      );
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getDayOfWeekDistribution.mockRejectedValue(
        new Error('Day-of-week distribution error')
      );

      // Act
      const response = await request(app).get(
        '/api/v1/stats/day-of-week-distribution'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Day-of-week distribution error');
    });
  });

  describe('GET /api/v1/stats/heatmap/:date', () => {
    it('should return 200 with albums for a valid date', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/heatmap/2024-06-15'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.date).toBe('2024-06-15');
      expect(response.body.data.totalScrobbles).toBe(12);
      expect(response.body.data.albums).toHaveLength(2);
      expect(mockStatsService.getAlbumsForDate).toHaveBeenCalledWith(
        '2024-06-15'
      );
    });

    it('should return 400 for invalid date format', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/heatmap/invalid');

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid date format');
    });

    it('should return 400 for partial date format', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/heatmap/2024-06');

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getAlbumsForDate.mockRejectedValue(
        new Error('Albums for date error')
      );

      // Act
      const response = await request(app).get(
        '/api/v1/stats/heatmap/2024-06-15'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Albums for date error');
    });
  });

  describe('GET /api/v1/stats/on-this-day', () => {
    it('should return 200 with on-this-day data using defaults', async () => {
      // Act
      const response = await request(app).get('/api/v1/stats/on-this-day');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('date');
      expect(response.body.data).toHaveProperty('years');
      expect(mockStatsService.getOnThisDay).toHaveBeenCalled();
    });

    it('should accept month and day query parameters', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/on-this-day?month=6&day=15'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(mockStatsService.getOnThisDay).toHaveBeenCalledWith(6, 15);
    });

    it('should return 400 for invalid month', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/on-this-day?month=13'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid month');
    });

    it('should return 400 for month of 0', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/on-this-day?month=0'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid month');
    });

    it('should return 400 for invalid day', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/on-this-day?day=32'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid day');
    });

    it('should return 400 for non-numeric month', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/stats/on-this-day?month=abc'
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid month');
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockStatsService.getOnThisDay.mockRejectedValue(
        new Error('On this day error')
      );

      // Act
      const response = await request(app).get('/api/v1/stats/on-this-day');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('On this day error');
    });
  });

  describe('GET /api/v1/stats/genres', () => {
    let appWithGenres: express.Application;
    let mockGenreService: jest.Mocked<GenreAnalysisService>;

    beforeEach(() => {
      mockGenreService = new MockedGenreAnalysisService(
        {} as any,
        {} as any,
        {} as any
      ) as jest.Mocked<GenreAnalysisService>;

      mockGenreService.getGenreDistribution = jest.fn().mockResolvedValue({
        genres: [
          { name: 'rock', weight: 0.35, artistCount: 15 },
          { name: 'electronic', weight: 0.25, artistCount: 10 },
          { name: 'indie', weight: 0.2, artistCount: 8 },
        ],
        totalArtistsAnalyzed: 30,
        lastUpdated: 1704067200000,
      });

      appWithGenres = express();
      appWithGenres.use(helmet());
      appWithGenres.use(cors());
      appWithGenres.use(express.json());

      appWithGenres.use(
        '/api/v1/stats',
        createStatsRouter(
          mockFileStorage,
          mockAuthService,
          mockStatsService,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          mockGenreService
        )
      );
    });

    it('should return 501 when genre service is not available', async () => {
      // Use app without genre service
      const response = await request(app).get('/api/v1/stats/genres');

      expect(response.status).toBe(501);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain(
        'Genre analysis service not available'
      );
    });

    it('should return 200 with genre distribution data', async () => {
      // Act
      const response = await request(appWithGenres).get('/api/v1/stats/genres');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.genres).toHaveLength(3);
      expect(response.body.data.genres[0].name).toBe('rock');
      expect(response.body.data.genres[0].weight).toBe(0.35);
      expect(response.body.data.totalArtistsAnalyzed).toBe(30);
      expect(mockGenreService.getGenreDistribution).toHaveBeenCalledWith(
        50,
        10
      );
    });

    it('should accept limit and maxTags query parameters', async () => {
      // Act
      const response = await request(appWithGenres).get(
        '/api/v1/stats/genres?limit=25&maxTags=5'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(mockGenreService.getGenreDistribution).toHaveBeenCalledWith(25, 5);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockGenreService.getGenreDistribution.mockRejectedValue(
        new Error('Genre analysis error')
      );

      // Act
      const response = await request(appWithGenres).get('/api/v1/stats/genres');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Genre analysis error');
    });
  });

  describe('Dashboard recent albums mapping service integration', () => {
    let dashboardApp: express.Application;
    let dashboardFileStorage: jest.Mocked<FileStorage>;
    let dashboardAuthService: jest.Mocked<AuthService>;
    let dashboardStatsService: jest.Mocked<StatsService>;
    let dashboardHistoryStorage: jest.Mocked<ScrobbleHistoryStorage>;
    let dashboardMappingService: jest.Mocked<MappingService>;

    const MockedHistoryStorage = ScrobbleHistoryStorage as jest.MockedClass<
      typeof ScrobbleHistoryStorage
    >;
    const MockedMappingService = MappingService as jest.MockedClass<
      typeof MappingService
    >;

    beforeEach(() => {
      jest.clearAllMocks();

      dashboardFileStorage = new MockedFileStorage(
        'test'
      ) as jest.Mocked<FileStorage>;
      dashboardAuthService = new MockedAuthService(
        dashboardFileStorage
      ) as jest.Mocked<AuthService>;
      dashboardStatsService = new MockedStatsService(
        dashboardFileStorage,
        {} as any
      ) as jest.Mocked<StatsService>;
      dashboardHistoryStorage = new MockedHistoryStorage(
        dashboardFileStorage
      ) as jest.Mocked<ScrobbleHistoryStorage>;
      dashboardMappingService = new MockedMappingService(
        dashboardFileStorage
      ) as jest.Mocked<MappingService>;

      // Auth setup
      dashboardAuthService.getUserSettings = jest.fn().mockResolvedValue({
        discogs: { username: 'testuser' },
        lastfm: {},
        preferences: {
          defaultTimestamp: 'now' as const,
          batchSize: 50,
          autoScrobble: false,
        },
      });

      // Stats mocks - needed for dashboard quick stats
      dashboardStatsService.calculateStreaks = jest.fn().mockResolvedValue({
        currentStreak: 0,
        longestStreak: 0,
      });
      dashboardStatsService.getScrobbleCounts = jest.fn().mockResolvedValue({
        today: 0,
        thisWeek: 0,
        thisMonth: 0,
        thisYear: 0,
        allTime: 0,
      });
      dashboardStatsService.getListeningHours = jest.fn().mockResolvedValue({
        today: 0,
        thisWeek: 0,
        thisMonth: 0,
      });
      dashboardStatsService.getNewArtistsThisMonth = jest
        .fn()
        .mockResolvedValue(0);
      dashboardStatsService.getMilestones = jest.fn().mockResolvedValue({
        total: 0,
        nextMilestone: 1000,
        scrobblesToNext: 1000,
        progressPercent: 0,
        history: [],
      });
      dashboardStatsService.getCollectionCoverage = jest
        .fn()
        .mockResolvedValue({
          thisMonth: 0,
          thisYear: 0,
          allTime: 0,
          days30: 0,
          days90: 0,
          days365: 0,
          albumsPlayedThisMonth: 0,
          albumsPlayedThisYear: 0,
          albumsPlayedAllTime: 0,
          albumsPlayedDays30: 0,
          albumsPlayedDays90: 0,
          albumsPlayedDays365: 0,
          totalAlbums: 0,
        });
      dashboardStatsService.getDustyCorners = jest.fn().mockResolvedValue([]);
      dashboardStatsService.getTopArtists = jest.fn().mockResolvedValue([]);
      dashboardStatsService.getTopAlbums = jest.fn().mockResolvedValue([]);
      // Ownership is decided by StatsService (play identity); stand in with
      // an exact-title match on the collection it's given
      dashboardStatsService.ownedRecordsOf = jest
        .fn()
        .mockImplementation(
          async (
            albums: Array<{ artist: string; album: string }>,
            collection: Array<{ release: { title: string } }>
          ) =>
            albums.map(a =>
              collection.find(
                item => item.release.title.toLowerCase() === a.album
              )
            )
        );

      // History storage mocks
      dashboardHistoryStorage.getRecentlyPlayedAlbums = jest
        .fn()
        .mockResolvedValue([]);
      dashboardHistoryStorage.getOldestScrobbleDate = jest
        .fn()
        .mockResolvedValue(null);
      dashboardHistoryStorage.fuzzyNormalizeKey = jest
        .fn()
        .mockImplementation((artist: string, album: string) => {
          const norm = (s: string) =>
            s
              .replace(/\s*\(\d+\)\s*$/g, '')
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '');
          return `${norm(artist)}|${norm(album)}`;
        });
    });

    const createDashboardApp = (
      withMappingService = true
    ): express.Application => {
      const testApp = express();
      testApp.use(helmet());
      testApp.use(cors());
      testApp.use(express.json());
      testApp.use((_req, res, next) => {
        res.set('Connection', 'close');
        next();
      });

      testApp.use(
        '/api/v1/stats',
        createStatsRouter(
          dashboardFileStorage,
          dashboardAuthService,
          dashboardStatsService,
          dashboardHistoryStorage,
          undefined, // wishlistService
          undefined, // sellerMonitoringService
          undefined, // analyticsService
          undefined, // rankingsService
          withMappingService ? dashboardMappingService : undefined
        )
      );

      return testApp;
    };

    it('shows a recent album as owned when StatsService finds its record (e.g. through a mapping)', async () => {
      // Arrange
      dashboardHistoryStorage.getRecentlyPlayedAlbums.mockResolvedValue([
        {
          artist: 'hail mary mallon',
          album: 'bestiary (bonus track version)',
          playCount: 10,
          lastPlayed: Math.floor(Date.now() / 1000),
        },
      ]);

      const collectionPage = {
        data: [
          {
            id: 1,
            date_added: '2024-01-15T00:00:00Z',
            rating: 0,
            release: {
              id: 999,
              artist: 'Hail Mary Mallon',
              title: 'Bestiary',
              year: 2014,
              format: ['Vinyl'],
              label: ['Rhymesayers'],
              cover_image: 'https://example.com/bestiary.jpg',
              resource_url: 'https://api.discogs.com/releases/999',
            },
          },
        ],
        timestamp: Date.now(),
      };

      // loadCollection reads pages keyed by collections/{username}-page-{n}.json
      dashboardFileStorage.readJSON = jest
        .fn()
        .mockImplementation((key: string) => {
          if (key === 'collections/testuser-page-1.json')
            return Promise.resolve(collectionPage);
          return Promise.resolve(null);
        });

      // Mapping service maps Discogs -> Last.fm names
      dashboardMappingService.getAllAlbumMappings = jest
        .fn()
        .mockResolvedValue([
          {
            historyArtist: 'hail mary mallon',
            historyAlbum: 'bestiary (bonus track version)',
            collectionId: 999,
            collectionArtist: 'Hail Mary Mallon',
            collectionAlbum: 'Bestiary',
            createdAt: Date.now(),
          },
        ]);

      // Play identity follows the mapping to the record
      dashboardStatsService.ownedRecordsOf.mockResolvedValue([
        collectionPage.data[0] as never,
      ]);
      dashboardApp = createDashboardApp(true);

      // Act
      const response = await request(dashboardApp).get(
        '/api/v1/stats/dashboard'
      );

      // Assert
      expect(response.status).toBe(200);
      // The route asks StatsService, with the recent albums and the collection
      expect(dashboardStatsService.ownedRecordsOf).toHaveBeenCalledWith(
        [expect.objectContaining({ album: 'bestiary (bonus track version)' })],
        [expect.objectContaining({ id: 1 })]
      );

      const recentAlbums = response.body.data.recentAlbums;
      expect(recentAlbums).toHaveLength(1);
      expect(recentAlbums[0].inCollection).toBe(true);
      expect(recentAlbums[0].releaseId).toBe(999);
      expect(recentAlbums[0].coverUrl).toBe('https://example.com/bestiary.jpg');
    });

    it('shows a recent album as owned by its own name without a mapping service', async () => {
      // Arrange
      dashboardHistoryStorage.getRecentlyPlayedAlbums.mockResolvedValue([
        {
          artist: 'radiohead',
          album: 'ok computer',
          playCount: 20,
          lastPlayed: Math.floor(Date.now() / 1000),
        },
      ]);

      const collectionPage = {
        data: [
          {
            id: 1,
            date_added: '2024-01-15T00:00:00Z',
            rating: 0,
            release: {
              id: 456,
              artist: 'Radiohead',
              title: 'OK Computer',
              year: 1997,
              format: ['Vinyl'],
              label: ['Parlophone'],
              cover_image: 'https://example.com/okc.jpg',
              resource_url: 'https://api.discogs.com/releases/456',
            },
          },
        ],
        timestamp: Date.now(),
      };

      dashboardFileStorage.readJSON = jest
        .fn()
        .mockImplementation((key: string) => {
          if (key === 'collections/testuser-page-1.json')
            return Promise.resolve(collectionPage);
          return Promise.resolve(null);
        });

      // Create app WITHOUT mapping service
      dashboardApp = createDashboardApp(false);

      // Act
      const response = await request(dashboardApp).get(
        '/api/v1/stats/dashboard'
      );

      // Assert
      expect(response.status).toBe(200);
      const recentAlbums = response.body.data.recentAlbums;
      expect(recentAlbums).toHaveLength(1);
      // Should still match via fuzzy normalization since names are the same
      expect(recentAlbums[0].inCollection).toBe(true);
      expect(recentAlbums[0].releaseId).toBe(456);
    });
  });
});
