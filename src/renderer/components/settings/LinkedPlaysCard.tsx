import { Link2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';

import { AlbumMapping, ScrobbleArtistMapping } from '../../../shared/types';
import { isCollectionLinked } from '../../../shared/utils/albumMapping';
import ApiService from '../../services/api';
import { createLogger } from '../../utils/logger';
import { Button } from '../ui/Button';

const logger = createLogger('LinkedPlaysCard');

/** Spellings of one name compare equal: case, a leading "The", punctuation */
const fold = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\s+\(\d+\)/g, '')
    .replace(/^the\s+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

const linkLabel = (m: AlbumMapping) => `${m.historyArtist} – ${m.historyAlbum}`;

/**
 * How a link counts its plays: the same artist under another spelling,
 * different artists (the plays keep theirs), or plays scrobbled under the
 * wrong artist (they count for the record's, on this album only)
 */
type LinkKind = 'same' | 'different' | 'record';

const kindOf = (m: AlbumMapping): LinkKind =>
  m.sameArtist !== false
    ? 'same'
    : m.creditRecordArtist
      ? 'record'
      : 'different';

const withKind = (m: AlbumMapping, kind: LinkKind): AlbumMapping => {
  const next: AlbumMapping = { ...m };
  delete next.sameArtist;
  delete next.creditRecordArtist;
  if (kind !== 'same') next.sameArtist = false;
  if (kind === 'record') next.creditRecordArtist = true;
  return next;
};

/** A compilation's credit: its tracks are by other artists */
const isVarious = (artist: string) =>
  ['various', 'various artists'].includes(artist.trim().toLowerCase());

interface LinkedPlaysCardProps {
  api: ApiService;
}

/**
 * Settings → Mappings: plays linked to a record whose artist is named
 * differently. Each link counts the plays toward the record; you say
 * whether the two names are the same artist (another spelling), different
 * artists (e.g. another orchestra's recording of a piece), or the plays were
 * scrobbled under the wrong artist and count for the record's (e.g. Run The
 * Jewels' RTJ4 scrobbled as El-P's). Also lists the scrobble
 * names the app used to make when plays were linked, so you can undo them.
 */
const LinkedPlaysCard: React.FC<LinkedPlaysCardProps> = ({ api }) => {
  const [links, setLinks] = useState<AlbumMapping[]>([]);
  const [madeNames, setMadeNames] = useState<ScrobbleArtistMapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [albumMappings, artistMappings] = await Promise.all([
        api.getDiscoveryAlbumMappings(),
        api.getArtistMappings(),
      ]);
      // Different artists by name; a compilation's links never join artists
      const crossArtist = albumMappings.filter(
        m =>
          isCollectionLinked(m) &&
          !isVarious(m.collectionArtist) &&
          fold(m.historyArtist) !== fold(m.collectionArtist)
      );
      setLinks(crossArtist);
      // A scrobble name that matches a link: plays under that name were
      // linked to a record credited this way
      const linked = new Set(
        albumMappings
          .filter(isCollectionLinked)
          .map(
            m =>
              `${m.collectionArtist.toLowerCase()}\u0000${m.historyArtist.toLowerCase()}`
          )
      );
      // Spelling fixes ("Atmosphere (2)" as Atmosphere) aren't listed:
      // undoing one would scrobble the Discogs spelling
      setMadeNames(
        artistMappings.mappings.filter(
          m =>
            fold(m.discogsName) !== fold(m.lastfmName) &&
            linked.has(
              `${m.discogsName.toLowerCase()}\u0000${m.lastfmName.toLowerCase()}`
            )
        )
      );
      setLoadFailed(false);
    } catch (err) {
      logger.warn('Failed to load linked plays', err);
      setLoadFailed(true);
      setError('Could not load the linked plays.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const setKind = async (m: AlbumMapping, kind: LinkKind) => {
    const previous = kindOf(m);
    const update = (value: LinkKind) =>
      setLinks(prev =>
        prev.map(l =>
          l.historyArtist === m.historyArtist &&
          l.historyAlbum === m.historyAlbum
            ? withKind(l, value)
            : l
        )
      );
    update(kind);
    try {
      await api.setAlbumMappingSameArtist(
        m.historyArtist,
        m.historyAlbum,
        kind === 'same',
        kind === 'record'
      );
      setError('');
    } catch (err) {
      logger.warn('Failed to change a link', err);
      update(previous);
      setError(`Could not change ${linkLabel(m)}.`);
    }
  };

  const scrobbleAsOwnName = async (m: ScrobbleArtistMapping) => {
    try {
      await api.removeArtistMapping(m.discogsName);
      setMadeNames(prev => prev.filter(x => x.discogsName !== m.discogsName));
      setError('');
    } catch (err) {
      logger.warn('Failed to remove an artist mapping', err);
      setError(`Could not change how ${m.discogsName} scrobbles.`);
    }
  };

  return (
    <div className='settings-section-card'>
      <div className='settings-section-header'>
        <span className='settings-section-icon'>
          <Link2 size={18} aria-hidden='true' />
        </span>
        <div>
          <h3>Plays linked to a record by another name</h3>
          <p className='settings-section-description'>
            Whether the two names are one artist
          </p>
        </div>
        {!loadFailed && (
          <span className='settings-section-badge'>{links.length}</span>
        )}
      </div>

      <div className='settings-section-content'>
        <div className='settings-info-box compound-help' role='note'>
          <p>
            Linked plays always count toward the record. Same artist: the two
            names are one artist everywhere (another spelling). Different
            artists: the plays stay with their artist, as for another
            orchestra&apos;s recording of a piece. Wrong artist name: on this
            album the plays count for the record&apos;s artist, and the two
            artists stay separate everywhere else.
          </p>
        </div>
        {error && (
          <div
            className='compound-message compound-message--error'
            role='alert'
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className='loading'>
            <div className='spinner'></div>
            Loading…
          </div>
        ) : loadFailed ? null : links.length === 0 ? (
          <div className='settings-empty-text'>
            No plays are linked to a record by another artist name.
          </div>
        ) : (
          <ul
            className='compound-list'
            aria-label='Plays linked to a record by another name'
          >
            {links.map(m => (
              <li
                key={`${m.historyArtist}|${m.historyAlbum}`}
                className='compound-item'
                aria-label={linkLabel(m)}
              >
                <div className='compound-item-info'>
                  <span className='compound-item-credit'>{linkLabel(m)}</span>
                  <span className='compound-item-meta'>
                    Counts as {m.collectionArtist} – {m.collectionAlbum}
                  </span>
                  <select
                    className='form-select linked-plays-kind'
                    aria-label='How these plays count'
                    value={kindOf(m)}
                    onChange={e => setKind(m, e.target.value as LinkKind)}
                  >
                    <option value='same'>
                      Same artist as {m.collectionArtist}
                    </option>
                    <option value='different'>
                      Different artists: plays stay with {m.historyArtist}
                    </option>
                    <option value='record'>
                      Wrong artist name: count for {m.collectionArtist} on this
                      album
                    </option>
                  </select>
                </div>
              </li>
            ))}
          </ul>
        )}

        {madeNames.length > 0 && (
          <div className='settings-subsection'>
            <h4>Scrobble names made when plays were linked</h4>
            <p className='compound-hint'>
              Linking plays used to change what a record scrobbles as. It
              doesn&apos;t any more; these are the names it made. Keep them, or
              scrobble the record under its own name again.
            </p>
            <ul
              className='compound-list'
              aria-label='Scrobble names made when plays were linked'
            >
              {madeNames.map(m => (
                <li
                  key={m.discogsName}
                  className='compound-item'
                  aria-label={m.discogsName}
                >
                  <div className='compound-item-info'>
                    <span className='compound-item-credit'>
                      {m.discogsName}
                    </span>
                    <span className='compound-item-meta'>
                      Scrobbles as {m.lastfmName}
                    </span>
                  </div>
                  <div className='compound-item-actions'>
                    <Button
                      size='small'
                      variant='secondary'
                      onClick={() => scrobbleAsOwnName(m)}
                    >
                      Scrobble as {m.discogsName}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};

export default LinkedPlaysCard;
