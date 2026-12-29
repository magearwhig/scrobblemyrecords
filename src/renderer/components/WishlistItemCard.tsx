import React from 'react';

import {
  AlbumPlayCountResult,
  EnrichedWishlistItem,
  VinylStatus,
} from '../../shared/types';
import { formatRelativeTime } from '../utils/dateUtils';

import AlbumLink from './AlbumLink';
import ArtistCreditLinks from './ArtistCreditLinks';
import { Button } from './ui/Button';

interface WishlistItemCardProps {
  item: EnrichedWishlistItem;
  isMonitored: boolean;
  getStatusBadge: (status: VinylStatus) => React.ReactNode;
  formatDate: (dateStr: string) => string;
  formatPrice: (
    price: number | undefined,
    currency: string | undefined
  ) => string;
  playCount: AlbumPlayCountResult | undefined;
  onOpenVersions: (item: EnrichedWishlistItem) => void;
  onOpenMarketplace: (item: EnrichedWishlistItem) => void;
  /** Position in the owner's priority order, if ranked */
  rank?: number;
  /** Extra content rendered between the details and the action buttons */
  footer?: React.ReactNode;
  /** Modifier classes added to the card root */
  className?: string;
}

const WishlistItemCard: React.FC<WishlistItemCardProps> = ({
  item,
  isMonitored,
  getStatusBadge,
  formatDate,
  formatPrice,
  playCount,
  onOpenVersions,
  onOpenMarketplace,
  rank,
  footer,
  className,
}) => {
  const plays = playCount?.playCount ?? 0;
  const lastPlayed = playCount?.lastPlayed ?? null;

  return (
    <div className={className ? `wishlist-card ${className}` : 'wishlist-card'}>
      <div className='wishlist-card-image'>
        {item.coverImage ? (
          <img src={item.coverImage} alt={item.title} />
        ) : (
          <div className='wishlist-card-placeholder'>No Image</div>
        )}
        {getStatusBadge(item.vinylStatus)}
        {rank !== undefined && (
          <span className='wishlist-rank-badge'>#{rank}</span>
        )}
        {isMonitored && (
          <span className='wishlist-badge wishlist-badge-monitored'>
            Monitored
          </span>
        )}
        {plays > 0 && (
          <span
            className='album-play-count-badge'
            aria-label={`${plays} ${plays === 1 ? 'play' : 'plays'}`}
          >
            {plays} {plays === 1 ? 'play' : 'plays'}
          </span>
        )}
      </div>
      <div className='wishlist-card-content'>
        <h4 className='wishlist-card-title'>
          <AlbumLink
            artist={item.artist}
            album={item.title}
            releaseId={item.releaseId}
          />
        </h4>
        <p className='wishlist-card-artist'>
          <ArtistCreditLinks credit={item.artist} />
        </p>
        {!!item.year && <p className='wishlist-card-year'>{item.year}</p>}
        <div className='wishlist-card-meta'>
          <span className='wishlist-card-date'>
            Added: {formatDate(item.dateAdded)}
          </span>
          {/* Cards with a footer show the lowest listing there instead */}
          {!footer && item.lowestVinylPrice !== undefined && (
            <span className='wishlist-card-price'>
              From: {formatPrice(item.lowestVinylPrice, item.priceCurrency)}
            </span>
          )}
        </div>
        {lastPlayed != null && lastPlayed > 0 && (
          <div className='album-last-played'>
            Last played {formatRelativeTime(lastPlayed)}
          </div>
        )}
      </div>
      {footer}
      <div className='wishlist-card-actions'>
        <Button
          variant='secondary'
          size='small'
          onClick={() => onOpenVersions(item)}
          title='View all versions/pressings'
        >
          Versions
        </Button>
        {item.vinylStatus === 'has_vinyl' && (
          <Button
            size='small'
            onClick={() => onOpenMarketplace(item)}
            title='Browse vinyl on Discogs Marketplace'
          >
            Shop
          </Button>
        )}
      </div>
    </div>
  );
};

export default React.memo(WishlistItemCard);
