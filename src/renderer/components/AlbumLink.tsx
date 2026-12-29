import React, { useCallback } from 'react';

import {
  albumHref,
  openAlbum,
  openRecord,
  recordHref,
} from '../utils/detailLinks';

interface AlbumLinkProps {
  artist: string;
  album: string;
  className?: string;
  /** Text to show instead of the name, e.g. with display casing */
  label?: string;
  /**
   * Open this record (Release Details) instead of the album overview, e.g.
   * for a wishlist record: its page counts plays the way the card does
   */
  releaseId?: number;
}

/** A click the browser should handle itself: new tab or window, download */
const isModifiedClick = (e: React.MouseEvent) =>
  e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;

/**
 * Clickable album name that opens the album overview (AlbumDetailPage). A
 * real link to the album's address (#album?artist=&album=&from=), so it also
 * opens in a new tab; a plain click navigates in place and stores
 * `selectedAlbum` for older links. Never opens a card it sits on.
 * Mirrors {@link ArtistLink} and {@link TrackLink}.
 */
const AlbumLink: React.FC<AlbumLinkProps> = ({
  artist,
  album,
  className = '',
  label,
  releaseId,
}) => {
  const open = useCallback(() => {
    if (releaseId) openRecord({ id: releaseId, artist, title: album });
    else openAlbum(artist, album);
  }, [artist, album, releaseId]);

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isModifiedClick(e)) return;
      e.preventDefault();
      open();
    },
    [open]
  );

  // Links open on Enter natively; Space opens them too, like a button
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        open();
      }
    },
    [open]
  );

  return (
    <a
      href={releaseId ? recordHref(releaseId) : albumHref(artist, album)}
      className={`album-link ${className}`.trim()}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      aria-label={`View ${releaseId ? 'record' : 'album'} details for ${label ?? album}`}
    >
      {label ?? album}
    </a>
  );
};

export default AlbumLink;
