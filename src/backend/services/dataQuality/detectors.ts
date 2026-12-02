import { createHash } from 'crypto';

import {
  AlbumHistoryEntry,
  AlbumMapping,
  CollectionItem,
  DataQualityCandidate,
  DataQualityGroup,
  DataQualityIssue,
  DataQualityKind,
  TrackMapping,
} from '../../../shared/types';
import {
  albumNameKey,
  isCollectionLinked,
} from '../../../shared/utils/albumMapping';
import { trackMatchKey } from '../../../shared/utils/trackNormalization';
import { PlayIdentityResolver } from '../playIdentity';

/**
 * Data Quality detectors: names that play identity still counts separately
 * but that a rule says are one artist, album or track. They run on resolved
 * plays, so anything already merged by a mapping or alias is never raised.
 * See .plan/data-quality-plan.md.
 */

/** Bump when a rule changes what it finds or how issues are identified */
export const DETECTOR_VERSION = 1;

/** A scrobbled name a fix has to map, with its plays */
export interface FixSource {
  /** Artists: a spelling. Albums: as looked up (albumSource). Tracks: as scrobbled */
  artist: string;
  /** Albums: the album name as looked up (albumSource) */
  album?: string;
  /** Tracks: the track and album as scrobbled */
  track?: string;
  scrobbledAlbum?: string;
  /** Tracks: the track mapping that already places these plays */
  mapping?: TrackMapping;
  plays: number;
}

/** A candidate with what the server needs to build its fix */
export interface DetectedCandidate extends DataQualityCandidate {
  /** Artist spellings, album names or scrobbled tracks counted as this name */
  sources: FixSource[];
  /** The name a fix maps the others to: as scrobbled (lowercase for artists and albums) */
  rawName: string;
  /** Albums: the album mapping that links this album to a record */
  link?: AlbumMapping;
}

export interface DetectedIssue extends DataQualityIssue {
  candidates: DetectedCandidate[];
}

export interface DetectOptions {
  albumMappings: AlbumMapping[];
  /** Display casing for lowercased history names */
  display: (name: string) => string;
}

/** Plays of each name, named by the most played */
class Counts {
  readonly map = new Map<string, number>();
  add(name: string, n = 1) {
    this.map.set(name, (this.map.get(name) ?? 0) + n);
  }
  get best(): string {
    let best = '';
    let most = 0;
    for (const [name, n] of this.map) {
      if (n > most) {
        best = name;
        most = n;
      }
    }
    return best;
  }
  sorted(): Array<{ name: string; plays: number }> {
    return Array.from(this.map, ([name, plays]) => ({ name, plays })).sort(
      (a, b) => b.plays - a.plays || a.name.localeCompare(b.name)
    );
  }
}

/** Case, accent, "&"/"and" and punctuation-insensitive form, for comparing names */
export function similarityKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** "The Wrens" and "Wrens, The" -> "wrens" */
function withoutThe(name: string): string {
  return name
    .trim()
    .replace(/^the\s+/i, '')
    .replace(/,\s*the$/i, '');
}

const ALBUM_SUFFIX =
  /\s*(?:[-–—:]\s*(?:ep|single)|[([]\s*(?:ep|single)\s*[)\]]|\sep)\s*$/i;

/** A file-name track number: "01 Song", "1. Song", "01 - Song", "1) Song" */
const TRACK_NUMBER = /^\s*\d{1,2}(?:\s*[.)]\s+|\s+-\s+|\s+)(?=\S)/;

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10 };
function romanValue(numeral: string): number {
  let total = 0;
  for (let i = 0; i < numeral.length; i++) {
    const value = ROMAN[numeral[i]];
    const next = ROMAN[numeral[i + 1]] ?? 0;
    total += value < next ? -value : value;
  }
  return total;
}

/** "Pt. II", "Part 2", "pt 2" -> "part 2"; only explicit part numbers */
function normalizePart(name: string): string {
  return name.replace(
    /\b(?:pt|part)\.?\s*([ivx]+|\d+)\b/gi,
    (_m, n: string) =>
      `part ${/\d/.test(n) ? Number(n) : romanValue(n.toLowerCase())}`
  );
}

