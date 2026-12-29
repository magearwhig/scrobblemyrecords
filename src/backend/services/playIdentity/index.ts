import {
  AlbumMapping,
  CollectionItem,
  TrackMapping,
} from '../../../shared/types';
import {
  albumGroupKey,
  albumNameKey,
  createAlbumCanonicalizer,
  createCollectionNameResolver,
  isCollectionLinked,
  stripDiscogsSuffix,
  stripDiscogsSuffixes,
} from '../../../shared/utils/albumMapping';
import { trackMatchKey } from '../../../shared/utils/trackNormalization';
import { loadAlbumMappings } from '../mergedAlbumHistory';
import type { ScrobbleHistoryStorage } from '../scrobbleHistoryStorage';
import {
  createTrackMapper,
  TrackMapper,
  TrackMappingService,
} from '../trackMappingService';

/**
 * What one scrobble counts as, everywhere in the app: which artist, album and
 * track it belongs to, and which record in the collection (if any) it is.
 *
 * Every list that groups plays (Top Tracks, Forgotten Favorites, the artist
 * and track pages, rankings, History) must group by these keys and take
 * ownership from here, so the same play never counts differently on two
 * pages. See .plan/play-identity-plan.md.
 */
export interface PlayIdentity {
  /**
   * Artist to show: as scrobbled, or as a track mapping moved it, or the
   * record's artist when a link says the plays were scrobbled under the
   * wrong one (AlbumMapping.creditRecordArtist)
   */
  artist: string;
  /** Album to show; null for a play with no album (unresolved) */
  album: string | null;
  /** Track to show, after track mappings */
  track: string;
  /** Groups artist aliases ("The Afghan Whigs" = "Afghan Whigs") */
  artistKey: string;
  /**
   * Every artist the play counts for in lists by artist (Top Artists, an
   * artist's page, rankings): the artists of a split credit (compound artist
   * mappings), else [artistKey]. A play that lands on an owned record whose
   * credit is split counts for that record's artists, whatever name it was
   * scrobbled under. Totals count the play once; only lists by artist use
   * these. Two names of one artist count once.
   */
  artistKeys: readonly string[];
  /** Groups album spellings and versions joined by album mappings; null when unresolved */
  albumKey: string | null;
  /** Groups spellings of one track on one album by one artist */
  trackKey: string;
  /** The owned record this play is, if any */
  collectionItem?: CollectionItem;
  /**
   * The artist and album name the album was looked up under: as scrobbled,
   * or where a track mapping moved the play, before album mappings. A fix
   * that renames or merges this play's album or track starts from here.
   * Undefined for a play with no album.
   */
  albumSource?: { artist: string; album: string };
  /** The track mapping that renamed or moved this play, if any */
  trackMapping?: TrackMapping;
}

/** What an album (no track) counts as; see PlayIdentity */
export type AlbumIdentity = Pick<
  PlayIdentity,
  'artist' | 'artistKey' | 'artistKeys' | 'collectionItem'
> & {
  album: string;
  albumKey: string;
};

/**
 * How an album name finds the record it belongs to, strongest first (after a
 * link to a record, which always wins; see ownedRecord):
 * its name; the name it's merged into; the merged album; a merged album with
 * a version spelled like the record; a spelling-tolerant name (editions, "&"
 * for "and"), then that of the merged name; the same title by one artist of a
 * collaboration.
 */
const NAME_TIERS = [
  'name',
  'mergedName',
  'album',
  'spelled',
  'loose',
  'mergedLoose',
  'credit',
] as const;
/** Tiers from here on match another spelling or edition */
export const FIRST_LOOSE_TIER = NAME_TIERS.indexOf('spelled');
type NameTier = (typeof NAME_TIERS)[number];

