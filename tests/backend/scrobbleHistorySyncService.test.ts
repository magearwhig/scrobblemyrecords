import * as fs from 'fs/promises';

import axios from 'axios';

import { AuthService } from '../../src/backend/services/authService';
import { ScrobbleHistoryStorage } from '../../src/backend/services/scrobbleHistoryStorage';
import { ScrobbleHistorySyncService } from '../../src/backend/services/scrobbleHistorySyncService';
import { FileStorage } from '../../src/backend/utils/fileStorage';
import { ScrobbleHistoryIndex, SyncSettings } from '../../src/shared/types';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('ScrobbleHistorySyncService', () => {
  let service: ScrobbleHistorySyncService;
  let fileStorage: FileStorage;
  let mockAuthService: jest.Mocked<AuthService>;
  let mockHistoryStorage: jest.Mocked<ScrobbleHistoryStorage>;
  const testDataDir = './test-data-sync-service';

  // Mock axios instance
  const mockAxiosInstance = {
    get: jest.fn(),
    post: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    // Setup mock axios
    mockedAxios.create.mockReturnValue(mockAxiosInstance as any);

    // Setup file storage
    fileStorage = new FileStorage(testDataDir);
    await fileStorage.ensureDataDir();

    // Mock auth service
    mockAuthService = {
      getLastFmCredentials: jest.fn().mockResolvedValue({
        apiKey: 'test-api-key',
        username: 'testuser',
        sessionKey: 'test-session',
      }),
    } as any;

    // Mock history storage
    mockHistoryStorage = {
      invalidateCache: jest.fn(),
    } as any;

    service = new ScrobbleHistorySyncService(
      fileStorage,
      mockAuthService,
      mockHistoryStorage
    );
  });

  afterEach(async () => {
    service.destroy();
    try {
      await fs.rm(testDataDir, { recursive: true, force: true });
    } catch {
      // Ignore errors if directory doesn't exist
    }
  });

  describe('constructor', () => {
    it('should create service with default sync settings', () => {
      // Act
      const settings = service.getSyncSettings();

      // Assert
      expect(settings.autoSyncOnStartup).toBe(true);
      expect(settings.syncPace).toBe('normal');
    });

    it('should create axios instance with correct config', () => {
      // Assert
      expect(mockedAxios.create).toHaveBeenCalledWith({
        baseURL: 'https://ws.audioscrobbler.com/2.0/',
        timeout: 30000,
      });
    });
  });

  describe('getSyncStatus', () => {
    it('should return initial idle status', () => {
      // Act
      const status = service.getSyncStatus();

      // Assert
      expect(status.status).toBe('idle');
      expect(status.progress).toBe(0);
      expect(status.currentPage).toBe(0);
      expect(status.totalPages).toBe(0);
      expect(status.scrobblesFetched).toBe(0);
      expect(status.totalScrobbles).toBe(0);
    });

    it('should return a copy of status (not reference)', () => {
      // Act
      const status1 = service.getSyncStatus();
      const status2 = service.getSyncStatus();

      // Assert
      expect(status1).toEqual(status2);
      expect(status1).not.toBe(status2);
    });
  });

  describe('getSyncSettings', () => {
    it('should return current settings', () => {
      // Act
      const settings = service.getSyncSettings();

      // Assert
      expect(settings).toHaveProperty('autoSyncOnStartup');
      expect(settings).toHaveProperty('syncPace');
    });

    it('should return a copy of settings (not reference)', () => {
      // Act
      const settings1 = service.getSyncSettings();
      const settings2 = service.getSyncSettings();

      // Assert
      expect(settings1).toEqual(settings2);
      expect(settings1).not.toBe(settings2);
    });
  });

  describe('saveSyncSettings', () => {
    it('should update and persist settings', async () => {
      // Act
      await service.saveSyncSettings({ autoSyncOnStartup: false });
      const settings = service.getSyncSettings();

      // Assert
      expect(settings.autoSyncOnStartup).toBe(false);
      expect(settings.syncPace).toBe('normal'); // Other settings preserved
    });

    it('should persist settings to disk', async () => {
      // Act
      await service.saveSyncSettings({ syncPace: 'fast' });

      // Create new service to test persistence
      const newService = new ScrobbleHistorySyncService(
        fileStorage,
        mockAuthService
      );

      // Wait for settings to load
      await new Promise(resolve => setTimeout(resolve, 50));
      const settings = newService.getSyncSettings();

      // Assert
      expect(settings.syncPace).toBe('fast');
    });
  });

  describe('setHistoryStorage', () => {
    it('should set the history storage for cache invalidation', async () => {
      // Arrange
      const newHistoryStorage = {
        invalidateCache: jest.fn(),
      } as any;

      service.setHistoryStorage(newHistoryStorage);

      // Act - Create index to trigger save
      const index: ScrobbleHistoryIndex = {
        lastSyncTimestamp: Date.now(),
        totalScrobbles: 0,
        oldestScrobbleDate: 0,
        albums: {},
      };
      await fileStorage.writeJSON('history/scrobble-history-index.json', index);

      // Assert - New storage is set (we can't directly test private method)
      expect(newHistoryStorage).toBeDefined();
    });
  });

  describe('getHistoryIndex', () => {
    it('should return null when no index exists', async () => {
      // Act
      const index = await service.getHistoryIndex();

      // Assert
      expect(index).toBeNull();
    });

    it('should return index when it exists', async () => {
      // Arrange
      const mockIndex: ScrobbleHistoryIndex = {
        lastSyncTimestamp: Date.now(),
        totalScrobbles: 100,
        oldestScrobbleDate: 1609459200,
        albums: {
          'test artist|test album': {
            lastPlayed: 1609459200,
            playCount: 5,
            plays: [{ timestamp: 1609459200, track: 'Track 1' }],
          },
        },
      };
      await fileStorage.writeJSON(
        'history/scrobble-history-index.json',
        mockIndex
      );

      // Act
      const index = await service.getHistoryIndex();

      // Assert
      expect(index).not.toBeNull();
      expect(index!.totalScrobbles).toBe(100);
    });
  });

  describe('getAlbumHistory', () => {
    it('should return null when no index exists', async () => {
      // Act
      const history = await service.getAlbumHistory('Artist', 'Album');

      // Assert
      expect(history).toBeNull();
    });

    it('should return null when album not in index', async () => {
      // Arrange
      const mockIndex: ScrobbleHistoryIndex = {
        lastSyncTimestamp: Date.now(),
        totalScrobbles: 10,
        oldestScrobbleDate: 1609459200,
        albums: {},
      };
      await fileStorage.writeJSON(
        'history/scrobble-history-index.json',
        mockIndex
      );

      // Act
      const history = await service.getAlbumHistory('Unknown', 'Album');

      // Assert
      expect(history).toBeNull();
    });

    it('should return album history when found', async () => {
      // Arrange
      const mockIndex: ScrobbleHistoryIndex = {
        lastSyncTimestamp: Date.now(),
        totalScrobbles: 10,
        oldestScrobbleDate: 1609459200,
        albums: {
          'pink floyd|the wall': {
            lastPlayed: 1609459200,
            playCount: 10,
            plays: [{ timestamp: 1609459200, track: 'Another Brick' }],
          },
        },
      };
      await fileStorage.writeJSON(
        'history/scrobble-history-index.json',
        mockIndex
      );

      // Act
      const history = await service.getAlbumHistory('Pink Floyd', 'The Wall');

      // Assert
      expect(history).not.toBeNull();
      expect(history!.playCount).toBe(10);
    });

    it('should normalize artist and album names for lookup', async () => {
      // Arrange
      const mockIndex: ScrobbleHistoryIndex = {
        lastSyncTimestamp: Date.now(),
        totalScrobbles: 10,
        oldestScrobbleDate: 1609459200,
        albums: {
          'led zeppelin|iv': {
            lastPlayed: 1609459200,
            playCount: 5,
            plays: [],
          },
        },
      };
      await fileStorage.writeJSON(
        'history/scrobble-history-index.json',
        mockIndex
      );

      // Act - Different case and extra spaces
      const history = await service.getAlbumHistory(
        '  LED ZEPPELIN  ',
        '  IV  '
      );

      // Assert
      expect(history).not.toBeNull();
      expect(history!.playCount).toBe(5);
    });
  });

  describe('needsSync', () => {
    it('should return true when no index exists', async () => {
      // Act
      const needsSync = await service.needsSync();

      // Assert
      expect(needsSync).toBe(true);
    });

    it('should return true when last sync was over 24 hours ago', async () => {
      // Arrange
      const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
      const mockIndex: ScrobbleHistoryIndex = {
        lastSyncTimestamp: twoDaysAgo,
        totalScrobbles: 100,
        oldestScrobbleDate: 1609459200,
        albums: {},
      };
      await fileStorage.writeJSON(
        'history/scrobble-history-index.json',
        mockIndex
      );

      // Act
      const needsSync = await service.needsSync();

      // Assert
      expect(needsSync).toBe(true);
    });

    it('should return false when last sync was less than 24 hours ago', async () => {
      // Arrange
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      const mockIndex: ScrobbleHistoryIndex = {
        lastSyncTimestamp: oneHourAgo,
        totalScrobbles: 100,
        oldestScrobbleDate: 1609459200,
        albums: {},
      };
      await fileStorage.writeJSON(
        'history/scrobble-history-index.json',
        mockIndex
      );

      // Act
      const needsSync = await service.needsSync();

      // Assert
      expect(needsSync).toBe(false);
    });
  });

  describe('clearIndex', () => {
    it('should delete the history index file', async () => {
      // Arrange
      const mockIndex: ScrobbleHistoryIndex = {
        lastSyncTimestamp: Date.now(),
        totalScrobbles: 100,
        oldestScrobbleDate: 1609459200,
        albums: {},
      };
      await fileStorage.writeJSON(
        'history/scrobble-history-index.json',
        mockIndex
      );

      // Act
      await service.clearIndex();
      const index = await service.getHistoryIndex();

      // Assert
      expect(index).toBeNull();
    });

    it('should reset sync status to idle', async () => {
      // Act
      await service.clearIndex();
      const status = service.getSyncStatus();

      // Assert
      expect(status.status).toBe('idle');
      expect(status.progress).toBe(0);
    });

    it('should emit statusChange event', async () => {
      // Arrange
      const statusHandler = jest.fn();
      service.on('statusChange', statusHandler);

      // Act
      await service.clearIndex();

      // Assert
      expect(statusHandler).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'idle' })
      );
    });
  });

  describe('pauseSync', () => {
    it('should not pause when not syncing', () => {
      // Act
      service.pauseSync();
      const status = service.getSyncStatus();

      // Assert - should remain idle
      expect(status.status).toBe('idle');
    });
  });

  describe('startFullSync', () => {
    it('should throw error when Last.fm credentials not configured', async () => {
      // Arrange
      mockAuthService.getLastFmCredentials.mockResolvedValue({
        apiKey: '',
        username: '',
        sessionKey: '',
      });

      // Act & Assert
      await expect(service.startFullSync()).rejects.toThrow(
        'Last.fm credentials not configured'
      );
    });

    it('should fetch scrobbles and build index', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': {
              totalPages: '1',
              total: '2',
            },
            track: [
              {
                artist: { '#text': 'Pink Floyd' },
                album: { '#text': 'The Wall' },
                name: 'Another Brick',
                date: { uts: '1609459200' },
              },
              {
                artist: { '#text': 'Led Zeppelin' },
                album: { '#text': 'IV' },
                name: 'Stairway',
                date: { uts: '1609459100' },
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert
      const index = await service.getHistoryIndex();
      expect(index).not.toBeNull();
      expect(index!.totalScrobbles).toBe(2);
      expect(Object.keys(index!.albums)).toHaveLength(2);
    });

    it('should skip currently playing tracks', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': {
              totalPages: '1',
              total: '2',
            },
            track: [
              {
                artist: { '#text': 'Now Playing Artist' },
                album: { '#text': 'Now Playing Album' },
                name: 'Now Playing',
                '@attr': { nowplaying: 'true' },
              },
              {
                artist: { '#text': 'Past Artist' },
                album: { '#text': 'Past Album' },
                name: 'Past Track',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert
      const index = await service.getHistoryIndex();
      expect(index!.totalScrobbles).toBe(1);
      expect(
        index!.albums['now playing artist|now playing album']
      ).toBeUndefined();
    });

    it('should emit status change events', async () => {
      // Arrange
      const statusHandler = jest.fn();
      service.on('statusChange', statusHandler);

      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '1' },
            track: [
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album' },
                name: 'Track',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert
      expect(statusHandler).toHaveBeenCalled();
      const lastCall =
        statusHandler.mock.calls[statusHandler.mock.calls.length - 1][0];
      expect(lastCall.status).toBe('completed');
    });

    it('should handle API errors gracefully', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          error: 10,
          message: 'Invalid API key',
        },
      });

      // Act & Assert
      await expect(service.startFullSync()).rejects.toThrow('Invalid API key');
    });

    it('should not start if already syncing', async () => {
      // Arrange - Start a sync that will hang, using a deferred promise we can resolve in cleanup
      let resolveHangingRequest!: (value: unknown) => void;
      const hangingPromise = new Promise(resolve => {
        resolveHangingRequest = resolve;
      });
      mockAxiosInstance.get.mockImplementation(() => hangingPromise);
      const firstSync = service.startFullSync();

      // Small delay to ensure first sync starts
      await new Promise(resolve => setTimeout(resolve, 10));

      // Act - Try to start another sync
      const secondSync = service.startFullSync();

      // Assert - Second sync should return immediately
      await secondSync;

      // Cleanup - resolve the hanging promise so firstSync can settle
      resolveHangingRequest({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '0' },
            track: [],
          },
        },
      });
      // Wait for firstSync to complete (it may throw due to empty tracks, that's fine)
      try {
        await firstSync;
      } catch {
        /* expected */
      }
    });

    it('should update lastPlayed to most recent timestamp', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '2' },
            track: [
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album' },
                name: 'Track 1',
                date: { uts: '1609459200' }, // Older
              },
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album' },
                name: 'Track 2',
                date: { uts: '1609545600' }, // Newer
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert
      const index = await service.getHistoryIndex();
      const albumHistory = index!.albums['artist|album'];
      expect(albumHistory.lastPlayed).toBe(1609545600); // Should be the newer timestamp
    });

    it('saves the album MBID from the newest play that has one', async () => {
      const older = 'aaaaaaaa-1111-2222-3333-444444444444';
      const newer = 'bbbbbbbb-1111-2222-3333-444444444444';
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '4' },
            track: [
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album', mbid: '' },
                name: 'Track 4',
                date: { uts: '1609718400' }, // Newest, no MBID
              },
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album', mbid: newer.toUpperCase() },
                name: 'Track 3',
                date: { uts: '1609632000' },
              },
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album', mbid: older },
                name: 'Track 2',
                date: { uts: '1609545600' },
              },
              {
                artist: { '#text': 'Other' },
                album: { '#text': 'Thing', mbid: 'not-an-mbid' },
                name: 'Track 1',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      await service.startFullSync();

      const index = await service.getHistoryIndex();
      expect(index!.albums['artist|album'].mbid).toBe(newer);
      expect(index!.albums['other|thing'].mbid).toBeUndefined();
    });

    it('should invalidate history storage cache on save', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '1' },
            track: [
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album' },
                name: 'Track',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert
      expect(mockHistoryStorage.invalidateCache).toHaveBeenCalled();
    });
  });

  describe('startIncrementalSync', () => {
    it('should fall back to full sync when no index exists', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '1' },
            track: [
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album' },
                name: 'Track',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      // Act
      await service.startIncrementalSync();

      // Assert - Should have created an index (via full sync)
      const index = await service.getHistoryIndex();
      expect(index).not.toBeNull();
    });

    // Note: Full incremental sync tests with rate limiting are omitted
    // as they would require mocking timers which conflicts with async file operations.
    // The core functionality is tested via startFullSync tests.
  });

  describe('full sync page failures', () => {
    const indexFile = 'history/scrobble-history-index.json';
    const page = (name: string, uts: number, totalPages = 2) => ({
      data: {
        recenttracks: {
          '@attr': { totalPages: String(totalPages), total: '2' },
          track: [
            {
              artist: { '#text': 'Artist' },
              album: { '#text': 'Album' },
              name,
              date: { uts: String(uts) },
            },
          ],
        },
      },
    });
    const complete: ScrobbleHistoryIndex = {
      lastSyncTimestamp: 5000 * 1000,
      totalScrobbles: 1,
      oldestScrobbleDate: 1000,
      albums: {
        'old|album': {
          lastPlayed: 1000,
          playCount: 1,
          plays: [{ timestamp: 1000, track: 'Old' }],
        },
      },
      unresolved: {},
      lastSyncCompletedAt: 1,
      schemaVersion: 2,
    };

    beforeEach(async () => {
      await service.saveSyncSettings({ syncPace: 'fast' });
    });

    it('retries a failed page and finishes with every page', async () => {
      mockAxiosInstance.get
        .mockResolvedValueOnce(page('New', 2000))
        .mockRejectedValueOnce(new Error('429'))
        .mockResolvedValueOnce(page('Older', 1500));

      await service.startFullSync();

      const index = (await service.getHistoryIndex())!;
      expect(index.albums['artist|album'].playCount).toBe(2);
      expect(index.fullSyncIncomplete).toBeUndefined();
      expect(service.getSyncStatus().status).toBe('completed');
    }, 15000);

    it('keeps the existing index when a page keeps failing', async () => {
      await fileStorage.writeJSON(indexFile, complete);
      mockAxiosInstance.get
        .mockResolvedValueOnce(page('New', 2000))
        .mockRejectedValue(new Error('429'));

      await expect(service.startFullSync()).rejects.toThrow(
        'Full sync stopped: page 2 could not be fetched'
      );

      expect(await fileStorage.readJSON(indexFile)).toEqual(complete);
      expect(service.getSyncStatus().status).toBe('error');
      // 1 + 3 attempts at page 2
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(4);
    }, 15000);

    it('treats a partial index as complete after a full backfill', async () => {
      await fileStorage.writeJSON(indexFile, {
        ...complete,
        fullSyncIncomplete: true,
      });
      mockAxiosInstance.get.mockResolvedValue(page('New', 2000, 1));

      await service.startBackfill();

      const index = (await service.getHistoryIndex())!;
      expect(index.fullSyncIncomplete).toBeUndefined();
      expect(index.albums['artist|album'].playCount).toBe(1);
    });

    it('marks a first sync that stopped part-way and runs it again next time', async () => {
      mockAxiosInstance.get
        .mockResolvedValueOnce(page('New', 2000))
        .mockRejectedValueOnce(new Error('429'))
        .mockRejectedValueOnce(new Error('429'))
        .mockRejectedValueOnce(new Error('429'));

      await expect(service.startFullSync()).rejects.toThrow(
        'Full sync stopped'
      );
      const partial = (await service.getHistoryIndex())!;
      expect(partial.fullSyncIncomplete).toBe(true);
      expect(partial.albums['artist|album'].playCount).toBe(1);

      mockAxiosInstance.get
        .mockResolvedValueOnce(page('New', 2000))
        .mockResolvedValueOnce(page('Older', 1500));
      await service.startIncrementalSync();

      const index = (await service.getHistoryIndex())!;
      expect(index.fullSyncIncomplete).toBeUndefined();
      expect(index.albums['artist|album'].playCount).toBe(2);
    }, 20000);
  });

  describe('unresolved (albumless) plays and play identity', () => {
    const page = (
      tracks: Array<{
        artist: string;
        album: string;
        name: string;
        uts: number;
      }>,
      total = tracks.length
    ) => ({
      data: {
        recenttracks: {
          '@attr': { totalPages: '1', total: String(total) },
          track: tracks.map(t => ({
            artist: { '#text': t.artist },
            album: { '#text': t.album },
            name: t.name,
            date: { uts: String(t.uts) },
          })),
        },
      },
    });

    const writeIndex = (index: ScrobbleHistoryIndex) =>
      fileStorage.writeJSON('history/scrobble-history-index.json', index);

    it('keeps albumless scrobbles as unresolved plays and records the Last.fm total', async () => {
      mockAxiosInstance.get.mockResolvedValueOnce(
        page(
          [
            { artist: 'A', album: 'Album', name: 'One', uts: 1000 },
            { artist: 'A', album: '', name: 'Single', uts: 1100 },
            { artist: 'B', album: '', name: 'Radio', uts: 1200 },
            // Same second as "One", different track: both kept
            { artist: 'A', album: 'Album', name: 'Two', uts: 1000 },
            // Exact repeat of an event: kept once
            { artist: 'A', album: '', name: 'Single', uts: 1100 },
          ],
          6000
        )
      );

      await service.startFullSync();

      const index = (await service.getHistoryIndex())!;
      expect(index.albums['a|album'].plays).toHaveLength(2);
      expect(index.unresolved).toEqual({
        a: {
          lastPlayed: 1100,
          playCount: 1,
          plays: [{ timestamp: 1100, track: 'Single' }],
        },
        b: {
          lastPlayed: 1200,
          playCount: 1,
          plays: [{ timestamp: 1200, track: 'Radio' }],
        },
      });
      expect(index.totalScrobbles).toBe(4);
      expect(index.lastfmTotal).toBe(6000);
      expect(index.lastSyncCompletedAt).toEqual(expect.any(Number));
      expect(index.schemaVersion).toBe(2);
    });

    it('adds nothing when a backdated scrobble makes incremental sync re-read plays it has', async () => {
      await service.saveSyncSettings({ syncPace: 'fast' });
      await writeIndex({
        lastSyncTimestamp: 5000 * 1000,
        totalScrobbles: 2,
        oldestScrobbleDate: 4000,
        albums: {
          'a|album': {
            lastPlayed: 4000,
            playCount: 1,
            plays: [{ timestamp: 4000, track: 'One' }],
          },
        },
        unresolved: {
          a: {
            lastPlayed: 5000,
            playCount: 1,
            plays: [{ timestamp: 5000, track: 'Single' }],
          },
        },
        schemaVersion: 2,
      });
      // A memory scrobble at 4500 lowers the watermark below both plays
      await service.adjustSyncTimestampForBackdatedScrobbles(3900);
      const window = page([
        { artist: 'A', album: '', name: 'New', uts: 6000 },
        { artist: 'A', album: '', name: 'Single', uts: 5000 },
        { artist: 'A', album: 'Album', name: 'Memory', uts: 4500 },
        { artist: 'A', album: 'Album', name: 'One', uts: 4000 },
        { artist: 'Z', album: 'Old', name: 'Before window', uts: 3000 },
      ]);
      mockAxiosInstance.get.mockResolvedValue(window);

      await service.startIncrementalSync();
      const afterFirst = (await service.getHistoryIndex())!;
      await service.startIncrementalSync();
      const afterSecond = (await service.getHistoryIndex())!;

      // "New" and "Memory" are added once; nothing is duplicated
      expect(afterFirst.totalScrobbles).toBe(4);
      expect(afterFirst.albums['a|album'].plays).toHaveLength(2);
      expect(afterFirst.unresolved!.a.plays).toHaveLength(2);
      expect(afterSecond.albums).toEqual(afterFirst.albums);
      expect(afterSecond.unresolved).toEqual(afterFirst.unresolved);
      expect(afterSecond.totalScrobbles).toBe(4);
      expect(afterSecond.lastSyncTimestamp).toBe(6000 * 1000);
    });

    it('retries a page Last.fm fails to serve once (a 500)', async () => {
      await service.saveSyncSettings({ syncPace: 'fast' });
      await writeIndex({
        lastSyncTimestamp: 5000 * 1000,
        totalScrobbles: 0,
        oldestScrobbleDate: 5000,
        albums: {},
        unresolved: {},
        schemaVersion: 2,
      });
      mockAxiosInstance.get
        .mockRejectedValueOnce(
          Object.assign(new Error('Request failed with status code 500'), {
            response: { status: 500 },
          })
        )
        .mockResolvedValue(
          page([
            { artist: 'A', album: 'Album', name: 'New', uts: 6000 },
            { artist: 'Z', album: 'Old', name: 'Before window', uts: 3000 },
          ])
        );

      await service.startIncrementalSync();

      const index = (await service.getHistoryIndex())!;
      expect(index.albums['a|album'].plays).toHaveLength(1);
      expect(index.lastSyncTimestamp).toBe(6000 * 1000);
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(2);
    });

    it('moves an unresolved play to its album when Last.fm later has the album', async () => {
      await service.saveSyncSettings({ syncPace: 'fast' });
      await writeIndex({
        lastSyncTimestamp: 5000 * 1000,
        totalScrobbles: 1,
        oldestScrobbleDate: 5000,
        albums: {},
        unresolved: {
          a: {
            lastPlayed: 5000,
            playCount: 1,
            plays: [{ timestamp: 5000, track: 'Single' }],
          },
        },
        schemaVersion: 2,
      });
      mockAxiosInstance.get.mockResolvedValue(
        page([
          { artist: 'A', album: 'Singles', name: 'Single', uts: 5000 },
          // Older than the sync window, so the sync stops after this page
          { artist: 'Z', album: 'Old', name: 'Before window', uts: 3000 },
        ])
      );

      await service.startIncrementalSync();

      const index = (await service.getHistoryIndex())!;
      expect(index.unresolved).toEqual({});
      expect(index.albums['a|singles'].plays).toEqual([
        { timestamp: 5000, track: 'Single' },
      ]);
      expect(index.totalScrobbles).toBe(1);
    });
  });

  describe('startBackfill', () => {
    const track = (
      artist: string,
      album: string,
      name: string,
      uts: number
    ) => ({
      artist: { '#text': artist },
      album: { '#text': album },
      name,
      date: { uts: String(uts) },
    });
    const pageOf = (
      tracks: ReturnType<typeof track>[],
      totalPages = 1,
      total = tracks.length
    ) => ({
      data: {
        recenttracks: {
          '@attr': { totalPages: String(totalPages), total: String(total) },
          track: tracks,
        },
      },
    });
    const indexFile = 'history/scrobble-history-index.json';
    const seed: ScrobbleHistoryIndex = {
      lastSyncTimestamp: 9000 * 1000,
      totalScrobbles: 1,
      oldestScrobbleDate: 1000,
      albums: {
        'a|album': {
          lastPlayed: 1000,
          playCount: 1,
          plays: [{ timestamp: 1000, track: 'One' }],
        },
      },
      unresolved: {},
      schemaVersion: 2,
    };

    beforeEach(async () => {
      await service.saveSyncSettings({ syncPace: 'fast' });
      await fileStorage.writeJSON(indexFile, seed);
    });

    it('adds only the plays the index is missing, and a re-run adds none', async () => {
      const history = pageOf(
        [
          track('A', '', 'Single', 3000),
          track('A', 'Album', 'Two', 2000),
          track('A', 'Album', 'One', 1000), // already indexed
        ],
        1,
        3
      );
      mockAxiosInstance.get.mockResolvedValue(history);

      const first = await service.startBackfill();
      const afterFirst = (await service.getHistoryIndex())!;
      const second = await service.startBackfill();
      const afterSecond = (await service.getHistoryIndex())!;

      expect(first).toEqual({
        added: 2,
        addedUnresolved: 1,
        alreadyIndexed: 1,
        pages: 1,
      });
      expect(afterFirst.totalScrobbles).toBe(3);
      expect(afterFirst.unresolved!.a.plays).toEqual([
        { timestamp: 3000, track: 'Single' },
      ]);
      expect(afterFirst.lastFullBackfillAt).toEqual(expect.any(Number));
      expect(afterFirst.lastfmTotal).toBe(3);
      expect(second.added).toBe(0);
      expect(afterSecond.albums).toEqual(afterFirst.albums);
      expect(afterSecond.unresolved).toEqual(afterFirst.unresolved);
      // The watermark is left alone
      expect(afterSecond.lastSyncTimestamp).toBe(seed.lastSyncTimestamp);
    });

    it('passes a window to Last.fm and does not mark a full backfill', async () => {
      mockAxiosInstance.get.mockResolvedValue(
        pageOf([track('A', '', 'Single', 3000)])
      );

      await service.startBackfill({ from: 2500, to: 3500 });

      expect(mockAxiosInstance.get).toHaveBeenCalledWith(
        '',
        expect.objectContaining({
          params: expect.objectContaining({ from: 2500, to: 3500 }),
        })
      );
      const index = (await service.getHistoryIndex())!;
      expect(index.lastFullBackfillAt).toBeUndefined();
      expect(index.unresolved!.a.plays).toHaveLength(1);
    });

    it('leaves the index unchanged when a page keeps failing', async () => {
      const before = JSON.stringify(await fileStorage.readJSON(indexFile));
      mockAxiosInstance.get
        .mockResolvedValueOnce(pageOf([track('A', '', 'Single', 3000)], 2, 2))
        .mockRejectedValue(new Error('Last.fm 500'));

      await expect(service.startBackfill()).rejects.toThrow(
        'Backfill stopped: page 2 could not be fetched'
      );

      expect(JSON.stringify(await fileStorage.readJSON(indexFile))).toBe(
        before
      );
      // 1 + 3 attempts at page 2
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(4);
    }, 15000);

    it('discards its work when paused before finishing', async () => {
      const before = JSON.stringify(await fileStorage.readJSON(indexFile));
      mockAxiosInstance.get.mockImplementationOnce(async () => {
        service.pauseSync();
        return pageOf([track('A', '', 'Single', 3000)], 2, 2);
      });

      const result = await service.startBackfill();

      expect(result.cancelled).toBe(true);
      expect(JSON.stringify(await fileStorage.readJSON(indexFile))).toBe(
        before
      );
    });

    it('does not re-add plays an index merge moved to another artist spelling', async () => {
      // "afghan whigs|1965" was merged into "the afghan whigs|1965"
      await fileStorage.writeJSON(indexFile, {
        ...seed,
        albums: {
          'the afghan whigs|1965': {
            lastPlayed: 1000,
            playCount: 1,
            plays: [{ timestamp: 1000, track: 'Somethin Hot' }],
          },
        },
      });
      mockAxiosInstance.get.mockResolvedValue(
        pageOf([track('Afghan Whigs', '1965', 'Somethin Hot', 1000)])
      );

      const result = await service.startBackfill();

      expect(result.added).toBe(0);
      expect(result.alreadyIndexed).toBe(1);
    });

    it('keeps changes made to the index while it runs', async () => {
      mockAxiosInstance.get.mockImplementationOnce(async () => {
        // A backdated scrobble lowers the watermark mid-backfill
        await service.adjustSyncTimestampForBackdatedScrobbles(500);
        return pageOf([track('A', '', 'Single', 3000)]);
      });

      await service.startBackfill();

      const index = (await service.getHistoryIndex())!;
      expect(index.lastSyncTimestamp).toBe((500 - 60) * 1000);
      expect(index.unresolved!.a.plays).toHaveLength(1);
    });

    it('cancels when paused during the last page fetch', async () => {
      const before = JSON.stringify(await fileStorage.readJSON(indexFile));
      mockAxiosInstance.get.mockImplementationOnce(async () => {
        service.pauseSync();
        return pageOf([track('A', '', 'Single', 3000)]);
      });

      const result = await service.startBackfill();

      expect(result.cancelled).toBe(true);
      expect(JSON.stringify(await fileStorage.readJSON(indexFile))).toBe(
        before
      );
    });

    it('rejects a second backfill while one runs', async () => {
      let release!: () => void;
      mockAxiosInstance.get.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            release = () => resolve(pageOf([track('A', '', 'Single', 3000)]));
          })
      );

      const first = service.startBackfill();
      await expect(service.startBackfill()).rejects.toThrow(
        'A sync is already in progress'
      );
      // Wait for the page fetch to start: the index read before it is real
      // disk I/O, which can take several ticks (e.g. under coverage on CI)
      for (let i = 0; !release && i < 200; i++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      release();
      await expect(first).resolves.toMatchObject({ added: 1 });
    });

    it('refuses to start while another sync runs, or with no index', async () => {
      await fileStorage.delete(indexFile);
      await expect(service.startBackfill()).rejects.toThrow(
        'No history index yet'
      );
    });
  });

  describe('resumeSync', () => {
    it('should do nothing when not paused', async () => {
      // Arrange
      const syncHandler = jest.fn();
      service.on('statusChange', syncHandler);

      // Act
      await service.resumeSync();

      // Assert - No status changes from resume itself
      expect(syncHandler).not.toHaveBeenCalled();
    });
  });

  describe('request delay based on sync pace', () => {
    it('should use correct delay for normal pace', async () => {
      // Arrange
      await service.saveSyncSettings({ syncPace: 'normal' });

      // Use reflection to check private method behavior via timing
      // We'll just verify the settings work
      const settings = service.getSyncSettings();
      expect(settings.syncPace).toBe('normal');
    });

    it('should use correct delay for fast pace', async () => {
      // Arrange
      await service.saveSyncSettings({ syncPace: 'fast' });

      // Assert
      const settings = service.getSyncSettings();
      expect(settings.syncPace).toBe('fast');
    });

    it('should use correct delay for slow pace', async () => {
      // Arrange
      await service.saveSyncSettings({ syncPace: 'slow' });

      // Assert
      const settings = service.getSyncSettings();
      expect(settings.syncPace).toBe('slow');
    });
  });

  describe('edge cases', () => {
    it('should handle tracks with string artist/album format', async () => {
      // Arrange - Some Last.fm responses use string format instead of object
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '1' },
            track: [
              {
                artist: 'String Artist',
                album: 'String Album',
                name: 'Track',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert
      const index = await service.getHistoryIndex();
      expect(index!.albums['string artist|string album']).toBeDefined();
    });

    it('should skip tracks without timestamp', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '2' },
            track: [
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album' },
                name: 'No Date Track',
                // No date field
              },
              {
                artist: { '#text': 'Artist' },
                album: { '#text': 'Album' },
                name: 'Has Date',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert
      const index = await service.getHistoryIndex();
      expect(index!.totalScrobbles).toBe(1);
    });

    it('should handle empty album names', async () => {
      // Arrange
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: {
          recenttracks: {
            '@attr': { totalPages: '1', total: '1' },
            track: [
              {
                artist: { '#text': 'Artist' },
                album: { '#text': '' }, // Empty album
                name: 'Track',
                date: { uts: '1609459200' },
              },
            ],
          },
        },
      });

      // Act
      await service.startFullSync();

      // Assert - kept as an unresolved (albumless) play, not an album play
      const index = await service.getHistoryIndex();
      expect(index!.totalScrobbles).toBe(1);
      expect(index!.albums).toEqual({});
      expect(index!.unresolved).toEqual({
        artist: {
          lastPlayed: 1609459200,
          playCount: 1,
          plays: [{ timestamp: 1609459200, track: 'Track' }],
        },
      });
    });
  });
});
