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
  stripDiscogsSuffix,
} from '../../../shared/utils/albumMapping';
import { trackMatchKey } from '../../../shared/utils/trackNormalization';
import { PlayIdentityResolver } from '../playIdentity';

/**
 * Data Quality detectors: names that play identity still counts separately
 * but that a rule says are one artist, album or track. They run on resolved
 * plays, so anything already merged by a mapping or alias is never raised.
 * See .plan/done/data-quality-plan.md.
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
  /**
   * Near matches: what was played under this name (an artist's albums, an
   * album's tracks), for the Ollama judge
   */
  sample?: string[];
}

export interface DetectedIssue extends Omit<DataQualityIssue, 'revision'> {
  /** Set by the service once the issue is complete */
  revision?: string;
  candidates: DetectedCandidate[];
  /** Mappings group: the mappings that repair it, saved over the old ones */
  repair?: {
    summary: string;
    albumMappings: Array<Omit<AlbumMapping, 'createdAt'>>;
    removeAlbumMappings?: Array<Omit<AlbumMapping, 'createdAt'>>;
  };
}

export interface DetectOptions {
  albumMappings: AlbumMapping[];
  /** Owned records, for records no play counts for */
  collection?: CollectionItem[];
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

/**
 * Words that mark an edition of an album rather than a different album, e.g.
 * "(Deluxe Edition)", "[+Digital Booklet]", "(U.S. Version)" or a store
 * exclusive. "Version" alone isn't one ("(Spanish Version)" is sung in
 * Spanish); it needs another word ("(Deluxe Version)"). A tag
 * with a recording word ("(Live Version)", "[Demos]", "(Extended Mix)",
 * "(Taylor's Version)") is a different album.
 */
const EDITION_WORDS =
  /(remaster|deluxe|edition|anniversary|expanded|bonus|reissue|explicit|clean|special|collector|legacy|vinyl|digital booklet|ltd\.?|limited|exclusive|\bu\.?s\.?(?=\s+version)|\bu\.?k\.?(?=\s+version)|\bjapan(?:ese)?\b|international)/i;
const RECORDING_WORDS =
  /\b(live|demos?|acoustic|instrumentals?|remix(es|ed)?|reworks?|reworked|mix(es)?|dub|karaoke|sessions?|unplugged|stripped|rarities|re-?recorded)\b|\w's version/i;
const isEditionTag = (tag: string) =>
  EDITION_WORDS.test(tag) && !RECORDING_WORDS.test(tag);

/** "Old [Explicit] [+Digital Booklet]", "Tallulah - 2012 Remaster" -> the title alone */
export function withoutEditionTags(album: string): string {
  return album
    .replace(/\s*\[([^\]]*)\]/g, (match, inner: string) =>
      isEditionTag(inner) ? '' : match
    )
    .replace(/\s*\(([^)]*)\)/g, (match, inner: string) =>
      isEditionTag(inner) ? '' : match
    )
    .replace(/\s+[-–:]\s+[^-–:]*$/, match => (isEditionTag(match) ? '' : match))
    .trim();
}

/** Why two titles look like one album, from their names */
function titleReason(names: string[]): string[] {
  const reasons: string[] = [];
  const tag = names
    .map(name => {
      const plain = withoutEditionTags(name);
      return plain !== name && name.startsWith(plain)
        ? name.slice(plain.length).trim()
        : '';
    })
    .find(Boolean);
  if (tag) reasons.push(`Same title apart from "${tag}"`);
  else if (names.some(name => withoutEditionTags(name) !== name)) {
    reasons.push('Same title with and without edition words');
  }
  if (names.some(name => withoutAlbumSuffix(name) !== name)) {
    reasons.push('Same title with and without "EP" or "Single"');
  }
  return reasons;
}

/** "Dilaudid - EP" -> "Dilaudid"; the name itself when nothing is left */
function withoutAlbumSuffix(name: string): string {
  return name.replace(ALBUM_SUFFIX, '').trim() || name;
}

