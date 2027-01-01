import React from 'react';

import { GenreSummary } from '../../../shared/types';

import './TopList.css';
import './TopGenres.css';

interface TopGenresProps {
  /** null while loading, or when it couldn't be loaded */
  summary: GenreSummary | null;
  failed?: boolean;
  /**
   * The genre the other lists are limited to, null for none. Left out where
   * choosing one opens another list instead.
   */
  selected?: string | null;
  /** A genre was chosen; undefined when the selected one is cleared */
  onSelect: (genre: string | undefined) => void;
}

const percent = (share: number) =>
  share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`;

/**
 * The period's genres, most played first, as bars of their share of all
 * plays. There are at most 15 (Discogs' own), so all of them show. Choosing
 * one shows what was played in it.
 */
export const TopGenres: React.FC<TopGenresProps> = ({
  summary,
  failed,
  selected,
  onSelect,
}) => (
  <div className='top-list top-genres'>
    <div className='top-list-header'>
      <div>
        <h3>Top Genres</h3>
        <p className='top-list-description'>
          Share of all your plays. Choose a genre to see its albums, labels,
          artists and tracks.
        </p>
      </div>
    </div>
    {!summary || summary.genres.length === 0 ? (
      <div className='top-list-empty'>
        {summary
          ? 'No genres for this period'
          : failed
            ? 'Could not load this list'
            : 'Loading...'}
      </div>
    ) : (
      <ol className='top-genres-list'>
        {summary.genres.map(({ genre, playCount }, index) => {
          const share = playCount / summary.totalPlays;
          return (
            <li key={genre} className='top-genres-item'>
              <button
                type='button'
                className='top-genres-row'
                aria-pressed={
                  selected === undefined ? undefined : genre === selected
                }
                onClick={() => onSelect(genre === selected ? undefined : genre)}
              >
                <span className='top-genres-rank'>{index + 1}</span>
                <span className='top-genres-name'>{genre}</span>
                <span className='top-genres-bar' aria-hidden='true'>
                  <span
                    className='top-genres-bar-fill'
                    ref={el => {
                      el?.style.setProperty('--share', `${share * 100}%`);
                    }}
                  />
                </span>
                <span className='top-genres-share'>{percent(share)}</span>
                <span className='top-genres-plays'>
                  {playCount.toLocaleString()}{' '}
                  {playCount === 1 ? 'play' : 'plays'}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    )}
  </div>
);

export default TopGenres;
