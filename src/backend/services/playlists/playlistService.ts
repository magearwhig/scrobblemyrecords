/**
 * Smart track playlists: saved in collections/playlists.json, evaluated on
 * read against every play (through play identity), the tracklists of owned
 * records and, when asked, artists' discographies. See
 * .plan/track-playlists-plan.md.
 */

import crypto from 'crypto';

import {
  CollectionItem,
  DiscogsRelease,
  Playlist,
  PlaylistCoverage,
  PlaylistEvaluation,
  PlaylistExclusion,
  PlaylistInput,
  PlaylistPatch,
  PlaylistsStore,
  PlaylistSummary,
  ScrobbleHistoryIndex,
  Track,
} from '../../../shared/types';
import { FileStorage } from '../../utils/fileStorage';
import { createLogger } from '../../utils/logger';
import type { PlayIdentityService } from '../playIdentity/service';

import { DiscographyState } from './discographyService';
import {
  evaluatePlaylist,
  isPlaylistSort,
  isPlaylistSource,
  playlistArtists,
  validatePlaylistRules,
} from './playlistEvaluator';
import { buildSongTable, DiscographyAlbum } from './playlistSongs';

export const PLAYLISTS_FILE = 'collections/playlists.json';
const NAME_MAX_LENGTH = 100;
const DESCRIPTION_MAX_LENGTH = 500;
const MAX_EXCLUDED = 1000;
/** Tracklists are re-read after this (a refetch can change one) */
const TRACKLIST_TTL_MS = 10 * 60 * 1000;
const READ_CONCURRENCY = 16;

/** An error with the HTTP status a route should answer with */
export class PlaylistError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 404,
    public readonly details?: string[]
  ) {
    super(message);
    this.name = 'PlaylistError';
  }
}

export interface PlaylistServiceDeps {
  fileStorage: Pick<FileStorage, 'readJSON' | 'writeJSONWithBackup'>;
  historyStorage: { getIndex(): Promise<ScrobbleHistoryIndex | null> };
  playIdentity: Pick<PlayIdentityService, 'resolver'>;
  loadCollection: () => Promise<CollectionItem[]>;
  discography: { get(artist: string): Promise<DiscographyState> };
  /** Display name for an artist key (aliases, casing) */
  displayArtist: (artistKey: string, name: string) => string;
  now?: () => number;
}

export class PlaylistService {
  private logger = createLogger('PlaylistService');
  private store: Promise<PlaylistsStore> | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private tracklists = new Map<number, { tracks?: Track[]; at: number }>();