/** An album title without edition tags or "EP", for comparing */
function titleKey(name: string): string {
  return similarityKey(withoutAlbumSuffix(withoutEditionTags(name) || name));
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
  /** Tracks played (trackMatchKey) */
  tracks: Set<string>;
  /** Plays of each album name, for the judge's sample */
  albumPlays: Counts;
}

interface AlbumTally {
  artistKey: string;
  artists: Counts;
  names: Counts;
  sources: Map<string, FixSource>;
  plays: number;
  owners: Map<number, CollectionItem>;
  tracks: Set<string>;
  /** Plays of each track name, for the judge's sample */
  trackPlays: Counts;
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
        a = {
          spellings: new Counts(),
          plays: 0,
          albums: new Map(),
          tracks: new Set(),
          albumPlays: new Counts(),
        };
        artists.set(p.artistKey, a);
      }
      a.spellings.add(p.artist);
      a.plays++;
      if (p.album !== null && !a.albums.has(similarityKey(p.album))) {
        a.albums.set(similarityKey(p.album), p.album);
      }

      if (p.album !== null) a.albumPlays.add(p.album);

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
          trackPlays: new Counts(),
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
      al.trackPlays.add(p.track);
      a.tracks.add(trackMatchKey(p.track));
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

  const ownership = ownershipIssues(
    albums,
    links,
    identity,
    options.collection ?? [],
    display
  );
  // An ownership fix links every one of those albums to the record, which
  // also counts them as one
  const claimed = new Set(ownership.flatMap(i => i.candidates.map(c => c.id)));
  const likely: DetectedIssue[] = [
    ...artistIssues(artists, identity, display),
    ...albumIssues(albums, links, identity, display).filter(
      i => !i.candidates.every(c => claimed.has(c.id))
    ),
    ...trackIssues(tracks, display),
  ];
  // Near matches leave out names a rule already pairs
  const pairedBy = new Map<string, string>();
  for (const issue of [...likely, ...ownership]) {
    for (const c of issue.candidates) pairedBy.set(c.id, issue.id);
  }
  const paired = (a: string, b: string) =>
    pairedBy.has(a) && pairedBy.get(a) === pairedBy.get(b);
  const issues: DetectedIssue[] = [
    ...likely,
    ...artistNearIssues(artists, display, paired),
    ...albumNearIssues(albums, links, identity, display, paired),
    ...trackNearIssues(tracks, paired),
    ...ownership,
    ...mappingIssues(
      options.albumMappings,
      options.collection ?? [],
      identity,
      albums,
      display
    ),
  ];
  const groupOrder: DataQualityGroup[] = [
    'artists',
    'albums',
    'tracks',
    'ownership',
    'mappings',
  ];
  return issues.sort(
    (a, b) =>
      groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) ||
      Number(a.confidence === 'possible') -
        Number(b.confidence === 'possible') ||
      b.plays - a.plays ||
      label(a).localeCompare(label(b))
  );
}

