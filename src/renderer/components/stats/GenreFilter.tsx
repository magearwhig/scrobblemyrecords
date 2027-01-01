import React, { useEffect, useState } from 'react';

import { DateRange, GenreSummary } from '../../../shared/types';
import { statsApi } from '../../services/statsApi';
import { createLogger } from '../../utils/logger';

import type { Period } from './PeriodSelector';
import './GenreFilter.css';

const logger = createLogger('GenreFilter');

/**
 * How a period's plays split into genres; null until loaded (`failed` when
 * it couldn't be). Counted again
 * when another genre is chosen, since lookups go on in the background.
 */
export function useGenreSummary(
  period: Period,
  dateRange: DateRange | undefined,
  genre: string | undefined
): { summary: GenreSummary | null; failed: boolean } {
  const [summary, setSummary] = useState<GenreSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => setSummary(null), [period, dateRange]);
  useEffect(() => {
    let current = true;
    setFailed(false);
    statsApi
      .getGenreSummary(period, dateRange)
      .then(res => {
        if (!res.success || !res.data) throw new Error(res.error);
        if (current) setSummary(res.data);
      })
      .catch((err: unknown) => {
        logger.error('Failed to load genres', err);
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [period, dateRange, genre]);
  return { summary, failed };
}

interface GenreSelectProps {
  /** undefined: all genres */
  genre: string | undefined;
  onChange: (genre: string | undefined) => void;
  summary: GenreSummary | null;
}

/** Picks one genre played in the period, each with its plays */
export const GenreSelect: React.FC<GenreSelectProps> = ({
  genre,
  onChange,
  summary,
}) => {
  const genres = summary?.genres ?? [];
  const listed = genres.some(g => g.genre === genre);
  return (
    <select
      className='form-select genre-select'
      aria-label='Genre'
      value={genre ?? ''}
      onChange={e => onChange(e.target.value || undefined)}
    >
      <option value=''>All genres</option>
      {/* Chosen for another period, with no plays in this one */}
      {genre && !listed && <option value={genre}>{genre}</option>}
      {genres.map(({ genre: name, playCount }) => (
        <option key={name} value={name}>
          {`${name} (${playCount.toLocaleString()})`}
        </option>
      ))}
    </select>
  );
};

/** Where genres come from, and how many plays a genre can't include yet */
export const GenreNote: React.FC<{ summary: GenreSummary | null }> = ({
  summary,
}) => {
  if (!summary) return null;
  const { unknownPlays, totalPlays, pendingArtists } = summary;
  return (
    <p className='genre-note'>
      Genres come from your records on Discogs, or Last.fm tags for other
      artists. You can change them on artist and album pages. A play can count
      in more than one.
      {unknownPlays > 0 && (
        <>
          {' '}
          {unknownPlays.toLocaleString()} of {totalPlays.toLocaleString()} plays
          in this period have no known genre
          {pendingArtists > 0 &&
            ` (${pendingArtists.toLocaleString()} ${
              pendingArtists === 1 ? 'artist' : 'artists'
            } still to look up)`}
          .
        </>
      )}
    </p>
  );
};
