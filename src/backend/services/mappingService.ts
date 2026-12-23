import {
  AlbumMapping,
  AlbumMappingsStore,
  ArtistMapping,
  HistoryArtistMappingsStore,
} from '../../shared/types';
import { isCollectionLinked } from '../../shared/utils/albumMapping';
import { FileStorage } from '../utils/fileStorage';
import { createLogger } from '../utils/logger';

const ALBUM_MAPPINGS_FILE = 'mappings/album-mappings.json';
const ARTIST_MAPPINGS_FILE = 'mappings/history-artist-mappings.json';

/** A link's "different artists" answer, for another link to the same record */
const differentArtistsAnswer = (
  m: AlbumMapping
): Pick<AlbumMapping, 'sameArtist' | 'creditRecordArtist'> =>
  m.sameArtist !== false
    ? {}
    : {
        sameArtist: false,
        ...(m.creditRecordArtist && { creditRecordArtist: true }),
      };

/**
 * Service for managing manual mappings between Last.fm and Discogs naming.
 *
 * NOTE: File format changed from raw array to versioned store.
 * Migration service handles the conversion automatically.
 */
export class MappingService {
  private fileStorage: FileStorage;
  private logger = createLogger('MappingService');

  // Cached mappings for fast lookup
  private albumMappings: Map<string, AlbumMapping> = new Map();
  private artistMappings: Map<string, ArtistMapping> = new Map();
  private loaded = false;

  constructor(fileStorage: FileStorage) {
    this.fileStorage = fileStorage;
  }

  /**
   * Create a normalized key for album lookup
   */
  private albumKey(artist: string, album: string): string {
    return `${artist.toLowerCase().trim()}|${album.toLowerCase().trim()}`;
  }

  /**
   * Create a normalized key for artist lookup
   */
  private artistKey(artist: string): string {
    return artist.toLowerCase().trim();
  }

  /**
   * Load mappings from disk.
   * Handles both legacy (raw array) and new (versioned store) formats.
   */
  /** Drop the in-memory mappings so the next access reloads from disk. */
  clearCache(): void {
    this.albumMappings.clear();
    this.artistMappings.clear();
    this.loaded = false;
  }

  async loadMappings(): Promise<void> {
    if (this.loaded) return;

    try {
      const rawData = await this.fileStorage.readJSON<
        AlbumMappingsStore | AlbumMapping[]
      >(ALBUM_MAPPINGS_FILE);
      if (rawData) {
        // Handle both legacy array format and new versioned format
        const mappings = Array.isArray(rawData)
          ? rawData
          : (rawData as AlbumMappingsStore).mappings || [];
        for (const mapping of mappings) {
          const key = this.albumKey(
            mapping.historyArtist,
            mapping.historyAlbum
          );
          this.albumMappings.set(key, mapping);
        }
        this.logger.info(`Loaded ${mappings.length} album mappings`);
      }
    } catch {
      this.logger.debug('No album mappings file found');
    }

    try {
      const rawData = await this.fileStorage.readJSON<
        HistoryArtistMappingsStore | ArtistMapping[]
      >(ARTIST_MAPPINGS_FILE);
      if (rawData) {
        // Handle both legacy array format and new versioned format
        const mappings = Array.isArray(rawData)
          ? rawData
          : (rawData as HistoryArtistMappingsStore).mappings || [];
        for (const mapping of mappings) {
          const key = this.artistKey(mapping.historyArtist);
          this.artistMappings.set(key, mapping);
        }
        this.logger.info(`Loaded ${mappings.length} artist mappings`);
      }
    } catch {
      this.logger.debug('No artist mappings file found');
    }

    // Imported or legacy data may contain chains; readers assume one hop
    this.normalizeAlbumMappings();
    this.loaded = true;
  }