/** What an issue is about, for sorting: its first name, or its mapping */
const label = (issue: DetectedIssue) =>
  issue.candidates[0]?.name ?? issue.mapping?.from ?? '';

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
  identity: PlayIdentityResolver,
  display: (name: string) => string
): DetectedIssue[] {
  const keysOf = new Map<string, string[]>();
  const hasSuffix = new Set<string>();
  const hasEdition = new Set<string>();
  for (const [albumKey, tally] of albums) {
    const names = [
      ...tally.names.map.keys(),
      ...Array.from(tally.sources.values(), s => s.album!),
    ];
    const keys = new Set<string>();
    for (const name of names) {
      const plain = withoutEditionTags(name) || name;
      if (plain !== name) hasEdition.add(albumKey);
      const stripped = plain.replace(ALBUM_SUFFIX, '').trim();
      if (stripped !== plain && stripped) hasSuffix.add(albumKey);
      keys.add(`${tally.artistKey}|${similarityKey(stripped || plain)}`);
    }
    keysOf.set(albumKey, Array.from(keys));
  }

  const issues: DetectedIssue[] = [];
  for (const group of groupsSharingKeys(keysOf)) {
    const edition = group.some(key => hasEdition.has(key));
    if (!edition && !group.some(key => hasSuffix.has(key))) continue;
    const built = albumCandidates(group, albums, links, identity, display);
    if (!built) continue;
    const { candidates, target, tallies } = built;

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
    evidence.push(
      ...titleReason(candidates.flatMap(c => c.spellings.map(s => s.name)))
    );

    const kind: DataQualityKind = edition ? 'album-edition' : 'album-suffix';
    const artist = tallies[0].artists.best;
    issues.push({
      id: issueId(
        kind,
        candidates.flatMap(c => c.sources.map(s => `${s.artist}|${s.album}`))
      ),
      kind,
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

/**
 * Records no play counts for (no play resolves to them or another copy),
 * with the albums by the same artist whose title is the record's apart from
 * edition tags or "EP": linking those albums to the record counts their
 * plays for it. An album two such records could claim, or one linked to a
 * record already, is left alone.
 */
function ownershipIssues(
  albums: Map<string, AlbumTally>,
  links: Map<string, AlbumMapping>,
  identity: PlayIdentityResolver,
  collection: CollectionItem[],
  display: (name: string) => string
): DetectedIssue[] {
  const played = new Set<string>();
  for (const tally of albums.values()) {
    for (const item of tally.owners.values()) {
      played.add(identity.recordKey(item));
    }
  }
  const unplayed = new Map<number, CollectionItem>();
  for (const item of collection) {
    if (!played.has(identity.recordKey(item))) unplayed.set(item.id, item);
  }
  if (unplayed.size === 0) return [];

  const ownedBy = new Map<string, CollectionItem[]>();
  const claims = new Map<string, CollectionItem[]>();
  for (const [albumKey, tally] of albums) {
    if (tally.owners.size > 0) continue;
    if (Array.from(tally.sources.keys()).some(key => links.has(key))) continue;
    let records = ownedBy.get(tally.artistKey);
    if (!records) {
      records = identity
        .ownedByArtist(tally.artists.best)
        .filter(item => unplayed.has(item.id));
      ownedBy.set(tally.artistKey, records);
    }
    if (records.length === 0) continue;
    const keys = new Set(
      [
        ...tally.names.map.keys(),
        ...Array.from(tally.sources.values(), s => s.album!),
      ].map(titleKey)
    );
    const matching = records.filter(item =>
      keys.has(titleKey(item.release.title))
    );
    if (new Set(matching.map(identity.recordKey)).size === 1) {
      claims.set(albumKey, matching);
    }
  }

  const byRecord = new Map<
    string,
    { item: CollectionItem; albums: string[] }
  >();
  for (const [albumKey, [item]] of claims) {
    const key = identity.recordKey(item);
    const entry = byRecord.get(key) ?? { item, albums: [] };
    entry.albums.push(albumKey);
    byRecord.set(key, entry);
  }

  return Array.from(byRecord.values(), ({ item, albums: keys }) => {
    const title = item.release.title;
    const record: DetectedCandidate = {
      id: `record:${item.id}`,
      name: title,
      rawName: title,
      plays: 0,
      spellings: [],
      ownedTitle: title,
      canKeep: true,
      sources: [],
      link: {
        historyArtist: item.release.artist,
        historyAlbum: title,
        collectionId: item.id,
        collectionArtist: item.release.artist,
        collectionAlbum: title,
        createdAt: 0,
      },
    };
    const albumCandidates: DetectedCandidate[] = keys.map(albumKey => {
      const tally = albums.get(albumKey)!;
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
        canKeep: false,
        sources,
      };
    });
    const candidates = [record, ...albumCandidates];
    const names = [
      title,
      ...albumCandidates.flatMap(c => c.spellings.map(s => s.name)),
    ];
    const reasons = titleReason(names);
    return {
      id: issueId('ownership', [
        `record ${item.id}`,
        ...albumCandidates.flatMap(c =>
          c.sources.map(s => `${s.artist}|${s.album}`)
        ),
      ]),
      kind: 'ownership' as const,
      group: 'ownership' as const,
      confidence: 'likely' as const,
      artist: display(albums.get(keys[0])!.artists.best),
      candidates: ordered(candidates, record.id),
      targetId: record.id,
      evidence: [
        `No plays count for your record "${title}"`,
        ...(reasons.length > 0 ? reasons : ['Same title, written differently']),
      ],
      plays: candidates.reduce((n, c) => n + c.plays, 0),
    };
  });
}

/**
 * Album mappings linked to a record that is no longer in the collection
 * (sold, or added again as a new copy), one issue per missing record. The
 * fix links its mappings to the one other copy you own with that artist and
 * title, or else unlinks them, keeping the albums they count as one
 * together (a mapping that only linked an album to its own name goes).
 * Says nothing when the collection isn't loaded, or when so many links look
 * broken that it is probably only partly loaded.
 */
function mappingIssues(
  albumMappings: AlbumMapping[],
  collection: CollectionItem[],
  identity: PlayIdentityResolver,
  albums: Map<string, AlbumTally>,
  display: (name: string) => string
): DetectedIssue[] {
  if (collection.length === 0) return [];
  const ids = new Set(collection.map(item => item.id));
  const linked = albumMappings.filter(isCollectionLinked);
  const broken = linked.filter(m => !ids.has(m.collectionId));
  if (broken.length > Math.max(5, linked.length / 10)) return [];

  const sourcePlays = new Map<string, number>();
  for (const tally of albums.values()) {
    for (const [key, source] of tally.sources) {
      sourcePlays.set(key, (sourcePlays.get(key) ?? 0) + source.plays);
    }
  }
  const recordName = (artist: string, title: string) =>
    `${similarityKey(stripDiscogsSuffix(artist))}|${similarityKey(title)}`;
  const nameOf = (m: AlbumMapping) =>
    `${display(m.historyArtist)} — ${display(m.historyAlbum)}`;
  const withoutDate = (m: AlbumMapping): Omit<AlbumMapping, 'createdAt'> => ({
    historyArtist: m.historyArtist,
    historyAlbum: m.historyAlbum,
    collectionId: m.collectionId,
    collectionArtist: m.collectionArtist,
    collectionAlbum: m.collectionAlbum,
    // Relinked to another copy, the link says the same about its artists
    ...(m.sameArtist === false && { sameArtist: false }),
    ...(m.sameArtist === false &&
      m.creditRecordArtist && { creditRecordArtist: true }),
  });

  // Every mapping linked to one missing record is repaired together: one
  // left linked would pull the others back to it (one-hop flattening)
  const byRecord = new Map<number, AlbumMapping[]>();
  for (const m of broken) {
    byRecord.set(m.collectionId, [...(byRecord.get(m.collectionId) ?? []), m]);
  }

  return Array.from(byRecord, ([collectionId, mappings]) => {
    const [first] = mappings;
    const copies = collection.filter(
      item =>
        recordName(item.release.artist, item.release.title) ===
        recordName(first.collectionArtist, first.collectionAlbum)
    );
    const copy =
      new Set(copies.map(identity.recordKey)).size === 1
        ? copies[0]
        : undefined;
    // Unlinked, a mapping to its own name does nothing, so it goes
    const ownName = (m: AlbumMapping) =>
      albumNameKey(m.historyArtist, m.historyAlbum) ===
      albumNameKey(m.collectionArtist, m.collectionAlbum);
    const removed = copy ? [] : mappings.filter(ownName);
    const kept = copy ? mappings : mappings.filter(m => !ownName(m));
    const from = nameOf(first);
    return {
      id: issueId('mapping-record-gone', [
        ...mappings.map(m => albumNameKey(m.historyArtist, m.historyAlbum)),
        `record ${collectionId}`,
      ]),
      kind: 'mapping-record-gone' as const,
      group: 'mappings' as const,
      confidence: 'likely' as const,
      candidates: [],
      targetId: '',
      evidence: [
        'The record it links to is no longer in your collection',
        ...mappings.slice(1).map(m => `Also links "${nameOf(m)}"`),
        copy
          ? `You own another copy: "${copy.release.title}"`
          : kept.length === 0
            ? 'It only links the album to that record, so unlinking removes it'
            : 'Unlinking keeps the albums it counts as one together',
      ],
      plays: mappings.reduce(
        (n, m) =>
          n +
          (sourcePlays.get(albumNameKey(m.historyArtist, m.historyAlbum)) ?? 0),
        0
      ),
      mapping: {
        type: 'album' as const,
        from,
        to: `${first.collectionArtist} — ${first.collectionAlbum}`,
      },
      fixLabel: copy ? 'Link to your copy' : 'Unlink',
      repair: {
        summary: copy
          ? `Linked "${from}" to your copy of "${copy.release.title}"`
          : `Unlinked "${from}" from a record you no longer have`,
        albumMappings: kept.map(m => ({
          ...withoutDate(m),
          collectionId: copy ? copy.id : 0,
        })),
        ...(removed.length > 0 && {
          removeAlbumMappings: removed.map(withoutDate),
        }),
      },
    };
  });
}

/**
 * Candidates for albums counted as one, and the one to keep: the album you
 * own, then the title without edition tags, then the most played. Null when
 * two different records own them, they link to two records, or no name can
 * be kept (a link to a record no longer owned: that is raised on its own).
 */
function albumCandidates(
  group: string[],
  albums: Map<string, AlbumTally>,
  links: Map<string, AlbumMapping>,
  identity: PlayIdentityResolver,
  display: (name: string) => string
): {
  candidates: DetectedCandidate[];
  target: DetectedCandidate;
  tallies: AlbumTally[];
} | null {
  const tallies = group.map(key => albums.get(key)!);

  // Two different records you own are two albums (two copies of one are one)
  const owners = new Set(
    tallies.flatMap(t => Array.from(t.owners.values(), identity.recordKey))
  );
  if (owners.size > 1) return null;
  const linkOf = (t: AlbumTally) =>
    Array.from(t.sources.keys())
      .map(key => links.get(key))
      .find(Boolean);
  const linkedIds = new Set(
    tallies.map(linkOf).flatMap(m => (m ? [m.collectionId] : []))
  );
  if (linkedIds.size > 1) return null;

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

  const tagged = (c: DetectedCandidate) =>
    withoutEditionTags(c.name) !== c.name;
  const target = candidates
    .filter(c => c.canKeep)
    .sort(
      (a, b) =>
        Number(Boolean(b.ownedTitle)) - Number(Boolean(a.ownedTitle)) ||
        Number(tagged(a)) - Number(tagged(b)) ||
        b.plays - a.plays ||
        a.name.length - b.name.length ||
        a.name.localeCompare(b.name)
    )[0];
  if (!target) return null;
  return { candidates, target, tallies };
}

// --- Near matches (confidence 'possible') -----------------------------------
//
// Typos and titles like each other. Each is a pair (A like B and B like C
// doesn't make A like C), needs evidence beyond the names, and is never
// fixed in bulk. See .plan/done/data-quality-plan.md, phase 3.

/** Edit distance with adjacent swaps, or max + 1 once it's further */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, before[j - 2] + 1);
      }
      row[j] = d;
      least = Math.min(least, d);
    }
    if (least > max) return max + 1;
    before = previous;
    previous = row;
  }
  return previous[b.length];
}

