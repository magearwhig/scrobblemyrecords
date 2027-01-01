import { ArrowLeft } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  AlbumPlayCount,
  ArtistPlayCount,
  DateRange,
  LabelPlayCount,
  TrackPlayCount,
} from '../../shared/types';
import {
  GenreNote,
  GenreSelect,
  useGenreSummary,
} from '../components/stats/GenreFilter';
import { Period, PeriodSelector } from '../components/stats/PeriodSelector';
import {
  withAlbumCovers,
  withArtistImages,
} from '../components/stats/rankingImages';
import {
  RANKINGS_LISTS,
  RankingsList,
  RankingsView,
  rankingsFromHash,
  rankingsHref,
} from '../components/stats/rankingLinks';
import { TopGenres } from '../components/stats/TopGenres';
import { TopList } from '../components/stats/TopList';
import { Button } from '../components/ui/Button';
import { navigate } from '../routes';
import { statsApi } from '../services/statsApi';
import { createLogger } from '../utils/logger';
import './RankingsPage.page.css';

const logger = createLogger('RankingsPage');

const PAGE_SIZE = 50;

const TITLES: Record<RankingsList, string> = {
  genres: 'Top Genres',
  albums: 'Top Albums',
  labels: 'Top Labels',
  artists: 'Top Artists',
  tracks: 'Top Tracks',
};

const LIST_NAMES: Record<RankingsList, string> = {
  genres: 'Genres',
  albums: 'Albums',
  labels: 'Labels',
  artists: 'Artists',
  tracks: 'Tracks',
};

type Row = AlbumPlayCount | LabelPlayCount | ArtistPlayCount | TrackPlayCount;

/**
 * A Stats ranking's whole list, paged: what each box's "View all" opens,
 * already set to the box's period. Counted by the same endpoints as the
 * boxes, so the first rows match them.
 */
const RankingsPage: React.FC = () => {
  const [view, setView] = useState<RankingsView>(() =>
    rankingsFromHash(window.location.hash)
  );
  const genres = useGenreSummary(view.period, view.dateRange, view.genre);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // An address change while open (back and forward) shows that list
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.startsWith('#rankings')) {
        setView(rankingsFromHash(window.location.hash));
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // The address follows the list, period and page (reload or share it)
  useEffect(() => {
    window.history.replaceState(
      null,
      '',
      rankingsHref(
        view.type,
        view.period,
        view.dateRange,
        view.page,
        view.genre
      )
    );
  }, [view]);

  // Only the latest request's answer is shown
  const request = useRef(0);
  useEffect(() => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    // Another list, period or page: don't show the old rows under it
    setRows([]);
    // The genres come with the genre menu's counts
    if (view.type === 'genres') {
      setTotal(0);
      return;
    }
    statsApi
      .getRankingPage(
        view.type,
        view.period,
        (view.page - 1) * PAGE_SIZE,
        PAGE_SIZE,
        view.dateRange,
        view.genre
      )
      .then(async res => {
        if (current !== request.current) return;
        if (!res.success || !res.data) {
          setError(res.error ?? 'Could not load the list');
          return;
        }
        const total = res.total ?? res.data.length;
        // Past the end (a shortened list, an old link): go to the last page
        const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
        if (view.page > lastPage) {
          setView(v => ({ ...v, page: lastPage }));
          return;
        }
        setRows(res.data);
        setTotal(total);
        setLoading(false);
        const withImages =
          view.type === 'albums'
            ? await withAlbumCovers(res.data as AlbumPlayCount[])
            : view.type === 'artists'
              ? await withArtistImages(res.data as ArtistPlayCount[])
              : null;
        if (withImages && current === request.current) setRows(withImages);
      })
      .catch((err: unknown) => {
        if (current !== request.current) return;
        logger.error('Failed to load ranking', err);
        setError('Could not load the list');
      })
      .finally(() => {
        if (current === request.current) setLoading(false);
      });
  }, [view]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const goTo = useCallback(
    (page: number) =>
      setView(v => ({ ...v, page: Math.min(Math.max(1, page), pages) })),
    [pages]
  );
  const first = total === 0 ? 0 : (view.page - 1) * PAGE_SIZE + 1;
  const last = Math.min(total, view.page * PAGE_SIZE);

  return (
    <div className='rankings-page'>
      <a className='rankings-back' href='#stats'>
        <ArrowLeft size={16} aria-hidden='true' /> Back to Stats
      </a>
      <div className='rankings-header'>
        <h1>{TITLES[view.type]}</h1>
        <div className='rankings-controls'>
          <label className='rankings-type'>
            <span className='rankings-type-label'>List</span>
            <select
              className='form-select'
              aria-label='List'
              value={view.type}
              onChange={e =>
                setView(({ genre, ...v }) => {
                  const type = e.target.value as RankingsList;
                  return {
                    ...v,
                    type,
                    page: 1,
                    ...(genre && type !== 'genres' && { genre }),
                  };
                })
              }
            >
              {RANKINGS_LISTS.map(type => (
                <option key={type} value={type}>
                  {LIST_NAMES[type]}
                </option>
              ))}
            </select>
          </label>
          {view.type !== 'genres' && (
            <GenreSelect
              genre={view.genre}
              onChange={genre => setView(v => ({ ...v, genre, page: 1 }))}
              summary={genres.summary}
            />
          )}
          <PeriodSelector
            currentPeriod={view.period}
            customDateRange={view.dateRange}
            label='Ranking period'
            onPeriodChange={(period: Period, dateRange?: DateRange) =>
              setView(v => ({ ...v, period, dateRange, page: 1 }))
            }
          />
        </div>
      </div>

      {(view.genre || view.type === 'genres') && (
        <GenreNote summary={genres.summary} />
      )}

      {view.type === 'genres' ? (
        <TopGenres
          summary={genres.summary}
          failed={genres.failed}
          onSelect={genre =>
            // A navigation, so Back returns to the genres
            navigate(
              rankingsHref('albums', view.period, view.dateRange, 1, genre)
            )
          }
        />
      ) : error ? (
        <p className='rankings-error' role='alert'>
          {error}
        </p>
      ) : (
        <>
          <p className='rankings-count' aria-live='polite'>
            {loading
              ? 'Loading…'
              : `${first.toLocaleString()}–${last.toLocaleString()} of ${total.toLocaleString()}`}
          </p>
          <TopList
            title={LIST_NAMES[view.type]}
            type={view.type}
            data={rows as never}
            loading={loading}
            rankOffset={(view.page - 1) * PAGE_SIZE}
          />
          {pages > 1 && (
            <nav className='rankings-pager' aria-label='Pages'>
              <Button
                variant='secondary'
                size='small'
                onClick={() => goTo(1)}
                disabled={view.page === 1 || loading}
                aria-label='First page'
              >
                First
              </Button>
              <Button
                variant='secondary'
                size='small'
                onClick={() => goTo(view.page - 1)}
                disabled={view.page === 1 || loading}
                aria-label='Previous page'
              >
                Previous
              </Button>
              <span className='rankings-page-info'>
                Page {view.page} of {pages}
              </span>
              <Button
                variant='secondary'
                size='small'
                onClick={() => goTo(view.page + 1)}
                disabled={view.page === pages || loading}
                aria-label='Next page'
              >
                Next
              </Button>
              <Button
                variant='secondary'
                size='small'
                onClick={() => goTo(pages)}
                disabled={view.page === pages || loading}
                aria-label='Last page'
              >
                Last
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
};

export default RankingsPage;
