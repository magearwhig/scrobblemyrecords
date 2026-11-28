import { useEffect, useRef } from 'react';

import { WishlistNewRelease } from '../../shared/types';
import { useApp } from '../context/AppContext';
import { getApiService } from '../services/api';

import {
  createSuccessNotification,
  useNotifications,
} from './useNotifications';

/** How often to ask the server for albums that got their first vinyl */
export const VINYL_ARRIVALS_POLL_MS = 15 * 60 * 1000;

const CHECK_EVENT = 'vinyl-arrivals:check';

/** Sent when first vinyl went to the bell (an open New Releases reloads) */
export const VINYL_ARRIVALS_FOUND_EVENT = 'vinyl-arrivals:found';

/** Ask now, e.g. after a check for new pressings or for vinyl */
export function checkVinylArrivalsNow(): void {
  window.dispatchEvent(new Event(CHECK_EVENT));
}

/** The pressing as one line: formats, label and year */
const describe = (release: WishlistNewRelease) =>
  [...release.format, release.label, release.year > 0 ? release.year : '']
    .filter(Boolean)
    .join(' · ');

/**
 * Puts the first vinyl of a Monitoring album in the notification bell, once
 * per album: the server hands it over until told the bell has it. Mounted
 * once, for the whole app.
 */
export function useVinylArrivals(): void {
  const { state } = useApp();
  const { addNotification } = useNotifications();
  const asking = useRef(false);

  useEffect(() => {
    const api = getApiService(state.serverUrl);

    const ask = async () => {
      if (asking.current) return;
      asking.current = true;
      try {
        const arrivals = await api.checkVinylArrivals();
        if (arrivals.length === 0) return;
        const byAlbum = new Map<number, WishlistNewRelease[]>();
        for (const release of arrivals) {
          byAlbum.set(release.masterId, [
            ...(byAlbum.get(release.masterId) ?? []),
            release,
          ]);
        }
        for (const [first, ...others] of byAlbum.values()) {
          const more =
            others.length === 0
              ? ''
              : `, and ${others.length} more pressing${others.length === 1 ? '' : 's'}`;
          addNotification({
            ...createSuccessNotification(
              `${first.title} is out on vinyl`,
              `${describe(first)}${more}`,
              {
                label: 'See it',
                route: 'marketplace?tab=wishlist&list=new_releases',
              }
            ),
            // Shown once, even if the server didn't hear it was seen
            key: `vinyl-arrival:${first.masterId}`,
          });
        }
        window.dispatchEvent(new Event(VINYL_ARRIVALS_FOUND_EVENT));
        await api.markVinylArrivalsSeen(arrivals.map(r => r.id));
      } catch {
        // Server unreachable or restarting: ask again next time
      } finally {
        asking.current = false;
      }
    };

    ask();
    const interval = setInterval(ask, VINYL_ARRIVALS_POLL_MS);
    window.addEventListener(CHECK_EVENT, ask);
    return () => {
      clearInterval(interval);
      window.removeEventListener(CHECK_EVENT, ask);
    };
  }, [state.serverUrl, addNotification]);
}
