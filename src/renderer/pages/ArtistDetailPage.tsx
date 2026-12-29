import { ChevronDown, ChevronUp, Merge } from 'lucide-react';
import React, { useState, useEffect, useCallback, useMemo } from 'react';

import './ArtistDetailPage.page.css';

import { ArtistDetailResponse } from '../../shared/types';
import AlbumLink from '../components/AlbumLink';
import GenreLine from '../components/GenreLine';
import ListenedTracks from '../components/ListenedTracks';
import PlayTrendChart from '../components/PlayTrendChart';
import { AlbumListeningArc } from '../components/stats/AlbumListeningArc';
import TrackLink from '../components/TrackLink';
import { Badge } from '../components/ui/Badge';
import { Button, IconButton } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal, ModalFooter } from '../components/ui/Modal';
import { Skeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../hooks/useNotifications';
import { ROUTES, navigate } from '../routes';
import { getApiService } from '../services/api';
import { statsApi, imagesApi } from '../services/statsApi';
import { lookUpMissingCovers } from '../utils/albumCovers';
import { formatLocalDateOnly, formatRelativeTime } from '../utils/dateUtils';
import { backLink } from '../utils/detailLinks';
import { createLogger } from '../utils/logger';
import { playAlbumOnSpotify, playTrackOnSpotify } from '../utils/spotifyUtils';

const logger = createLogger('ArtistDetailPage');

/**
 * Strip Discogs disambiguation suffix like " (2)" from artist names
 * for use in Last.fm URLs where the suffix is not valid.
 */
const stripDisambiguation = (name: string): string =>
  name.replace(/\s+\(\d+\)$/, '');

type ArtistAlbum = ArtistDetailResponse['albums'][number];

/** A row's identity: the title, plus the owned record when titles repeat */
const rowKey = (album: ArtistAlbum) =>
  `${album.album}|${album.collectionItemId ?? ''}`;

/**
 * Album mappings that merge `source` into `target`. When either side is owned,
 * every version of both is linked to the owned collection item (the owned copy's
 * name wins, so ownership isn't lost); otherwise the target's matching history
 * name becomes the canonical album. Returns the canonical display name too.
 */
/**
 * The artist an album on this page is credited to, which opens it: another
 * credit's record (a collaboration, a group's, or another name of the
 * artist, like Viktor Vaughn on MF Doom's page) under its own credit
 */
const creditOf = (album: ArtistAlbum, pageArtist: string): string => {
  const credit = album.collectionArtist ?? album.historyEntries?.[0]?.artist;
  return credit && credit.toLowerCase() !== pageArtist.toLowerCase()
    ? credit
    : pageArtist;
};

const buildMergeMappings = (source: ArtistAlbum, target: ArtistAlbum) => {
  const targetEntries = target.historyEntries ?? [];
  const allEntries = [...(source.historyEntries ?? []), ...targetEntries];
  const owned = [target, source].find(
    a => a.collectionItemId && a.collectionArtist && a.collectionAlbum
  );
  if (owned) {
    return {
      canonicalName: owned.album,
      mappings: allEntries.map(e => ({
        historyArtist: e.artist,
        historyAlbum: e.album,
        collectionId: owned.collectionItemId as number,
        collectionArtist: owned.collectionArtist as string,
        collectionAlbum: owned.collectionAlbum as string,
      })),
    };
  }

  const lcAlbum = target.album.toLowerCase();
  const canonical =
    targetEntries.find(e => e.album.toLowerCase() === lcAlbum) ??
    targetEntries[0];
  return {
    canonicalName: target.album,
    mappings: canonical
      ? (source.historyEntries ?? []).map(e => ({
          historyArtist: e.artist,
          historyAlbum: e.album,
          collectionId: 0,
          collectionArtist: canonical.artist,
          collectionAlbum: canonical.album,
        }))
      : [],
  };
};

/**
 * Artist detail page showing play stats, top tracks, albums, and trend chart.
 * Reads the selected artist name from localStorage ('selectedArtist'),
 * set by ArtistLink navigation.
 */
const ArtistDetailPage: React.FC = () => {
  const { state } = useApp();
  const api = getApiService(state.serverUrl);
  const { addNotification } = useNotifications();
  const [artistName, setArtistName] = useState<string>('');
  const [data, setData] = useState<ArtistDetailResponse | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [trendPeriod, setTrendPeriod] = useState<'month' | 'week'>('month');
  // Row whose listening arc is open (rowKey: titles can repeat)
  const [expandedArcAlbum, setExpandedArcAlbum] = useState<string | null>(null);
  /** Album being merged into another album version (merge modal open when set) */
  const [mergeSource, setMergeSource] = useState<ArtistAlbum | null>(null);
  // Albums list: everything, or only the records in your collection
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [merging, setMerging] = useState(false);
  /** Where Back goes: the page (and its tab) the artist was opened from */
  const back = useMemo(() => backLink(ROUTES.STATS), []);

  const fetchArtistData = useCallback(
    async (name: string, period: 'month' | 'week', signal: AbortSignal) => {
      try {
        setLoading(true);
        setError('');

        const result = await statsApi.getArtistDetail(name, period);

        if (signal.aborted) return;

        if (result.success && result.data) {
          const detail = result.data;
          setData(detail);
          // Albums not in the collection have no cover yet: look them up
          // after the page shows, so it never waits on Last.fm
          void lookUpMissingCovers(detail.artist, detail.albums).then(found => {
            if (found.size === 0 || signal.aborted) return;
            setData(current =>
              current === detail
                ? {
                    ...detail,
                    albums: detail.albums.map(a => {
                      const coverUrl = found.get(a.album);
                      return coverUrl ? { ...a, coverUrl } : a;
                    }),
                  }
                : current
            );
          });
        } else {
          setError('Failed to load artist data.');
          logger.warn('Artist detail fetch failed', { artist: name });
        }
      } catch (err) {
        if (signal.aborted) return;
        const message =
          err instanceof Error ? err.message : 'Unknown error occurred';
        setError(message);
        logger.error('Error fetching artist detail', {
          artist: name,
          error: message,
        });
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  const fetchArtistImage = useCallback(
    async (name: string, signal: AbortSignal) => {
      try {
        const result = await imagesApi.getArtistImage(name);

        if (signal.aborted) return;

        if (result.success && result.data?.url) {
          setImageUrl(result.data.url);
        }
      } catch {
        if (signal.aborted) return;
        logger.warn('Failed to fetch artist image', { artist: name });
      }
    },
    []
  );

  // Load artist name from localStorage on mount
  useEffect(() => {
    const storedArtist = localStorage.getItem('selectedArtist');

    if (!storedArtist) {
      setError('No artist selected. Please go back and select an artist.');
      setLoading(false);
      return;
    }

    setArtistName(storedArtist);

    const controller = new AbortController();
    fetchArtistData(storedArtist, trendPeriod, controller.signal);
    fetchArtistImage(storedArtist, controller.signal);

    return () => controller.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Refetch when trend period changes
  const handlePeriodChange = useCallback(
    (period: 'month' | 'week') => {
      setTrendPeriod(period);
      if (!artistName) return;

      const controller = new AbortController();
      fetchArtistData(artistName, period, controller.signal);
    },
    [artistName, fetchArtistData]
  );

  const handleBackClick = useCallback(() => {
    navigate(back.target);
  }, [back]);

  /** Alias every history name in the merge source to the target album. */
  const handleMergeInto = useCallback(
    async (target: ArtistAlbum) => {
      if (!mergeSource) return;
      const { mappings, canonicalName } = buildMergeMappings(
        mergeSource,
        target
      );
      if (mappings.length === 0) return;
      try {
        setMerging(true);
        await api.createAlbumMappingsBatch(mappings);
        addNotification({
          type: 'success',
          title: 'Albums merged',
          message: `"${mergeSource.album}" and "${target.album}" are now counted as "${canonicalName}".`,
        });
        setMergeSource(null);
        const controller = new AbortController();
        await fetchArtistData(artistName, trendPeriod, controller.signal);
      } catch (err) {
        addNotification({
          type: 'alert',
          title: 'Merge failed',
          message:
            err instanceof Error ? err.message : 'Failed to merge albums',
        });
      } finally {
        setMerging(false);
      }
    },
    [
      api,
      addNotification,
      artistName,
      fetchArtistData,
      mergeSource,
      trendPeriod,
    ]
  );

  const backLabel = back.label;

  const firstPlayedDisplay = useMemo(() => {
    if (!data?.firstPlayed) return null;
    return formatLocalDateOnly(data.firstPlayed * 1000);
  }, [data?.firstPlayed]);

  const lastPlayedDisplay = useMemo(() => {
    if (!data?.lastPlayed) return null;
    return formatRelativeTime(data.lastPlayed);
  }, [data?.lastPlayed]);

  /** Artist name with Discogs disambiguation stripped for external links */
  const cleanArtistName = useMemo(() => {
    if (!data) return '';
    return stripDisambiguation(data.artist);
  }, [data]);

  // Loading state
  if (loading && !data) {
    return (
      <div className='detail-page'>
        <button
          className='detail-page-back-link'
          onClick={handleBackClick}
          aria-label={backLabel}
        >
          &larr; {backLabel}
        </button>
        <div className='detail-page-header'>
          <Skeleton variant='circular' width={80} height={80} />
          <div className='detail-page-info'>
            <Skeleton variant='text' width={200} height={32} />
            <Skeleton variant='text' width={300} height={18} />
            <Skeleton variant='text' width={250} height={18} />
          </div>
        </div>
        <Skeleton variant='rectangular' width='100%' height={250} />
        <div className='detail-page-content'>
          <div className='detail-page-section'>
            <Skeleton variant='text' width={120} height={20} />
            <Skeleton variant='rectangular' width='100%' height={200} />
          </div>
          <div className='detail-page-section'>
            <Skeleton variant='text' width={120} height={20} />
            <Skeleton variant='rectangular' width='100%' height={200} />
          </div>
        </div>
      </div>
    );
  }

  // Error state
  if (error && !data) {
    return (
      <div className='detail-page'>
        <button
          className='detail-page-back-link'
          onClick={handleBackClick}
          aria-label={backLabel}
        >
          &larr; {backLabel}
        </button>
        <EmptyState
          title='Could not load artist'
          description={error}
          actions={[
            {
              label: backLabel,
              onClick: handleBackClick,
              variant: 'primary',
            },
          ]}
        />
      </div>
    );
  }

  // No data state
  if (!data) {
    return (
      <div className='detail-page'>
        <button
          className='detail-page-back-link'
          onClick={handleBackClick}
          aria-label={backLabel}
        >
          &larr; {backLabel}
        </button>
        <EmptyState
          title='No data found'
          description={`No listening data available for "${artistName}".`}
          actions={[
            {
              label: backLabel,
              onClick: handleBackClick,
              variant: 'primary',
            },
          ]}
        />
      </div>
    );
  }

  const ownedCount = data.albums.filter(a => a.inCollection).length;
  const shownAlbums = ownedOnly
    ? data.albums.filter(a => a.inCollection)
    : data.albums;

  const encodedArtist = encodeURIComponent(data.artist);
  const encodedCleanArtist = encodeURIComponent(cleanArtistName);

  return (
    <div className='detail-page'>
      {/* Back navigation */}
      <button
        className='detail-page-back-link'
        onClick={handleBackClick}
        aria-label={backLabel}
      >
        &larr; {backLabel}
      </button>

      {/* Header: image + artist info */}
      <div className='detail-page-header'>
        {imageUrl ? (
          <img className='detail-page-image' src={imageUrl} alt={data.artist} />
        ) : (
          <div className='detail-page-image-placeholder' aria-hidden='true'>
            &#9835;
          </div>
        )}
        <div className='detail-page-info'>
          <h1 className='detail-page-title'>{data.artist}</h1>
          <GenreLine artist={data.artist} />
          <p className='detail-page-meta'>
            {data.totalPlayCount.toLocaleString()} total scrobbles
            {firstPlayedDisplay && (
              <> &middot; First played: {firstPlayedDisplay}</>
            )}
            {lastPlayedDisplay && (
              <> &middot; Last played: {lastPlayedDisplay}</>
            )}
          </p>
          <ListenedTracks
            firstTrack={data.firstTrack}
            lastTrack={data.lastTrack}
            pageArtist={data.artist}
          />
          <div className='detail-page-external-links'>
            <a
              href={`https://open.spotify.com/search/${encodedArtist}`}
              target='_blank'
              rel='noopener noreferrer'
              aria-label={`Search ${data.artist} on Spotify`}
            >
              &#9654; Play on Spotify
            </a>
            <a
              href={`https://www.last.fm/music/${encodedCleanArtist}`}
              target='_blank'
              rel='noopener noreferrer'
              aria-label={`View ${data.artist} on Last.fm`}
            >
              &#8599; Last.fm
            </a>
            <a
              href={`https://www.discogs.com/search/?q=${encodedArtist}&type=artist`}
              target='_blank'
              rel='noopener noreferrer'
              aria-label={`Search ${data.artist} on Discogs`}
            >
              &#8599; Discogs
            </a>
          </div>
        </div>
      </div>

      {/* Play Trend Chart */}
      <PlayTrendChart
        data={data.playTrend}
        periodLabel={trendPeriod}
        onPeriodChange={handlePeriodChange}
        loading={loading}
      />

      {/* Two-column content: Top Tracks | Albums */}
      <div className='detail-page-content'>
        {/* Top Tracks */}
        <div className='detail-page-section'>
          <h3>Top Tracks</h3>
          {data.topTracks.length === 0 ? (
            <p className='detail-page-meta'>No track data available.</p>
          ) : (
            <ul className='detail-page-top-tracks'>
              {data.topTracks.map((track, index) => (
                <li
                  key={`${track.track}-${track.album}`}
                  className='detail-page-track-item'
                >
                  <span className='detail-page-track-rank'>{index + 1}.</span>
                  <span className='detail-page-track-name'>
                    <TrackLink
                      artist={data.artist}
                      track={track.track}
                      album={track.album}
                    />
                  </span>
                  <span className='detail-page-track-count'>
                    {track.playCount.toLocaleString()}
                  </span>
                  <IconButton
                    icon={<>&#9654;</>}
                    size='small'
                    onClick={() =>
                      playTrackOnSpotify(data.artist, track.track, track.album)
                    }
                    aria-label={`Play ${track.track} on Spotify`}
                    title={`Play ${track.track} on Spotify`}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Albums */}
        <div className='detail-page-section'>
          <div className='artist-albums-header'>
            <h3>Albums</h3>
            {ownedCount > 0 && ownedCount < data.albums.length && (
              <div
                className='artist-albums-filter'
                role='group'
                aria-label='Which albums to show'
              >
                <Button
                  size='small'
                  variant={ownedOnly ? 'outline' : 'primary'}
                  className='button--filter'
                  aria-pressed={!ownedOnly}
                  onClick={() => setOwnedOnly(false)}
                >
                  All ({data.albums.length})
                </Button>
                <Button
                  size='small'
                  variant={ownedOnly ? 'primary' : 'outline'}
                  className='button--filter'
                  aria-pressed={ownedOnly}
                  onClick={() => setOwnedOnly(true)}
                >
                  In collection ({ownedCount})
                </Button>
              </div>
            )}
          </div>
          {data.albums.length === 0 ? (
            <p className='detail-page-meta'>No album data available.</p>
          ) : (
            <div className='detail-page-albums'>
              {shownAlbums.map(album => (
                <div key={rowKey(album)} className='detail-page-album-entry'>
                  <div className='detail-page-album-item'>
                    {album.coverUrl ? (
                      <img
                        className='detail-page-album-cover'
                        src={album.coverUrl}
                        alt={album.album}
                      />
                    ) : (
                      <div
                        className='detail-page-album-cover-placeholder'
                        aria-hidden='true'
                      >
                        &#9835;
                      </div>
                    )}
                    <div className='detail-page-album-info'>
                      <div className='detail-page-album-name'>
                        <AlbumLink
                          artist={creditOf(album, data.artist)}
                          album={album.album}
                        />
                      </div>
                      <div className='detail-page-album-meta'>
                        {album.playCount > 0
                          ? `${album.playCount.toLocaleString()} plays`
                          : 'Not played yet'}
                        {album.inCollection && (
                          <>
                            {' '}
                            <Badge variant='success' size='small'>
                              In Collection
                            </Badge>
                          </>
                        )}
                      </div>
                    </div>
                    {album.playCount > 0 && (
                      <IconButton
                        icon={
                          expandedArcAlbum === rowKey(album) ? (
                            <ChevronUp size={16} aria-hidden='true' />
                          ) : (
                            <ChevronDown size={16} aria-hidden='true' />
                          )
                        }
                        size='small'
                        variant='ghost'
                        onClick={() =>
                          setExpandedArcAlbum(prev =>
                            prev === rowKey(album) ? null : rowKey(album)
                          )
                        }
                        aria-label={
                          expandedArcAlbum === rowKey(album)
                            ? `Hide listening arc for ${album.album}`
                            : `Show listening arc for ${album.album}`
                        }
                        title='Toggle listening arc'
                      />
                    )}
                    {data.albums.length > 1 &&
                      (album.historyEntries?.length ?? 0) > 0 && (
                        <IconButton
                          icon={<Merge size={16} aria-hidden='true' />}
                          size='small'
                          variant='ghost'
                          onClick={() => setMergeSource(album)}
                          aria-label={`Merge ${album.album} into another album`}
                          title='Merge into another album version'
                        />
                      )}
                    <IconButton
                      icon={<>&#9654;</>}
                      size='small'
                      onClick={() =>
                        playAlbumOnSpotify(
                          creditOf(album, data.artist),
                          album.album
                        )
                      }
                      aria-label={`Play ${album.album} on Spotify`}
                      title={`Play ${album.album} on Spotify`}
                    />
                  </div>
                  {expandedArcAlbum === rowKey(album) && (
                    <div className='detail-page-album-arc'>
                      <AlbumListeningArc
                        artist={creditOf(album, data.artist)}
                        album={album.album}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Listening Stats */}
      <div className='detail-page-section'>
        <h3>Listening Stats</h3>
        <div className='detail-page-stats-row'>
          <div className='detail-page-stat-card'>
            <div className='stat-label'>This Week</div>
            <div className='stat-value'>
              {data.periodCounts.thisWeek.toLocaleString()}
            </div>
          </div>
          <div className='detail-page-stat-card'>
            <div className='stat-label'>This Month</div>
            <div className='stat-value'>
              {data.periodCounts.thisMonth.toLocaleString()}
            </div>
          </div>
          <div className='detail-page-stat-card'>
            <div className='stat-label'>This Year</div>
            <div className='stat-value'>
              {data.periodCounts.thisYear.toLocaleString()}
            </div>
          </div>
          <div className='detail-page-stat-card'>
            <div className='stat-label'>All Time</div>
            <div className='stat-value'>
              {data.periodCounts.allTime.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      <Modal
        isOpen={mergeSource !== null}
        onClose={() => setMergeSource(null)}
        title='Merge album versions'
        size='medium'
        loading={merging}
      >
        {mergeSource && (
          <>
            <p className='artist-merge-intro'>
              Count plays of <strong>{mergeSource.album}</strong> as another
              version of the same album:
            </p>
            <ul className='artist-merge-target-list'>
              {data.albums
                .filter(a => rowKey(a) !== rowKey(mergeSource))
                .map(target => (
                  <li key={rowKey(target)}>
                    <button
                      type='button'
                      className='artist-merge-target'
                      onClick={() => handleMergeInto(target)}
                      disabled={merging}
                    >
                      <span className='artist-merge-target-name'>
                        {target.album}
                      </span>
                      <span className='artist-merge-target-meta'>
                        {target.playCount.toLocaleString()} plays
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        )}
        <ModalFooter>
          <Button
            variant='secondary'
            onClick={() => setMergeSource(null)}
            disabled={merging}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </div>
  );
};

export default ArtistDetailPage;