  /**
   * Save mappings to disk using versioned store format.
   */
  private async saveMappings(): Promise<void> {
    const albumStore: AlbumMappingsStore = {
      schemaVersion: 1,
      mappings: Array.from(this.albumMappings.values()),
    };
    const artistStore: HistoryArtistMappingsStore = {
      schemaVersion: 1,
      mappings: Array.from(this.artistMappings.values()),
    };

    await this.fileStorage.writeJSONWithBackup(ALBUM_MAPPINGS_FILE, albumStore);
    await this.fileStorage.writeJSONWithBackup(
      ARTIST_MAPPINGS_FILE,
      artistStore
    );
  }

  /**
   * Add or update an album mapping
   */
  async addAlbumMapping(
    mapping: Omit<AlbumMapping, 'createdAt'>
  ): Promise<void> {
    await this.addAlbumMappings([mapping]);
  }

  /**
   * Add or update several album mappings with a single save.
   *
   * Mappings are kept one hop deep (history name -> canonical album); see
   * normalizeAlbumMappings. Merging an album into one that was itself merged
   * into it reverses the earlier merge, so the newest merge wins.
   *
   * Returns the number of mappings stored.
   */
  async addAlbumMappings(
    mappings: Array<Omit<AlbumMapping, 'createdAt'>>
  ): Promise<number> {
    await this.loadMappings();

    const now = Date.now();
    let stored = 0;

    for (const mapping of mappings) {
      const sourceKey = this.albumKey(
        mapping.historyArtist,
        mapping.historyAlbum
      );
      const targetKey = this.albumKey(
        mapping.collectionArtist,
        mapping.collectionAlbum
      );
      if (sourceKey === targetKey && !isCollectionLinked(mapping)) continue;

      if (!isCollectionLinked(mapping)) {
        // Reverse merge: the target was merged into this source; undo that
        const reverse = this.albumMappings.get(targetKey);
        if (
          reverse &&
          !isCollectionLinked(reverse) &&
          this.albumKey(reverse.collectionArtist, reverse.collectionAlbum) ===
            sourceKey
        ) {
          this.albumMappings.delete(targetKey);
        }
      }

      // Linking plays to a record without saying whether they're the same
      // artist keeps "different artists" when a link from the same history
      // artist to that record already says so: linking the same plays again,
      // or another version of the album (merging album versions on the
      // artist page links every version directly). An explicit answer wins.
      const historyArtist = mapping.historyArtist.toLowerCase();
      const own = this.albumMappings.get(sourceKey);
      const answered =
        mapping.sameArtist === undefined && isCollectionLinked(mapping)
          ? [own, ...this.albumMappings.values()].find(
              m =>
                m?.sameArtist === false &&
                m.collectionId === mapping.collectionId &&
                m.historyArtist.toLowerCase() === historyArtist
            )
          : undefined;
      this.albumMappings.set(sourceKey, {
        ...mapping,
        ...(answered && differentArtistsAnswer(answered)),
        createdAt: now,
      });
      stored++;
    }

    if (stored === 0) return 0;

    this.normalizeAlbumMappings();
    await this.saveMappings();

    this.logger.info(`Added ${stored} album mapping(s)`);
    return stored;
  }

  /**
   * Resolve every album mapping to its final canonical album so all mappings
   * are one hop deep:
   * - an unlinked mapping whose target is itself a mapped history name follows
   *   the chain and takes over the final target (and its collection link, so
   *   ownership propagates to every merged version);
   * - a linked mapping is an explicit collection target and is never redirected;
   * - an unlinked mapping that resolves to itself (a cycle) is dropped, while a
   *   linked self-mapping is kept because it records ownership.
   */
  private normalizeAlbumMappings(): void {
    for (const [key, mapping] of Array.from(this.albumMappings)) {
      if (!this.albumMappings.has(key) || isCollectionLinked(mapping)) continue;

      let resolved = mapping;
      const seen = new Set([key]);
      while (!isCollectionLinked(resolved)) {
        const targetKey = this.albumKey(
          resolved.collectionArtist,
          resolved.collectionAlbum
        );
        const next = this.albumMappings.get(targetKey);
        if (!next || seen.has(targetKey)) break;
        seen.add(targetKey);
        resolved = next;
      }

      const finalKey = this.albumKey(
        resolved.collectionArtist,
        resolved.collectionAlbum
      );
      if (finalKey === key && !isCollectionLinked(resolved)) {
        this.albumMappings.delete(key);
      } else if (resolved !== mapping) {
        this.albumMappings.set(key, {
          ...mapping,
          collectionArtist: resolved.collectionArtist,
          collectionAlbum: resolved.collectionAlbum,
          collectionId: resolved.collectionId,
          // A version merged into a link between different artists is too
          ...differentArtistsAnswer(resolved),
        });
      }
    }
  }

