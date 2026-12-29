/**
 * Migration Service - handles schema versioning and data file migrations.
 *
 * This service ensures all data files have consistent schema versioning and
 * can be upgraded safely as the application evolves.
 *
 * CRITICAL: All migrations are NON-DESTRUCTIVE. Original data is always
 * backed up before any modifications.
 */

import {
  VersionedStore,
  DataFileMeta,
  MigrationReport,
  ScrobbleHistoryIndex,
} from '../../shared/types';
import { FileStorage } from '../utils/fileStorage';
import { dedupeHistoryIndex } from '../utils/historyPlays';
import { createLogger } from '../utils/logger';

const log = createLogger('MigrationService');

export class MigrationService {
  private storage: FileStorage;
  private registry: Map<string, DataFileMeta> = new Map();

  constructor(storage: FileStorage) {
    this.storage = storage;
    this.registerAllFiles();
  }

  /**
   * Register all known data files and their migrations.
   * Files are grouped by category for clarity.
   */
  private registerAllFiles(): void {
    // ============================================
    // Critical Files
    // ============================================
    this.register('scrobble-history-index', {
      path: 'history/scrobble-history-index.json',
      currentVersion: 2,
      migrations: [
        {
          // Unversioned files are v1 data; keeps the chain to v2 intact
          fromVersion: 0,
          toVersion: 1,
          migrate: data => data,
        },
        {
          fromVersion: 1,
          toVersion: 2,
          description:
            'Add unresolved (albumless) plays store; drop duplicate plays; recompute totalScrobbles',
          migrate: data =>
            dedupeHistoryIndex({
              ...(data as unknown as ScrobbleHistoryIndex),
              unresolved:
                (data as unknown as ScrobbleHistoryIndex).unresolved ?? {},
            }).index,
        },
      ],
    });

    // ============================================
    // Settings Files
    // ============================================
    this.register('user-settings', {
      path: 'settings/user-settings.json',
      currentVersion: 1,
      migrations: [],
    });

    this.register('suggestion-settings', {
      path: 'settings/suggestion-settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('ai-settings', {
      path: 'settings/ai-settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('sync-settings', {
      path: 'history/sync-settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Mapping Files
    // ============================================
    // Artist mappings for Discogs->Last.fm name transformation (used by artistMappingService)
    // This file already uses { mappings: [...] } format - just needs schemaVersion
    this.register('artist-mappings', {
      path: 'mappings/artist-mappings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // Artist mappings for History->Collection matching (used by mappingService)
    // NOTE: This file originally stored raw arrays.
    // Migration wraps them in versioned objects with 'mappings' key.
    this.register('history-artist-mappings', {
      path: 'mappings/history-artist-mappings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
      arrayWrapperKey: 'mappings',
    });

    // Album mappings for History->Collection matching (used by mappingService)
    // NOTE: This file originally stored raw arrays.
    // Migration wraps them in versioned objects with 'mappings' key.
    this.register('album-mappings', {
      path: 'mappings/album-mappings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
      arrayWrapperKey: 'mappings',
    });

    // Track mappings for Forgotten Favorites (used by trackMappingService)
    // NOTE: This file originally stored raw arrays.
    // Migration wraps them in versioned objects with 'mappings' key.
    this.register('track-mappings', {
      path: 'mappings/track-mappings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
      arrayWrapperKey: 'mappings',
    });

    // Compound artist mappings (used by compoundArtistMappingService)
    this.register('compound-artist-mappings', {
      path: 'mappings/compound-artist-mappings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('unresolved-track-resolutions', {
      path: 'mappings/unresolved-track-resolutions.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('dismissed-album-merges', {
      path: 'mappings/dismissed-album-merges.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
      arrayWrapperKey: 'items',
    });

    // ============================================
    // Discovery Files
    // NOTE: These files originally stored raw arrays.
    // Migration wraps them in versioned objects with 'items' key.
    // ============================================
    this.register('hidden-albums', {
      path: 'discovery/hidden-albums.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
      arrayWrapperKey: 'items',
    });

    this.register('hidden-artists', {
      path: 'discovery/hidden-artists.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
      arrayWrapperKey: 'items',
    });

    // ============================================
    // Image Caches
    // ============================================
    this.register('album-covers-cache', {
      path: 'images/album-covers.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('artist-images-cache', {
      path: 'images/artist-images.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Stats Cache
    // ============================================
    this.register('stats-cache', {
      path: 'stats/stats-cache.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Wishlist Files (already have schemaVersion)
    // ============================================
    this.register('wishlist-settings', {
      path: 'wishlist/settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('wishlist-items', {
      path: 'wishlist/wishlist-items.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('local-want-list', {
      path: 'wishlist/local-want-list.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // Every Discogs pressing seen (replaces the wishlist versions cache, the
    // seller release-matching cache and known pressings)
    this.register('discogs-pressings', {
      path: 'discogs/pressings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('wishlist-pressing-prices', {
      path: 'wishlist/pressing-prices.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('wishlist-price-alerts', {
      path: 'wishlist/price-alerts.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('wishlist-priorities', {
      path: 'wishlist/priorities.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // Feature 5.5: New Release Tracking Files
    this.register('wishlist-new-releases', {
      path: 'wishlist/new-releases.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('new-release-sync-status', {
      path: 'wishlist/new-release-sync-status.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Seller Monitoring Files (already have schemaVersion)
    // ============================================
    this.register('monitored-sellers', {
      path: 'sellers/monitored-sellers.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('seller-matches', {
      path: 'sellers/matches.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('seller-settings', {
      path: 'sellers/settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Label Monitoring Files (Feature B: Label Discovery)
    // ============================================
    this.register('monitored-labels', {
      path: 'labels/monitored-labels.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('label-releases', {
      path: 'labels/releases.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('label-scan-status', {
      path: 'labels/scan-status.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('label-settings', {
      path: 'labels/settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Website Monitoring Files (Feature C: Website Discovery)
    // ============================================
    this.register('monitored-websites', {
      path: 'websites/monitored-websites.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('website-items', {
      path: 'websites/items.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('website-scan-status', {
      path: 'websites/scan-status.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('website-settings', {
      path: 'websites/settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Release Tracking Files (Feature 5)
    // ============================================
    this.register('release-artist-mappings', {
      path: 'releases/artist-mbid-map.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('release-tracked-releases', {
      path: 'releases/tracked-releases.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('release-sync-status', {
      path: 'releases/sync-status.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('release-settings', {
      path: 'releases/settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('release-pending-disambiguations', {
      path: 'releases/pending-disambiguations.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('release-collection-artists-cache', {
      path: 'releases/collection-artists-cache.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Genre Analysis Cache (Feature 14)
    // ============================================
    this.register('artist-tags-cache', {
      path: 'cache/artist-tags.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Backup & Restore Files (Feature 10)
    // ============================================
    this.register('backup-settings', {
      path: 'settings/backup-settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Collection Analytics Files (Feature 13)
    // ============================================
    this.register('collection-analytics-value-cache', {
      path: 'collection-analytics/value-cache.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('collection-analytics-scan-status', {
      path: 'collection-analytics/scan-status.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Discard Pile Files (Feature 7)
    // ============================================
    this.register('discard-pile', {
      path: 'collections/discard-pile.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('saved-collections', {
      path: 'collections/saved-collections.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('crates', {
      path: 'collections/crates.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('crate-suggestions', {
      path: 'collections/crate-suggestions.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Record-Store Filing (Pocket List)
    // ============================================
    this.register('artist-filing-overrides', {
      path: 'mappings/artist-filing-overrides.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Album labels (label pages: albums you don't own)
    // ============================================
    this.register('album-label-overrides', {
      path: 'mappings/album-label-overrides.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // Genres (genre-filtered stats)
    this.register('genre-overrides', {
      path: 'mappings/genre-overrides.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('artist-genre-tags', {
      path: 'cache/artist-genre-tags.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('album-label-cache', {
      path: 'cache/album-labels.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('artist-filing-cache', {
      path: 'cache/artist-filing.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('master-year-cache', {
      path: 'cache/master-years.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    // ============================================
    // Embedding & Recommendation Files
    // ============================================
    this.register('embedding-record-embeddings', {
      path: 'embeddings/record-embeddings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('embedding-artist-similarity', {
      path: 'embeddings/artist-similarity.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('embedding-recommendation-log', {
      path: 'embeddings/recommendation-log.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('embedding-listening-sessions', {
      path: 'embeddings/listening-sessions.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });

    this.register('embedding-recommendation-settings', {
      path: 'settings/recommendation-settings.json',
      currentVersion: 1,
      migrations: [],
      optional: true,
    });
  }

  private register(key: string, meta: DataFileMeta): void {
    this.registry.set(key, meta);
  }

  /**
   * Get the current expected version for a file key.
   */
  getCurrentVersion(fileKey: string): number {
    const meta = this.registry.get(fileKey);
    return meta?.currentVersion ?? 1;
  }

  /**
   * Get all registered file keys.
   */
  getRegisteredFiles(): string[] {
    return Array.from(this.registry.keys());
  }

  /**
   * Load a data file, applying any necessary migrations.
   * Returns null if file doesn't exist.
   *
   * IMPORTANT: This method creates a backup before any modifications.
   */
  async loadWithMigration<T extends VersionedStore>(
    fileKey: string
  ): Promise<T | null> {
    const meta = this.registry.get(fileKey);
    if (!meta) {
      throw new Error(`Unknown data file key: ${fileKey}`);
    }

    const data = await this.storage.readJSON<Record<string, unknown>>(
      meta.path
    );
    if (!data) {
      return null;
    }

    const fileVersion =
      typeof data.schemaVersion === 'number' ? data.schemaVersion : 0;

    // Future version check - reject if file is newer than we support
    if (fileVersion > meta.currentVersion) {
      throw new Error(
        `File ${meta.path} has schemaVersion ${fileVersion}, but this app only supports up to v${meta.currentVersion}. ` +
          `Please update the application.`
      );
    }

    // Apply migrations if needed
    if (fileVersion < meta.currentVersion) {
      log.info(
        `Migrating ${fileKey} from v${fileVersion} to v${meta.currentVersion}`
      );
      const migrated = this.applyMigrations(data, fileVersion, meta);
      // writeJSONWithBackup creates backup before writing
      await this.storage.writeJSONWithBackup(meta.path, migrated);
      return migrated as T;
    }

    return data as T;
  }

  /**
   * Apply migrations sequentially from current version to target.
   */
  private applyMigrations(
    data: Record<string, unknown>,
    fromVersion: number,
    meta: DataFileMeta
  ): Record<string, unknown> {
    let current = { ...data };
    let version = fromVersion;

    const sortedMigrations = [...meta.migrations].sort(
      (a, b) => a.fromVersion - b.fromVersion
    );

    for (const migration of sortedMigrations) {
      if (migration.fromVersion === version && migration.toVersion > version) {
        log.debug(
          `Applying migration: ${migration.description || `v${version} -> v${migration.toVersion}`}`
        );
        current = migration.migrate(current) as Record<string, unknown>;
        version = migration.toVersion;
      }
    }

    current.schemaVersion = meta.currentVersion;
    return current;
  }

  /**
   * Run on app startup to ensure all files are migrated.
   * This is NON-BLOCKING and runs asynchronously.
   *
   * For files without schemaVersion, we ONLY ADD the version field
   * without modifying any other data.
   */
  async migrateAllOnStartup(
    onProgress?: (
      file: string,
      status: 'checking' | 'migrating' | 'done' | 'error'
    ) => void
  ): Promise<MigrationReport> {
    const report: MigrationReport = {
      checked: 0,
      migrated: 0,
      stamped: 0,
      errors: [],
      startTime: Date.now(),
      endTime: 0,
    };

    log.info('Starting data file migration check...');

    for (const [key, meta] of this.registry) {
      try {
        onProgress?.(key, 'checking');

        const exists = await this.storage.exists(meta.path);
        if (!exists) {
          if (!meta.optional) {
            log.debug(`Skipping ${key}: file does not exist`);
          }
          continue;
        }

        report.checked++;

        // Read raw data - could be object or array
        const rawData = await this.storage.readJSON<unknown>(meta.path);
        if (rawData === null || rawData === undefined) continue;

        // Handle array-based files that need to be wrapped
        let data: Record<string, unknown>;
        let isRawArray = false;

        if (Array.isArray(rawData)) {
          isRawArray = true;
          // Array needs to be wrapped in versioned object
          data = {} as Record<string, unknown>;
        } else if (typeof rawData === 'object' && rawData !== null) {
          data = rawData as Record<string, unknown>;
        } else {
          // Skip non-object, non-array files
          continue;
        }

        const fileVersion =
          typeof data.schemaVersion === 'number' ? data.schemaVersion : 0;

        if (fileVersion === 0) {
          // Stamp with version 1 - handle array wrapping if needed
          onProgress?.(key, 'migrating');

          let migratedData: Record<string, unknown>;
          if (isRawArray && meta.arrayWrapperKey) {
            // Wrap array in versioned object
            migratedData = {
              schemaVersion: 1,
              [meta.arrayWrapperKey]: rawData,
            };
            log.info(
              `Wrapped array in ${key} with key '${meta.arrayWrapperKey}' and schemaVersion: 1`
            );
          } else if (meta.currentVersion > 1) {
            // Unversioned data is v1; run the chain to the current version
            // now rather than only stamping it until the next startup
            migratedData = this.applyMigrations(data, 0, meta);
            log.info(
              `Migrated unversioned ${key} to schemaVersion: ${meta.currentVersion}`
            );
          } else {
            // Just add schemaVersion to existing object
            data.schemaVersion = 1;
            migratedData = data;
            log.info(`Stamped ${key} with schemaVersion: 1`);
          }

          // Use writeJSONWithBackup to ensure backup is created
          await this.storage.writeJSONWithBackup(meta.path, migratedData);
          report.stamped++;
        } else if (fileVersion < meta.currentVersion) {
          // Apply migrations
          onProgress?.(key, 'migrating');
          await this.loadWithMigration(key);
          report.migrated++;
        }

        onProgress?.(key, 'done');
      } catch (error) {
        onProgress?.(key, 'error');
        const message = error instanceof Error ? error.message : String(error);
        report.errors.push({ file: key, error: message });
        log.error(`Migration check failed for ${key}: ${message}`);
      }
    }

    report.endTime = Date.now();
    log.info(
      `Migration check complete: ${report.checked} checked, ${report.stamped} stamped, ` +
        `${report.migrated} migrated, ${report.errors.length} errors (${report.endTime - report.startTime}ms)`
    );

    return report;
  }

  /**
   * Check if a file needs migration (for testing/debugging).
   */
  async checkFileStatus(fileKey: string): Promise<{
    exists: boolean;
    currentVersion: number | null;
    expectedVersion: number;
    needsMigration: boolean;
  }> {
    const meta = this.registry.get(fileKey);
    if (!meta) {
      throw new Error(`Unknown data file key: ${fileKey}`);
    }

    const exists = await this.storage.exists(meta.path);
    if (!exists) {
      return {
        exists: false,
        currentVersion: null,
        expectedVersion: meta.currentVersion,
        needsMigration: false,
      };
    }

    const data = await this.storage.readJSON<Record<string, unknown>>(
      meta.path
    );
    const currentVersion =
      data && typeof data.schemaVersion === 'number' ? data.schemaVersion : 0;

    return {
      exists: true,
      currentVersion,
      expectedVersion: meta.currentVersion,
      needsMigration: currentVersion < meta.currentVersion,
    };
  }
}
