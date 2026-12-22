import { createPlayIdentityResolver } from '../../src/backend/services/playIdentity';
import { TrackMapper } from '../../src/backend/services/trackMappingService';
import {
  AlbumMapping,
  CollectionItem,
  TrackMapping,
} from '../../src/shared/types';

const item = (id: number, artist: string, title: string): CollectionItem => ({
  id,
  release: {
    id,
    title,
    artist,
    format: ['Vinyl'],
    label: [],
    resource_url: '',
  },
  date_added: '2024-01-01T00:00:00Z',
});

const albumMapping = (
  historyArtist: string,
  historyAlbum: string,
  collectionArtist: string,
  collectionAlbum: string,
  collectionId: number
): AlbumMapping => ({
  historyArtist,
  historyAlbum,
  collectionArtist,
  collectionAlbum,
  collectionId,
  createdAt: 1,
});

/** A track mapper from a list of mappings, matched case-insensitively */
const trackMapperFrom =
  (mappings: TrackMapping[]): TrackMapper =>
  (artist, album, track) => {
    if (album === null) return { artist, album, track, mapping: null };
    const m = mappings.find(
      x =>
        x.historyArtist.toLowerCase() === artist.toLowerCase() &&
        x.historyAlbum.toLowerCase() === album.toLowerCase() &&
        x.historyTrack.toLowerCase() === track.toLowerCase()
    );
    if (!m) return { artist, album, track, mapping: null };
    const sameAlbum =
      m.historyAlbum.toLowerCase() === m.cacheAlbum.toLowerCase();
    return sameAlbum
      ? { artist, album, track: m.cacheTrack, mapping: m }
      : {
          artist: m.cacheArtist,
          album: m.cacheAlbum,
          track: m.cacheTrack,
          mapping: m,
        };
  };

const dogProblems = item(5403896, 'The Format (2)', 'Dog Problems');
const lice = item(24813326, 'Aesop Rock, Homeboy Sandman', 'Lice');

const resolverWith = (
  overrides: Partial<Parameters<typeof createPlayIdentityResolver>[0]> = {}
) =>
  createPlayIdentityResolver({
    albumMappings: [
      albumMapping(
        'the format',
        'dog problems (bonus track version)',
        'The Format (2)',
        'Dog Problems',
        5403896
      ),
      albumMapping(
        'lice',
        'lice',
        'Aesop Rock, Homeboy Sandman',
        'Lice',
        24813326
      ),
    ],
    mapTrack: trackMapperFrom([]),
    resolveArtist: name => name.toLowerCase(),
    collection: [dogProblems, lice],
    fuzzyKey: (artist, album) =>
      `${artist.toLowerCase().replace(/\s*\(\d+\)$/, '')}|${album.toLowerCase()}`,
    ...overrides,
  });