  /**
   * Add or update an artist mapping
   */
  async addArtistMapping(
    mapping: Omit<ArtistMapping, 'createdAt'>
  ): Promise<void> {
    await this.loadMappings();

    const key = this.artistKey(mapping.historyArtist);
    const fullMapping: ArtistMapping = {
      ...mapping,
      createdAt: Date.now(),
    };

    this.artistMappings.set(key, fullMapping);
    await this.saveMappings();

    this.logger.info(
      `Added artist mapping: "${mapping.historyArtist}" -> "${mapping.collectionArtist}"`
    );
  }

  /**
   * Remove artist mappings and put exact ones back (createdAt included), with
   * one save. For undoing a change recorded elsewhere (Data Quality); normal
   * edits use addArtistMapping.
   */
  async replaceArtistMappings(
    remove: string[],
    put: ArtistMapping[]
  ): Promise<void> {
    await this.loadMappings();
    // A mapping put back keeps its place: the first match wins in lookups
    const putKeys = new Set(put.map(m => this.artistKey(m.historyArtist)));
    for (const historyArtist of remove) {
      const key = this.artistKey(historyArtist);
      if (!putKeys.has(key)) this.artistMappings.delete(key);
    }
    for (const mapping of put) {
      this.artistMappings.set(this.artistKey(mapping.historyArtist), {
        ...mapping,
      });
    }
    await this.saveMappings();
  }

  /**
   * Remove album mappings and put earlier ones back (createdAt included), with
   * one save. For undoing a recorded change (Data Quality). Mappings stay one
   * hop deep: one put back onto an album merged since follows that merge.
   */
  async replaceAlbumMappings(
    remove: Array<Pick<AlbumMapping, 'historyArtist' | 'historyAlbum'>>,
    put: AlbumMapping[]
  ): Promise<void> {
    await this.loadMappings();
    // A mapping put back keeps its place: the first mapping into an album
    // names it and decides its record
    const putKeys = new Set(
      put.map(m => this.albumKey(m.historyArtist, m.historyAlbum))
    );
    for (const m of remove) {
      const key = this.albumKey(m.historyArtist, m.historyAlbum);
      if (!putKeys.has(key)) this.albumMappings.delete(key);
    }
    for (const mapping of put) {
      this.albumMappings.set(
        this.albumKey(mapping.historyArtist, mapping.historyAlbum),
        { ...mapping }
      );
    }
    this.normalizeAlbumMappings();
    await this.saveMappings();
  }

  /**
   * Say whether a link's plays and record are by the same artist (see
   * AlbumMapping.sameArtist), and when they aren't, whether the plays were
   * scrobbled under the wrong artist and count for the record's
   * (AlbumMapping.creditRecordArtist). Returns false when there is no such
   * link.
   */
  async setAlbumMappingSameArtist(
    historyArtist: string,
    historyAlbum: string,
    sameArtist: boolean,
    creditRecordArtist = false
  ): Promise<boolean> {
    await this.loadMappings();
    const key = this.albumKey(historyArtist, historyAlbum);
    const mapping = this.albumMappings.get(key);
    if (!mapping) return false;
    const next: AlbumMapping = { ...mapping };
    delete next.sameArtist;
    delete next.creditRecordArtist;
    if (!sameArtist) {
      next.sameArtist = false;
      if (creditRecordArtist) next.creditRecordArtist = true;
    }
    this.albumMappings.set(key, next);
    await this.saveMappings();
    return true;
  }

