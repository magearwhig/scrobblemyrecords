/**
 * The first and most recent track listened to among a page's plays (artist,
 * album, label, record). Pass plays already resolved by play identity, so
 * the tracks are the ones the page counts.
 */

import { ListenedTrack } from '../../shared/types';

interface Play {
  timestamp: number;
  track?: string;
  artist: string;
  album: string | null;
}

/** How the page shows names (e.g. title-cased); names as given by default */
interface DisplayNames {
  track?: (track: string) => string;
  artist?: (artist: string) => string;
  album?: (album: string) => string;
}

export function firstAndLastTrack(
  plays: Iterable<Play>,
  display: DisplayNames = {}
): { firstTrack?: ListenedTrack; lastTrack?: ListenedTrack } {
  let first: Play | undefined;
  let last: Play | undefined;
  for (const play of plays) {
    // A play scrobbled without a track name says nothing about which track
    if (!play.track) continue;
    if (!first || play.timestamp < first.timestamp) first = play;
    if (!last || play.timestamp > last.timestamp) last = play;
  }
  const shown = (play: Play): ListenedTrack => ({
    track: display.track ? display.track(play.track!) : play.track!,
    artist: display.artist ? display.artist(play.artist) : play.artist,
    album:
      play.album === null
        ? null
        : display.album
          ? display.album(play.album)
          : play.album,
    timestamp: play.timestamp,
  });
  return {
    ...(first && { firstTrack: shown(first) }),
    ...(last && { lastTrack: shown(last) }),
  };
}
