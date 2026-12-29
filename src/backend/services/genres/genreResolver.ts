import {
  CollectionItem,
  GenreInfo,
  GenreOverride,
} from '../../../shared/types';
import { isVariousCredit } from '../filing/filingRules';
import type { PlayIdentity, PlayIdentityResolver } from '../playIdentity';

/** What a play (or album, or artist) is by play identity; see AGENTS.md */
export type GenreSubject = Pick<
  PlayIdentity,
  'artistKeys' | 'collectionItem'
> & {
  albumKey: string | null;
};

export interface GenreResolver {
  /** The genres a play counts in; null when nothing says */
  of(subject: GenreSubject): GenreInfo | null;
  /** Whether Last.fm tags would tell more about this artist */
  needsTags(artistKey: string): boolean;
}

export interface GenreResolverInputs {
  identity: PlayIdentityResolver;
  collection: CollectionItem[];
  /** Discogs genres of a release; undefined when not fetched */
  genresOfRelease: (releaseId: number) => readonly string[] | undefined;
  /** Genres by an artist's Last.fm tags; undefined when not looked up */
  tagGenresOf: (artistKey: string) => readonly string[] | undefined;
  overrides: GenreOverride[];
}

/** A record tagged with several genres keeps those this much of the artist is */
const BACKING_SHARE = 1 / 3;
/** An artist is a genre when this much of their records is */
const MAIN_SHARE = 1 / 2;
const EPSILON = 1e-9;

/**
 * Decides what genre a play is. Discogs tags generously (a James Blake
 * record is also "Hip Hop"), so a record's genres are checked against the
 * artist's other records:
 *
 * 1. The genres you set for the album, then for the artist.
 * 2. An owned record's Discogs genres: the only one, or, of several, those
 *    the artist's records are at least a third (each release has one vote,
 *    split between its genres, like the Pocket List's hip hop shelf).
 * 3. The artist's own: genres that are half their records you own, else the
 *    biggest; else their Last.fm tags.
 *
 * Plays are resolved by play identity first; this never matches names.
 */
