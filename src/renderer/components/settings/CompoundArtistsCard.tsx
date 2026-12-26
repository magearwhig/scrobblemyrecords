import { Users } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';

import {
  CompoundArtistCandidate,
  CompoundArtistMapping,
} from '../../../shared/types';
import { useConfirmModal } from '../../hooks/useConfirmModal';
import ApiService from '../../services/api';
import { createLogger } from '../../utils/logger';
import { Button } from '../ui/Button';

const logger = createLogger('CompoundArtistsCard');

/** The artists of a Discogs credit: "Low (2), Shearwater" → Low, Shearwater */
const artistsOf = (credit: string): string[] =>
  credit
    .split(', ')
    .map(part => part.replace(/\s+\(\d+\)$/, '').trim())
    .filter(Boolean);

/** Artists typed as "A, B" */
const parseArtists = (text: string): string[] =>
  text
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

/**
 * Why a credit can't count for these artists, or null when it can: one
 * artist makes it another name of that artist (a pseudonym)
 */
const problemWith = (credit: string, artists: string[]): string | null => {
  if (artists.length === 0) {
    return 'List at least one artist, separated by commas.';
  }
  const self = credit.trim().toLowerCase();
  if (artists.every(a => a.toLowerCase() === self)) {
    return `${credit} can't count only for itself: name the artist it's another name of.`;
  }
  return null;
};

/** "A", "A and B", "A, B and C" */
const listOf = (names: string[]): string =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

interface Choice {
  /** Count the record for each of its artists */
  split: boolean;
  /** Also stop scrobbling it under its mapped name (remove the artist mapping) */
  fullCredit: boolean;
}

/** Spellings of one name compare equal: case, Discogs numbers, punctuation */
const fold = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\s+\(\d+\)/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Discogs joins a credit's artists with ", ", so one artist's name with a
 * comma looks like several ("Tyler, The Creator", "Earth, Wind & Fire"), as
 * does an artist with their band ("Prince, The New Power Generation"), which
 * the owner keeps whole: a later part starting "The ", or any part with " & ".
 */
const mayBeOneName = (c: CompoundArtistCandidate): boolean =>
  c.components.some(
    (part, i) => (i > 0 && /^the\s/i.test(part)) || part.includes(' & ')
  );

/**
 * Ticked when it scrobbles under its own name or its first-named artist
 * (e.g. "Aesop Rock, Blockhead" as Aesop Rock). Unticked when it scrobbles
 * under another name, which is the act's (Lice, Malibu Ken), when it is
 * one artist under two names, or when it may be one artist's name or an
 * artist with their band.
 */
const defaultChoice = (c: CompoundArtistCandidate): Choice => {
  const scrobblesAs = c.scrobblesAs === null ? null : fold(c.scrobblesAs);
  const asItself =
    scrobblesAs === null ||
    scrobblesAs === fold(c.compoundName) ||
    scrobblesAs === fold(c.components[0] ?? '');
  return {
    split: !c.oneArtist && !mayBeOneName(c) && asItself,
    fullCredit: false,
  };
};

interface CompoundArtistsCardProps {
  api: ApiService;
}

/**
 * Settings → Mappings: records credited to several artists that count for
 * each of them (compound artist mappings), and other names of one artist
 * (a mapping to one artist: a pseudonym). Lists the credits you split, adds
 * and edits them by hand, and finds the collaborations in your collection
 * for you to tick. Nothing here changes what's scrobbled, except the
 * explicit "scrobble as the full credit" choice.
 */