  constructor(private deps: PlaylistServiceDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  // ============================================
  // Store
  // ============================================

  private loadStore(): Promise<PlaylistsStore> {
    this.store ??= this.readStoreFile();
    return this.store;
  }

  private async readStoreFile(): Promise<PlaylistsStore> {
    try {
      const data =
        await this.deps.fileStorage.readJSON<PlaylistsStore>(PLAYLISTS_FILE);
      if (data?.schemaVersion === 1 && Array.isArray(data.playlists)) {
        return data;
      }
    } catch {
      this.logger.debug('No playlists file yet');
    }
    return { schemaVersion: 1, playlists: [] };
  }

  /** Apply a change to the store and save it, one write at a time */
  private update<T>(change: (store: PlaylistsStore) => T): Promise<T> {
    const run = this.writeQueue.then(async () => {
      const store = await this.loadStore();
      const draft: PlaylistsStore = {
        schemaVersion: 1,
        playlists: store.playlists.map(p => ({ ...p })),
      };
      const result = change(draft);
      await this.deps.fileStorage.writeJSONWithBackup(PLAYLISTS_FILE, draft);
      this.store = Promise.resolve(draft);
      return result;
    });
    this.writeQueue = run.catch(() => undefined);
    return run;
  }

  /** Re-read the file (e.g. after a backup import) */
  reload(): Promise<void> {
    const run = this.writeQueue.then(() => {
      this.store = null;
    });
    this.writeQueue = run;
    return run;
  }

  // ============================================
  // CRUD
  // ============================================

  async list(): Promise<Playlist[]> {
    return (await this.loadStore()).playlists;
  }

  async get(id: string): Promise<Playlist> {
    const playlist = (await this.list()).find(p => p.id === id);
    if (!playlist) throw new PlaylistError('Playlist not found', 404);
    return playlist;
  }

  async create(input: PlaylistInput): Promise<Playlist> {
    const fields = this.validated(input, true);
    this.wholeProblems({
      source: fields.source ?? 'owned+played',
      rules: fields.rules ?? [],
    });
    const at = this.now();
    const playlist: Playlist = {
      id: crypto.randomUUID(),
      name: fields.name as string,
      ...(fields.description && { description: fields.description }),
      source: fields.source ?? 'owned+played',
      rules: fields.rules ?? [],
      sort: fields.sort ?? 'playsAsc',
      excluded: fields.excluded ?? [],
      createdAt: at,
      updatedAt: at,
    };
    return this.update(store => {
      store.playlists.push(playlist);
      return playlist;
    });
  }

  async patch(id: string, patch: PlaylistPatch): Promise<Playlist> {
    const fields = this.validated(patch, false);
    return this.update(store => {
      const i = store.playlists.findIndex(p => p.id === id);
      if (i < 0) throw new PlaylistError('Playlist not found', 404);
      const next: Playlist = {
        ...store.playlists[i],
        ...fields,
        updatedAt: this.now(),
      };
      this.wholeProblems(next);
      if (fields.description === '') delete next.description;
      store.playlists[i] = next;
      return next;
    });
  }

  async remove(id: string): Promise<void> {
    await this.update(store => {
      const before = store.playlists.length;
      store.playlists = store.playlists.filter(p => p.id !== id);
      if (store.playlists.length === before) {
        throw new PlaylistError('Playlist not found', 404);
      }
    });
  }

  /** Leave a song out of a playlist, or put it back */
  async setExcluded(
    id: string,
    exclusion: PlaylistExclusion,
    excluded: boolean
  ): Promise<Playlist> {
    if (
      typeof exclusion?.songKey !== 'string' ||
      !exclusion.songKey ||
      exclusion.songKey.length > 500
    ) {
      throw new PlaylistError('Invalid song', 400);
    }
    const label =
      typeof exclusion.label === 'string'
        ? exclusion.label.slice(0, 300)
        : exclusion.songKey;
    // Read and written in one queued change, so two quick clicks both count
    return this.update(store => {
      const i = store.playlists.findIndex(p => p.id === id);
      if (i < 0) throw new PlaylistError('Playlist not found', 404);
      const playlist = store.playlists[i];
      const rest = playlist.excluded.filter(
        e => e.songKey !== exclusion.songKey
      );
      if (excluded && rest.length >= MAX_EXCLUDED) {
        throw new PlaylistError('Too many songs left out', 400);
      }
      const next: Playlist = {
        ...playlist,
        excluded: excluded
          ? [...rest, { songKey: exclusion.songKey, label }]
          : rest,
        updatedAt: this.now(),
      };
      store.playlists[i] = next;
      return next;
    });
  }

  /** Problems with a playlist as a whole, after a change */
  private wholeProblems(playlist: Pick<Playlist, 'source' | 'rules'>): void {
    const artists = playlistArtists(playlist.rules);
    if (playlist.source === 'discography' && !artists?.length) {
      throw new PlaylistError('Invalid playlist', 400, [
        'choose an artist to include their discography',
      ]);
    }
  }

  private validated(input: PlaylistPatch, creating: boolean): PlaylistPatch {
    const problems: string[] = [];
    const out: PlaylistPatch = {};
    if (creating || input.name !== undefined) {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name || name.length > NAME_MAX_LENGTH) {
        problems.push(`name must be 1 to ${NAME_MAX_LENGTH} characters`);
      } else out.name = name;
    }
    if (input.description !== undefined) {
      if (
        typeof input.description !== 'string' ||
        input.description.length > DESCRIPTION_MAX_LENGTH
      ) {
        problems.push(
          `description must be at most ${DESCRIPTION_MAX_LENGTH} characters`
        );
      } else out.description = input.description.trim();
    }
    if (input.source !== undefined) {
      if (!isPlaylistSource(input.source)) problems.push('unknown source');
      else out.source = input.source;
    }
    if (input.sort !== undefined) {
      if (!isPlaylistSort(input.sort)) problems.push('unknown sort');
      else out.sort = input.sort;
    }
    if (input.rules !== undefined || creating) {
      const rules = input.rules === undefined ? [] : input.rules;
      const ruleProblems = validatePlaylistRules(rules);
      if (ruleProblems.length > 0) problems.push(...ruleProblems);
      else out.rules = rules;
    }
    if (input.excluded !== undefined) {
      if (
        !Array.isArray(input.excluded) ||
        input.excluded.length > MAX_EXCLUDED ||
        !input.excluded.every(
          e => typeof e?.songKey === 'string' && typeof e.label === 'string'
        )
      ) {
        problems.push('invalid excluded songs');
      } else out.excluded = input.excluded;
    }
    if (problems.length > 0) {
      throw new PlaylistError('Invalid playlist', 400, problems);
    }
    return out;
  }