/** Joins items that share a key; returns the groups of two or more */
function groupsSharingKeys(keysOf: Map<string, Iterable<string>>): string[][] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(x, root);
    return root;
  };
  const byKey = new Map<string, string>();
  for (const [item, keys] of keysOf) {
    if (!parent.has(item)) parent.set(item, item);
    for (const key of keys) {
      const other = byKey.get(key);
      if (other === undefined) byKey.set(key, item);
      else parent.set(find(item), find(other));
    }
  }
  const groups = new Map<string, string[]>();
  for (const item of keysOf.keys()) {
    const root = find(item);
    const group = groups.get(root) ?? [];
    group.push(item);
    groups.set(root, group);
  }
  return Array.from(groups.values()).filter(g => g.length > 1);
}

function issueId(kind: DataQualityKind, sources: string[]): string {
  const names = Array.from(new Set(sources.map(s => s.toLowerCase()))).sort();
  return createHash('sha1')
    .update(`dq${DETECTOR_VERSION}|${kind}|${names.join('\n')}`)
    .digest('hex')
    .slice(0, 16);
}

/** Target first, then most played */
function ordered(
  candidates: DetectedCandidate[],
  targetId: string
): DetectedCandidate[] {
  return [...candidates].sort(
    (a, b) =>
      Number(b.id === targetId) - Number(a.id === targetId) ||
      b.plays - a.plays ||
      a.name.localeCompare(b.name)
  );
}

interface ArtistTally {
  spellings: Counts;
  plays: number;
  /** Albums played, by similarity key */
  albums: Map<string, string>;
}

interface AlbumTally {
  artistKey: string;
  artists: Counts;
  names: Counts;
  sources: Map<string, FixSource>;
  plays: number;
  owners: Map<number, CollectionItem>;
  tracks: Set<string>;
}

interface TrackTally {
  albumKey: string;
  artists: Counts;
  album: string;
  names: Counts;
  sources: Map<string, FixSource>;
  plays: number;
}

const PLURAL = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Every issue the rules find, artists then albums then tracks, most plays
 * first. Each play is resolved by play identity first.
 */
export function detectIssues(
  entries: Iterable<{
    artist: string;
    album: string | null;
    entry: AlbumHistoryEntry;
  }>,
  identity: PlayIdentityResolver,
  options: DetectOptions
): DetectedIssue[] {
  const { display } = options;
  const links = new Map<string, AlbumMapping>();
  for (const m of options.albumMappings) {
    if (isCollectionLinked(m)) {
      links.set(albumNameKey(m.historyArtist, m.historyAlbum), m);
    }
  }

  const artists = new Map<string, ArtistTally>();
  const albums = new Map<string, AlbumTally>();
  const tracks = new Map<string, TrackTally>();

  for (const { artist, album, entry } of entries) {
    for (const play of entry.plays) {
      const p = identity.play(artist, album, play.track ?? '');

      let a = artists.get(p.artistKey);
      if (!a) {
        a = { spellings: new Counts(), plays: 0, albums: new Map() };
        artists.set(p.artistKey, a);
      }
      a.spellings.add(p.artist);
      a.plays++;
      if (p.album !== null && !a.albums.has(similarityKey(p.album))) {
        a.albums.set(similarityKey(p.album), p.album);
      }

      if (p.albumKey === null || p.album === null || !p.albumSource) continue;
      let al = albums.get(p.albumKey);
      if (!al) {
        al = {
          artistKey: p.artistKey,
          artists: new Counts(),
          names: new Counts(),
          sources: new Map(),
          plays: 0,
          owners: new Map(),
          tracks: new Set(),
        };
        albums.set(p.albumKey, al);
      }
      al.artists.add(p.artist);
      al.names.add(p.album);
      al.plays++;
      const src = p.albumSource;
      const pairKey = albumNameKey(src.artist, src.album);
      const pair = al.sources.get(pairKey) ?? {
        artist: src.artist,
        album: src.album,
        plays: 0,
      };
      pair.plays++;
      al.sources.set(pairKey, pair);
      if (p.collectionItem) {
        al.owners.set(p.collectionItem.id, p.collectionItem);
      }

      if (!play.track || album === null) continue;
      al.tracks.add(trackMatchKey(p.track));
      let t = tracks.get(p.trackKey);
      if (!t) {
        t = {
          albumKey: p.albumKey,
          artists: new Counts(),
          album: p.album,
          names: new Counts(),
          sources: new Map(),
          plays: 0,
        };
        tracks.set(p.trackKey, t);
      }
      t.artists.add(p.artist);
      t.names.add(p.track);
      t.plays++;
      const tripleKey = `${albumNameKey(artist, album)}|${play.track.toLowerCase()}`;
      const triple = t.sources.get(tripleKey) ?? {
        artist,
        scrobbledAlbum: album,
        track: play.track,
        ...(p.trackMapping && { mapping: p.trackMapping }),
        plays: 0,
      };
      triple.plays++;
      t.sources.set(tripleKey, triple);
    }
  }

  const issues: DetectedIssue[] = [
    ...artistIssues(artists, identity, display),
    ...albumIssues(albums, links, display),
    ...trackIssues(tracks, display),
  ];
  const groupOrder: DataQualityGroup[] = ['artists', 'albums', 'tracks'];
  return issues.sort(
    (a, b) =>
      groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) ||
      b.plays - a.plays ||
      a.candidates[0].name.localeCompare(b.candidates[0].name)
  );
}