describe('createPlayIdentityResolver', () => {
  it('counts album versions joined by a mapping as one album', () => {
    const resolve = resolverWith();

    const plain = resolve.play('The Format', 'Dog Problems', 'Time Bomb');
    const bonus = resolve.play(
      'The Format',
      'Dog Problems (Bonus Track Version)',
      'Time Bomb'
    );

    expect(bonus.albumKey).toBe(plain.albumKey);
    expect(bonus.trackKey).toBe(plain.trackKey);
    expect(bonus.album).toBe('Dog Problems');
    // The scrobbled artist is kept, never the collection's "The Format (2)"
    expect(bonus.artist).toBe('The Format');
  });

  it('names every version of a merged album by the name its mapping points to', () => {
    const resolve = resolverWith();

    expect(resolve.play('The Format', 'dog problems', 'Pick Me Up').album).toBe(
      'Dog Problems'
    );
  });

  it('finds the owned record through a mapping and by name', () => {
    const resolve = resolverWith();

    expect(resolve.play('Lice', 'Lice', 'Katz').collectionItem).toBe(lice);
    expect(
      resolve.play('The Format', 'Dog Problems', 'Time Bomb').collectionItem
    ).toBe(dogProblems);
    expect(
      resolve.play(
        'The Format',
        'Interventions + Lullabies',
        'The First Single'
      ).collectionItem
    ).toBeUndefined();
  });

  it('every version of a merged album shares its owner', () => {
    // Exact-only name matching: only the merged album can tie the plain
    // "dog problems" to the record "The Format (2) / Dog Problems"
    const resolve = resolverWith({ fuzzyKey: (a, b) => `${a}|${b}` });

    expect(
      resolve.play('the format', 'dog problems', 'Time Bomb').collectionItem
    ).toBe(dogProblems);
  });

  it('ignores an unlinked mapping for ownership but still merges versions', () => {
    const resolve = resolverWith({
      albumMappings: [
        albumMapping('prof', 'old album', 'prof', 'new album', 0),
      ],
      collection: [],
    });

    const old = resolve.play('Prof', 'Old Album', 'Kia Boy');
    expect(old.albumKey).toBe(resolve.play('Prof', 'New Album', 'X').albumKey);
    expect(old.collectionItem).toBeUndefined();
  });

  it('moves a play with a track mapping to another album, then merges that album', () => {
    const resolve = resolverWith({
      mapTrack: trackMapperFrom([
        {
          historyArtist: 'the format',
          historyAlbum: 'b-sides',
          historyTrack: 'time bomb (demo)',
          cacheArtist: 'The Format',
          cacheAlbum: 'Dog Problems (Bonus Track Version)',
          cacheTrack: 'Time Bomb',
          createdAt: 1,
        },
      ]),
    });

    const moved = resolve.play('The Format', 'B-Sides', 'Time Bomb (Demo)');
    const plain = resolve.play('The Format', 'Dog Problems', 'Time Bomb');

    expect(moved.trackKey).toBe(plain.trackKey);
    expect(moved.album).toBe('Dog Problems');
    expect(moved.track).toBe('Time Bomb');
    expect(moved.collectionItem).toBe(dogProblems);
  });

  it('says which album name a play was looked up under, after track mappings', () => {
    const resolve = resolverWith({
      mapTrack: trackMapperFrom([
        {
          historyArtist: 'the format',
          historyAlbum: 'b-sides',
          historyTrack: 'time bomb (demo)',
          cacheArtist: 'The Format',
          cacheAlbum: 'Dog Problems (Bonus Track Version)',
          cacheTrack: 'Time Bomb',
          createdAt: 1,
        },
      ]),
    });

    expect(
      resolve.play('The Format', 'B-Sides', 'Time Bomb (Demo)').albumSource
    ).toEqual({
      artist: 'The Format',
      album: 'Dog Problems (Bonus Track Version)',
    });
    expect(
      resolve.play('The Format', 'Dog Problems', 'Time Bomb').albumSource
    ).toEqual({ artist: 'The Format', album: 'Dog Problems' });
    expect(
      resolve.play('The Format', null, 'Time Bomb').albumSource
    ).toBeUndefined();
  });

  it('names the track mapping that placed a play', () => {
    const mapping = {
      historyArtist: 'the format',
      historyAlbum: 'b-sides',
      historyTrack: 'time bomb (demo)',
      cacheArtist: 'The Format',
      cacheAlbum: 'Dog Problems',
      cacheTrack: 'Time Bomb',
      createdAt: 1,
    };
    const resolve = resolverWith({ mapTrack: trackMapperFrom([mapping]) });

    expect(
      resolve.play('The Format', 'B-Sides', 'Time Bomb (Demo)').trackMapping
    ).toBe(mapping);
    expect(
      resolve.play('The Format', 'Dog Problems', 'Time Bomb').trackMapping
    ).toBeUndefined();
  });

  it('keeps a same-album rename on its album', () => {
    const resolve = resolverWith({
      mapTrack: trackMapperFrom([
        {
          historyArtist: 'prof',
          historyAlbum: 'old album',
          historyTrack: 'dirt work',
          cacheArtist: 'prof',
          cacheAlbum: 'old album',
          cacheTrack: 'Dirty Work',
          createdAt: 1,
        },
      ]),
    });

    const renamed = resolve.play('Prof', 'Old Album', 'Dirt Work');

    expect(renamed.track).toBe('Dirty Work');
    expect(renamed.trackKey).toBe(
      resolve.play('Prof', 'Old Album', 'Dirty Work').trackKey
    );
  });

  it('groups artist aliases together', () => {
    const resolve = resolverWith({
      resolveArtist: name =>
        name.toLowerCase() === 'the afghan whigs'
          ? 'afghan whigs'
          : name.toLowerCase(),
    });

    expect(
      resolve.play('The Afghan Whigs', 'Gentlemen', 'Debonair').trackKey
    ).toBe(resolve.play('Afghan Whigs', 'Gentlemen', 'Debonair').trackKey);
  });

  it('treats spellings of one track as one track', () => {
    const resolve = resolverWith();

    expect(resolve.play('Lice', 'Lice', 'Katz (feat. X)').trackKey).toBe(
      resolve.play('Lice', 'Lice', 'Katz').trackKey
    );
  });

  it('keeps unresolved plays apart from a real album called "Unknown album"', () => {
    const resolve = resolverWith();

    const unresolved = resolve.play('The Format', null, 'Time Bomb');
    const literal = resolve.play('The Format', 'Unknown album', 'Time Bomb');

    expect(unresolved.album).toBeNull();
    expect(unresolved.albumKey).toBeNull();
    expect(unresolved.collectionItem).toBeUndefined();
    expect(unresolved.trackKey).not.toBe(literal.trackKey);
  });

  it('keeps the same title on different albums apart', () => {
    const resolve = resolverWith();

    expect(
      resolve.play('The Format', 'Dog Problems', 'Time Bomb').trackKey
    ).not.toBe(resolve.play('The Format', 'Live', 'Time Bomb').trackKey);
  });

  it('resolves an album without a track', () => {
    const resolve = resolverWith();

    const album = resolve.album(
      'The Format',
      'Dog Problems (Bonus Track Version)'
    );

    expect(album.album).toBe('Dog Problems');
    expect(album.albumKey).toBe(
      resolve.play('The Format', 'Dog Problems', 'Time Bomb').albumKey
    );
    expect(album.collectionItem).toBe(dogProblems);
  });
});

