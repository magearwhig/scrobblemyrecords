import { createPlayIdentityResolver } from '../../../src/backend/services/playIdentity';
import { buildSongTable } from '../../../src/backend/services/playlists/playlistSongs';
import { TrackMapper } from '../../../src/backend/services/trackMappingService';
import {
  AlbumMapping,
  CollectionItem,
  ScrobbleHistoryIndex,
  Track,
} from '../../../src/shared/types';

const item = (
  id: number,
  artist: string,
  title: string,
  year?: number
): CollectionItem => ({
  id,
  release: {
    id,
    title,
    artist,
    year,
    format: ['Vinyl'],
    label: [],
    resource_url: '',
  },
  date_added: '2024-01-01T00:00:00Z',
});

const plays = (n: number, track: string, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ timestamp: 1000 + from + i, track }));

const noTrackMappings: TrackMapper = (artist, album, track) => ({
  artist,
  album,
  track,
  mapping: null,
});

// Garbology is credited to Aesop Rock and Blockhead (split by a compound
// mapping); Skelethon is Aesop Rock's own; The Impossible Kid isn't owned
const garbology = item(1, 'Aesop Rock, Blockhead', 'Garbology', 2021);
const skelethon = item(2, 'Aesop Rock', 'Skelethon', 2012);
const compilation = item(3, 'Various', 'Def Jux Presents', 2001);
const tracklists: Record<number, Track[]> = {
  1: [
    { position: '', title: 'Side A' },
    { position: 'A1', title: 'Jazz Hands' },
    { position: 'A2', title: 'Wolf Piss' },
  ],
  2: [
    { position: 'A1', title: 'Leisureforce' },
    { position: 'A2', title: 'Zero Dark Thirty' },
  ],
  3: [
    { position: 'A1', title: 'Daylight', artist: 'Aesop Rock' },
    { position: 'A2', title: 'Something Else', artist: 'Mr. Lif' },
  ],
};

const index = {
  albums: {
    // Jazz Hands: 3 plays as Aesop Rock's, 2 as the collaboration's
    'aesop rock|garbology': {
      lastPlayed: 1002,
      playCount: 3,
      plays: plays(3, 'Jazz Hands'),
    },
    'aesop rock, blockhead|garbology': {
      lastPlayed: 1011,
      playCount: 2,
      plays: plays(2, 'Jazz Hands', 10),
    },
    // Zero Dark Thirty on the LP and on a single: one song, 4 plays
    'aesop rock|skelethon': {
      lastPlayed: 1020,
      playCount: 3,
      plays: plays(3, 'Zero Dark Thirty [Explicit]', 20),
    },
    'aesop rock|zero dark thirty - single': {
      lastPlayed: 1030,
      playCount: 1,
      plays: plays(1, 'Zero Dark Thirty', 30),
    },
    // Played, not owned
    'aesop rock|the impossible kid': {
      lastPlayed: 1040,
      playCount: 2,
      plays: plays(2, 'Rings', 40),
    },
    // Someone else
    'mr. lif|i phantom': {
      lastPlayed: 1050,
      playCount: 1,
      plays: plays(1, 'Live From The Plantation', 50),
    },
  },
  unresolved: {
    // No album: still a play of the song
    'aesop rock': {
      lastPlayed: 1060,
      playCount: 1,
      plays: plays(1, 'Rings', 60),
    },
  },
} as unknown as ScrobbleHistoryIndex;

const resolver = (albumMappings: AlbumMapping[] = []) =>
  createPlayIdentityResolver({
    albumMappings,
    mapTrack: noTrackMappings,
    resolveArtist: name => name.toLowerCase(),
    collection: [garbology, skelethon, compilation],
    fuzzyKey: (artist, album) =>
      `${artist.toLowerCase()}|${album.toLowerCase()}`,
    splitCredit: credit =>
      credit.toLowerCase() === 'aesop rock, blockhead'
        ? ['aesop rock', 'blockhead']
        : undefined,
  });

const build = (artists?: string[]) =>
  buildSongTable({
    index,
    identity: resolver(),
    collection: [garbology, skelethon, compilation],
    artists,
    tracklistOf: record => tracklists[record.id],
    displayArtist: (_key, name) => name,
  });

const byTitle = (table: ReturnType<typeof build>) =>
  Object.fromEntries(table.songs.map(s => [s.song.title, s.song] as const));

