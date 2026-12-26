/**
 * The songs a playlist chooses from: one row per song (one artist's title on
 * any album), with every play of it counted through play identity, and the
 * songs on owned records' tracklists (and an artist's discography) that were
 * never played. See .plan/track-playlists-plan.md.
 */

import {
  CollectionItem,
  PlaylistSong,
  ScrobbleHistoryIndex,
  Track,
} from '../../../shared/types';
import { toDisplayName } from '../../../shared/utils/displayName';
import { isTracklistHeading } from '../../../shared/utils/tracklist';
import {
  trackMatchKey,
  TrackSpellings,
} from '../../../shared/utils/trackNormalization';
import { listeningEntries } from '../../utils/historyPlays';
import { PlayIdentityResolver, songKey } from '../playIdentity';

/** One album of an artist's discography, with its tracks */
export interface DiscographyAlbum {
  title: string;
  year?: number;
  tracks: Array<{ position: string; title: string }>;
}

export interface SongTableInputs {
  index: Pick<ScrobbleHistoryIndex, 'albums' | 'unresolved'>;
  /** Built with the collection, so ownership and split records count */
  identity: PlayIdentityResolver;
  collection: CollectionItem[];
  /** Whose songs; undefined for every artist */
  artists?: string[];
  /** A record's cached Discogs tracklist, if any */
  tracklistOf: (item: CollectionItem) => Track[] | undefined;
  /** Albums of chosen artists that you may not own (MusicBrainz) */
  discography?: Array<{ artist: string; albums: DiscographyAlbum[] }>;
  /** Display name for an artist key; `name` is how it was spelled */
  displayArtist: (artistKey: string, name: string) => string;
}

/** A song and what rules need beyond the row itself */
export interface SongRecord {
  song: PlaylistSong;
  /** Unix seconds of every play */
  timestamps: number[];
  /** For album order: the shown album's year, name and track number */
  order: { year: number; album: string; track: number };
}

export interface SongTable {
  songs: SongRecord[];
  coverage: { ownedRecords: number; ownedWithTracklist: number };
}

interface Appearance {
  album: string | null;
  year?: number;
  position?: string;
  /** Index on the tracklist, for album order */
  track: number;
  item?: CollectionItem;
  plays: number;
  /** A tracklist names the song this way ("Jazz Hands", not "jazz hands") */
  listedTitle?: string;
}

interface SongAcc {
  artistKey: string;
  artists: TrackSpellings;
  /** The artist as a record or discography spells it ("Aesop Rock") */
  listedArtist?: string;
  titles: TrackSpellings;
  timestamps: number[];
  lastPlayed: number | null;
  /** By album key, or album name for discography albums */
  appearances: Map<string, Appearance>;
  foundIn: Set<'owned' | 'played' | 'discography'>;
}

const FOUND_ORDER = ['owned', 'played', 'discography'] as const;

/** Track titles of a tracklist: headings skipped, a track of parts by its own title */
function listedTracks(
  tracklist: Track[] | undefined
): Array<{ position: string; title: string; artist?: string }> {
  return (tracklist ?? []).filter(
    track => !isTracklistHeading(track) && Boolean(track.title)
  );
}

/** Discogs track artists: "Aesop Rock*" / "Aesop Rock (2)" */
const plainTrackArtist = (name: string) =>
  name
    .replace(/\*$/, '')
    .replace(/\s+\(\d+\)$/, '')
    .trim();