describe('ownership precedence', () => {
  it('prefers an exact title over a spelling-tolerant one', () => {
    const deluxe = item(1, 'The Format', 'Dog Problems (Deluxe)');
    const standard = item(2, 'The Format', 'Dog Problems');
    const resolve = createPlayIdentityResolver({
      albumMappings: [],
      mapTrack: trackMapperFrom([]),
      resolveArtist: name => name.toLowerCase(),
      // Tolerant matching treats the deluxe edition as the same title
      collection: [deluxe, standard],
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase().replace(/\s*\(deluxe\)$/, '')}`,
    });

    expect(resolve.play('The Format', 'Dog Problems', 'X').collectionItem).toBe(
      standard
    );
    expect(
      resolve.play('The Format', 'Dog Problems (Deluxe)', 'X').collectionItem
    ).toBe(deluxe);
  });
});

describe('movesPlaysTo', () => {
  const toTheFormat = (artist: string) => artist.toLowerCase() === 'the format';
  const moving = (historyArtist: string, historyAlbum: string) =>
    createPlayIdentityResolver({
      albumMappings: [
        albumMapping('misc', 'odds', 'Teh Format', 'Odds And Ends', 9),
      ],
      mapTrack: trackMapperFrom([]),
      trackMappings: [
        {
          historyArtist,
          historyAlbum,
          historyTrack: 'time bomb',
          cacheArtist: 'The Format',
          cacheAlbum: 'Dog Problems',
          cacheTrack: 'Time Bomb',
          createdAt: 1,
        },
      ],
      resolveArtist: name => name.toLowerCase(),
      collection: [],
      fuzzyKey: (artist, album) => `${artist}|${album}`,
    }).movesPlaysTo(toTheFormat);

  it('matches the source artist the way track mappings do', () => {
    const could = moving('Teh Format!', 'singles');

    expect(could('teh format', 'singles')).toBe(true);
    expect(could('someone else', 'singles')).toBe(false);
    expect(could('teh format', null)).toBe(false);
  });

  it('matches a source named by the album a mapping merges into', () => {
    // Track mappings are also looked up under the merged album's name
    const could = moving('Teh Format', 'odds and ends');

    expect(could('misc', 'odds')).toBe(true);
  });
});

describe('ownedByArtist', () => {
  const blockhead = item(20948779, 'Aesop Rock, Blockhead', 'Garbology');
  const skelethon = item(4, 'Aesop Rock', 'Skelethon');
  const afghan = item(5, 'The Afghan Whigs (2)', 'Gentlemen');
  const resolve = createPlayIdentityResolver({
    albumMappings: [
      albumMapping(
        'aesop rock',
        'garbology',
        'Aesop Rock, Blockhead',
        'Garbology',
        20948779
      ),
      // Unlinked mappings never make anything owned
      albumMapping('aesop rock', 'none shall pass', 'x', 'y', 0),
    ],
    mapTrack: trackMapperFrom([]),
    resolveArtist: name =>
      name.toLowerCase() === 'the afghan whigs'
        ? 'afghan whigs'
        : name.toLowerCase(),
    collection: [blockhead, skelethon, afghan],
    fuzzyKey: (artist, album) =>
      `${artist.toLowerCase()}|${album.toLowerCase()}`,
  });

  it("counts the artist's own records and ones linked to them by a mapping", () => {
    expect(resolve.ownedByArtist('Aesop Rock')).toEqual([skelethon, blockhead]);
  });

  it('counts a record once even when the collection lists it twice', () => {
    const twice = createPlayIdentityResolver({
      albumMappings: [],
      mapTrack: trackMapperFrom([]),
      resolveArtist: name => name.toLowerCase(),
      // The cached collection can repeat items (stale page files)
      collection: [skelethon, { ...skelethon }],
      fuzzyKey: (artist, album) => `${artist}|${album}`,
    });

    expect(twice.ownedByArtist('Aesop Rock')).toHaveLength(1);
  });

  it('follows artist aliases and ignores Discogs number suffixes', () => {
    expect(resolve.ownedByArtist('Afghan Whigs')).toEqual([afghan]);
  });

  it('is empty for an artist with nothing owned', () => {
    expect(resolve.ownedByArtist('Lice')).toEqual([]);
  });
});

describe('linked ownership', () => {
  it('a link on any version of a merged album beats a name match', () => {
    const copy1 = item(1, 'The Format', 'Dog Problems');
    const copy2 = item(2, 'The Format', 'Dog Problems');
    const resolve = createPlayIdentityResolver({
      albumMappings: [
        albumMapping(
          'the format',
          'dog problems (bonus track version)',
          'The Format',
          'Dog Problems',
          2
        ),
      ],
      mapTrack: trackMapperFrom([]),
      resolveArtist: name => name.toLowerCase(),
      collection: [copy1, copy2],
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase()}`,
    });

    expect(resolve.album('The Format', 'Dog Problems').collectionItem).toBe(
      copy2
    );
  });
});

