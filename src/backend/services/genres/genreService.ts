import {
  CollectionItem,
  GenreAnswer,
  GenreOverride,
  VersionedStore,
} from '../../../shared/types';
import { FileStorage } from '../../utils/fileStorage';
import { createLogger } from '../../utils/logger';
import type { PlayIdentityResolver } from '../playIdentity';
import type { PlayIdentityService } from '../playIdentity/service';

import { createGenreResolver, GenreResolver } from './genreResolver';
import { ArtistTag, genresFromTags } from './genreTags';

const TAGS_FILE = 'cache/artist-genre-tags.json';
const OVERRIDES_FILE = 'mappings/genre-overrides.json';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Tags found are checked again after a year; none found, after 90 days */
const RECHECK_FOUND_MS = 365 * DAY_MS;
const RECHECK_NONE_MS = 90 * DAY_MS;
/** Tags kept per artist, and failures in a row that end a batch */
const TAGS_KEPT = 12;
const MAX_FAILURES = 3;
/** Records without saved genres fetched from Discogs per batch */
const RELEASES_PER_SCAN = 5;
/** How long an artist or record whose lookup failed waits for its next */
const RETRY_FAILED_MS = 60 * 60 * 1000;
/** How often records without genres are read again */
const RELEASE_RECHECK_MS = 5 * 60 * 1000;

interface TagStore extends VersionedStore {
  /** By artist key (play identity) */
  artists: Record<string, { tags: ArtistTag[]; checkedAt: number }>;
}

/** Without a prototype: an artist can be called "Constructor" */
const byArtist = (artists: TagStore['artists'] = {}): TagStore['artists'] =>
  Object.assign(Object.create(null), artists);

export interface GenreOverridesStore extends VersionedStore {
  overrides: GenreOverride[];
}

/** An artist whose tags would tell their genre */
export interface GenreLookupCandidate {
  artistKey: string;
  /** Name to ask Last.fm for */
  name: string;
  playCount: number;
}

export interface GenreResolverWithLookups extends GenreResolver {
  /** Whether Last.fm has answered for this artist */
  lookedUp(artistKey: string): boolean;
}

interface Deps {
  playIdentity: Pick<PlayIdentityService, 'resolver' | 'rulesKey'>;
  loadCollection: () => Promise<CollectionItem[]>;
  /** null when Last.fm isn't connected; throws when it couldn't answer */
  lookUpTags: (artist: string) => Promise<ArtistTag[] | null>;
  /** Fetch and save a release's details (collections/release-{id}.json) */
  fetchRelease: (releaseId: number) => Promise<unknown>;
  now?: () => number;
}

/**
 * Genres of plays, for genre-filtered stats. What each play is comes from
 * play identity; the rules are in genreResolver. Evidence: the saved Discogs
 * details of records you own, Last.fm artist tags (looked up in the
 * background and kept) and the genres you set yourself.
 */
export class GenreService {
  private logger = createLogger('GenreService');
  private readonly now: () => number;
  private tags: Promise<TagStore> | null = null;
  private overrides: Promise<GenreOverride[]> | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();
  /** Bumped when tags, your genres or a record's details change */
  private revision = 0;
  private built: {
    key: string;
    resolver: Promise<GenreResolverWithLookups>;
  } | null = null;
  private releaseGenres = new Map<number, string[]>();
  /** Bumped by forgetRelease, so reads started before it aren't kept */
  private forgotten = 0;
  private releaseReads: Promise<unknown> = Promise.resolve();
  private missing = { at: 0, ids: new Set<number>() };
  /** When lookups last failed, by 'artist:key' or 'release:id' */
  private failed = new Map<string, number>();
  private running = false;
  private timers: { initial?: NodeJS.Timeout; interval?: NodeJS.Timeout } = {};

  constructor(
    private fileStorage: FileStorage,
    private deps: Deps
  ) {
    this.now = deps.now ?? Date.now;
  }

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  /** Decides plays' genres; pass the collection the plays are resolved with */
  async resolver(
    collection?: CollectionItem[]
  ): Promise<GenreResolverWithLookups> {
    const items = collection ?? (await this.deps.loadCollection());
    await this.loadReleaseGenres(items);
    const key = [
      this.revision,
      items.map(item => item.release.id).join(','),
      await this.deps.playIdentity.rulesKey(items),
    ].join('|');
    if (this.built?.key === key) return this.built.resolver;
    const resolver = this.build(items);
    this.built = { key, resolver };
    resolver.catch(() => {
      if (this.built?.resolver === resolver) this.built = null;
    });
    return resolver;
  }

  private async build(
    collection: CollectionItem[]
  ): Promise<GenreResolverWithLookups> {
    const [identity, store, overrides] = await Promise.all([
      this.deps.playIdentity.resolver(collection),
      this.loadTags(),
      this.loadOverrides(),
    ]);
    const resolver = createGenreResolver({
      identity,
      collection,
      genresOfRelease: id => this.releaseGenres.get(id),
      tagGenresOf: artistKey => {
        const tags = store.artists[artistKey]?.tags;
        return tags && genresFromTags(tags);
      },
      overrides,
    });
    return {
      ...resolver,
      lookedUp: artistKey => store.artists[artistKey] !== undefined,
    };
  }

