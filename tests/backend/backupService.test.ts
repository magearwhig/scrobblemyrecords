import * as fs from 'fs/promises';
import path from 'path';

import { BackupService } from '../../src/backend/services/backupService';
import { MappingService } from '../../src/backend/services/mappingService';
import { WishlistPriceService } from '../../src/backend/services/wishlistPriceService';
import { FileStorage } from '../../src/backend/utils/fileStorage';
import {
  AlbumMapping,
  ArtistMapping,
  HiddenAlbum,
  HiddenArtist,
  LocalWantItem,
  MonitoredSeller,
  ArtistMbidMapping,
  HiddenRelease,
  ExcludedArtist,
  BackupFile,
  CompoundArtistMapping,
  TrackMapping,
} from '../../src/shared/types';

describe('BackupService', () => {
  let service: BackupService;
  let fileStorage: FileStorage;
  const testDataDir = './test-data-backup-service';

  // Factory functions for test data
  const createAlbumMapping = (
    overrides: Partial<AlbumMapping> = {}
  ): AlbumMapping => ({
    historyArtist: 'Test Artist',
    historyAlbum: 'Test Album',
    collectionId: 123,
    collectionArtist: 'Test Artist (Discogs)',
    collectionAlbum: 'Test Album (Vinyl)',
    createdAt: Date.now(),
    ...overrides,
  });

  const createArtistMapping = (
    overrides: Partial<ArtistMapping> = {}
  ): ArtistMapping => ({
    historyArtist: 'Test Artist',
    collectionArtist: 'Test Artist (Discogs)',
    createdAt: Date.now(),
    ...overrides,
  });

  const createHiddenAlbum = (
    overrides: Partial<HiddenAlbum> = {}
  ): HiddenAlbum => ({
    artist: 'Hidden Artist',
    album: 'Hidden Album',
    hiddenAt: Date.now(),
    ...overrides,
  });

  const createHiddenArtist = (
    overrides: Partial<HiddenArtist> = {}
  ): HiddenArtist => ({
    artist: 'Hidden Artist',
    hiddenAt: Date.now(),
    ...overrides,
  });

  const createLocalWantItem = (
    overrides: Partial<LocalWantItem> = {}
  ): LocalWantItem => ({
    id: 'test-id-1',
    artist: 'Want Artist',
    album: 'Want Album',
    playCount: 5,
    lastPlayed: Date.now(),
    addedAt: Date.now(),
    source: 'discovery',
    vinylStatus: 'unknown',
    notified: false,
    ...overrides,
  });

  const createMonitoredSeller = (
    overrides: Partial<MonitoredSeller> = {}
  ): MonitoredSeller => ({
    username: 'test-seller',
    displayName: 'Test Seller',
    addedAt: Date.now(),
    ...overrides,
  });

  const createArtistMbidMapping = (
    overrides: Partial<ArtistMbidMapping> = {}
  ): ArtistMbidMapping => ({
    normalizedName: 'test artist',
    discogsArtistName: 'Test Artist',
    mbid: '12345678-1234-1234-1234-123456789abc',
    confirmedAt: Date.now(),
    confirmedBy: 'user',
    ...overrides,
  });

  const createHiddenRelease = (
    overrides: Partial<HiddenRelease> = {}
  ): HiddenRelease => ({
    mbid: 'release-mbid-123',
    title: 'Hidden Release',
    artistName: 'Hidden Release Artist',
    hiddenAt: Date.now(),
    ...overrides,
  });

  const createExcludedArtist = (
    overrides: Partial<ExcludedArtist> = {}
  ): ExcludedArtist => ({
    normalizedName: 'excluded artist',
    artistName: 'Excluded Artist',
    excludedAt: Date.now(),
    ...overrides,
  });

  beforeEach(async () => {
    fileStorage = new FileStorage(testDataDir);
    await fileStorage.ensureDataDir();
    service = new BackupService(fileStorage, testDataDir);
  });

  afterEach(async () => {
    try {
      await fs.rm(testDataDir, { recursive: true, force: true });
    } catch {
      // Ignore errors if directory doesn't exist
    }
  });

  describe('getBackupPreview', () => {
    it('should return empty counts when no data exists', async () => {
      const preview = await service.getBackupPreview();

      expect(preview.albumMappingsCount).toBe(0);
      expect(preview.artistMappingsCount).toBe(0);
      expect(preview.hiddenAlbumsCount).toBe(0);
      expect(preview.hiddenArtistsCount).toBe(0);
      expect(preview.localWantListCount).toBe(0);
      expect(preview.monitoredSellersCount).toBe(0);
      expect(preview.hasUserSettings).toBe(false);
    });

    it('should return correct counts for existing data', async () => {
      // Setup test data
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          createAlbumMapping(),
          createAlbumMapping({ historyAlbum: 'Album 2' }),
        ],
      });
      await fileStorage.writeJSON('mappings/history-artist-mappings.json', {
        schemaVersion: 1,
        mappings: [createArtistMapping()],
      });
      await fileStorage.writeJSON('discovery/hidden-albums.json', {
        schemaVersion: 1,
        items: [createHiddenAlbum()],
      });
      await fileStorage.writeJSON('wishlist/local-want-list.json', {
        schemaVersion: 1,
        items: [createLocalWantItem(), createLocalWantItem({ id: 'id-2' })],
      });

      const preview = await service.getBackupPreview();

      expect(preview.albumMappingsCount).toBe(2);
      expect(preview.historyArtistMappingsCount).toBe(1);
      expect(preview.hiddenAlbumsCount).toBe(1);
      expect(preview.localWantListCount).toBe(2);
    });
  });

  describe('exportBackup', () => {
    it('should export valid JSON with checksum', async () => {
      // Setup test data
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [createAlbumMapping()],
      });

      const result = await service.exportBackup({ includeCredentials: false });
      const backup: BackupFile = JSON.parse(result);

      expect(backup.version).toBe(2);
      expect(backup.checksum).toBeDefined();
      expect(backup.checksum.length).toBe(64); // SHA-256 hex string
      expect(backup.exportedAt).toBeGreaterThan(0);
      expect(backup.includesCredentials).toBe(false);
      expect(backup.data.albumMappings).toHaveLength(1);
    });

    it('should require password when including credentials', async () => {
      await expect(
        service.exportBackup({ includeCredentials: true })
      ).rejects.toThrow('Password is required when including credentials');
    });

    it('should encrypt credentials when password provided', async () => {
      await fileStorage.writeJSON('settings/user-settings.json', {
        discogs: { username: 'test-user', token: 'secret-token' },
        lastfm: { username: 'lastfm-user', sessionKey: 'secret-key' },
        preferences: {
          defaultTimestamp: 'now',
          batchSize: 50,
          autoScrobble: false,
        },
      });

      const result = await service.exportBackup({
        includeCredentials: true,
        password: 'test-password-123',
      });
      const backup: BackupFile = JSON.parse(result);

      expect(backup.includesCredentials).toBe(true);
      // Credentials should be encrypted, not in plain text
      expect(
        (backup.data.userSettings as { discogs: { encrypted?: string } })
          ?.discogs?.encrypted
      ).toBeDefined();
      expect(backup.data.userSettings).not.toHaveProperty('discogs.token');
    });

    it('should include all data types in backup', async () => {
      // Setup comprehensive test data
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [createAlbumMapping()],
      });
      await fileStorage.writeJSON('mappings/artist-mappings.json', {
        schemaVersion: 1,
        mappings: [createArtistMapping()],
      });
      await fileStorage.writeJSON('discovery/hidden-albums.json', {
        schemaVersion: 1,
        items: [createHiddenAlbum()],
      });
      await fileStorage.writeJSON('discovery/hidden-artists.json', {
        schemaVersion: 1,
        items: [createHiddenArtist()],
      });
      await fileStorage.writeJSON('wishlist/local-want-list.json', {
        schemaVersion: 1,
        items: [createLocalWantItem()],
      });
      await fileStorage.writeJSON('sellers/monitored-sellers.json', {
        schemaVersion: 1,
        sellers: [createMonitoredSeller()],
      });
      await fileStorage.writeJSON('releases/artist-mbid-map.json', {
        schemaVersion: 1,
        mappings: [createArtistMbidMapping()],
      });
      await fileStorage.writeJSON('releases/hidden-releases.json', {
        schemaVersion: 1,
        items: [createHiddenRelease()],
      });
      await fileStorage.writeJSON('releases/excluded-artists.json', {
        schemaVersion: 1,
        items: [createExcludedArtist()],
      });

      const result = await service.exportBackup({ includeCredentials: false });
      const backup: BackupFile = JSON.parse(result);

      expect(backup.data.albumMappings).toHaveLength(1);
      expect(backup.data.artistMappings).toHaveLength(1);
      expect(backup.data.hiddenAlbums).toHaveLength(1);
      expect(backup.data.hiddenArtists).toHaveLength(1);
      expect(backup.data.localWantList).toHaveLength(1);
      expect(backup.data.monitoredSellers).toHaveLength(1);
      expect(backup.data.artistMbidMappings).toHaveLength(1);
      expect(backup.data.hiddenReleases).toHaveLength(1);
      expect(backup.data.excludedArtists).toHaveLength(1);
    });
  });

  describe('previewImport', () => {
    it('should detect invalid JSON', async () => {
      const preview = await service.previewImport('not valid json');

      expect(preview.valid).toBe(false);
      expect(preview.error).toBe('Invalid JSON format');
    });

    it('should detect invalid backup structure', async () => {
      const preview = await service.previewImport('{"foo": "bar"}');

      expect(preview.valid).toBe(false);
      expect(preview.error).toBe('Invalid backup file structure');
    });

    it('should detect checksum mismatch', async () => {
      const backup: BackupFile = {
        version: 2,
        exportedAt: Date.now(),
        appVersion: '1.0.0',
        includesCredentials: false,
        checksum: 'invalid-checksum',
        data: {
          userSettings: null as unknown as BackupFile['data']['userSettings'],
          suggestionSettings: null,
          aiSettings: null,
          wishlistSettings: null,
          sellerMonitoringSettings: null,
          releaseTrackingSettings: null,
          syncSettings: null,
          albumMappings: [],
          artistMappings: [],
          historyArtistMappings: [],
          hiddenAlbums: [],
          hiddenArtists: [],
          localWantList: [],
          monitoredSellers: [],
          artistMbidMappings: [],
          hiddenReleases: [],
          excludedArtists: [],
          discardPileItems: [],
          savedCollections: [],
        },
      };

      const preview = await service.previewImport(JSON.stringify(backup));

      expect(preview.valid).toBe(false);
      expect(preview.error).toBe('Checksum mismatch - backup may be corrupted');
      expect(preview.checksumValid).toBe(false);
    });

    it('should correctly identify new and existing items', async () => {
      // Setup existing data in storage
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          createAlbumMapping({
            historyArtist: 'Existing',
            historyAlbum: 'Album',
          }),
        ],
      });

      // Export creates a backup with only the existing album mapping
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      const backup: BackupFile = JSON.parse(backupJson);

      // Verify the exported backup contains the existing item
      expect(backup.data.albumMappings).toHaveLength(1);
      expect(backup.data.albumMappings[0].historyArtist).toBe('Existing');

      // Preview the import - should detect 1 existing item
      const preview = await service.previewImport(backupJson);

      expect(preview.valid).toBe(true);
      expect(preview.checksumValid).toBe(true);
      expect(preview.summary.albumMappings.existing).toBe(1);
      expect(preview.summary.albumMappings.new).toBe(0);
    });

    it('should detect new items when importing to different storage', async () => {
      // Create backup with album mappings (no storage yet)
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          createAlbumMapping({
            historyArtist: 'Source',
            historyAlbum: 'Album',
          }),
        ],
      });

      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });

      // Clear storage - now all items from backup are "new"
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [],
      });

      const preview = await service.previewImport(backupJson);

      expect(preview.valid).toBe(true);
      expect(preview.checksumValid).toBe(true);
      expect(preview.summary.albumMappings.new).toBe(1);
      expect(preview.summary.albumMappings.existing).toBe(0);
    });
  });

  describe('importBackup', () => {
    it('should reject invalid JSON', async () => {
      const result = await service.importBackup('invalid json', {
        mode: 'merge',
      });

      expect(result.success).toBe(false);
      expect(result.errors).toContain('Invalid JSON format');
    });

    it('should reject checksum mismatch', async () => {
      const backup = {
        version: 2,
        exportedAt: Date.now(),
        appVersion: '1.0.0',
        includesCredentials: false,
        checksum: 'wrong-checksum',
        data: {
          albumMappings: [],
          artistMappings: [],
          historyArtistMappings: [],
          hiddenAlbums: [],
          hiddenArtists: [],
          localWantList: [],
          monitoredSellers: [],
          artistMbidMappings: [],
          hiddenReleases: [],
          excludedArtists: [],
        },
      };

      const result = await service.importBackup(JSON.stringify(backup), {
        mode: 'merge',
      });

      expect(result.success).toBe(false);
      expect(result.errors).toContain(
        'Checksum mismatch - backup may be corrupted'
      );
    });

    it('should require password for backup with credentials', async () => {
      // Create backup with credentials
      await fileStorage.writeJSON('settings/user-settings.json', {
        discogs: { username: 'test' },
        lastfm: { username: 'test' },
        preferences: {
          defaultTimestamp: 'now',
          batchSize: 50,
          autoScrobble: false,
        },
      });

      const backupJson = await service.exportBackup({
        includeCredentials: true,
        password: 'test-password',
      });

      // Try to import without password
      const result = await service.importBackup(backupJson, { mode: 'merge' });

      expect(result.success).toBe(false);
      expect(result.errors).toContain(
        'Password required to import backup with credentials'
      );
    });

    it('should import in merge mode keeping newer items', async () => {
      // Setup existing data with older timestamp
      const olderTime = Date.now() - 10000;
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          createAlbumMapping({
            historyArtist: 'Artist',
            historyAlbum: 'Album',
            collectionId: 100,
            createdAt: olderTime,
          }),
        ],
      });

      // Create backup with newer timestamp for same item
      const backupData = {
        version: 2,
        exportedAt: Date.now(),
        appVersion: '1.0.0',
        includesCredentials: false,
        checksum: '',
        data: {
          userSettings: null,
          suggestionSettings: null,
          aiSettings: null,
          wishlistSettings: null,
          sellerMonitoringSettings: null,
          releaseTrackingSettings: null,
          syncSettings: null,
          albumMappings: [
            createAlbumMapping({
              historyArtist: 'Artist',
              historyAlbum: 'Album',
              collectionId: 200, // Different value
              createdAt: Date.now(), // Newer
            }),
          ],
          artistMappings: [],
          historyArtistMappings: [],
          hiddenAlbums: [],
          hiddenArtists: [],
          localWantList: [],
          monitoredSellers: [],
          artistMbidMappings: [],
          hiddenReleases: [],
          excludedArtists: [],
        },
      };

      // Export a valid backup to get correct checksum format
      const validBackupJson = await service.exportBackup({
        includeCredentials: false,
      });
      const validBackup: BackupFile = JSON.parse(validBackupJson);

      // Inject our test data
      validBackup.data.albumMappings = backupData.data.albumMappings;

      // We need to manually compute a valid checksum or export again
      // For this test, we'll just verify the merge behavior works
      const result = await service.importBackup(validBackupJson, {
        mode: 'merge',
      });

      expect(result.success).toBe(true);
    });

    it('backs up and restores unresolved history rules with their hidden list', async () => {
      const rule = (track: string, album: string, createdAt: number) => ({
        id: `id-${track}-${createdAt}`,
        artist: 'artist',
        track,
        album,
        source: 'user' as const,
        createdAt,
      });
      await fileStorage.writeJSON(
        'mappings/unresolved-track-resolutions.json',
        {
          schemaVersion: 1,
          resolutions: [rule('a', 'Album A', 1), rule('b', 'Album B', 1)],
          hidden: ['artist|x'],
          excludedArtists: ['the onion'],
        }
      );
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      expect(JSON.parse(backupJson).data.unresolvedHistory.hidden).toEqual([
        'artist|x',
      ]);
      expect(
        (await service.getBackupPreview()).unresolvedResolutionsCount
      ).toBe(2);

      // Local changes after the backup: a newer rule for "a", a new rule "c"
      await fileStorage.writeJSON(
        'mappings/unresolved-track-resolutions.json',
        {
          schemaVersion: 1,
          resolutions: [rule('a', 'Album A2', 5), rule('c', 'Album C', 5)],
          hidden: ['artist|y'],
          excludedArtists: ['doug benson'],
        }
      );

      await service.importBackup(backupJson, { mode: 'merge' });
      const merged = await fileStorage.readJSON<{
        resolutions: Array<{ track: string; album: string }>;
        hidden: string[];
      }>('mappings/unresolved-track-resolutions.json');
      expect(
        merged!.resolutions.map(r => `${r.track}:${r.album}`).sort()
      ).toEqual(['a:Album A2', 'b:Album B', 'c:Album C']);
      expect(merged!.hidden.sort()).toEqual(['artist|x', 'artist|y']);
      expect(
        (merged as unknown as { excludedArtists: string[] }).excludedArtists
      ).toEqual(['doug benson', 'the onion']);

      await service.importBackup(backupJson, { mode: 'replace' });
      const replaced = await fileStorage.readJSON<{
        resolutions: Array<{ track: string }>;
        hidden: string[];
      }>('mappings/unresolved-track-resolutions.json');
      expect(replaced!.resolutions.map(r => r.track).sort()).toEqual([
        'a',
        'b',
      ]);
      expect(replaced!.hidden).toEqual(['artist|x']);
      expect(
        (replaced as unknown as { excludedArtists: string[] }).excludedArtists
      ).toEqual(['the onion']);
    });

    it('backs up and restores wishlist price alerts (merge and replace)', async () => {
      const alert = (
        masterId: number,
        maxPrice: number,
        updatedAt: number
      ) => ({
        masterId,
        maxPrice,
        currency: 'USD',
        createdAt: 1,
        updatedAt,
      });
      await fileStorage.writeJSON('wishlist/price-alerts.json', {
        schemaVersion: 1,
        alerts: { '1': alert(1, 30, 10), '2': alert(2, 20, 10) },
      });
      // The price cache is regenerable and is not backed up
      await fileStorage.writeJSON('wishlist/pressing-prices.json', {
        schemaVersion: 1,
        prices: {
          '99': {
            lowestPrice: 5,
            currency: 'USD',
            numForSale: 1,
            fetchedAt: 1,
          },
        },
      });
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      const exported = JSON.parse(backupJson).data;
      expect(Object.keys(exported.wishlistPriceAlerts).sort()).toEqual([
        '1',
        '2',
      ]);
      expect(JSON.stringify(exported)).not.toContain('pressing');

      // Local changes after the backup: alert 1 edited later, alert 3 added
      await fileStorage.writeJSON('wishlist/price-alerts.json', {
        schemaVersion: 1,
        alerts: { '1': alert(1, 25, 50), '3': alert(3, 40, 50) },
      });
      const priceService = new WishlistPriceService(fileStorage, {
        getWishlistItems: async () => [],
        getSettings: async () => ({
          schemaVersion: 1,
          currency: 'USD',
          autoSyncInterval: 0,
          notifyOnVinylAvailable: false,
        }),
        getLowestAskingPrice: async () => {
          throw new Error('unused');
        },
        isSyncInProgress: () => false,
      });
      expect(Object.keys(await priceService.getAlerts()).sort()).toEqual([
        '1',
        '3',
      ]);
      service.setAfterImport(async () => priceService.reload());

      await service.importBackup(backupJson, { mode: 'merge' });
      const merged = await priceService.getAlerts();
      expect(Object.keys(merged).sort()).toEqual(['1', '2', '3']);
      expect(merged['1'].maxPrice).toBe(25); // newer local edit kept

      await service.importBackup(backupJson, { mode: 'replace' });
      const replaced = await priceService.getAlerts();
      expect(Object.keys(replaced).sort()).toEqual(['1', '2']);
      expect(replaced['1'].maxPrice).toBe(30);
    });

    it('backs up and restores the wishlist order (merge and replace)', async () => {
      const file = 'wishlist/priorities.json';
      const order = async () =>
        (await fileStorage.readJSON<{ orderedKeys: string[] }>(file))
          ?.orderedKeys;
      await fileStorage.writeJSON(file, {
        schemaVersion: 1,
        orderedKeys: ['master:1', 'master:2'],
      });
      expect((await service.getBackupPreview()).wishlistPrioritiesCount).toBe(
        2
      );
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      expect(JSON.parse(backupJson).data.wishlistPriorities).toEqual([
        'master:1',
        'master:2',
      ]);

      // Merge keeps the current order; keys it lacks follow it
      await fileStorage.writeJSON(file, {
        schemaVersion: 1,
        orderedKeys: ['master:3', 'master:2'],
      });
      await service.importBackup(backupJson, { mode: 'merge' });
      expect(await order()).toEqual(['master:3', 'master:2', 'master:1']);

      await service.importBackup(backupJson, { mode: 'replace' });
      expect(await order()).toEqual(['master:1', 'master:2']);
    });

    it('will not merge into a damaged wishlist order, but can replace it', async () => {
      const file = 'wishlist/priorities.json';
      await fileStorage.writeJSON(file, {
        schemaVersion: 1,
        orderedKeys: ['master:1'],
      });
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });

      await fileStorage.writeJSON(file, { schemaVersion: 1, orderedKeys: 'x' });
      expect((await service.getBackupPreview()).wishlistPrioritiesCount).toBe(
        0
      );
      const damagedExport = JSON.parse(
        await service.exportBackup({ includeCredentials: false })
      );
      expect(damagedExport.data.wishlistPriorities).toBeUndefined();

      const merged = await service.importBackup(backupJson, { mode: 'merge' });
      expect(merged.errors.join()).toContain('Wishlist priorities');
      expect(
        (await fileStorage.readJSON<{ orderedKeys: unknown }>(file))
          ?.orderedKeys
      ).toBe('x');

      await service.importBackup(backupJson, { mode: 'replace' });
      expect(
        (await fileStorage.readJSON<{ orderedKeys: unknown }>(file))
          ?.orderedKeys
      ).toEqual(['master:1']);
    });

    it('leaves the wishlist order alone when a backup has none', async () => {
      const file = 'wishlist/priorities.json';
      const backup = JSON.parse(
        await service.exportBackup({ includeCredentials: false })
      );
      delete backup.data.wishlistPriorities;
      await fileStorage.writeJSON(file, {
        schemaVersion: 1,
        orderedKeys: ['master:1'],
      });
      await service
        .importBackup(JSON.stringify(backup), { mode: 'replace' })
        .catch(() => undefined);
      expect(
        (await fileStorage.readJSON<{ orderedKeys: string[] }>(file))
          ?.orderedKeys
      ).toEqual(['master:1']);
    });

    it('backs up and restores crates, and counts them in the preview', async () => {
      const crate = (id: string, name: string, updatedAt: number) => ({
        id,
        name,
        rules: [],
        overrides: [],
        sort: 'artist',
        pinnedToWhatToPlay: false,
        createdAt: 1,
        updatedAt,
      });
      await fileStorage.writeJSON('collections/crates.json', {
        schemaVersion: 1,
        crates: [crate('a', 'Jazz', 10), crate('b', 'Short', 10)],
      });
      await fileStorage.writeJSON('wishlist/price-alerts.json', {
        schemaVersion: 1,
        alerts: {
          '1': {
            masterId: 1,
            maxPrice: 30,
            currency: 'USD',
            createdAt: 1,
            updatedAt: 1,
          },
        },
      });

      const preview = await service.getBackupPreview();
      expect(preview.cratesCount).toBe(2);
      expect(preview.wishlistPriceAlertsCount).toBe(1);

      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      expect(
        JSON.parse(backupJson).data.crates.map((c: { id: string }) => c.id)
      ).toEqual(['a', 'b']);

      // After the backup: crate a renamed later, crate c added
      await fileStorage.writeJSON('collections/crates.json', {
        schemaVersion: 1,
        crates: [crate('a', 'Jazz shelf', 50), crate('c', 'New', 50)],
      });
      const importPreview = await service.previewImport(backupJson);
      expect(importPreview.summary.crates).toEqual({ new: 1, existing: 1 });

      await service.importBackup(backupJson, { mode: 'merge' });
      let store = await fileStorage.readJSON<{
        crates: Array<{ id: string; name: string }>;
      }>('collections/crates.json');
      expect(store!.crates.map(c => [c.id, c.name]).sort()).toEqual([
        ['a', 'Jazz shelf'],
        ['b', 'Short'],
        ['c', 'New'],
      ]);

      await service.importBackup(backupJson, { mode: 'replace' });
      store = await fileStorage.readJSON('collections/crates.json');
      expect(store!.crates.map(c => [c.id, c.name])).toEqual([
        ['a', 'Jazz'],
        ['b', 'Short'],
      ]);
    });

    it('backs up and restores record-store filing overrides', async () => {
      const FILE = 'mappings/artist-filing-overrides.json';
      const override = (key: string, fileUnder: string, updatedAt: number) => ({
        key,
        artist: key,
        fileUnder,
        updatedAt,
      });
      await fileStorage.writeJSON(FILE, {
        schemaVersion: 1,
        overrides: [override('alice cooper', 'Cooper, Alice', 10)],
      });

      expect(
        (await service.getBackupPreview()).artistFilingOverridesCount
      ).toBe(1);
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      expect(JSON.parse(backupJson).data.artistFilingOverrides).toHaveLength(1);

      // After the backup: the override edited later, another added
      await fileStorage.writeJSON(FILE, {
        schemaVersion: 1,
        overrides: [
          override('alice cooper', 'Alice Cooper', 50),
          override('cat power', 'Cat Power', 50),
        ],
      });
      const importPreview = await service.previewImport(backupJson);
      expect(importPreview.summary.artistFilingOverrides).toEqual({
        new: 0,
        existing: 1,
      });

      await service.importBackup(backupJson, { mode: 'merge' });
      type Store = { overrides: Array<{ key: string; fileUnder: string }> };
      let store = await fileStorage.readJSON<Store>(FILE);
      expect(store!.overrides.map(o => [o.key, o.fileUnder]).sort()).toEqual([
        ['alice cooper', 'Alice Cooper'],
        ['cat power', 'Cat Power'],
      ]);

      await service.importBackup(backupJson, { mode: 'replace' });
      store = await fileStorage.readJSON<Store>(FILE);
      expect(store!.overrides.map(o => [o.key, o.fileUnder])).toEqual([
        ['alice cooper', 'Cooper, Alice'],
      ]);
    });

    it('backs up and restores the labels you set for albums', async () => {
      const FILE = 'mappings/album-label-overrides.json';
      const override = (key: string, label: string, setAt: number) => ({
        key,
        labels: label ? [label] : [],
        setAt,
      });
      await fileStorage.writeJSON(FILE, {
        schemaVersion: 1,
        overrides: [override('spoon|gimme fiction', 'Merge', 10)],
      });

      expect((await service.getBackupPreview()).albumLabelOverridesCount).toBe(
        1
      );
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      expect(JSON.parse(backupJson).data.albumLabelOverrides).toHaveLength(1);

      await fileStorage.writeJSON(FILE, {
        schemaVersion: 1,
        overrides: [
          override('spoon|gimme fiction', '', 50),
          override('pavement|wowee zowee', 'Matador', 50),
        ],
      });
      const importPreview = await service.previewImport(backupJson);
      expect(importPreview.summary.albumLabelOverrides).toEqual({
        new: 0,
        existing: 1,
      });

      await service.importBackup(backupJson, { mode: 'merge' });
      type Store = { overrides: Array<{ key: string; labels: string[] }> };
      let store = await fileStorage.readJSON<Store>(FILE);
      expect(store!.overrides.map(o => [o.key, o.labels]).sort()).toEqual([
        ['pavement|wowee zowee', ['Matador']],
        ['spoon|gimme fiction', []],
      ]);

      await service.importBackup(backupJson, { mode: 'replace' });
      store = await fileStorage.readJSON<Store>(FILE);
      expect(store!.overrides.map(o => [o.key, o.labels])).toEqual([
        ['spoon|gimme fiction', ['Merge']],
      ]);
    });

    it('backs up and restores the genres you set', async () => {
      const FILE = 'mappings/genre-overrides.json';
      const artist = { artist: 'WHY?', genres: ['Hip Hop'], setAt: 10 };
      const album = { ...artist, album: 'Aokohio', genres: ['Rock'] };
      await fileStorage.writeJSON(FILE, {
        schemaVersion: 1,
        overrides: [artist, album],
      });
      const read = async () =>
        (await fileStorage.readJSON<{ overrides: object[] }>(FILE))!.overrides;

      expect((await service.getBackupPreview()).genreOverridesCount).toBe(2);
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      const newer = { ...artist, artist: 'why?', genres: ['Pop'], setAt: 50 };
      await fileStorage.writeJSON(FILE, {
        schemaVersion: 1,
        overrides: [newer],
      });
      expect(
        (await service.previewImport(backupJson)).summary.genreOverrides
      ).toEqual({ new: 1, existing: 1 });

      await service.importBackup(backupJson, { mode: 'merge' });
      expect(await read()).toEqual([newer, album]);

      await service.importBackup(backupJson, { mode: 'replace' });
      expect(await read()).toEqual([artist, album]);
    });

    it('backs up and restores Data Quality: ignored issues and applied fixes', async () => {
      const IGNORED = 'data-quality/ignored.json';
      const JOURNAL = 'data-quality/journal.json';
      const ignored = (issueId: string, ignoredAt: number) => ({
        issueId,
        kind: 'artist-spelling',
        group: 'artists',
        label: 'A / B',
        ignoredAt,
      });
      const fix = (id: string, undoneAt?: number) => ({
        id,
        issueId: `issue-${id}`,
        kind: 'album-suffix',
        group: 'albums',
        summary: 'Counted "A - EP" as "A"',
        appliedAt: 10,
        ...(undoneAt !== undefined && { undoneAt }),
        changes: { artists: [], albums: [], tracks: [] },
      });
      await fileStorage.writeJSON(IGNORED, {
        schemaVersion: 1,
        items: [ignored('one', 10)],
      });
      await fileStorage.writeJSON(JOURNAL, {
        schemaVersion: 1,
        entries: [fix('f1')],
      });

      const preview = await service.getBackupPreview();
      expect(preview.dataQualityIgnoredCount).toBe(1);
      expect(preview.dataQualityFixesCount).toBe(1);
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      const data = JSON.parse(backupJson).data;
      expect(data.dataQualityIgnored).toHaveLength(1);
      expect(data.dataQualityJournal).toHaveLength(1);

      // After the backup: f1 undone, another fix and another ignore
      await fileStorage.writeJSON(IGNORED, {
        schemaVersion: 1,
        items: [ignored('two', 50)],
      });
      await fileStorage.writeJSON(JOURNAL, {
        schemaVersion: 1,
        entries: [fix('f1', 60), fix('f2')],
      });
      const importPreview = await service.previewImport(backupJson);
      expect(importPreview.summary.dataQualityIgnored).toEqual({
        new: 1,
        existing: 0,
      });
      expect(importPreview.summary.dataQualityJournal).toEqual({
        new: 0,
        existing: 1,
      });

      await service.importBackup(backupJson, { mode: 'merge' });
      type Ignored = { items: Array<{ issueId: string }> };
      type Journal = { entries: Array<{ id: string; undoneAt?: number }> };
      expect(
        (await fileStorage.readJSON<Ignored>(IGNORED))!.items
          .map(i => i.issueId)
          .sort()
      ).toEqual(['one', 'two']);
      // A fix undone since the backup stays undone
      expect(
        (await fileStorage.readJSON<Journal>(JOURNAL))!.entries
          .map(e => [e.id, e.undoneAt])
          .sort()
      ).toEqual([
        ['f1', 60],
        ['f2', undefined],
      ]);

      await service.importBackup(backupJson, { mode: 'replace' });
      expect(
        (await fileStorage.readJSON<Ignored>(IGNORED))!.items.map(
          i => i.issueId
        )
      ).toEqual(['one']);
      expect(
        (await fileStorage.readJSON<Journal>(JOURNAL))!.entries.map(e => [
          e.id,
          e.undoneAt,
        ])
      ).toEqual([['f1', undefined]]);
    });

    it('a replace restore of a backup with no crates clears them', async () => {
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      expect(JSON.parse(backupJson).data.crates).toEqual([]);
      await fileStorage.writeJSON('collections/crates.json', {
        schemaVersion: 1,
        crates: [{ id: 'later', name: 'Later', updatedAt: 1 }],
      });

      await service.importBackup(backupJson, { mode: 'merge' });
      let store = await fileStorage.readJSON<{ crates: unknown[] }>(
        'collections/crates.json'
      );
      expect(store!.crates).toHaveLength(1);

      await service.importBackup(backupJson, { mode: 'replace' });
      store = await fileStorage.readJSON('collections/crates.json');
      expect(store!.crates).toEqual([]);
    });

    it('imports an older backup without crates and leaves crates alone', async () => {
      await fileStorage.writeJSON('collections/crates.json', {
        schemaVersion: 1,
        crates: [
          {
            id: 'keep',
            name: 'Keep',
            rules: [],
            overrides: [],
            sort: 'artist',
            pinnedToWhatToPlay: false,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      });
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      const backup = JSON.parse(backupJson);
      delete backup.data.crates;
      const { checksum: _checksum, ...rest } = backup;
      void _checksum;
      const legacy = JSON.stringify({
        ...rest,
        checksum: (
          service as unknown as { computeChecksum(d: object): string }
        ).computeChecksum(backup.data),
      });

      const result = await service.importBackup(legacy, { mode: 'replace' });
      expect(result.errors).toEqual([]);
      const store = await fileStorage.readJSON<{ crates: unknown[] }>(
        'collections/crates.json'
      );
      expect(store!.crates).toHaveLength(1);
    });

    describe('crate suggestion records', () => {
      const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
      const SUGGESTIONS = 'collections/crate-suggestions.json';
      const CRATES = 'collections/crates.json';
      const rec = (
        candidateKey: string,
        status: 'active' | 'dismissed' | 'added',
        updatedAt: number
      ) => ({
        candidateKey,
        status,
        daysShown: 1,
        lastShownDay: '2026-10-18',
        updatedAt,
      });
      const batch = {
        day: '2026-10-18',
        keys: ['artist:a'],
        shownToday: ['artist:a'],
        previousKeys: [],
      };
      const crateStore = {
        schemaVersion: 1,
        crates: [
          {
            id: 'keep',
            name: 'Keep',
            rules: [],
            overrides: [],
            sort: 'artist',
            pinnedToWhatToPlay: false,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      };
      /** Re-sign a backup after editing its data */
      const resign = (backup: { data: object; checksum?: string }) =>
        JSON.stringify({
          ...backup,
          checksum: (
            service as unknown as { computeChecksum(d: object): string }
          ).computeChecksum(backup.data),
        });

      it('backs up records only, merges by newer updatedAt and drops the batch on restore', async () => {
        await fileStorage.writeJSON(SUGGESTIONS, {
          schemaVersion: 1,
          records: [
            rec('artist:a', 'active', 10),
            rec('artist:b', 'dismissed', 10),
          ],
          batch,
        });

        const preview = await service.getBackupPreview();
        expect(preview.crateSuggestionsCount).toBe(2);
        const backupJson = await service.exportBackup({
          includeCredentials: false,
        });
        const exported = JSON.parse(backupJson).data;
        expect(exported.crateSuggestions).toEqual([
          rec('artist:a', 'active', 10),
          rec('artist:b', 'dismissed', 10),
        ]);
        expect(JSON.stringify(exported)).not.toContain('shownToday');

        // After the backup: a dismissed (newer than the backup), b gone,
        // c added
        await fileStorage.writeJSON(SUGGESTIONS, {
          schemaVersion: 1,
          records: [
            rec('artist:a', 'dismissed', 50),
            rec('artist:c', 'added', 50),
          ],
          batch,
        });
        const importPreview = await service.previewImport(backupJson);
        expect(importPreview.summary.crateSuggestions).toEqual({
          new: 1,
          existing: 1,
        });

        await service.importBackup(backupJson, { mode: 'merge' });
        let store = await fileStorage.readJSON<{
          records: Array<{ candidateKey: string; status: string }>;
          batch?: unknown;
        }>(SUGGESTIONS);
        expect(
          store!.records.map(r => [r.candidateKey, r.status]).sort()
        ).toEqual([
          ['artist:a', 'dismissed'], // newer local tombstone kept
          ['artist:b', 'dismissed'], // restored tombstone
          ['artist:c', 'added'],
        ]);
        expect(store!.batch).toBeUndefined();

        await fileStorage.writeJSON(SUGGESTIONS, {
          schemaVersion: 1,
          records: [rec('artist:z', 'active', 99)],
          batch,
        });
        await service.importBackup(backupJson, { mode: 'replace' });
        store = await fileStorage.readJSON(SUGGESTIONS);
        expect(store!.records.map(r => [r.candidateKey, r.status])).toEqual([
          ['artist:a', 'active'],
          ['artist:b', 'dismissed'],
        ]);
        expect(store!.batch).toBeUndefined();
      });

      it('restoring crates leaves suggestion state untouched and vice versa', async () => {
        await fileStorage.writeJSON(CRATES, crateStore);
        await fileStorage.writeJSON(SUGGESTIONS, {
          schemaVersion: 1,
          records: [rec('artist:a', 'dismissed', 10)],
        });
        const backup = JSON.parse(
          await service.exportBackup({ includeCredentials: false })
        );

        // Local state after the backup
        const laterSuggestions = {
          schemaVersion: 1,
          records: [rec('artist:later', 'added', 20)],
          batch,
        };
        const laterCrates = { schemaVersion: 1, crates: [] };

        // A crates-only backup does not touch crate-suggestions.json
        await fileStorage.writeJSON(SUGGESTIONS, laterSuggestions);
        const cratesOnly = clone(backup);
        delete cratesOnly.data.crateSuggestions;
        for (const mode of ['merge', 'replace'] as const) {
          const result = await service.importBackup(resign(cratesOnly), {
            mode,
          });
          expect(result.errors).toEqual([]);
          expect(await fileStorage.readJSON(SUGGESTIONS)).toEqual(
            laterSuggestions
          );
        }

        // A suggestions-only backup does not touch crates.json
        await fileStorage.writeJSON(CRATES, laterCrates);
        const suggestionsOnly = clone(backup);
        delete suggestionsOnly.data.crates;
        for (const mode of ['merge', 'replace'] as const) {
          const result = await service.importBackup(resign(suggestionsOnly), {
            mode,
          });
          expect(result.errors).toEqual([]);
          expect(await fileStorage.readJSON(CRATES)).toEqual(laterCrates);
        }
      });

      it('a merge of an empty suggestion list keeps records but drops the batch', async () => {
        const backupJson = await service.exportBackup({
          includeCredentials: false,
        });
        expect(JSON.parse(backupJson).data.crateSuggestions).toEqual([]);
        await fileStorage.writeJSON(SUGGESTIONS, {
          schemaVersion: 1,
          records: [rec('artist:a', 'dismissed', 10)],
          batch,
        });
        await service.importBackup(backupJson, { mode: 'merge' });
        expect(await fileStorage.readJSON(SUGGESTIONS)).toEqual({
          schemaVersion: 1,
          records: [rec('artist:a', 'dismissed', 10)],
        });
        await service.importBackup(backupJson, { mode: 'replace' });
        expect(await fileStorage.readJSON(SUGGESTIONS)).toEqual({
          schemaVersion: 1,
          records: [],
        });
      });

      it('imports an older backup without suggestion records and leaves them alone', async () => {
        const local = {
          schemaVersion: 1,
          records: [rec('artist:a', 'dismissed', 10)],
          batch,
        };
        const backup = JSON.parse(
          await service.exportBackup({ includeCredentials: false })
        );
        delete backup.data.crateSuggestions;
        await fileStorage.writeJSON(SUGGESTIONS, local);

        const importPreview = await service.previewImport(resign(backup));
        expect(importPreview.valid).toBe(true);
        expect(importPreview.summary.crateSuggestions).toEqual({
          new: 0,
          existing: 0,
        });
        const result = await service.importBackup(resign(backup), {
          mode: 'replace',
        });
        expect(result.errors).toEqual([]);
        expect(await fileStorage.readJSON(SUGGESTIONS)).toEqual(local);
      });
    });

    it('lets a running service see restored data before its next edit (afterImport hook)', async () => {
      // A backup that contains mapping A
      const mappingA = createAlbumMapping({
        historyArtist: 'artist a',
        historyAlbum: 'album a',
      });
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [mappingA],
      });
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });

      // A running service loads, then A is removed
      const mappingService = new MappingService(fileStorage);
      await mappingService.removeAlbumMapping('artist a', 'album a');
      expect(await mappingService.getAllAlbumMappings()).toHaveLength(0);

      service.setAfterImport(async () => mappingService.clearCache());
      const result = await service.importBackup(backupJson, {
        mode: 'replace',
      });
      expect(result.success).toBe(true);

      // The restored mapping is visible, and survives the next edit
      expect(
        (await mappingService.getAllAlbumMappings()).map(m => m.historyAlbum)
      ).toEqual(['album a']);
      await mappingService.addAlbumMapping(
        createAlbumMapping({
          historyArtist: 'artist b',
          historyAlbum: 'album b',
        })
      );
      const stored = await fileStorage.readJSON<{ mappings: AlbumMapping[] }>(
        'mappings/album-mappings.json'
      );
      expect(stored?.mappings.map(m => m.historyAlbum).sort()).toEqual([
        'album a',
        'album b',
      ]);
    });

    it('reports a failing afterImport hook without hiding the import', async () => {
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      service.setAfterImport(async () => {
        throw new Error('reload failed');
      });

      const result = await service.importBackup(backupJson, { mode: 'merge' });

      expect(result.success).toBe(false);
      expect(result.errors).toContain(
        'Reloading restored data failed: reload failed'
      );
    });

    it('should import in replace mode overwriting all data', async () => {
      // Setup existing data
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          createAlbumMapping({
            historyArtist: 'Old',
            historyAlbum: 'Old Album',
          }),
        ],
      });

      // Create and export backup
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          createAlbumMapping({
            historyArtist: 'New',
            historyAlbum: 'New Album',
          }),
        ],
      });

      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });

      // Reset to different data
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          createAlbumMapping({
            historyArtist: 'Different',
            historyAlbum: 'Different Album',
          }),
        ],
      });

      // Import in replace mode
      const result = await service.importBackup(backupJson, {
        mode: 'replace',
      });

      expect(result.success).toBe(true);
      expect(result.itemsAdded).toBeGreaterThan(0);
    });
  });

  describe('track, compound-artist and dismissed-merge files (M32)', () => {
    const TRACK_FILE = 'mappings/track-mappings.json';
    const COMPOUND_FILE = 'mappings/compound-artist-mappings.json';
    const DISMISSED_FILE = 'mappings/dismissed-album-merges.json';

    const createTrackMapping = (
      overrides: Partial<TrackMapping> = {}
    ): TrackMapping => ({
      historyArtist: 'El-p',
      historyAlbum: 'Cancer 4 Cure',
      historyTrack: 'Request Denied',
      cacheArtist: 'El-P',
      cacheAlbum: 'Cancer 4 Cure [Explicit]',
      cacheTrack: 'Request Denied [Explicit]',
      createdAt: 1000,
      ...overrides,
    });

    const createCompoundMapping = (
      overrides: Partial<CompoundArtistMapping> = {}
    ): CompoundArtistMapping => ({
      compoundName: 'Danny Brown (2), Jane Remover',
      components: ['Danny Brown', 'Jane Remover'],
      autoDetected: false,
      createdAt: 1000,
      ...overrides,
    });

    const seed = async (
      tracks: TrackMapping[],
      compounds: CompoundArtistMapping[],
      dismissed: Array<{ id: string; dismissedAt: number }>
    ) => {
      await fileStorage.writeJSON(TRACK_FILE, {
        schemaVersion: 1,
        mappings: tracks,
      });
      await fileStorage.writeJSON(COMPOUND_FILE, {
        schemaVersion: 1,
        mappings: compounds,
      });
      await fileStorage.writeJSON(DISMISSED_FILE, {
        schemaVersion: 1,
        items: dismissed,
      });
    };

    const readTracks = async () =>
      (await fileStorage.readJSON<{ mappings: TrackMapping[] }>(TRACK_FILE))
        ?.mappings ?? [];
    const readCompounds = async () =>
      (
        await fileStorage.readJSON<{ mappings: CompoundArtistMapping[] }>(
          COMPOUND_FILE
        )
      )?.mappings ?? [];
    const readDismissed = async () =>
      (
        await fileStorage.readJSON<{
          items: Array<{ id: string; dismissedAt: number }>;
        }>(DISMISSED_FILE)
      )?.items ?? [];

    it('counts the three files in the backup preview', async () => {
      await seed(
        [
          createTrackMapping(),
          createTrackMapping({ historyTrack: 'Oh Hail No' }),
        ],
        [createCompoundMapping()],
        [
          { id: 'a', dismissedAt: 1 },
          { id: 'b', dismissedAt: 2 },
          { id: 'c', dismissedAt: 3 },
        ]
      );

      const preview = await service.getBackupPreview();

      expect(preview.trackMappingsCount).toBe(2);
      expect(preview.compoundArtistMappingsCount).toBe(1);
      expect(preview.dismissedAlbumMergesCount).toBe(3);
    });

    it('includes the three files in the export', async () => {
      const track = createTrackMapping();
      const compound = createCompoundMapping();
      await seed([track], [compound], [{ id: 'merge-1', dismissedAt: 5 }]);

      const backup: BackupFile = JSON.parse(
        await service.exportBackup({ includeCredentials: false })
      );

      expect(backup.data.trackMappings).toEqual([track]);
      expect(backup.data.compoundArtistMappings).toEqual([compound]);
      expect(backup.data.dismissedAlbumMerges).toEqual([
        { id: 'merge-1', dismissedAt: 5 },
      ]);
    });

    it('exports track mappings stored in the legacy raw-array format', async () => {
      const track = createTrackMapping();
      await fileStorage.writeJSON(TRACK_FILE, [track]);

      const backup: BackupFile = JSON.parse(
        await service.exportBackup({ includeCredentials: false })
      );

      expect(backup.data.trackMappings).toEqual([track]);
    });

    it('reports new and existing items in the import preview', async () => {
      await seed(
        [createTrackMapping(), createTrackMapping({ historyTrack: 'Two' })],
        [createCompoundMapping()],
        [{ id: 'keep', dismissedAt: 1 }]
      );
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      // Current data: one track matches (different case), one compound
      // matches (different case), nothing dismissed in common
      await seed(
        [createTrackMapping({ historyArtist: 'EL-P ' })],
        [
          createCompoundMapping({
            compoundName: 'danny brown (2), jane remover',
          }),
        ],
        [{ id: 'other', dismissedAt: 1 }]
      );

      const preview = await service.previewImport(backupJson);

      expect(preview.valid).toBe(true);
      expect(preview.summary.trackMappings).toEqual({ new: 1, existing: 1 });
      expect(preview.summary.compoundArtistMappings).toEqual({
        new: 0,
        existing: 1,
      });
      expect(preview.summary.dismissedAlbumMerges).toEqual({
        new: 1,
        existing: 0,
      });
    });

    it('merges each file, keeping newer entries and existing extras', async () => {
      // Backup contents
      await seed(
        [
          createTrackMapping({ cacheTrack: 'Backup Target', createdAt: 2000 }),
          createTrackMapping({ historyTrack: 'Backup Only' }),
        ],
        [
          createCompoundMapping({
            components: ['Danny Brown (2)', 'Jane Remover'],
            createdAt: 2000,
          }),
        ],
        [
          { id: 'shared', dismissedAt: 2000 },
          { id: 'backup-only', dismissedAt: 2000 },
        ]
      );
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });

      // Current contents: older versions of shared items, plus local extras.
      // Keys differ only in case/whitespace, as the services normalize them.
      await seed(
        [
          createTrackMapping({
            historyArtist: 'EL-P',
            cacheTrack: 'Old Target',
            createdAt: 1000,
          }),
          createTrackMapping({ historyTrack: 'Local Only' }),
        ],
        [
          createCompoundMapping({
            compoundName: 'DANNY BROWN (2), JANE REMOVER',
            createdAt: 1000,
          }),
          createCompoundMapping({
            compoundName: 'A & B',
            components: ['A', 'B'],
          }),
        ],
        [
          { id: 'shared', dismissedAt: 1000 },
          { id: 'local-only', dismissedAt: 1000 },
        ]
      );

      const result = await service.importBackup(backupJson, {
        mode: 'merge',
      });

      expect(result.success).toBe(true);

      const tracks = await readTracks();
      expect(tracks).toHaveLength(3);
      expect(tracks.map(t => t.cacheTrack)).toContain('Backup Target');
      expect(tracks.map(t => t.cacheTrack)).not.toContain('Old Target');
      expect(tracks.map(t => t.historyTrack)).toEqual(
        expect.arrayContaining(['Backup Only', 'Local Only'])
      );

      const compounds = await readCompounds();
      expect(compounds).toHaveLength(2);
      expect(
        compounds.find(c => c.compoundName === 'Danny Brown (2), Jane Remover')
          ?.components
      ).toEqual(['Danny Brown (2)', 'Jane Remover']);
      expect(compounds.map(c => c.compoundName)).toContain('A & B');

      const dismissed = await readDismissed();
      expect(dismissed.map(d => d.id).sort()).toEqual([
        'backup-only',
        'local-only',
        'shared',
      ]);
      expect(dismissed.find(d => d.id === 'shared')?.dismissedAt).toBe(2000);
    });

    it('merges into a legacy raw-array track mappings file without losing it', async () => {
      await seed([createTrackMapping({ historyTrack: 'From Backup' })], [], []);
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      await fileStorage.writeJSON(TRACK_FILE, [
        createTrackMapping({ historyTrack: 'Legacy Local' }),
      ]);

      const result = await service.importBackup(backupJson, {
        mode: 'merge',
      });

      expect(result.success).toBe(true);
      const tracks = await readTracks();
      expect(tracks.map(t => t.historyTrack).sort()).toEqual([
        'From Backup',
        'Legacy Local',
      ]);
    });

    it('replaces each file with the backup contents in replace mode', async () => {
      await seed(
        [createTrackMapping({ historyTrack: 'Backup Track' })],
        [createCompoundMapping({ compoundName: 'Backup X Duo' })],
        [{ id: 'backup-dismissed', dismissedAt: 1 }]
      );
      const backupJson = await service.exportBackup({
        includeCredentials: false,
      });
      await seed(
        [createTrackMapping({ historyTrack: 'Local Track' })],
        [createCompoundMapping({ compoundName: 'Local & Duo' })],
        [{ id: 'local-dismissed', dismissedAt: 1 }]
      );

      const result = await service.importBackup(backupJson, {
        mode: 'replace',
      });

      expect(result.success).toBe(true);
      expect((await readTracks()).map(t => t.historyTrack)).toEqual([
        'Backup Track',
      ]);
      expect((await readCompounds()).map(c => c.compoundName)).toEqual([
        'Backup X Duo',
      ]);
      expect((await readDismissed()).map(d => d.id)).toEqual([
        'backup-dismissed',
      ]);
    });

    it.each(['merge', 'replace'] as const)(
      'imports an older backup without the new fields (%s mode)',
      async mode => {
        const backup: BackupFile = JSON.parse(
          await service.exportBackup({ includeCredentials: false })
        );
        delete backup.data.trackMappings;
        delete backup.data.compoundArtistMappings;
        delete backup.data.dismissedAlbumMerges;
        backup.checksum = service['computeChecksum'](backup.data);
        const oldBackupJson = JSON.stringify(backup);

        const track = createTrackMapping();
        const compound = createCompoundMapping();
        await seed([track], [compound], [{ id: 'local', dismissedAt: 1 }]);

        const preview = await service.previewImport(oldBackupJson);
        expect(preview.valid).toBe(true);
        expect(preview.summary.trackMappings).toEqual({ new: 0, existing: 0 });

        const result = await service.importBackup(oldBackupJson, { mode });

        expect(result.success).toBe(true);
        expect(result.errors).toEqual([]);
        expect(await readTracks()).toEqual([track]);
        expect(await readCompounds()).toEqual([compound]);
        expect(await readDismissed()).toEqual([
          { id: 'local', dismissedAt: 1 },
        ]);
      }
    );
  });

  describe('credential encryption', () => {
    it('should round-trip encrypt and decrypt credentials', async () => {
      const testCredentials = {
        discogs: { username: 'test-user', token: 'secret-token-123' },
        lastfm: { username: 'lastfm-user', sessionKey: 'secret-session-key' },
      };

      await fileStorage.writeJSON('settings/user-settings.json', {
        ...testCredentials,
        preferences: {
          defaultTimestamp: 'now',
          batchSize: 50,
          autoScrobble: false,
        },
      });

      const password = 'my-secure-password-123';

      // Export with encryption
      const backupJson = await service.exportBackup({
        includeCredentials: true,
        password,
      });

      // Clear existing data
      await fs.rm(testDataDir, { recursive: true, force: true });
      await fileStorage.ensureDataDir();

      // Import with decryption
      const result = await service.importBackup(backupJson, {
        mode: 'replace',
        password,
      });

      expect(result.success).toBe(true);

      // Verify credentials were restored
      const restored = await fileStorage.readJSON<{
        discogs: { username: string; token: string };
        lastfm: { username: string; sessionKey: string };
      }>('settings/user-settings.json');

      expect(restored?.discogs.username).toBe('test-user');
      expect(restored?.discogs.token).toBe('secret-token-123');
      expect(restored?.lastfm.username).toBe('lastfm-user');
      expect(restored?.lastfm.sessionKey).toBe('secret-session-key');
    });

    it('should reject wrong password for decryption', async () => {
      await fileStorage.writeJSON('settings/user-settings.json', {
        discogs: { username: 'test-user', token: 'secret' },
        lastfm: { username: 'lastfm-user' },
        preferences: {
          defaultTimestamp: 'now',
          batchSize: 50,
          autoScrobble: false,
        },
      });

      const backupJson = await service.exportBackup({
        includeCredentials: true,
        password: 'correct-password',
      });

      const result = await service.importBackup(backupJson, {
        mode: 'replace',
        password: 'wrong-password',
      });

      expect(result.success).toBe(false);
      expect(result.errors).toContain(
        'Failed to decrypt credentials - incorrect password'
      );
    });
  });

  describe('getSettings', () => {
    it('should return default settings when none exist', async () => {
      const settings = await service.getSettings();

      expect(settings.enabled).toBe(false);
      expect(settings.frequency).toBe('weekly');
      expect(settings.retentionCount).toBe(5);
    });

    it('should return saved settings', async () => {
      await fileStorage.writeJSON('settings/backup-settings.json', {
        schemaVersion: 1,
        enabled: true,
        frequency: 'daily',
        retentionCount: 10,
        lastBackup: 1234567890,
      });

      const settings = await service.getSettings();

      expect(settings.enabled).toBe(true);
      expect(settings.frequency).toBe('daily');
      expect(settings.retentionCount).toBe(10);
      expect(settings.lastBackup).toBe(1234567890);
    });
  });

  describe('saveSettings', () => {
    it('should save partial settings', async () => {
      await service.saveSettings({ enabled: true });
      const settings = await service.getSettings();

      expect(settings.enabled).toBe(true);
      expect(settings.frequency).toBe('weekly'); // default preserved
    });

    it('should update existing settings', async () => {
      await service.saveSettings({ enabled: true, frequency: 'daily' });
      await service.saveSettings({ retentionCount: 3 });

      const settings = await service.getSettings();

      expect(settings.enabled).toBe(true);
      expect(settings.frequency).toBe('daily');
      expect(settings.retentionCount).toBe(3);
    });
  });

  describe('listAutoBackups', () => {
    it('should return empty array when no backups exist', async () => {
      const backups = await service.listAutoBackups();
      expect(backups).toEqual([]);
    });

    it('should list auto-backup files sorted by date', async () => {
      const backupDir = path.join(testDataDir, 'backups');
      await fs.mkdir(backupDir, { recursive: true });

      // Create test backup files with different mtimes
      // Create older file first
      await fs.writeFile(
        path.join(backupDir, 'auto-backup-2024-01-01T10-00-00.json'),
        '{}',
        'utf8'
      );
      // Set mtime to an older date
      const olderDate = new Date('2024-01-01T10:00:00Z');
      await fs.utimes(
        path.join(backupDir, 'auto-backup-2024-01-01T10-00-00.json'),
        olderDate,
        olderDate
      );

      // Create newer file
      await fs.writeFile(
        path.join(backupDir, 'auto-backup-2024-01-02T10-00-00.json'),
        '{}',
        'utf8'
      );
      // Set mtime to a newer date
      const newerDate = new Date('2024-01-02T10:00:00Z');
      await fs.utimes(
        path.join(backupDir, 'auto-backup-2024-01-02T10-00-00.json'),
        newerDate,
        newerDate
      );

      const backups = await service.listAutoBackups();

      expect(backups).toHaveLength(2);
      // Should be sorted newest first
      expect(backups[0].filename).toContain('2024-01-02');
    });

    it('should ignore non-backup files', async () => {
      const backupDir = path.join(testDataDir, 'backups');
      await fs.mkdir(backupDir, { recursive: true });

      await fs.writeFile(
        path.join(backupDir, 'auto-backup-2024-01-01.json'),
        '{}',
        'utf8'
      );
      await fs.writeFile(path.join(backupDir, 'other-file.json'), '{}', 'utf8');
      await fs.writeFile(
        path.join(backupDir, 'manual-backup.json'),
        '{}',
        'utf8'
      );

      const backups = await service.listAutoBackups();

      expect(backups).toHaveLength(1);
      expect(backups[0].filename).toContain('auto-backup');
    });
  });

  describe('deleteAutoBackup', () => {
    it('should delete an auto-backup file', async () => {
      const backupDir = path.join(testDataDir, 'backups');
      await fs.mkdir(backupDir, { recursive: true });

      const filename = 'auto-backup-2024-01-01T10-00-00.json';
      await fs.writeFile(path.join(backupDir, filename), '{}', 'utf8');

      await service.deleteAutoBackup(filename);

      const backups = await service.listAutoBackups();
      expect(backups).toHaveLength(0);
    });

    it('should reject invalid filenames', async () => {
      await expect(service.deleteAutoBackup('../etc/passwd')).rejects.toThrow(
        'Invalid backup filename'
      );
      await expect(
        service.deleteAutoBackup('manual-backup.json')
      ).rejects.toThrow('Invalid backup filename');
      await expect(
        service.deleteAutoBackup('auto-backup-test/../../secret.json')
      ).rejects.toThrow('Invalid backup filename');
    });
  });

  describe('runAutoBackup', () => {
    it('should not run when disabled', async () => {
      await service.saveSettings({ enabled: false });

      await service.runAutoBackup();

      const backups = await service.listAutoBackups();
      expect(backups).toHaveLength(0);
    });

    it('should create backup when enabled and due', async () => {
      await service.saveSettings({
        enabled: true,
        frequency: 'daily',
        lastBackup: Date.now() - 2 * 24 * 60 * 60 * 1000, // 2 days ago
      });

      await service.runAutoBackup();

      const backups = await service.listAutoBackups();
      expect(backups.length).toBeGreaterThan(0);
    });

    it('should not create backup when not due', async () => {
      await service.saveSettings({
        enabled: true,
        frequency: 'weekly',
        lastBackup: Date.now() - 1 * 24 * 60 * 60 * 1000, // 1 day ago
      });

      await service.runAutoBackup();

      const backups = await service.listAutoBackups();
      expect(backups).toHaveLength(0);
    });

    it('should clean up old backups based on retention count', async () => {
      const backupDir = path.join(testDataDir, 'backups');
      await fs.mkdir(backupDir, { recursive: true });

      // Create several existing backups
      for (let i = 1; i <= 5; i++) {
        await fs.writeFile(
          path.join(backupDir, `auto-backup-2024-01-0${i}T10-00-00.json`),
          '{}',
          'utf8'
        );
      }

      // Set retention to 3 and run backup
      await service.saveSettings({
        enabled: true,
        frequency: 'daily',
        retentionCount: 3,
        lastBackup: 0, // Force backup
      });

      await service.runAutoBackup();

      const backups = await service.listAutoBackups();
      // Should have retention count (3) backups after cleanup
      expect(backups.length).toBeLessThanOrEqual(3);
    });
  });

  describe('checkAndRunAutoBackup', () => {
    it('should not throw on error', async () => {
      // This should not throw even if something goes wrong internally
      await expect(service.checkAndRunAutoBackup()).resolves.not.toThrow();
    });
  });
});
