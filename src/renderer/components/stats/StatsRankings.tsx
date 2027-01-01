import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  AlbumPlayCount,
  ArtistPlayCount,
  DateRange,
  LabelPlayCount,
  TrackPlayCount,
} from '../../../shared/types';
import { navigate, ROUTES } from '../../routes';
import { getApiService } from '../../services/api';
import { statsApi } from '../../services/statsApi';
import { createLogger } from '../../utils/logger';

import { GenreNote, GenreSelect, useGenreSummary } from './GenreFilter';
import { Period, PeriodSelector } from './PeriodSelector';
import { withAlbumCovers, withArtistImages } from './rankingImages';
import { rankingsHref } from './rankingLinks';
import { RankingsOverTime } from './RankingsOverTime';
import { TopGenres } from './TopGenres';
import { TopList } from './TopList';
import './StatsRankings.css';

const logger = createLogger('StatsRankings');

const LIST_LENGTH = 10;

type Subject = 'albums' | 'labels' | 'artists' | 'tracks';

const SUBJECTS: Array<{ value: Subject | 'genres'; label: string }> = [
  { value: 'genres', label: 'Genres' },
  { value: 'albums', label: 'Albums' },
  { value: 'labels', label: 'Labels' },
  { value: 'artists', label: 'Artists' },
  { value: 'tracks', label: 'Tracks' },
];

/**
 * The Stats page's rankings for one period: top genres, and the top albums,
 * labels, artists and tracks, of one genre when it's chosen (from the top
 * genres or the menu). On a narrow screen one list shows at a time. Rankings over time sit behind a button, so their data only loads
 * when asked for.
 */