/**
 * Pairs of keys one edit apart, found through their one-deletion variants
 * (two keys one edit apart always share one) instead of comparing all pairs
 */
function oneEditPairs(keys: Iterable<string>): Array<[string, string]> {
  const byVariant = new Map<string, string[]>();
  for (const key of new Set(keys)) {
    const variants = new Set([key]);
    for (let i = 0; i < key.length; i++) {
      variants.add(key.slice(0, i) + key.slice(i + 1));
    }
    for (const variant of variants) {
      const list = byVariant.get(variant) ?? [];
      list.push(key);
      byVariant.set(variant, list);
    }
  }
  const pairs = new Map<string, [string, string]>();
  for (const list of byVariant.values()) {
    // A variant many names share is a pattern, not a typo
    if (list.length < 2 || list.length > 12) continue;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]].sort();
        if (editDistance(a, b, 1) === 1) pairs.set(`${a}\u0000${b}`, [a, b]);
      }
    }
  }
  return Array.from(pairs.values());
}

const ROMAN_WORD = /\b(?:i{1,3}|iv|vi{0,3}|ix|x)\b/g;
/** The numbers in a name (digits and roman numerals), for telling "Part 1" from "Part 2" */
function numbersIn(name: string): string {
  const lower = name.toLowerCase();
  return [
    ...(lower.match(/\d+/g) ?? []).map(Number),
    ...(lower.match(ROMAN_WORD) ?? []).map(romanValue),
  ]
    .sort((a, b) => a - b)
    .join(',');
}