  /**
   * Remove an album mapping
   */
  async removeAlbumMapping(
    historyArtist: string,
    historyAlbum: string
  ): Promise<boolean> {
    await this.loadMappings();

    const key = this.albumKey(historyArtist, historyAlbum);
    const removed = this.albumMappings.delete(key);

    if (removed) {
      await this.saveMappings();
      this.logger.info(
        `Removed album mapping: "${historyArtist}|${historyAlbum}"`
      );
    }

    return removed;
  }

  /**
   * Remove an artist mapping
   */
  async removeArtistMapping(historyArtist: string): Promise<boolean> {
    await this.loadMappings();

    const key = this.artistKey(historyArtist);
    const removed = this.artistMappings.delete(key);

    if (removed) {
      await this.saveMappings();
      this.logger.info(`Removed artist mapping: "${historyArtist}"`);
    }

    return removed;
  }

  /**
   * Get album mapping if it exists
   */
  async getAlbumMapping(
    historyArtist: string,
    historyAlbum: string
  ): Promise<AlbumMapping | null> {
    await this.loadMappings();

    const key = this.albumKey(historyArtist, historyAlbum);
    return this.albumMappings.get(key) || null;
  }

  /**
   * Get artist mapping if it exists
   */
  async getArtistMapping(historyArtist: string): Promise<ArtistMapping | null> {
    await this.loadMappings();

    const key = this.artistKey(historyArtist);
    return this.artistMappings.get(key) || null;
  }

  /**
   * Check if an album has a manual mapping
   */
  async hasAlbumMapping(
    historyArtist: string,
    historyAlbum: string
  ): Promise<boolean> {
    const mapping = await this.getAlbumMapping(historyArtist, historyAlbum);
    return mapping !== null;
  }

  /**
   * Check if an artist has a manual mapping
   */
  async hasArtistMapping(historyArtist: string): Promise<boolean> {
    const mapping = await this.getArtistMapping(historyArtist);
    return mapping !== null;
  }

  /**
   * Get all album mappings
   */
  async getAllAlbumMappings(): Promise<AlbumMapping[]> {
    await this.loadMappings();
    return Array.from(this.albumMappings.values());
  }

  /**
   * Reverse lookup: given collection artist/album, find the Last.fm history mapping.
   * This is used when viewing a release from your collection and you need to find
   * its scrobble history which might be under a different name.
   */
  async getAlbumMappingForCollection(
    collectionArtist: string,
    collectionAlbum: string
  ): Promise<AlbumMapping | null> {
    await this.loadMappings();

    const normalizedCollectionKey = this.albumKey(
      collectionArtist,
      collectionAlbum
    );

    // Search through linked mappings to find one that matches the collection artist/album.
    // Unlinked mappings target another history name, not a collection title.
    for (const mapping of this.albumMappings.values()) {
      if (!isCollectionLinked(mapping)) continue;
      const mappingCollectionKey = this.albumKey(
        mapping.collectionArtist,
        mapping.collectionAlbum
      );
      if (mappingCollectionKey === normalizedCollectionKey) {
        return mapping;
      }
    }

    return null;
  }

  /**
   * Reverse lookup: given collection artist/album, find ALL Last.fm history mappings.
   * This is used for Various Artists albums where multiple track artists map to
   * the same collection album.
   */
  async getAllAlbumMappingsForCollection(
    collectionArtist: string,
    collectionAlbum: string
  ): Promise<AlbumMapping[]> {
    await this.loadMappings();

    const normalizedCollectionKey = this.albumKey(
      collectionArtist,
      collectionAlbum
    );

    const mappings: AlbumMapping[] = [];

    // Search through linked mappings to find ALL that match the collection artist/album
    for (const mapping of this.albumMappings.values()) {
      if (!isCollectionLinked(mapping)) continue;
      const mappingCollectionKey = this.albumKey(
        mapping.collectionArtist,
        mapping.collectionAlbum
      );
      if (mappingCollectionKey === normalizedCollectionKey) {
        mappings.push(mapping);
      }
    }

    return mappings;
  }

  /**
   * Get all artist mappings
   */
  async getAllArtistMappings(): Promise<ArtistMapping[]> {
    await this.loadMappings();
    return Array.from(this.artistMappings.values());
  }
}