  /** The genres of an album, or of an artist without one */
  async get(artist: string, album?: string): Promise<GenreAnswer> {
    const collection = await this.deps.loadCollection();
    const [identity, genres] = await Promise.all([
      this.deps.playIdentity.resolver(collection),
      this.resolver(collection),
    ]);
    const artistKeys = identity.artistKeysOf(artist);
    const editable = album !== undefined || artistKeys.length === 1;
    const info = genres.of(
      album === undefined
        ? { artistKeys, albumKey: null }
        : identity.album(artist, album)
    );
    return {
      info,
      overridden:
        editable &&
        info?.source ===
          (album === undefined ? 'artist-override' : 'album-override'),
      editable,
    };
  }

  // ---------------------------------------------------------------------------
  // Your corrections
  // ---------------------------------------------------------------------------

  /** Set an album's genres, or (no album) everything by the artist */
  async setOverride(
    artist: string,
    album: string | undefined,
    genres: string[]
  ): Promise<void> {
    const identity = await this.identity();
    if (album === undefined && identity.artistKeysOf(artist).length !== 1) {
      throw new Error(
        `"${artist}" counts for several artists: set their genres instead`
      );
    }
    await this.changeOverrides(identity, artist, album, {
      artist,
      ...(album !== undefined && { album }),
      genres: Array.from(new Set(genres)),
      setAt: this.now(),
    });
  }

  async clearOverride(artist: string, album?: string): Promise<void> {
    await this.changeOverrides(await this.identity(), artist, album);
  }

  /** Replace the entry for the same album or artist (any spelling of it) */
  private async changeOverrides(
    identity: PlayIdentityResolver,
    artist: string,
    album: string | undefined,
    entry?: GenreOverride
  ): Promise<void> {
    const keyOf = (o: Pick<GenreOverride, 'artist' | 'album'>) => {
      if (o.album === undefined) {
        return JSON.stringify(['artist', ...identity.artistKeysOf(o.artist)]);
      }
      const { albumKey, collectionItem } = identity.album(o.artist, o.album);
      return JSON.stringify(
        collectionItem
          ? ['record', identity.recordKey(collectionItem)]
          : ['album', albumKey]
      );
    };
    const target = keyOf({ artist, album });
    await this.enqueue(async () => {
      // From disk: a backup restore may have just written it
      const kept = (await this.readOverrides()).filter(
        o => keyOf(o) !== target
      );
      const overrides = entry ? [...kept, entry] : kept;
      await this.fileStorage.writeJSONWithBackup(OVERRIDES_FILE, {
        schemaVersion: 1,
        overrides,
      } satisfies GenreOverridesStore);
      this.overrides = Promise.resolve(overrides);
      this.revision++;
    });
  }

  private async identity(): Promise<PlayIdentityResolver> {
    return this.deps.playIdentity.resolver(await this.deps.loadCollection());
  }

  // ---------------------------------------------------------------------------
  // Background lookups
  // ---------------------------------------------------------------------------