function artistIssues(
  artists: Map<string, ArtistTally>,
  identity: PlayIdentityResolver,
  display: (name: string) => string
): DetectedIssue[] {
  const keysOf = new Map<string, string[]>();
  for (const [artistKey, tally] of artists) {
    const keys: string[] = [];
    for (const spelling of tally.spellings.map.keys()) {
      const key = similarityKey(withoutThe(spelling));
      // "The The" is not "The"
      if (key.length < 2 || key === 'the') continue;
      keys.push(key);
    }
    if (keys.length > 0) keysOf.set(artistKey, keys);
  }

  return groupsSharingKeys(keysOf).map(group => {
    const candidates: DetectedCandidate[] = group.map(artistKey => {
      const tally = artists.get(artistKey)!;
      const best = tally.spellings.best;
      return {
        id: artistKey,
        name: display(best),
        rawName: best,
        plays: tally.plays,
        spellings: tally.spellings
          .sorted()
          .map(s => ({ name: display(s.name), plays: s.plays })),
        canKeep: true,
        sources: tally.spellings
          .sorted()
          .map(s => ({ artist: s.name, plays: s.plays })),
      };
    });

    // Keep the spelling your records credit, then the most played
    const credited = (c: DetectedCandidate) =>
      c.sources.some(s =>
        identity
          .ownedByArtist(s.artist)
          .some(
            item =>
              similarityKey(item.release.artist.replace(/\s*\(\d+\)$/, '')) ===
              similarityKey(s.artist)
          )
      );
    const target = [...candidates].sort(
      (a, b) =>
        Number(credited(b)) - Number(credited(a)) ||
        b.plays - a.plays ||
        a.name.localeCompare(b.name)
    )[0];

    const evidence: string[] = [];
    if (credited(target)) {
      evidence.push(`Your records credit "${target.name}"`);
    }
    const [first, ...rest] = group.map(k => artists.get(k)!.albums);
    const shared = Array.from(first.entries()).filter(([key]) =>
      rest.some(albums => albums.has(key))
    );
    for (const [, album] of shared.slice(0, 2)) {
      evidence.push(`Both have plays of "${display(album)}"`);
    }
    const spellings = candidates.flatMap(c => c.sources.map(s => s.artist));
    evidence.push(
      spellings.some(name => withoutThe(name) !== name.trim())
        ? 'Same name with and without "The"'
        : 'Same name, spelled differently'
    );

    return {
      id: issueId(
        'artist-spelling',
        candidates.flatMap(c => c.sources.map(s => s.artist))
      ),
      kind: 'artist-spelling' as const,
      group: 'artists' as const,
      confidence: 'likely' as const,
      candidates: ordered(candidates, target.id),
      targetId: target.id,
      evidence,
      plays: candidates.reduce((n, c) => n + c.plays, 0),
    };
  });
}

