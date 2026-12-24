import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import request from 'supertest';

import createSuggestionsRouter from '../../../src/backend/routes/suggestions';
import { AnalyticsService } from '../../../src/backend/services/analyticsService';
import { artistMappingService } from '../../../src/backend/services/artistMappingService';
import { ArtistNameResolver } from '../../../src/backend/services/artistNameResolver';
import { AuthService } from '../../../src/backend/services/authService';
import { DiscogsService } from '../../../src/backend/services/discogsService';
import { HiddenItemService } from '../../../src/backend/services/hiddenItemService';
import { MappingService } from '../../../src/backend/services/mappingService';
import { OllamaService } from '../../../src/backend/services/ollamaService';
import { PlayIdentityService } from '../../../src/backend/services/playIdentity/service';
import { ScrobbleHistoryStorage } from '../../../src/backend/services/scrobbleHistoryStorage';
import { ScrobbleHistorySyncService } from '../../../src/backend/services/scrobbleHistorySyncService';
import { StatsService } from '../../../src/backend/services/statsService';
import {
  SuggestionService,
  DEFAULT_WEIGHTS,
} from '../../../src/backend/services/suggestionService';
import { TrackMappingService } from '../../../src/backend/services/trackMappingService';
import { FileStorage } from '../../../src/backend/utils/fileStorage';
import { TrackMapping } from '../../../src/shared/types';
import { trackMatchKey } from '../../../src/shared/utils/trackNormalization';

// Mock dependencies
jest.mock('../../../src/backend/services/authService');
jest.mock('../../../src/backend/services/discogsService');
jest.mock('../../../src/backend/services/scrobbleHistoryStorage');
jest.mock('../../../src/backend/services/scrobbleHistorySyncService');
jest.mock('../../../src/backend/services/analyticsService');
jest.mock('../../../src/backend/services/suggestionService');
jest.mock('../../../src/backend/services/mappingService');
// The class is mocked; its pure helpers stay real (play identity uses them)
jest.mock('../../../src/backend/services/trackMappingService', () => {
  const actual = jest.requireActual(
    '../../../src/backend/services/trackMappingService'
  );
  return {
    ...jest.createMockFromModule<typeof actual>(
      '../../../src/backend/services/trackMappingService'
    ),
    createTrackMapper: actual.createTrackMapper,
    trackMappingAlbumKey: actual.trackMappingAlbumKey,
  };
});
jest.mock('../../../src/backend/services/hiddenItemService');
jest.mock('../../../src/backend/services/statsService');
jest.mock('../../../src/backend/utils/fileStorage');
jest.mock('../../../src/backend/services/ollamaService');

const MockedAuthService = AuthService as jest.MockedClass<typeof AuthService>;
const MockedDiscogsService = DiscogsService as jest.MockedClass<
  typeof DiscogsService
>;
const MockedFileStorage = FileStorage as jest.MockedClass<typeof FileStorage>;
const MockedHistoryStorage = ScrobbleHistoryStorage as jest.MockedClass<
  typeof ScrobbleHistoryStorage
>;
const MockedSyncService = ScrobbleHistorySyncService as jest.MockedClass<
  typeof ScrobbleHistorySyncService
>;
const MockedAnalyticsService = AnalyticsService as jest.MockedClass<
  typeof AnalyticsService
>;
const MockedSuggestionService = SuggestionService as jest.MockedClass<
  typeof SuggestionService
>;
const MockedMappingService = MappingService as jest.MockedClass<
  typeof MappingService
>;
const MockedTrackMappingService = TrackMappingService as jest.MockedClass<
  typeof TrackMappingService
>;
const MockedHiddenItemService = HiddenItemService as jest.MockedClass<
  typeof HiddenItemService
>;
const MockedStatsService = StatsService as jest.MockedClass<
  typeof StatsService
>;
const MockedOllamaService = OllamaService as jest.MockedClass<
  typeof OllamaService
>;