describe('buildSongTable', () => {
  it("lists an artist's songs once each, with every play on any album", () => {
    const songs = byTitle(build(['Aesop Rock']));

    expect(Object.keys(songs).sort()).toEqual([
      'Daylight',
      'Jazz Hands',
      'Leisureforce',
      'Rings',
      'Wolf Piss',
      'Zero Dark Thirty',
    ]);
    expect(songs['Jazz Hands'].plays).toBe(5);
    expect(songs['Zero Dark Thirty'].plays).toBe(4);
    expect(songs['Rings'].plays).toBe(3);
    expect(songs['Wolf Piss'].plays).toBe(0);
    expect(songs['Wolf Piss'].lastPlayed).toBeNull();
  });

  it('shows the owned record a song is on, with its position', () => {
    const songs = byTitle(build(['Aesop Rock']));

    expect(songs['Zero Dark Thirty']).toMatchObject({
      // Spelled as the record spells it, not as the history key does
      artist: 'Aesop Rock',
      album: 'Skelethon',
      position: 'A2',
      year: 2012,
      collectionItemId: 2,
      owned: true,
    });
    expect(songs['Zero Dark Thirty'].albums).toEqual(
      expect.arrayContaining(['Skelethon'])
    );
    // Its plays named the album under Aesop Rock alone: still the record
    expect(songs['Jazz Hands']).toMatchObject({
      album: 'Garbology',
      position: 'A1',
      collectionItemId: 1,
    });
    expect(songs['Rings']).toMatchObject({ owned: false });
    expect(songs['Rings'].foundIn).toEqual(['played']);
    expect(songs['Wolf Piss'].foundIn).toEqual(['owned']);
    expect(songs['Jazz Hands'].foundIn).toEqual(['owned', 'played']);
  });

  it("finds an artist's track on a compilation by its track artist", () => {
    const songs = byTitle(build(['Aesop Rock']));

    expect(songs['Daylight']).toMatchObject({
      album: 'Def Jux Presents',
      owned: true,
    });
    expect(songs['Something Else']).toBeUndefined();
  });

  it("a collaborator's songs include the record they share", () => {
    const songs = byTitle(build(['Blockhead']));

    expect(Object.keys(songs).sort()).toEqual(['Jazz Hands', 'Wolf Piss']);
    expect(songs['Jazz Hands'].plays).toBe(2 + 3);
  });

  it('a song by two chosen artists is listed once', () => {
    const table = build(['Aesop Rock', 'Blockhead']);

    expect(table.songs.filter(s => s.song.title === 'Jazz Hands')).toHaveLength(
      1
    );
  });

  it('lists the songs of the artist behind another name (a pseudonym), chosen by that name', () => {
    const identity = createPlayIdentityResolver({
      albumMappings: [],
      mapTrack: noTrackMappings,
      resolveArtist: name => name.toLowerCase(),
      collection: [garbology, skelethon, compilation],
      fuzzyKey: (artist, album) =>
        `${artist.toLowerCase()}|${album.toLowerCase()}`,
      splitCredit: credit =>
        credit.toLowerCase() === 'aesop rock, blockhead'
          ? ['aesop rock', 'blockhead']
          : credit.toLowerCase() === 'ian bavitz'
            ? ['aesop rock']
            : undefined,
    });
    const titles = (artists: string[]) =>
      buildSongTable({
        index,
        identity,
        collection: [garbology, skelethon, compilation],
        artists,
        tracklistOf: record => tracklists[record.id],
        displayArtist: (_key, name) => name,
      })
        .songs.map(s => s.song.title)
        .sort();

    expect(titles(['Ian Bavitz'])).toEqual(titles(['Aesop Rock']));
    expect(titles(['Ian Bavitz'])).toContain('Zero Dark Thirty');
  });

  it('counts how many owned records had a tracklist', () => {
    const table = buildSongTable({
      index,
      identity: resolver(),
      collection: [garbology, skelethon, compilation],
      artists: ['Aesop Rock'],
      tracklistOf: record =>
        record.id === 2 ? undefined : tracklists[record.id],
      displayArtist: (_key, name) => name,
    });

    expect(table.coverage).toEqual({ ownedRecords: 2, ownedWithTracklist: 1 });
  });

  it("adds discography songs, merged with the ones you've played", () => {
    const table = buildSongTable({
      index,
      identity: resolver(),
      collection: [garbology, skelethon, compilation],
      artists: ['Aesop Rock'],
      tracklistOf: record => tracklists[record.id],
      displayArtist: (_key, name) => name,
      discography: [
        {
          artist: 'Aesop Rock',
          albums: [
            {
              title: 'The Impossible Kid',
              year: 2016,
              tracks: [
                { position: '1', title: 'Mystery Fish' },
                { position: '2', title: 'Rings' },
              ],
            },
          ],
        },
      ],
    });
    const songs = byTitle(table);

    expect(songs['Mystery Fish']).toMatchObject({
      plays: 0,
      album: 'The Impossible Kid',
      year: 2016,
      owned: false,
      foundIn: ['discography'],
    });
    expect(songs['Rings']).toMatchObject({
      plays: 3,
      position: '2',
      foundIn: ['played', 'discography'],
    });
  });

  it('every artist when none is chosen', () => {
    const songs = byTitle(build());

    expect(songs['Live From The Plantation'].plays).toBe(1);
    expect(songs['Something Else'].owned).toBe(true);
  });
});

