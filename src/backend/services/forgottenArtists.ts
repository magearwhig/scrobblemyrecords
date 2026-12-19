import { CollectionItem, ForgottenArtist } from '../../shared/types';
import { TrackSpellings } from '../../shared/utils/trackNormalization';
import { ListeningEntry } from '../utils/historyPlays';

import { PlayIdentityResolver } from './playIdentity';

const DAY = 24 * 60 * 60;

interface AlbumTally {
  artists: TrackSpellings;
  names: TrackSpellings;
  count: number;
  collectionItem?: CollectionItem;
}

interface TrackTally {
  artists: TrackSpellings;
  album: string | null;
  names: TrackSpellings;
  count: number;
}

interface ArtistTally {
  names: TrackSpellings;
  count: number;
  lastPlayed: number;
  firstPlayed: number;
  days: Set<string>;
  years: Map<number, number>;
  albums: Map<string, AlbumTally>;
  tracks: Map<string, TrackTally>;
  /** Records the artist's plays resolve to, by id */
  owned: Map<number, CollectionItem>;
}

/** A forgotten artist with the spellings it was scrobbled under */
export interface ForgottenArtistRow extends ForgottenArtist {
  /** Every spelling of the artist (play identity aliases), for Hide */
  spellings: string[];
  /** The artist's play identity key, for Hide */
  artistKey: string;
}

/** A row as the API sends it: the spellings stay on the server */
export function withoutSpellings(row: ForgottenArtistRow): ForgottenArtist {
  const artist: ForgottenArtist &
    Partial<Pick<ForgottenArtistRow, 'spellings' | 'artistKey'>> = { ...row };
  delete artist.spellings;
  delete artist.artistKey;
  return artist;
}