describe('record keys and collaboration suffixes', () => {
  const base = {
    mapTrack: trackMapperFrom([]),
    resolveArtist: (name: string) => name.toLowerCase(),
    fuzzyKey: (artist: string, album: string) =>
      `${artist.toLowerCase()}|${album.toLowerCase()}`,
  };

  it("keeps two records apart when one's name is mapped to the other", () => {
    const record = item(1, 'Band', 'Record');
    const box = item(2, 'Band', 'Record Deluxe Box');
    const resolve = createPlayIdentityResolver({
      ...base,
      albumMappings: [
        albumMapping('band', 'record', 'Band', 'Record Deluxe Box', 2),
      ],
      collection: [record, box],
    });

    expect(resolve.recordKey(record)).not.toBe(resolve.recordKey(box));
    expect(resolve.play('band', 'record', 'Song').collectionItem).toBe(box);
  });

  it('matches a collaboration whose Discogs names all carry number suffixes', () => {
    const split = item(1, 'A (2), B (3)', 'Split');
    const resolve = createPlayIdentityResolver({
      ...base,
      albumMappings: [],
      collection: [split],
    });

    expect(resolve.play('a, b', 'split', 'Song').collectionItem).toBe(split);
  });
});

describe('track mappings across album versions', () => {
  it('a merge saved under one version applies to plays on every version', () => {
    const merge = {
      historyArtist: 'the format',
      historyAlbum: 'dog problems',
      historyTrack: 'time bomb (live)',
      cacheArtist: 'the format',
      cacheAlbum: 'dog problems',
      cacheTrack: 'Time Bomb',
      createdAt: 1,
    };
    const resolve = resolverWith({
      mapTrack: trackMapperFrom([merge]),
      trackMappings: [merge],
    });

    // Scrobbled on the bonus-track version; the merge was saved on the plain one
    const played = resolve.play(
      'The Format',
      'Dog Problems (Bonus Track Version)',
      'Time Bomb (Live)'
    );

    expect(played.track).toBe('Time Bomb');
    expect(played.trackKey).toBe(
      resolve.play('The Format', 'Dog Problems', 'Time Bomb').trackKey
    );
  });
});

