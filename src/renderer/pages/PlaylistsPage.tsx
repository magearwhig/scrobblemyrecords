import {
  Clipboard,
  Download,
  EyeOff,
  ListMusic,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  PlaylistCoverage,
  PlaylistEvaluation,
  PlaylistSong,
  PlaylistSort,
  PlaylistSource,
  PlaylistSummary,
  PLAYLIST_SORTS,
  PLAYLIST_SOURCES,
} from '../../shared/types';
import {
  exportFileName,
  formFromPlaylist,
  formToInput,
  NEW_PLAYLIST_FORM,
  PlaylistForm,
  songsAsCsv,
  songsAsText,
  SORT_LABELS,
  SOURCE_LABELS,
} from '../components/playlists/playlistForm';
import { Button, EmptyState } from '../components/ui';
import { ErrorState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useConfirmModal } from '../hooks/useConfirmModal';
import {
  createAlertNotification,
  createSuccessNotification,
  useNotifications,
} from '../hooks/useNotifications';
import { ROUTES, navigate } from '../routes';
import { getApiService } from '../services/api';
import { createLogger } from '../utils/logger';
import { playTrackOnSpotify } from '../utils/spotifyUtils';

import './PlaylistsPage.page.css';

const logger = createLogger('PlaylistsPage');

/** How often a playlist is refreshed while a discography is being fetched */
const DISCOGRAPHY_POLL_MS = 5000;
const PREVIEW_DELAY_MS = 400;
/** How often a playlist is tried again after MusicBrainz or the server failed */
const RETRY_POLL_MS = 60000;

/** The playlist in the hash: #playlists?id=… or ?new=1 */
export function readPlaylistId(): string | 'new' | null {
  const hash = window.location.hash;
  const query = hash.indexOf('?');
  const params = new URLSearchParams(query === -1 ? '' : hash.slice(query));
  if (params.get('new') === '1') return 'new';
  return params.get('id');
}

const sameForm = (a: PlaylistForm | null, b: PlaylistForm) =>
  a !== null && JSON.stringify(a) === JSON.stringify(b);

