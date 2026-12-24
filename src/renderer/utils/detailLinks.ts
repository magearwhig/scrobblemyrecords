/**
 * Links to the album overview (#album) and to one record (#release-details).
 *
 * The album or record goes in the URL, so reloads, back links and new tabs
 * open the same thing; localStorage keeps a copy for older links. Each link
 * also says where it came from: `from` (the page's route, which names the
 * back button) and `returnTo` (that page's own address, e.g. a tab or record
 * id, one level deep).
 */
import { DEFAULT_ROUTE, ROUTES, navigate } from '../routes';

import { getHashParam } from './tabUtils';

/** How a back button names the page it returns to */
export const PAGE_NAMES: Record<string, string> = {
  [ROUTES.HOME]: 'Dashboard',
  [ROUTES.COLLECTION]: 'Collection',
  [ROUTES.HISTORY]: 'History',
  [ROUTES.STATS]: 'Stats',
  [ROUTES.RANKINGS]: 'Rankings',
  [ROUTES.DISCOVERY]: 'Discovery',
  [ROUTES.DISCARD_PILE]: 'Discard Pile',
  [ROUTES.WHAT_TO_PLAY]: 'What to Play',
  [ROUTES.WRAPPED]: 'Wrapped',
  [ROUTES.ARTIST_DETAIL]: 'Artist',
  [ROUTES.TRACK_DETAIL]: 'Track',
  [ROUTES.ALBUM_DETAIL]: 'Album',
  [ROUTES.LABEL_DETAIL]: 'Label',
  [ROUTES.RELEASE_DETAILS]: 'Release Details',
  [ROUTES.COLLECTION_ANALYTICS]: 'Collection Analytics',
  [ROUTES.MARKETPLACE]: 'Marketplace',
  [ROUTES.RECOMMENDATIONS]: 'Recommendations',
  [ROUTES.CRATES]: 'Crates',
  [ROUTES.CHECK_RECORD]: 'Check a Record',
  [ROUTES.MEMORY_SCROBBLE]: 'Memory Scrobble',
  [ROUTES.SCROBBLE]: 'Scrobble',
};

const KNOWN_ROUTES = new Set<string>(Object.values(ROUTES));

const routeOf = (path: string) => path.split('?')[0];

/** Where a link was followed from */
export interface CameFrom {
  /** The page's route */
  from: string;
  /** The page's own address (route and query), when it has one */
  returnTo?: string;
}

/** The page being left: its route, and its address without its back links */
export function currentPage(): CameFrom {
  const [route, query = ''] = window.location.hash.replace(/^#/, '').split('?');
  const from = route || DEFAULT_ROUTE;
  const params = new URLSearchParams(query);
  params.delete('from');
  params.delete('returnTo');
  const rest = params.toString();
  return rest ? { from, returnTo: `${from}?${rest}` } : { from };
}

const withCameFrom = (params: Record<string, string>, cameFrom: CameFrom) => {
  const query = new URLSearchParams(params);
  query.set('from', cameFrom.from);
  if (cameFrom.returnTo) query.set('returnTo', cameFrom.returnTo);
  return query.toString();
};

/** An album overview as a page to come back to */
export const albumPage = (artist: string, album: string): CameFrom => ({
  from: ROUTES.ALBUM_DETAIL,
  returnTo: `${ROUTES.ALBUM_DETAIL}?${new URLSearchParams({ artist, album })}`,
});

/** A record (Release Details) as a page to come back to */
export const recordPage = (id: number): CameFrom => ({
  from: ROUTES.RELEASE_DETAILS,
  returnTo: `${ROUTES.RELEASE_DETAILS}?id=${id}`,
});

/** The album overview's address */
export const albumHref = (
  artist: string,
  album: string,
  cameFrom: CameFrom = currentPage()
) => `#${ROUTES.ALBUM_DETAIL}?${withCameFrom({ artist, album }, cameFrom)}`;

/** One record's address (Release Details) */
export const recordHref = (id: number, cameFrom: CameFrom = currentPage()) =>
  `#${ROUTES.RELEASE_DETAILS}?${withCameFrom({ id: String(id) }, cameFrom)}`;

const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the URL alone opens the page
  }
};

/** Open the album overview */
export function openAlbum(
  artist: string,
  album: string,
  cameFrom?: CameFrom
): void {
  store('selectedAlbum', JSON.stringify({ artist, album }));
  navigate(albumHref(artist, album, cameFrom).slice(1));
}

export interface RecordToOpen {
  /** Discogs release id */
  id: number;
  artist?: string;
  title?: string;
  /** Set when the caller knows the record is in the collection */
  owned?: boolean;
}

/** Open one record (Release Details), to scrobble or manage it */
export function openRecord(
  record: RecordToOpen,
  options: {
    cameFrom?: CameFrom;
    /**
     * Change the URL without the browser's jump to an anchor, which can
     * scroll the page being left (the collection keeps its scroll position)
     */
    keepScroll?: boolean;
  } = {}
): void {
  store(
    'selectedRelease',
    JSON.stringify({
      id: record.id,
      artist: record.artist,
      title: record.title,
    })
  );
  if (record.owned) store('selectedCollectionItemId', String(record.id));
  const href = recordHref(record.id, options.cameFrom);
  if (options.keepScroll) {
    window.history.pushState(null, '', href);
    window.dispatchEvent(new Event('hashchange'));
  } else {
    navigate(href.slice(1));
  }
}

/** Where a detail page's back button goes, and what it says */
export function backLink(fallback: string): { target: string; label: string } {
  const from = getHashParam('from');
  const returnTo = getHashParam('returnTo');
  const knownFrom = from && KNOWN_ROUTES.has(from) ? from : null;
  const target =
    knownFrom && returnTo && routeOf(returnTo) === knownFrom
      ? returnTo
      : (knownFrom ?? fallback);
  const name = PAGE_NAMES[routeOf(target)] ?? PAGE_NAMES[fallback] ?? 'Back';
  return { target, label: `Back to ${name}` };
}

/**
 * The album named in the URL: undefined when the URL names none (an older
 * link: use the stored one), null when it names only half of it
 */
export function readAlbumFromUrl():
  | { artist: string; album: string }
  | null
  | undefined {
  const artist = getHashParam('artist');
  const album = getHashParam('album');
  if (artist === null && album === null) return undefined;
  return artist && album ? { artist, album } : null;
}