const RECORDING_WORD_LIST = new RegExp(RECORDING_WORDS.source, 'gi');
/** "live", "acoustic", ... in a name, so a live album never matches the studio one */
function recordingWordsIn(name: string): string {
  return Array.from(
    new Set((name.match(RECORDING_WORD_LIST) ?? []).map(w => w.toLowerCase()))
  )
    .sort()
    .join(',');
}

/** What's in a name's brackets: "My Radio (AM mix)" -> "am mix" */
function tagsIn(name: string): string {
  return (name.match(/[([][^)\]]*[)\]]/g) ?? [])
    .map(tag => tag.slice(1, -1).trim().toLowerCase())
    .join('|');
}

/**
 * Two names both tagged, with different tags, are two versions ("(AM mix)",
 * "(FM mix)"); a tag on only one of them may be a credit ("(feat. Cee-Lo)")
 */
function differentTags(a: string, b: string): boolean {
  const [ta, tb] = [tagsIn(a), tagsIn(b)];
  return ta !== '' && tb !== '' && ta !== tb;
}

/** Names that differ only by a trailing "s" are often two songs ("Mother", "Mothers") */
const plural = (a: string, b: string) => a === `${b}s` || b === `${a}s`;

const COMPILATION =
  /\b(greatest hits|best of|collection|anthology|essentials?|singles|hits|b-?sides|rarities|retrospective|compilation)\b/i;
