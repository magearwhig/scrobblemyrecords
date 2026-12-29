import { ExternalLink, Disc3, Play, Unlink } from 'lucide-react';
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';

import './AlbumDetailPage.page.css';

import { AlbumDetailRecord, AlbumDetailResponse } from '../../shared/types';
import AlbumLabelLine from '../components/AlbumLabelLine';
import ArtistCreditLinks from '../components/ArtistCreditLinks';
import ArtistLink from '../components/ArtistLink';
import CoverImage from '../components/CoverImage';
import AddToCrateMenu from '../components/crates/AddToCrateMenu';
import GenreLine from '../components/GenreLine';
import ListenedTracks from '../components/ListenedTracks';
import OwnedAlbumLabelLine from '../components/OwnedAlbumLabelLine';
import { AlbumListeningArc } from '../components/stats/AlbumListeningArc';
import AlbumTracksSection from '../components/stats/AlbumTracksSection';
import { Button, IconButton } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../hooks/useNotifications';
import { ROUTES, navigate } from '../routes';
import { getApiService } from '../services/api';
import { statsApi } from '../services/statsApi';
import { lookUpMissingCovers } from '../utils/albumCovers';
import { formatLocalDateOnly, formatRelativeTime } from '../utils/dateUtils';
import {
  albumPage,
  backLink,
  openRecord,
  readAlbumFromUrl,
} from '../utils/detailLinks';
import { createLogger } from '../utils/logger';
import { playAlbumOnSpotify } from '../utils/spotifyUtils';

const logger = createLogger('AlbumDetailPage');

/**
 * Strip Discogs disambiguation suffix like " (2)" from artist names
 * for use in Last.fm URLs where the suffix is not valid.
 */
const stripDisambiguation = (name: string): string =>
  name.replace(/\s+\(\d+\)$/, '');

/** What tells one pressing from another: year, format, label, catalog no. */
const recordDetails = (record: AlbumDetailRecord): string =>
  [
    record.year ? String(record.year) : '',
    record.format.join(', '),
    Array.from(new Set(record.label)).join(', '),
    record.catalogNumber ?? '',
  ]
    .filter(Boolean)
    .join(' · ');

/** Album identification stored in localStorage by AlbumLink navigation. */
interface SelectedAlbumInfo {
  artist: string;
  album: string;
}

/**
 * Album overview: play stats, tracks, listening arc, the records you own of
 * it and any surfaced mappings (album / artist / compound). The album comes
 * from the URL (`#album?artist=&album=`, see utils/detailLinks), else from
 * `localStorage('selectedAlbum')` for older links. Back goes to `returnTo` /
 * `from`, falling back to `#stats`.
 */
