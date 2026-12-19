import React, { useState } from 'react';

import { OnThisDayResult } from '../../../shared/types';
import AlbumLink from '../AlbumLink';
import ArtistCreditLinks from '../ArtistCreditLinks';
import { EmptyState } from '../ui/EmptyState';
import { Skeleton } from '../ui/Skeleton';
import './OnThisDay.css';

interface OnThisDayProps {
  /** On This Day data with year-by-year listening history */
  data: OnThisDayResult | null;
  /** When true, renders skeleton placeholders instead of content */
  loading?: boolean;
}

/** Years and albums per year shown before "Show all" */
const PREVIEW_YEARS = 2;
const PREVIEW_ALBUMS = 3;
const ALL_ALBUMS = 5;

/** "Today" for this year's entry, not "0 years ago" */
const yearsAgoLabel = (yearsAgo: number): string =>
  yearsAgo === 0 ? 'Today' : `${yearsAgo} year${yearsAgo !== 1 ? 's' : ''} ago`;

/**
 * Card-based timeline showing what was listened to on this day in previous years
 */
export const OnThisDay: React.FC<OnThisDayProps> = ({ data, loading }) => {
  const [showAll, setShowAll] = useState(false);

  if (loading) {
    return (
      <div
        className='on-this-day-container'
        aria-label='On This Day in your listening history'
      >
        <h3>On This Day</h3>
        <Skeleton variant='rectangular' width='100%' height={200} />
      </div>
    );
  }

  const hasData =
    data && data.years.length > 0 && data.years.some(y => y.totalScrobbles > 0);

  if (!hasData) {
    return (
      <div
        className='on-this-day-container'
        aria-label='On This Day in your listening history'
      >
        <h3>On This Day</h3>
        <EmptyState
          title='No history for this day'
          description='Come back once you have scrobble data from previous years.'
          size='small'
        />
      </div>
    );
  }

  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const dateLabel = `${monthNames[data!.date.month - 1]} ${data!.date.day}`;
  const playedYears = data!.years.filter(y => y.totalScrobbles > 0);
  const shownYears = showAll
    ? playedYears
    : playedYears.slice(0, PREVIEW_YEARS);
  const albumLimit = showAll ? ALL_ALBUMS : PREVIEW_ALBUMS;
  // Years or albums the preview leaves out (beyond the five a year shown
  // when expanded)
  const hiddenAnything =
    playedYears.length > PREVIEW_YEARS ||
    shownYears.some(
      y => Math.min(y.albums.length, ALL_ALBUMS) > PREVIEW_ALBUMS
    );

  return (
    <div
      className='on-this-day-container'
      aria-label='On This Day in your listening history'
    >
      <h3>On This Day &mdash; {dateLabel}</h3>
      <div className='on-this-day-timeline'>
        {shownYears.map(yearEntry => (
          <div
            key={yearEntry.year}
            className='on-this-day-year-card'
            role='group'
            aria-label={`${yearsAgoLabel(yearEntry.yearsAgo)} — ${yearEntry.totalScrobbles} scrobbles`}
          >
            <div className='on-this-day-year-header'>
              <span className='on-this-day-year-label'>{yearEntry.year}</span>
              <span className='on-this-day-year-ago'>
                {yearsAgoLabel(yearEntry.yearsAgo)}
              </span>
              <span className='on-this-day-year-scrobbles'>
                {yearEntry.totalScrobbles} scrobble
                {yearEntry.totalScrobbles !== 1 ? 's' : ''}
              </span>
            </div>
            {yearEntry.albums.length > 0 && (
              <ul className='on-this-day-albums'>
                {yearEntry.albums.slice(0, albumLimit).map((album, i) => (
                  <li
                    key={`${album.artist}-${album.album}-${i}`}
                    className='on-this-day-album'
                  >
                    {album.coverUrl ? (
                      <img
                        src={album.coverUrl}
                        alt={`${album.artist} - ${album.album}`}
                        className='on-this-day-album-cover'
                      />
                    ) : (
                      <div className='on-this-day-album-cover on-this-day-album-cover-placeholder' />
                    )}
                    <div className='on-this-day-album-info'>
                      <span className='on-this-day-album-title'>
                        <AlbumLink artist={album.artist} album={album.album} />
                      </span>
                      <span className='on-this-day-album-artist'>
                        <ArtistCreditLinks credit={album.artist} />
                      </span>
                    </div>
                    <span className='on-this-day-album-plays'>
                      {album.playCount} play{album.playCount !== 1 ? 's' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {yearEntry.albums.length > albumLimit && (
              <p className='on-this-day-more'>
                +{yearEntry.albums.length - albumLimit} more
              </p>
            )}
          </div>
        ))}
      </div>
      {(showAll || hiddenAnything) && (
        <button
          type='button'
          className='on-this-day-toggle'
          onClick={() => setShowAll(all => !all)}
        >
          {showAll
            ? 'Show fewer'
            : playedYears.length > PREVIEW_YEARS
              ? `Show all ${playedYears.length} years`
              : 'Show more'}
        </button>
      )}
    </div>
  );
};

export default OnThisDay;
