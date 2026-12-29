import { Music2 } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import './GenreLine.css';

import { GenreAnswer, GenreSource } from '../../shared/types';
import { DISCOGS_GENRES } from '../../shared/utils/genres';
import { useApp } from '../context/AppContext';
import { getApiService } from '../services/api';

import { rankingsHref } from './stats/rankingLinks';
import { Button } from './ui/Button';

const SOURCES: Record<GenreSource, string> = {
  record: 'from your record on Discogs',
  'artist-records': 'from your records by the artist',
  lastfm: 'from Last.fm tags',
  'album-override': 'set by you',
  'artist-override': 'set by you for the artist',
};

interface GenreLineProps {
  artist: string;
  /** Without one, the genres of the artist's music as a whole */
  album?: string;
}

/**
 * The genres an album or artist counts in on the Stats rankings, each linked
 * to its top tracks, with where they came from. You can change them: an
 * artist's cover all their music except albums you set yourself.
 */
const GenreLine: React.FC<GenreLineProps> = ({ artist, album }) => {
  const { state } = useApp();
  const api = getApiService(state.serverUrl);
  const [answer, setAnswer] = useState<GenreAnswer | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Only the latest request's answer is shown
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    const result = await api.getGenres(artist, album).catch(() => null);
    if (current === request.current) setAnswer(result);
  }, [api, artist, album]);

  useEffect(() => {
    const requests = request;
    setAnswer(null);
    setDraft(null);
    setFailed(false);
    void load();
    return () => {
      requests.current++;
    };
  }, [load]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
      await load();
      setDraft(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (!answer) return null;
  const { info, overridden, editable } = answer;

  if (draft) {
    return (
      <form
        className='genre-line-form'
        onSubmit={e => {
          e.preventDefault();
          void act(() => api.setGenres(artist, album, draft));
        }}
      >
        <fieldset className='genre-line-options'>
          <legend>
            {album === undefined
              ? `Genres of everything by ${artist}, except albums you set yourself`
              : 'Genres of this album'}
          </legend>
          {DISCOGS_GENRES.map(genre => (
            <label key={genre} className='genre-line-option'>
              <input
                type='checkbox'
                checked={draft.includes(genre)}
                onChange={e =>
                  setDraft(
                    e.target.checked
                      ? [...draft, genre]
                      : draft.filter(g => g !== genre)
                  )
                }
              />
              {genre}
            </label>
          ))}
        </fieldset>
        <div className='genre-line-actions'>
          <Button
            size='small'
            type='submit'
            disabled={busy || draft.length === 0}
          >
            Save
          </Button>
          <Button
            size='small'
            variant='ghost'
            type='button'
            onClick={() => {
              setDraft(null);
              setFailed(false);
            }}
          >
            Cancel
          </Button>
          {failed && <span role='alert'>Could not save. Try again.</span>}
        </div>
      </form>
    );
  }

  return (
    <div className='genre-line'>
      <Music2 size={16} aria-hidden='true' />
      <span>
        {info
          ? info.genres.map((genre, i) => (
              <React.Fragment key={genre}>
                {i > 0 && ', '}
                <a
                  className='genre-line-link'
                  href={rankingsHref('tracks', 'all', undefined, 1, genre)}
                >
                  {genre}
                </a>
              </React.Fragment>
            ))
          : 'Genre not known yet'}
        {info && (
          <span className='genre-line-source'> · {SOURCES[info.source]}</span>
        )}
      </span>
      {editable && (
        <Button
          size='small'
          variant='ghost'
          onClick={() => setDraft(info?.genres ?? [])}
        >
          {info ? 'Change genre' : 'Set genre'}
        </Button>
      )}
      {overridden && (
        <Button
          size='small'
          variant='ghost'
          disabled={busy}
          onClick={() => void act(() => api.clearGenres(artist, album))}
        >
          Undo your change
        </Button>
      )}
      {failed && <span role='alert'>Could not save. Try again.</span>}
    </div>
  );
};

export default GenreLine;
