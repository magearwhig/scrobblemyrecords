import { createGenreResolver } from '../../../src/backend/services/genres/genreResolver';
import { createPlayIdentityResolver } from '../../../src/backend/services/playIdentity';
import { CollectionItem } from '../../../src/shared/types';

const record = (id: number, artist: string, title: string): CollectionItem =>
  ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: { id, title, artist, format: [], label: [], resource_url: '' },
  }) as CollectionItem;

type Row = [CollectionItem, string[] | undefined];

function setup(
  rows: Row[],
  options: {
    tags?: Record<string, string[]>;
    artists?: Record<string, string[]>;
    albums?: Array<{ artist: string; album: string; genres: string[] }>;
    split?: Record<string, string[]>;
  } = {}
) {
  const collection = rows.map(([item]) => item);
  const byId = new Map(rows.map(([item, genres]) => [item.release.id, genres]));
  const identity = createPlayIdentityResolver({
    albumMappings: [],
    mapTrack: (artist, album, track) => ({
      artist,
      album,
      track,
      mapping: null,
    }),
    resolveArtist: name => name.toLowerCase(),
    collection,
    fuzzyKey: (artist, album) =>
      `${artist.toLowerCase()}|${album.toLowerCase()}`,
    splitCredit: credit => options.split?.[credit.toLowerCase()],
  });
  const genres = createGenreResolver({
    identity,
    collection,
    genresOfRelease: id => byId.get(id),
    tagGenresOf: key => options.tags?.[key],
    overrides: [
      ...Object.entries(options.artists ?? {}).map(([artist, list]) => ({
        artist,
        genres: list,
        setAt: 1,
      })),
      ...(options.albums ?? []).map(o => ({ ...o, setAt: 1 })),
    ],
  });
  return {
    genres,
    of: (artist: string, album: string | null) =>
      genres.of(identity.play(artist, album, 'Song')),
  };
}

