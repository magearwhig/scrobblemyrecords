import React from 'react';

import './discovery.css';

import { MissingAlbum } from '../../../shared/types';
import AlbumLink from '../AlbumLink';
import ArtistCreditLinks from '../ArtistCreditLinks';
import { Button } from '../ui/Button';

type AlbumSortOption = 'plays' | 'artist' | 'album' | 'recent';

interface MissingAlbumsTabProps {
  missingAlbums: MissingAlbum[];
  albumSort: AlbumSortOption;
  setAlbumSort: (sort: AlbumSortOption) => void;
  hideWishlistedAndMonitored: boolean;
  setHideWishlistedAndMonitored: (hide: boolean) => void;
  addingToMonitored: Set<string>;
  monitoredAlbums: Set<string>;
  isInDiscogsWishlist: (artist: string, album: string) => boolean;
  formatDate: (timestamp: number) => string;
  openLink: (url: string) => void;
  getLastFmAlbumUrl: (artist: string, album: string) => string;
  getDiscogsAlbumUrl: (artist: string, album: string) => string;
  openAlbumMapping: (album: MissingAlbum) => void;
  handleMonitorAlbum: (album: MissingAlbum) => void;
  handleHideAlbum: (album: MissingAlbum) => void;
}

const MissingAlbumsTab: React.FC<MissingAlbumsTabProps> = ({
  missingAlbums,
  albumSort,
  setAlbumSort,
  hideWishlistedAndMonitored,
  setHideWishlistedAndMonitored,
  addingToMonitored,
  monitoredAlbums,
  isInDiscogsWishlist,
  formatDate,
  openLink,
  getLastFmAlbumUrl,
  getDiscogsAlbumUrl,
  openAlbumMapping,
  handleMonitorAlbum,
  handleHideAlbum,
}) => {
  // Check if an album is wishlisted or monitored
  const isWishlistedOrMonitored = (artist: string, album: string): boolean => {
    return (
      isInDiscogsWishlist(artist, album) ||
      monitoredAlbums.has(`${artist}:${album}`)
    );
  };

  // Sort and optionally filter albums based on selected options
  // Limit to 100 items for display
  const sortedAlbums = [...missingAlbums]
    .filter(album => {
      if (!hideWishlistedAndMonitored) return true;
      return !isWishlistedOrMonitored(album.artist, album.album);
    })
    .sort((a, b) => {
      switch (albumSort) {
        case 'plays':
          return b.playCount - a.playCount;
        case 'artist':
          return a.artist.localeCompare(b.artist);
        case 'album':
          return a.album.localeCompare(b.album);
        case 'recent':
          return b.lastPlayed - a.lastPlayed;
        default:
          return 0;
      }
    })
    .slice(0, 100);

  return (
    <div className='discovery-section'>
      <div className='discovery-section-header'>
        <h2>Albums You Listen To But Don't Own</h2>
        <div className='discovery-controls'>
          <label className='discovery-toggle'>
            <input
              type='checkbox'
              checked={hideWishlistedAndMonitored}
              onChange={e => setHideWishlistedAndMonitored(e.target.checked)}
            />
            <span>Hide wishlisted & monitored</span>
          </label>
          <div className='discovery-sort'>
            <label htmlFor='album-sort'>Sort by:</label>
            <select
              id='album-sort'
              value={albumSort}
              onChange={e => setAlbumSort(e.target.value as AlbumSortOption)}
            >
              <option value='plays'>Most Plays</option>
              <option value='artist'>Artist Name</option>
              <option value='album'>Album Name</option>
              <option value='recent'>Recently Played</option>
            </select>
          </div>
        </div>
      </div>
      {sortedAlbums.length === 0 ? (
        <p className='empty-state'>
          {hideWishlistedAndMonitored && missingAlbums.length > 0
            ? 'All albums are in your wishlist or being monitored. Turn off "Hide wishlisted & monitored" to see them.'
            : 'No missing albums found. Either you own everything you listen to, or you need to sync your history first!'}
        </p>
      ) : (
        <div className='missing-list'>
          {sortedAlbums.map((album, index) => (
            <div
              key={`${album.artist}-${album.album}-${index}`}
              className='missing-item'
            >
              <div className='missing-item-info'>
                <div className='missing-item-title'>
                  <AlbumLink artist={album.artist} album={album.album} />
                  {isInDiscogsWishlist(album.artist, album.album) && (
                    <span
                      className='discovery-badge discovery-badge-wishlist'
                      title='In your Discogs wishlist'
                    >
                      In Wishlist
                    </span>
                  )}
                  {monitoredAlbums.has(`${album.artist}:${album.album}`) && (
                    <span
                      className='discovery-badge discovery-badge-monitoring'
                      title='Monitoring for vinyl availability'
                    >
                      Monitoring
                    </span>
                  )}
                </div>
                <div className='missing-item-artist'>
                  <ArtistCreditLinks credit={album.artist} />
                </div>
              </div>
              <div className='missing-item-stats'>
                <span className='missing-item-playcount'>
                  {album.playCount} plays
                </span>
                <span>Last: {formatDate(album.lastPlayed)}</span>
              </div>
              <div className='missing-item-actions'>
                <Button
                  variant='outline'
                  size='small'
                  onClick={() =>
                    openLink(getLastFmAlbumUrl(album.artist, album.album))
                  }
                  title='View album on Last.fm'
                >
                  Last.fm
                </Button>
                <Button
                  variant='outline'
                  size='small'
                  onClick={() =>
                    openLink(getDiscogsAlbumUrl(album.artist, album.album))
                  }
                  title='Search album on Discogs'
                >
                  Discogs
                </Button>
                <Button
                  variant='secondary'
                  size='small'
                  onClick={() => openAlbumMapping(album)}
                  title='Map to collection item'
                >
                  Map
                </Button>
                <Button
                  variant={
                    monitoredAlbums.has(`${album.artist}:${album.album}`)
                      ? 'success'
                      : 'primary'
                  }
                  size='small'
                  onClick={() => handleMonitorAlbum(album)}
                  disabled={
                    addingToMonitored.has(`${album.artist}:${album.album}`) ||
                    monitoredAlbums.has(`${album.artist}:${album.album}`)
                  }
                  title='Monitor for vinyl availability'
                >
                  {addingToMonitored.has(`${album.artist}:${album.album}`)
                    ? 'Adding...'
                    : monitoredAlbums.has(`${album.artist}:${album.album}`)
                      ? 'Monitoring'
                      : 'Monitor'}
                </Button>
                <Button
                  variant='ghost'
                  size='small'
                  onClick={() => handleHideAlbum(album)}
                  title='Hide from discovery (e.g., podcasts)'
                >
                  Hide
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default MissingAlbumsTab;