  // ============================================
  // Evaluation
  // ============================================

  async evaluate(id: string): Promise<PlaylistEvaluation> {
    return this.evaluatePlaylist(await this.get(id));
  }

  /** Songs for unsaved settings */
  async preview(input: PlaylistInput): Promise<PlaylistEvaluation> {
    const fields = this.validated(
      { ...input, name: input.name || 'Preview' },
      true
    );
    this.wholeProblems({
      source: fields.source ?? 'owned+played',
      rules: fields.rules ?? [],
    });
    const at = this.now();
    return this.evaluatePlaylist({
      id: 'preview',
      name: fields.name as string,
      source: fields.source ?? 'owned+played',
      rules: fields.rules ?? [],
      sort: fields.sort ?? 'playsAsc',
      excluded: fields.excluded ?? [],
      createdAt: at,
      updatedAt: at,
    });
  }

  async summaries(): Promise<PlaylistSummary[]> {
    const playlists = await this.list();
    const summaries: PlaylistSummary[] = [];
    for (const playlist of playlists) {
      const { songs } = await this.evaluatePlaylist(playlist);
      summaries.push({ playlist, songCount: songs.length });
    }
    return summaries;
  }

  private async evaluatePlaylist(
    playlist: Playlist
  ): Promise<PlaylistEvaluation> {
    const [index, collection] = await Promise.all([
      this.deps.historyStorage.getIndex(),
      this.deps.loadCollection(),
    ]);
    const identity = await this.deps.playIdentity.resolver(collection);
    const tracklists = await this.loadTracklists(collection);
    const artists = playlistArtists(playlist.rules);

    const discography: Array<{ artist: string; albums: DiscographyAlbum[] }> =
      [];
    const discographyCoverage: PlaylistCoverage['discography'] = [];
    if (playlist.source === 'discography' && artists) {
      for (const artist of artists) {
        const state = await this.deps.discography.get(artist);
        discography.push({ artist, albums: state.albums });
        discographyCoverage.push({
          artist,
          status: state.status,
          albums: state.albumsWithTracks,
          albumsTotal: state.albumsTotal,
        });
      }
    }

    const table = buildSongTable({
      index: index ?? { albums: {}, unresolved: {} },
      identity,
      collection,
      artists,
      tracklistOf: item => tracklists.get(item.release.id),
      discography,
      displayArtist: this.deps.displayArtist,
    });
    const { songs, excludedSongs } = evaluatePlaylist(
      playlist,
      table.songs,
      Math.floor(this.now() / 1000)
    );
    return {
      playlist,
      songs,
      excludedSongs,
      coverage: { ...table.coverage, discography: discographyCoverage },
    };
  }

  /** Read a record's tracklist again (its details were refreshed) */
  forgetTracklist(releaseId: number): void {
    this.tracklists.delete(releaseId);
  }

  /** Cached Discogs tracklists of owned records, by release ID */
  private async loadTracklists(
    collection: CollectionItem[]
  ): Promise<Map<number, Track[] | undefined>> {
    const now = this.now();
    const ids = [...new Set(collection.map(item => item.release.id))];
    const stale = ids.filter(id => {
      const cached = this.tracklists.get(id);
      return !cached || now - cached.at > TRACKLIST_TTL_MS;
    });
    for (let i = 0; i < stale.length; i += READ_CONCURRENCY) {
      await Promise.all(
        stale.slice(i, i + READ_CONCURRENCY).map(async id => {
          let tracks: Track[] | undefined;
          try {
            const release =
              await this.deps.fileStorage.readJSON<DiscogsRelease>(
                `collections/release-${id}.json`
              );
            tracks = release?.tracklist;
          } catch {
            // Not cached: the record counts as having no tracklist
          }
          this.tracklists.set(id, { tracks, at: now });
        })
      );
    }
    return new Map(ids.map(id => [id, this.tracklists.get(id)?.tracks]));
  }
}