export const StatsRankings: React.FC = () => {
  const [period, setPeriod] = useState<Period>('month');
  const [dateRange, setDateRange] = useState<DateRange | undefined>();
  const [genre, setGenre] = useState<string | undefined>();
  const genres = useGenreSummary(period, dateRange, genre);
  const [subject, setSubject] = useState<Subject | 'genres'>('albums');
  const subjectPicker = useRef<React.ComponentRef<'select'>>(null);
  const [albums, setAlbums] = useState<AlbumPlayCount[]>([]);
  const [labels, setLabels] = useState<LabelPlayCount[]>([]);
  const [artists, setArtists] = useState<ArtistPlayCount[]>([]);
  const [tracks, setTracks] = useState<TrackPlayCount[]>([]);
  const [loading, setLoading] = useState<Record<Subject, boolean>>({
    albums: true,
    labels: true,
    artists: true,
    tracks: true,
  });
  const [failed, setFailed] = useState<Partial<Record<Subject, boolean>>>({});
  const [unresolvedCount, setUnresolvedCount] = useState(0);
  const [showOverTime, setShowOverTime] = useState(false);

  // Only the newest period's answers are shown, so a slow earlier request
  // can't replace them
  const generation = useRef(0);

  const load = useCallback(
    (next: Period, range?: DateRange, inGenre?: string) => {
      const request = ++generation.current;
      const current = () => request === generation.current;
      setLoading({ albums: true, labels: true, artists: true, tracks: true });
      const done = (which: Subject) => {
        if (current()) setLoading(prev => ({ ...prev, [which]: false }));
      };
      const fail = (which: Subject) => (err: unknown) => {
        logger.error(`Failed to load top ${which}`, err);
        if (current()) setFailed(prev => ({ ...prev, [which]: true }));
      };
      // The rows of another period or genre never stand in for these
      setFailed({});
      setAlbums([]);
      setLabels([]);
      setArtists([]);
      setTracks([]);

      statsApi
        .getTopAlbums(next, LIST_LENGTH, range, inGenre)
        .then(res => {
          if (!res.success || !res.data) return fail('albums')(res.error);
          if (!current()) return;
          setAlbums(res.data);
          void withAlbumCovers(res.data).then(withCovers => {
            if (current()) setAlbums(withCovers);
          });
        })
        .catch(fail('albums'))
        .finally(() => done('albums'));
      statsApi
        .getTopLabels(next, LIST_LENGTH, range, inGenre)
        .then(res => {
          if (!res.success || !res.data) return fail('labels')(res.error);
          if (current()) setLabels(res.data);
        })
        .catch(fail('labels'))
        .finally(() => done('labels'));
      statsApi
        .getTopArtists(next, LIST_LENGTH, range, inGenre)
        .then(res => {
          if (!res.success || !res.data) return fail('artists')(res.error);
          if (!current()) return;
          setArtists(res.data);
          void withArtistImages(res.data).then(withImages => {
            if (current()) setArtists(withImages);
          });
        })
        .catch(fail('artists'))
        .finally(() => done('artists'));
      statsApi
        .getTopTracks(next, LIST_LENGTH, range, inGenre)
        .then(res => {
          if (!res.success || !res.data) return fail('tracks')(res.error);
          if (current()) setTracks(res.data);
        })
        .catch(fail('tracks'))
        .finally(() => done('tracks'));
    },
    []
  );

  useEffect(() => {
    const requests = generation;
    load('month');
    return () => {
      // Unmounting: ignore whatever is still on its way
      requests.current++;
    };
  }, [load]);

  // Plays without album info, noted under the lists
  useEffect(() => {
    Promise.resolve()
      .then(() => getApiService().getUnresolvedHistorySummary())
      .then(summary => setUnresolvedCount(summary?.unresolvedCount ?? 0))
      .catch((err: unknown) => {
        logger.warn('Failed to load unresolved history summary', err);
      });
  }, []);

  const handlePeriodChange = useCallback(
    (next: Period, range?: DateRange) => {
      setPeriod(next);
      setDateRange(range);
      load(next, range, genre);
    },
    [load, genre]
  );

  const handleGenreChange = useCallback(
    (next: string | undefined) => {
      setGenre(next);
      load(period, dateRange, next);
      // Where one list shows at a time: on to what was played in it
      if (next && subject === 'genres') setSubject('albums');
    },
    [load, period, dateRange, subject]
  );

  const listClass = (which: Subject | 'genres', active = subject === which) =>
    `stats-rankings-list${active ? ' stats-rankings-list--active' : ''}`;

  return (
    <section className='stats-rankings' aria-labelledby='stats-rankings-title'>
      <div className='stats-rankings-header'>
        <h2 id='stats-rankings-title'>Rankings</h2>
        <div className='stats-rankings-controls'>
          <label className='stats-rankings-subject'>
            <span className='sr-only'>List to show</span>
            <select
              ref={subjectPicker}
              aria-label='List to show'
              value={subject}
              onChange={e => setSubject(e.target.value as Subject | 'genres')}
            >
              {SUBJECTS.map(s => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <GenreSelect
            genre={genre}
            onChange={handleGenreChange}
            summary={genres.summary}
          />
          <PeriodSelector
            currentPeriod={period}
            onPeriodChange={handlePeriodChange}
            customDateRange={dateRange}
            label='Rankings period'
          />
        </div>
      </div>

      <div className={listClass('genres')}>
        <TopGenres
          summary={genres.summary}
          failed={genres.failed}
          selected={genre ?? null}
          onSelect={next => {
            handleGenreChange(next);
            // The row it was on is then hidden; the picker names the new list
            if (next && subject === 'genres') subjectPicker.current?.focus();
          }}
        />
      </div>
      <div
        className={listClass('genres', subject === 'genres' || Boolean(genre))}
      >
        <GenreNote summary={genres.summary} />
      </div>

      <div className='stats-rankings-grid'>
        <div className={listClass('albums')}>
          <TopList
            title='Top Albums'
            type='albums'
            data={albums}
            viewAllHref={rankingsHref('albums', period, dateRange, 1, genre)}
            loading={loading.albums}
            failed={failed.albums}
          />
        </div>
        <div className={listClass('labels')}>
          <TopList
            title='Top Labels'
            type='labels'
            data={labels}
            viewAllHref={rankingsHref('labels', period, dateRange, 1, genre)}
            loading={loading.labels}
            failed={failed.labels}
          />
        </div>
        <div className={listClass('artists')}>
          <TopList
            title='Top Artists'
            type='artists'
            data={artists}
            viewAllHref={rankingsHref('artists', period, dateRange, 1, genre)}
            loading={loading.artists}
            failed={failed.artists}
          />
        </div>
        <div className={listClass('tracks')}>
          <TopList
            title='Top Tracks'
            type='tracks'
            data={tracks}
            viewAllHref={rankingsHref('tracks', period, dateRange, 1, genre)}
            loading={loading.tracks}
            failed={failed.tracks}
          />
        </div>
      </div>

      {unresolvedCount > 0 && (
        <p className='stats-unresolved-note'>
          <Info size={16} aria-hidden='true' />
          <span>
            {unresolvedCount.toLocaleString()}{' '}
            {unresolvedCount === 1 ? 'play' : 'plays'} without album info{' '}
            {unresolvedCount === 1 ? 'is' : 'are'} excluded from album stats.
          </span>
          <button
            type='button'
            className='stats-unresolved-note-link'
            onClick={() => navigate(ROUTES.HISTORY, { tab: 'unresolved' })}
          >
            Review them
          </button>
        </p>
      )}

      <button
        type='button'
        className='stats-rankings-over-time-toggle'
        aria-expanded={showOverTime}
        onClick={() => setShowOverTime(show => !show)}
      >
        {showOverTime ? (
          <ChevronUp size={16} aria-hidden='true' />
        ) : (
          <ChevronDown size={16} aria-hidden='true' />
        )}
        {showOverTime ? 'Hide rankings over time' : 'Show rankings over time'}
      </button>
      {showOverTime && <RankingsOverTime />}
    </section>
  );
};

export default StatsRankings;
