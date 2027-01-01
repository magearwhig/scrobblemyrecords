import {
  BarChart3,
  Boxes,
  Brain,
  Dices,
  Disc3,
  FileText,
  Gift,
  Home,
  ListMusic,
  LucideIcon,
  Package,
  Search,
  Settings,
  Sparkles,
  Store,
  TrendingUp,
} from 'lucide-react';

import { AuthStatus } from '../../../shared/types';
import { ROUTES } from '../../routes';

/** A page in the navigation. Both layouts (sidebar, phone bar) use these. */
export interface NavEntry {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Services that must be connected before the page can be opened */
  needs?: Array<'discogs' | 'lastfm'>;
}

export interface NavGroup {
  label: string;
  items: NavEntry[];
}

const HISTORY: NavEntry = {
  id: ROUTES.HISTORY,
  label: 'History',
  icon: FileText,
  needs: ['lastfm'],
};

/** The pages used most; as many as fit beside More in the phone's bar */
export const PHONE_BAR_NAV: NavEntry[] = [
  { id: ROUTES.HOME, label: 'Home', icon: Home },
  { id: ROUTES.STATS, label: 'Stats', icon: BarChart3, needs: ['lastfm'] },
  {
    id: ROUTES.COLLECTION,
    label: 'Collection',
    icon: Disc3,
    needs: ['discogs'],
  },
  {
    id: ROUTES.MARKETPLACE,
    label: 'Marketplace',
    icon: Store,
    needs: ['discogs'],
  },
];

/** Always visible at the top of the sidebar, in a fixed order */
export const MAIN_NAV: NavEntry[] = [...PHONE_BAR_NAV, HISTORY];

/** Everything else, behind More */
export const MORE_NAV: NavGroup[] = [
  {
    label: 'Play',
    items: [
      {
        id: ROUTES.WHAT_TO_PLAY,
        label: 'What to Play',
        icon: Dices,
        needs: ['discogs', 'lastfm'],
      },
      {
        id: ROUTES.RECOMMENDATIONS,
        label: 'Recommendations',
        icon: Sparkles,
        needs: ['discogs', 'lastfm'],
      },
      { id: ROUTES.PLAYLISTS, label: 'Playlists', icon: ListMusic },
    ],
  },
  {
    label: 'Listening',
    items: [
      {
        id: ROUTES.MEMORY_SCROBBLE,
        label: 'Memory Scrobble',
        icon: Brain,
        needs: ['lastfm'],
      },
      { id: ROUTES.WRAPPED, label: 'Wrapped', icon: Gift, needs: ['lastfm'] },
      {
        id: ROUTES.DISCOVERY,
        label: 'Discovery',
        icon: Search,
        needs: ['discogs', 'lastfm'],
      },
    ],
  },
  {
    label: 'Organize',
    items: [
      { id: ROUTES.CRATES, label: 'Crates', icon: Boxes, needs: ['discogs'] },
      {
        id: ROUTES.DISCARD_PILE,
        label: 'Discard Pile',
        icon: Package,
        needs: ['discogs'],
      },
      {
        id: ROUTES.COLLECTION_ANALYTICS,
        label: 'Collection Analytics',
        icon: TrendingUp,
        needs: ['discogs'],
      },
    ],
  },
];

/** More on a phone also has the main pages that don't fit in the bar */
export const PHONE_MORE_NAV: NavGroup[] = MORE_NAV.map(group =>
  group.label === 'Listening'
    ? { ...group, items: [HISTORY, ...group.items] }
    : group
);

export const SETTINGS_NAV: NavEntry = {
  id: ROUTES.SETTINGS,
  label: 'Settings',
  icon: Settings,
};

/** The entry to mark for a page: the full rankings belong to Stats */
export const navIdForPage = (page: string): string =>
  page === ROUTES.RANKINGS ? ROUTES.STATS : page;

export const isInGroups = (groups: NavGroup[], page: string): boolean =>
  groups.some(group => group.items.some(item => item.id === page));

/** Why a page can't be opened yet, or undefined when it can */
export function disabledReason(
  entry: NavEntry,
  authStatus: AuthStatus
): string | undefined {
  const missing = (entry.needs ?? [])
    .filter(service => !authStatus[service].authenticated)
    .map(service => (service === 'discogs' ? 'Discogs' : 'Last.fm'));
  return missing.length > 0
    ? `Connect ${missing.join(' and ')} first`
    : undefined;
}
