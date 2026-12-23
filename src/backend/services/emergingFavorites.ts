import {
  CollectionItem,
  EmergingFavorite,
  EmergingFavoriteKind,
} from '../../shared/types';
import { TrackSpellings } from '../../shared/utils/trackNormalization';
import { ListeningEntry } from '../utils/historyPlays';

import { mostPlayed } from './forgottenArtists';
import { PlayIdentityResolver } from './playIdentity';

const DAY = 24 * 60 * 60;
const WEEK = 7 * DAY;

/** Rising: at least this many times as many scrobbles now as ever before */
export const RISING_RATIO = 3;

/** The fewest scrobbles in the window to be listed */
export const EMERGING_MIN_PLAYS: Record<EmergingFavoriteKind, number> = {
  artists: 10,
  albums: 10,
  tracks: 5,
};

/** Each list is cut to this many rows, most played first */
export const EMERGING_LIST_LIMIT = 100;

/** An album or track inside an artist or album, counted in the window */
interface Part {
  artists: TrackSpellings;
  names: TrackSpellings;
  album: string | null;
  count: number;
  collectionItem?: CollectionItem;
}

interface Tally {
  artistKey: string;
  /** Albums and tracks: every artist they count for (PlayIdentity.artistKeys) */
  artistKeys: readonly string[];
  artists: TrackSpellings;
  /** Albums: the album's spellings. Tracks: the track's */
  names: TrackSpellings;
  /** Tracks: the album the track is on */
  album: string | null;
  /** Scrobbles in the window */
  count: number;
  before: number;
  first: number;
  last: number;
  days: Set<string>;
  weeks: number[];
  /** Records the scrobbles resolve to, by id, with plays (any time) */
  owned: Map<number, { item: CollectionItem; plays: number }>;
  /** In the window: albums (artists) */
  albums: Map<string, Part>;
  /** In the window: tracks (artists and albums) */
  tracks: Map<string, Part>;
}

/** A row with what the server needs to hide it; not sent to the browser */
export interface EmergingFavoriteRow extends EmergingFavorite {
  artistKey: string;
  /** Every spelling of the artist, for Hide */
  spellings: string[];
  /** Albums: the album's play identity key, for hidden albums */
  albumKey?: string;
}

export interface EmergingFavoritesRows {
  artists: { new: EmergingFavoriteRow[]; rising: EmergingFavoriteRow[] };
  albums: { new: EmergingFavoriteRow[]; rising: EmergingFavoriteRow[] };
  tracks: { new: EmergingFavoriteRow[]; rising: EmergingFavoriteRow[] };
}

/** A row as the API sends it */
export function withoutHideKeys(row: EmergingFavoriteRow): EmergingFavorite {
  const shown: EmergingFavorite &
    Partial<Pick<EmergingFavoriteRow, 'artistKey' | 'spellings' | 'albumKey'>> =
    { ...row };
  delete shown.artistKey;
  delete shown.spellings;
  delete shown.albumKey;
  return shown;
}

export interface EmergingFavoritesOptions {
  windowDays: number;
  minPlays: Record<EmergingFavoriteKind, number>;
  /** Unix seconds */
  now: number;
  /** Display casing for lowercased history names */
  display: (name: string) => string;
  /**
   * The name of an artist a split credit counts for (an artist key, see
   * PlayIdentity.artistKeys); the key itself when not given
   */
  artistName?: (artistKey: string) => string;
}

function newTally(
  artistKey: string,
  artistKeys: readonly string[],
  timestamp: number,
  weeks: number
): Tally {
  return {
    artistKey,
    artistKeys,
    artists: new TrackSpellings(),
    names: new TrackSpellings(),
    album: null,
    count: 0,
    before: 0,
    first: timestamp,
    last: timestamp,
    days: new Set(),
    weeks: new Array<number>(weeks).fill(0),
    owned: new Map(),
    albums: new Map(),
    tracks: new Map(),
  };
}