describe('genre resolver', () => {
  it("trusts an owned record's only genre, whatever the artist's others are", () => {
    const { of } = setup([
      [record(1, 'Band', 'Rap Album'), ['Hip Hop']],
      [record(2, 'Band', 'Rock Album'), ['Rock']],
      [record(3, 'Band', 'Rock Album 2'), ['Rock']],
      [record(4, 'Band', 'Rock Album 3'), ['Rock']],
    ]);

    expect(of('Band', 'Rap Album')).toEqual({
      genres: ['Hip Hop'],
      source: 'record',
    });
  });

  it("keeps a many-genre record's genres only where the artist's records back them", () => {
    // James Blake: Overgrown is tagged Hip Hop too, his other records aren't
    const { of } = setup([
      [
        record(1, 'James Blake', 'Overgrown'),
        ['Electronic', 'Hip Hop', 'Funk / Soul'],
      ],
      [record(2, 'James Blake', 'James Blake'), ['Electronic']],
      [record(3, 'James Blake', 'Playing Robots'), ['Electronic']],
    ]);

    expect(of('James Blake', 'Overgrown')?.genres).toEqual(['Electronic']);
  });

  it('a third of the artist is enough backing', () => {
    const { of } = setup([
      [record(1, 'WHY?', 'Alopecia'), ['Hip Hop', 'Pop', 'Rock', 'Jazz']],
      [record(2, 'WHY?', 'Moh Lhean'), ['Hip Hop']],
      [record(3, 'WHY?', 'Aokohio'), ['Rock']],
    ]);

    expect(of('WHY?', 'Alopecia')?.genres).toEqual(['Hip Hop', 'Rock']);
  });

  it("an album you don't own, or no album, takes the artist's main genre", () => {
    const { of } = setup([
      [record(1, 'Aesop Rock', 'Skelethon'), ['Hip Hop']],
      [record(2, 'Aesop Rock', 'Labor Days'), ['Hip Hop', 'Electronic']],
    ]);
    const main = { genres: ['Hip Hop'], source: 'artist-records' };

    expect(of('Aesop Rock', 'Float')).toEqual(main);
    expect(of('Aesop Rock', null)).toEqual(main);
  });

  it("without a genre on half an artist's records, their biggest ones", () => {
    const { of } = setup([
      [record(1, 'Mix', 'One'), ['Hip Hop', 'Rock', 'Pop']],
      [record(2, 'Mix', 'Two'), ['Hip Hop', 'Rock', 'Jazz']],
    ]);

    expect(of('Mix', null)?.genres).toEqual(['Hip Hop', 'Rock']);
  });

  it("uses Last.fm tags for artists you own nothing by; otherwise it doesn't know", () => {
    const { of, genres } = setup([], { tags: { 'big boi': ['Hip Hop'] } });

    expect(of('Big Boi', 'Boomiverse')).toEqual({
      genres: ['Hip Hop'],
      source: 'lastfm',
    });
    expect(of('Nobody', 'Album')).toBeNull();
    expect(genres.needsTags('nobody')).toBe(true);
  });

  it('backs a lone many-genre record with Last.fm tags when it can', () => {
    const rows: Row[] = [
      [
        record(1, 'Gorillaz', 'The Mountain'),
        ['Electronic', 'Hip Hop', 'Rock', 'Funk / Soul', 'Pop'],
      ],
    ];

    expect(
      setup(rows, { tags: { gorillaz: ['Electronic', 'Rock'] } }).of(
        'Gorillaz',
        'The Mountain'
      )?.genres
    ).toEqual(['Electronic', 'Rock']);
    // Nothing says which are wrong yet: the record's own genres
    expect(setup(rows).of('Gorillaz', 'The Mountain')?.genres).toHaveLength(5);
    expect(setup(rows).genres.needsTags('gorillaz')).toBe(true);
  });

  it('another copy of the album speaks for one without genres', () => {
    const { of } = setup([
      [record(1, 'Band', 'Album'), undefined],
      [record(2, 'Band', 'Album'), ['Jazz']],
    ]);

    expect(of('Band', 'Album')).toEqual({ genres: ['Jazz'], source: 'record' });
  });

  it('your genre for an album wins, then yours for the artist', () => {
    const rows: Row[] = [
      [record(1, 'WHY?', 'Alopecia'), ['Hip Hop']],
      [record(2, 'WHY?', 'Aokohio'), ['Rock']],
    ];
    const { of } = setup(rows, {
      artists: { 'WHY?': ['Rock'] },
      albums: [{ artist: 'why?', album: 'alopecia', genres: ['Hip Hop'] }],
    });

    expect(of('WHY?', 'Alopecia')).toEqual({
      genres: ['Hip Hop'],
      source: 'album-override',
    });
    expect(of('WHY?', 'Aokohio')).toEqual({
      genres: ['Rock'],
      source: 'artist-override',
    });
    expect(of('WHY?', null)?.source).toBe('artist-override');
  });

  it("counts records under Discogs' numbered name for the artist", () => {
    const { of } = setup([
      [record(1, 'Band (2)', 'Both'), ['Rock', 'Hip Hop', 'Pop', 'Jazz']],
      [record(2, 'Band (2)', 'Loud'), ['Rock']],
    ]);

    expect(of('Band', 'Both')?.genres).toEqual(['Rock']);
    expect(of('Band', 'Elsewhere')?.genres).toEqual(['Rock']);
  });

  it('your genre for a record covers every version that plays as it', () => {
    const collection = [record(1, 'Band', 'One')];
    const identity = createPlayIdentityResolver({
      albumMappings: [],
      mapTrack: (artist, album, track) => ({
        artist,
        album,
        track,
        mapping: null,
      }),
      resolveArtist: name => name.toLowerCase(),
      collection,
      // Spelling-tolerant: edition words don't count
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase().replace(/ \(.*\)/, '')}`,
    });
    const genres = createGenreResolver({
      identity,
      collection,
      genresOfRelease: () => ['Rock'],
      tagGenresOf: () => undefined,
      overrides: [{ artist: 'Band', album: 'One', genres: ['Pop'], setAt: 1 }],
    });

    expect(
      genres.of(identity.play('Band', 'One (Deluxe Edition)', 'Song'))
    ).toEqual({ genres: ['Pop'], source: 'album-override' });
  });

  it('of two corrections for one artist, the newer wins', () => {
    const collection: CollectionItem[] = [];
    const identity = createPlayIdentityResolver({
      albumMappings: [],
      mapTrack: (artist, album, track) => ({
        artist,
        album,
        track,
        mapping: null,
      }),
      resolveArtist: name => name.toLowerCase().replace('!', ''),
      collection,
      fuzzyKey: (artist, album) => `${artist}|${album}`,
    });
    const genres = createGenreResolver({
      identity,
      collection,
      genresOfRelease: () => undefined,
      tagGenresOf: () => undefined,
      overrides: [
        { artist: 'Hello!', genres: ['Pop'], setAt: 20 },
        { artist: 'Hello', genres: ['Jazz'], setAt: 10 },
      ],
    });

    expect(genres.of(identity.play('Hello', null, 'Song'))?.genres).toEqual([
      'Pop',
    ]);
  });

  it('a collaboration is backed by any of its artists', () => {
    const split = {
      'rapper, singer': ['rapper', 'singer'],
    };
    const rows: Row[] = [
      [record(1, 'Rapper, Singer', 'Together'), ['Hip Hop', 'Pop']],
      [record(2, 'Rapper', 'Solo'), ['Hip Hop']],
      [record(3, 'Singer', 'Solo 2'), ['Pop']],
    ];

    expect(
      setup(rows, { split }).of('Rapper, Singer', 'Together')?.genres
    ).toEqual(['Hip Hop', 'Pop']);
    // No album: both artists' genres, one corrected by you
    expect(
      setup(rows, { split, artists: { Singer: ['Rock'] } }).of(
        'Rapper, Singer',
        null
      )?.genres
    ).toEqual(['Hip Hop', 'Rock']);
  });

  it('a Various Artists record speaks for itself, never for "Various"', () => {
    const { of, genres } = setup([
      [record(1, 'Various', 'Rap Comp'), ['Hip Hop']],
    ]);

    expect(of('Various', 'Rap Comp')?.genres).toEqual(['Hip Hop']);
    expect(of('Various', 'Another Comp')).toBeNull();
    expect(genres.needsTags('various')).toBe(false);
  });

  it('counts copies of one release once', () => {
    const twice = record(1, 'Band', 'A');
    const { of } = setup([
      [twice, ['Hip Hop', 'Rock', 'Pop', 'Jazz']],
      [{ ...twice, id: 99 }, ['Hip Hop', 'Rock', 'Pop', 'Jazz']],
      [record(2, 'Band', 'B'), ['Rock']],
    ]);

    expect(of('Band', null)?.genres).toEqual(['Rock']);
  });
});