const CompoundArtistsCard: React.FC<CompoundArtistsCardProps> = ({ api }) => {
  const [confirmAction, ConfirmModal] = useConfirmModal();
  const [mappings, setMappings] = useState<CompoundArtistMapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Editing one split's artists
  const [editing, setEditing] = useState<string | null>(null);
  const [editArtists, setEditArtists] = useState('');

  // Adding one by hand
  const [newCredit, setNewCredit] = useState('');
  const [newArtists, setNewArtists] = useState('');
  const [artistsTyped, setArtistsTyped] = useState(false);

  // Collaborations found in the collection
  const [candidates, setCandidates] = useState<
    CompoundArtistCandidate[] | null
  >(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [finding, setFinding] = useState(false);
  const [splitting, setSplitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.getCompoundArtistMappings();
      setMappings(result.mappings);
      setLoadFailed(false);
    } catch (err) {
      logger.warn('Failed to load compound artist mappings', err);
      setLoadFailed(true);
      setMessage('');
      setError('Could not load the credits you split.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const say = (text: string) => {
    setError('');
    setMessage(text);
  };
  /** An error replaces an earlier success message */
  const complain = (text: string) => {
    setMessage('');
    setError(text);
  };
  const fail = (text: string, err: unknown) => {
    logger.warn(text, err);
    complain(text);
  };

  const saveEdit = async (credit: string) => {
    const artists = parseArtists(editArtists);
    const problem = problemWith(credit, artists);
    if (problem) {
      complain(problem);
      return;
    }
    try {
      await api.addCompoundArtistMapping(credit, artists);
      setEditing(null);
      say(`${credit} now counts for ${listOf(artists)}.`);
      await load();
    } catch (err) {
      fail(`Could not change ${credit}.`, err);
    }
  };

  const stopSplitting = async (credit: string) => {
    const ok = await confirmAction(
      `Stop splitting "${credit}"? Its plays will count for the credit as a whole, and it won't be suggested again.`,
      { title: 'Stop splitting', confirmLabel: 'Stop splitting' }
    );
    if (!ok) return;
    try {
      await api.deleteCompoundArtistMapping(credit);
      say(`${credit} no longer counts for each artist.`);
      await load();
    } catch (err) {
      fail(`Could not stop splitting ${credit}.`, err);
    }
  };

  const changeNewCredit = (credit: string) => {
    setNewCredit(credit);
    if (!artistsTyped) setNewArtists(artistsOf(credit).join(', '));
  };

  const addSplit = async () => {
    const credit = newCredit.trim();
    const artists = parseArtists(newArtists);
    if (!credit) {
      complain('Enter the credit.');
      return;
    }
    const problem = problemWith(credit, artists);
    if (problem) {
      complain(problem);
      return;
    }
    try {
      await api.addCompoundArtistMapping(credit, artists);
      setNewCredit('');
      setNewArtists('');
      setArtistsTyped(false);
      setCandidates(prev =>
        prev ? prev.filter(c => c.compoundName !== credit) : prev
      );
      say(`${credit} now counts for ${listOf(artists)}.`);
      await load();
    } catch (err) {
      fail(`Could not split ${credit}.`, err);
    }
  };

  const findCollaborations = async () => {
    setFinding(true);
    try {
      const found = await api.getCompoundArtistCandidates();
      setCandidates(found);
      setChoices(
        Object.fromEntries(found.map(c => [c.compoundName, defaultChoice(c)]))
      );
      setError('');
    } catch (err) {
      fail('Could not look for collaborations.', err);
    } finally {
      setFinding(false);
    }
  };

  const choose = (credit: string, change: Partial<Choice>) =>
    setChoices(prev => ({
      ...prev,
      [credit]: { ...prev[credit], ...change },
    }));

  const splitTicked = async () => {
    if (!candidates) return;
    const ticked = candidates.filter(c => choices[c.compoundName]?.split);
    setSplitting(true);
    const done: string[] = [];
    // Split, but still scrobbled under the mapped name
    const keptName: string[] = [];
    try {
      for (const c of ticked) {
        await api.addCompoundArtistMapping(c.compoundName, c.components);
        done.push(c.compoundName);
        if (choices[c.compoundName]?.fullCredit && c.scrobblesAs) {
          // The split is saved; a mapping removed elsewhere (e.g. Plays
          // linked to a record) mustn't stop the rest
          try {
            await api.removeArtistMapping(c.compoundName);
          } catch (err) {
            logger.warn(
              `Failed to remove the artist mapping for ${c.compoundName}`,
              err
            );
            keptName.push(c.compoundName);
          }
        }
      }
      const split =
        done.length === 1 ? `Split 1 credit.` : `Split ${done.length} credits.`;
      say(
        keptName.length === 0
          ? split
          : `${split} Could not change how ${listOf(keptName)} ${
              keptName.length === 1 ? 'scrobbles' : 'scrobble'
            }; check its artist mapping above.`
      );
    } catch (err) {
      fail(
        `Split ${done.length} of ${ticked.length} credits, then something went wrong.`,
        err
      );
    } finally {
      setCandidates(prev =>
        prev ? prev.filter(c => !done.includes(c.compoundName)) : prev
      );
      setSplitting(false);
      await load();
    }
  };

  const dontSplit = async (credit: string) => {
    try {
      await api.dismissCompoundArtist(credit);
      setCandidates(prev =>
        prev ? prev.filter(c => c.compoundName !== credit) : prev
      );
      say(`${credit} won't be suggested again.`);
    } catch (err) {
      fail(`Could not save that for ${credit}.`, err);
    }
  };

  const tickedCount = candidates
    ? candidates.filter(c => choices[c.compoundName]?.split).length
    : 0;

  return (
    <div className='settings-section-card'>
      <div className='settings-section-header'>
        <span className='settings-section-icon'>
          <Users size={18} aria-hidden='true' />
        </span>
        <div>
          <h3>Records by several artists</h3>
          <p className='settings-section-description'>
            Count a collaboration for each of its artists, and another name for
            the artist behind it
          </p>
        </div>
        {!loadFailed && (
          <span className='settings-section-badge'>{mappings.length}</span>
        )}
      </div>

      <div className='settings-section-content'>
        <div className='settings-info-box compound-help' role='note'>
          <p>
            <strong>Count for each artist</strong> (here): a record credited to
            several artists counts for each of them in Top Artists, rankings and
            their pages. Totals count each play once, and what&apos;s scrobbled
            doesn&apos;t change.
          </p>
          <p>
            <strong>Another name</strong> (here, with one artist): a credit that
            is another name of one artist, like Viktor Vaughn for MF Doom,
            counts for that artist and opens their page. It still shows and
            scrobbles as credited.
          </p>
          <p>
            <strong>Artist mapping</strong> (above): changes the name sent to
            Last.fm.
          </p>
          <p>
            <strong>File under</strong> (Record-Store Filing, below): changes
            only where an artist files in the Pocket List.
          </p>
        </div>

        {message && (
          <div className='compound-message' role='status'>
            {message}
          </div>
        )}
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
        ) : loadFailed ? null : mappings.length === 0 ? (
          <div className='settings-empty-text'>
            No credits split yet. Find the collaborations in your collection
            below, or add one by hand.
          </div>
        ) : (
          <ul className='compound-list' aria-label='Credits you split'>
            {mappings.map(mapping => (
              <li
                key={mapping.compoundName}
                className='compound-item'
                aria-label={mapping.compoundName}
              >
                <div className='compound-item-info'>
                  <span className='compound-item-credit'>
                    {mapping.compoundName}
                  </span>
                  {editing === mapping.compoundName ? (
                    <label className='compound-field'>
                      <span className='settings-input-label'>
                        Artists (separated by commas)
                      </span>
                      <input
                        type='text'
                        className='form-input'
                        value={editArtists}
                        onChange={e => setEditArtists(e.target.value)}
                        onKeyDown={e =>
                          e.key === 'Enter' && saveEdit(mapping.compoundName)
                        }
                      />
                    </label>
                  ) : (
                    <span className='compound-item-meta'>
                      {mapping.components.length === 1
                        ? `Another name of ${mapping.components[0]}`
                        : `Counts for ${listOf(mapping.components)}`}
                    </span>
                  )}
                </div>
                <div className='compound-item-actions'>
                  {editing === mapping.compoundName ? (
                    <>
                      <Button
                        size='small'
                        onClick={() => saveEdit(mapping.compoundName)}
                      >
                        Save
                      </Button>
                      <Button
                        size='small'
                        variant='secondary'
                        onClick={() => setEditing(null)}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        size='small'
                        variant='secondary'
                        aria-label={`Edit ${mapping.compoundName}`}
                        onClick={() => {
                          setEditing(mapping.compoundName);
                          setEditArtists(mapping.components.join(', '));
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        size='small'
                        variant='danger'
                        aria-label={`Stop splitting ${mapping.compoundName}`}
                        onClick={() => stopSplitting(mapping.compoundName)}
                      >
                        Stop splitting
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className='settings-subsection'>
          <h4>Add one by hand</h4>
          <div className='compound-add'>
            <label className='compound-field'>
              <span className='settings-input-label'>Credit</span>
              <input
                type='text'
                className='form-input'
                value={newCredit}
                onChange={e => changeNewCredit(e.target.value)}
                placeholder='e.g. M Slago, Homeboy Sandman'
              />
            </label>
            <label className='compound-field'>
              <span className='settings-input-label'>
                Artists to count it for (separated by commas)
              </span>
              <input
                type='text'
                className='form-input'
                value={newArtists}
                onChange={e => {
                  setArtistsTyped(true);
                  setNewArtists(e.target.value);
                }}
                onKeyDown={e => e.key === 'Enter' && addSplit()}
              />
            </label>
            <Button onClick={addSplit}>Add</Button>
          </div>
        </div>

        <div className='settings-subsection'>
          <h4>Collaborations in your collection</h4>
          {candidates === null ? (
            <div className='settings-actions-row'>
              <Button
                variant='secondary'
                onClick={findCollaborations}
                disabled={finding}
              >
                {finding ? 'Looking…' : 'Find collaborations'}
              </Button>
            </div>
          ) : candidates.length === 0 ? (
            <div className='settings-empty-text'>
              Every collaboration in your collection is already split, or you
              said not to split it.
            </div>
          ) : (
            <>
              <p className='compound-hint'>
                Nothing is split until you choose. Group names (like Lice), one
                artist under two names, and names that may be one artist&apos;s
                or an artist with their band are left unticked.
              </p>
              <ul
                className='compound-list'
                aria-label='Collaborations you could split'
              >
                {candidates.map(c => {
                  const choice = choices[c.compoundName] ?? defaultChoice(c);
                  return (
                    <li
                      key={c.compoundName}
                      className='compound-item'
                      aria-label={c.compoundName}
                    >
                      <div className='compound-item-info'>
                        <span className='compound-item-credit'>
                          {c.compoundName}
                        </span>
                        {c.records.length > 0 && (
                          <span className='compound-item-meta'>
                            {c.records.join(', ')}
                          </span>
                        )}
                        {c.scrobblesAs && (
                          <span className='compound-item-meta'>
                            Scrobbles as {c.scrobblesAs}
                          </span>
                        )}
                        {c.oneArtist && (
                          <span className='compound-item-meta'>
                            One artist under two names: these are better joined
                            as one artist than split.
                          </span>
                        )}
                        {!c.oneArtist && mayBeOneName(c) && (
                          <span className='compound-item-meta'>
                            May be one artist&apos;s name or an artist with
                            their band.
                          </span>
                        )}
                        <label className='compound-check'>
                          <input
                            type='checkbox'
                            checked={choice.split}
                            disabled={splitting}
                            onChange={e =>
                              choose(c.compoundName, {
                                split: e.target.checked,
                              })
                            }
                          />
                          Count for each artist: {listOf(c.components)}
                        </label>
                        {c.scrobblesAs &&
                          fold(c.scrobblesAs) !== fold(c.compoundName) &&
                          choice.split && (
                            <label className='compound-check'>
                              <input
                                type='checkbox'
                                checked={choice.fullCredit}
                                disabled={splitting}
                                onChange={e =>
                                  choose(c.compoundName, {
                                    fullCredit: e.target.checked,
                                  })
                                }
                              />
                              Scrobble as the full credit, not {c.scrobblesAs}
                            </label>
                          )}
                      </div>
                      <div className='compound-item-actions'>
                        <Button
                          size='small'
                          variant='secondary'
                          disabled={splitting}
                          onClick={() => dontSplit(c.compoundName)}
                        >
                          Don&apos;t split
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className='settings-actions-row'>
                <Button
                  onClick={splitTicked}
                  disabled={splitting || tickedCount === 0}
                >
                  {splitting
                    ? 'Splitting…'
                    : `Split the ticked ones (${tickedCount})`}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
      {ConfirmModal}
    </div>
  );
};

export default CompoundArtistsCard;