export interface PlayIdentityInputs {
  albumMappings: AlbumMapping[];
  /** Track mappings (createTrackMapper) */
  mapTrack: TrackMapper;
  /** The track mappings themselves, for movesPlaysTo */
  trackMappings?: TrackMapping[];
  /** Artist alias key (ArtistNameResolver.resolveArtist) */
  resolveArtist: (artist: string) => string;
  collection: CollectionItem[];
  /** Spelling-tolerant artist|album key (ScrobbleHistoryStorage.fuzzyNormalizeKey) */
  fuzzyKey: (artist: string, album: string) => string;
  /**
   * The Last.fm name for a Discogs artist (artist mappings), so a record is
   * also found under the name its plays are scrobbled with
   */
  lastfmArtistOf?: (discogsArtist: string) => string;
  /**
   * The artist keys a credit is split into by a compound artist mapping
   * (ArtistNameResolver.splitCredit), or undefined when it isn't split
   */
  splitCredit?: (credit: string) => readonly string[] | undefined;
}

export interface PlayIdentityResolver {
  /** What a scrobble counts as. Pass album null for a play with no album. */
  play(artist: string, album: string | null, track: string): PlayIdentity;
  /** What an album counts as, e.g. to find the plays of an album page */
  album(artist: string, album: string): AlbumIdentity;
  /**
   * For pages that skip other artists' albums: whether a track mapping could
   * move plays of this album to an artist `isTarget` accepts. Matches names
   * the way track mappings are looked up (createTrackMapper).
   */
  movesPlaysTo(
    isTarget: (artist: string) => boolean
  ): (artist: string, album: string | null) => boolean;
  /**
   * Records owned by an artist: credited to them (through aliases, ignoring
   * Discogs "(2)" suffixes), then ones an album mapping links to their plays
   * (e.g. "Aesop Rock, Blockhead" for Aesop Rock's Garbology)
   */
  ownedByArtist(artist: string): CollectionItem[];
  /**
   * For pages that skip other artists' albums: whether plays of this history
   * album could count for the artist key (see PlayIdentity.artistKeys): it
   * resolves to an album credited to them, or a track mapping could move
   * plays onto one. A quick filter; check each resolved play's artistKeys.
   */
  mayCredit(
    artistKey: string
  ): (artist: string, album: string | null) => boolean;
  /**
   * The artistKeys of a play by this credit that has no album (and no
   * track to resolve): its split, else its own artist key
   */
  artistKeysOf(artist: string): readonly string[];
  /**
   * The artists a record is credited to, by the keys their plays count
   * under: its split, else its artist without a Discogs "(2)" suffix
   */
  recordArtistKeys(item: CollectionItem): readonly string[];
  /**
   * Every record you own of an album (each pressing once): the owner
   * `album()` gives first, then records whose own name, or a mapping linked
   * to them, is this album, then other copies of the owner (`recordKey`)
   */
  ownedCopies(artist: string, album: string): CollectionItem[];
  /**
   * Groups copies of one album (same merged album), so a play owned by one
   * copy counts for all; see PlayIdentityService.readModel
   */
  recordKey(item: CollectionItem): string;
  /**
   * The keys a record named the Discogs way is found by, one list per tier
   * (strongest first). A record that isn't in the collection would have the
   * plays of a name that shares a key with it at a stronger tier than the
   * name's `ownerTier`.
   */
  recordNameKeys(artist: string, title: string): string[][];
  /** The key an album name (after track mappings) looks for at each tier */
  nameKeys(artist: string, album: string): string[];
  /**
   * The tier that gives an album name its owned record: -1 for a link,
   * Infinity when it isn't owned
   */
  ownerTier(artist: string, album: string): number;
  /**
   * The track mappings saved under any version of an album (merged album),
   * e.g. to line a tracklist's titles up with the tracks they count as
   */
  trackMappingsFor(artist: string, album: string): TrackMapping[];
  /**
   * Whether a scrobbled album name is the record's own name or one an album
   * mapping links to it (an exact match, not a spelling-tolerant one)
   */
  isOwnName(
    item: CollectionItem,
    artist: string,
    album: string,
    ownKey?: string
  ): boolean;
}