function addPart(
  parts: Map<string, Part>,
  key: string,
  artist: string,
  name: string,
  album: string | null,
  collectionItem: CollectionItem | undefined
) {
  let part = parts.get(key);
  if (!part) {
    part = {
      artists: new TrackSpellings(),
      names: new TrackSpellings(),
      album,
      count: 0,
    };
    parts.set(key, part);
  }
  part.artists.add(artist);
  part.names.add(name);
  part.count++;
  part.collectionItem ??= collectionItem;
}

/**
 * Artists, albums and tracks first scrobbled in the last `windowDays` with
 * enough scrobbles (New), or scrobbled at least RISING_RATIO times as much
 * in the window as in all the years before it (Rising). Every play is
 * resolved by play identity first, so aliases and mappings count the way
 * other pages count them.
 */
export function findEmergingFavorites(
  entries: ListeningEntry[],
  identity: PlayIdentityResolver,
  options: EmergingFavoritesOptions
): EmergingFavoritesRows {
  const { windowDays, minPlays, now, display } = options;
  const artistName = options.artistName ?? ((key: string) => key);
  const cutoff = now - windowDays * DAY;
  const weekCount = Math.max(1, Math.ceil(windowDays / 7));
  const tallies: Record<EmergingFavoriteKind, Map<string, Tally>> = {
    artists: new Map(),
    albums: new Map(),
    tracks: new Map(),
  };

  for (const { artist, album, entry } of entries) {
    for (const play of entry.plays) {
      const p = identity.play(artist, album, play.track ?? '');
      const ts = play.timestamp;
      const inWindow = ts >= cutoff;
      const date = new Date(ts * 1000);
      const day = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      // Clamped: a play on the window's first second (or a clock ahead of
      // the server's) still lands in a week
      const week = Math.min(
        weekCount - 1,
        Math.max(0, weekCount - 1 - Math.floor((now - ts) / WEEK))
      );

      const count = (
        kind: EmergingFavoriteKind,
        key: string | null,
        name: string | null,
        // An artist row: that artist and their name; else the play's
        credited?: { key: string; name: string }
      ): Tally | undefined => {
        if (key === null || name === null) return undefined;
        let tally = tallies[kind].get(key);
        if (!tally) {
          tally = credited
            ? newTally(credited.key, [credited.key], ts, weekCount)
            : newTally(p.artistKey, p.artistKeys, ts, weekCount);
          tallies[kind].set(key, tally);
        }
        tally.artists.add(credited?.name ?? p.artist);
        tally.names.add(name);
        tally.first = Math.min(tally.first, ts);
        tally.last = Math.max(tally.last, ts);
        if (p.collectionItem) {
          const owned = tally.owned.get(p.collectionItem.id);
          if (owned) owned.plays++;
          else
            tally.owned.set(p.collectionItem.id, {
              item: p.collectionItem,
              plays: 1,
            });
        }
        if (!inWindow) {
          tally.before++;
          return undefined;
        }
        tally.count++;
        tally.days.add(day);
        tally.weeks[week]++;
        return tally;
      };

      // Each artist the play counts for (a split credit or record)
      const artistTallies = p.artistKeys.map(key => {
        // As scrobbled only when the play counts for that one artist: a
        // split credit can also be another name for one of its artists
        const name =
          p.artistKeys.length === 1 && key === p.artistKey
            ? p.artist
            : artistName(key);
        return count('artists', key, name, { key, name });
      });
      const albumTally = count('albums', p.albumKey, p.album);
      const trackTally = count(
        'tracks',
        play.track ? p.trackKey : null,
        play.track ? p.track : null
      );
      if (trackTally) trackTally.album = p.album;

      for (const artistTally of artistTallies) {
        if (artistTally && p.album !== null && p.albumKey !== null) {
          addPart(
            artistTally.albums,
            p.albumKey,
            p.artist,
            p.album,
            null,
            p.collectionItem
          );
        }
      }
      if (play.track) {
        for (const tally of [...artistTallies, albumTally]) {
          if (tally)
            addPart(
              tally.tracks,
              p.trackKey,
              p.artist,
              p.track,
              p.album,
              p.collectionItem
            );
        }
      }
    }
  }

  const artistFirst = (artistKey: string) =>
    tallies.artists.get(artistKey)?.first ?? 0;

  /** The record scrobbled most, if any */
  const mostPlayedRecord = (tally: Tally) =>
    mostPlayed(
      Array.from(tally.owned.values()).map(o => ({ ...o, count: o.plays }))
    )?.item;

  const topTrackOf = (tally: Tally): EmergingFavorite['topTrack'] => {
    const top = mostPlayed(tally.tracks.values());
    return (
      top && {
        artist: display(top.artists.best),
        album: top.album === null ? null : display(top.album),
        track: display(top.names.best),
        plays: top.count,
      }
    );
  };

  const rowOf = (
    kind: EmergingFavoriteKind,
    key: string,
    tally: Tally
  ): EmergingFavoriteRow => {
    const artist = display(tally.artists.best);
    const row: EmergingFavoriteRow = {
      artist,
      artistKey: tally.artistKey,
      spellings: tally.artists.all,
      plays: tally.count,
      playsBefore: tally.before,
      firstPlayed: tally.first,
      lastPlayed: tally.last,
      listeningDays: tally.days.size,
      weeks: tally.weeks,
    };

    if (kind === 'artists') {
      const topAlbum = mostPlayed(tally.albums.values());
      if (topAlbum) {
        row.topAlbum = {
          artist: display(topAlbum.artists.best),
          album: display(topAlbum.names.best),
          plays: topAlbum.count,
        };
      }
      const topTrack = topTrackOf(tally);
      if (topTrack) row.topTrack = topTrack;
      // Credited to the artist, plus records their plays resolve to
      const owned = new Map(
        identity.ownedByArtist(tally.artists.best).map(item => [item.id, item])
      );
      for (const [id, { item }] of tally.owned) {
        if (!owned.has(id)) owned.set(id, item);
      }
      const record = mostPlayedRecord(tally) ?? owned.values().next().value;
      if (record) row.ownedRecord = record;
      row.ownedCount = owned.size;
      return row;
    }

    // Known when any artist it counts for was played before the window
    row.knownArtist = tally.artistKeys.some(key => artistFirst(key) < cutoff);
    const record = mostPlayedRecord(tally);
    if (record) row.ownedRecord = record;
    if (kind === 'albums') {
      row.album = display(tally.names.best);
      row.albumKey = key;
      const topTrack = topTrackOf(tally);
      if (topTrack) row.topTrack = topTrack;
    } else {
      row.album = tally.album === null ? null : display(tally.album);
      row.track = display(tally.names.best);
    }
    return row;
  };

  const listsOf = (kind: EmergingFavoriteKind) => {
    const lists: { new: EmergingFavoriteRow[]; rising: EmergingFavoriteRow[] } =
      { new: [], rising: [] };
    for (const [key, tally] of tallies[kind]) {
      if (tally.count < minPlays[kind]) continue;
      if (tally.first >= cutoff) lists.new.push(rowOf(kind, key, tally));
      else if (tally.count >= RISING_RATIO * tally.before)
        lists.rising.push(rowOf(kind, key, tally));
    }
    const byPlays = (a: EmergingFavoriteRow, b: EmergingFavoriteRow) =>
      b.plays - a.plays ||
      a.artist.localeCompare(b.artist) ||
      (a.album ?? '').localeCompare(b.album ?? '') ||
      (a.track ?? '').localeCompare(b.track ?? '');
    lists.new.sort(byPlays);
    lists.rising.sort(byPlays);
    return lists;
  };

  return {
    artists: listsOf('artists'),
    albums: listsOf('albums'),
    tracks: listsOf('tracks'),
  };
}
