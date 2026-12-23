import {
  exportFileName,
  formFromPlaylist,
  formToInput,
  NEW_PLAYLIST_FORM,
  songsAsCsv,
  songsAsText,
} from '../../../../src/renderer/components/playlists/playlistForm';
import { Playlist, PlaylistSong } from '../../../../src/shared/types';

const song = (fields: Partial<PlaylistSong>): PlaylistSong => ({
  songKey: 'k',
  artist: 'Aesop Rock',
  title: 'Jazz Hands',
  album: 'Garbology',
  plays: 3,
  lastPlayed: 1_700_000_000,
  owned: true,
  foundIn: ['owned', 'played'],
  albums: ['Garbology'],
  ...fields,
});

describe('playlist form', () => {
  it('turns fields into rules, and back', () => {
    const form = {
      ...NEW_PLAYLIST_FORM,
      name: 'Rarely played Aesop Rock',
      artists: ['Aesop Rock'],
      lastPlayedOp: 'olderThanDays' as const,
      owned: 'exclude' as const,
    };
    const { input, problems } = formToInput(form);

    expect(problems).toEqual([]);
    expect(input.rules).toEqual([
      { id: 'artist', field: 'artist', op: 'anyOf', values: ['Aesop Rock'] },
      { id: 'plays', field: 'plays', op: 'atMost', value: 4 },
      { id: 'lastPlayed', field: 'lastPlayed', op: 'olderThanDays', days: 365 },
      { id: 'owned', field: 'owned', op: 'exclude' },
    ]);
    const saved: Playlist = {
      ...input,
      id: 'p',
      sort: 'playsAsc',
      excluded: [],
      createdAt: 1,
      updatedAt: 1,
    } as Playlist;
    expect(formFromPlaylist(saved)).toEqual({ ...form, description: '' });
  });

  it('says what needs fixing', () => {
    expect(
      formToInput({
        ...NEW_PLAYLIST_FORM,
        name: ' ',
        plays: 'lots',
        source: 'discography',
      }).problems
    ).toEqual([
      'Plays must be a whole number',
      'Give the playlist a name',
      'Choose an artist to include their discography',
    ]);
  });
});

describe('playlist export', () => {
  const songs = [
    song({}),
    song({
      title: 'Wolf Piss',
      plays: 0,
      lastPlayed: null,
      owned: false,
      album: null,
    }),
  ];

  it('as "Artist - Title" lines', () => {
    expect(songsAsText(songs)).toBe(
      'Aesop Rock - Jazz Hands\nAesop Rock - Wolf Piss'
    );
  });

  it('as CSV with listening data', () => {
    expect(songsAsCsv(songs).split('\r\n')).toEqual([
      'Artist,Title,Album,Year,Position,Plays,Last Played,Owned',
      'Aesop Rock,Jazz Hands,Garbology,,,3,2023-11-14,yes',
      'Aesop Rock,Wolf Piss,,,,0,,no',
      '',
    ]);
  });

  it('names the file after the playlist', () => {
    expect(
      exportFileName(
        'Rarely played: Aesop Rock!',
        'txt',
        new Date('2026-12-22T12:00:00Z')
      )
    ).toBe('rarely-played-aesop-rock-2026-12-22.txt');
  });
});