function lastPlayedLabel(seconds: number | null): string {
  if (seconds === null) return 'Never';
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function download(text: string, type: string, fileName: string) {
  const blob = new Blob([text], { type });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
}

const CoverageNotice: React.FC<{ coverage: PlaylistCoverage }> = ({
  coverage,
}) => {
  const missing = coverage.ownedRecords - coverage.ownedWithTracklist;
  return (
    <div className='playlists-coverage' role='status'>
      {coverage.ownedRecords > 0 && (
        <p>
          {coverage.ownedWithTracklist} of {coverage.ownedRecords} record
          {coverage.ownedRecords === 1 ? '' : 's'} you own have a tracklist
          {missing > 0 &&
            '. Songs on the others count only once you play them.'}
        </p>
      )}
      {coverage.discography.map(d => (
        <p key={d.artist}>
          {d.artist}:{' '}
          {d.status === 'notFound'
            ? 'not found on MusicBrainz, so only records you own and songs you’ve played are included.'
            : d.status === 'failed'
              ? 'MusicBrainz didn’t answer; it will be tried again in a few minutes.'
              : d.status === 'fetching'
                ? `getting albums from MusicBrainz (${d.albums} of ${d.albumsTotal || '…'} so far). This page updates as they arrive.`
                : `${d.albums} of ${d.albumsTotal} albums and EPs from MusicBrainz have a tracklist.`}
        </p>
      ))}
    </div>
  );
};

const PlaylistsPage: React.FC = () => {
  const api = getApiService();
  const { addNotification } = useNotifications();
  const [confirm, ConfirmModal] = useConfirmModal();

  const [summaries, setSummaries] = useState<PlaylistSummary[] | null>(null);
  const [listError, setListError] = useState(false);
  const [selected, setSelected] = useState<string | 'new' | null>(
    readPlaylistId()
  );
  const [form, setForm] = useState<PlaylistForm>(NEW_PLAYLIST_FORM);
  /** The form as saved; null for a new playlist */
  const [savedForm, setSavedForm] = useState<PlaylistForm | null>(null);
  const [result, setResult] = useState<PlaylistEvaluation | null>(null);
  const [loadingSongs, setLoadingSongs] = useState(false);
  const [songsError, setSongsError] = useState('');
  const [saving, setSaving] = useState(false);
  const [artistDraft, setArtistDraft] = useState('');
  const requestRef = useRef(0);

  const savedId = selected && selected !== 'new' ? selected : null;
  const dirty = !sameForm(savedForm, form);
  const { input, problems } = formToInput(form);
  const inputKey = JSON.stringify(input);

  const loadSummaries = useCallback(async () => {
    try {
      const list = await api.getPlaylists();
      setSummaries(list);
      setListError(false);
      return list;
    } catch (error) {
      logger.warn('Failed to load playlists', error);
      setListError(true);
      return null;
    }
  }, [api]);

  // First load (and a retry of it): the playlist in the hash, else the
  // first, else a new one
  const loadFirst = useCallback(() => {
    loadSummaries().then(list => {
      if (!list) return;
      setSelected(
        current => current ?? (list.length > 0 ? list[0].playlist.id : 'new')
      );
    });
  }, [loadSummaries]);
  useEffect(loadFirst, [loadFirst]);

  // The selection, for work that finishes after it may have changed
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  // A change makes any answer still on its way out of date at once, not
  // only when the next request starts
  useEffect(() => {
    requestRef.current++;
  }, [selected, inputKey]);

  // Choosing a playlist loads its settings
  useEffect(() => {
    if (selected === null) return;
    if (selected === 'new') {
      setForm(NEW_PLAYLIST_FORM);
      setSavedForm(null);
      return;
    }
    const summary = summaries?.find(s => s.playlist.id === selected);
    if (summary) {
      const loaded = formFromPlaylist(summary.playlist);
      setForm(loaded);
      setSavedForm(loaded);
    }
    // summaries changes on save; the form only follows a new selection
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, summaries === null]);

  // Songs: the saved playlist as saved, else a preview of the form
  const refresh = useCallback(async () => {
    if (selected === null || problems.length > 0) return;
    const request = ++requestRef.current;
    setLoadingSongs(true);
    try {
      const next =
        savedId && !dirty
          ? await api.getPlaylist(savedId)
          : await api.previewPlaylist({
              ...input,
              // Songs left out by hand stay out while you edit
              excluded:
                summaries?.find(s => s.playlist.id === savedId)?.playlist
                  .excluded ?? [],
            });
      if (request !== requestRef.current) return;
      setResult(next);
      setSongsError('');
    } catch (error) {
      if (request !== requestRef.current) return;
      logger.warn('Failed to load songs', error);
      setSongsError('Could not load the songs.');
    } finally {
      if (request === requestRef.current) setLoadingSongs(false);
    }
    // input is derived from form: it changes when inputKey does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, selected, savedId, dirty, inputKey, problems.length, summaries]);

  useEffect(() => {
    const timer = setTimeout(refresh, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [refresh]);

  // While a discography is arriving, look again every few seconds; after
  // MusicBrainz failed, every minute (the server tries again after a while)
  const discography = result?.coverage.discography ?? [];
  const fetching = discography.some(d => d.status === 'fetching');
  const failed = discography.some(d => d.status === 'failed');
  useEffect(() => {
    if (!fetching && !failed && !songsError) return;
    const timer = setTimeout(
      refresh,
      fetching ? DISCOGRAPHY_POLL_MS : RETRY_POLL_MS
    );
    return () => clearTimeout(timer);
  }, [fetching, failed, songsError, result, refresh]);
  // When it's all arrived, the song counts beside each playlist change too
  const wasFetching = useRef(false);
  useEffect(() => {
    if (wasFetching.current && !fetching) loadSummaries();
    wasFetching.current = Boolean(fetching);
  }, [fetching, loadSummaries]);

  const choose = (id: string | 'new') => {
    if (id === selected) return;
    setSelected(id);
    setResult(null);
    navigate(ROUTES.PLAYLISTS, id === 'new' ? { new: '1' } : { id });
  };

  const save = async () => {
    if (problems.length > 0) return;
    setSaving(true);
    const savingFor = selected;
    try {
      const playlist = savedId
        ? await api.updatePlaylist(savedId, input)
        : await api.createPlaylist(input);
      await loadSummaries();
      // Another playlist chosen meanwhile keeps its own settings on screen
      if (selectedRef.current !== savingFor) return;
      const saved = formFromPlaylist(playlist);
      setSavedForm(saved);
      setForm(saved);
      if (!savedId) {
        setSelected(playlist.id);
        navigate(ROUTES.PLAYLISTS, { id: playlist.id });
      }
      addNotification(
        createSuccessNotification('Playlist saved', `"${playlist.name}" saved`)
      );
    } catch (error) {
      logger.warn('Failed to save playlist', error);
      addNotification(
        createAlertNotification('Not saved', 'Could not save the playlist.')
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!savedId) return;
    const ok = await confirm(`Delete the playlist "${form.name}"?`, {
      title: 'Delete playlist',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      await api.deletePlaylist(savedId);
      const list = await loadSummaries();
      choose(list && list.length > 0 ? list[0].playlist.id : 'new');
    } catch (error) {
      logger.warn('Failed to delete playlist', error);
      addNotification(
        createAlertNotification('Not deleted', 'Could not delete the playlist.')
      );
    }
  };

  const setExcluded = async (song: PlaylistSong, excluded: boolean) => {
    if (!savedId) return;
    try {
      await api.setPlaylistSongExcluded(
        savedId,
        song.songKey,
        `${song.artist} - ${song.title}`,
        excluded
      );
      await refresh();
      loadSummaries();
    } catch (error) {
      logger.warn('Failed to change excluded songs', error);
      addNotification(
        createAlertNotification('Not changed', 'Could not change the playlist.')
      );
    }
  };

  const addArtist = () => {
    const name = artistDraft.trim();
    if (!name) return;
    if (!form.artists.some(a => a.toLowerCase() === name.toLowerCase())) {
      setForm({ ...form, artists: [...form.artists, name] });
    }
    setArtistDraft('');
  };

  const songs = result?.songs ?? [];
  const copyAll = () => {
    window.navigator.clipboard.writeText(songsAsText(songs)).then(
      () =>
        addNotification(
          createSuccessNotification('Copied', `${songs.length} songs copied`)
        ),
      () =>
        addNotification(
          createAlertNotification('Not copied', 'Could not copy the songs.')
        )
    );
  };

  const field = <K extends keyof PlaylistForm>(
    key: K,
    value: PlaylistForm[K]
  ) => setForm({ ...form, [key]: value });

  if (listError && summaries === null) {
    return (
      <div className='playlists-page'>
        <ErrorState
          description='Could not load your playlists.'
          actions={[{ label: 'Try again', onClick: loadFirst }]}
        />
      </div>
    );
  }

  return (
    <div className='playlists-page'>
      {ConfirmModal}
      <div className='playlists-header'>
        <div>
          <h1>Playlists</h1>
          <p className='playlists-subtitle'>
            Songs chosen by rules, from your records, your plays and artists’
            discographies
          </p>
        </div>
        <Button
          onClick={() => choose('new')}
          iconLeft={<Plus size={16} aria-hidden='true' />}
        >
          New playlist
        </Button>
      </div>

      <div className='playlists-layout'>
        <nav className='playlists-list' aria-label='Playlists'>
          {summaries === null ? (
            <Skeleton height={120} />
          ) : (
            <ul>
              {summaries.map(({ playlist, songCount }) => (
                <li key={playlist.id}>
                  <button
                    type='button'
                    className={`playlists-list-item${selected === playlist.id ? ' playlists-list-item--active' : ''}`}
                    aria-current={selected === playlist.id ? 'page' : undefined}
                    onClick={() => choose(playlist.id)}
                  >
                    <span className='playlists-list-name'>{playlist.name}</span>
                    <span className='playlists-list-count'>
                      {songCount} song{songCount === 1 ? '' : 's'}
                    </span>
                  </button>
                </li>
              ))}
              {selected === 'new' && (
                <li>
                  <span className='playlists-list-item playlists-list-item--active'>
                    <span className='playlists-list-name'>New playlist</span>
                  </span>
                </li>
              )}
            </ul>
          )}
        </nav>

        <section className='playlists-main' aria-label='Playlist'>
          <form
            className='playlists-editor'
            onSubmit={e => {
              e.preventDefault();
              save();
            }}
          >
            <label className='playlists-field playlists-field--wide'>
              <span>Name</span>
              <input
                className='form-input'
                value={form.name}
                onChange={e => field('name', e.target.value)}
                maxLength={100}
              />
            </label>

            <div className='playlists-field playlists-field--wide'>
              <label htmlFor='playlist-artist'>Artists</label>
              <div className='playlists-artists'>
                {form.artists.map(name => (
                  <span key={name} className='playlists-chip'>
                    {name}
                    <button
                      type='button'
                      aria-label={`Remove ${name}`}
                      onClick={() =>
                        field(
                          'artists',
                          form.artists.filter(a => a !== name)
                        )
                      }
                    >
                      <X size={14} aria-hidden='true' />
                    </button>
                  </span>
                ))}
                <input
                  id='playlist-artist'
                  className='form-input playlists-artist-input'
                  placeholder={
                    form.artists.length
                      ? 'Add another artist'
                      : 'Every artist, or type one'
                  }
                  value={artistDraft}
                  onChange={e => setArtistDraft(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addArtist();
                    }
                  }}
                  onBlur={addArtist}
                />
              </div>
            </div>

            <label className='playlists-field playlists-field--wide'>
              <span>Songs from</span>
              <select
                className='form-select'
                value={form.source}
                onChange={e =>
                  field('source', e.target.value as PlaylistSource)
                }
              >
                {PLAYLIST_SOURCES.map(source => (
                  <option key={source} value={source}>
                    {SOURCE_LABELS[source]}
                  </option>
                ))}
              </select>
            </label>

            <div className='playlists-field'>
              <label htmlFor='playlist-plays-op'>Plays</label>
              <div className='playlists-inline'>
                <select
                  id='playlist-plays-op'
                  className='form-select'
                  value={form.playsOp}
                  onChange={e =>
                    field('playsOp', e.target.value as PlaylistForm['playsOp'])
                  }
                >
                  <option value='any'>Any number</option>
                  <option value='atMost'>At most</option>
                  <option value='atLeast'>At least</option>
                </select>
                {form.playsOp !== 'any' && (
                  <input
                    className='form-input playlists-number'
                    type='number'
                    min={0}
                    aria-label='Number of plays'
                    value={form.plays}
                    onChange={e => field('plays', e.target.value)}
                  />
                )}
              </div>
            </div>

            <div className='playlists-field'>
              <label htmlFor='playlist-last-played'>Last played</label>
              <div className='playlists-inline'>
                <select
                  id='playlist-last-played'
                  className='form-select'
                  value={form.lastPlayedOp}
                  onChange={e =>
                    field(
                      'lastPlayedOp',
                      e.target.value as PlaylistForm['lastPlayedOp']
                    )
                  }
                >
                  <option value='any'>Any time</option>
                  <option value='olderThanDays'>Not in the last</option>
                  <option value='withinDays'>In the last</option>
                </select>
                {form.lastPlayedOp !== 'any' && (
                  <>
                    <input
                      className='form-input playlists-number'
                      type='number'
                      min={1}
                      aria-label='Days'
                      value={form.lastPlayedDays}
                      onChange={e => field('lastPlayedDays', e.target.value)}
                    />
                    <span>days</span>
                  </>
                )}
              </div>
            </div>

            <div className='playlists-field'>
              <label htmlFor='playlist-recent'>Plays lately</label>
              <div className='playlists-inline'>
                <select
                  id='playlist-recent'
                  className='form-select'
                  value={form.recentOp}
                  onChange={e =>
                    field(
                      'recentOp',
                      e.target.value as PlaylistForm['recentOp']
                    )
                  }
                >
                  <option value='any'>Any number</option>
                  <option value='atMost'>At most</option>
                  <option value='atLeast'>At least</option>
                </select>
                {form.recentOp !== 'any' && (
                  <>
                    <input
                      className='form-input playlists-number'
                      type='number'
                      min={0}
                      aria-label='Plays lately'
                      value={form.recentPlays}
                      onChange={e => field('recentPlays', e.target.value)}
                    />
                    <span>in the last</span>
                    <input
                      className='form-input playlists-number'
                      type='number'
                      min={1}
                      aria-label='Days lately'
                      value={form.recentDays}
                      onChange={e => field('recentDays', e.target.value)}
                    />
                    <span>days</span>
                  </>
                )}
              </div>
            </div>

            <label className='playlists-field'>
              <span>Records I own</span>
              <select
                className='form-select'
                value={form.owned}
                onChange={e =>
                  field('owned', e.target.value as PlaylistForm['owned'])
                }
              >
                <option value='any'>Owned or not</option>
                <option value='only'>Only songs on a record I own</option>
                <option value='exclude'>Only songs I don’t own</option>
              </select>
            </label>

            <label className='playlists-field'>
              <span>Order</span>
              <select
                className='form-select'
                value={form.sort}
                onChange={e => field('sort', e.target.value as PlaylistSort)}
              >
                {PLAYLIST_SORTS.map(sort => (
                  <option key={sort} value={sort}>
                    {SORT_LABELS[sort]}
                  </option>
                ))}
              </select>
            </label>

            {problems.length > 0 && (
              <ul className='playlists-problems' role='alert'>
                {problems.map(problem => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}

            <div className='playlists-editor-actions'>
              <Button
                type='submit'
                disabled={
                  problems.length > 0 || saving || (!dirty && savedId !== null)
                }
                iconLeft={<Save size={16} aria-hidden='true' />}
              >
                {savedId ? 'Save changes' : 'Save playlist'}
              </Button>
              {savedId && dirty && savedForm && (
                <Button
                  type='button'
                  variant='ghost'
                  onClick={() => setForm(savedForm)}
                  iconLeft={<RotateCcw size={16} aria-hidden='true' />}
                >
                  Undo changes
                </Button>
              )}
              {savedId && (
                <Button
                  type='button'
                  variant='ghost'
                  onClick={remove}
                  iconLeft={<Trash2 size={16} aria-hidden='true' />}
                >
                  Delete
                </Button>
              )}
            </div>
          </form>

          <div className='playlists-songs-header'>
            <h2>
              {result
                ? `${songs.length} song${songs.length === 1 ? '' : 's'}`
                : 'Songs'}
              {loadingSongs && (
                <span className='playlists-updating'> updating…</span>
              )}
            </h2>
            <div className='playlists-export'>
              <Button
                size='small'
                variant='secondary'
                disabled={songs.length === 0}
                onClick={copyAll}
                iconLeft={<Clipboard size={16} aria-hidden='true' />}
              >
                Copy all
              </Button>
              <Button
                size='small'
                variant='secondary'
                disabled={songs.length === 0}
                onClick={() =>
                  download(
                    songsAsText(songs),
                    'text/plain;charset=utf-8',
                    exportFileName(form.name, 'txt')
                  )
                }
                iconLeft={<Download size={16} aria-hidden='true' />}
              >
                TXT
              </Button>
              <Button
                size='small'
                variant='secondary'
                disabled={songs.length === 0}
                onClick={() =>
                  download(
                    songsAsCsv(songs),
                    'text/csv;charset=utf-8',
                    exportFileName(form.name, 'csv')
                  )
                }
                iconLeft={<Download size={16} aria-hidden='true' />}
              >
                CSV
              </Button>
            </div>
          </div>
          <p className='playlists-hint'>
            The TXT file and Copy all give “Artist - Title” lines, which
            playlist importers such as Soundiiz read.
          </p>

          {result && <CoverageNotice coverage={result.coverage} />}
          {songsError && (
            <div className='playlists-error' role='alert'>
              {songsError}
            </div>
          )}

          {result === null && !songsError ? (
            <Skeleton height={240} />
          ) : songs.length === 0 && result ? (
            <EmptyState
              icon={<ListMusic size={40} aria-hidden='true' />}
              title='No songs match'
              description='Try fewer rules, or include more songs.'
            />
          ) : (
            <table className='playlists-table'>
              <thead>
                <tr>
                  <th scope='col'>#</th>
                  <th scope='col'>Song</th>
                  <th scope='col'>Album</th>
                  <th scope='col' className='playlists-num'>
                    Plays
                  </th>
                  <th scope='col'>Last played</th>
                  <th scope='col'>
                    <span className='sr-only'>Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {songs.map((song, i) => (
                  <tr key={song.songKey}>
                    <td className='playlists-num'>{i + 1}</td>
                    <td>
                      <span className='playlists-title'>{song.title}</span>
                      <span className='playlists-artist'>{song.artist}</span>
                    </td>
                    <td>
                      <span>{song.album ?? 'No album'}</span>
                      <span className='playlists-album-meta'>
                        {[
                          song.year,
                          song.position,
                          song.owned ? 'Owned' : 'Not owned',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </td>
                    <td className='playlists-num'>{song.plays}</td>
                    <td>{lastPlayedLabel(song.lastPlayed)}</td>
                    <td className='playlists-row-actions'>
                      <button
                        type='button'
                        className='playlists-icon-button'
                        aria-label={`Play ${song.title} on Spotify`}
                        title='Play on Spotify'
                        onClick={() =>
                          playTrackOnSpotify(
                            song.artist,
                            song.title,
                            song.album ?? undefined
                          )
                        }
                      >
                        <Play size={16} aria-hidden='true' />
                      </button>
                      {savedId && !dirty && (
                        <button
                          type='button'
                          className='playlists-icon-button'
                          aria-label={`Leave ${song.title} out`}
                          title='Leave out of this playlist'
                          onClick={() => setExcluded(song, true)}
                        >
                          <EyeOff size={16} aria-hidden='true' />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {result && result.excludedSongs.length > 0 && (
            <div className='playlists-excluded'>
              <h3>Left out by hand</h3>
              <ul>
                {result.excludedSongs.map(song => (
                  <li key={song.songKey}>
                    <span>
                      {song.artist} - {song.title}
                    </span>
                    {savedId && !dirty && (
                      <Button
                        size='small'
                        variant='ghost'
                        onClick={() => setExcluded(song, false)}
                      >
                        Put back
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default PlaylistsPage;