  /**
   * Look up the tags of up to `max` artists that need it, most played first,
   * and fetch a few owned records whose genres aren't saved yet.
   */
  async scan(candidates: GenreLookupCandidate[], max: number): Promise<void> {
    await this.fetchMissingReleases();

    const store = await this.loadTags();
    const due = candidates
      .filter(
        ({ artistKey }) =>
          this.isDue(store.artists[artistKey]) &&
          !this.failedLately(`artist:${artistKey}`)
      )
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, max);
    // Published together at the end, so what's looked up and what genres it
    // gives never disagree
    const artists = byArtist(store.artists);
    let found = 0;
    let failures = 0;
    for (const { artistKey, name } of due) {
      try {
        const tags = await this.deps.lookUpTags(name);
        if (tags === null) break; // Last.fm isn't connected
        artists[artistKey] = {
          tags: tags.slice(0, TAGS_KEPT),
          checkedAt: this.now(),
        };
        found++;
        failures = 0;
      } catch (error) {
        this.failed.set(`artist:${artistKey}`, this.now());
        this.logger.debug(`Tag lookup failed for ${name}`, error);
        if (++failures >= MAX_FAILURES) break;
      }
    }
    if (found === 0) return;
    const updated: TagStore = { schemaVersion: 1, artists };
    this.tags = Promise.resolve(updated);
    this.revision++;
    await this.enqueue(() => this.fileStorage.writeJSON(TAGS_FILE, updated));
  }

  /** Run `scan` in the background until `stop` */
  start(
    getCandidates: () => Promise<GenreLookupCandidate[]>,
    options: { initialDelayMs: number; intervalMs: number; batchSize: number }
  ): void {
    if (this.timers.initial || this.timers.interval) return;
    const run = async () => {
      if (this.running) return;
      this.running = true;
      try {
        await this.scan(await getCandidates(), options.batchSize);
      } catch (error) {
        this.logger.warn('Genre lookup failed', error);
      } finally {
        this.running = false;
      }
    };
    this.timers.initial = setTimeout(() => {
      void run();
      this.timers.interval = setInterval(() => void run(), options.intervalMs);
      this.timers.interval.unref?.();
    }, options.initialDelayMs);
    this.timers.initial.unref?.();
  }

  stop(): void {
    clearTimeout(this.timers.initial);
    clearInterval(this.timers.interval);
    this.timers = {};
  }

  private isDue(entry: TagStore['artists'][string] | undefined): boolean {
    if (!entry) return true;
    return (
      this.now() - entry.checkedAt >
      (entry.tags.length === 0 ? RECHECK_NONE_MS : RECHECK_FOUND_MS)
    );
  }

  private failedLately(key: string): boolean {
    const at = this.failed.get(key);
    return at !== undefined && this.now() - at < RETRY_FAILED_MS;
  }

  private async fetchMissingReleases(): Promise<void> {
    await this.loadReleaseGenres(await this.deps.loadCollection());
    const ids = Array.from(this.missing.ids)
      .filter(id => !this.failedLately(`release:${id}`))
      .slice(0, RELEASES_PER_SCAN);
    if (ids.length === 0) return;
    for (const id of ids) {
      // Unless its details turn up, wait before asking again
      this.failed.set(`release:${id}`, this.now());
      try {
        await this.deps.fetchRelease(id);
      } catch (error) {
        this.logger.debug(`Release ${id} not fetched`, error);
      }
    }
    this.missing.at = 0; // read them on the next request
  }

  // ---------------------------------------------------------------------------
  // Storage
  // ---------------------------------------------------------------------------

  /** Forget what's in memory (after a backup restore) */
  clearCache(): void {
    this.overrides = null;
    this.tags = null;
    this.releaseGenres.clear();
    this.failed.clear();
    this.missing = { at: 0, ids: new Set() };
    this.revision++;
  }

  /** Read a record's genres again (its details were refreshed) */
  forgetRelease(releaseId: number): void {
    this.forgotten++;
    this.releaseGenres.delete(releaseId);
    this.missing.ids.delete(releaseId);
    this.revision++;
  }

  /**
   * Genres of the collection's records from their saved details. Each is
   * read once; those without genres again every few minutes.
   */
  private loadReleaseGenres(collection: CollectionItem[]): Promise<void> {
    // One at a time: requests arriving together share the first one's reads
    const next = this.releaseReads.then(() => this.readReleases(collection));
    this.releaseReads = next.catch(() => undefined);
    return next;
  }

  private async readReleases(collection: CollectionItem[]): Promise<void> {
    const recheck = this.now() - this.missing.at > RELEASE_RECHECK_MS;
    const ids = Array.from(
      new Set(collection.map(item => item.release.id))
    ).filter(
      id =>
        !this.releaseGenres.has(id) && (recheck || !this.missing.ids.has(id))
    );
    if (ids.length === 0) return;
    if (recheck) this.missing = { at: this.now(), ids: new Set() };
    let loaded = 0;
    const forgotten = this.forgotten;
    await Promise.all(
      ids.map(async id => {
        const release = await this.fileStorage
          .readJSON<{ genres?: string[] }>(`collections/release-${id}.json`)
          .catch(() => null);
        // A refresh came in during the read: this may be the old file
        if (forgotten !== this.forgotten) return;
        if (Array.isArray(release?.genres)) {
          this.releaseGenres.set(id, release.genres);
          loaded++;
        } else {
          this.missing.ids.add(id);
        }
      })
    );
    if (loaded > 0) this.revision++;
  }

  private loadTags(): Promise<TagStore> {
    this.tags ??= this.fileStorage
      .readJSON<TagStore>(TAGS_FILE)
      .catch(() => null)
      .then(stored => ({
        schemaVersion: 1,
        artists: byArtist(stored?.artists),
      }));
    return this.tags;
  }

  private loadOverrides(): Promise<GenreOverride[]> {
    if (!this.overrides) {
      const loading = this.readOverrides();
      this.overrides = loading;
      // Not kept: "couldn't read" isn't "none set"
      loading.catch(() => {
        if (this.overrides === loading) this.overrides = null;
      });
    }
    return this.overrides;
  }

  /** Empty only when nothing is saved; throws when it can't be read */
  private async readOverrides(): Promise<GenreOverride[]> {
    const stored =
      await this.fileStorage.readJSON<GenreOverridesStore>(OVERRIDES_FILE);
    return Array.isArray(stored?.overrides) ? stored.overrides : [];
  }

  /** Writes run one at a time; a failed one doesn't block the next */
  private enqueue(work: () => Promise<void>): Promise<void> {
    const next = this.writeQueue.then(work, work);
    this.writeQueue = next.catch(() => undefined);
    return next;
  }
}
