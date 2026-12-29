/**
 * Backup Service - handles backup export and import operations.
 *
 * Exports user-generated data that cannot be recovered from external APIs:
 * - Settings (user, suggestion, AI, wishlist, seller, release, sync)
 * - Mappings (album, artist, history-artist, track, compound-artist,
 *   dismissed album merges)
 * - Discovery (hidden albums/artists)
 * - Wishlist (local want list)
 * - Sellers (monitored sellers)
 * - Releases (MBID mappings, hidden releases, excluded artists)
 *
 * Credentials are only included if explicitly requested and encrypted with a
 * user-provided password using PBKDF2 key derivation and AES-256-GCM.
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import {
  AISettings,
  AlbumMapping,
  AlbumMappingsStore,
  ArtistMapping,
  ArtistMbidMapping,
  ArtistMbidMappingsStore,
  AutoBackupInfo,
  BackupData,
  BackupExportOptions,
  BackupFile,
  BackupImportOptions,
  BackupImportPreview,
  BackupImportResult,
  BackupPreview,
  BackupSettings,
  CompoundArtistMapping,
  CompoundArtistMappingsStore,
  DataQualityIgnoredItem,
  DataQualityIgnoredStore,
  DataQualityJournalEntry,
  DataQualityJournalStore,
  DiscardPileItem,
  DiscardPileStore,
  DismissedAlbumMergesStore,
  UnresolvedHistoryStore,
  UnresolvedTrackResolution,
  ExcludedArtist,
  ExcludedArtistsStore,
  HiddenAlbum,
  HiddenAlbumsStore,
  HiddenArtist,
  HiddenArtistsStore,
  HiddenRelease,
  HiddenReleasesStore,
  HistoryArtistMappingsStore,
  ImportCategorySummary,
  LabelMonitoringSettings,
  LocalWantItem,
  GenreOverride,
  LocalWantStore,
  MonitoredLabel,
  MonitoredLabelsStore,
  MonitoredSeller,
  MonitoredSellersStore,
  MonitoredWebsite,
  MonitoredWebsitesStore,
  ReleaseTrackingSettings,
  SavedCollection,
  SavedCollectionsStore,
  ArtistFilingOverride,
  ArtistFilingOverridesStore,
  Crate,
  CratesStore,
  CrateSuggestionRecord,
  CrateSuggestionStore,
  SellerMonitoringSettings,
  SuggestionSettings,
  SyncSettings,
  TrackMapping,
  TrackMappingsStore,
  UserSettings,
  WebsiteMonitoringSettings,
  WishlistPriceAlert,
  WishlistPriceAlertStore,
  WishlistPriorityStore,
  WishlistSettings,
} from '../../shared/types';
import { atomicWriteFile } from '../utils/atomicWrite';
import { FileStorage } from '../utils/fileStorage';
import { createLogger } from '../utils/logger';

import {
  AlbumLabelOverride,
  AlbumLabelOverridesStore,
} from './albumLabelService';
import type { GenreOverridesStore } from './genres/genreService';

const logger = createLogger('BackupService');

// File paths for backup data
const FILE_PATHS = {
  userSettings: 'settings/user-settings.json',
  suggestionSettings: 'settings/suggestion-settings.json',
  aiSettings: 'settings/ai-settings.json',
  wishlistSettings: 'wishlist/settings.json',
  sellerSettings: 'sellers/settings.json',
  labelSettings: 'labels/settings.json',
  websiteSettings: 'websites/settings.json',
  releaseSettings: 'releases/settings.json',
  syncSettings: 'history/sync-settings.json',
  albumMappings: 'mappings/album-mappings.json',
  artistMappings: 'mappings/artist-mappings.json',
  historyArtistMappings: 'mappings/history-artist-mappings.json',
  trackMappings: 'mappings/track-mappings.json',
  compoundArtistMappings: 'mappings/compound-artist-mappings.json',
  dismissedAlbumMerges: 'mappings/dismissed-album-merges.json',
  unresolvedHistory: 'mappings/unresolved-track-resolutions.json',
  hiddenAlbums: 'discovery/hidden-albums.json',
  hiddenArtists: 'discovery/hidden-artists.json',
  localWantList: 'wishlist/local-want-list.json',
  wishlistPriceAlerts: 'wishlist/price-alerts.json',
  wishlistPriorities: 'wishlist/priorities.json',
  monitoredSellers: 'sellers/monitored-sellers.json',
  monitoredLabels: 'labels/monitored-labels.json',
  monitoredWebsites: 'websites/monitored-websites.json',
  artistMbidMappings: 'releases/artist-mbid-map.json',
  hiddenReleases: 'releases/hidden-releases.json',
  excludedArtists: 'releases/excluded-artists.json',
  discardPile: 'collections/discard-pile.json',
  savedCollections: 'collections/saved-collections.json',
  crates: 'collections/crates.json',
  crateSuggestions: 'collections/crate-suggestions.json',
  artistFilingOverrides: 'mappings/artist-filing-overrides.json',
  albumLabelOverrides: 'mappings/album-label-overrides.json',
  genreOverrides: 'mappings/genre-overrides.json',
  dataQualityIgnored: 'data-quality/ignored.json',
  dataQualityJournal: 'data-quality/journal.json',
  backupSettings: 'settings/backup-settings.json',
} as const;

/** Tells your genres for one artist or album from another's */
const genreOverrideKey = (o: GenreOverride) =>
  JSON.stringify([
    o.artist.toLowerCase().trim(),
    o.album?.toLowerCase().trim() ?? null,
  ]);

const BACKUP_DIR = 'backups';

type DismissedAlbumMerge = DismissedAlbumMergesStore['items'][number];

// Identity keys. These match the keys the owning services use, so a merge
// never produces two entries that the service would collapse into one.
const trackMappingKey = (m: TrackMapping): string =>
  `${m.historyArtist.toLowerCase().trim()}|${m.historyAlbum.toLowerCase().trim()}|${m.historyTrack.toLowerCase().trim()}`;
const compoundArtistMappingKey = (m: CompoundArtistMapping): string =>
  m.compoundName.toLowerCase().trim();
const dismissedAlbumMergeKey = (d: DismissedAlbumMerge): string => d.id;
const unresolvedResolutionKey = (r: UnresolvedTrackResolution): string =>
  `${r.artist}|${r.track}`;
type UnresolvedHistoryBackup = NonNullable<BackupData['unresolvedHistory']>;

// Read version from package.json
// eslint-disable-next-line @typescript-eslint/no-var-requires
const packageJson = require('../../../package.json') as { version: string };
const APP_VERSION = packageJson.version;

// Encryption constants
const PBKDF2_ITERATIONS = 100000;
const SALT_LENGTH = 32;
const IV_LENGTH = 12;
const KEY_LENGTH = 32;
const AUTH_TAG_LENGTH = 16;

// Default backup settings
const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
  schemaVersion: 1,
  enabled: false,
  frequency: 'weekly',
  retentionCount: 5,
};

export class BackupService {
  private fileStorage: FileStorage;
  private dataDir: string;
  /** Runs after an import writes files, so services drop stale caches */
  private afterImport: (() => Promise<void>) | null = null;

  constructor(fileStorage: FileStorage, dataDir: string = 'data') {
    this.fileStorage = fileStorage;
    this.dataDir = dataDir;
  }

  /**
   * Register work to run after a backup import has written its files, e.g.
   * reloading services that keep the restored data in memory. Without it, a
   * restore is invisible until restart and the next edit writes stale data
   * back over the restored file.
   */
  setAfterImport(hook: () => Promise<void>): void {
    this.afterImport = hook;
  }

  // ============================================
  // Checksum & Encryption Utilities
  // ============================================

  /**
   * Recursively sort all object keys for stable JSON serialization.
   * Arrays are kept in order but their object elements are sorted.
   */
  private sortObjectKeys(obj: unknown): unknown {
    if (obj === null || typeof obj !== 'object') {
      return obj;
    }

    if (Array.isArray(obj)) {
      return obj.map(item => this.sortObjectKeys(item));
    }

    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(obj as Record<string, unknown>).sort();
    for (const key of keys) {
      sorted[key] = this.sortObjectKeys((obj as Record<string, unknown>)[key]);
    }
    return sorted;
  }

  /**
   * Compute a stable checksum for an object by recursively sorting all keys before hashing.
   * This ensures the same data always produces the same checksum regardless of key order.
   */
  private computeChecksum(data: object): string {
    const sortedData = this.sortObjectKeys(data);
    const stableJson = JSON.stringify(sortedData);
    return crypto.createHash('sha256').update(stableJson).digest('hex');
  }