export function buildSongTable(inputs: SongTableInputs): SongTable {
  const { identity, collection } = inputs;
  // An artist's key without Discogs numbers, so "Atmosphere (2)" on a
  // record is the Atmosphere of the plays
  const keyCache = new Map<string, string>();
  const artistKeyOf = (name: string) => {
    let key = keyCache.get(name);
    if (key === undefined) {
      key = identity.play(plainTrackArtist(name), null, '').artistKey;
      keyCache.set(name, key);
    }
    return key;
  };
  const keysOf = (keys: readonly string[]) => keys.map(artistKeyOf);
  // A chosen name that is another name of one artist (a pseudonym) is that
  // artist; a collaboration's credit stays its own
  const chosenKeyOf = (name: string) => {
    const keys = identity.artistKeysOf(plainTrackArtist(name));
    return keys.length === 1 ? artistKeyOf(keys[0]) : artistKeyOf(name);
  };
  const wanted = inputs.artists
    ? new Set(inputs.artists.map(chosenKeyOf))
    : undefined;
  const isWanted = (key: string) => !wanted || wanted.has(key);
  // A song credited to several chosen artists is listed once, under the
  // first of its credits
  const primary = (keys: readonly string[]) => keysOf(keys).find(isWanted);

  // An owned record is one appearance, whichever album name its plays used
  const appearanceKey = (
    item: CollectionItem | undefined,
    albumKey: string | null
  ) =>
    item
      ? `record\u0000${identity.recordKey(item)}`
      : (albumKey ?? '\u0000no album');

  const songs = new Map<string, SongAcc>();
  // Songs by album and title, so a discography album credited to two chosen
  // artists adds to the song already listed under the first
  const byAlbumTrack = new Map<string, SongAcc>();
  const albumTrackKey = (album: string, title: string) =>
    `${trackMatchKey(album)}|${trackMatchKey(title)}`;
  const songFor = (artistKey: string, title: string): SongAcc => {
    const key = songKey(artistKey, title);
    let acc = songs.get(key);
    if (!acc) {
      acc = {
        artistKey,
        artists: new TrackSpellings(),
        titles: new TrackSpellings(),
        timestamps: [],
        lastPlayed: null,
        appearances: new Map(),
        foundIn: new Set(),
      };
      songs.set(key, acc);
    }
    return acc;
  };
  const appear = (
    acc: SongAcc,
    key: string,
    fields: Omit<Appearance, 'plays' | 'track'> & { track?: number }
  ): Appearance => {
    if (fields.album !== null) {
      const titleKey = albumTrackKey(fields.album, fields.listedTitle ?? '');
      if (fields.listedTitle !== undefined && !byAlbumTrack.has(titleKey)) {
        byAlbumTrack.set(titleKey, acc);
      }
    }
    let appearance = acc.appearances.get(key);
    if (!appearance) {
      appearance = { plays: 0, track: Number.MAX_SAFE_INTEGER, ...fields };
      acc.appearances.set(key, appearance);
    } else {
      // A tracklist knows more than a play: its position, year and title
      if (fields.position !== undefined && appearance.position === undefined) {
        appearance.position = fields.position;
        appearance.track = fields.track ?? appearance.track;
      }
      // ...and the album's own name
      if (fields.listedTitle !== undefined) appearance.album = fields.album;
      appearance.year ??= fields.year;
      appearance.item ??= fields.item;
      appearance.listedTitle ??= fields.listedTitle;
    }
    return appearance;
  };

  // 1. Plays, resolved before filtering (AGENTS.md)
  const mayCredit = wanted
    ? [...wanted].map(key => identity.mayCredit(key))
    : undefined;
  for (const { artist, album, entry } of listeningEntries(inputs.index)) {
    if (mayCredit && !mayCredit.some(may => may(artist, album))) continue;
    for (const play of entry.plays) {
      if (!play.track) continue;
      const p = identity.play(artist, album, play.track);
      const key = primary(p.artistKeys);
      if (key === undefined) continue;
      const acc = songFor(key, p.track);
      acc.titles.add(p.track);
      acc.artists.add(p.artistKeys.length === 1 ? p.artist : key);
      acc.timestamps.push(play.timestamp);
      if (acc.lastPlayed === null || play.timestamp > acc.lastPlayed) {
        acc.lastPlayed = play.timestamp;
      }
      acc.foundIn.add('played');
      if (
        p.album !== null &&
        !byAlbumTrack.has(albumTrackKey(p.album, p.track))
      ) {
        byAlbumTrack.set(albumTrackKey(p.album, p.track), acc);
      }
      const appearance = appear(
        acc,
        appearanceKey(p.collectionItem, p.albumKey),
        {
          album: p.album,
          item: p.collectionItem,
          year: p.collectionItem?.release.year || undefined,
        }
      );
      appearance.plays++;
    }
  }

  // 2. Owned records' tracklists: the chosen artists' records, and their
  // tracks on other records (compilations) by track artist
  let ownedRecords = 0;
  let ownedWithTracklist = 0;
  const seenRecords = new Set<number>();
  for (const item of collection) {
    if (seenRecords.has(item.id)) continue;
    seenRecords.add(item.id);
    const record = identity.album(item.release.artist, item.release.title);
    const recordArtist = primary(record.artistKeys);
    const recordName = plainTrackArtist(item.release.artist).toLowerCase();
    const tracklist = listedTracks(inputs.tracklistOf(item));
    // Track mappings saved for this record rename its listed tracks the way
    // they rename plays
    const renamed = new Map(
      identity
        .trackMappingsFor(item.release.artist, item.release.title)
        .map(m => [trackMatchKey(m.historyTrack), m.cacheTrack] as const)
    );
    if (recordArtist !== undefined) {
      ownedRecords++;
      if (tracklist.length > 0) ownedWithTracklist++;
    }
    tracklist.forEach((track, i) => {
      // A track credited to its own artist is theirs (a compilation, the
      // other side of a split), unless it's the record's artist featuring
      // someone ("Aesop Rock feat. El-P")
      const credited = track.artist
        ? primary(identity.artistKeysOf(plainTrackArtist(track.artist)))
        : undefined;
      const featuring =
        track.artist !== undefined &&
        record.artistKeys.length === 1 &&
        track.artist.toLowerCase().includes(recordName);
      const key = track.artist && !featuring ? credited : recordArtist;
      if (key === undefined) return;
      const title = renamed.get(trackMatchKey(track.title)) ?? track.title;
      const acc = songFor(key, title);
      acc.titles.add(title);
      const listed =
        track.artist && !featuring
          ? plainTrackArtist(track.artist)
          : record.artistKeys.length === 1
            ? plainTrackArtist(item.release.artist)
            : undefined;
      acc.artists.add(listed ?? key);
      acc.listedArtist ??= listed;
      acc.foundIn.add('owned');
      appear(
        acc,
        appearanceKey(record.collectionItem ?? item, record.albumKey),
        {
          album: record.album,
          year: item.release.year || undefined,
          position: track.position,
          track: i,
          item: record.collectionItem ?? item,
          listedTitle: track.title,
        }
      );
    });
  }

  // 3. Discography albums of the chosen artists
  for (const { artist, albums } of inputs.discography ?? []) {
    const key = artistKeyOf(artist);
    if (!isWanted(key)) continue;
    for (const album of albums) {
      const found = identity.album(artist, album.title);
      album.tracks.forEach((track, i) => {
        if (!track.title) return;
        const shared = byAlbumTrack.get(
          albumTrackKey(album.title, track.title)
        );
        const acc =
          shared && shared.artistKey !== key && isWanted(shared.artistKey)
            ? shared
            : songFor(key, track.title);
        acc.titles.add(track.title);
        acc.artists.add(artist);
        acc.listedArtist ??= artist;
        acc.foundIn.add('discography');
        // An album you own is that record's appearance
        appear(acc, appearanceKey(found.collectionItem, found.albumKey), {
          album: album.title,
          year: album.year,
          position: track.position,
          track: i,
          item: found.collectionItem,
          listedTitle: track.title,
        });
      });
    }
  }

  return {
    songs: [...songs.entries()].map(([key, acc]) => toRecord(key, acc, inputs)),
    coverage: { ownedRecords, ownedWithTracklist },
  };
}