describe('collaboration credits', () => {
  it('a record credited to several artists owns the same album under one of them', () => {
    const garbology = item(1, 'Aesop Rock, Blockhead', 'Garbology');
    const resolve = createPlayIdentityResolver({
      albumMappings: [],
      mapTrack: trackMapperFrom([]),
      resolveArtist: name => name.toLowerCase(),
      collection: [garbology],
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase()}`,
    });

    expect(resolve.play('Aesop Rock', 'Garbology', 'X').collectionItem).toBe(
      garbology
    );
    expect(resolve.play('Blockhead', 'Garbology', 'X').collectionItem).toBe(
      garbology
    );
    // Another title by one of them is not this record
    expect(
      resolve.play('Aesop Rock', 'Skelethon', 'X').collectionItem
    ).toBeUndefined();
  });
});

describe('movesPlaysTo with merges saved on another version', () => {
  it('sees a play another version of the album sends to the target', () => {
    // A/Version merged into B/Base; a track mapping saved on A/Version moves
    // the song to C. B/Base's play of the song therefore counts as C.
    const move = {
      historyArtist: 'a',
      historyAlbum: 'version',
      historyTrack: 'song',
      cacheArtist: 'c',
      cacheAlbum: 'elsewhere',
      cacheTrack: 'Song',
      createdAt: 1,
    };
    const resolve = createPlayIdentityResolver({
      albumMappings: [albumMapping('a', 'version', 'b', 'base', 0)],
      mapTrack: trackMapperFrom([move]),
      trackMappings: [move],
      resolveArtist: name => name.toLowerCase(),
      collection: [],
      fuzzyKey: (artist, album) => `${artist}|${album}`,
    });

    expect(resolve.play('b', 'base', 'song').artist).toBe('c');
    expect(resolve.movesPlaysTo(name => name === 'c')('b', 'base')).toBe(true);
  });
});

describe('ownedCopies (every record you own of an album)', () => {
  const base = {
    mapTrack: trackMapperFrom([]),
    resolveArtist: (name: string) => name.toLowerCase(),
    fuzzyKey: (artist: string, album: string) =>
      `${artist.toLowerCase().replace(/\s*\(\d+\)$/, '')}|${album.toLowerCase()}`,
  };

  it('lists every pressing, the one a mapping links first', () => {
    const pressing1 = item(1, 'Weezer', 'Pinkerton');
    const pressing2 = item(2, 'Weezer', 'Pinkerton');
    const resolve = createPlayIdentityResolver({
      ...base,
      albumMappings: [
        albumMapping('weezer', 'pinkerton (deluxe)', 'Weezer', 'Pinkerton', 2),
      ],
      collection: [pressing1, pressing2],
    });

    expect(resolve.ownedCopies('Weezer', 'Pinkerton')).toEqual([
      pressing2,
      pressing1,
    ]);
    // Opened under a merged version's name: the same records
    expect(resolve.ownedCopies('weezer', 'pinkerton (deluxe)')).toEqual([
      pressing2,
      pressing1,
    ]);
  });

  it('includes a pressing credited with a Discogs number suffix', () => {
    const plain = item(1, 'Luna', 'Penthouse');
    const suffixed = item(2, 'Luna (5)', 'Penthouse');
    const resolve = createPlayIdentityResolver({
      ...base,
      albumMappings: [],
      collection: [plain, suffixed],
    });

    expect(resolve.ownedCopies('Luna', 'Penthouse')).toEqual([plain, suffixed]);
  });

  it('includes a record a mapping links under another artist', () => {
    const blockhead = item(3, 'Aesop Rock, Blockhead', 'Garbology');
    const resolve = createPlayIdentityResolver({
      ...base,
      albumMappings: [
        albumMapping(
          'aesop rock',
          'garbology',
          'Aesop Rock, Blockhead',
          'Garbology',
          3
        ),
      ],
      collection: [blockhead],
    });

    expect(resolve.ownedCopies('Aesop Rock', 'Garbology')).toEqual([blockhead]);
  });

  it('leaves out other albums, the same title by another artist and repeats', () => {
    const record = item(1, 'Band', 'Record');
    const resolve = createPlayIdentityResolver({
      ...base,
      albumMappings: [],
      collection: [
        record,
        { ...record },
        item(2, 'Band', 'Other Record'),
        item(3, 'Someone Else', 'Record'),
      ],
    });

    expect(resolve.ownedCopies('Band', 'Record')).toEqual([record]);
  });

  it('is empty for an album you do not own', () => {
    const resolve = createPlayIdentityResolver({
      ...base,
      albumMappings: [],
      collection: [item(1, 'Band', 'Record')],
    });

    expect(resolve.ownedCopies('Band', 'Nope')).toEqual([]);
  });

  it("opened under a spelling that only matches loosely, still lists the owner's other pressings", () => {
    const record = item(1, 'Band', 'Record');
    const deluxe = item(2, 'Band', 'Record (Deluxe Edition)');
    const resolve = createPlayIdentityResolver({
      ...base,
      // Edition notes don't count, like the real spelling-tolerant key
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase().replace(/\s*\((deluxe edition|remastered)\)$/, '')}`,
      albumMappings: [
        albumMapping('band', 'record (deluxe edition)', 'Band', 'Record', 1),
      ],
      collection: [record, deluxe],
    });

    expect(resolve.ownedCopies('Band', 'Record')).toEqual([record, deluxe]);
    expect(resolve.ownedCopies('Band', 'Record (Remastered)')).toEqual([
      record,
      deluxe,
    ]);
  });
});