export interface ForgottenArtistsOptions {
  dormantDays: number;
  minPlays: number;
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

/** The entry with the most plays; ties go to the first one seen */
export function mostPlayed<T extends { count: number }>(
  items: Iterable<T>,
  accept: (item: T) => boolean = () => true
): T | undefined {
  let best: T | undefined;
  for (const item of items) {
    if (accept(item) && (!best || item.count > best.count)) best = item;
  }
  return best;
}

/**
 * The year with the most plays (the earliest, on a tie), widened to the run
 * of consecutive years around it with at least half as many plays
 */
function peakOf(years: Map<number, number>): {
  year: number;
  from: number;
  to: number;
  plays: number;
} {
  let year = 0;
  let plays = 0;
  for (const [y, count] of years) {
    if (count > plays || (count === plays && y < year)) {
      year = y;
      plays = count;
    }
  }
  const strong = (y: number) => (years.get(y) ?? 0) * 2 >= plays;
  let from = year;
  while (strong(from - 1)) from--;
  let to = year;
  while (strong(to + 1)) to++;
  return { year, from, to, plays };
}

/**
 * Artists with at least `minPlays` scrobbles and none in the last
 * `dormantDays`, most played first. Every play is resolved by play identity
 * first, so aliases and track mappings count the way other pages count them.
 */
export function findForgottenArtists(
  entries: ListeningEntry[],
  identity: PlayIdentityResolver,
  options: ForgottenArtistsOptions
): ForgottenArtistRow[] {
  const { dormantDays, minPlays, now, display } = options;
  const artistName = options.artistName ?? ((key: string) => key);
  const cutoff = now - dormantDays * DAY;
  const artists = new Map<string, ArtistTally>();

  for (const { artist, album, entry } of entries) {
    for (const play of entry.plays) {
      const p = identity.play(artist, album, play.track ?? '');
      // Each artist the play counts for (a split credit or record)
      for (const key of p.artistKeys) {
        let tally = artists.get(key);
        if (!tally) {
          tally = {
            names: new TrackSpellings(),
            count: 0,
            lastPlayed: play.timestamp,
            firstPlayed: play.timestamp,
            days: new Set(),
            years: new Map(),
            albums: new Map(),
            tracks: new Map(),
            owned: new Map(),
          };
          artists.set(key, tally);
        }
        // As scrobbled only when the play counts for that one artist: a split
        // credit can also be another name for one of its artists
        tally.names.add(
          p.artistKeys.length === 1 && key === p.artistKey
            ? p.artist
            : artistName(key)
        );
        tally.count++;
        tally.lastPlayed = Math.max(tally.lastPlayed, play.timestamp);
        tally.firstPlayed = Math.min(tally.firstPlayed, play.timestamp);

        const date = new Date(play.timestamp * 1000);
        const year = date.getFullYear();
        tally.days.add(`${year}-${date.getMonth()}-${date.getDate()}`);
        tally.years.set(year, (tally.years.get(year) ?? 0) + 1);
        if (p.collectionItem)
          tally.owned.set(p.collectionItem.id, p.collectionItem);

        if (p.album !== null && p.albumKey !== null) {
          let albumTally = tally.albums.get(p.albumKey);
          if (!albumTally) {
            albumTally = {
              artists: new TrackSpellings(),
              names: new TrackSpellings(),
              count: 0,
            };
            tally.albums.set(p.albumKey, albumTally);
          }
          albumTally.artists.add(p.artist);
          albumTally.names.add(p.album);
          albumTally.count++;
          albumTally.collectionItem ??= p.collectionItem;
        }

        if (play.track) {
          let trackTally = tally.tracks.get(p.trackKey);
          if (!trackTally) {
            trackTally = {
              artists: new TrackSpellings(),
              album: p.album,
              names: new TrackSpellings(),
              count: 0,
            };
            tally.tracks.set(p.trackKey, trackTally);
          }
          trackTally.artists.add(p.artist);
          trackTally.names.add(p.track);
          trackTally.count++;
        }
      }
    }
  }

  // Rank in a year: one more than the artists with more plays that year
  const rankIn = (year: number, plays: number) => {
    let rank = 1;
    for (const other of artists.values()) {
      if ((other.years.get(year) ?? 0) > plays) rank++;
    }
    return rank;
  };

  const rows: ForgottenArtistRow[] = [];
  for (const [artistKey, tally] of artists) {
    if (tally.count < minPlays || tally.lastPlayed >= cutoff) continue;

    const name = tally.names.best;
    const peak = peakOf(tally.years);
    const topAlbum = mostPlayed(tally.albums.values());
    const topTrack = mostPlayed(tally.tracks.values());
    const ownedPlayed = mostPlayed(
      tally.albums.values(),
      album => album.collectionItem !== undefined
    );
    // Credited to the artist, plus records their plays resolve to (e.g. a
    // collaboration's record), each once
    const ownedById = new Map(
      identity.ownedByArtist(name).map(item => [item.id, item])
    );
    for (const [id, item] of tally.owned) {
      if (!ownedById.has(id)) ownedById.set(id, item);
    }
    const owned = Array.from(ownedById.values());
    const cover = owned.find(item => item.release.cover_image)?.release
      .cover_image;

    let ownedAlbum: ForgottenArtist['ownedAlbum'];
    if (ownedPlayed?.collectionItem) {
      ownedAlbum = {
        artist: display(ownedPlayed.artists.best),
        album: display(ownedPlayed.names.best),
        plays: ownedPlayed.count,
        collectionItem: ownedPlayed.collectionItem,
      };
    } else if (owned.length > 0) {
      ownedAlbum = {
        artist: owned[0].release.artist,
        album: owned[0].release.title,
        plays: 0,
        collectionItem: owned[0],
      };
    }

    rows.push({
      artist: display(name),
      spellings: tally.names.all,
      artistKey,
      allTimePlayCount: tally.count,
      lastPlayed: tally.lastPlayed,
      firstPlayed: tally.firstPlayed,
      daysSincePlay: Math.floor((now - tally.lastPlayed) / DAY),
      listeningDays: tally.days.size,
      yearsPlayed: tally.years.size,
      peak: { ...peak, rank: rankIn(peak.year, peak.plays) },
      ...(topAlbum && {
        topAlbum: {
          artist: display(topAlbum.artists.best),
          album: display(topAlbum.names.best),
          plays: topAlbum.count,
          ...(topAlbum.collectionItem && {
            collectionItem: topAlbum.collectionItem,
          }),
        },
      }),
      ...(topTrack && {
        topTrack: {
          artist: display(topTrack.artists.best),
          album: topTrack.album === null ? null : display(topTrack.album),
          track: display(topTrack.names.best),
          plays: topTrack.count,
        },
      }),
      ...(ownedAlbum && { ownedAlbum }),
      ownedCount: owned.length,
      ...(cover && { ownedCoverUrl: cover }),
    });
  }

  rows.sort(
    (a, b) =>
      b.allTimePlayCount - a.allTimePlayCount ||
      a.artist.localeCompare(b.artist)
  );
  return rows;
}
