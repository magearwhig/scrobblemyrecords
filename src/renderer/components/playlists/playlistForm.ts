/**
 * The playlist editor's fields, and the rules they stand for. Each kind of
 * rule appears once; "any" means no rule.
 */

import {
  Playlist,
  PlaylistInput,
  PlaylistRule,
  PlaylistSong,
  PlaylistSort,
  PlaylistSource,
} from '../../../shared/types';
import { toCsv } from '../../../shared/utils/csv';

export interface PlaylistForm {
  name: string;
  description: string;
  source: PlaylistSource;
  artists: string[];
  playsOp: 'any' | 'atMost' | 'atLeast';
  plays: string;
  recentOp: 'any' | 'atMost' | 'atLeast';
  recentPlays: string;
  recentDays: string;
  lastPlayedOp: 'any' | 'olderThanDays' | 'withinDays';
  lastPlayedDays: string;
  owned: 'any' | 'only' | 'exclude';
  sort: PlaylistSort;
}

/** A new playlist: songs played fewer than 5 times */
export const NEW_PLAYLIST_FORM: PlaylistForm = {
  name: 'Rarely played songs',
  description: '',
  source: 'owned+played',
  artists: [],
  playsOp: 'atMost',
  plays: '4',
  recentOp: 'any',
  recentPlays: '0',
  recentDays: '90',
  lastPlayedOp: 'any',
  lastPlayedDays: '365',
  owned: 'any',
  sort: 'playsAsc',
};

export const SOURCE_LABELS: Record<PlaylistSource, string> = {
  owned: 'Records I own',
  'owned+played': "Records I own and songs I've played",
  discography: 'The whole discography, albums I don’t own too',
};

export const SORT_LABELS: Record<PlaylistSort, string> = {
  playsAsc: 'Fewest plays',
  playsDesc: 'Most plays',
  albumOrder: 'Album order',
  lastPlayedAsc: 'Least recently played',
  title: 'Title',
};

const count = (text: string) => {
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/** Settings for the API; problems lists fields that need fixing */
export function formToInput(form: PlaylistForm): {
  input: PlaylistInput;
  problems: string[];
} {
  const problems: string[] = [];
  const rules: PlaylistRule[] = [];
  if (form.artists.length > 0) {
    rules.push({
      id: 'artist',
      field: 'artist',
      op: 'anyOf',
      values: form.artists,
    });
  }
  if (form.playsOp !== 'any') {
    const value = count(form.plays);
    if (value === null) problems.push('Plays must be a whole number');
    else rules.push({ id: 'plays', field: 'plays', op: form.playsOp, value });
  }
  if (form.recentOp !== 'any') {
    const value = count(form.recentPlays);
    const days = count(form.recentDays);
    if (value === null || !days) {
      problems.push('Recent plays need a number of plays and of days');
    } else {
      rules.push({
        id: 'recent',
        field: 'playsInLastDays',
        op: form.recentOp,
        value,
        days,
      });
    }
  }
  if (form.lastPlayedOp !== 'any') {
    const days = count(form.lastPlayedDays);
    if (!days) problems.push('Last played needs a number of days');
    else {
      rules.push({
        id: 'lastPlayed',
        field: 'lastPlayed',
        op: form.lastPlayedOp,
        days,
      });
    }
  }
  if (form.owned !== 'any') {
    rules.push({ id: 'owned', field: 'owned', op: form.owned });
  }
  if (!form.name.trim()) problems.push('Give the playlist a name');
  if (form.source === 'discography' && form.artists.length === 0) {
    problems.push('Choose an artist to include their discography');
  }
  return {
    input: {
      name: form.name.trim(),
      description: form.description.trim(),
      source: form.source,
      rules,
      sort: form.sort,
    },
    problems,
  };
}

export function formFromPlaylist(playlist: Playlist): PlaylistForm {
  const form: PlaylistForm = {
    ...NEW_PLAYLIST_FORM,
    name: playlist.name,
    description: playlist.description ?? '',
    source: playlist.source,
    sort: playlist.sort,
    playsOp: 'any',
  };
  for (const rule of playlist.rules) {
    switch (rule.field) {
      case 'artist':
        form.artists = [...form.artists, ...rule.values];
        break;
      case 'plays':
        form.playsOp = rule.op;
        form.plays = String(rule.value);
        break;
      case 'playsInLastDays':
        form.recentOp = rule.op;
        form.recentPlays = String(rule.value);
        form.recentDays = String(rule.days);
        break;
      case 'lastPlayed':
        form.lastPlayedOp = rule.op;
        form.lastPlayedDays = String(rule.days);
        break;
      case 'owned':
        form.owned = rule.op;
        break;
    }
  }
  return form;
}

/** "Artist - Title" lines: paste into a playlist importer (Soundiiz etc.) */
export function songsAsText(songs: PlaylistSong[]): string {
  return songs.map(s => `${s.artist} - ${s.title}`).join('\n');
}

const day = (seconds: number | null) =>
  seconds === null ? '' : new Date(seconds * 1000).toISOString().slice(0, 10);

export function songsAsCsv(songs: PlaylistSong[]): string {
  return toCsv([
    [
      'Artist',
      'Title',
      'Album',
      'Year',
      'Position',
      'Plays',
      'Last Played',
      'Owned',
    ],
    ...songs.map(s => [
      s.artist,
      s.title,
      s.album ?? '',
      s.year ?? '',
      s.position ?? '',
      s.plays,
      day(s.lastPlayed),
      s.owned ? 'yes' : 'no',
    ]),
  ]);
}

/** A file name for a playlist's export: "rarely-played-aesop-rock-2026-12-22.txt" */
export function exportFileName(
  name: string,
  extension: string,
  now = new Date()
): string {
  const slug =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'playlist';
  return `${slug}-${now.toISOString().slice(0, 10)}.${extension}`;
}
