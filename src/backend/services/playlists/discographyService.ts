/**
 * An artist's albums and EPs with their tracks, from MusicBrainz, for
 * playlists that include albums you don't own. Fetched in the background
 * (MusicBrainz allows 1 request a second: an artist with 30 albums takes
 * about half a minute) and kept per artist in
 * releases/discography/<mbid>.json. See .plan/track-playlists-plan.md.
 */

import { MusicBrainzArtistMatch } from '../../../shared/types';
import { FileStorage } from '../../utils/fileStorage';
import { createLogger } from '../../utils/logger';
import type { MusicBrainzAlbumGroup } from '../musicbrainzService';

import { DiscographyAlbum } from './playlistSongs';

const DIR = 'releases/discography';
/** Refetched in the background after this, still served meanwhile */
const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
/** Saved every few albums, so a restart keeps most of a long fetch */
const SAVE_EVERY = 5;
/** A fetch stops after this many albums fail in a row (MusicBrainz down) */
const MAX_FAILURES_IN_A_ROW = 3;
/** A failed fetch is tried again after this */
const RETRY_AFTER_MS = 10 * 60 * 1000;
/** A found artist ID is looked up again after this */
const LOOKUP_TTL_MS = 60 * 60 * 1000;
/** How long a request waits for an artist ID before answering "fetching" */
const LOOKUP_WAIT_MS = 300;
/** Not the artist's own albums */
const SKIPPED_TYPES = new Set([
  'compilation',
  'live',
  'remix',
  'dj-mix',
  'interview',
  'audiobook',
  'audio drama',
  'spokenword',
  'demo',
  'field recording',
]);

interface StoredGroup {
  id: string;
  title: string;
  year?: number;
  /** null: fetched, no release with tracks; undefined: not fetched yet */
  tracks?: Array<{ position: string; title: string }> | null;
}

interface DiscographyFile {
  schemaVersion: 1;
  mbid: string;
  artist: string;
  fetchedAt: number;
  complete: boolean;
  groups: StoredGroup[];
}

export interface DiscographyState {
  status: 'ready' | 'fetching' | 'notFound' | 'failed';
  /** Albums with tracks, so far */
  albums: DiscographyAlbum[];
  albumsWithTracks: number;
  albumsTotal: number;
}

type MusicBrainzLike = {
  getArtistAlbumGroups(mbid: string): Promise<MusicBrainzAlbumGroup[]>;
  getReleaseGroupTracks(id: string): Promise<{
    tracks: Array<{ position: string; title: string }>;
  } | null>;
  searchArtist(name: string, limit?: number): Promise<MusicBrainzArtistMatch[]>;
};