/**
 * One artist's song across every album it's on (an LP, its deluxe edition,
 * a single, a compilation), for lists of songs such as playlists. Pass a
 * key from PlayIdentity.artistKeys and the track as it counts (after track
 * mappings). Unlike trackKey, plays on different albums share it.
 */
export function songKey(artistKey: string, track: string): string {
  return `${artistKey.toLowerCase()}|${trackMatchKey(track)}`;
}

/** Prefix for keys of unresolved plays, so none equals a real album's */
const UNRESOLVED_PREFIX = '\u0000unresolved|';

/**
 * Build the resolver for one request from the current mappings and
 * collection. Applies, in order: track mappings, album mappings (on the album
 * a track mapping moved the play to), artist aliases, then ownership.
 * Unresolved-play rules are already applied by the history index.
 *
 * Ownership: an album mapping linked to a collection item wins; otherwise the
 * scrobbled name, then the merged album's name, matched spelling-tolerantly
 * against each record's own name and every history name linked to it.
 * Results are memoised per distinct input, so a pass over all plays costs one
 * resolution per distinct (artist, album, track).
 */
export function createPlayIdentityResolver(
  inputs: PlayIdentityInputs
): PlayIdentityResolver {
  const { albumMappings, mapTrack, resolveArtist, fuzzyKey } = inputs;
  // Each record once: the cached collection can repeat items
  const seenIds = new Set<number>();
  const collection = inputs.collection.filter(item => {
    if (seenIds.has(item.id)) return false;
    seenIds.add(item.id);
    return true;
  });
  const canonicalize = createAlbumCanonicalizer(albumMappings, resolveArtist);

  // Compound credits: the artists a credit counts for, and a record's split
  const splitOf = (credit: string): readonly string[] | undefined => {
    const split =
      inputs.splitCredit?.(credit) ??
      inputs.splitCredit?.(stripDiscogsSuffixes(credit));
    return split && split.length > 0
      ? split.map(key => key.toLowerCase())
      : undefined;
  };
  const creditCache = new Map<string, readonly string[]>();
  const creditKeys = (artist: string): readonly string[] => {
    let keys = creditCache.get(artist);
    if (!keys) {
      keys = splitOf(artist) ?? [resolveArtist(artist).toLowerCase()];
      creditCache.set(artist, keys);
    }
    return keys;
  };

  // A record's artist as credited, without Discogs suffixes on every artist
  // of a collaboration ("A (2), B (3)"), and as its plays are scrobbled
  // (artist mappings)
  const recordArtists = (credited: string): Set<string> => {
    const plain = stripDiscogsSuffixes(credited);
    const names = new Set([credited, plain]);
    if (inputs.lastfmArtistOf) {
      names.add(inputs.lastfmArtistOf(credited));
      names.add(inputs.lastfmArtistOf(plain));
    }
    return names;
  };
  /** The artists of a collaboration credit; none for a single artist */
  const creditParts = (credited: string): string[] => {
    const parts = stripDiscogsSuffixes(credited)
      .split(/\s*(?:,|&|\/)\s*/)
      .filter(Boolean);
    return parts.length < 2 ? [] : parts;
  };

  const itemsById = new Map<number, CollectionItem>();
  for (const item of collection) itemsById.set(item.id, item);

  // A link saying its plays were scrobbled under the wrong artist: the
  // record's artist (as the link saved it, so this holds without the
  // collection too), whom they count for on that album only
  const creditsRecordArtist = (m: AlbumMapping | undefined) =>
    Boolean(
      m &&
        isCollectionLinked(m) &&
        m.sameArtist === false &&
        m.creditRecordArtist
    );
  const recordArtistOf = (m: AlbumMapping) =>
    inputs.lastfmArtistOf?.(m.collectionArtist) ??
    stripDiscogsSuffixes(m.collectionArtist);

  // Each record under its own name first, so a history name linked to one
  // record never displaces another record's own name. Exact names are
  // checked before spelling-tolerant ones, so "Dog Problems" finds the
  // standard edition even when the deluxe one simplifies to the same key.
  const byExactKey = new Map<string, CollectionItem>();
  const byFuzzyKey = new Map<string, CollectionItem>();
  const index = (artist: string, album: string, item: CollectionItem) => {
    const exact = albumNameKey(artist, album);
    if (!byExactKey.has(exact)) byExactKey.set(exact, item);
    const fuzzy = fuzzyKey(artist, album);
    if (!byFuzzyKey.has(fuzzy)) byFuzzyKey.set(fuzzy, item);
  };
  for (const item of collection) {
    for (const artist of recordArtists(item.release.artist)) {
      index(artist, item.release.title, item);
    }
  }
  // Lowest tier: a record credited to several artists ("Aesop Rock,
  // Blockhead") under each of them, for the same title spelled the same way
  const byCreditKey = new Map<string, CollectionItem>();
  for (const item of collection) {
    for (const part of creditParts(item.release.artist)) {
      const key = fuzzyKey(part, item.release.title);
      if (!byCreditKey.has(key)) byCreditKey.set(key, item);
    }
  }

  const namesFor = createCollectionNameResolver(albumMappings);
  for (const item of collection) {
    const [, ...linked] = namesFor(item.release.artist, item.release.title);
    for (const name of linked) index(name.artist, name.album, item);
  }

  // History names linked to a record by an album mapping, and the merged
  // album each link belongs to: a link on any version of an album decides
  // its owner, ahead of any name match (two copies can share a title)
  const linkedBySource = new Map<string, CollectionItem>();
  const linkedByAlbumKey = new Map<string, CollectionItem>();
  for (const m of albumMappings) {
    const item = isCollectionLinked(m)
      ? itemsById.get(m.collectionId)
      : undefined;
    if (!item) continue;
    linkedBySource.set(albumNameKey(m.historyArtist, m.historyAlbum), item);
    const { key } = canonicalize(m.historyArtist, m.historyAlbum);
    if (!linkedByAlbumKey.has(key)) linkedByAlbumKey.set(key, item);
  }

  // Owned records by merged album, so every version of an album (and every
  // spelling, including Discogs "(2)" suffixes) shares one owner
  const byAlbumKey = new Map<string, CollectionItem>();
  for (const item of collection) {
    for (const artist of recordArtists(item.release.artist)) {
      const { key } = canonicalize(artist, item.release.title);
      if (!byAlbumKey.has(key)) byAlbumKey.set(key, item);
    }
  }

  // A record's own name only: a mapping from that name to another record
  // must not make the two one record
  const ownCanonicalize = createAlbumCanonicalizer([], resolveArtist);
  const recordKey = (item: CollectionItem) =>
    ownCanonicalize(
      stripDiscogsSuffixes(item.release.artist),
      item.release.title
    ).key;

  // A merged album whose versions, spelled the way the records are (case,
  // accents, punctuation and spacing only; edition words count), name exactly
  // one record: every version shares it, e.g. "therosebudsmakeout" merged
  // into "make out" owns "The Rosebuds Make Out" for both. Only records' own
  // titles count; when they name two different records, this rule picks
  // neither (the other tiers still apply).
  const recordsBySpelling = new Map<string, CollectionItem[]>();
  for (const item of collection) {
    for (const artist of recordArtists(item.release.artist)) {
      const key = albumGroupKey(artist, item.release.title);
      const items = recordsBySpelling.get(key) ?? [];
      if (!items.includes(item)) items.push(item);
      recordsBySpelling.set(key, items);
    }
  }
  const versionsByAlbumKey = new Map<string, Set<string>>();
  for (const m of albumMappings) {
    const { key } = canonicalize(m.historyArtist, m.historyAlbum);
    const versions = versionsByAlbumKey.get(key) ?? new Set<string>();
    versions.add(albumGroupKey(m.historyArtist, m.historyAlbum));
    versions.add(albumGroupKey(m.collectionArtist, m.collectionAlbum));
    versionsByAlbumKey.set(key, versions);
  }
  const bySpelledVersion = new Map<string, CollectionItem>();
  for (const [albumKey, versions] of versionsByAlbumKey) {
    const matches = new Set<CollectionItem>();
    for (const version of versions) {
      for (const item of recordsBySpelling.get(version) ?? []) {
        matches.add(item);
      }
    }
    // Copies of one record are one owner: the first in the collection
    const owners = collection.filter(item => matches.has(item));
    if (owners.length > 0 && new Set(owners.map(recordKey)).size === 1) {
      bySpelledVersion.set(albumKey, owners[0]);
    }
  }

  const recordsByTier: Record<NameTier, Map<string, CollectionItem>> = {
    name: byExactKey,
    mergedName: byExactKey,
    album: byAlbumKey,
    spelled: bySpelledVersion,
    loose: byFuzzyKey,
    mergedLoose: byFuzzyKey,
    credit: byCreditKey,
  };
  const nameKeys = (artist: string, albumName: string): string[] => {
    const merged = canonicalize(artist, albumName);
    const own = fuzzyKey(artist, albumName);
    const keys: Record<NameTier, string> = {
      name: albumNameKey(artist, albumName),
      mergedName: albumNameKey(merged.artist, merged.album),
      album: merged.key,
      spelled: merged.key,
      loose: own,
      mergedLoose: fuzzyKey(merged.artist, merged.album),
      credit: own,
    };
    return NAME_TIERS.map(tier => keys[tier]);
  };
  const ownedRecord = (
    artist: string,
    albumName: string
  ): { item?: CollectionItem; tier: number } => {
    const keys = nameKeys(artist, albumName);
    const linked =
      linkedBySource.get(albumNameKey(artist, albumName)) ??
      linkedByAlbumKey.get(keys[NAME_TIERS.indexOf('album')]);
    if (linked) return { item: linked, tier: -1 };
    for (const [tier, name] of NAME_TIERS.entries()) {
      const item = recordsByTier[name].get(keys[tier]);
      if (item) return { item, tier };
    }
    return { tier: Infinity };
  };
  const ownerTier = (artist: string, albumName: string) =>
    ownedRecord(artist, albumName).tier;

  // A merged album is shown by the name its mappings point to, whichever
  // version a play was scrobbled on
  const nameByAlbumKey = new Map<string, string>();
  for (const m of albumMappings) {
    const { key } = canonicalize(m.historyArtist, m.historyAlbum);
    if (!nameByAlbumKey.has(key)) nameByAlbumKey.set(key, m.collectionAlbum);
  }

  // The same tiers for a record that isn't in the collection
  const albumKeysBySpelling = new Map<string, string[]>();
  for (const [albumKey, versions] of versionsByAlbumKey) {
    for (const version of versions) {
      const keys = albumKeysBySpelling.get(version) ?? [];
      keys.push(albumKey);
      albumKeysBySpelling.set(version, keys);
    }
  }
  const recordNameKeys = (artist: string, title: string): string[][] => {
    const own = Array.from(recordArtists(artist), name => ({
      artist: name,
      album: title,
    }));
    const all = [...own, ...namesFor(artist, title).slice(1)];
    const exact = all.map(name => albumNameKey(name.artist, name.album));
    const loose = all.map(name => fuzzyKey(name.artist, name.album));
    const keys: Record<NameTier, string[]> = {
      name: exact,
      mergedName: exact,
      album: own.map(name => canonicalize(name.artist, name.album).key),
      spelled: own.flatMap(
        name =>
          albumKeysBySpelling.get(albumGroupKey(name.artist, name.album)) ?? []
      ),
      loose,
      mergedLoose: loose,
      credit: creditParts(artist).map(part => fuzzyKey(part, title)),
    };
    return NAME_TIERS.map(tier => keys[tier]);
  };

  const albumCache = new Map<string, AlbumIdentity>();
  const album = (artist: string, albumName: string): AlbumIdentity => {
    const cacheKey = `${artist}\u0000${albumName}`;
    const cached = albumCache.get(cacheKey);
    if (cached) return cached;
    const canonical = canonicalize(artist, albumName);
    const { item: collectionItem } = ownedRecord(artist, albumName);
    const shown =
      canonical.mapping && creditsRecordArtist(canonical.mapping)
        ? recordArtistOf(canonical.mapping)
        : artist;
    const identity: AlbumIdentity = {
      artist: shown,
      artistKey: resolveArtist(shown).toLowerCase(),
      // A split record's artists replace the scrobbled one
      artistKeys:
        (collectionItem && splitOf(collectionItem.release.artist)) ??
        creditKeys(shown),
      album: nameByAlbumKey.get(canonical.key) ?? albumName,
      albumKey: canonical.key,
      collectionItem,
    };
    albumCache.set(cacheKey, identity);
    return identity;
  };

  // Track mappings by merged album: one saved under any version of an album
  // (e.g. an album page merge) applies to plays on every version
  const byAlbumGroup = new Map<string, TrackMapping>();
  for (const m of inputs.trackMappings ?? []) {
    const key = `${canonicalize(m.historyArtist, m.historyAlbum).key}|${trackMatchKey(m.historyTrack)}`;
    if (!byAlbumGroup.has(key)) byAlbumGroup.set(key, m);
  }
  const mapByAlbumGroup = (
    target: ReturnType<TrackMapper>,
    artist: string,
    albumName: string | null,
    track: string
  ): ReturnType<TrackMapper> => {
    if (target.mapping || albumName === null || byAlbumGroup.size === 0) {
      return target;
    }
    const groupKey = canonicalize(artist, albumName).key;
    const m = byAlbumGroup.get(`${groupKey}|${trackMatchKey(track)}`);
    if (!m) return target;
    const sameAlbum =
      canonicalize(m.cacheArtist, m.cacheAlbum).key === groupKey;
    return sameAlbum
      ? { artist, album: albumName, track: m.cacheTrack, mapping: m }
      : {
          artist: m.cacheArtist,
          album: m.cacheAlbum,
          track: m.cacheTrack,
          mapping: m,
        };
  };

  const playCache = new Map<string, PlayIdentity>();
  const play = (
    artist: string,
    albumName: string | null,
    track: string
  ): PlayIdentity => {
    const cacheKey = `${artist}\u0000${albumName ?? '\u0000'}\u0000${track}`;
    const cached = playCache.get(cacheKey);
    if (cached) return cached;

    const target = mapByAlbumGroup(
      mapTrack(artist, albumName, track),
      artist,
      albumName,
      track
    );
    let identity: PlayIdentity;
    if (target.album === null) {
      const artistKey = resolveArtist(target.artist).toLowerCase();
      identity = {
        artist: target.artist,
        album: null,
        track: target.track,
        artistKey,
        artistKeys: creditKeys(target.artist),
        albumKey: null,
        trackKey: `${UNRESOLVED_PREFIX}${artistKey}|${trackMatchKey(target.track)}`,
      };
    } else {
      // The album's artist: as scrobbled, unless a link credits the record's
      const merged = album(target.artist, target.album);
      identity = {
        artist: merged.artist,
        album: merged.album,
        track: target.track,
        artistKey: merged.artistKey,
        artistKeys: merged.artistKeys,
        albumKey: merged.albumKey,
        trackKey: `${merged.artistKey}|${merged.albumKey}|${trackMatchKey(target.track)}`,
        collectionItem: merged.collectionItem,
        albumSource: { artist: target.artist, album: target.album },
        ...(target.mapping && { trackMapping: target.mapping }),
      };
    }
    playCache.set(cacheKey, identity);
    return identity;
  };

  // Records by artist key: credited first, then linked by a mapping
  const artistKeyOf = (artist: string) => {
    const resolved = resolveArtist(artist).toLowerCase();
    const plain = stripDiscogsSuffix(artist);
    return plain !== artist && resolved === artist.toLowerCase()
      ? resolveArtist(plain).toLowerCase()
      : resolved;
  };
  const ownedByKey = new Map<string, CollectionItem[]>();
  const addOwnedKey = (key: string, item: CollectionItem) => {
    const items = ownedByKey.get(key) ?? [];
    if (!items.includes(item)) items.push(item);
    ownedByKey.set(key, items);
  };
  const addOwned = (artist: string, item: CollectionItem) =>
    addOwnedKey(artistKeyOf(artist), item);
  for (const item of collection) {
    addOwned(item.release.artist, item);
    // A split record is owned by each of its artists
    for (const key of splitOf(item.release.artist) ?? []) {
      addOwnedKey(key, item);
    }
  }
  for (const m of albumMappings) {
    const item = isCollectionLinked(m)
      ? itemsById.get(m.collectionId)
      : undefined;
    // Plays credited to the record's artist don't make it the plays' artist's
    if (item && !creditsRecordArtist(m)) addOwned(m.historyArtist, item);
  }
  const recordArtistKeys = (item: CollectionItem) =>
    splitOf(item.release.artist) ?? [artistKeyOf(item.release.artist)];
  const ownedByArtist = (artist: string) =>
    ownedByKey.get(artistKeyOf(artist)) ?? [];

  // Track mappings are looked up by trackMatchKey'd names, under the
  // scrobbled album and then the album an album mapping merges it into
  const plainCanonicalize = createAlbumCanonicalizer(albumMappings);
  const movesPlaysWhere = (moves: (m: TrackMapping) => boolean) => {
    const moving = (inputs.trackMappings ?? []).filter(moves);
    const sources = new Set(moving.map(m => trackMatchKey(m.historyArtist)));
    // A mapping saved on one version applies to every version of the album
    const sourceAlbums = new Set(
      moving.map(m => canonicalize(m.historyArtist, m.historyAlbum).key)
    );
    return (artist: string, albumName: string | null) =>
      albumName !== null &&
      sources.size > 0 &&
      (sources.has(trackMatchKey(artist)) ||
        sources.has(
          trackMatchKey(plainCanonicalize(artist, albumName).artist)
        ) ||
        sourceAlbums.has(canonicalize(artist, albumName).key));
  };
  const movesPlaysTo = (isTarget: (artist: string) => boolean) =>
    movesPlaysWhere(m => isTarget(m.cacheArtist) && !isTarget(m.historyArtist));
  const mayCredit = (artistKey: string) => {
    const key = artistKey.toLowerCase();
    const moves = movesPlaysWhere(m =>
      album(m.cacheArtist, m.cacheAlbum).artistKeys.includes(key)
    );
    return (artist: string, albumName: string | null) =>
      albumName === null
        ? creditKeys(artist).includes(key)
        : album(artist, albumName).artistKeys.includes(key) ||
          moves(artist, albumName);
  };

  // Every record of a merged album: by its own name (any spelling of its
  // artist) and by album mappings linked to it
  const copiesByAlbumKey = new Map<string, CollectionItem[]>();
  const addCopy = (key: string, item: CollectionItem) => {
    const items = copiesByAlbumKey.get(key) ?? [];
    if (!items.includes(item)) items.push(item);
    copiesByAlbumKey.set(key, items);
  };
  for (const item of collection) {
    for (const artist of recordArtists(item.release.artist)) {
      addCopy(canonicalize(artist, item.release.title).key, item);
    }
  }
  for (const m of albumMappings) {
    const item = isCollectionLinked(m)
      ? itemsById.get(m.collectionId)
      : undefined;
    if (item) addCopy(canonicalize(m.historyArtist, m.historyAlbum).key, item);
  }
  const ownedCopies = (artist: string, albumName: string) => {
    const { albumKey, collectionItem: owner } = album(artist, albumName);
    if (!owner) return [];
    const ownerRecord = recordKey(owner);
    const copies = [
      owner,
      ...(copiesByAlbumKey.get(albumKey) ?? []),
      // The owner's own album too: a name that only matches the owner
      // loosely has a key of its own
      ...Array.from(recordArtists(owner.release.artist)).flatMap(
        name =>
          copiesByAlbumKey.get(canonicalize(name, owner.release.title).key) ??
          []
      ),
      ...collection.filter(item => recordKey(item) === ownerRecord),
    ];
    return copies.filter((item, i) => copies.indexOf(item) === i);
  };
  const isOwnName = (
    item: CollectionItem,
    artist: string,
    albumName: string,
    ownKey = albumNameKey(item.release.artist, item.release.title)
  ) => {
    const key = albumNameKey(artist, albumName);
    return key === ownKey || linkedBySource.get(key)?.id === item.id;
  };

  const mappingsByAlbumGroup = new Map<string, TrackMapping[]>();
  for (const m of inputs.trackMappings ?? []) {
    const { key } = canonicalize(m.historyArtist, m.historyAlbum);
    const list = mappingsByAlbumGroup.get(key) ?? [];
    list.push(m);
    mappingsByAlbumGroup.set(key, list);
  }
  const trackMappingsFor = (artist: string, albumName: string) =>
    mappingsByAlbumGroup.get(canonicalize(artist, albumName).key) ?? [];

  return {
    play,
    album,
    movesPlaysTo,
    ownedByArtist,
    mayCredit,
    artistKeysOf: creditKeys,
    recordArtistKeys,
    ownedCopies,
    recordKey,
    recordNameKeys,
    nameKeys,
    ownerTier,
    isOwnName,
    trackMappingsFor,
  };
}

