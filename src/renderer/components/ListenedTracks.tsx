import React from 'react';

import { ListenedTrack } from '../../shared/types';
import { formatLocalDateOnly, formatRelativeTime } from '../utils/dateUtils';

import TrackLink from './TrackLink';
import './ListenedTracks.css';

interface ListenedTracksProps {
  firstTrack?: ListenedTrack;
  lastTrack?: ListenedTrack;
  /** The page's own artist, left out of the lines when it's the track's */
  pageArtist?: string;
  /** The page's own album, left out likewise */
  pageAlbum?: string;
}

// Discogs names carry "(2)" and "*" suffixes ("The Format (2)")
const plain = (name: string) =>
  name
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\*$/, '')
    .trim()
    .toLowerCase();
const same = (a: string | null | undefined, b: string | undefined) =>
  !!a && !!b && plain(a) === plain(b);

/**
 * The first and most recent track listened to on a stats page (artist,
 * album, label, record), with album and date. Decided on the server.
 */
const ListenedTracks: React.FC<ListenedTracksProps> = ({
  firstTrack,
  lastTrack,
  pageArtist,
  pageAlbum,
}) => {
  if (!firstTrack && !lastTrack) return null;

  const row = (label: string, listened: ListenedTrack, recent: boolean) => {
    const showArtist = !same(listened.artist, pageArtist);
    const showAlbum =
      listened.album !== null && !same(listened.album, pageAlbum);
    const date = formatLocalDateOnly(listened.timestamp * 1000);
    return (
      <div className='listened-tracks-row'>
        <dt>{label}</dt>
        <dd>
          <TrackLink
            artist={listened.artist}
            track={listened.track}
            // The track page's name for plays with no album
            album={listened.album ?? 'Unknown album'}
            className='listened-tracks-track'
          />
          {showArtist && <> by {listened.artist}</>}
          {showAlbum && (
            <span className='listened-tracks-album'> on {listened.album}</span>
          )}
          <span className='listened-tracks-date'>
            {' '}
            &middot;{' '}
            <time dateTime={new Date(listened.timestamp * 1000).toISOString()}>
              {date}
            </time>
            {recent && <> ({formatRelativeTime(listened.timestamp)})</>}
          </span>
        </dd>
      </div>
    );
  };

  return (
    <dl className='listened-tracks'>
      {firstTrack && row('First track', firstTrack, false)}
      {lastTrack && row('Most recent track', lastTrack, true)}
    </dl>
  );
};

export default ListenedTracks;