/** The album a song is shown on: owned first, then most played, then earliest */
function shownAppearance(acc: SongAcc): Appearance {
  const all = [...acc.appearances.values()];
  return all.reduce((best, a) => {
    const rank = (x: Appearance) => [
      x.item ? 0 : 1,
      x.album === null ? 1 : 0,
      -x.plays,
      x.year ?? 9999,
    ];
    const [ra, rb] = [rank(a), rank(best)];
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) return ra[i] < rb[i] ? a : best;
    }
    return best;
  });
}

function toRecord(
  key: string,
  acc: SongAcc,
  inputs: SongTableInputs
): SongRecord {
  const shown = shownAppearance(acc);
  const listed = [...acc.appearances.values()].find(a => a.listedTitle);
  const owned = [...acc.appearances.values()].find(a => a.item);
  const albums = [
    ...new Set(
      [...acc.appearances.values()]
        .map(a => a.album)
        .filter((album): album is string => album !== null)
        .map(toDisplayName)
    ),
  ];
  const song: PlaylistSong = {
    songKey: key,
    artist: inputs.displayArtist(
      acc.artistKey,
      acc.listedArtist ?? acc.artists.best
    ),
    // A tracklist spells it properly; plays are often lower case
    title:
      shown.listedTitle ??
      listed?.listedTitle ??
      toDisplayName(acc.titles.best),
    album: shown.album === null ? null : toDisplayName(shown.album),
    ...(shown.year !== undefined && { year: shown.year }),
    ...(shown.position !== undefined && { position: shown.position }),
    ...(shown.item && { collectionItemId: shown.item.id }),
    ...(shown.item?.release.cover_image && {
      coverUrl: shown.item.release.cover_image,
    }),
    plays: acc.timestamps.length,
    lastPlayed: acc.lastPlayed,
    owned: owned !== undefined,
    foundIn: FOUND_ORDER.filter(source => acc.foundIn.has(source)),
    albums,
  };
  return {
    song,
    timestamps: acc.timestamps,
    order: {
      year: shown.year ?? 9999,
      album: (shown.album ?? '￿').toLowerCase(),
      track: shown.track,
    },
  };
}
