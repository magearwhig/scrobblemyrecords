import { Disc3, Eye, EyeOff, Play, User } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  EmergingFavorite,
  EmergingFavoriteKind,
  EmergingFavoritesResult,
  LocalWantItem,
} from '../../../shared/types';
import { getApiService } from '../../services/api';
import { imagesApi, statsApi } from '../../services/statsApi';
import { openRecord } from '../../utils/detailLinks';
import { createLogger } from '../../utils/logger';
import {
  playAlbumOnSpotify,
  playArtistOnSpotify,
  playTrackOnSpotify,
} from '../../utils/spotifyUtils';
import {
  WishlistMatchItem,
  isInWishlist,
  wishlistMatchItem,
} from '../../utils/wishlistMatch';
import AlbumLink from '../AlbumLink';
import ArtistCreditLinks from '../ArtistCreditLinks';
import ArtistLink from '../ArtistLink';
import TrackLink from '../TrackLink';
import { Button } from '../ui/Button';

import './EmergingFavoritesSection.css';

const logger = createLogger('EmergingFavoritesSection');

type Mode = 'new' | 'rising';

const KINDS: Array<[EmergingFavoriteKind, string]> = [
  ['artists', 'Artists'],
  ['albums', 'Albums'],
  ['tracks', 'Tracks'],
];

const WINDOWS: Array<[number, string]> = [
  [30, '30 days'],
  [90, '90 days'],
  [180, '6 months'],
  [365, 'year'],
];

/** Rows shown before Show all */
const SHOWN = 6;

const DAY = 24 * 60 * 60;

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "today", "5 days ago", "3 weeks ago", "4 months ago", "2 years ago" */
function ago(seconds: number): string {
  const days = Math.max(0, Math.floor(seconds / DAY));
  if (days === 0) return 'today';
  if (days < 14) return `${plural(days, 'day')} ago`;
  if (days < 60) return `${plural(Math.floor(days / 7), 'week')} ago`;
  if (days < 365) return `${plural(Math.floor(days / 30), 'month')} ago`;
  return `${plural(Math.floor(days / 365), 'year')} ago`;
}

/** "Sep 14", or "Sep 14, 2025" in another year */
function shortDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(!sameYear && { year: 'numeric' }),
  });
}

const windowText = (days: number) =>
  days === 365 ? 'the last year' : `the last ${days} days`;

/** "On 9 days · 6 of the 8 weeks since" (New) or "of the last 13 weeks" */
function returnsText(row: EmergingFavorite, mode: Mode): string {
  const active = row.weeks.filter(n => n > 0).length;
  const days = `On ${plural(row.listeningDays, 'day')}`;
  if (mode === 'new') {
    const first = row.weeks.findIndex(n => n > 0);
    const since = first < 0 ? 0 : row.weeks.length - first;
    if (since <= 1) return `${days} · all this week`;
    return `${days} · ${active} of the ${since} weeks since`;
  }
  return `${days} · ${active} of the last ${row.weeks.length} weeks`;
}

/** Scrobbles per week as small bars, oldest first */
const Sparkline: React.FC<{ weeks: number[] }> = ({ weeks }) => {
  const most = Math.max(1, ...weeks);
  const width = weeks.length * 6;
  return (
    <svg
      className='emerging-sparkline'
      viewBox={`0 0 ${width} 20`}
      width={width}
      height='20'
      aria-hidden='true'
    >
      {weeks.map((n, i) => {
        const height = n === 0 ? 1 : Math.max(3, Math.round((n / most) * 20));
        return (
          <rect
            key={i}
            className={n === 0 ? 'emerging-sparkline-empty' : undefined}
            x={i * 6}
            y={20 - height}
            width='4'
            height={height}
            rx='1'
          />
        );
      })}
    </svg>
  );
};

/** The local want list matches names whatever their case */
const wantKey = (artist: string, album: string) =>
  `${artist}:${album}`.toLowerCase().trim();

const rowKey = (row: EmergingFavorite) =>
  [row.artist, row.album ?? '', row.track ?? ''].join('\u0000');

const imageKey = (row: EmergingFavorite) =>
  row.album
    ? `${row.artist.toLowerCase().trim()}|${row.album.toLowerCase().trim()}`
    : row.artist.toLowerCase().trim();

/**
 * Stats → Emerging Favorites: artists, albums and tracks you started
 * scrobbling a lot lately (New), or barely scrobbled before and a lot now
 * (Rising). Counted on the server by play identity; loads when scrolled
 * into view.
 */
