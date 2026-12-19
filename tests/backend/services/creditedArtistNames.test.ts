/**
 * Lists by artist name each artist a split credit counts for by that
 * artist's own name, never by the credit, even when the credit is also
 * another name for one of them (an artist mapping: "Both").
 */
import { findEmergingFavorites } from '../../../src/backend/services/emergingFavorites';
import { findForgottenArtists } from '../../../src/backend/services/forgottenArtists';
import { createPlayIdentityResolver } from '../../../src/backend/services/playIdentity';
import { ListeningEntry } from '../../../src/backend/utils/historyPlays';

const DAY = 24 * 60 * 60;
const now = 2_000_000_000;

const plays = (n: number, at: number) => ({
  lastPlayed: at,
  playCount: n,
  plays: Array.from({ length: n }, (_, i) => ({
    timestamp: at - i,
    track: 'Jazz Hands',
  })),
});

// Mostly scrobbled under the full credit, which is also another name for
// Aesop Rock (the artist mapping), and split into both artists
const entries = (at: number): ListeningEntry[] => [
  { artist: 'aesop rock, blockhead', album: 'garbology', entry: plays(5, at) },
  { artist: 'aesop rock', album: 'skelethon', entry: plays(1, at) },
];

const identity = createPlayIdentityResolver({
  albumMappings: [],
  mapTrack: (artist, album, track) => ({ artist, album, track, mapping: null }),
  resolveArtist: name =>
    name.toLowerCase() === 'aesop rock, blockhead'
      ? 'aesop rock'
      : name.toLowerCase(),
  splitCredit: name =>
    name.toLowerCase() === 'aesop rock, blockhead'
      ? ['aesop rock', 'blockhead']
      : undefined,
  collection: [],
  fuzzyKey: (artist, album) => `${artist}|${album}`,
});

const artistName = (key: string) =>
  key === 'aesop rock' ? 'Aesop Rock' : 'Blockhead';
const display = (name: string) => name;

describe('lists by artist name each credited artist by their own name', () => {
  it('Forgotten Artists', () => {
    const rows = findForgottenArtists(entries(now - 400 * DAY), identity, {
      dormantDays: 90,
      minPlays: 1,
      now,
      display,
      artistName,
    });

    expect(rows.map(r => [r.artist, r.allTimePlayCount]).sort()).toEqual([
      ['Aesop Rock', 6],
      ['Blockhead', 5],
    ]);
  });

  it('Emerging Favorites', () => {
    const rows = findEmergingFavorites(entries(now - DAY), identity, {
      windowDays: 90,
      minPlays: { artists: 1, albums: 1, tracks: 1 },
      now,
      display,
      artistName,
    });

    expect(rows.artists.new.map(r => [r.artist, r.plays]).sort()).toEqual([
      ['Aesop Rock', 6],
      ['Blockhead', 5],
    ]);
  });
});