function albumIssues(
  albums: Map<string, AlbumTally>,
  links: Map<string, AlbumMapping>,
  display: (name: string) => string
): DetectedIssue[] {
  const keysOf = new Map<string, string[]>();
  const hasSuffix = new Set<string>();
  for (const [albumKey, tally] of albums) {
    const names = [
      ...tally.names.map.keys(),
      ...Array.from(tally.sources.values(), s => s.album!),
    ];
    const keys = new Set<string>();
    for (const name of names) {
      const stripped = name.replace(ALBUM_SUFFIX, '');
      if (stripped !== name && stripped.trim()) hasSuffix.add(albumKey);
      keys.add(`${tally.artistKey}|${similarityKey(stripped.trim() || name)}`);
    }
    keysOf.set(albumKey, Array.from(keys));
  }

  const issues: DetectedIssue[] = [];
  for (const group of groupsSharingKeys(keysOf)) {
    if (!group.some(key => hasSuffix.has(key))) continue;
    const tallies = group.map(key => albums.get(key)!);

    // Two different records you own are two albums
    const owners = new Set(tallies.flatMap(t => Array.from(t.owners.keys())));
    if (owners.size > 1) continue;
    const linkOf = (t: AlbumTally) =>
      Array.from(t.sources.keys())
        .map(key => links.get(key))
        .find(Boolean);
    const linkedIds = new Set(
      tallies.map(linkOf).flatMap(m => (m ? [m.collectionId] : []))
    );
    if (linkedIds.size > 1) continue;

    const candidates: DetectedCandidate[] = group.map(albumKey => {
      const tally = albums.get(albumKey)!;
      const owned = tally.owners.values().next().value as
        | CollectionItem
        | undefined;
      const link = linkOf(tally);
      const sources = Array.from(tally.sources.values()).sort(
        (a, b) => b.plays - a.plays
      );
      return {
        id: albumKey,
        name: display(tally.names.best),
        rawName: sources[0].album!,
        plays: tally.plays,
        spellings: sources.map(s => ({
          name: display(s.album!),
          plays: s.plays,
        })),
        ...(owned && { ownedTitle: owned.release.title }),
        // A record link, or the record itself, decides the name kept:
        // merging an owned album into another name could lose its plays
        canKeep:
          (linkedIds.size === 0 || link !== undefined) &&
          (owners.size === 0 || owned !== undefined),
        sources,
        ...(link && { link }),
      };
    });

    // Keep the album you own, then the most played, then the name without
    // the suffix
    const target = candidates
      .filter(c => c.canKeep)
      .sort(
        (a, b) =>
          Number(Boolean(b.ownedTitle)) - Number(Boolean(a.ownedTitle)) ||
          b.plays - a.plays ||
          a.name.length - b.name.length ||
          a.name.localeCompare(b.name)
      )[0];

    const evidence: string[] = [];
    const trackSets = tallies.map(t => t.tracks);
    const inCommon = new Set(
      trackSets.flatMap((set, i) =>
        Array.from(set).filter(track =>
          trackSets.some((other, j) => j !== i && other.has(track))
        )
      )
    );
    if (inCommon.size > 0)
      evidence.push(`${PLURAL(inCommon.size, 'track')} in common`);
    evidence.push('Same title with and without "EP" or "Single"');

    const artist = tallies[0].artists.best;
    issues.push({
      id: issueId(
        'album-suffix',
        candidates.flatMap(c => c.sources.map(s => `${s.artist}|${s.album}`))
      ),
      kind: 'album-suffix',
      group: 'albums',
      confidence: 'likely',
      artist: display(artist),
      candidates: ordered(candidates, target.id),
      targetId: target.id,
      evidence,
      plays: candidates.reduce((n, c) => n + c.plays, 0),
    });
  }
  return issues;
}