describe('merged album owned through a respelled version', () => {
  const makeOut = item(1790117, 'The Rosebuds', 'The Rosebuds Make Out');
  // Exact names only, so only the merged album can tie the versions to the
  // record
  const resolverFor = (
    albumMappings: AlbumMapping[],
    collection: CollectionItem[]
  ) =>
    createPlayIdentityResolver({
      albumMappings,
      mapTrack: trackMapperFrom([]),
      resolveArtist: name => name.toLowerCase(),
      collection,
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase()}`,
    });

  it('every version shares the record one version spells differently', () => {
    const resolve = resolverFor(
      [
        albumMapping(
          'the rosebuds',
          'therosebudsmakeout',
          'the rosebuds',
          'make out',
          0
        ),
      ],
      [makeOut]
    );

    expect(
      resolve.play('the rosebuds', 'therosebudsmakeout', 'Back to Boston')
        .collectionItem
    ).toBe(makeOut);
    expect(
      resolve.play('the rosebuds', 'make out', 'Back to Boston').collectionItem
    ).toBe(makeOut);
  });

  it('two copies of the same record still count as one owner', () => {
    const second = item(2, 'The Rosebuds', 'The Rosebuds Make Out');
    const resolve = resolverFor(
      [
        albumMapping(
          'the rosebuds',
          'therosebudsmakeout',
          'the rosebuds',
          'make out',
          0
        ),
      ],
      [makeOut, second]
    );

    expect(
      resolve.play('the rosebuds', 'make out', 'Back to Boston').collectionItem
    ).toBe(makeOut);
  });

  it('picks no owner from versions that spell out two different records', () => {
    const alpha = item(1, 'Band', 'Alpha Beta');
    const gamma = item(2, 'Band', 'Gamma Delta');
    const mappings = [
      albumMapping('band', 'alphabeta', 'band', 'other', 0),
      albumMapping('band', 'gammadelta', 'band', 'other', 0),
    ];

    for (const resolve of [
      resolverFor(mappings, [alpha, gamma]),
      resolverFor([...mappings].reverse(), [gamma, alpha]),
    ]) {
      expect(
        resolve.play('band', 'other', 'Song').collectionItem
      ).toBeUndefined();
    }
  });

  it('keeps edition words: a remaster merged into an album is not the deluxe record', () => {
    const deluxe = item(3, 'Band', 'Album (Deluxe Edition)');
    const resolve = resolverFor(
      [albumMapping('band', 'album remastered', 'band', 'album', 0)],
      [deluxe]
    );

    expect(
      resolve.play('band', 'album', 'Song').collectionItem
    ).toBeUndefined();
    expect(
      resolve.play('band', 'album remastered', 'Song').collectionItem
    ).toBeUndefined();
  });

  it("a version's own exact name still finds its own record", () => {
    const plain = item(4, 'The Rosebuds', 'Make Out');
    const resolve = resolverFor(
      [
        albumMapping(
          'the rosebuds',
          'therosebudsmakeout',
          'the rosebuds',
          'make out',
          0
        ),
      ],
      [makeOut, plain]
    );

    expect(
      resolve.play('the rosebuds', 'make out', 'Back to Boston').collectionItem
    ).toBe(plain);
  });

  it('the shared owner beats a loose spelling match of one version', () => {
    const remaster = item(5, 'The Rosebuds', 'Make Out (Remastered)');
    const resolve = createPlayIdentityResolver({
      albumMappings: [
        albumMapping(
          'the rosebuds',
          'therosebudsmakeout',
          'the rosebuds',
          'make out',
          0
        ),
      ],
      mapTrack: trackMapperFrom([]),
      resolveArtist: name => name.toLowerCase(),
      collection: [remaster, makeOut],
      // Loose, like the real one: drops edition words
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase().replace(/\s*\(remastered\)$/, '')}`,
    });

    expect(
      resolve.play('the rosebuds', 'make out', 'Back to Boston').collectionItem
    ).toBe(makeOut);
  });

  it('never owns a play with no album', () => {
    const resolve = resolverFor(
      [
        albumMapping(
          'the rosebuds',
          'therosebudsmakeout',
          'the rosebuds',
          'make out',
          0
        ),
      ],
      [makeOut]
    );

    expect(
      resolve.play('the rosebuds', null, 'Back to Boston').collectionItem
    ).toBeUndefined();
  });
});