const GENERIC_TITLE =
  /^(the )?(greatest hits|best of.*|hits|singles|live|demos?|untitled|unknown( album)?|self titled|s ?t|remixes|b ?sides|rarities|anthology|collection|essentials?|essential|gold|ep|lp|covers)$/;
/** Credits for several artists ("A & B", "A feat. B", "A, B") */
const COLLABORATION =
  /\s&\s|,|\bfeat\b|\bft\b|\bfeaturing\b|\bwith\b|\sx\s|\s\/\s|\bvs\b/i;

const WORDS_IGNORED = new Set(['the', 'a', 'an', 'and', 'of']);
function titleWords(name: string): Set<string> {
  return new Set(
    withoutEditionTags(name)
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(w => w && !WORDS_IGNORED.has(w))
  );
}

function sharedCount<T>(a: Set<T>, b: Set<T>): number {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n;
}

function artistNearIssues(
  artists: Map<string, ArtistTally>,
  display: (name: string) => string,
  paired: (a: string, b: string) => boolean
): DetectedIssue[] {
  const ownersOf = new Map<string, Set<string>>();
  for (const [artistKey, tally] of artists) {
    for (const spelling of tally.spellings.map.keys()) {
      if (COLLABORATION.test(spelling)) continue;
      const key = similarityKey(spelling);
      if (key.length < 6) continue;
      const set = ownersOf.get(key) ?? new Set();
      set.add(artistKey);
      ownersOf.set(key, set);
    }
  }

  const issues = new Map<string, DetectedIssue>();
  for (const [keyA, keyB] of oneEditPairs(ownersOf.keys())) {
    for (const a of ownersOf.get(keyA)!) {
      for (const b of ownersOf.get(keyB)!) {
        const pairKey = [a, b].sort().join('\u0000');
        if (a === b || issues.has(pairKey) || paired(a, b)) continue;
        const ta = artists.get(a)!;
        const tb = artists.get(b)!;
        const sharedAlbums = Array.from(ta.albums)
          .filter(([key]) => tb.albums.has(key))
          .map(([, name]) => name)
          .filter(name => !GENERIC_TITLE.test(name.toLowerCase().trim()));
        const sharedTracks = sharedCount(ta.tracks, tb.tracks);
        if (sharedAlbums.length === 0 && sharedTracks < 2) continue;

        const candidates: DetectedCandidate[] = [a, b].map(artistKey => {
          const tally = artists.get(artistKey)!;
          const best = tally.spellings.best;
          return {
            id: artistKey,
            name: display(best),
            rawName: best,
            plays: tally.plays,
            spellings: tally.spellings
              .sorted()
              .map(sp => ({ name: display(sp.name), plays: sp.plays })),
            canKeep: true,
            sources: tally.spellings
              .sorted()
              .map(sp => ({ artist: sp.name, plays: sp.plays })),
            sample: tally.albumPlays
              .sorted()
              .slice(0, 10)
              .map(al => display(al.name)),
          };
        });
        const target = [...candidates].sort(
          (x, y) => y.plays - x.plays || x.name.localeCompare(y.name)
        )[0];
        issues.set(pairKey, {
          id: issueId(
            'artist-near',
            candidates.flatMap(c => c.sources.map(src => src.artist))
          ),
          kind: 'artist-near',
          group: 'artists',
          confidence: 'possible',
          candidates: ordered(candidates, target.id),
          targetId: target.id,
          evidence: [
            'Names one letter apart',
            ...sharedAlbums
              .slice(0, 2)
              .map(name => `Both have plays of "${display(name)}"`),
            ...(sharedTracks >= 2
              ? [`${PLURAL(sharedTracks, 'track')} in common`]
              : []),
          ],
          plays: candidates.reduce((n, c) => n + c.plays, 0),
        });
      }
    }
  }
  return Array.from(issues.values());
}

