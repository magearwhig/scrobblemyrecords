/**
 * Links to a Stats ranking's full list (#rankings), carrying the list, the
 * period (with a custom range's dates), genre and page, so "View all" opens the
 * same ranking the box shows, already filtered.
 */

import { DateRange } from '../../../shared/types';
import { isDiscogsGenre } from '../../../shared/utils/genres';

import { Period } from './PeriodSelector';

export type RankingType = 'albums' | 'labels' | 'artists' | 'tracks';

export const RANKING_TYPES: RankingType[] = [
  'albums',
  'labels',
  'artists',
  'tracks',
];

/** What the rankings page lists: a paged ranking, or the top genres */
export type RankingsList = RankingType | 'genres';

export const RANKINGS_LISTS: RankingsList[] = ['genres', ...RANKING_TYPES];

const PERIODS: Period[] = [
  'week',
  'month',
  'year',
  'days30',
  'days90',
  'days365',
  'all',
  'custom',
];

export interface RankingsView {
  type: RankingsList;
  period: Period;
  dateRange?: DateRange;
  /** Only plays of this Discogs genre */
  genre?: string;
  page: number;
}

/** The address of a ranking's full list */
export function rankingsHref(
  type: RankingsList,
  period: Period,
  dateRange?: DateRange,
  page = 1,
  genre?: string
): string {
  const params = new URLSearchParams({ type, period });
  if (period === 'custom' && dateRange) {
    params.set('start', String(dateRange.startDate));
    params.set('end', String(dateRange.endDate));
  }
  if (genre) params.set('genre', genre);
  if (page > 1) params.set('page', String(page));
  return `#rankings?${params.toString()}`;
}

/** The list, period and page from a #rankings address */
export function rankingsFromHash(hash: string): RankingsView {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  const type = params.get('type') as RankingsList;
  const asked = params.get('period') as Period;
  const start = Number(params.get('start'));
  const end = Number(params.get('end'));
  const hasRange = start > 0 && end > 0 && end >= start;
  // The genres list is whole, for every genre
  const listsGenres = type === 'genres';
  const genre = listsGenres ? null : params.get('genre');
  const page = listsGenres
    ? 1
    : Math.max(1, Math.floor(Number(params.get('page')) || 1));

  const period =
    PERIODS.includes(asked) && (asked !== 'custom' || hasRange)
      ? asked
      : 'month';
  return {
    type: RANKINGS_LISTS.includes(type) ? type : 'albums',
    period,
    ...(period === 'custom' && {
      dateRange: { startDate: start, endDate: end },
    }),
    ...(isDiscogsGenre(genre) && { genre }),
    page,
  };
}