describe('compound credits (artistKeys)', () => {
  const garbology = item(1, 'Aesop Rock, Blockhead', 'Garbology');
  const skelethon = item(2, 'Aesop Rock', 'Skelethon');
  const askAnyone = item(
    3,
    'Aesop Rock, Homeboy Sandman, Lice (9)',
    'Ask Anyone'
  );
  const sameMan = item(4, 'The Genius, GZA', 'Liquid Swords');
  const andWeAreHere = item(5, 'M Slago, Homeboy Sandman', 'And We Are Here');
  // Configured splits (compound artist mappings), by lowercased credit
  const splits: Record<string, string[]> = {
    'aesop rock, blockhead': ['aesop rock', 'blockhead'],
    'aesop rock, homeboy sandman, lice': [
      'aesop rock',
      'homeboy sandman',
      'lice',
    ],
    // Two names of one artist collapse to one key
    'the genius, gza': ['gza'],
    'm slago, homeboy sandman': ['m slago', 'homeboy sandman'],
  };
  const resolve = createPlayIdentityResolver({
    albumMappings: [
      albumMapping(
        'aesop rock',
        'garbology',
        'Aesop Rock, Blockhead',
        'Garbology',
        1
      ),
      albumMapping(
        'lice',
        'ask anyone',
        askAnyone.release.artist,
        'Ask Anyone',
        3
      ),
    ],
    mapTrack: trackMapperFrom([
      {
        historyArtist: 'aesop rock',
        historyAlbum: 'skelethon',
        historyTrack: 'moved',
        cacheArtist: 'Aesop Rock, Blockhead',
        cacheAlbum: 'Garbology',
        cacheTrack: 'Moved',
        createdAt: 1,
      },
    ]),
    trackMappings: [
      {
        historyArtist: 'aesop rock',
        historyAlbum: 'skelethon',
        historyTrack: 'moved',
        cacheArtist: 'Aesop Rock, Blockhead',
        cacheAlbum: 'Garbology',
        cacheTrack: 'Moved',
        createdAt: 1,
      },
    ],
    resolveArtist: name =>
      name.toLowerCase() === 'the genius' ? 'gza' : name.toLowerCase(),
    splitCredit: name => splits[name.toLowerCase().replace(/\s*\(\d+\)/g, '')],
    collection: [garbology, skelethon, askAnyone, sameMan, andWeAreHere],
    fuzzyKey: (artist, album) =>
      `${artist.toLowerCase()}|${album.toLowerCase()}`,
  });

  it('a play scrobbled under a split credit counts for each artist', () => {
    const p = resolve.play(
      'M Slago, Homeboy Sandman',
      'And We Are Here',
      'Visitor'
    );

    expect(p.artistKeys).toEqual(['m slago', 'homeboy sandman']);
    // Albums and tracks still group under the credit
    expect(p.artistKey).toBe('m slago, homeboy sandman');
  });

  it('a play that is not split counts for its own artist', () => {
    expect(
      resolve.play('Aesop Rock', 'Skelethon', 'Zero Dark Thirty').artistKeys
    ).toEqual(['aesop rock']);
  });

  it("a play that lands on a split record counts for the record's artists", () => {
    // Scrobbled as Aesop Rock (an artist mapping), linked by an album mapping
    expect(
      resolve.play('Aesop Rock', 'Garbology', 'Jazz Hands').artistKeys
    ).toEqual(['aesop rock', 'blockhead']);
    // Matched by its title under one of its artists
    expect(
      resolve.play('Blockhead', 'Garbology', 'Jazz Hands').artistKeys
    ).toEqual(['aesop rock', 'blockhead']);
  });

  it("the record's artists replace a scrobbled artist who isn't one of them", () => {
    const p = resolve.play('Lice', 'Ask Anyone', 'Ask Anyone');

    expect(p.collectionItem).toBe(askAnyone);
    expect(p.artistKeys).toEqual(['aesop rock', 'homeboy sandman', 'lice']);
  });

  it('two names of one artist count once', () => {
    expect(
      resolve.play('The Genius, GZA', 'Liquid Swords', 'Duel').artistKeys
    ).toEqual(['gza']);
  });

  it('a track mapping that moves a play onto a split record credits its artists', () => {
    expect(resolve.play('aesop rock', 'skelethon', 'moved').artistKeys).toEqual(
      ['aesop rock', 'blockhead']
    );
  });

  it('a play with no album by a split credit counts for each artist', () => {
    expect(
      resolve.play('Aesop Rock, Blockhead', null, 'Loose').artistKeys
    ).toEqual(['aesop rock', 'blockhead']);
  });

  it('an album identity carries the same credit', () => {
    expect(resolve.album('aesop rock', 'garbology').artistKeys).toEqual([
      'aesop rock',
      'blockhead',
    ]);
    expect(resolve.album('aesop rock', 'skelethon').artistKeys).toEqual([
      'aesop rock',
    ]);
  });

  it('a split record is owned by each of its artists, played or not', () => {
    expect(resolve.ownedByArtist('Homeboy Sandman')).toEqual(
      expect.arrayContaining([askAnyone, andWeAreHere])
    );
    expect(resolve.ownedByArtist('Blockhead')).toEqual([garbology]);
    expect(resolve.ownedByArtist('M Slago')).toEqual([andWeAreHere]);
  });

  it('without splits every play counts for its own artist only', () => {
    const plain = createPlayIdentityResolver({
      albumMappings: [],
      mapTrack: trackMapperFrom([]),
      resolveArtist: name => name.toLowerCase(),
      collection: [garbology],
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase()}`,
    });

    expect(
      plain.play('Aesop Rock, Blockhead', 'Garbology', 'X').artistKeys
    ).toEqual(['aesop rock, blockhead']);
    expect(plain.ownedByArtist('Blockhead')).toEqual([]);
  });

  describe('mayCredit (which history albums can count for an artist)', () => {
    const forBlockhead = resolve.mayCredit('blockhead');

    it('accepts an album scrobbled under a split credit', () => {
      expect(
        resolve.mayCredit('homeboy sandman')(
          'M Slago, Homeboy Sandman',
          'And We Are Here'
        )
      ).toBe(true);
    });

    it('accepts an album that lands on a split record', () => {
      expect(forBlockhead('aesop rock', 'garbology')).toBe(true);
    });

    it('accepts an album a track mapping moves plays from', () => {
      expect(forBlockhead('aesop rock', 'skelethon')).toBe(true);
    });

    it('rejects an album by an artist with no moves onto the record', () => {
      expect(forBlockhead('homeboy sandman', 'humble pi')).toBe(false);
    });

    it('accepts plays with no album by a split credit', () => {
      expect(forBlockhead('Aesop Rock, Blockhead', null)).toBe(true);
      expect(forBlockhead('aesop rock', null)).toBe(false);
    });
  });
});

describe('a link that credits the plays to the record’s artist', () => {
  // A streaming service scrobbled Run The Jewels' RTJ4 as El-P's
  const rtj4 = item(15872784, 'Run The Jewels', 'Run The Jewels 4');
  const cancer4Cure = item(3657694, 'EL-P', 'Cancer 4 Cure');
  const misnamed: AlbumMapping = {
    ...albumMapping(
      'el-p',
      'rtj4',
      'Run The Jewels',
      'Run The Jewels 4',
      15872784
    ),
    sameArtist: false,
    creditRecordArtist: true,
  };
  const resolve = resolverWith({
    albumMappings: [
      misnamed,
      albumMapping(
        'run the jewels',
        'rtj4',
        'Run The Jewels',
        'Run The Jewels 4',
        15872784
      ),
    ],
    collection: [rtj4, cancer4Cure],
  });

  it("counts those plays for the record's artist, as the record", () => {
    const p = resolve.play('El-P', 'RTJ4', 'ooh la la');
    expect(p.artist).toBe('Run The Jewels');
    expect(p.artistKey).toBe('run the jewels');
    expect(p.artistKeys).toEqual(['run the jewels']);
    expect(p.collectionItem).toBe(rtj4);
    // The same track as the plays scrobbled under Run The Jewels
    expect(p.trackKey).toBe(
      resolve.play('Run The Jewels', 'RTJ4', 'ooh la la').trackKey
    );
    // What was scrobbled stays known, for fixing it again
    expect(p.albumSource).toEqual({ artist: 'El-P', album: 'RTJ4' });
  });

  it("leaves the plays' artist's other albums with them", () => {
    const p = resolve.play('El-P', 'Cancer 4 Cure', 'tougher colder killer');
    expect(p.artistKeys).toEqual(['el-p']);
    expect(resolve.album('El-P', 'RTJ4').artistKeys).toEqual([
      'run the jewels',
    ]);
  });

  it("doesn't make the record one of the plays' artist's records", () => {
    expect(resolve.ownedByArtist('El-P')).toEqual([cancer4Cure]);
    expect(resolve.ownedByArtist('Run The Jewels')).toEqual([rtj4]);
    expect(resolve.mayCredit('el-p')('el-p', 'rtj4')).toBe(false);
    expect(resolve.mayCredit('run the jewels')('el-p', 'rtj4')).toBe(true);
  });

  it('only on that link: a different-artists link keeps the plays’ artist', () => {
    const different = resolverWith({
      albumMappings: [{ ...misnamed, creditRecordArtist: undefined }],
      collection: [rtj4, cancer4Cure],
    });
    const p = different.play('El-P', 'RTJ4', 'ooh la la');
    expect(p.artistKeys).toEqual(['el-p']);
    expect(p.collectionItem).toBe(rtj4);
  });
});

it("credits the record's artist even when the collection isn't loaded", () => {
  const resolve = resolverWith({
    albumMappings: [
      {
        ...albumMapping(
          'el-p',
          'rtj4',
          'Run The Jewels',
          'Run The Jewels 4',
          1
        ),
        sameArtist: false,
        creditRecordArtist: true,
      },
    ],
    collection: [],
  });
  expect(resolve.play('El-P', 'RTJ4', 'ooh la la').artistKeys).toEqual([
    'run the jewels',
  ]);
});

it("credits the record's artist by its Last.fm name, Discogs number and all", () => {
  const resolve = resolverWith({
    albumMappings: [
      {
        ...albumMapping('someone', 'x', 'Destroyer (4)', 'Kaputt', 1),
        sameArtist: false,
        creditRecordArtist: true,
      },
    ],
    collection: [],
    lastfmArtistOf: name =>
      name === 'Destroyer (4)' ? 'Destroyer (band)' : name,
  });
  expect(resolve.play('someone', 'x', 'kaputt').artist).toBe(
    'Destroyer (band)'
  );
});