function albumNearIssues(
  albums: Map<string, AlbumTally>,
  links: Map<string, AlbumMapping>,
  identity: PlayIdentityResolver,
  display: (name: string) => string,
  paired: (a: string, b: string) => boolean
): DetectedIssue[] {
  const byArtist = new Map<string, string[]>();
  for (const [albumKey, tally] of albums) {
    const list = byArtist.get(tally.artistKey) ?? [];
    list.push(albumKey);
    byArtist.set(tally.artistKey, list);
  }

  const issues: DetectedIssue[] = [];
  for (const keys of byArtist.values()) {
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const [a, b] = [keys[i], keys[j]];
        if (paired(a, b)) continue;
        const ta = albums.get(a)!;
        const tb = albums.get(b)!;
        const nameA = ta.names.best;
        const nameB = tb.names.best;
        if (COMPILATION.test(nameA) || COMPILATION.test(nameB)) continue;
        if (recordingWordsIn(nameA) !== recordingWordsIn(nameB)) continue;
        if (numbersIn(nameA) !== numbersIn(nameB)) continue;
        if (differentTags(nameA, nameB)) continue;

        const smaller = Math.min(ta.tracks.size, tb.tracks.size);
        const shared = sharedCount(ta.tracks, tb.tracks);
        if (shared < 3 || shared * 2 < smaller) continue;

        const [keyA, keyB] = [titleKey(nameA), titleKey(nameB)];
        const [wordsA, wordsB] = [titleWords(nameA), titleWords(nameB)];
        const common = sharedCount(wordsA, wordsB);
        const alike =
          (Math.min(keyA.length, keyB.length) >= 6 &&
            editDistance(keyA, keyB, 2) <= 2) ||
          (Math.min(wordsA.size, wordsB.size) >= 2 &&
            common * 2 >= wordsA.size + wordsB.size - common);
        if (!alike) continue;

        const built = albumCandidates([a, b], albums, links, identity, display);
        if (!built) continue;
        for (const c of built.candidates) {
          c.sample = albums
            .get(c.id)!
            .trackPlays.sorted()
            .slice(0, 15)
            .map(t => t.name);
        }
        const candidates = ordered(built.candidates, built.target.id);
        issues.push({
          id: issueId(
            'album-near',
            candidates.flatMap(c =>
              c.sources.map(src => `${src.artist}|${src.album}`)
            )
          ),
          kind: 'album-near',
          group: 'albums',
          confidence: 'possible',
          artist: display(ta.artists.best),
          candidates,
          targetId: built.target.id,
          evidence: [
            `${shared} of ${smaller} tracks in common`,
            `Titles alike: "${candidates[0].name}" and "${candidates[1].name}"`,
          ],
          plays: candidates.reduce((n, c) => n + c.plays, 0),
        });
      }
    }
  }
  return issues;
}