describe('Suggestions Routes', () => {
  /** History index with these albums' plays */
  const useHistory = (
    albums: Record<string, Array<{ timestamp: number; track?: string }>>
  ) => {
    mockHistoryStorage.getIndex = jest.fn().mockResolvedValue({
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
      lastSyncTimestamp: 1,
      oldestScrobbleDate: 0,
    });
  };
  /** Track mappings, as the track mapping service would load them */
  const useTrackMappings = (mappings: TrackMapping[]) => {
    const key = (artist: string, album: string, track: string) =>
      [artist, album, track].map(trackMatchKey).join('|');
    const byKey = new Map(
      mappings.map(m => [
        key(m.historyArtist, m.historyAlbum, m.historyTrack),
        m,
      ])
    );
    mockTrackMappingService.getAllTrackMappings = jest
      .fn()
      .mockResolvedValue(mappings);
    mockTrackMappingService.createLookup = jest
      .fn()
      .mockResolvedValue(
        (artist: string, album: string, track: string) =>
          byKey.get(key(artist, album, track)) ?? null
      );
  };

  let app: express.Application;
  let mockFileStorage: jest.Mocked<FileStorage>;
  let mockAuthService: jest.Mocked<AuthService>;
  let mockDiscogsService: jest.Mocked<DiscogsService>;
  let mockHistoryStorage: jest.Mocked<ScrobbleHistoryStorage>;
  let mockSyncService: jest.Mocked<ScrobbleHistorySyncService>;
  let mockAnalyticsService: jest.Mocked<AnalyticsService>;
  let mockSuggestionService: jest.Mocked<SuggestionService>;
  let mockMappingService: jest.Mocked<MappingService>;
  let mockTrackMappingService: jest.Mocked<TrackMappingService>;
  let mockHiddenItemService: jest.Mocked<HiddenItemService>;
  let mockStatsService: jest.Mocked<StatsService>;

  beforeEach(() => {
    jest.clearAllMocks();

    // Create mock instances
    mockFileStorage = new MockedFileStorage('test') as jest.Mocked<FileStorage>;
    mockAuthService = new MockedAuthService(
      mockFileStorage
    ) as jest.Mocked<AuthService>;
    mockDiscogsService = new MockedDiscogsService(
      mockFileStorage,
      mockAuthService
    ) as jest.Mocked<DiscogsService>;
    mockHistoryStorage = new MockedHistoryStorage(
      mockFileStorage
    ) as jest.Mocked<ScrobbleHistoryStorage>;
    mockSyncService = new MockedSyncService(
      mockFileStorage,
      mockAuthService
    ) as jest.Mocked<ScrobbleHistorySyncService>;
    mockAnalyticsService = new MockedAnalyticsService(
      mockHistoryStorage,
      {} as any
    ) as jest.Mocked<AnalyticsService>;
    mockSuggestionService = new MockedSuggestionService(
      mockAnalyticsService,
      mockHistoryStorage
    ) as jest.Mocked<SuggestionService>;
    mockMappingService = new MockedMappingService(
      mockFileStorage
    ) as jest.Mocked<MappingService>;
    mockTrackMappingService = new MockedTrackMappingService(
      mockFileStorage
    ) as jest.Mocked<TrackMappingService>;
    mockTrackMappingService.getMappingsForAlbum.mockResolvedValue([]);
    mockHiddenItemService = new MockedHiddenItemService(
      mockFileStorage
    ) as jest.Mocked<HiddenItemService>;
    mockStatsService = new MockedStatsService(
      mockFileStorage,
      mockHistoryStorage
    ) as jest.Mocked<StatsService>;
    mockStatsService.clearForgottenFavoritesCache = jest.fn();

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
    mockFileStorage.writeJSON = jest.fn().mockResolvedValue(undefined);
    mockFileStorage.writeJSONWithBackup = jest
      .fn()
      .mockResolvedValue(undefined);

    mockSuggestionService.getSuggestions = jest.fn().mockResolvedValue([]);
    mockSuggestionService.dismissSuggestion = jest.fn();
    mockSuggestionService.clearSuggestionMemory = jest.fn();

    mockAnalyticsService.getAnalyticsSummary = jest.fn().mockResolvedValue({
      hasHistory: false,
      totalScrobbles: 0,
      uniqueAlbums: 0,
      uniqueArtists: 0,
      topArtists: [],
      listeningPatterns: { peakHour: 20, peakDay: 'Saturday' },
    });

    mockAnalyticsService.getMissingAlbums = jest.fn().mockResolvedValue([]);
    mockAnalyticsService.getMissingArtists = jest.fn().mockResolvedValue([]);

    mockSyncService.getSyncStatus = jest.fn().mockReturnValue({
      status: 'idle',
      progress: 0,
      currentPage: 0,
      totalPages: 0,
      scrobblesFetched: 0,
      totalScrobbles: 0,
    });
    mockSyncService.getSyncSettings = jest.fn().mockReturnValue({
      autoSyncOnStartup: true,
      syncPace: 'normal',
    });
    mockSyncService.saveSyncSettings = jest.fn().mockResolvedValue(undefined);
    mockSyncService.startFullSync = jest.fn().mockResolvedValue(undefined);
    mockSyncService.startIncrementalSync = jest
      .fn()
      .mockResolvedValue(undefined);
    mockSyncService.pauseSync = jest.fn();
    mockSyncService.resumeSync = jest.fn().mockResolvedValue(undefined);
    mockSyncService.clearIndex = jest.fn().mockResolvedValue(undefined);
    mockSyncService.getHistoryIndex = jest.fn().mockResolvedValue(null);

    mockHistoryStorage.getStorageStats = jest.fn().mockResolvedValue({
      totalScrobbles: 0,
      totalAlbums: 0,
      oldestScrobble: null,
      newestScrobble: null,
      lastSync: null,
      estimatedSizeBytes: 0,
    });

    // Setup OllamaService mock - mocks the prototype methods
    MockedOllamaService.prototype.getAvailableModels = jest
      .fn()
      .mockResolvedValue([
        { name: 'mistral', size: 4100000000, modifiedAt: '2024-01-01' },
        { name: 'llama3', size: 4700000000, modifiedAt: '2024-01-01' },
      ]);
    MockedOllamaService.prototype.checkConnection = jest
      .fn()
      .mockResolvedValue({ connected: true });
    MockedOllamaService.prototype.getSettings = jest.fn().mockReturnValue({
      enabled: false,
      baseUrl: 'http://localhost:11434',
      model: 'mistral',
      timeout: 30000,
    });
    MockedOllamaService.prototype.updateSettings = jest.fn();
    MockedOllamaService.prototype.generate = jest.fn().mockResolvedValue({
      response: 'Mock AI response',
      context: [],
    });

    // Setup MappingService mocks
    mockMappingService.getAllAlbumMappingsForCollection = jest
      .fn()
      .mockResolvedValue([]);
    mockMappingService.getAllAlbumMappings = jest.fn().mockResolvedValue([]);

    // Plays are resolved by a real play identity service over the history
    // and mapping fakes; tests set the history with useHistory()
    mockHistoryStorage.getIndex = jest.fn().mockResolvedValue(null);
    mockHistoryStorage.fuzzyNormalizeKey = jest.fn(
      (artist: string, album: string) =>
        `${artist.toLowerCase().trim()}|${album
          .toLowerCase()
          .replace(/\s*\(deluxe edition\)$/, '')
          .trim()}`
    );
    useTrackMappings([]);
    const playIdentity = new PlayIdentityService(mockHistoryStorage);
    playIdentity.setMappingService(mockMappingService);
    playIdentity.setTrackMappingService(mockTrackMappingService);
    mockStatsService.getPlayIdentityService = jest
      .fn()
      .mockReturnValue(playIdentity);

    // Create Express app
    app = express();
    app.use(helmet());
    app.use(cors());
    app.use(express.json());
    app.use((_req, res, next) => {
      res.set('Connection', 'close');
      next();
    });

    // Mount suggestions routes
    app.use(
      '/api/v1/suggestions',
      createSuggestionsRouter(
        mockFileStorage,
        mockAuthService,
        mockDiscogsService,
        mockHistoryStorage,
        mockSyncService,
        mockAnalyticsService,
        mockSuggestionService,
        mockMappingService,
        mockTrackMappingService,
        mockHiddenItemService,
        mockStatsService
      )
    );
  });

  describe('GET /api/v1/suggestions', () => {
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
      const response = await request(app).get('/api/v1/suggestions');

      // Assert
      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('authentication required');
    });

    it('should return empty array when no collection items', async () => {
      // Arrange
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      const response = await request(app).get('/api/v1/suggestions');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual([]);
    });

    it('should return suggestions when collection exists', async () => {
      // Arrange
      const mockCollection = {
        data: [
          { id: 1, release: { id: 1, title: 'Album 1', artist: 'Artist 1' } },
          { id: 2, release: { id: 2, title: 'Album 2', artist: 'Artist 2' } },
        ],
        timestamp: Date.now(),
      };

      mockFileStorage.readJSON
        .mockResolvedValueOnce(null) // settings file
        .mockResolvedValueOnce(mockCollection) // first page
        .mockResolvedValueOnce(null); // no more pages

      mockSuggestionService.getSuggestions.mockResolvedValue([
        {
          album: mockCollection.data[0] as any,
          score: 0.8,
          factors: {} as any,
          reason: 'Test reason',
        },
      ]);

      // Act
      const response = await request(app).get('/api/v1/suggestions?count=5');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(mockSuggestionService.getSuggestions).toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/suggestions/dismiss', () => {
    it('should dismiss a suggestion', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/dismiss')
        .send({ albumId: 123 });

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSuggestionService.dismissSuggestion).toHaveBeenCalledWith(123);
    });

    it('should return 400 when albumId is missing', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/dismiss')
        .send({});

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Album ID is required');
    });

    it('should return 400 when albumId is not a number', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/dismiss')
        .send({ albumId: 'not-a-number' });

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });
  });

  describe('POST /api/v1/suggestions/refresh', () => {
    it('should clear suggestion memory', async () => {
      // Act
      const response = await request(app).post('/api/v1/suggestions/refresh');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSuggestionService.clearSuggestionMemory).toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/suggestions/settings', () => {
    it('should return default settings when none exist', async () => {
      // Arrange
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      const response = await request(app).get('/api/v1/suggestions/settings');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.weights).toEqual(DEFAULT_WEIGHTS);
    });

    it('should return saved settings', async () => {
      // Arrange
      const savedSettings = {
        weights: { ...DEFAULT_WEIGHTS, recencyGap: 2.0 },
        excludeRecentlyPlayed: true,
        preferNeverPlayed: true,
      };
      mockFileStorage.readJSON.mockResolvedValue(savedSettings);

      // Act
      const response = await request(app).get('/api/v1/suggestions/settings');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.data).toEqual(savedSettings);
    });
  });

  describe('POST /api/v1/suggestions/settings', () => {
    it('should save settings', async () => {
      // Arrange
      const newSettings = {
        weights: { ...DEFAULT_WEIGHTS, neverPlayed: 2.0 },
        excludeRecentlyPlayed: true,
        preferNeverPlayed: false,
      };

      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/settings')
        .send(newSettings);

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalled();
    });

    it('should use defaults when weights not provided', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/settings')
        .send({});

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.data.weights).toEqual(DEFAULT_WEIGHTS);
    });
  });

  describe('GET /api/v1/suggestions/settings/defaults', () => {
    it('should return default settings', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/settings/defaults'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.weights).toEqual(DEFAULT_WEIGHTS);
    });
  });

  describe('GET /api/v1/suggestions/analytics', () => {
    it('should return analytics summary', async () => {
      // Act
      const response = await request(app).get('/api/v1/suggestions/analytics');

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockAnalyticsService.getAnalyticsSummary).toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/suggestions/history/status', () => {
    it('should return sync and storage status', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/history/status'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.sync.status).toBe('idle');
      expect(response.body.data.storage).toBeDefined();
    });
  });

  describe('GET /api/v1/suggestions/history/sync/settings', () => {
    it('should return sync settings', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/history/sync/settings'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.autoSyncOnStartup).toBe(true);
    });
  });

  describe('POST /api/v1/suggestions/history/sync/settings', () => {
    it('should update sync settings', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/settings')
        .send({ autoSyncOnStartup: false, syncPace: 'fast' });

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSyncService.saveSyncSettings).toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/suggestions/history/sync/start', () => {
    it('should start full sync when incremental is false', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/start')
        .send({ incremental: false });

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSyncService.startFullSync).toHaveBeenCalled();
    });

    it('should start incremental sync when incremental is true', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/start')
        .send({ incremental: true });

      // Assert
      expect(response.status).toBe(200);
      expect(mockSyncService.startIncrementalSync).toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/suggestions/history/sync/pause', () => {
    it('should pause sync', async () => {
      // Act
      const response = await request(app).post(
        '/api/v1/suggestions/history/sync/pause'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSyncService.pauseSync).toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/suggestions/history/sync/resume', () => {
    it('should resume sync', async () => {
      // Act
      const response = await request(app).post(
        '/api/v1/suggestions/history/sync/resume'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSyncService.resumeSync).toHaveBeenCalled();
    });
  });

  describe('DELETE /api/v1/suggestions/history/index', () => {
    it('should clear history index', async () => {
      // Act
      const response = await request(app).delete(
        '/api/v1/suggestions/history/index'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSyncService.clearIndex).toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/suggestions/discovery/missing-albums', () => {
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
        '/api/v1/suggestions/discovery/missing-albums'
      );

      // Assert
      expect(response.status).toBe(401);
    });

    it('should return missing albums', async () => {
      // Arrange
      const mockCollection = {
        data: [{ id: 1, release: { id: 1, title: 'Album 1' } }],
        timestamp: Date.now(),
      };
      mockFileStorage.readJSON
        .mockResolvedValueOnce(mockCollection)
        .mockResolvedValueOnce(null);

      mockAnalyticsService.getMissingAlbums.mockResolvedValue([
        {
          artist: 'Artist',
          album: 'Missing Album',
          playCount: 10,
          lastPlayed: Date.now(),
        },
      ]);

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/discovery/missing-albums?limit=20'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockAnalyticsService.getMissingAlbums).toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/suggestions/discovery/missing-artists', () => {
    it('should return missing artists', async () => {
      // Arrange
      const mockCollection = {
        data: [{ id: 1, release: { id: 1, artist: 'Artist 1' } }],
        timestamp: Date.now(),
      };
      mockFileStorage.readJSON
        .mockResolvedValueOnce(mockCollection)
        .mockResolvedValueOnce(null);

      mockAnalyticsService.getMissingArtists.mockResolvedValue([
        {
          artist: 'Missing Artist',
          playCount: 50,
          albumCount: 3,
          lastPlayed: Date.now(),
        },
      ]);

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/discovery/missing-artists?limit=20'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });
  });

  // Error handling tests for better branch coverage
  describe('Error handling', () => {
    it('GET / should handle errors gracefully', async () => {
      // Arrange
      mockFileStorage.readJSON.mockRejectedValue(new Error('Storage error'));

      // Act
      const response = await request(app).get('/api/v1/suggestions');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('POST /dismiss should handle errors gracefully', async () => {
      // Arrange
      mockSuggestionService.dismissSuggestion.mockImplementation(() => {
        throw new Error('Dismiss error');
      });

      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/dismiss')
        .send({ albumId: 123 });

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('POST /refresh should handle errors gracefully', async () => {
      // Arrange
      mockSuggestionService.clearSuggestionMemory.mockImplementation(() => {
        throw new Error('Refresh error');
      });

      // Act
      const response = await request(app).post('/api/v1/suggestions/refresh');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('GET /settings should handle errors gracefully', async () => {
      // Arrange
      mockFileStorage.readJSON.mockRejectedValue(new Error('Read error'));

      // Act
      const response = await request(app).get('/api/v1/suggestions/settings');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('POST /settings should handle errors gracefully', async () => {
      // Arrange
      mockFileStorage.writeJSONWithBackup.mockRejectedValue(
        new Error('Write error')
      );

      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/settings')
        .send({ weights: DEFAULT_WEIGHTS });

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('GET /analytics should handle errors gracefully', async () => {
      // Arrange
      mockAnalyticsService.getAnalyticsSummary.mockRejectedValue(
        new Error('Analytics error')
      );

      // Act
      const response = await request(app).get('/api/v1/suggestions/analytics');

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('GET /history/status should handle errors gracefully', async () => {
      // Arrange
      mockHistoryStorage.getStorageStats.mockRejectedValue(
        new Error('Stats error')
      );

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/history/status'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('POST /history/sync/start should handle errors gracefully', async () => {
      // Arrange
      mockSyncService.startFullSync.mockRejectedValue(new Error('Sync error'));

      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/start')
        .send({ incremental: false });

      // Assert - The route catches this error in background
      expect(response.status).toBe(200);
    });

    it('POST /history/sync/resume runs sync in background and returns immediately', async () => {
      // The resumeSync route intentionally doesn't await the sync - it runs in background
      // So errors from resumeSync are just logged, and the route always returns 200
      // This test verifies that behavior

      // Arrange
      mockSyncService.resumeSync.mockRejectedValue(new Error('Resume error'));

      // Act
      const response = await request(app).post(
        '/api/v1/suggestions/history/sync/resume'
      );

      // Assert - Route returns 200 immediately even if resumeSync will fail
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockSyncService.resumeSync).toHaveBeenCalled();
    });

    it('POST /history/sync/resume should handle getSyncStatus errors', async () => {
      // Arrange - getSyncStatus is called after starting resume, so test that error path
      mockSyncService.getSyncStatus.mockImplementation(() => {
        throw new Error('Status error');
      });

      // Act
      const response = await request(app).post(
        '/api/v1/suggestions/history/sync/resume'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('DELETE /history/index should handle errors gracefully', async () => {
      // Arrange
      mockSyncService.clearIndex.mockRejectedValue(new Error('Clear error'));

      // Act
      const response = await request(app).delete(
        '/api/v1/suggestions/history/index'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('POST /history/sync/settings should handle errors gracefully', async () => {
      // Arrange
      mockSyncService.saveSyncSettings.mockRejectedValue(
        new Error('Settings error')
      );

      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/settings')
        .send({ autoSyncOnStartup: false });

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('GET /discovery/missing-albums should handle errors gracefully', async () => {
      // Arrange
      mockFileStorage.readJSON.mockRejectedValue(new Error('Storage error'));

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/discovery/missing-albums?limit=20'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('GET /discovery/missing-artists should handle errors gracefully', async () => {
      // Arrange
      mockFileStorage.readJSON.mockRejectedValue(new Error('Storage error'));

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/discovery/missing-artists?limit=20'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/suggestions/album-history/:artist/:album', () => {
    beforeEach(() => {
      mockHistoryStorage.invalidateCache = jest.fn();
    });

    it('should return not found when no history exists', async () => {
      // Arrange
      useHistory({});

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Test%20Artist/Test%20Album'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.found).toBe(false);
      expect(response.body.data.playCount).toBe(0);
      expect(response.body.data.plays).toEqual([]);
    });

    it('should return history when exists', async () => {
      // Arrange
      useHistory({
        'test artist|test album': [
          { timestamp: 1640000000, track: 'Track 1' },
          { timestamp: 1639000000, track: 'Track 2' },
        ],
      });

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Test%20Artist/Test%20Album'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.found).toBe(true);
      expect(response.body.data.playCount).toBe(2);
      expect(response.body.data.plays).toHaveLength(2);
      expect(response.body.data.matchType).toBe('exact');
    });

    it('should count different tracks that share a timestamp', async () => {
      // Arrange
      useHistory({
        'test artist|test album': [
          { timestamp: 1640000000, track: 'Track 1' },
          { timestamp: 1640000000, track: 'Track 2' },
        ],
      });

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Test%20Artist/Test%20Album'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.data.playCount).toBe(2);
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      mockHistoryStorage.getIndex = jest
        .fn()
        .mockRejectedValue(new Error('History error'));

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Test%20Artist/Test%20Album'
      );

      // Assert
      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });

    it('should return fuzzy match results', async () => {
      // Arrange - simulates matching "Album (Deluxe Edition)" when looking for "Album"
      useHistory({
        'test artist|album (deluxe edition)': [{ timestamp: 1640000000 }],
      });

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Test%20Artist/Album'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.found).toBe(true);
      expect(response.body.data.matchType).toBe('fuzzy');
      expect(response.body.data.matchedKeys).toContain(
        'test artist|album (deluxe edition)'
      );
    });
  });

  describe('AI Endpoints', () => {
    it('GET /ai/status should return status', async () => {
      // Act
      const response = await request(app).get('/api/v1/suggestions/ai/status');

      // Assert - The actual status depends on OllamaService mock behavior
      expect(response.status).toBe(200);
    });

    it('GET /ai/models should return models list', async () => {
      // Act
      const response = await request(app).get('/api/v1/suggestions/ai/models');

      // Assert
      expect(response.status).toBe(200);
    });

    it('GET /ai/settings should return settings', async () => {
      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/ai/settings'
      );

      // Assert
      expect(response.status).toBe(200);
    });

    it('POST /ai/settings should update settings', async () => {
      // Act
      const response = await request(app)
        .post('/api/v1/suggestions/ai/settings')
        .send({ enabled: true, model: 'llama3' });

      // Assert
      expect(response.status).toBe(200);
    });

    it('GET /ai/suggestion should return 400 when AI not enabled', async () => {
      // Arrange - AI is not enabled by default
      mockFileStorage.readJSON.mockResolvedValue(null);

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/ai/suggestion'
      );

      // Assert - Returns 400 because AI is not enabled
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('not enabled');
    });
  });

  describe('Discovery endpoints with collection data', () => {
    it('GET /discovery/missing-artists should return 401 when not authenticated', async () => {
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
        '/api/v1/suggestions/discovery/missing-artists?limit=20'
      );

      // Assert
      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    it('GET /discovery/missing-albums should read collection pages', async () => {
      // Arrange
      const mockCollection = {
        data: [{ id: 1, release: { artist: 'Artist 1', title: 'Album 1' } }],
        timestamp: Date.now(),
      };

      mockFileStorage.readJSON
        .mockResolvedValueOnce(mockCollection) // first page
        .mockResolvedValueOnce(null); // no more pages

      mockAnalyticsService.getMissingAlbums.mockResolvedValue([
        {
          artist: 'Missing Artist',
          album: 'Missing Album',
          playCount: 10,
          lastPlayed: Date.now(),
        },
      ]);

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/discovery/missing-albums?limit=10'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });

    it('GET /discovery/missing-artists should read collection pages', async () => {
      // Arrange
      const mockCollection = {
        data: [{ id: 1, release: { artist: 'Artist 1', title: 'Album 1' } }],
        timestamp: Date.now(),
      };

      mockFileStorage.readJSON
        .mockResolvedValueOnce(mockCollection) // first page
        .mockResolvedValueOnce(null); // no more pages

      mockAnalyticsService.getMissingArtists.mockResolvedValue([
        {
          artist: 'Missing Artist',
          albumCount: 5,
          playCount: 50,
          lastPlayed: Date.now(),
        },
      ]);

      // Act
      const response = await request(app).get(
        '/api/v1/suggestions/discovery/missing-artists?limit=10'
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });
  });

  describe('POST /api/v1/suggestions/history/sync/backfill', () => {
    it('starts a backfill with an optional window', async () => {
      mockSyncService.startBackfill = jest.fn().mockResolvedValue({
        added: 3,
        addedUnresolved: 2,
        alreadyIndexed: 10,
        pages: 1,
      });

      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/backfill')
        .send({ from: 1000, to: 2000 });

      expect(response.status).toBe(200);
      expect(mockSyncService.startBackfill).toHaveBeenCalledWith({
        from: 1000,
        to: 2000,
      });
    });

    it.each([
      [{ from: 'yesterday' }],
      [{ from: -5 }],
      [{ from: 2000, to: 1000 }],
    ])('rejects an invalid window %j', async body => {
      mockSyncService.startBackfill = jest.fn();

      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/backfill')
        .send(body);

      expect(response.status).toBe(400);
      expect(mockSyncService.startBackfill).not.toHaveBeenCalled();
    });

    it('refuses while a sync is running', async () => {
      mockSyncService.startBackfill = jest.fn();
      mockSyncService.getSyncStatus = jest.fn().mockReturnValue({
        status: 'syncing',
        progress: 10,
        currentPage: 1,
        totalPages: 10,
        scrobblesFetched: 0,
        totalScrobbles: 0,
      });

      const response = await request(app)
        .post('/api/v1/suggestions/history/sync/backfill')
        .send({});

      expect(response.status).toBe(409);
      expect(mockSyncService.startBackfill).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/suggestions/mappings/albums/batch', () => {
    const mapping = {
      historyArtist: 'the go-betweens',
      historyAlbum: ' that striped sunlight sound (live) ',
      collectionId: 0,
      collectionArtist: 'the go-betweens',
      collectionAlbum: 'that striped sunlight sound',
    };

    it('should add all mappings in one call with trimmed names', async () => {
      mockMappingService.addAlbumMappings = jest.fn().mockResolvedValue(1);

      const response = await request(app)
        .post('/api/v1/suggestions/mappings/albums/batch')
        .send({ mappings: [mapping] });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ success: true, data: { added: 1 } });
      expect(mockMappingService.addAlbumMappings).toHaveBeenCalledWith([
        { ...mapping, historyAlbum: 'that striped sunlight sound (live)' },
      ]);
    });

    it('should refresh cached stats after mappings change', async () => {
      mockMappingService.addAlbumMappings = jest.fn().mockResolvedValue(1);
      mockStatsService.invalidateStatsCache = jest
        .fn()
        .mockResolvedValue(undefined);
      mockStatsService.warmCache = jest.fn().mockResolvedValue(undefined);

      await request(app)
        .post('/api/v1/suggestions/mappings/albums/batch')
        .send({ mappings: [mapping] });

      // The refresh runs in the background after the response
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mockStatsService.invalidateStatsCache).toHaveBeenCalled();
      expect(mockStatsService.warmCache).toHaveBeenCalled();
      // Forgotten Favorites apply track mappings through album mappings
      expect(mockStatsService.clearForgottenFavoritesCache).toHaveBeenCalled();
    });

    it('should reject an empty batch', async () => {
      mockMappingService.addAlbumMappings = jest.fn();

      const response = await request(app)
        .post('/api/v1/suggestions/mappings/albums/batch')
        .send({ mappings: [] });

      expect(response.status).toBe(400);
      expect(mockMappingService.addAlbumMappings).not.toHaveBeenCalled();
    });

    it('should reject a negative or missing collectionId', async () => {
      mockMappingService.addAlbumMappings = jest.fn();

      for (const collectionId of [-1, undefined, '5']) {
        const response = await request(app)
          .post('/api/v1/suggestions/mappings/albums/batch')
          .send({ mappings: [{ ...mapping, collectionId }] });
        expect(response.status).toBe(400);
      }
      expect(mockMappingService.addAlbumMappings).not.toHaveBeenCalled();
    });
  });

  describe('album history track stats', () => {
    it('counts every play per track and leads mapped tracklist titles to their track', async () => {
      const plays = [
        ...Array.from({ length: 40 }, (_, i) => ({
          timestamp: 1640000000 - i,
          track: 'Jewelry Duty (with T-Pain)',
        })),
        ...Array.from({ length: 20 }, (_, i) => ({
          timestamp: 1630000000 - i,
          track: 'Jewelry Duty feat. T-Pain',
        })),
        { timestamp: 1620000000, track: 'Dirty Work' },
      ];
      useHistory({ 'prof|good time boy': plays });
      useTrackMappings([
        {
          historyArtist: 'prof',
          historyAlbum: 'good time boy',
          historyTrack: 'Dirt Work',
          cacheArtist: 'prof',
          cacheAlbum: 'good time boy',
          cacheTrack: 'Dirty Work',
          createdAt: 1,
        },
      ]);

      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Prof/Good%20Time%20Boy'
      );

      expect(response.status).toBe(200);
      expect(response.body.data.plays).toHaveLength(50);
      expect(response.body.data.trackStats).toEqual({
        jewelryduty: { count: 60, lastPlayed: 1640000000 },
        dirtywork: { count: 1, lastPlayed: 1620000000 },
      });
      expect(response.body.data.trackAliases).toEqual({
        dirtwork: 'dirtywork',
      });
    });
  });

  describe('album history first and latest track', () => {
    it("says the record's first and most recent track, as they count", async () => {
      useHistory({
        'prof|good time boy': [
          { timestamp: 1640000000, track: 'jewelry duty' },
          { timestamp: 1600000000, track: 'dirt work' },
          { timestamp: 1620000000, track: 'Jewelry Duty' },
        ],
      });
      useTrackMappings([
        {
          historyArtist: 'prof',
          historyAlbum: 'good time boy',
          historyTrack: 'dirt work',
          cacheArtist: 'prof',
          cacheAlbum: 'good time boy',
          cacheTrack: 'Dirty Work',
          createdAt: 1,
        },
      ]);

      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Prof/Good%20Time%20Boy'
      );

      expect(response.body.data.firstTrack).toEqual({
        track: 'Dirty Work',
        artist: 'Prof',
        album: 'Good Time Boy',
        timestamp: 1600000000,
      });
      expect(response.body.data.lastTrack).toEqual(
        expect.objectContaining({
          track: 'Jewelry Duty',
          timestamp: 1640000000,
        })
      );
    });
  });

  describe('album history track mappings', () => {
    const dirtWork = {
      historyArtist: 'prof',
      historyAlbum: 'new album',
      historyTrack: 'Dirt Work',
      cacheArtist: 'prof',
      cacheAlbum: 'new album',
      cacheTrack: 'Dirty Work',
      createdAt: 1,
    };

    it('applies merges saved on the album a history album is merged into', async () => {
      useHistory({
        'prof|old album': [
          { timestamp: 1640000000, track: 'Dirty Work' },
          { timestamp: 1639000000, track: 'Dirt Work' },
        ],
      });
      mockMappingService.getAllAlbumMappings = jest.fn().mockResolvedValue([
        {
          historyArtist: 'prof',
          historyAlbum: 'old album',
          collectionArtist: 'prof',
          collectionAlbum: 'new album',
          collectionId: 0,
          createdAt: 1,
        },
      ]);
      useTrackMappings([dirtWork]);

      const response = await request(app).get(
        '/api/v1/suggestions/album-history/Prof/Old%20Album'
      );

      expect(response.body.data.trackStats).toEqual({
        dirtywork: { count: 2, lastPlayed: 1640000000 },
      });
      expect(response.body.data.trackAliases).toEqual({
        dirtwork: 'dirtywork',
      });
    });

    it('counts a track called "Constructor"', async () => {
      useHistory({ 'a|b': [{ timestamp: 1640000000, track: 'Constructor' }] });

      const response = await request(app).get(
        '/api/v1/suggestions/album-history/A/B'
      );

      expect(response.body.data.trackStats).toEqual({
        constructor: { count: 1, lastPlayed: 1640000000 },
      });
    });
  });

  describe('POST /api/v1/suggestions/mappings/tracks/merge', () => {
    beforeEach(() => {
      mockTrackMappingService.mergeTracks.mockResolvedValue(1);
      mockStatsService.invalidateStatsCache = jest
        .fn()
        .mockResolvedValue(undefined);
      mockStatsService.warmCache = jest.fn().mockResolvedValue(undefined);
    });

    it('merges the tracks and refreshes cached stats', async () => {
      const response = await request(app)
        .post('/api/v1/suggestions/mappings/tracks/merge')
        .send({
          artist: 'prof',
          album: 'good time boy',
          tracks: ['Dirty Work', 'Dirt Work'],
          canonical: 'Dirty Work',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ success: true, data: { mapped: 1 } });
      expect(mockTrackMappingService.mergeTracks).toHaveBeenCalledWith(
        'prof',
        'good time boy',
        ['Dirty Work', 'Dirt Work'],
        'Dirty Work'
      );
      expect(mockStatsService.clearForgottenFavoritesCache).toHaveBeenCalled();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mockStatsService.warmCache).toHaveBeenCalled();
    });

    it.each([
      ['fewer than two tracks', { tracks: ['Dirty Work'] }],
      ['a blank track', { tracks: ['Dirty Work', ' '] }],
      ['no canonical name', { canonical: '' }],
      ['no album', { album: undefined }],
    ])('rejects %s', async (_reason, overrides) => {
      const response = await request(app)
        .post('/api/v1/suggestions/mappings/tracks/merge')
        .send({
          artist: 'prof',
          album: 'good time boy',
          tracks: ['Dirty Work', 'Dirt Work'],
          canonical: 'Dirty Work',
          ...overrides,
        });

      expect(response.status).toBe(400);
      expect(mockTrackMappingService.mergeTracks).not.toHaveBeenCalled();
    });
  });

  describe('track mapping changes refresh cached stats', () => {
    beforeEach(() => {
      mockStatsService.invalidateStatsCache = jest
        .fn()
        .mockResolvedValue(undefined);
      mockStatsService.warmCache = jest.fn().mockResolvedValue(undefined);
    });

    it('after creating a mapping', async () => {
      mockTrackMappingService.addTrackMapping.mockResolvedValue(undefined);
      await request(app).post('/api/v1/suggestions/mappings/tracks').send({
        historyArtist: 'a',
        historyAlbum: 'b',
        historyTrack: 'c',
        cacheArtist: 'a',
        cacheAlbum: 'b',
        cacheTrack: 'd',
      });
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mockStatsService.warmCache).toHaveBeenCalled();
    });

    it('after removing a mapping', async () => {
      mockTrackMappingService.removeTrackMapping.mockResolvedValue(true);
      await request(app)
        .delete('/api/v1/suggestions/mappings/tracks')
        .send({ historyArtist: 'a', historyAlbum: 'b', historyTrack: 'c' });
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mockStatsService.warmCache).toHaveBeenCalled();
    });
  });

  describe('History lists come from play identity', () => {
    const emptyPage = {
      items: [],
      total: 0,
      totalPages: 0,
      page: 2,
      maxPlayCount: 0,
    };

    it.each([
      ['tracks', 'getHistoryTracks', 'track'],
      ['albums', 'getHistoryAlbums', 'album'],
      ['artists', 'getHistoryArtists', 'artist'],
    ] as const)(
      'GET /history/%s asks StatsService.%s with the query and the collection',
      async (list, method, sortBy) => {
        mockStatsService[method] = jest.fn().mockResolvedValue(emptyPage);

        const response = await request(app).get(
          `/api/v1/suggestions/history/${list}?page=2&per_page=10&sort_by=${sortBy}&sort_order=asc&search=lice`
        );

        expect(response.status).toBe(200);
        expect(response.body.data).toEqual(emptyPage);
        expect(mockStatsService[method]).toHaveBeenCalledWith(
          {
            page: 2,
            perPage: 10,
            sortBy,
            sortOrder: 'asc',
            search: 'lice',
          },
          expect.any(Array)
        );
      }
    );
  });

  describe('linking plays to a record never changes what it scrobbles as', () => {
    const link = {
      historyArtist: 'aesop rock',
      historyAlbum: 'garbology',
      collectionId: 7,
      collectionArtist: 'Aesop Rock, Blockhead',
      collectionAlbum: 'Garbology',
    };
    let setMapping: jest.SpyInstance;
    let resolverApp: express.Application;

    beforeEach(() => {
      setMapping = jest
        .spyOn(artistMappingService, 'setMapping')
        .mockImplementation(() => undefined);
      const resolver = {
        rebuild: jest.fn().mockResolvedValue(undefined),
      } as unknown as ArtistNameResolver;
      mockMappingService.addAlbumMapping = jest
        .fn()
        .mockResolvedValue(undefined);
      mockMappingService.addAlbumMappings = jest.fn().mockResolvedValue(1);
      mockMappingService.removeAlbumMapping = jest.fn().mockResolvedValue(true);
      resolverApp = express();
      resolverApp.use(express.json());
      resolverApp.use(
        '/api/v1/suggestions',
        createSuggestionsRouter(
          mockFileStorage,
          mockAuthService,
          mockDiscogsService,
          mockHistoryStorage,
          mockSyncService,
          mockAnalyticsService,
          mockSuggestionService,
          mockMappingService,
          mockTrackMappingService,
          mockHiddenItemService,
          mockStatsService,
          resolver
        )
      );
    });

    afterEach(() => setMapping.mockRestore());

    it('adding a link creates no artist mapping', async () => {
      const response = await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send(link);

      expect(response.status).toBe(200);
      expect(setMapping).not.toHaveBeenCalled();
    });

    it('adding links in a batch creates no artist mapping', async () => {
      const response = await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums/batch')
        .send({ mappings: [link] });

      expect(response.status).toBe(200);
      expect(setMapping).not.toHaveBeenCalled();
    });

    it('removing a link creates no artist mapping', async () => {
      const response = await request(resolverApp)
        .delete('/api/v1/suggestions/mappings/albums')
        .send({
          historyArtist: link.historyArtist,
          historyAlbum: link.historyAlbum,
        });

      expect(response.status).toBe(200);
      expect(setMapping).not.toHaveBeenCalled();
    });

    it("scrobbles the record under the plays' name only when asked", async () => {
      const response = await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send({ ...link, scrobbleAs: true });

      expect(response.status).toBe(200);
      expect(setMapping).toHaveBeenCalledTimes(1);
      expect(setMapping).toHaveBeenCalledWith(
        'Aesop Rock, Blockhead',
        'aesop rock'
      );
    });

    it('asking to scrobble under the same name changes nothing', async () => {
      await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send({
          ...link,
          historyArtist: 'Aesop Rock, Blockhead',
          scrobbleAs: true,
        });

      expect(setMapping).not.toHaveBeenCalled();
    });

    it('saves a link between different artists when told so', async () => {
      await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send({ ...link, sameArtist: false });

      expect(mockMappingService.addAlbumMapping).toHaveBeenCalledWith(
        expect.objectContaining({ sameArtist: false })
      );
    });

    it('saves a link as the same artist by default', async () => {
      await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send(link);

      expect(mockMappingService.addAlbumMapping).toHaveBeenCalledWith(
        expect.not.objectContaining({ sameArtist: expect.anything() })
      );
    });

    it("never scrobbles a record under another artist's name", async () => {
      // An artist mapping would make the two names one artist again
      await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send({ ...link, sameArtist: false, scrobbleAs: true });

      expect(setMapping).not.toHaveBeenCalled();
      expect(mockMappingService.addAlbumMapping).toHaveBeenCalledWith(
        expect.objectContaining({ sameArtist: false })
      );
    });

    it('rejects a sameArtist that is not a boolean', async () => {
      const response = await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send({ ...link, sameArtist: 'no' });

      expect(response.status).toBe(400);
    });

    it('changes whether an existing link is between the same artist', async () => {
      mockMappingService.setAlbumMappingSameArtist = jest
        .fn()
        .mockResolvedValue(true);
      mockStatsService.invalidateStatsCache = jest
        .fn()
        .mockResolvedValue(undefined);
      mockStatsService.warmCache = jest.fn().mockResolvedValue(undefined);

      const response = await request(resolverApp)
        .put('/api/v1/suggestions/mappings/albums/same-artist')
        .send({
          historyArtist: link.historyArtist,
          historyAlbum: link.historyAlbum,
          sameArtist: false,
        });

      expect(response.status).toBe(200);
      expect(mockMappingService.setAlbumMappingSameArtist).toHaveBeenCalledWith(
        'aesop rock',
        'garbology',
        false,
        false
      );
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mockStatsService.invalidateStatsCache).toHaveBeenCalled();
    });

    it('clears the history kept without excluded artists when a link changes', async () => {
      // Excluded artists are matched by alias: separating two names changes
      // which plays are left out
      mockMappingService.setAlbumMappingSameArtist = jest
        .fn()
        .mockResolvedValue(true);
      mockHistoryStorage.invalidateCache = jest.fn();

      await request(resolverApp)
        .put('/api/v1/suggestions/mappings/albums/same-artist')
        .send({
          historyArtist: link.historyArtist,
          historyAlbum: link.historyAlbum,
          sameArtist: false,
        });

      expect(mockHistoryStorage.invalidateCache).toHaveBeenCalled();
    });

    it('says when there is no such link to change', async () => {
      mockMappingService.setAlbumMappingSameArtist = jest
        .fn()
        .mockResolvedValue(false);

      const response = await request(resolverApp)
        .put('/api/v1/suggestions/mappings/albums/same-artist')
        .send({ historyArtist: 'x', historyAlbum: 'y', sameArtist: true });

      expect(response.status).toBe(404);
    });

    it("credits a link's plays to the record's artist when asked", async () => {
      mockMappingService.setAlbumMappingSameArtist = jest
        .fn()
        .mockResolvedValue(true);

      const response = await request(resolverApp)
        .put('/api/v1/suggestions/mappings/albums/same-artist')
        .send({
          historyArtist: 'el-p',
          historyAlbum: 'rtj4',
          sameArtist: false,
          creditRecordArtist: true,
        });

      expect(response.status).toBe(200);
      expect(mockMappingService.setAlbumMappingSameArtist).toHaveBeenCalledWith(
        'el-p',
        'rtj4',
        false,
        true
      );
    });

    it('rejects a creditRecordArtist that is not a boolean', async () => {
      const response = await request(resolverApp)
        .put('/api/v1/suggestions/mappings/albums/same-artist')
        .send({
          historyArtist: 'x',
          historyAlbum: 'y',
          sameArtist: false,
          creditRecordArtist: 'yes',
        });

      expect(response.status).toBe(400);
    });

    it('rejects a change without a boolean', async () => {
      const response = await request(resolverApp)
        .put('/api/v1/suggestions/mappings/albums/same-artist')
        .send({ historyArtist: 'x', historyAlbum: 'y' });

      expect(response.status).toBe(400);
    });

    it('rejects a scrobbleAs that is not a boolean', async () => {
      const response = await request(resolverApp)
        .post('/api/v1/suggestions/mappings/albums')
        .send({ ...link, scrobbleAs: 'yes' });

      expect(response.status).toBe(400);
      expect(mockMappingService.addAlbumMapping).not.toHaveBeenCalled();
    });
  });
});