export class DiscographyService {
  private logger = createLogger('DiscographyService');
  /** Artist ID lookups by lower-cased name */
  private lookups = new Map<
    string,
    {
      state: 'pending' | 'found' | 'none' | 'error';
      mbid?: string;
      at: number;
      done?: Promise<void>;
    }
  >();
  private lookupsInFlight = new Set<Promise<void>>();
  private files = new Map<string, DiscographyFile>();
  private fetching = new Map<string, Promise<void>>();
  /** When a fetch failed, by artist ID; tried again after a while */
  private failed = new Map<string, number>();
  /** One fetch at a time: they share MusicBrainz's rate limit anyway */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private fileStorage: Pick<FileStorage, 'readJSON' | 'writeJSON'>,
    private musicBrainz: MusicBrainzLike,
    /** The artist's MusicBrainz ID as release tracking knows it */
    private knownMbid: (artist: string) => Promise<string | null>,
    private now: () => number = () => Date.now()
  ) {}

  /** Resolves when no lookup or fetch is running or queued (for tests) */
  async whenIdle(): Promise<void> {
    while (this.lookupsInFlight.size > 0) {
      await Promise.all([...this.lookupsInFlight]);
    }
    await this.queue;
  }

  /**
   * What is known of an artist's discography now. Starts a fetch in the
   * background when there's nothing yet, or it's old.
   */
  async get(artist: string): Promise<DiscographyState> {
    let lookup = this.lookupFor(artist);
    if (lookup.state === 'pending') {
      // Release tracking's ID is a local read: worth a moment's wait. A
      // MusicBrainz search isn't
      await Promise.race([
        lookup.done,
        new Promise(resolve => setTimeout(resolve, LOOKUP_WAIT_MS)),
      ]);
      lookup = this.lookupFor(artist);
    }
    const empty = { albums: [], albumsWithTracks: 0, albumsTotal: 0 };
    // Finding the artist is a MusicBrainz request too: answered without
    // waiting for it, like the fetch
    if (lookup.state === 'pending') return { status: 'fetching', ...empty };
    if (lookup.state === 'error') return { status: 'failed', ...empty };
    if (lookup.state === 'none' || !lookup.mbid) {
      return { status: 'notFound', ...empty };
    }
    const mbid = lookup.mbid;
    const file = await this.ensureFetch(mbid, artist);
    const status: DiscographyState['status'] = this.fetching.has(mbid)
      ? file?.complete
        ? 'ready'
        : 'fetching'
      : this.failed.has(mbid) && !file?.complete
        ? 'failed'
        : 'ready';
    return toState(status, file);
  }

  /** The fetched file, starting a fetch when there's none or it's old */
  private async ensureFetch(
    mbid: string,
    artist: string
  ): Promise<DiscographyFile | undefined> {
    const file = await this.load(mbid);
    const stale =
      !file || !file.complete || this.now() - file.fetchedAt > STALE_AFTER_MS;
    const failedAt = this.failed.get(mbid);
    const mayRetry =
      failedAt === undefined || this.now() - failedAt > RETRY_AFTER_MS;
    if (stale && !this.fetching.has(mbid) && mayRetry) {
      this.startFetch(mbid, artist, file);
    }
    return file;
  }

  /**
   * The artist's ID lookup, started in the background when needed. A miss
   * or an error is tried again after a while, and a found ID after an hour
   * (release tracking may have been corrected).
   */
  private lookupFor(artist: string) {
    const key = artist.trim().toLowerCase();
    const now = this.now();
    const current = this.lookups.get(key);
    const expired =
      current !== undefined &&
      current.state !== 'pending' &&
      now - current.at >
        (current.state === 'found' ? LOOKUP_TTL_MS : RETRY_AFTER_MS);
    if (current && !expired) return current;
    const pending: {
      state: 'pending';
      at: number;
      done?: Promise<void>;
    } = { state: 'pending', at: now };
    this.lookups.set(key, pending);
    const run = this.lookUp(artist)
      .then(async mbid => {
        this.lookups.set(key, {
          state: mbid ? 'found' : 'none',
          ...(mbid && { mbid }),
          at: this.now(),
        });
        if (mbid) await this.ensureFetch(mbid, artist);
      })
      .catch(error => {
        this.logger.warn(`Could not look up ${artist} on MusicBrainz`, error);
        this.lookups.set(key, { state: 'error', at: this.now() });
      })
      .finally(() => this.lookupsInFlight.delete(run));
    this.lookupsInFlight.add(run);
    pending.done = run;
    return pending;
  }

  private async lookUp(artist: string): Promise<string | null> {
    const known = await this.knownMbid(artist);
    if (known) return known;
    const matches = await this.musicBrainz.searchArtist(artist, 5);
    const name = artist.trim().toLowerCase();
    return (
      matches.find(m => m.name.toLowerCase() === name && m.score >= 90)?.mbid ??
      null
    );
  }

  private async load(mbid: string): Promise<DiscographyFile | undefined> {
    const cached = this.files.get(mbid);
    if (cached) return cached;
    try {
      const file = await this.fileStorage.readJSON<DiscographyFile>(
        `${DIR}/${mbid}.json`
      );
      if (file?.schemaVersion === 1 && Array.isArray(file.groups)) {
        this.files.set(mbid, file);
        return file;
      }
    } catch {
      // Not fetched yet
    }
    return undefined;
  }

  private startFetch(
    mbid: string,
    artist: string,
    previous: DiscographyFile | undefined
  ): void {
    const run = this.queue.then(() => this.fetch(mbid, artist, previous));
    const tracked = run
      .then(() => this.failed.delete(mbid))
      .catch(error => {
        this.logger.warn(`Discography fetch failed for ${artist}`, error);
        this.failed.set(mbid, this.now());
      })
      .finally(() => this.fetching.delete(mbid));
    this.fetching.set(
      mbid,
      tracked.then(() => undefined)
    );
    this.queue = tracked.then(() => undefined);
  }

  private async fetch(
    mbid: string,
    artist: string,
    previous: DiscographyFile | undefined
  ): Promise<void> {
    const groups = (await this.musicBrainz.getArtistAlbumGroups(mbid)).filter(
      g => !g.secondaryTypes.some(t => SKIPPED_TYPES.has(t.toLowerCase()))
    );
    // A refetch keeps tracks already fetched for the same albums
    // (albums with no tracklist yet are asked again)
    const known = new Map(
      (previous?.groups ?? [])
        .filter(g => Array.isArray(g.tracks) && g.tracks.length > 0)
        .map(g => [g.id, g.tracks])
    );
    const file: DiscographyFile = {
      schemaVersion: 1,
      mbid,
      artist,
      fetchedAt: previous?.fetchedAt ?? this.now(),
      complete: false,
      groups: groups.map(g => ({
        id: g.id,
        title: g.title,
        ...(yearOf(g.firstReleaseDate) && { year: yearOf(g.firstReleaseDate) }),
        ...(known.has(g.id) && { tracks: known.get(g.id) }),
      })),
    };
    this.files.set(mbid, file);
    let unsaved = 0;
    let missed = 0;
    let inARow = 0;
    for (const group of file.groups) {
      if (group.tracks !== undefined) continue;
      try {
        const release = await this.musicBrainz.getReleaseGroupTracks(group.id);
        group.tracks =
          release && release.tracks.length > 0 ? release.tracks : null;
        inARow = 0;
      } catch (error) {
        // One album MusicBrainz won't answer for doesn't stop the rest; it
        // stays unfetched and is asked again when the fetch is retried.
        // Several in a row means it's down: stop, freeing the queue.
        this.logger.warn(`Could not get ${artist}: ${group.title}`, error);
        missed++;
        if (++inARow >= MAX_FAILURES_IN_A_ROW) break;
        continue;
      }
      if (++unsaved >= SAVE_EVERY) {
        await this.save(file);
        unsaved = 0;
      }
    }
    if (missed > 0) {
      await this.save(file);
      throw new Error(
        `${missed} of ${file.groups.length} albums not fetched${
          inARow >= MAX_FAILURES_IN_A_ROW ? ', stopped' : ''
        }`
      );
    }
    file.complete = true;
    file.fetchedAt = this.now();
    await this.save(file);
  }

  private save(file: DiscographyFile): Promise<void> {
    return this.fileStorage.writeJSON(`${DIR}/${file.mbid}.json`, file);
  }
}

function yearOf(date: string | undefined): number | undefined {
  const year = date ? parseInt(date.slice(0, 4), 10) : NaN;
  return Number.isFinite(year) ? year : undefined;
}

function toState(
  status: DiscographyState['status'],
  file: DiscographyFile | undefined
): DiscographyState {
  const groups = file?.groups ?? [];
  const albums = groups
    .filter(g => g.tracks && g.tracks.length > 0)
    .map(g => ({
      title: g.title,
      ...(g.year !== undefined && { year: g.year }),
      tracks: g.tracks as Array<{ position: string; title: string }>,
    }));
  return {
    status,
    albums,
    albumsWithTracks: albums.length,
    albumsTotal: groups.length,
  };
}
