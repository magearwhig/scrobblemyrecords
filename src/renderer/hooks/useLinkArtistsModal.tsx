import React, { useCallback, useRef, useState } from 'react';

import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';

/**
 * What to save with a link from plays to a record when the artist names
 * differ (see AlbumMapping.sameArtist and the album mapping route). Empty
 * when the names are one artist spelled the same way: nothing to ask.
 */
export interface LinkChoice {
  /** false: different artists; the plays only count toward the record */
  sameArtist?: boolean;
  /** true: the record also scrobbles under the plays' artist name */
  scrobbleAs?: boolean;
}

/** Spellings of one name compare equal: case, a leading "The", punctuation */
const fold = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\s+\(\d+\)/g, '')
    .replace(/^the\s+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

interface Question {
  historyArtist: string;
  collectionArtist: string;
}

/**
 * Before linking plays to a record whose artist is named differently, ask
 * whether the two names are the same artist (ticked) and whether records by
 * that credit should also scrobble under the plays' name (unticked, and only
 * for the same artist). Linking never changes what a record scrobbles as
 * unless you tick it.
 *
 * Returns [ask, LinkModal]: ask(historyArtist, collectionArtist) resolves to
 * the choice, {} when there is nothing to ask, or null when cancelled.
 */
export function useLinkArtistsModal() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [sameArtist, setSameArtist] = useState(true);
  const [scrobbleAs, setScrobbleAs] = useState(false);
  const resolveRef = useRef<((value: LinkChoice | null) => void) | null>(null);

  const ask = useCallback((historyArtist: string, collectionArtist: string) => {
    if (fold(historyArtist) === fold(collectionArtist)) {
      return Promise.resolve<LinkChoice | null>({});
    }
    return new Promise<LinkChoice | null>(resolve => {
      resolveRef.current = resolve;
      setSameArtist(true);
      setScrobbleAs(false);
      setQuestion({ historyArtist, collectionArtist });
    });
  }, []);

  const finish = (value: LinkChoice | null) => {
    resolveRef.current?.(value);
    resolveRef.current = null;
    setQuestion(null);
  };

  const LinkModal = question ? (
    <Modal
      isOpen={true}
      onClose={() => finish(null)}
      title='Link these plays to the record'
      size='small'
      footer={
        <>
          <Button variant='secondary' onClick={() => finish(null)}>
            Cancel
          </Button>
          <Button onClick={() => finish({ sameArtist, scrobbleAs })} autoFocus>
            Link plays
          </Button>
        </>
      }
    >
      <p className='link-artists-intro'>
        Plays by {question.historyArtist} will count toward this record by{' '}
        {question.collectionArtist}.
      </p>
      <label className='link-artists-check'>
        <input
          type='checkbox'
          checked={sameArtist}
          onChange={e => {
            setSameArtist(e.target.checked);
            // Scrobbling as another artist would make them one artist again
            if (!e.target.checked) setScrobbleAs(false);
          }}
        />
        {question.historyArtist} is the same artist as{' '}
        {question.collectionArtist}
      </label>
      <p className='link-artists-hint'>
        Untick it for another performer, like another orchestra&apos;s recording
        of a piece.
      </p>
      <label className='link-artists-check'>
        <input
          type='checkbox'
          checked={scrobbleAs}
          disabled={!sameArtist}
          onChange={e => setScrobbleAs(e.target.checked)}
        />
        Also scrobble records by {question.collectionArtist} as{' '}
        {question.historyArtist}
      </label>
    </Modal>
  ) : null;

  return [ask, LinkModal] as const;
}