function trackNearIssues(
  tracks: Map<string, TrackTally>,
  paired: (a: string, b: string) => boolean
): DetectedIssue[] {
  const byAlbum = new Map<string, Map<string, Set<string>>>();
  for (const [trackKey, tally] of tracks) {
    const keys = byAlbum.get(tally.albumKey) ?? new Map();
    for (const name of tally.names.map.keys()) {
      const key = trackMatchKey(name);
      if (key.length < 6) continue;
      const set = keys.get(key) ?? new Set<string>();
      set.add(trackKey);
      keys.set(key, set);
    }
    byAlbum.set(tally.albumKey, keys);
  }

  const issues = new Map<string, DetectedIssue>();
  for (const keys of byAlbum.values()) {
    for (const [keyA, keyB] of oneEditPairs(keys.keys())) {
      if (plural(keyA, keyB)) continue;
      for (const a of keys.get(keyA)!) {
        for (const b of keys.get(keyB)!) {
          const pairKey = [a, b].sort().join('\u0000');
          if (a === b || issues.has(pairKey) || paired(a, b)) continue;
          const ta = tracks.get(a)!;
          const tb = tracks.get(b)!;
          if (numbersIn(ta.names.best) !== numbersIn(tb.names.best)) continue;
          if (differentTags(ta.names.best, tb.names.best)) continue;
          if (
            recordingWordsIn(ta.names.best) !== recordingWordsIn(tb.names.best)
          )
            continue;

          const candidates: DetectedCandidate[] = [a, b].map(trackKey => {
            const tally = tracks.get(trackKey)!;
            return {
              id: trackKey,
              name: tally.names.best,
              rawName: tally.names.best,
              plays: tally.plays,
              spellings: tally.names.sorted(),
              canKeep: true,
              sources: Array.from(tally.sources.values()).sort(
                (x, y) => y.plays - x.plays
              ),
            };
          });
          const target = [...candidates].sort(
            (x, y) => y.plays - x.plays || x.name.localeCompare(y.name)
          )[0];
          issues.set(pairKey, {
            id: issueId(
              'track-near',
              candidates.flatMap(c =>
                c.sources.map(
                  src => `${src.artist}|${src.scrobbledAlbum}|${src.track}`
                )
              )
            ),
            kind: 'track-near',
            group: 'tracks',
            confidence: 'possible',
            artist: ta.artists.best,
            album: ta.album,
            candidates: ordered(candidates, target.id),
            targetId: target.id,
            evidence: ['Names one letter apart'],
            plays: candidates.reduce((n, c) => n + c.plays, 0),
          });
        }
      }
    }
  }
  return Array.from(issues.values());
}
