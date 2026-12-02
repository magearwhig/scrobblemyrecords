import { Disc3, EyeOff, Play, User } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import './ForgottenArtistsView.css';

import { ForgottenArtist } from '../../../shared/types';
import { ROUTES, navigate } from '../../routes';
import ApiService from '../../services/api';
import { imagesApi } from '../../services/statsApi';
import { openRecord } from '../../utils/detailLinks';
import { createLogger } from '../../utils/logger';
import { playArtistOnSpotify } from '../../utils/spotifyUtils';
import AlbumLink from '../AlbumLink';
import ArtistLink from '../ArtistLink';
import AddToCrateMenu from '../crates/AddToCrateMenu';
import TrackLink from '../TrackLink';
import { Button } from '../ui/Button';

const logger = createLogger('ForgottenArtistsView');

type SortOption = 'plays' | 'dormant' | 'days' | 'owned' | 'name';

const SORTS: Record<
  SortOption,
  (a: ForgottenArtist, b: ForgottenArtist) => number
> = {
  plays: (a, b) => b.allTimePlayCount - a.allTimePlayCount,
  dormant: (a, b) => b.daysSincePlay - a.daysSincePlay,
  days: (a, b) => b.listeningDays - a.listeningDays,
  owned: (a, b) => b.ownedCount - a.ownedCount,
  name: (a, b) => a.artist.localeCompare(b.artist),
};

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "3 years ago", "5 months ago" */
function ago(days: number): string {
  if (days >= 365) return `${plural(Math.floor(days / 365), 'year')} ago`;
  if (days >= 30) return `${plural(Math.floor(days / 30), 'month')} ago`;
  return `${plural(days, 'day')} ago`;
}

/** "Peak 2006–2008 · top 10 in 2007" */
export function peakText(peak: ForgottenArtist['peak']): string {
  const years =
    peak.from === peak.to ? `${peak.from}` : `${peak.from}–${peak.to}`;
  let standing: string;
  if (peak.rank === 1) {
    standing =
      peak.from === peak.to
        ? 'your most played artist that year'
        : `your most played artist in ${peak.year}`;
  } else {
    const tier = [10, 25, 50, 100].find(n => peak.rank <= n);
    standing = tier
      ? `top ${tier} in ${peak.year}`
      : `${plural(peak.plays, 'scrobble')} in ${peak.year}`;
  }
  return `Peak ${years} · ${standing}`;
}

interface ForgottenArtistsViewProps {
  api: ApiService;
  /** The Tracks / Artists switch, shown in the header */
  viewSwitch: React.ReactNode;
}

/**
 * Forgotten Favorites, Artists: artists you scrobbled a lot and not lately,
 * with when they mattered most, where to start again, and the record to
 * pull from your shelf. Counted on the server by play identity.
 */
