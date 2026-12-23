/**
 * Which songs a playlist holds: the songs its source allows, every rule
 * passed (rules are ANDed), songs left out by hand set aside, in the
 * playlist's order. Pure; see playlistSongs.ts for the songs themselves.
 */

import {
  Playlist,
  PlaylistRule,
  PlaylistSong,
  PlaylistSort,
  PLAYLIST_SORTS,
  PLAYLIST_SOURCES,
} from '../../../shared/types';

import { SongRecord } from './playlistSongs';

const DAY = 86400;
export const PLAYLIST_MAX_RULES = 20;
const MAX_ARTISTS = 50;
const MAX_DAYS = 365 * 100;

function inSource(record: SongRecord, source: Playlist['source']): boolean {
  const { song } = record;
  switch (source) {
    case 'owned':
      return song.owned || song.foundIn.includes('owned');
    case 'owned+played':
      return (
        song.owned ||
        song.foundIn.includes('owned') ||
        song.foundIn.includes('played')
      );
    case 'discography':
      return true;
  }
}

function passes(record: SongRecord, rule: PlaylistRule, now: number): boolean {
  const { song } = record;
  switch (rule.field) {
    // Which artists' songs there are is decided when the songs are built
    case 'artist':
      return true;
    case 'plays':
      return rule.op === 'atMost'
        ? song.plays <= rule.value
        : song.plays >= rule.value;
    case 'playsInLastDays': {
      const since = now - rule.days * DAY;
      const plays = record.timestamps.filter(t => t >= since).length;
      return rule.op === 'atMost' ? plays <= rule.value : plays >= rule.value;
    }
    case 'lastPlayed': {
      const since = now - rule.days * DAY;
      const recent = song.lastPlayed !== null && song.lastPlayed >= since;
      return rule.op === 'withinDays' ? recent : !recent;
    }
    case 'owned':
      return rule.op === 'only' ? song.owned : !song.owned;
  }
}

const albumOrder = (a: SongRecord, b: SongRecord) =>
  a.order.year - b.order.year ||
  a.order.album.localeCompare(b.order.album) ||
  a.order.track - b.order.track ||
  a.song.title.localeCompare(b.song.title);

const SORTS: Record<PlaylistSort, (a: SongRecord, b: SongRecord) => number> = {
  playsAsc: (a, b) => a.song.plays - b.song.plays || albumOrder(a, b),
  playsDesc: (a, b) => b.song.plays - a.song.plays || albumOrder(a, b),
  albumOrder,
  // Never played first
  lastPlayedAsc: (a, b) =>
    (a.song.lastPlayed ?? -1) - (b.song.lastPlayed ?? -1) || albumOrder(a, b),
  title: (a, b) =>
    a.song.title.localeCompare(b.song.title, undefined, {
      sensitivity: 'base',
    }) || albumOrder(a, b),
};

/** The artists a playlist's songs are by; undefined for every artist */
export function playlistArtists(
  rules: readonly PlaylistRule[]
): string[] | undefined {
  const artistRules = rules.filter(
    (r): r is Extract<PlaylistRule, { field: 'artist' }> => r.field === 'artist'
  );
  if (artistRules.length === 0) return undefined;
  // Two artist rules: songs by an artist both allow
  const [first, ...rest] = artistRules.map(
    r => new Set(r.values.map(v => v.trim()).filter(Boolean))
  );
  return [...first].filter(name =>
    rest.every(set =>
      [...set].some(other => other.toLowerCase() === name.toLowerCase())
    )
  );
}

export function evaluatePlaylist(
  playlist: Playlist,
  songs: SongRecord[],
  now: number
): { songs: PlaylistSong[]; excludedSongs: PlaylistSong[] } {
  const excluded = new Set(playlist.excluded.map(e => e.songKey));
  const matching = songs
    .filter(
      record =>
        inSource(record, playlist.source) &&
        playlist.rules.every(rule => passes(record, rule, now))
    )
    .sort(SORTS[playlist.sort] ?? SORTS.playsAsc);
  return {
    songs: matching.filter(r => !excluded.has(r.song.songKey)).map(r => r.song),
    excludedSongs: matching
      .filter(r => excluded.has(r.song.songKey))
      .map(r => r.song),
  };
}

const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1_000_000;
const isDays = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_DAYS;

/** Problems with rules, one line each; empty when they're fine */
export function validatePlaylistRules(rules: unknown): string[] {
  if (!Array.isArray(rules)) return ['rules must be a list'];
  if (rules.length > PLAYLIST_MAX_RULES) {
    return [`at most ${PLAYLIST_MAX_RULES} rules`];
  }
  const problems: string[] = [];
  const seen = new Set<unknown>();
  rules.forEach((raw, i) => {
    const rule = raw as Partial<Record<string, unknown>>;
    const where = `rule ${i + 1}`;
    if (!rule || typeof rule.id !== 'string' || !rule.id) {
      problems.push(`${where}: needs an id`);
      return;
    }
    // One rule of each kind: the editor shows one, and would drop the rest
    if (seen.has(rule.field)) {
      problems.push(`${where}: only one ${String(rule.field)} rule`);
      return;
    }
    seen.add(rule.field);
    switch (rule.field) {
      case 'artist':
        if (
          rule.op !== 'anyOf' ||
          !Array.isArray(rule.values) ||
          rule.values.length === 0 ||
          rule.values.length > MAX_ARTISTS ||
          !rule.values.every(v => typeof v === 'string' && v.trim())
        ) {
          problems.push(`${where}: choose 1 to ${MAX_ARTISTS} artists`);
        }
        return;
      case 'plays':
        if (
          !['atMost', 'atLeast'].includes(rule.op as string) ||
          !isCount(rule.value)
        ) {
          problems.push(`${where}: plays needs at most / at least and a count`);
        }
        return;
      case 'playsInLastDays':
        if (
          !['atMost', 'atLeast'].includes(rule.op as string) ||
          !isCount(rule.value) ||
          !isDays(rule.days)
        ) {
          problems.push(
            `${where}: plays in the last days needs a count and days`
          );
        }
        return;
      case 'lastPlayed':
        if (
          !['olderThanDays', 'withinDays'].includes(rule.op as string) ||
          !isDays(rule.days)
        ) {
          problems.push(`${where}: last played needs a number of days`);
        }
        return;
      case 'owned':
        if (!['only', 'exclude'].includes(rule.op as string)) {
          problems.push(`${where}: owned is only or exclude`);
        }
        return;
      default:
        problems.push(`${where}: unknown field`);
    }
  });
  return problems;
}

export const isPlaylistSort = (s: unknown): s is PlaylistSort =>
  PLAYLIST_SORTS.includes(s as PlaylistSort);
export const isPlaylistSource = (s: unknown): s is Playlist['source'] =>
  PLAYLIST_SOURCES.includes(s as Playlist['source']);