export function createGenreResolver(
  inputs: GenreResolverInputs
): GenreResolver {
  const { identity, collection, genresOfRelease, tagGenresOf } = inputs;

  // An album's by its record too, so every version that plays as the record
  // counts alike. Names that now mean one album or artist: the newest wins.
  const albumOverrides = new Map<string, readonly string[]>();
  const recordOverrides = new Map<string, readonly string[]>();
  const artistOverrides = new Map<string, readonly string[]>();
  for (const { artist, album, genres } of [...inputs.overrides].sort(
    (a, b) => a.setAt - b.setAt
  )) {
    if (album !== undefined) {
      const { albumKey, collectionItem } = identity.album(artist, album);
      albumOverrides.set(albumKey, genres);
      if (collectionItem) {
        recordOverrides.set(identity.recordKey(collectionItem), genres);
      }
      continue;
    }
    const keys = identity.artistKeysOf(artist);
    if (keys.length === 1) artistOverrides.set(keys[0], genres);
  }

  const releaseGenres = (id: number): string[] | undefined => {
    const genres = Array.from(new Set(genresOfRelease(id) ?? []));
    return genres.length > 0 ? genres : undefined;
  };

  // Genres by record (any copy of the album), and each artist's votes
  const byRecord = new Map<string, readonly string[]>();
  const votes = new Map<
    string,
    { releases: number; by: Map<string, number> }
  >();
  const various = new Set(['various', 'various artists']);
  const counted = new Set<number>();
  for (const item of collection) {
    const { id, artist } = item.release;
    const genres = releaseGenres(id);
    if (!genres) continue;
    const recordKey = identity.recordKey(item);
    if (!byRecord.has(recordKey)) byRecord.set(recordKey, genres);
    if (counted.has(id)) continue;
    counted.add(id);
    const artistKeys = identity.recordArtistKeys(item);
    if (isVariousCredit(artist)) {
      for (const key of artistKeys) various.add(key);
      continue;
    }
    for (const key of artistKeys) {
      const tally = votes.get(key) ?? { releases: 0, by: new Map() };
      tally.releases++;
      for (const genre of genres) {
        tally.by.set(genre, (tally.by.get(genre) ?? 0) + 1 / genres.length);
      }
      votes.set(key, tally);
    }
  }

  /** Of this copy, else of another copy of the album */
  const recordGenres = (item: CollectionItem) =>
    releaseGenres(item.release.id) ?? byRecord.get(identity.recordKey(item));

  /** The artist's genres that are at least `share` of their owned records */
  const atLeast = (artistKey: string, share: number): string[] => {
    const tally = votes.get(artistKey);
    if (!tally) return [];
    return Array.from(tally.by)
      .filter(([, count]) => count / tally.releases >= share - EPSILON)
      .map(([genre]) => genre);
  };

  /** Genres the artist backs on a record tagged with several */
  const backedBy = (artistKey: string): readonly string[] => {
    const set = artistOverrides.get(artistKey);
    if (set) return set;
    const own = atLeast(artistKey, BACKING_SHARE);
    return own.length > 0 ? own : (tagGenresOf(artistKey) ?? []);
  };

  const artistCache = new Map<string, GenreInfo | null>();
  const ofArtist = (artistKey: string): GenreInfo | null => {
    const cached = artistCache.get(artistKey);
    if (cached !== undefined) return cached;
    const decide = (): GenreInfo | null => {
      const set = artistOverrides.get(artistKey);
      if (set) return { genres: [...set].sort(), source: 'artist-override' };
      const tally = votes.get(artistKey);
      const tags = tagGenresOf(artistKey) ?? [];
      if (tally && !(needsTags(artistKey) && tags.length > 0)) {
        const main = atLeast(artistKey, MAIN_SHARE);
        const biggest = Math.max(...tally.by.values()) / tally.releases;
        const genres = main.length > 0 ? main : atLeast(artistKey, biggest);
        return { genres: genres.sort(), source: 'artist-records' };
      }
      return tags.length > 0
        ? { genres: [...tags].sort(), source: 'lastfm' }
        : null;
    };
    const info = decide();
    artistCache.set(artistKey, info);
    return info;
  };

  const needsTags = (artistKey: string) =>
    !various.has(artistKey) &&
    !artistOverrides.has(artistKey) &&
    atLeast(artistKey, BACKING_SHARE).length === 0;

  const ofArtists = (artistKeys: readonly string[]): GenreInfo | null => {
    const infos = artistKeys
      .map(ofArtist)
      .filter((info): info is GenreInfo => info !== null);
    if (infos.length === 0) return null;
    return {
      genres: Array.from(new Set(infos.flatMap(info => info.genres))).sort(),
      source: infos[0].source,
    };
  };

  const decide = (subject: GenreSubject): GenreInfo | null => {
    const { artistKeys, albumKey, collectionItem } = subject;
    const album =
      (collectionItem &&
        recordOverrides.get(identity.recordKey(collectionItem))) ??
      (albumKey === null ? undefined : albumOverrides.get(albumKey));
    if (album) return { genres: [...album].sort(), source: 'album-override' };
    if (artistKeys.every(key => artistOverrides.has(key))) {
      return ofArtists(artistKeys);
    }
    const record = collectionItem && recordGenres(collectionItem);
    if (!record) return ofArtists(artistKeys);
    const backing = new Set(artistKeys.flatMap(key => [...backedBy(key)]));
    const backed = record.filter(genre => backing.has(genre));
    return {
      genres: [
        ...(record.length > 1 && backed.length > 0 ? backed : record),
      ].sort(),
      source: 'record',
    };
  };

  const cache = new Map<string, GenreInfo | null>();
  return {
    of: subject => {
      const key = JSON.stringify([
        subject.albumKey,
        subject.collectionItem?.id ?? null,
        subject.artistKeys,
      ]);
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const info = decide(subject);
      cache.set(key, info);
      return info;
    },
    needsTags,
  };
}
