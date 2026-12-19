import { useSyncExternalStore } from 'react';

import { getApiService } from '../services/api';

import { onCompoundMappingsChanged } from './compoundMappingEvents';

/** A credit without Discogs "(N)" suffixes on any of its artists */
export const stripCreditSuffixes = (credit: string): string =>
  credit.replace(/\s+\(\d+\)(?=,|$)/g, '').trim();

/**
 * The artists of a Discogs credit, which joins them with ", ". A name
 * suffix ("Bobby Bare, Jr.") is part of one artist's name.
 */
export const artistsOfCredit = (credit: string): string[] => {
  const parts = stripCreditSuffixes(credit)
    .split(', ')
    .map(part => part.trim())
    .filter(Boolean);
  return parts.some(part => /^(jr|sr|ii|iii|iv)\.?$/i.test(part))
    ? [credit]
    : parts;
};

/**
 * A split credit's artists, spelled as the credit spells them when they're
 * the same names (older splits were saved in lower case)
 */
export const creditedArtists = (
  credit: string,
  components: string[]
): string[] => {
  const spelled = artistsOfCredit(credit);
  return components.map(
    name =>
      spelled.find(part => part.toLowerCase() === name.toLowerCase()) ?? name
  );
};

/** "A and B", "A, B and C" */
export const listOfArtists = (names: string[]): string =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

// ---------------------------------------------------------------------------
// Which credits are split: loaded once for every link on screen, again
// whenever a split is made or undone. Only a split you made splits a
// credit; a comma alone never does ("Tyler, The Creator").
// ---------------------------------------------------------------------------

interface SplitIndex {
  /** By the credit as saved, lower case */
  exact: Map<string, string[]>;
  /** By the credit without Discogs numbers, lower case */
  stripped: Map<string, string[]>;
}

const NO_SPLITS: SplitIndex = { exact: new Map(), stripped: new Map() };

let index: SplitIndex = NO_SPLITS;
let loading: Promise<void> | null = null;
let loaded = false;
const subscribers = new Set<() => void>();

const notify = () => {
  for (const subscriber of [...subscribers]) subscriber();
};

function load(): void {
  if (loading) return;
  loading = Promise.resolve()
    .then(() => getApiService().getCompoundArtistMappings())
    .then(({ mappings }) => {
      const next: SplitIndex = { exact: new Map(), stripped: new Map() };
      for (const m of mappings) {
        next.exact.set(m.compoundName.toLowerCase(), m.components);
        const key = stripCreditSuffixes(m.compoundName).toLowerCase();
        if (!next.stripped.has(key)) next.stripped.set(key, m.components);
      }
      index = next;
      loaded = true;
      notify();
    })
    .catch(() => {
      // Links show whole credits; the next subscriber tries again
      loading = null;
    });
}

onCompoundMappingsChanged(() => {
  loading = null;
  if (subscribers.size > 0) load();
  else loaded = false;
});

function subscribe(subscriber: () => void): () => void {
  subscribers.add(subscriber);
  if (!loaded) load();
  return () => {
    subscribers.delete(subscriber);
  };
}

const currentIndex = () => index;

/** For tests: forget what was loaded */
export function forgetSplitCredits(): void {
  index = NO_SPLITS;
  loading = null;
  loaded = false;
}

/** The artists a split credit counts for, or null when it isn't split */
export function splitOf(credit: string, splits: SplitIndex): string[] | null {
  return (
    splits.exact.get(credit.toLowerCase()) ??
    splits.stripped.get(stripCreditSuffixes(credit).toLowerCase()) ??
    null
  );
}

/**
 * The artists a credit counts for, spelled as the credit spells them, or
 * null while it isn't split (or the splits haven't loaded)
 */
export function useSplitCredit(credit: string | null | undefined) {
  const splits = useSyncExternalStore(subscribe, currentIndex, currentIndex);
  if (!credit) return null;
  const components = splitOf(credit, splits);
  return components && components.length > 1
    ? creditedArtists(credit, components)
    : null;
}