const ForgottenArtistsView: React.FC<ForgottenArtistsViewProps> = ({
  api,
  viewSwitch,
}) => {
  const [dormantDays, setDormantDays] = useState(365);
  const [minPlays, setMinPlays] = useState(50);
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [sort, setSort] = useState<SortOption>('plays');
  const [artists, setArtists] = useState<ForgottenArtist[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [images, setImages] = useState<Record<string, string | null>>({});
  const [reloads, setReloads] = useState(0);
  /** A failed Hide: said above the list, which stays */
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api
      .getForgottenArtists(dormantDays, minPlays)
      .then(result => {
        if (!live) return;
        setArtists(result.artists);
        setHiddenCount(result.meta.hiddenCount);
        if (result.artists.length > 0) {
          imagesApi
            .batchGetArtistImages(result.artists.map(a => a.artist))
            .then(res => {
              if (live && res.success && res.data) setImages(res.data);
            })
            .catch(err => logger.warn('Failed to load artist images', err));
        }
      })
      .catch(err => {
        if (live) {
          setError(
            err instanceof Error ? err.message : 'Failed to load artists'
          );
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [api, dormantDays, minPlays, reloads]);

  const shown = useMemo(
    () => artists.filter(a => !ownedOnly || a.ownedCount > 0).sort(SORTS[sort]),
    [artists, ownedOnly, sort]
  );

  const hide = useCallback(
    async (artist: string) => {
      try {
        setNotice(null);
        await api.hideArtist(artist);
        setArtists(current => current.filter(a => a.artist !== artist));
        setHiddenCount(n => n + 1);
        // Load again: a list still loading was worked out before the hide
        setReloads(n => n + 1);
      } catch (err) {
        logger.error('Failed to hide artist', err);
        setNotice(`Couldn't hide ${artist}. Try again.`);
      }
    },
    [api]
  );

  const pictureOf = (a: ForgottenArtist) =>
    images[a.artist.toLowerCase().trim()] ?? a.ownedCoverUrl;

  return (
    <div className='discovery-section'>
      <div className='discovery-section-header'>
        <div className='forgotten-header-title'>
          <h2>Forgotten Favorites</h2>
          {viewSwitch}
        </div>
        <div className='discovery-controls'>
          <div className='discovery-filter'>
            <label htmlFor='forgotten-artists-dormant'>Not scrobbled in:</label>
            <select
              id='forgotten-artists-dormant'
              value={dormantDays}
              onChange={e => setDormantDays(parseInt(e.target.value))}
            >
              <option value='180'>6 months</option>
              <option value='365'>1 year</option>
              <option value='730'>2 years</option>
              <option value='1095'>3 years</option>
              <option value='1825'>5 years</option>
            </select>
          </div>
          <div className='discovery-filter'>
            <label htmlFor='forgotten-artists-min-plays'>Min plays:</label>
            <select
              id='forgotten-artists-min-plays'
              value={minPlays}
              onChange={e => setMinPlays(parseInt(e.target.value))}
            >
              <option value='25'>25+</option>
              <option value='50'>50+</option>
              <option value='100'>100+</option>
              <option value='200'>200+</option>
            </select>
          </div>
          <div className='discovery-sort'>
            <label htmlFor='forgotten-artists-sort'>Sort by:</label>
            <select
              id='forgotten-artists-sort'
              value={sort}
              onChange={e => setSort(e.target.value as SortOption)}
            >
              <option value='plays'>Most Plays</option>
              <option value='dormant'>Longest Forgotten</option>
              <option value='days'>Most Listening Days</option>
              <option value='owned'>Most Records Owned</option>
              <option value='name'>Artist Name</option>
            </select>
          </div>
          <label className='forgotten-artists-owned-only'>
            <input
              type='checkbox'
              checked={ownedOnly}
              onChange={e => setOwnedOnly(e.target.checked)}
            />
            Only artists I own
          </label>
        </div>
      </div>

      {error && (
        <div className='message error'>
          <p>{error}</p>
          <Button size='small' onClick={() => setReloads(n => n + 1)}>
            Retry
          </Button>
        </div>
      )}

      {notice && (
        <div className='message error' role='alert'>
          <p>{notice}</p>
        </div>
      )}

      {/* Only the first load replaces the list; later ones update it */}
      {loading && artists.length === 0 ? (
        <div className='loading-container'>
          <div className='loading-spinner' />
          <p>Finding your forgotten artists...</p>
        </div>
      ) : error ? null : (
        <>
          <div className='forgotten-actions'>
            <div className='forgotten-summary'>
              <span>
                {ownedOnly
                  ? `${shown.length} of ${plural(artists.length, 'artist')}`
                  : plural(artists.length, 'artist')}
              </span>
              {hiddenCount > 0 && (
                <>
                  {' · '}
                  <button
                    type='button'
                    className='forgotten-artists-hidden-link'
                    title='Hidden artists (podcasts and the like). Manage them in Settings → Filters'
                    onClick={() =>
                      navigate(ROUTES.SETTINGS, { tab: 'filters' })
                    }
                  >
                    {hiddenCount} hidden
                  </button>
                </>
              )}
            </div>
          </div>

          {shown.length === 0 ? (
            <p className='empty-state'>
              {artists.length === 0
                ? 'No forgotten artists. Try a lower minimum or a shorter time since you last scrobbled them.'
                : 'None of these artists have a record in your collection.'}
            </p>
          ) : (
            <ul className='forgotten-artists-list'>
              {shown.map(a => {
                const picture = pictureOf(a);
                const owned = a.ownedAlbum;
                return (
                  <li key={a.artist} className='forgotten-artist'>
                    {picture ? (
                      <img
                        className='forgotten-artist-picture'
                        src={picture}
                        alt=''
                      />
                    ) : (
                      <div
                        className='forgotten-artist-picture forgotten-artist-picture--empty'
                        aria-hidden='true'
                      >
                        <User size={20} aria-hidden='true' />
                      </div>
                    )}

                    <div className='forgotten-artist-history'>
                      <h3 className='forgotten-artist-name'>
                        <ArtistLink artist={a.artist} />
                      </h3>
                      <p
                        className='forgotten-artist-meta forgotten-artist-meta--main'
                        title={`Last scrobbled ${new Date(a.lastPlayed * 1000).toLocaleDateString()}`}
                      >
                        {`${plural(a.allTimePlayCount, 'scrobble')} · last scrobbled ${ago(a.daysSincePlay)}`}
                      </p>
                      <p className='forgotten-artist-meta'>
                        {`Listened on ${plural(a.listeningDays, 'day')} across ${plural(a.yearsPlayed, 'year')}`}
                      </p>
                      <p className='forgotten-artist-meta'>
                        {peakText(a.peak)}
                      </p>
                      <div className='forgotten-artist-actions'>
                        <Button
                          size='small'
                          variant='ghost'
                          iconLeft={<Play size={14} aria-hidden='true' />}
                          aria-label={`Play ${a.artist} on Spotify`}
                          onClick={() => playArtistOnSpotify(a.artist)}
                        >
                          Spotify
                        </Button>
                        <Button
                          size='small'
                          variant='ghost'
                          iconLeft={<EyeOff size={14} aria-hidden='true' />}
                          aria-label={`Hide ${a.artist}`}
                          title='Hide this artist here and in Discovery (podcasts and the like). Unhide in Settings → Filters'
                          onClick={() => void hide(a.artist)}
                        >
                          Hide
                        </Button>
                      </div>
                    </div>

                    <div className='forgotten-artist-picks'>
                      {(a.topAlbum || a.topTrack) && (
                        <div className='forgotten-artist-pick'>
                          <span className='forgotten-artist-pick-label'>
                            Start with
                          </span>
                          <span className='forgotten-artist-pick-names'>
                            {a.topAlbum && (
                              <AlbumLink
                                artist={a.topAlbum.artist}
                                album={a.topAlbum.album}
                              />
                            )}
                            {a.topAlbum && a.topTrack && ' · '}
                            {a.topTrack && (
                              <TrackLink
                                artist={a.topTrack.artist}
                                track={a.topTrack.track}
                                album={a.topTrack.album ?? undefined}
                              />
                            )}
                          </span>
                        </div>
                      )}

                      {owned && (
                        <div className='forgotten-artist-pick'>
                          <span className='forgotten-artist-pick-label'>
                            On your shelf
                          </span>
                          <span className='forgotten-artist-pick-names'>
                            <AlbumLink
                              artist={owned.artist}
                              album={owned.album}
                            />
                            {a.ownedCount > 1 && (
                              <span className='forgotten-artist-owned-count'>
                                {plural(a.ownedCount, 'record')}
                              </span>
                            )}
                          </span>
                          <span className='forgotten-artist-shelf-actions'>
                            <Button
                              size='small'
                              variant='outline'
                              iconLeft={<Disc3 size={14} aria-hidden='true' />}
                              aria-label={`Open ${owned.album}`}
                              onClick={() =>
                                openRecord({
                                  id: owned.collectionItem.release.id,
                                  artist: owned.collectionItem.release.artist,
                                  title: owned.collectionItem.release.title,
                                  owned: true,
                                })
                              }
                            >
                              Open record
                            </Button>
                            <AddToCrateMenu
                              releaseIds={[owned.collectionItem.release.id]}
                              albumTitle={owned.album}
                            />
                          </span>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
};

export default ForgottenArtistsView;
