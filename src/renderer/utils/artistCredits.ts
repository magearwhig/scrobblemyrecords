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

export interface SplitIndex {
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

/** A credit's link: the name shown, and the artist whose page it opens */
export interface CreditLink {
  label: string;
  artist: string;
}

/**
 * The artist behind another name: a credit split to one artist is another
 * name of that artist (a pseudonym, "Viktor Vaughn" for MF Doom). Follows a
 * chain of other names, stopping at a loop; never a group's split.
 */
const artistBehind = (
  name: string,
  splits: SplitIndex,
  credit: string
): string => {
  const seen = new Set([credit.toLowerCase()]);
  let current = name;
  for (;;) {
    seen.add(current.toLowerCase());
    const next = splitOf(current, splits);
    if (!next || next.length !== 1 || seen.has(next[0].toLowerCase())) {
      return current;
    }
    current = next[0];
  }
};

/**
 * A split credit's links, or null when it isn't split. Another name of one
 * artist shows as credited and opens that artist's page; a credit of several
 * artists links each, spelled as the credit spells them.
 */
export function creditLinksOf(
  credit: string,
  splits: SplitIndex
): CreditLink[] | null {
  const components = splitOf(credit, splits);
  if (!components || components.length === 0) return null;
  if (components.length === 1) {
    return [
      { label: credit, artist: artistBehind(components[0], splits, credit) },
    ];
  }
  return creditedArtists(credit, components).map(name => ({
    label: name,
    artist: artistBehind(name, splits, credit),
  }));
}

/** A split credit's links (creditLinksOf), or null while it isn't split */
export function useCreditLinks(
  credit: string | null | undefined
): CreditLink[] | null {
  const splits = useSyncExternalStore(subscribe, currentIndex, currentIndex);
  return credit ? creditLinksOf(credit, splits) : null;
}

/**
 * The artists a credit counts for, spelled as the credit spells them, or
 * null while it isn't split (or the splits haven't loaded). Another name
 * counts for the artist behind it.
 */
export function useSplitCredit(credit: string | null | undefined) {
  const links = useCreditLinks(credit);
  if (!links) return null;
  const artists: string[] = [];
  for (const { artist } of links) {
    if (!artists.some(a => a.toLowerCase() === artist.toLowerCase())) {
      artists.push(artist);
    }
  }
  return artists;
}