  /**
   * Derive a key from a password using PBKDF2.
   */
  private deriveKey(password: string, salt: Buffer): Buffer {
    return crypto.pbkdf2Sync(
      password,
      salt,
      PBKDF2_ITERATIONS,
      KEY_LENGTH,
      'sha256'
    );
  }

  /**
   * Encrypt credentials using AES-256-GCM with PBKDF2 key derivation.
   * Returns a base64 string containing salt:iv:authTag:ciphertext.
   */
  private encryptCredentials(data: string, password: string): string {
    const salt = crypto.randomBytes(SALT_LENGTH);
    const key = this.deriveKey(password, salt);
    const iv = crypto.randomBytes(IV_LENGTH);

    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    let encrypted = cipher.update(data, 'utf8', 'base64');
    encrypted += cipher.final('base64');
    const authTag = cipher.getAuthTag();

    // Combine salt:iv:authTag:ciphertext
    const combined = Buffer.concat([
      salt,
      iv,
      authTag,
      Buffer.from(encrypted, 'base64'),
    ]);
    return combined.toString('base64');
  }

  /**
   * Decrypt credentials encrypted with encryptCredentials().
   */
  private decryptCredentials(encryptedData: string, password: string): string {
    try {
      const combined = Buffer.from(encryptedData, 'base64');

      // Extract salt, iv, authTag, and ciphertext
      const salt = combined.subarray(0, SALT_LENGTH);
      const iv = combined.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
      const authTag = combined.subarray(
        SALT_LENGTH + IV_LENGTH,
        SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH
      );
      const ciphertext = combined.subarray(
        SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH
      );

      const key = this.deriveKey(password, salt);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);

      let decrypted = decipher.update(ciphertext);
      decrypted = Buffer.concat([decrypted, decipher.final()]);

      return decrypted.toString('utf8');
    } catch (error) {
      logger.error('Decryption failed', error);
      throw new Error(
        'Failed to decrypt credentials. Please check your password.'
      );
    }
  }

  // ============================================
  // Data Loading Helpers
  // ============================================

  private async loadUserSettings(
    includeCredentials: boolean
  ): Promise<Omit<UserSettings, 'discogs' | 'lastfm'> | UserSettings | null> {
    const settings = await this.fileStorage.readJSON<UserSettings>(
      FILE_PATHS.userSettings
    );
    if (!settings) return null;

    if (!includeCredentials) {
      // Strip credentials, keep only preferences
      return {
        discogs: {},
        lastfm: {},
        preferences: settings.preferences,
      } as unknown as Omit<UserSettings, 'discogs' | 'lastfm'>;
    }
    return settings;
  }

  private async loadSuggestionSettings(): Promise<SuggestionSettings | null> {
    return this.fileStorage.readJSON<SuggestionSettings>(
      FILE_PATHS.suggestionSettings
    );
  }

  private async loadAiSettings(): Promise<AISettings | null> {
    return this.fileStorage.readJSON<AISettings>(FILE_PATHS.aiSettings);
  }

  private async loadWishlistSettings(): Promise<WishlistSettings | null> {
    return this.fileStorage.readJSON<WishlistSettings>(
      FILE_PATHS.wishlistSettings
    );
  }

  private async loadSellerSettings(): Promise<SellerMonitoringSettings | null> {
    return this.fileStorage.readJSON<SellerMonitoringSettings>(
      FILE_PATHS.sellerSettings
    );
  }

  private async loadLabelSettings(): Promise<LabelMonitoringSettings | null> {
    return this.fileStorage.readJSON<LabelMonitoringSettings>(
      FILE_PATHS.labelSettings
    );
  }

  private async loadWebsiteSettings(): Promise<WebsiteMonitoringSettings | null> {
    return this.fileStorage.readJSON<WebsiteMonitoringSettings>(
      FILE_PATHS.websiteSettings
    );
  }

  private async loadReleaseSettings(): Promise<ReleaseTrackingSettings | null> {
    return this.fileStorage.readJSON<ReleaseTrackingSettings>(
      FILE_PATHS.releaseSettings
    );
  }

  private async loadSyncSettings(): Promise<SyncSettings | null> {
    return this.fileStorage.readJSON<SyncSettings>(FILE_PATHS.syncSettings);
  }

  private async loadAlbumMappings(): Promise<AlbumMapping[]> {
    const store = await this.fileStorage.readJSON<AlbumMappingsStore>(
      FILE_PATHS.albumMappings
    );
    return store?.mappings ?? [];
  }

  private async loadArtistMappings(): Promise<ArtistMapping[]> {
    const store = await this.fileStorage.readJSON<{
      mappings: ArtistMapping[];
    }>(FILE_PATHS.artistMappings);
    return store?.mappings ?? [];
  }

  private async loadHistoryArtistMappings(): Promise<ArtistMapping[]> {
    const store = await this.fileStorage.readJSON<HistoryArtistMappingsStore>(
      FILE_PATHS.historyArtistMappings
    );
    return store?.mappings ?? [];
  }

  private async loadTrackMappings(): Promise<TrackMapping[]> {
    // Older installs may still hold a raw array (pre-migration format)
    const store = await this.fileStorage.readJSON<
      TrackMappingsStore | TrackMapping[]
    >(FILE_PATHS.trackMappings);
    if (Array.isArray(store)) return store;
    return store?.mappings ?? [];
  }

  private async loadCompoundArtistMappings(): Promise<CompoundArtistMapping[]> {
    const store = await this.fileStorage.readJSON<CompoundArtistMappingsStore>(
      FILE_PATHS.compoundArtistMappings
    );
    return store?.mappings ?? [];
  }

  private async loadDismissedAlbumMerges(): Promise<DismissedAlbumMerge[]> {
    const store = await this.fileStorage.readJSON<DismissedAlbumMergesStore>(
      FILE_PATHS.dismissedAlbumMerges
    );
    return store?.items ?? [];
  }

  private async loadUnresolvedHistory(): Promise<UnresolvedHistoryBackup> {
    const store = await this.fileStorage.readJSON<UnresolvedHistoryStore>(
      FILE_PATHS.unresolvedHistory
    );
    return {
      resolutions: store?.resolutions ?? [],
      hidden: store?.hidden ?? [],
      excludedArtists: store?.excludedArtists ?? [],
    };
  }

  /**
   * Import Unresolved Listening History rules, hidden keys and excluded
   * artists. The store has several lists, so it can't use mergeAndSave
   * (which keeps one array key). Merge: union by artist|track (newer rule
   * wins) and unions of hidden keys and excluded artists.
   * Replace: the backup's store replaces the current one.
   */
  private async importUnresolvedHistory(
    backup: UnresolvedHistoryBackup,
    merge: boolean
  ): Promise<{ added: number; updated: number }> {
    const current = await this.loadUnresolvedHistory();
    let added = 0;
    let updated = 0;
    let resolutions = backup.resolutions;
    let hidden = backup.hidden;
    // Older backups have no excluded artists: keep the current ones
    let excludedArtists = backup.excludedArtists ?? current.excludedArtists;
    if (merge) {
      const byKey = new Map(
        current.resolutions.map(r => [unresolvedResolutionKey(r), r])
      );
      for (const rule of backup.resolutions) {
        const key = unresolvedResolutionKey(rule);
        const existing = byKey.get(key);
        if (!existing) {
          byKey.set(key, rule);
          added++;
        } else if (rule.createdAt > existing.createdAt) {
          byKey.set(key, rule);
          updated++;
        }
      }
      resolutions = [...byKey.values()];
      hidden = [...new Set([...current.hidden, ...backup.hidden])];
      excludedArtists = [
        ...new Set([
          ...(current.excludedArtists ?? []),
          ...(backup.excludedArtists ?? []),
        ]),
      ].sort();
    } else {
      added = backup.resolutions.length;
    }
    await this.fileStorage.writeJSONWithBackup(FILE_PATHS.unresolvedHistory, {
      schemaVersion: 1,
      resolutions,
      hidden,
      excludedArtists,
    });
    return { added, updated };
  }

  private async loadHiddenAlbums(): Promise<HiddenAlbum[]> {
    const store = await this.fileStorage.readJSON<HiddenAlbumsStore>(
      FILE_PATHS.hiddenAlbums
    );
    return store?.items ?? [];
  }

  private async loadHiddenArtists(): Promise<HiddenArtist[]> {
    const store = await this.fileStorage.readJSON<HiddenArtistsStore>(
      FILE_PATHS.hiddenArtists
    );
    return store?.items ?? [];
  }

  private async loadLocalWantList(): Promise<LocalWantItem[]> {
    const store = await this.fileStorage.readJSON<LocalWantStore>(
      FILE_PATHS.localWantList
    );
    return store?.items ?? [];
  }

  private async loadMonitoredSellers(): Promise<MonitoredSeller[]> {
    const store = await this.fileStorage.readJSON<MonitoredSellersStore>(
      FILE_PATHS.monitoredSellers
    );
    return store?.sellers ?? [];
  }

  private async loadMonitoredLabels(): Promise<MonitoredLabel[]> {
    const store = await this.fileStorage.readJSON<MonitoredLabelsStore>(
      FILE_PATHS.monitoredLabels
    );
    return store?.labels ?? [];
  }

  private async loadMonitoredWebsites(): Promise<MonitoredWebsite[]> {
    const store = await this.fileStorage.readJSON<MonitoredWebsitesStore>(
      FILE_PATHS.monitoredWebsites
    );
    return store?.websites ?? [];
  }

  private async loadArtistMbidMappings(): Promise<ArtistMbidMapping[]> {
    const store = await this.fileStorage.readJSON<ArtistMbidMappingsStore>(
      FILE_PATHS.artistMbidMappings
    );
    return store?.mappings ?? [];
  }

  private async loadHiddenReleases(): Promise<HiddenRelease[]> {
    const store = await this.fileStorage.readJSON<HiddenReleasesStore>(
      FILE_PATHS.hiddenReleases
    );
    return store?.items ?? [];
  }

  private async loadExcludedArtists(): Promise<ExcludedArtist[]> {
    const store = await this.fileStorage.readJSON<ExcludedArtistsStore>(
      FILE_PATHS.excludedArtists
    );
    return store?.items ?? [];
  }

  private async loadDiscardPile(): Promise<DiscardPileItem[]> {
    const store = await this.fileStorage.readJSON<DiscardPileStore>(
      FILE_PATHS.discardPile
    );
    return store?.items ?? [];
  }

  private async loadWishlistPriceAlerts(): Promise<
    Record<string, WishlistPriceAlert>
  > {
    const store = await this.fileStorage.readJSON<WishlistPriceAlertStore>(
      FILE_PATHS.wishlistPriceAlerts
    );
    return store?.alerts ?? {};
  }

  /** The stored order; null if the file exists but can't be read */
  private async loadWishlistPriorities(): Promise<string[] | null> {
    if (!(await this.fileStorage.exists(FILE_PATHS.wishlistPriorities))) {
      return [];
    }
    const store = await this.fileStorage.readJSON<WishlistPriorityStore>(
      FILE_PATHS.wishlistPriorities
    );
    return Array.isArray(store?.orderedKeys) ? store.orderedKeys : null;
  }

  /**
   * Import the wishlist order. Merge: the current order stays and keys it
   * lacks follow it, in backup order. Replace: the backup's order replaces it.
   */
  private async importWishlistPriorities(
    backupKeys: string[],
    merge: boolean
  ): Promise<{ added: number; updated: number }> {
    const valid = [
      ...new Set(backupKeys.filter(key => typeof key === 'string')),
    ];
    const current = merge ? await this.loadWishlistPriorities() : [];
    if (current === null) {
      throw new Error(
        'the current file is damaged, so there is no order to merge into. Use replace to restore it.'
      );
    }
    const known = new Set(current);
    const added = valid.filter(key => !known.has(key));
    const store: WishlistPriorityStore = {
      schemaVersion: 1,
      orderedKeys: [...current, ...added],
    };
    await this.fileStorage.writeJSONWithBackup(
      FILE_PATHS.wishlistPriorities,
      store
    );
    return { added: added.length, updated: 0 };
  }

  /**
   * Import wishlist price alerts (keyed by master ID). Merge: backup alerts
   * are added, and replace current ones only if updated more recently.
   * Replace: the backup's alerts replace the current ones.
   */
  private async importWishlistPriceAlerts(
    backup: Record<string, WishlistPriceAlert>,
    merge: boolean
  ): Promise<{ added: number; updated: number }> {
    const valid = Object.entries(backup).filter(
      ([key, alert]) =>
        alert &&
        typeof alert.maxPrice === 'number' &&
        alert.maxPrice > 0 &&
        typeof alert.currency === 'string' &&
        String(alert.masterId) === key
    );
    let added = 0;
    let updated = 0;
    let alerts: Record<string, WishlistPriceAlert>;
    if (merge) {
      alerts = await this.loadWishlistPriceAlerts();
      for (const [key, alert] of valid) {
        const existing = alerts[key];
        if (!existing) {
          alerts[key] = alert;
          added++;
        } else if ((alert.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
          alerts[key] = alert;
          updated++;
        }
      }
    } else {
      alerts = Object.fromEntries(valid);
      added = valid.length;
    }
    const store: WishlistPriceAlertStore = { schemaVersion: 1, alerts };
    await this.fileStorage.writeJSONWithBackup(
      FILE_PATHS.wishlistPriceAlerts,
      store
    );
    return { added, updated };
  }

  /** Suggestion records only; the daily batch is a same-day cache */
  private async loadCrateSuggestions(): Promise<CrateSuggestionRecord[]> {
    const store = await this.fileStorage.readJSON<CrateSuggestionStore>(
      FILE_PATHS.crateSuggestions
    );
    return store?.records ?? [];
  }

  /** Record-store "file under" overrides (Pocket List filing) */
  private async loadArtistFilingOverrides(): Promise<ArtistFilingOverride[]> {
    const store = await this.fileStorage.readJSON<ArtistFilingOverridesStore>(
      FILE_PATHS.artistFilingOverrides
    );
    return store?.overrides ?? [];
  }

  /** Labels you set for albums you don't own */
  private async loadAlbumLabelOverrides(): Promise<AlbumLabelOverride[]> {
    const store = await this.fileStorage.readJSON<AlbumLabelOverridesStore>(
      FILE_PATHS.albumLabelOverrides
    );
    return Array.isArray(store?.overrides) ? store.overrides : [];
  }

  /** Genres you set for artists and albums */
  private async loadGenreOverrides(): Promise<GenreOverride[]> {
    const store = await this.fileStorage.readJSON<GenreOverridesStore>(
      FILE_PATHS.genreOverrides
    );
    return Array.isArray(store?.overrides) ? store.overrides : [];
  }

  /** Data Quality issues left as they are */
  private async loadDataQualityIgnored(): Promise<DataQualityIgnoredItem[]> {
    const store = await this.fileStorage.readJSON<DataQualityIgnoredStore>(
      FILE_PATHS.dataQualityIgnored
    );
    return Array.isArray(store?.items) ? store.items : [];
  }

  /** Data Quality fixes, with the mappings each changed (for Undo) */
  private async loadDataQualityJournal(): Promise<DataQualityJournalEntry[]> {
    const store = await this.fileStorage.readJSON<DataQualityJournalStore>(
      FILE_PATHS.dataQualityJournal
    );
    return Array.isArray(store?.entries) ? store.entries : [];
  }

  private async loadCrates(): Promise<Crate[]> {
    const store = await this.fileStorage.readJSON<CratesStore>(
      FILE_PATHS.crates
    );
    return store?.crates ?? [];
  }

  private async loadSavedCollections(): Promise<SavedCollection[]> {
    const store = await this.fileStorage.readJSON<SavedCollectionsStore>(
      FILE_PATHS.savedCollections
    );
    return store?.collections ?? [];
  }

  // ============================================
  // Backup Preview
  // ============================================

  /**
   * Get a preview of what would be included in a backup.
   */
  async getBackupPreview(): Promise<BackupPreview> {
    const [
      userSettings,
      suggestionSettings,
      aiSettings,
      wishlistSettings,
      sellerSettings,
      labelSettings,
      websiteSettings,
      releaseSettings,
      syncSettings,
      albumMappings,
      artistMappings,
      historyArtistMappings,
      trackMappings,
      compoundArtistMappings,
      dismissedAlbumMerges,
      hiddenAlbums,
      hiddenArtists,
      localWantList,
      monitoredSellers,
      monitoredLabels,
      monitoredWebsites,
      artistMbidMappings,
      hiddenReleases,
      excludedArtists,
      discardPileItems,
      savedCollections,
    ] = await Promise.all([
      this.loadUserSettings(false),
      this.loadSuggestionSettings(),
      this.loadAiSettings(),
      this.loadWishlistSettings(),
      this.loadSellerSettings(),
      this.loadLabelSettings(),
      this.loadWebsiteSettings(),
      this.loadReleaseSettings(),
      this.loadSyncSettings(),
      this.loadAlbumMappings(),
      this.loadArtistMappings(),
      this.loadHistoryArtistMappings(),
      this.loadTrackMappings(),
      this.loadCompoundArtistMappings(),
      this.loadDismissedAlbumMerges(),
      this.loadHiddenAlbums(),
      this.loadHiddenArtists(),
      this.loadLocalWantList(),
      this.loadMonitoredSellers(),
      this.loadMonitoredLabels(),
      this.loadMonitoredWebsites(),
      this.loadArtistMbidMappings(),
      this.loadHiddenReleases(),
      this.loadExcludedArtists(),
      this.loadDiscardPile(),
      this.loadSavedCollections(),
    ]);
    const unresolvedHistory = await this.loadUnresolvedHistory();
    const [
      crates,
      crateSuggestions,
      wishlistPriceAlerts,
      wishlistPriorities,
      artistFilingOverrides,
      albumLabelOverrides,
      genreOverrides,
      dataQualityIgnored,
      dataQualityJournal,
    ] = await Promise.all([
      this.loadCrates(),
      this.loadCrateSuggestions(),
      this.loadWishlistPriceAlerts(),
      this.loadWishlistPriorities(),
      this.loadArtistFilingOverrides(),
      this.loadAlbumLabelOverrides(),
      this.loadGenreOverrides(),
      this.loadDataQualityIgnored(),
      this.loadDataQualityJournal(),
    ]);

    return {
      hasUserSettings: userSettings !== null,
      hasSuggestionSettings: suggestionSettings !== null,
      hasAiSettings: aiSettings !== null,
      hasWishlistSettings: wishlistSettings !== null,
      hasSellerSettings: sellerSettings !== null,
      hasLabelSettings: labelSettings !== null,
      hasWebsiteSettings: websiteSettings !== null,
      hasReleaseSettings: releaseSettings !== null,
      hasSyncSettings: syncSettings !== null,
      albumMappingsCount: albumMappings.length,
      artistMappingsCount: artistMappings.length,
      historyArtistMappingsCount: historyArtistMappings.length,
      trackMappingsCount: trackMappings.length,
      compoundArtistMappingsCount: compoundArtistMappings.length,
      dismissedAlbumMergesCount: dismissedAlbumMerges.length,
      unresolvedResolutionsCount: unresolvedHistory.resolutions.length,
      hiddenAlbumsCount: hiddenAlbums.length,
      hiddenArtistsCount: hiddenArtists.length,
      localWantListCount: localWantList.length,
      monitoredSellersCount: monitoredSellers.length,
      monitoredLabelsCount: monitoredLabels.length,
      monitoredWebsitesCount: monitoredWebsites.length,
      artistMbidMappingsCount: artistMbidMappings.length,
      hiddenReleasesCount: hiddenReleases.length,
      excludedArtistsCount: excludedArtists.length,
      discardPileItemsCount: discardPileItems.length,
      savedCollectionsCount: savedCollections.length,
      cratesCount: crates.length,
      crateSuggestionsCount: crateSuggestions.length,
      wishlistPriceAlertsCount: Object.keys(wishlistPriceAlerts).length,
      wishlistPrioritiesCount: wishlistPriorities?.length ?? 0,
      artistFilingOverridesCount: artistFilingOverrides.length,
      albumLabelOverridesCount: albumLabelOverrides.length,
      genreOverridesCount: genreOverrides.length,
      dataQualityIgnoredCount: dataQualityIgnored.length,
      dataQualityFixesCount: dataQualityJournal.filter(
        e => e.undoneAt === undefined
      ).length,
    };
  }

  // ============================================
  // Export Backup
  // ============================================

  /**
   * Export all user data to a backup file.
   */
  async exportBackup(options: BackupExportOptions): Promise<string> {
    const { includeCredentials, password } = options;

    if (includeCredentials && !password) {
      throw new Error('Password is required when including credentials');
    }

    logger.info('Creating backup', { includeCredentials });

    // Load all data
    const [
      userSettings,
      suggestionSettings,
      aiSettings,
      wishlistSettings,
      sellerSettings,
      labelSettings,
      websiteSettings,
      releaseSettings,
      syncSettings,
      albumMappings,
      artistMappings,
      historyArtistMappings,
      trackMappings,
      compoundArtistMappings,
      dismissedAlbumMerges,
      hiddenAlbums,
      hiddenArtists,
      localWantList,
      monitoredSellers,
      monitoredLabels,
      monitoredWebsites,
      artistMbidMappings,
      hiddenReleases,
      excludedArtists,
      discardPileItems,
      savedCollections,
    ] = await Promise.all([
      this.loadUserSettings(includeCredentials),
      this.loadSuggestionSettings(),
      this.loadAiSettings(),
      this.loadWishlistSettings(),
      this.loadSellerSettings(),
      this.loadLabelSettings(),
      this.loadWebsiteSettings(),
      this.loadReleaseSettings(),
      this.loadSyncSettings(),
      this.loadAlbumMappings(),
      this.loadArtistMappings(),
      this.loadHistoryArtistMappings(),
      this.loadTrackMappings(),
      this.loadCompoundArtistMappings(),
      this.loadDismissedAlbumMerges(),
      this.loadHiddenAlbums(),
      this.loadHiddenArtists(),
      this.loadLocalWantList(),
      this.loadMonitoredSellers(),
      this.loadMonitoredLabels(),
      this.loadMonitoredWebsites(),
      this.loadArtistMbidMappings(),
      this.loadHiddenReleases(),
      this.loadExcludedArtists(),
      this.loadDiscardPile(),
      this.loadSavedCollections(),
    ]);

    const unresolvedHistory = await this.loadUnresolvedHistory();
    const wishlistPriceAlerts = await this.loadWishlistPriceAlerts();
    const wishlistPriorities = await this.loadWishlistPriorities();
    const crates = await this.loadCrates();
    const crateSuggestions = await this.loadCrateSuggestions();
    const artistFilingOverrides = await this.loadArtistFilingOverrides();
    const albumLabelOverrides = await this.loadAlbumLabelOverrides();
    const genreOverrides = await this.loadGenreOverrides();
    const dataQualityIgnored = await this.loadDataQualityIgnored();
    const dataQualityJournal = await this.loadDataQualityJournal();

    // Build backup data
    let backupData: BackupData = {
      userSettings: userSettings as UserSettings,
      suggestionSettings,
      aiSettings,
      wishlistSettings,
      sellerMonitoringSettings: sellerSettings,
      labelMonitoringSettings: labelSettings,
      websiteMonitoringSettings: websiteSettings,
      releaseTrackingSettings: releaseSettings,
      syncSettings,
      albumMappings,
      artistMappings,
      historyArtistMappings,
      trackMappings,
      compoundArtistMappings,
      dismissedAlbumMerges,
      unresolvedHistory,
      hiddenAlbums,
      hiddenArtists,
      localWantList,
      wishlistPriceAlerts,
      wishlistPriorities: wishlistPriorities ?? undefined,
      monitoredSellers,
      monitoredLabels,
      monitoredWebsites,
      artistMbidMappings,
      hiddenReleases,
      excludedArtists,
      discardPileItems,
      savedCollections,
      crates,
      crateSuggestions,
      artistFilingOverrides,
      albumLabelOverrides,
      genreOverrides,
      dataQualityIgnored,
      dataQualityJournal,
    };

    // Encrypt credentials if included
    if (includeCredentials && password && userSettings) {
      const credentialsJson = JSON.stringify({
        discogs: (userSettings as UserSettings).discogs,
        lastfm: (userSettings as UserSettings).lastfm,
      });
      const encryptedCredentials = this.encryptCredentials(
        credentialsJson,
        password
      );
      backupData = {
        ...backupData,
        userSettings: {
          ...(userSettings as UserSettings),
          // Mark as encrypted
          discogs: {
            encrypted: encryptedCredentials,
          } as unknown as UserSettings['discogs'],
          lastfm: {} as unknown as UserSettings['lastfm'],
        } as UserSettings,
      };
    }

    // Compute checksum
    const checksum = this.computeChecksum(backupData);

    // Build backup file
    const backupFile: BackupFile = {
      version: 2,
      exportedAt: Date.now(),
      appVersion: APP_VERSION,
      includesCredentials: includeCredentials,
      checksum,
      data: backupData,
    };

    logger.info('Backup created successfully', {
      includesCredentials: includeCredentials,
      checksum: `${checksum.substring(0, 8)}...`,
    });

    return JSON.stringify(backupFile, null, 2);
  }

  // ============================================
  // Import Preview
  // ============================================

  /**
   * Preview what would happen if a backup was imported.
   */
  async previewImport(backupJson: string): Promise<BackupImportPreview> {
    let backup: BackupFile;
    try {
      backup = JSON.parse(backupJson);
    } catch {
      return {
        valid: false,
        error: 'Invalid JSON format',
        exportedAt: 0,
        appVersion: '',
        includesCredentials: false,
        checksumValid: false,
        summary: this.emptySummary(),
      };
    }

    // Validate structure
    if (!backup.version || !backup.data || !backup.checksum) {
      return {
        valid: false,
        error: 'Invalid backup file structure',
        exportedAt: 0,
        appVersion: '',
        includesCredentials: false,
        checksumValid: false,
        summary: this.emptySummary(),
      };
    }

    // Validate checksum
    const expectedChecksum = this.computeChecksum(backup.data);
    const checksumValid = expectedChecksum === backup.checksum;

    if (!checksumValid) {
      return {
        valid: false,
        error: 'Checksum mismatch - backup may be corrupted',
        exportedAt: backup.exportedAt,
        appVersion: backup.appVersion,
        includesCredentials: backup.includesCredentials,
        checksumValid: false,
        summary: this.emptySummary(),
      };
    }

    // Load current data for comparison
    const [
      currentAlbumMappings,
      currentArtistMappings,
      currentHistoryArtistMappings,
      currentTrackMappings,
      currentCompoundArtistMappings,
      currentDismissedAlbumMerges,
      currentHiddenAlbums,
      currentHiddenArtists,
      currentLocalWantList,
      currentMonitoredSellers,
      currentMonitoredLabels,
      currentMonitoredWebsites,
      currentArtistMbidMappings,
      currentHiddenReleases,
      currentExcludedArtists,
      currentDiscardPileItems,
      currentSavedCollections,
      currentCrates,
      currentCrateSuggestions,
      currentArtistFilingOverrides,
      currentAlbumLabelOverrides,
    ] = await Promise.all([
      this.loadAlbumMappings(),
      this.loadArtistMappings(),
      this.loadHistoryArtistMappings(),
      this.loadTrackMappings(),
      this.loadCompoundArtistMappings(),
      this.loadDismissedAlbumMerges(),
      this.loadHiddenAlbums(),
      this.loadHiddenArtists(),
      this.loadLocalWantList(),
      this.loadMonitoredSellers(),
      this.loadMonitoredLabels(),
      this.loadMonitoredWebsites(),
      this.loadArtistMbidMappings(),
      this.loadHiddenReleases(),
      this.loadExcludedArtists(),
      this.loadDiscardPile(),
      this.loadSavedCollections(),
      this.loadCrates(),
      this.loadCrateSuggestions(),
      this.loadArtistFilingOverrides(),
      this.loadAlbumLabelOverrides(),
    ]);

    // Calculate summary
    const summary = {
      albumMappings: this.compareMappings(
        backup.data.albumMappings,
        currentAlbumMappings,
        (m: AlbumMapping) => `${m.historyArtist}|${m.historyAlbum}`
      ),
      artistMappings: this.compareMappings(
        backup.data.artistMappings,
        currentArtistMappings,
        (m: ArtistMapping) => m.historyArtist
      ),
      historyArtistMappings: this.compareMappings(
        backup.data.historyArtistMappings,
        currentHistoryArtistMappings,
        (m: ArtistMapping) => m.historyArtist
      ),
      trackMappings: this.compareMappings(
        backup.data.trackMappings ?? [],
        currentTrackMappings,
        trackMappingKey
      ),
      compoundArtistMappings: this.compareMappings(
        backup.data.compoundArtistMappings ?? [],
        currentCompoundArtistMappings,
        compoundArtistMappingKey
      ),
      dismissedAlbumMerges: this.compareMappings(
        backup.data.dismissedAlbumMerges ?? [],
        currentDismissedAlbumMerges,
        dismissedAlbumMergeKey
      ),
      unresolvedResolutions: this.compareMappings(
        backup.data.unresolvedHistory?.resolutions ?? [],
        (await this.loadUnresolvedHistory()).resolutions,
        unresolvedResolutionKey
      ),
      hiddenAlbums: this.compareMappings(
        backup.data.hiddenAlbums,
        currentHiddenAlbums,
        (h: HiddenAlbum) => `${h.artist}|${h.album}`
      ),
      hiddenArtists: this.compareMappings(
        backup.data.hiddenArtists,
        currentHiddenArtists,
        (h: HiddenArtist) => h.artist
      ),
      localWantList: this.compareMappings(
        backup.data.localWantList,
        currentLocalWantList,
        (w: LocalWantItem) => w.id
      ),
      monitoredSellers: this.compareMappings(
        backup.data.monitoredSellers,
        currentMonitoredSellers,
        (s: MonitoredSeller) => s.username
      ),
      monitoredLabels: this.compareMappings(
        backup.data.monitoredLabels ?? [],
        currentMonitoredLabels,
        (l: MonitoredLabel) => `${l.discogsLabelId}`
      ),
      monitoredWebsites: this.compareMappings(
        backup.data.monitoredWebsites ?? [],
        currentMonitoredWebsites,
        (w: MonitoredWebsite) => w.url
      ),
      artistMbidMappings: this.compareMappings(
        backup.data.artistMbidMappings,
        currentArtistMbidMappings,
        (m: ArtistMbidMapping) => m.normalizedName
      ),
      hiddenReleases: this.compareMappings(
        backup.data.hiddenReleases,
        currentHiddenReleases,
        (r: HiddenRelease) => r.mbid
      ),
      excludedArtists: this.compareMappings(
        backup.data.excludedArtists,
        currentExcludedArtists,
        (a: ExcludedArtist) => a.normalizedName
      ),
      discardPileItems: this.compareMappings(
        backup.data.discardPileItems,
        currentDiscardPileItems,
        (item: DiscardPileItem) => item.id
      ),
      savedCollections: this.compareMappings(
        backup.data.savedCollections ?? [],
        currentSavedCollections,
        (c: SavedCollection) => c.id
      ),
      crates: this.compareMappings(
        backup.data.crates ?? [],
        currentCrates,
        (c: Crate) => c.id
      ),
      crateSuggestions: this.compareMappings(
        backup.data.crateSuggestions ?? [],
        currentCrateSuggestions,
        (r: CrateSuggestionRecord) => r.candidateKey
      ),
      artistFilingOverrides: this.compareMappings(
        backup.data.artistFilingOverrides ?? [],
        currentArtistFilingOverrides,
        (o: ArtistFilingOverride) => o.key
      ),
      albumLabelOverrides: this.compareMappings(
        backup.data.albumLabelOverrides ?? [],
        currentAlbumLabelOverrides,
        (o: AlbumLabelOverride) => o.key
      ),
      genreOverrides: this.compareMappings(
        backup.data.genreOverrides ?? [],
        await this.loadGenreOverrides(),
        genreOverrideKey
      ),
      dataQualityIgnored: this.compareMappings(
        backup.data.dataQualityIgnored ?? [],
        await this.loadDataQualityIgnored(),
        (i: DataQualityIgnoredItem) => i.issueId
      ),
      dataQualityJournal: this.compareMappings(
        backup.data.dataQualityJournal ?? [],
        await this.loadDataQualityJournal(),
        (e: DataQualityJournalEntry) => e.id
      ),
      settingsWillMerge: true,
    };

    return {
      valid: true,
      exportedAt: backup.exportedAt,
      appVersion: backup.appVersion,
      includesCredentials: backup.includesCredentials,
      checksumValid: true,
      summary,
    };
  }

  private emptySummary() {
    return {
      albumMappings: { new: 0, existing: 0 },
      artistMappings: { new: 0, existing: 0 },
      historyArtistMappings: { new: 0, existing: 0 },
      trackMappings: { new: 0, existing: 0 },
      compoundArtistMappings: { new: 0, existing: 0 },
      dismissedAlbumMerges: { new: 0, existing: 0 },
      unresolvedResolutions: { new: 0, existing: 0 },
      hiddenAlbums: { new: 0, existing: 0 },
      hiddenArtists: { new: 0, existing: 0 },
      localWantList: { new: 0, existing: 0 },
      monitoredSellers: { new: 0, existing: 0 },
      monitoredLabels: { new: 0, existing: 0 },
      monitoredWebsites: { new: 0, existing: 0 },
      artistMbidMappings: { new: 0, existing: 0 },
      hiddenReleases: { new: 0, existing: 0 },
      excludedArtists: { new: 0, existing: 0 },
      discardPileItems: { new: 0, existing: 0 },
      savedCollections: { new: 0, existing: 0 },
      crates: { new: 0, existing: 0 },
      crateSuggestions: { new: 0, existing: 0 },
      artistFilingOverrides: { new: 0, existing: 0 },
      albumLabelOverrides: { new: 0, existing: 0 },
      genreOverrides: { new: 0, existing: 0 },
      dataQualityIgnored: { new: 0, existing: 0 },
      dataQualityJournal: { new: 0, existing: 0 },
      settingsWillMerge: false,
    };
  }

  private compareMappings<T>(
    backupItems: T[],
    currentItems: T[],
    getKey: (item: T) => string
  ): ImportCategorySummary {
    const currentKeys = new Set(currentItems.map(getKey));
    let newCount = 0;
    let existingCount = 0;

    for (const item of backupItems || []) {
      if (currentKeys.has(getKey(item))) {
        existingCount++;
      } else {
        newCount++;
      }
    }

    return { new: newCount, existing: existingCount };
  }

  // ============================================
  // Import Backup
  // ============================================

  /**
   * Import a backup file.
   */
  async importBackup(
    backupJson: string,
    options: BackupImportOptions
  ): Promise<BackupImportResult> {
    const { mode, password } = options;

    // Parse and validate
    let backup: BackupFile;
    try {
      backup = JSON.parse(backupJson);
    } catch {
      return {
        success: false,
        itemsAdded: 0,
        itemsUpdated: 0,
        settingsMerged: false,
        errors: ['Invalid JSON format'],
      };
    }

    // Validate checksum
    const expectedChecksum = this.computeChecksum(backup.data);
    if (expectedChecksum !== backup.checksum) {
      return {
        success: false,
        itemsAdded: 0,
        itemsUpdated: 0,
        settingsMerged: false,
        errors: ['Checksum mismatch - backup may be corrupted'],
      };
    }

    // Decrypt credentials if present
    if (backup.includesCredentials) {
      if (!password) {
        return {
          success: false,
          itemsAdded: 0,
          itemsUpdated: 0,
          settingsMerged: false,
          errors: ['Password required to import backup with credentials'],
        };
      }

      try {
        const encrypted = (
          backup.data.userSettings as unknown as {
            discogs: { encrypted: string };
          }
        )?.discogs?.encrypted;
        if (encrypted) {
          const decrypted = this.decryptCredentials(encrypted, password);
          const credentials = JSON.parse(decrypted);
          backup.data.userSettings = {
            ...backup.data.userSettings,
            discogs: credentials.discogs,
            lastfm: credentials.lastfm,
          } as UserSettings;
        }
      } catch {
        return {
          success: false,
          itemsAdded: 0,
          itemsUpdated: 0,
          settingsMerged: false,
          errors: ['Failed to decrypt credentials - incorrect password'],
        };
      }
    }

    logger.info('Importing backup', {
      mode,
      includesCredentials: backup.includesCredentials,
    });

    const errors: string[] = [];
    let itemsAdded = 0;
    let itemsUpdated = 0;
    let settingsMerged = false;

    try {
      // Import settings
      if (backup.data.userSettings) {
        await this.importUserSettings(backup.data.userSettings, mode);
        settingsMerged = true;
      }

      if (backup.data.suggestionSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.suggestionSettings,
          backup.data.suggestionSettings
        );
        settingsMerged = true;
      }

      if (backup.data.aiSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.aiSettings,
          backup.data.aiSettings
        );
        settingsMerged = true;
      }

      if (backup.data.wishlistSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.wishlistSettings,
          backup.data.wishlistSettings
        );
        settingsMerged = true;
      }

      if (backup.data.sellerMonitoringSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.sellerSettings,
          backup.data.sellerMonitoringSettings
        );
        settingsMerged = true;
      }

      if (backup.data.labelMonitoringSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.labelSettings,
          backup.data.labelMonitoringSettings
        );
        settingsMerged = true;
      }

      if (backup.data.websiteMonitoringSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.websiteSettings,
          backup.data.websiteMonitoringSettings
        );
        settingsMerged = true;
      }

      if (backup.data.releaseTrackingSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.releaseSettings,
          backup.data.releaseTrackingSettings
        );
        settingsMerged = true;
      }

      if (backup.data.syncSettings) {
        await this.fileStorage.writeJSONWithBackup(
          FILE_PATHS.syncSettings,
          backup.data.syncSettings
        );
        settingsMerged = true;
      }

      // Import array data
      const importArrayResult = await this.importArrayData(
        backup.data,
        mode === 'merge'
      );
      itemsAdded = importArrayResult.added;
      itemsUpdated = importArrayResult.updated;
      errors.push(...importArrayResult.errors);

      logger.info('Backup imported successfully', {
        itemsAdded,
        itemsUpdated,
        settingsMerged,
        errors: errors.length,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      errors.push(`Import failed: ${msg}`);
      logger.error('Backup import failed', error);
    }

    // Files may have been written even if some steps failed, so always reload
    if (this.afterImport) {
      try {
        await this.afterImport();
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        errors.push(`Reloading restored data failed: ${msg}`);
        logger.error('Reloading after backup import failed', error);
      }
    }

    return {
      success: errors.length === 0,
      itemsAdded,
      itemsUpdated,
      settingsMerged,
      errors,
    };
  }

  private async importUserSettings(
    backupSettings: UserSettings | Omit<UserSettings, 'discogs' | 'lastfm'>,
    mode: 'merge' | 'replace'
  ): Promise<void> {
    if (mode === 'replace') {
      await this.fileStorage.writeJSONWithBackup(
        FILE_PATHS.userSettings,
        backupSettings
      );
      return;
    }

    // Merge mode
    const current = await this.fileStorage.readJSON<UserSettings>(
      FILE_PATHS.userSettings
    );
    if (!current) {
      await this.fileStorage.writeJSONWithBackup(
        FILE_PATHS.userSettings,
        backupSettings
      );
      return;
    }

    const merged: UserSettings = {
      discogs: {
        ...current.discogs,
        ...((backupSettings as UserSettings).discogs || {}),
      },
      lastfm: {
        ...current.lastfm,
        ...((backupSettings as UserSettings).lastfm || {}),
      },
      preferences: {
        ...current.preferences,
        ...(backupSettings as UserSettings).preferences,
      },
    };

    await this.fileStorage.writeJSONWithBackup(FILE_PATHS.userSettings, merged);
  }

  private async importArrayData(
    data: BackupData,
    merge: boolean
  ): Promise<{ added: number; updated: number; errors: string[] }> {
    let added = 0;
    let updated = 0;
    const errors: string[] = [];

    // Import album mappings
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.albumMappings,
        data.albumMappings,
        (m: AlbumMapping) => `${m.historyArtist}|${m.historyAlbum}`,
        'mappings',
        merge,
        (a, b) => (a.createdAt > b.createdAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Album mappings: ${e instanceof Error ? e.message : e}`);
    }

    // Import artist mappings
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.artistMappings,
        data.artistMappings,
        (m: ArtistMapping) => m.historyArtist,
        'mappings',
        merge,
        (a, b) => (a.createdAt > b.createdAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Artist mappings: ${e instanceof Error ? e.message : e}`);
    }

    // Import history artist mappings
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.historyArtistMappings,
        data.historyArtistMappings,
        (m: ArtistMapping) => m.historyArtist,
        'mappings',
        merge,
        (a, b) => (a.createdAt > b.createdAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(
        `History artist mappings: ${e instanceof Error ? e.message : e}`
      );
    }

    // Import track mappings (optional: older backups lack it)
    if (data.trackMappings) {
      try {
        const result = await this.mergeAndSave(
          FILE_PATHS.trackMappings,
          data.trackMappings,
          trackMappingKey,
          'mappings',
          merge,
          (a, b) => (a.createdAt > b.createdAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(`Track mappings: ${e instanceof Error ? e.message : e}`);
      }
    }

    // Import compound artist mappings (optional: older backups lack it)
    if (data.compoundArtistMappings) {
      try {
        const result = await this.mergeAndSave(
          FILE_PATHS.compoundArtistMappings,
          data.compoundArtistMappings,
          compoundArtistMappingKey,
          'mappings',
          merge,
          (a, b) => (a.createdAt > b.createdAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Compound artist mappings: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import dismissed album merges (optional: older backups lack it)
    if (data.dismissedAlbumMerges) {
      try {
        const result = await this.mergeAndSave(
          FILE_PATHS.dismissedAlbumMerges,
          data.dismissedAlbumMerges,
          dismissedAlbumMergeKey,
          'items',
          merge,
          (a, b) => (a.dismissedAt > b.dismissedAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Dismissed album merges: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import unresolved history rules (optional: older backups lack it)
    if (data.unresolvedHistory) {
      try {
        const result = await this.importUnresolvedHistory(
          data.unresolvedHistory,
          merge
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Unresolved history rules: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import hidden albums
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.hiddenAlbums,
        data.hiddenAlbums,
        (h: HiddenAlbum) => `${h.artist}|${h.album}`,
        'items',
        merge,
        (a, b) => (a.hiddenAt > b.hiddenAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Hidden albums: ${e instanceof Error ? e.message : e}`);
    }

    // Import hidden artists
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.hiddenArtists,
        data.hiddenArtists,
        (h: HiddenArtist) => h.artist,
        'items',
        merge,
        (a, b) => (a.hiddenAt > b.hiddenAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Hidden artists: ${e instanceof Error ? e.message : e}`);
    }

    // Import local want list
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.localWantList,
        data.localWantList,
        (w: LocalWantItem) => w.id,
        'items',
        merge,
        (a, b) => (a.addedAt > b.addedAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Local want list: ${e instanceof Error ? e.message : e}`);
    }

    // Import wishlist price alerts (optional: older backups lack it)
    if (data.wishlistPriceAlerts) {
      try {
        const result = await this.importWishlistPriceAlerts(
          data.wishlistPriceAlerts,
          merge
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Wishlist price alerts: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import the wishlist order (optional: older backups lack it)
    if (data.wishlistPriorities) {
      try {
        const result = await this.importWishlistPriorities(
          data.wishlistPriorities,
          merge
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Wishlist priorities: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import monitored sellers
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.monitoredSellers,
        data.monitoredSellers,
        (s: MonitoredSeller) => s.username,
        'sellers',
        merge,
        (a, b) => (a.addedAt > b.addedAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Monitored sellers: ${e instanceof Error ? e.message : e}`);
    }

    // Import monitored labels (Feature B)
    if (data.monitoredLabels && data.monitoredLabels.length > 0) {
      try {
        const result = await this.mergeAndSave(
          FILE_PATHS.monitoredLabels,
          data.monitoredLabels,
          (l: MonitoredLabel) => `${l.discogsLabelId}`,
          'labels',
          merge,
          (a, b) => (a.addedAt > b.addedAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(`Monitored labels: ${e instanceof Error ? e.message : e}`);
      }
    }

    // Import monitored websites (Feature C)
    if (data.monitoredWebsites && data.monitoredWebsites.length > 0) {
      try {
        const result = await this.mergeAndSave(
          FILE_PATHS.monitoredWebsites,
          data.monitoredWebsites,
          (w: MonitoredWebsite) => w.url,
          'websites',
          merge,
          (a, b) => (a.addedAt > b.addedAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Monitored websites: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import artist MBID mappings
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.artistMbidMappings,
        data.artistMbidMappings,
        (m: ArtistMbidMapping) => m.normalizedName,
        'mappings',
        merge,
        (a, b) => (a.confirmedAt > b.confirmedAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(
        `Artist MBID mappings: ${e instanceof Error ? e.message : e}`
      );
    }

    // Import hidden releases
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.hiddenReleases,
        data.hiddenReleases,
        (r: HiddenRelease) => r.mbid,
        'items',
        merge,
        (a, b) => (a.hiddenAt > b.hiddenAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Hidden releases: ${e instanceof Error ? e.message : e}`);
    }

    // Import excluded artists
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.excludedArtists,
        data.excludedArtists,
        (a: ExcludedArtist) => a.normalizedName,
        'items',
        merge,
        (a, b) => (a.excludedAt > b.excludedAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Excluded artists: ${e instanceof Error ? e.message : e}`);
    }

    // Import discard pile items
    try {
      const result = await this.mergeAndSave(
        FILE_PATHS.discardPile,
        data.discardPileItems,
        (item: DiscardPileItem) => item.id,
        'items',
        merge,
        (a, b) => (a.statusChangedAt > b.statusChangedAt ? a : b)
      );
      added += result.added;
      updated += result.updated;
    } catch (e) {
      errors.push(`Discard pile items: ${e instanceof Error ? e.message : e}`);
    }

    // Import saved collections
    if (data.savedCollections) {
      try {
        const result = await this.mergeAndSave(
          FILE_PATHS.savedCollections,
          data.savedCollections,
          (c: SavedCollection) => c.id,
          'collections',
          merge,
          (a, b) => (a.updatedAt > b.updatedAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(`Saved collections: ${e instanceof Error ? e.message : e}`);
      }
    }

    // Import Smart Crates. crates.json holds only { schemaVersion, crates },
    // which is what mergeAndSave writes back
    if (data.crates) {
      try {
        if (!merge && data.crates.length === 0) {
          // mergeAndSave skips empty lists; a replace still clears crates
          await this.fileStorage.writeJSONWithBackup(FILE_PATHS.crates, {
            schemaVersion: 1,
            crates: [],
          });
        }
        const result = await this.mergeAndSave(
          FILE_PATHS.crates,
          data.crates,
          (c: Crate) => c.id,
          'crates',
          merge,
          (a, b) => (a.updatedAt > b.updatedAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(`Crates: ${e instanceof Error ? e.message : e}`);
      }
    }

    // Import crate suggestion records. Only { schemaVersion, records } is
    // written back, so the daily batch is dropped and rebuilt from the
    // restored records on the next request. crates.json is not touched.
    if (data.crateSuggestions) {
      try {
        if (data.crateSuggestions.length === 0) {
          // mergeAndSave skips empty lists; a replace still clears the
          // records, and a merge still drops the stale daily batch
          const current = merge
            ? await this.fileStorage.readJSON<CrateSuggestionStore>(
                FILE_PATHS.crateSuggestions
              )
            : null;
          if (!merge || current?.batch) {
            await this.fileStorage.writeJSONWithBackup(
              FILE_PATHS.crateSuggestions,
              { schemaVersion: 1, records: current?.records ?? [] }
            );
          }
        }
        const result = await this.mergeAndSave(
          FILE_PATHS.crateSuggestions,
          data.crateSuggestions,
          (r: CrateSuggestionRecord) => r.candidateKey,
          'records',
          merge,
          (a, b) => (a.updatedAt > b.updatedAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(`Crate suggestions: ${e instanceof Error ? e.message : e}`);
      }
    }

    // Import record-store filing overrides ({ schemaVersion, overrides })
    if (data.artistFilingOverrides) {
      try {
        if (!merge && data.artistFilingOverrides.length === 0) {
          // mergeAndSave skips empty lists; a replace still clears them
          await this.fileStorage.writeJSONWithBackup(
            FILE_PATHS.artistFilingOverrides,
            { schemaVersion: 1, overrides: [] }
          );
        }
        const result = await this.mergeAndSave(
          FILE_PATHS.artistFilingOverrides,
          data.artistFilingOverrides,
          (o: ArtistFilingOverride) => o.key,
          'overrides',
          merge,
          (a, b) => (a.updatedAt > b.updatedAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Artist filing overrides: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import labels you set for albums ({ schemaVersion, overrides })
    if (data.albumLabelOverrides) {
      try {
        if (!merge && data.albumLabelOverrides.length === 0) {
          // mergeAndSave skips empty lists; a replace still clears them
          await this.fileStorage.writeJSONWithBackup(
            FILE_PATHS.albumLabelOverrides,
            { schemaVersion: 1, overrides: [] }
          );
        }
        const result = await this.mergeAndSave(
          FILE_PATHS.albumLabelOverrides,
          data.albumLabelOverrides,
          (o: AlbumLabelOverride) => o.key,
          'overrides',
          merge,
          (a, b) => (a.setAt > b.setAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Album label overrides: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import genres you set for artists and albums ({ schemaVersion, overrides })
    if (data.genreOverrides) {
      try {
        if (!merge && data.genreOverrides.length === 0) {
          // mergeAndSave skips empty lists; a replace still clears them
          await this.fileStorage.writeJSONWithBackup(
            FILE_PATHS.genreOverrides,
            { schemaVersion: 1, overrides: [] }
          );
        }
        const result = await this.mergeAndSave(
          FILE_PATHS.genreOverrides,
          data.genreOverrides,
          genreOverrideKey,
          'overrides',
          merge,
          (a, b) => (a.setAt > b.setAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(`Genre overrides: ${e instanceof Error ? e.message : e}`);
      }
    }

    // Import Data Quality's ignored issues ({ schemaVersion, items })
    if (data.dataQualityIgnored) {
      try {
        if (!merge && data.dataQualityIgnored.length === 0) {
          // mergeAndSave skips empty lists; a replace still clears them
          await this.fileStorage.writeJSONWithBackup(
            FILE_PATHS.dataQualityIgnored,
            { schemaVersion: 1, items: [] }
          );
        }
        const result = await this.mergeAndSave(
          FILE_PATHS.dataQualityIgnored,
          data.dataQualityIgnored,
          (i: DataQualityIgnoredItem) => i.issueId,
          'items',
          merge,
          (a, b) => (a.ignoredAt > b.ignoredAt ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Data Quality ignored issues: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // Import Data Quality's applied fixes ({ schemaVersion, entries }); a fix
    // undone on either side stays undone
    if (data.dataQualityJournal) {
      try {
        if (!merge && data.dataQualityJournal.length === 0) {
          await this.fileStorage.writeJSONWithBackup(
            FILE_PATHS.dataQualityJournal,
            { schemaVersion: 1, entries: [] }
          );
        }
        const result = await this.mergeAndSave(
          FILE_PATHS.dataQualityJournal,
          data.dataQualityJournal,
          (e: DataQualityJournalEntry) => e.id,
          'entries',
          merge,
          (a, b) => ((a.undoneAt ?? 0) >= (b.undoneAt ?? 0) ? a : b)
        );
        added += result.added;
        updated += result.updated;
      } catch (e) {
        errors.push(
          `Data Quality fixes: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    return { added, updated, errors };
  }

  private async mergeAndSave<T>(
    filePath: string,
    backupItems: T[],
    getKey: (item: T) => string,
    arrayKey: string,
    merge: boolean,
    resolveConflict: (a: T, b: T) => T
  ): Promise<{ added: number; updated: number }> {
    if (!backupItems || backupItems.length === 0) {
      return { added: 0, updated: 0 };
    }

    if (!merge) {
      // Replace mode
      await this.fileStorage.writeJSONWithBackup(filePath, {
        schemaVersion: 1,
        [arrayKey]: backupItems,
      });
      return { added: backupItems.length, updated: 0 };
    }

    // Merge mode
    const current =
      await this.fileStorage.readJSON<Record<string, unknown>>(filePath);
    // A pre-migration file may still be a raw array; treat it as the items
    const currentArray: T[] = Array.isArray(current)
      ? (current as T[])
      : ((current?.[arrayKey] as T[]) ?? []);
    const currentMap = new Map(currentArray.map(item => [getKey(item), item]));

    let added = 0;
    let updated = 0;

    for (const backupItem of backupItems) {
      const key = getKey(backupItem);
      const existing = currentMap.get(key);

      if (existing) {
        const resolved = resolveConflict(backupItem, existing);
        if (resolved !== existing) {
          currentMap.set(key, resolved);
          updated++;
        }
      } else {
        currentMap.set(key, backupItem);
        added++;
      }
    }

    await this.fileStorage.writeJSONWithBackup(filePath, {
      schemaVersion: 1,
      [arrayKey]: Array.from(currentMap.values()),
    });

    return { added, updated };
  }

  // ============================================
  // Auto-Backup Settings & Management
  // ============================================

  /**
   * Get auto-backup settings.
   */
  async getSettings(): Promise<BackupSettings> {
    const stored = await this.fileStorage.readJSON<BackupSettings>(
      FILE_PATHS.backupSettings
    );
    return stored || DEFAULT_BACKUP_SETTINGS;
  }

  /**
   * Save auto-backup settings.
   */
  async saveSettings(
    settings: Partial<BackupSettings>
  ): Promise<BackupSettings> {
    const current = await this.getSettings();
    const updated: BackupSettings = {
      ...current,
      ...settings,
      schemaVersion: 1,
    };
    await this.fileStorage.writeJSON(FILE_PATHS.backupSettings, updated);
    return updated;
  }

  /**
   * List auto-backup files.
   */
  async listAutoBackups(): Promise<AutoBackupInfo[]> {
    const backupDir = path.join(this.dataDir, BACKUP_DIR);

    try {
      const files = await fs.readdir(backupDir);
      const backups: AutoBackupInfo[] = [];

      for (const filename of files) {
        if (
          !filename.startsWith('auto-backup-') ||
          !filename.endsWith('.json')
        ) {
          continue;
        }

        const filePath = path.join(backupDir, filename);
        const stats = await fs.stat(filePath);

        backups.push({
          filename,
          createdAt: stats.mtimeMs,
          size: stats.size,
        });
      }

      // Sort by creation time, newest first
      return backups.sort((a, b) => b.createdAt - a.createdAt);
    } catch (error) {
      // Directory doesn't exist yet
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  /**
   * Delete an auto-backup file.
   */
  async deleteAutoBackup(filename: string): Promise<void> {
    // Validate filename to prevent path traversal
    if (
      !filename.startsWith('auto-backup-') ||
      filename.includes('..') ||
      filename.includes('/')
    ) {
      throw new Error('Invalid backup filename');
    }

    const filePath = path.join(this.dataDir, BACKUP_DIR, filename);
    await fs.unlink(filePath);
    logger.info('Auto-backup deleted', { filename });
  }

  /**
   * Run an auto-backup if due.
   */
  async runAutoBackup(): Promise<void> {
    const settings = await this.getSettings();

    if (!settings.enabled) {
      return;
    }

    // Check if backup is due
    const now = Date.now();
    const lastBackup = settings.lastBackup || 0;
    const intervalMs = this.getBackupIntervalMs(settings.frequency);

    if (now - lastBackup < intervalMs) {
      return;
    }

    logger.info('Running auto-backup');

    // Create backup - auto-backups never include credentials since they require
    // interactive password input. Users must use manual export for credential backup.
    const backupJson = await this.exportBackup({
      includeCredentials: false,
    });

    // Ensure backup directory exists
    const backupDir = path.join(this.dataDir, BACKUP_DIR);
    await fs.mkdir(backupDir, { recursive: true });

    // Save backup file
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `auto-backup-${timestamp}.json`;
    const filePath = path.join(backupDir, filename);
    // Atomic: a truncated backup is worse than no backup, because it looks
    // like one until the day you need it.
    await atomicWriteFile(filePath, backupJson);

    // Update last backup time
    await this.saveSettings({ lastBackup: now });

    // Clean up old backups
    await this.cleanupOldBackups(settings.retentionCount);

    logger.info('Auto-backup completed', { filename });
  }

  private getBackupIntervalMs(
    frequency: 'daily' | 'weekly' | 'monthly'
  ): number {
    const DAY = 24 * 60 * 60 * 1000;
    switch (frequency) {
      case 'daily':
        return DAY;
      case 'weekly':
        return 7 * DAY;
      case 'monthly':
        return 30 * DAY;
    }
  }

  private async cleanupOldBackups(retentionCount: number): Promise<void> {
    const backups = await this.listAutoBackups();

    if (backups.length <= retentionCount) {
      return;
    }

    // Delete oldest backups
    const toDelete = backups.slice(retentionCount);
    for (const backup of toDelete) {
      try {
        await this.deleteAutoBackup(backup.filename);
      } catch (error) {
        logger.warn('Failed to delete old backup', {
          filename: backup.filename,
          error,
        });
      }
    }
  }

  /**
   * Check if auto-backup is due and run if needed.
   * This should be called on server startup.
   */
  async checkAndRunAutoBackup(): Promise<void> {
    try {
      await this.runAutoBackup();
    } catch (error) {
      logger.error('Auto-backup check failed', error);
    }
  }
}