export const EmergingFavoritesSection: React.FC = () => {
  const [kind, setKind] = useState<EmergingFavoriteKind>('artists');
  const [mode, setMode] = useState<Mode>('new');
  const [windowDays, setWindowDays] = useState(90);
  const [data, setData] = useState<EmergingFavoritesResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [reloads, setReloads] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [images, setImages] = useState<Record<string, string | null>>({});
  const [monitored, setMonitored] = useState<Set<string>>(new Set());
  const [wishlist, setWishlist] = useState<WishlistMatchItem[]>([]);
  const [adding, setAdding] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const node = sectionRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries[0].isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    statsApi
      .getEmergingFavorites(windowDays)
      .then(res => {
        if (!live) return;
        if (!res.success || !res.data) {
          setFailed(true);
          return;
        }
        setData(res.data);
      })
      .catch(err => {
        logger.error('Failed to load emerging favorites', err);
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [visible, windowDays, reloads]);

  // Monitored and wishlisted albums, once. Each is added to what's there,
  // so a Monitor made while they load is kept
  useEffect(() => {
    if (!visible) return;
    const api = getApiService();
    api
      .getLocalWantList()
      .then((wanted: LocalWantItem[]) =>
        setMonitored(
          prev =>
            new Set([
              ...prev,
              ...wanted.map(item => wantKey(item.artist, item.album)),
            ])
        )
      )
      .catch(err => logger.warn('Failed to load the want list', err));
    api
      .getWishlist()
      .then(wished =>
        setWishlist(
          wished.map(item => wishlistMatchItem(item.artist, item.title))
        )
      )
      .catch(err => logger.warn('Failed to load the wishlist', err));
  }, [visible]);

  // Pictures: artists' images, album covers for albums you don't own
  useEffect(() => {
    if (!data) return;
    let live = true;
    const artists = new Set<string>();
    const albums = new Map<string, { artist: string; album: string }>();
    for (const [k] of KINDS) {
      for (const row of [...data[k].new, ...data[k].rising]) {
        if (row.ownedRecord?.release.cover_image) continue;
        if (row.album)
          albums.set(imageKey(row), {
            artist: row.artist,
            album: row.album,
          });
        else artists.add(row.artist);
      }
    }
    const found: Record<string, string | null> = {};
    Promise.all([
      artists.size > 0
        ? imagesApi.batchGetArtistImages(Array.from(artists))
        : null,
      albums.size > 0
        ? imagesApi.batchGetAlbumCovers(Array.from(albums.values()))
        : null,
    ])
      .then(results => {
        for (const res of results) {
          if (res?.success && res.data) Object.assign(found, res.data);
        }
        if (live) setImages(found);
      })
      .catch(err => logger.warn('Failed to load pictures', err));
    return () => {
      live = false;
    };
  }, [data]);

  const monitor = useCallback(
    async (row: EmergingFavorite) => {
      if (!row.album) return;
      const key = wantKey(row.artist, row.album);
      if (adding.has(key) || monitored.has(key)) return;
      setAdding(prev => new Set(prev).add(key));
      setNotice(null);
      try {
        await getApiService().addToLocalWantList({
          artist: row.artist,
          album: row.album,
          playCount: row.plays,
          lastPlayed: row.lastPlayed,
        });
        setMonitored(prev => new Set(prev).add(key));
      } catch (err) {
        logger.error('Failed to monitor album', err);
        setNotice(`Couldn't monitor ${row.album}. Try again.`);
      } finally {
        setAdding(prev => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [adding, monitored]
  );

  const hide = useCallback(async (artist: string) => {
    setNotice(null);
    try {
      await getApiService().hideArtist(artist);
      setHidden(prev => new Set(prev).add(artist));
      // Load again: the server leaves out every spelling of the artist, in
      // the albums and tracks too
      setReloads(n => n + 1);
    } catch (err) {
      logger.error('Failed to hide artist', err);
      setNotice(`Couldn't hide ${artist}. Try again.`);
    }
  }, []);

  const listOf = (k: EmergingFavoriteKind, m: Mode) =>
    (data?.[k][m] ?? []).filter(row => !hidden.has(row.artist));

  const rows = listOf(kind, mode);
  const shown = showAll ? rows : rows.slice(0, SHOWN);
  const kindName = KINDS.find(([k]) => k === kind)?.[1].toLowerCase();
  const minPlays = data?.minPlays[kind];

  const pictureOf = (row: EmergingFavorite) =>
    row.ownedRecord?.release.cover_image || images[imageKey(row)] || undefined;

  const switchButton = (
    label: string,
    pressed: boolean,
    onClick: () => void
  ) => (
    <Button
      key={label}
      size='small'
      variant={pressed ? 'primary' : 'ghost'}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {label}
    </Button>
  );

  const nameOf = (row: EmergingFavorite) => {
    if (row.track) {
      return (
        <>
          <TrackLink
            artist={row.artist}
            track={row.track}
            album={row.album ?? undefined}
          />
          <span className='emerging-row-by'>
            <ArtistCreditLinks credit={row.artist} />
          </span>
        </>
      );
    }
    if (row.album) {
      return (
        <>
          <AlbumLink artist={row.artist} album={row.album} />
          <span className='emerging-row-by'>
            <ArtistCreditLinks credit={row.artist} />
          </span>
        </>
      );
    }
    return <ArtistLink artist={row.artist} />;
  };

  const playsText = (row: EmergingFavorite) =>
    mode === 'new'
      ? `${plural(row.plays, 'scrobble')} · first scrobbled ${shortDate(row.firstPlayed)}`
      : `${plural(row.plays, 'scrobble')} in ${windowDays === 365 ? 'a year' : `${windowDays} days`} · ${row.playsBefore.toLocaleString()} before`;

  const spotify = (row: EmergingFavorite) => {
    if (row.track)
      playTrackOnSpotify(row.artist, row.track, row.album ?? undefined);
    else if (row.album) playAlbumOnSpotify(row.artist, row.album);
    else playArtistOnSpotify(row.artist);
  };

  const shelf = (row: EmergingFavorite) => {
    const record = row.ownedRecord;
    if (record) {
      return (
        <div className='emerging-pick'>
          <span className='emerging-pick-label'>On your shelf</span>
          <span className='emerging-pick-names'>
            <AlbumLink
              artist={record.release.artist}
              album={record.release.title}
            />
            {(row.ownedCount ?? 0) > 1 && (
              <span className='emerging-pick-note'>
                {plural(row.ownedCount ?? 0, 'record')}
              </span>
            )}
          </span>
          <span className='emerging-pick-note'>
            {`added ${ago(Date.now() / 1000 - Date.parse(record.date_added) / 1000)}`}
          </span>
          <Button
            size='small'
            variant='outline'
            iconLeft={<Disc3 size={14} aria-hidden='true' />}
            aria-label={`Open ${record.release.title}`}
            onClick={() =>
              openRecord({
                id: record.release.id,
                artist: record.release.artist,
                title: record.release.title,
                owned: true,
              })
            }
          >
            Open record
          </Button>
        </div>
      );
    }
    if (kind !== 'albums' || !row.album) return null;
    const key = wantKey(row.artist, row.album);
    if (isInWishlist(wishlist, row.artist, row.album)) {
      return <span className='emerging-status'>On your wishlist</span>;
    }
    if (monitored.has(key)) {
      return (
        <span className='emerging-status'>
          <Eye size={14} aria-hidden='true' /> Monitoring
        </span>
      );
    }
    return (
      <Button
        size='small'
        variant='outline'
        iconLeft={<Eye size={14} aria-hidden='true' />}
        aria-label={`Monitor ${row.album} for vinyl`}
        title='Monitor for vinyl availability'
        disabled={adding.has(key)}
        onClick={() => void monitor(row)}
      >
        Monitor
      </Button>
    );
  };

  const picks = (row: EmergingFavorite) => {
    if (kind === 'tracks') {
      return row.album ? (
        <div className='emerging-pick'>
          <span className='emerging-pick-label'>From</span>
          <span className='emerging-pick-names'>
            <AlbumLink artist={row.artist} album={row.album} />
          </span>
        </div>
      ) : null;
    }
    if (!row.topAlbum && !row.topTrack) return null;
    return (
      <div className='emerging-pick'>
        <span className='emerging-pick-label'>Start with</span>
        <span className='emerging-pick-names'>
          {row.topAlbum && (
            <AlbumLink
              artist={row.topAlbum.artist}
              album={row.topAlbum.album}
            />
          )}
          {row.topAlbum && row.topTrack && ' · '}
          {row.topTrack && (
            <TrackLink
              artist={row.topTrack.artist}
              track={row.topTrack.track}
              album={row.topTrack.album ?? undefined}
            />
          )}
        </span>
      </div>
    );
  };

  return (
    <section
      className='emerging-favorites'
      ref={sectionRef}
      aria-labelledby='emerging-title'
    >
      <div className='emerging-header'>
        <div>
          <h2 id='emerging-title'>Emerging Favorites</h2>
          <p className='emerging-description'>
            {mode === 'new'
              ? `First scrobbled in ${windowText(windowDays)}${minPlays ? `, with ${minPlays}+ scrobbles` : ''}.`
              : `Barely scrobbled before ${windowText(windowDays)}, and at least three times as much since.`}
          </p>
        </div>
        <div className='emerging-controls'>
          <div
            className='emerging-switch'
            role='group'
            aria-label='Artists, albums or tracks'
          >
            {KINDS.map(([k, label]) =>
              switchButton(label, kind === k, () => {
                setKind(k);
                setShowAll(false);
              })
            )}
          </div>
          <div
            className='emerging-switch'
            role='group'
            aria-label='New or rising'
          >
            {(['new', 'rising'] as const).map(m =>
              switchButton(
                `${m === 'new' ? 'New' : 'Rising'} (${listOf(kind, m).length})`,
                mode === m,
                () => {
                  setMode(m);
                  setShowAll(false);
                }
              )
            )}
          </div>
          <label className='emerging-window'>
            <span>In the last</span>
            <select
              value={windowDays}
              onChange={e => {
                setWindowDays(parseInt(e.target.value));
                setShowAll(false);
              }}
            >
              {WINDOWS.map(([days, label]) => (
                <option key={days} value={days}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {notice && (
        <p className='emerging-notice' role='alert'>
          {notice}
        </p>
      )}

      {failed ? (
        <div className='emerging-empty'>
          <p>Couldn&apos;t load emerging favorites.</p>
          <Button size='small' onClick={() => setReloads(n => n + 1)}>
            Retry
          </Button>
        </div>
      ) : !data ? (
        <p className='emerging-empty'>
          {loading ? 'Finding what you have been playing lately…' : ''}
        </p>
      ) : rows.length === 0 ? (
        <p className='emerging-empty'>
          {`No ${kindName} ${mode === 'new' ? 'first scrobbled' : 'rising'} in ${windowText(windowDays)}${mode === 'new' && minPlays ? ` with ${minPlays}+ scrobbles` : ''}.`}
        </p>
      ) : (
        <>
          <ul
            className={`emerging-list${loading ? ' emerging-list--loading' : ''}`}
            aria-label='Emerging favorites'
          >
            {shown.map(row => {
              const picture = pictureOf(row);
              return (
                <li key={rowKey(row)} className='emerging-row'>
                  {picture ? (
                    <img
                      className={`emerging-picture${kind === 'artists' ? ' emerging-picture--round' : ''}`}
                      src={picture}
                      alt=''
                      loading='lazy'
                    />
                  ) : (
                    <div
                      className={`emerging-picture emerging-picture--empty${kind === 'artists' ? ' emerging-picture--round' : ''}`}
                      aria-hidden='true'
                    >
                      {kind === 'artists' ? (
                        <User size={20} aria-hidden='true' />
                      ) : (
                        <Disc3 size={20} aria-hidden='true' />
                      )}
                    </div>
                  )}

                  <div className='emerging-row-main'>
                    <h3 className='emerging-row-name'>{nameOf(row)}</h3>
                    {mode === 'new' && row.knownArtist !== undefined && (
                      <span className='emerging-tag'>
                        {row.knownArtist
                          ? 'From an artist you know'
                          : 'New artist'}
                      </span>
                    )}
                    <p
                      className='emerging-meta emerging-meta--main'
                      title={`First scrobbled ${new Date(row.firstPlayed * 1000).toLocaleDateString()}`}
                    >
                      {playsText(row)}
                    </p>
                    <p className='emerging-meta emerging-returns'>
                      <span>{returnsText(row, mode)}</span>
                      <Sparkline weeks={row.weeks} />
                    </p>
                    <div className='emerging-row-actions'>
                      <Button
                        size='small'
                        variant='ghost'
                        iconLeft={<Play size={14} aria-hidden='true' />}
                        aria-label={`Play ${row.track ?? row.album ?? row.artist} on Spotify`}
                        onClick={() => spotify(row)}
                      >
                        Spotify
                      </Button>
                      {kind === 'artists' && (
                        <Button
                          size='small'
                          variant='ghost'
                          iconLeft={<EyeOff size={14} aria-hidden='true' />}
                          aria-label={`Hide ${row.artist}`}
                          title='Hide this artist here and in Discovery (podcasts and the like). Unhide in Settings → Filters'
                          onClick={() => void hide(row.artist)}
                        >
                          Hide
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className='emerging-row-start'>{picks(row)}</div>
                  <div className='emerging-row-shelf'>{shelf(row)}</div>
                </li>
              );
            })}
          </ul>
          {rows.length > SHOWN && (
            <div className='emerging-more'>
              <Button
                size='small'
                variant='outline'
                onClick={() => setShowAll(all => !all)}
              >
                {showAll ? 'Show fewer' : `Show all ${rows.length}`}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default EmergingFavoritesSection;