const AlbumDetailPage: React.FC = () => {
  const { state } = useApp();
  const api = getApiService(state.serverUrl);
  const { addNotification } = useNotifications();
  const [data, setData] = useState<AlbumDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');

  /**
   * The album to show: from the URL (#album?artist=&album=), else the one
   * stored by older links. `null` when missing, malformed or half given:
   * the page shows a friendly empty state rather than a stale album.
   */
  const readAlbumInfo = (): SelectedAlbumInfo | null => {
    const fromUrl = readAlbumFromUrl();
    if (fromUrl) {
      // Artist, track and label pages still come back by route only, to
      // the stored album: keep it this one
      try {
        localStorage.setItem('selectedAlbum', JSON.stringify(fromUrl));
      } catch {
        // Storage unavailable: those back links show no album
      }
    }
    if (fromUrl !== undefined) return fromUrl;
    const raw = localStorage.getItem('selectedAlbum');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<SelectedAlbumInfo>;
      if (
        typeof parsed.artist !== 'string' ||
        typeof parsed.album !== 'string' ||
        !parsed.artist ||
        !parsed.album
      ) {
        return null;
      }
      return { artist: parsed.artist, album: parsed.album };
    } catch (err) {
      logger.error('Failed to parse selectedAlbum from localStorage', err);
      return null;
    }
  };
  const [albumInfo, setAlbumInfo] = useState<SelectedAlbumInfo | null>(
    readAlbumInfo
  );
  const [back, setBack] = useState(() => backLink(ROUTES.STATS));

  // The route stays the same when only the album changes, so nothing
  // remounts: follow the URL here
  useEffect(() => {
    const onHashChange = () => {
      if (!window.location.hash.startsWith(`#${ROUTES.ALBUM_DETAIL}`)) return;
      const next = readAlbumInfo();
      setAlbumInfo(current =>
        current?.artist === next?.artist && current?.album === next?.album
          ? current
          : next
      );
      setBack(current => {
        const nextBack = backLink(ROUTES.STATS);
        return current.target === nextBack.target ? current : nextBack;
      });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const backLabel = back.label;

  const handleBackClick = useCallback(() => {
    navigate(back.target);
  }, [back]);

  const fetchAlbumDetail = useCallback(
    async (info: SelectedAlbumInfo, signal: AbortSignal) => {
      try {
        setLoading(true);
        setError('');
        const result = await statsApi.getAlbumDetail(info.artist, info.album);

        if (signal.aborted) return;

        if (result.success && result.data) {
          const detail = result.data;
          setData(detail);
          // An album not in the collection has no cover yet: look one up
          // after the page shows, so it never waits on Last.fm
          if (!detail.coverUrl) {
            void lookUpMissingCovers(detail.artist, [detail]).then(found => {
              const coverUrl = found.get(detail.album);
              if (coverUrl && !signal.aborted) {
                setData(current =>
                  current === detail ? { ...detail, coverUrl } : current
                );
              }
            });
          }
        } else {
          const message = result.error || 'Failed to load album details.';
          setError(message);
          logger.warn('Album detail fetch failed', {
            artist: info.artist,
            album: info.album,
          });
        }
      } catch (err) {
        if (signal.aborted) return;
        const message =
          err instanceof Error ? err.message : 'Unknown error occurred';
        setError(message);
        logger.error('Error fetching album detail', {
          artist: info.artist,
          album: info.album,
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

  useEffect(() => {
    if (!albumInfo) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    fetchAlbumDetail(albumInfo, controller.signal);
    return () => controller.abort();
  }, [albumInfo, fetchAlbumDetail]);

  /** Reload after a change made on this page (track merge or unmerge) */
  const reload = useCallback(() => {
    if (!albumInfo) return;
    void fetchAlbumDetail(albumInfo, new AbortController().signal);
  }, [albumInfo, fetchAlbumDetail]);

  /** Stop counting a track name as another track of this album */
  const handleUnmergeTrack = useCallback(
    async (
      historyArtist: string,
      historyAlbum: string,
      historyTrack: string
    ) => {
      try {
        await api.removeTrackMapping(historyArtist, historyAlbum, historyTrack);
        reload();
      } catch (err) {
        addNotification({
          type: 'alert',
          title: 'Unmerge failed',
          message:
            err instanceof Error ? err.message : 'Failed to unmerge track',
        });
      }
    },
    [api, addNotification, reload]
  );

  /** Unmerge a history album version from this album by removing its mapping. */
  const handleUnmerge = useCallback(
    async (historyArtist: string, historyAlbum: string) => {
      if (!albumInfo) return;
      try {
        await api.removeDiscoveryAlbumMapping(historyArtist, historyAlbum);
        const controller = new AbortController();
        await fetchAlbumDetail(albumInfo, controller.signal);
      } catch (err) {
        addNotification({
          type: 'alert',
          title: 'Unmerge failed',
          message:
            err instanceof Error ? err.message : 'Failed to unmerge album',
        });
      }
    },
    [albumInfo, api, addNotification, fetchAlbumDetail]
  );

  const firstPlayedDisplay = useMemo(() => {
    if (!data?.firstPlayed) return null;
    return formatLocalDateOnly(data.firstPlayed * 1000);
  }, [data?.firstPlayed]);

  const lastPlayedDisplay = useMemo(() => {
    if (!data?.lastPlayed) return null;
    return formatRelativeTime(data.lastPlayed);
  }, [data?.lastPlayed]);

  /**
   * Presentation-ready artist name. The resolver-derived `data.artist` is
   * the canonical key (often lowercased for compound artists), so when the
   * album is in the collection we prefer the proper-cased Discogs name for
   * any visible / aria / external-URL surface. Stays in sync with the
   * backend agent's downstream note #1.
   */
  const displayArtist = useMemo(() => {
    if (!data) return '';
    return data.inCollection && data.collectionArtist
      ? data.collectionArtist
      : data.artist;
  }, [data]);

  const cleanArtistName = useMemo(
    () => stripDisambiguation(displayArtist),
    [displayArtist]
  );

  /** Release Details for one record you own, to scrobble or manage it */
  const openOwnedRecord = useCallback(
    (releaseId: number, artist: string, title: string) =>
      // CollectionItem.id is the Discogs release id. Back comes to this
      // album by name, even when an older link opened it from storage.
      openRecord(
        { id: releaseId, artist, title, owned: true },
        {
          cameFrom: albumInfo
            ? albumPage(albumInfo.artist, albumInfo.album)
            : undefined,
        }
      ),
    [albumInfo]
  );

  const handleViewInCollection = useCallback(() => {
    if (!data?.collectionReleaseId) return;
    openOwnedRecord(
      data.collectionReleaseId,
      data.collectionArtist ?? data.artist,
      data.collectionAlbum ?? data.album
    );
  }, [data, openOwnedRecord]);

  // Several records: take you to the list to pick one
  const recordsRef = useRef<HTMLElement>(null);
  const chooseRecord = useCallback(() => {
    const list = recordsRef.current;
    list?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    list?.focus({ preventScroll: true });
  }, []);

  const handlePlayAlbum = useCallback(() => {
    if (!data) return;
    playAlbumOnSpotify(displayArtist, data.album);
  }, [data, displayArtist]);

  // ----- Loading state ---------------------------------------------------
  if (loading) {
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
          <Skeleton variant='rectangular' width={120} height={120} />
          <div className='detail-page-info'>
            <Skeleton variant='text' width={260} height={32} />
            <Skeleton variant='text' width={180} height={20} />
            <Skeleton variant='text' width={300} height={18} />
          </div>
        </div>
        <Skeleton variant='rectangular' width='100%' height={220} />
        <div className='album-detail-content-grid'>
          <Skeleton variant='rectangular' width='100%' height={300} />
          <Skeleton variant='rectangular' width='100%' height={300} />
        </div>
      </div>
    );
  }

  // ----- Empty state: no album selected ---------------------------------
  if (!albumInfo) {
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
          title='No album selected'
          description='Open an album from your stats, history, or an artist page to see its details here.'
          actions={[
            { label: backLabel, onClick: handleBackClick, variant: 'primary' },
          ]}
        />
      </div>
    );
  }

  // ----- Error state ----------------------------------------------------
  if (error || !data) {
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
          title='Could not load album'
          description={
            error || `No listening data available for "${albumInfo.album}".`
          }
          actions={[
            { label: backLabel, onClick: handleBackClick, variant: 'primary' },
          ]}
        />
      </div>
    );
  }

  const encodedAlbum = encodeURIComponent(data.album);
  const encodedCleanArtist = encodeURIComponent(cleanArtistName);
  const lastfmUrl = `https://www.last.fm/music/${encodedCleanArtist}/${encodedAlbum}`;
  // The record you own, or a search for the album's releases
  const discogsUrl =
    data.inCollection && data.collectionReleaseId && data.records.length <= 1
      ? `https://www.discogs.com/release/${data.collectionReleaseId}`
      : `https://www.discogs.com/search/?${new URLSearchParams({
          q: `${cleanArtistName} ${data.album}`,
          type: 'master',
        })}`;

  const { mappings } = data;
  const hasAnyMappingCard =
    Boolean(mappings.albumMapping) ||
    Boolean(mappings.artistMapping) ||
    Boolean(mappings.compoundArtist) ||
    (Array.isArray(mappings.mergedTracks) &&
      mappings.mergedTracks.length > 0) ||
    (Array.isArray(mappings.mergedVersions) &&
      mappings.mergedVersions.length > 0);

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

      {/* Header: cover + album info */}
      <div className='detail-page-header album-detail-header'>
        <CoverImage
          className='album-detail-cover'
          src={data.coverUrl}
          alt={`${data.album} cover`}
          fallback={
            <div className='album-detail-cover-placeholder' aria-hidden='true'>
              <Disc3 size={48} aria-hidden='true' />
            </div>
          }
        />
        <div className='detail-page-info'>
          <h1 className='detail-page-title' title={data.album}>
            {data.album}
          </h1>
          <p className='detail-page-meta album-detail-artist-line'>
            by <ArtistCreditLinks credit={displayArtist} />
          </p>
          {/* Keyed by the names the album was opened with: the server maps
              them to the album key the label pages use */}
          {!data.inCollection && albumInfo && (
            <AlbumLabelLine artist={albumInfo.artist} album={albumInfo.album} />
          )}
          {data.inCollection && (
            <OwnedAlbumLabelLine
              recordLabels={data.records.map(record => record.label)}
            />
          )}
          {albumInfo && (
            <GenreLine artist={albumInfo.artist} album={albumInfo.album} />
          )}
          <p className='detail-page-meta'>
            {data.playCount.toLocaleString()}{' '}
            {data.playCount === 1 ? 'scrobble' : 'scrobbles'}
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
            pageArtist={displayArtist}
            pageAlbum={data.album}
          />

          <div className='album-detail-actions'>
            <Button
              variant='outline'
              size='small'
              onClick={handlePlayAlbum}
              iconLeft={<Play size={14} aria-hidden='true' />}
              aria-label={`Play ${data.album} on Spotify`}
            >
              Play on Spotify
            </Button>
            <a
              className='album-detail-external-link'
              href={lastfmUrl}
              target='_blank'
              rel='noopener noreferrer'
              aria-label={`View ${data.album} on Last.fm`}
            >
              <ExternalLink size={14} aria-hidden='true' /> Last.fm
            </a>
            <a
              className='album-detail-external-link'
              href={discogsUrl}
              target='_blank'
              rel='noopener noreferrer'
              aria-label={`View ${data.album} on Discogs`}
            >
              <ExternalLink size={14} aria-hidden='true' /> Discogs
            </a>
            {data.records.length > 1 ? (
              <Button
                variant='secondary'
                size='small'
                onClick={chooseRecord}
                iconLeft={<Disc3 size={14} aria-hidden='true' />}
              >
                Choose a record
              </Button>
            ) : (
              data.inCollection &&
              data.collectionReleaseId && (
                <Button
                  variant='secondary'
                  size='small'
                  onClick={handleViewInCollection}
                  iconLeft={<Disc3 size={14} aria-hidden='true' />}
                >
                  Scrobble this record
                </Button>
              )
            )}
            {data.inCollection && data.collectionReleaseId && (
              <AddToCrateMenu
                releaseIds={[data.collectionReleaseId]}
                albumTitle={data.album}
              />
            )}
          </div>
        </div>
      </div>

      {/* Listening Arc — full width, fetches its own data */}
      <section
        className='album-detail-arc-section'
        aria-label='Listening arc over time'
      >
        <AlbumListeningArc artist={data.artist} album={data.album} />
      </section>

      {/* Two-column content: Tracks | Mappings */}
      <div className='album-detail-content-grid'>
        {/* Tracks list */}
        <AlbumTracksSection
          tracks={data.tracks}
          displayArtist={displayArtist}
          album={data.album}
          mappingAlbum={
            data.trackMappingAlbum ?? { artist: data.artist, album: data.album }
          }
          onMerged={reload}
        />

        {/* Mappings & Info */}
        <div className='album-detail-mappings-column'>
          {!hasAnyMappingCard && !data.inCollection && (
            <div className='detail-page-section'>
              <h3>Info</h3>
              <p className='detail-page-meta'>
                No special mappings or collection link for this album.
              </p>
            </div>
          )}

          {data.records.length > 0 && (
            <section
              ref={recordsRef}
              tabIndex={-1}
              className='detail-page-section album-detail-mapping-card album-detail-records'
              aria-labelledby='album-detail-records-heading'
            >
              <h3 id='album-detail-records-heading'>
                {data.records.length === 1 ? 'Your record' : 'Your records'}
              </h3>
              <ul className='album-detail-record-list'>
                {data.records.map(record => {
                  const detailsId = `album-detail-record-${record.releaseId}`;
                  return (
                    <li key={record.releaseId} className='album-detail-record'>
                      <CoverImage
                        className='album-detail-record-cover'
                        src={record.coverUrl}
                        fallback={
                          <div
                            className='album-detail-record-cover album-detail-record-cover--empty'
                            aria-hidden='true'
                          >
                            <Disc3 size={20} aria-hidden='true' />
                          </div>
                        }
                      />
                      <div className='album-detail-record-info'>
                        <span className='album-detail-record-name'>
                          {record.artist} &mdash; {record.title}
                        </span>
                        <span
                          id={detailsId}
                          className='album-detail-record-details'
                        >
                          {recordDetails(record)}
                        </span>
                        <Button
                          variant='outline'
                          size='small'
                          onClick={() =>
                            openOwnedRecord(
                              record.releaseId,
                              record.artist,
                              record.title
                            )
                          }
                          iconLeft={<Disc3 size={14} aria-hidden='true' />}
                          aria-label={`Scrobble this record: ${record.title}`}
                          aria-describedby={detailsId}
                        >
                          Scrobble this record
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {mappings.albumMapping && (
            <div className='detail-page-section album-detail-mapping-card'>
              <h3>Album Mapping</h3>
              <p className='detail-page-meta'>
                {mappings.albumMapping.collectionLinked === false
                  ? 'This Last.fm album is counted as another album in your history.'
                  : 'This Last.fm album maps to a different name in your Discogs collection.'}
              </p>
              <dl className='album-detail-mapping-grid'>
                <dt>Last.fm</dt>
                <dd>
                  {mappings.albumMapping.historyArtist} &mdash;{' '}
                  {mappings.albumMapping.historyAlbum}
                </dd>
                <dt>
                  {mappings.albumMapping.collectionLinked === false
                    ? 'Merged into'
                    : 'Discogs'}
                </dt>
                <dd>
                  {mappings.albumMapping.collectionArtist} &mdash;{' '}
                  {mappings.albumMapping.collectionAlbum}
                </dd>
              </dl>
            </div>
          )}

          {mappings.artistMapping && (
            <div className='detail-page-section album-detail-mapping-card'>
              <h3>Artist Mapping</h3>
              <p className='detail-page-meta'>
                Discogs artist name is mapped to a different Last.fm name.
              </p>
              <dl className='album-detail-mapping-grid'>
                <dt>Discogs</dt>
                <dd>{mappings.artistMapping.discogsName}</dd>
                <dt>Last.fm</dt>
                <dd>{mappings.artistMapping.lastfmName}</dd>
              </dl>
            </div>
          )}

          {mappings.compoundArtist?.components.length === 1 && (
            // Another name of one artist (a pseudonym)
            <div className='detail-page-section album-detail-mapping-card'>
              <h3>Another name</h3>
              <p className='detail-page-meta'>
                <strong>{mappings.compoundArtist.compoundName}</strong> is
                another name of{' '}
                <ArtistLink artist={mappings.compoundArtist.components[0]} />,
                so its plays count for them.
              </p>
            </div>
          )}

          {mappings.compoundArtist &&
            mappings.compoundArtist.components.length > 1 && (
              <div className='detail-page-section album-detail-mapping-card'>
                <h3>Compound Artist</h3>
                <p className='detail-page-meta'>
                  <strong>{mappings.compoundArtist.compoundName}</strong> is
                  composed of:
                </p>
                <ul className='album-detail-component-list'>
                  {mappings.compoundArtist.components.map(name => (
                    <li key={name}>
                      <ArtistLink artist={name} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

          {Array.isArray(mappings.mergedTracks) &&
            mappings.mergedTracks.length > 0 && (
              <div className='detail-page-section album-detail-mapping-card'>
                <h3>Merged Tracks</h3>
                <p className='detail-page-meta'>
                  Track names counted as another track of this album.
                </p>
                <ul className='album-detail-alias-list'>
                  {mappings.mergedTracks.map(merged => (
                    <li
                      key={`${merged.historyAlbum}|${merged.historyTrack}`}
                      className='album-detail-alias-item'
                    >
                      <span>
                        {merged.historyTrack} &rarr; {merged.cacheTrack}
                      </span>
                      <IconButton
                        icon={<Unlink size={16} aria-hidden='true' />}
                        size='small'
                        variant='ghost'
                        onClick={() =>
                          void handleUnmergeTrack(
                            merged.historyArtist,
                            merged.historyAlbum,
                            merged.historyTrack
                          )
                        }
                        aria-label={`Unmerge ${merged.historyTrack}`}
                        title='Count this track name on its own again'
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}

          {Array.isArray(mappings.mergedVersions) &&
            mappings.mergedVersions.length > 0 && (
              <div className='detail-page-section album-detail-mapping-card'>
                <h3>Merged Versions</h3>
                <p className='detail-page-meta'>
                  Other album names counted as this album.
                </p>
                <ul className='album-detail-alias-list'>
                  {mappings.mergedVersions.map(version => (
                    <li
                      key={`${version.historyArtist}|${version.historyAlbum}`}
                      className='album-detail-alias-item'
                    >
                      <span>
                        {version.historyArtist} &mdash; {version.historyAlbum}
                      </span>
                      <IconButton
                        icon={<Unlink size={16} aria-hidden='true' />}
                        size='small'
                        variant='ghost'
                        onClick={() =>
                          handleUnmerge(
                            version.historyArtist,
                            version.historyAlbum
                          )
                        }
                        aria-label={`Unmerge ${version.historyAlbum}`}
                        title='Unmerge this album version'
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
        </div>
      </div>
    </div>
  );
};

export default AlbumDetailPage;
