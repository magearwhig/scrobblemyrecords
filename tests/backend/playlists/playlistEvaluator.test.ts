import {
  evaluatePlaylist,
  validatePlaylistRules,
} from '../../../src/backend/services/playlists/playlistEvaluator';
import { SongRecord } from '../../../src/backend/services/playlists/playlistSongs';
import { Playlist, PlaylistSong } from '../../../src/shared/types';

const DAY = 86400;
const NOW = 1_800_000_000;

const song = (
  title: string,
  fields: Partial<PlaylistSong> & { ago?: number[] } = {},
  order = { year: 2012, album: 'skelethon', track: 0 }
): SongRecord => {
  const timestamps = (fields.ago ?? []).map(days => NOW - days * DAY);
  return {
    song: {
      songKey: `aesop rock|${title.toLowerCase()}`,
      artist: 'Aesop Rock',
      title,
      album: 'Skelethon',
      plays: timestamps.length,
      lastPlayed: timestamps.length ? Math.max(...timestamps) : null,
      owned: true,
      foundIn: ['owned'],
      albums: ['Skelethon'],
      ...fields,
    },
    timestamps,
    order,
  };
};

const playlist = (overrides: Partial<Playlist> = {}): Playlist => ({
  id: 'p1',
  name: 'Rarely played Aesop Rock',
  source: 'owned+played',
  rules: [{ id: 'r1', field: 'plays', op: 'atMost', value: 4 }],
  sort: 'playsAsc',
  excluded: [],
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

const songs = [
  song(
    'Leisureforce',
    { ago: [1, 2, 3, 4, 5] },
    { year: 2012, album: 'skelethon', track: 0 }
  ),
  song(
    'Zero Dark Thirty',
    { ago: [400, 500] },
    { year: 2012, album: 'skelethon', track: 1 }
  ),
  song('Wolf Piss', {}, { year: 2021, album: 'garbology', track: 1 }),
  song(
    'Rings',
    {
      ago: [10],
      owned: false,
      foundIn: ['played'],
      album: 'The Impossible Kid',
    },
    { year: 2016, album: 'the impossible kid', track: 2 }
  ),
  song(
    'Mystery Fish',
    { owned: false, foundIn: ['discography'], album: 'The Impossible Kid' },
    { year: 2016, album: 'the impossible kid', track: 0 }
  ),
];

const titles = (p: Playlist) =>
  evaluatePlaylist(p, songs, NOW).songs.map(s => s.title);

describe('evaluatePlaylist', () => {
  it('keeps songs played at most N times, fewest plays first', () => {
    expect(titles(playlist())).toEqual([
      'Wolf Piss',
      'Rings',
      'Zero Dark Thirty',
    ]);
  });

  it('the source decides which songs can be in it', () => {
    expect(titles(playlist({ source: 'owned' }))).toEqual([
      'Wolf Piss',
      'Zero Dark Thirty',
    ]);
    expect(titles(playlist({ source: 'discography' }))).toEqual([
      'Mystery Fish',
      'Wolf Piss',
      'Rings',
      'Zero Dark Thirty',
    ]);
  });

  it('ties keep album order', () => {
    expect(
      titles(playlist({ source: 'discography', rules: [], sort: 'albumOrder' }))
    ).toEqual([
      'Leisureforce',
      'Zero Dark Thirty',
      'Mystery Fish',
      'Rings',
      'Wolf Piss',
    ]);
  });

  it('plays in the last N days, last played, owned', () => {
    expect(
      titles(
        playlist({
          rules: [
            {
              id: 'a',
              field: 'playsInLastDays',
              op: 'atLeast',
              value: 1,
              days: 30,
            },
          ],
        })
      )
    ).toEqual(['Rings', 'Leisureforce']);
    expect(
      titles(
        playlist({
          rules: [
            { id: 'a', field: 'lastPlayed', op: 'olderThanDays', days: 100 },
          ],
        })
      )
    ).toEqual(['Wolf Piss', 'Zero Dark Thirty']);
    expect(
      titles(
        playlist({
          rules: [{ id: 'a', field: 'lastPlayed', op: 'withinDays', days: 7 }],
        })
      )
    ).toEqual(['Leisureforce']);
    expect(
      titles(playlist({ rules: [{ id: 'a', field: 'owned', op: 'exclude' }] }))
    ).toEqual(['Rings']);
  });

  it('songs left out by hand are listed separately', () => {
    const result = evaluatePlaylist(
      playlist({
        excluded: [
          { songKey: 'aesop rock|rings', label: 'Aesop Rock - Rings' },
        ],
      }),
      songs,
      NOW
    );
    expect(result.songs.map(s => s.title)).toEqual([
      'Wolf Piss',
      'Zero Dark Thirty',
    ]);
    expect(result.excludedSongs.map(s => s.title)).toEqual(['Rings']);
  });

  it('most plays, least recently played and title sorts', () => {
    const all = { source: 'owned+played' as const, rules: [] };
    expect(titles(playlist({ ...all, sort: 'playsDesc' }))).toEqual([
      'Leisureforce',
      'Zero Dark Thirty',
      'Rings',
      'Wolf Piss',
    ]);
    expect(titles(playlist({ ...all, sort: 'lastPlayedAsc' }))).toEqual([
      'Wolf Piss',
      'Zero Dark Thirty',
      'Rings',
      'Leisureforce',
    ]);
    expect(titles(playlist({ ...all, sort: 'title' }))).toEqual([
      'Leisureforce',
      'Rings',
      'Wolf Piss',
      'Zero Dark Thirty',
    ]);
  });
});

describe('validatePlaylistRules', () => {
  it('accepts good rules and explains bad ones', () => {
    expect(
      validatePlaylistRules([
        { id: 'a', field: 'artist', op: 'anyOf', values: ['Aesop Rock'] },
        { id: 'b', field: 'plays', op: 'atMost', value: 4 },
      ])
    ).toEqual([]);
    expect(
      validatePlaylistRules([
        { id: 'a', field: 'artist', op: 'anyOf', values: [] },
        { id: 'b', field: 'plays', op: 'atMost', value: -1 },
        { id: 'c', field: 'nope', op: 'x' },
      ] as never)
    ).toHaveLength(3);
  });
});