function trackIssues(
  tracks: Map<string, TrackTally>,
  display: (name: string) => string
): DetectedIssue[] {
  // A track number is only a file-name number on an album where several
  // tracks have one ("01 Hollow Bedroom", "02 Dixie Cups and Jars"), so
  // "99 Problems" stays a title
  const numberedNames = new Map<string, Set<string>>();
  for (const tally of tracks.values()) {
    for (const name of tally.names.map.keys()) {
      if (!TRACK_NUMBER.test(name)) continue;
      const set = numberedNames.get(tally.albumKey) ?? new Set();
      set.add(name.toLowerCase());
      numberedNames.set(tally.albumKey, set);
    }
  }
  const isNumbered = (albumKey: string, name: string) =>
    TRACK_NUMBER.test(name) && (numberedNames.get(albumKey)?.size ?? 0) >= 2;

  const keysOf = new Map<string, string[]>();
  const numbered = new Set<string>();
  const parted = new Set<string>();
  for (const [trackKey, tally] of tracks) {
    const keys = new Set<string>();
    for (const name of tally.names.map.keys()) {
      let base = name;
      if (isNumbered(tally.albumKey, name)) {
        base = name.replace(TRACK_NUMBER, '');
        numbered.add(trackKey);
      }
      const part = normalizePart(base);
      if (part !== base) parted.add(trackKey);
      keys.add(`${tally.albumKey}|${trackMatchKey(part)}`);
    }
    keysOf.set(trackKey, Array.from(keys));
  }

  const issues: DetectedIssue[] = [];
  for (const group of groupsSharingKeys(keysOf)) {
    const kind: DataQualityKind | null = group.some(k => numbered.has(k))
      ? 'track-number'
      : group.some(k => parted.has(k))
        ? 'track-part'
        : null;
    if (!kind) continue;
    const tallies = group.map(k => tracks.get(k)!);
    // One title under two different numbers is two tracks (episodes,
    // "Untitled 1" style rips): only join a number to no number or the same
    const numbers = new Set(
      tallies.flatMap(t =>
        Array.from(t.names.map.keys()).flatMap(name =>
          isNumbered(t.albumKey, name) ? [Number(name.match(/\d+/)![0])] : []
        )
      )
    );
    if (numbers.size > 1) continue;

    const candidates: DetectedCandidate[] = group.map(trackKey => {
      const tally = tracks.get(trackKey)!;
      const sources = Array.from(tally.sources.values()).sort(
        (a, b) => b.plays - a.plays
      );
      return {
        id: trackKey,
        name: tally.names.best,
        rawName: tally.names.best,
        plays: tally.plays,
        spellings: tally.names.sorted(),
        canKeep: true,
        sources,
      };
    });

    // Keep the name without a track number, then the most played
    const target = [...candidates].sort(
      (a, b) =>
        Number(
          numbered.has(a.id) && isNumbered(tracks.get(a.id)!.albumKey, a.name)
        ) -
          Number(
            numbered.has(b.id) && isNumbered(tracks.get(b.id)!.albumKey, b.name)
          ) ||
        b.plays - a.plays ||
        a.name.localeCompare(b.name)
    )[0];

    const evidence: string[] =
      kind === 'track-number'
        ? candidates
            .filter(c => isNumbered(tracks.get(c.id)!.albumKey, c.name))
            .map(c => `"${c.name}" has a track number in front`)
        : ['The same part number, written differently'];

    issues.push({
      id: issueId(
        kind,
        candidates.flatMap(c =>
          c.sources.map(s => `${s.artist}|${s.scrobbledAlbum}|${s.track}`)
        )
      ),
      kind,
      group: 'tracks',
      confidence: 'likely',
      artist: display(tallies[0].artists.best),
      album: display(tallies[0].album),
      candidates: ordered(candidates, target.id),
      targetId: target.id,
      evidence,
      plays: candidates.reduce((n, c) => n + c.plays, 0),
    });
  }
  return issues;
}