/**
 * Build the resolver from the services that hold the rules. Missing services
 * (tests, early startup) mean no mappings of that kind; a missing collection
 * means nothing is owned.
 */
export async function buildPlayIdentityResolver(deps: {
  mappingService: { getAllAlbumMappings(): Promise<AlbumMapping[]> } | null;
  trackMappingService:
    | (Partial<Pick<TrackMappingService, 'getAllTrackMappings'>> &
        Pick<TrackMappingService, 'createLookup'>)
    | null;
  resolveArtist: (artist: string) => string;
  historyStorage: Pick<ScrobbleHistoryStorage, 'fuzzyNormalizeKey'>;
  collection?: CollectionItem[];
  lastfmArtistOf?: (discogsArtist: string) => string;
  splitCredit?: (credit: string) => readonly string[] | undefined;
}): Promise<PlayIdentityResolver> {
  const albumMappings = await loadAlbumMappings(deps.mappingService);
  return createPlayIdentityResolver({
    albumMappings,
    mapTrack: await createTrackMapper(deps.trackMappingService, albumMappings),
    trackMappings:
      (await deps.trackMappingService?.getAllTrackMappings?.()) ?? [],
    resolveArtist: deps.resolveArtist,
    collection: deps.collection ?? [],
    lastfmArtistOf: deps.lastfmArtistOf,
    splitCredit: deps.splitCredit,
    fuzzyKey: (artist, album) => {
      const key = deps.historyStorage.fuzzyNormalizeKey?.(artist, album);
      return typeof key === 'string' ? key : albumNameKey(artist, album);
    },
  });
}