describe('buildSongTable: credits, Discogs numbers, mappings', () => {
  const build = (
    collection: CollectionItem[],
    lists: Record<number, Track[]>,
    idx: object,
    options: Partial<Parameters<typeof buildSongTable>[0]> = {},
    trackMappings: Parameters<
      typeof createPlayIdentityResolver
    >[0]['trackMappings'] = []
  ) =>
    buildSongTable({
      index: idx as ScrobbleHistoryIndex,
      identity: createPlayIdentityResolver({
        albumMappings: [],
        mapTrack: noTrackMappings,
        trackMappings,
        resolveArtist: name => name.toLowerCase(),
        collection,
        fuzzyKey: (a, b) => `${a.toLowerCase()}|${b.toLowerCase()}`,
      }),
      collection,
      tracklistOf: record => lists[record.id],
      displayArtist: (_key, name) => name,
      ...options,
    });
  const titles = (table: ReturnType<typeof build>) =>
    table.songs.map(s => `${s.song.title}:${s.song.plays}`).sort();

  it('a record by "Atmosphere (2)" holds the songs played as Atmosphere', () => {
    const table = build(
      [item(9, 'Atmosphere (2)', 'God Loves Ugly')],
      {
        9: [
          { position: 'A1', title: 'Shrapnel' },
          { position: 'A2', title: 'Godlovesugly' },
        ],
      },
      {
        albums: {
          'atmosphere|god loves ugly': {
            lastPlayed: 1,
            playCount: 2,
            plays: plays(2, 'Shrapnel'),
          },
        },
        unresolved: {},
      },
      { artists: ['Atmosphere'] }
    );
    expect(titles(table)).toEqual(['Godlovesugly:0', 'Shrapnel:2']);
  });

  it("the other band's side of a split isn't the chosen band's", () => {
    const table = build(
      [item(8, 'Aesop Rock / Mr. Lif', 'Split')],
      {
        8: [
          { position: 'A', title: 'Mine', artist: 'Aesop Rock' },
          { position: 'B', title: 'Theirs', artist: 'Mr. Lif' },
          { position: 'C', title: 'Ours', artist: 'Aesop Rock feat. Mr. Lif' },
        ],
      },
      { albums: {}, unresolved: {} },
      { artists: ['Aesop Rock'] }
    );
    expect(titles(table)).toEqual(['Mine:0']);
  });

  it("a featured guest on the artist's own record is still the artist's song", () => {
    const table = build(
      [item(7, 'Aesop Rock', 'None Shall Pass')],
      {
        7: [
          {
            position: 'A1',
            title: 'Gun For The Whole Family',
            artist: 'Aesop Rock Featuring El-P',
          },
        ],
      },
      { albums: {}, unresolved: {} },
      { artists: ['Aesop Rock'] }
    );
    expect(titles(table)).toEqual(['Gun For The Whole Family:0']);
  });

  it("a track mapping renames the record's listed track like its plays", () => {
    const table = build(
      [item(6, 'Aesop Rock', 'Skelethon')],
      { 6: [{ position: 'A1', title: 'ZZZ Top' }] },
      {
        albums: {
          'aesop rock|skelethon': {
            lastPlayed: 1,
            playCount: 1,
            plays: plays(1, 'Zzz Top (Original Mix)'),
          },
        },
        unresolved: {},
      },
      { artists: ['Aesop Rock'] },
      [
        {
          historyArtist: 'Aesop Rock',
          historyAlbum: 'Skelethon',
          historyTrack: 'ZZZ Top',
          cacheArtist: 'aesop rock',
          cacheAlbum: 'skelethon',
          cacheTrack: 'Zzz Top (Original Mix)',
          createdAt: 1,
        },
      ]
    );
    expect(table.songs).toHaveLength(1);
    expect(table.songs[0].song.plays).toBe(1);
  });

  it("an album both chosen artists' discographies list is one set of songs", () => {
    const album = {
      title: 'Hail Mary Mallon',
      year: 2011,
      tracks: [{ position: '1', title: 'Smock' }],
    };
    const table = build(
      [],
      {},
      { albums: {}, unresolved: {} },
      {
        artists: ['Aesop Rock', 'Rob Sonic'],
        discography: [
          { artist: 'Aesop Rock', albums: [album] },
          { artist: 'Rob Sonic', albums: [album] },
        ],
      }
    );
    expect(titles(table)).toEqual(['Smock:0']);
  });
});
