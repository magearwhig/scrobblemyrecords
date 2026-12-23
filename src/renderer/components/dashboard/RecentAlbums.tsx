import { Disc3 } from 'lucide-react';
import React from 'react';

import { DashboardRecentAlbum } from '../../../shared/types';
import { formatLocalTimeClean } from '../../utils/dateUtils';
import { openAlbum, openRecord } from '../../utils/detailLinks';
import AlbumLink from '../AlbumLink';
import ArtistCreditLinks from '../ArtistCreditLinks';
import { IconButton } from '../ui/Button';

interface RecentAlbumsProps {
  albums: DashboardRecentAlbum[];
  timezone?: string;
}

/**
 * Compact list of recently played albums.
 * Shows album cover, artist, title, and when it was last played. A row opens
 * the album overview; an album you own also has a button that opens your
 * record, to scrobble or manage it.
 */
export const RecentAlbums: React.FC<RecentAlbumsProps> = ({
  albums,
  timezone,
}) => {
  if (albums.length === 0) {
    return null;
  }

  const formatTimestamp = (timestamp: number): string => {
    const date = new Date(timestamp * 1000);
    const now = new Date();
    // Calendar days between the local dates, not elapsed 24-hour blocks
    const startOfDay = (d: Date) =>
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round(
      (startOfDay(now) - startOfDay(date)) / (1000 * 60 * 60 * 24)
    );

    if (diffDays === 0) {
      return `Today, ${formatLocalTimeClean(date)}`;
    } else if (diffDays === 1) {
      return 'Yesterday';
    } else if (diffDays < 7) {
      return date.toLocaleDateString('en-US', { weekday: 'long' });
    } else {
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
    }
  };

  return (
    <div className='dashboard-section'>
      <div className='dashboard-section-header-row'>
        <h3 className='dashboard-section-header'>Recent Activity</h3>
        {timezone && (
          <span className='dashboard-section-subtitle'>
            Times in {timezone}
          </span>
        )}
      </div>
      <div className='dashboard-recent-albums'>
        {albums.map((album, index) => (
          // Keyboard users open the album with its title link

          <div
            key={`${album.artist}-${album.album}-${index}`}
            className='dashboard-album-item dashboard-album-item-clickable'
            onClick={() => openAlbum(album.artist, album.album)}
          >
            <div className='dashboard-album-cover'>
              {album.coverUrl ? (
                <img src={album.coverUrl} alt={`${album.album} cover`} />
              ) : (
                <div className='dashboard-album-cover-placeholder'>
                  <Disc3 size={24} aria-hidden='true' />
                </div>
              )}
            </div>
            <div className='dashboard-album-info'>
              <div className='dashboard-album-title'>
                <AlbumLink artist={album.artist} album={album.album} />
              </div>
              <div className='dashboard-album-artist'>
                <ArtistCreditLinks credit={album.artist} />
              </div>
            </div>
            <div className='dashboard-album-time'>
              {formatTimestamp(album.lastPlayed)}
            </div>
            {album.inCollection && album.releaseId ? (
              <IconButton
                icon={<Disc3 size={16} aria-hidden='true' />}
                size='small'
                variant='ghost'
                className='dashboard-album-record'
                onClick={e => {
                  e.stopPropagation();
                  // CollectionItem.id is the release id
                  openRecord({
                    id: album.releaseId as number,
                    artist: album.artist,
                    title: album.album,
                    owned: true,
                  });
                }}
                aria-label={`Open your record of ${album.album}`}
                title='Open your record'
              />
            ) : (
              // Keeps the times lined up with rows that have the button
              <span className='dashboard-album-record' aria-hidden='true' />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default RecentAlbums;
