import { FileDown, Search, X } from 'lucide-react';
import React, {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from 'react';

import './WishlistPage.page.css';

import {
  AlbumIdentifier,
  AlbumPlayCountResult,
  EnrichedWishlistItem,
  LocalWantItem,
  ReleaseVersion,
  WishlistPriceRefreshStatus,
  WishlistSettings,
  WishlistSyncStatus,
  VinylStatus,
} from '../../shared/types';
import AlbumLink from '../components/AlbumLink';
import ArtistCreditLinks from '../components/ArtistCreditLinks';
import PocketListExportDialog from '../components/PocketListExportDialog';
import { Modal } from '../components/ui';
import { Button } from '../components/ui/Button';
import { ProgressBar } from '../components/ui/ProgressBar';
import {
  AlbumCardSkeleton,
  Skeleton,
  TableRowSkeleton,
} from '../components/ui/Skeleton';
import { NewReleasesTab } from '../components/wishlist/NewReleasesTab';
import WishlistPriceAlert, {
  formatCheckedAgo,
} from '../components/wishlist/WishlistPriceAlert';
import WishlistPriorityView from '../components/wishlist/WishlistPriorityView';
import WishlistItemCard from '../components/WishlistItemCard';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { checkVinylArrivalsNow } from '../hooks/useVinylArrivals';
import { useWishlistPriorities } from '../hooks/useWishlistPriorities';
import { getApiService } from '../services/api';
import { createLogger } from '../utils/logger';
import { getHashParam } from '../utils/tabUtils';

const logger = createLogger('WishlistPage');

/** How often prices are re-read while the background check is still filling them in */
export const PRICE_POLL_MS = 60 * 1000;
/** How often prices are re-read once every pressing has been checked */
export const PRICE_IDLE_POLL_MS = 5 * 60 * 1000;
/** After setting an alert, when to re-read its record's freshly checked prices */
const ALERT_PRICE_RECHECK_MS = 30 * 1000;

/** Prefer the server's error message (axios `response.data.error`) */
function getErrorMessage(err: unknown, fallback: string): string {
  const serverError = (err as { response?: { data?: { error?: unknown } } })
    ?.response?.data?.error;
  if (typeof serverError === 'string' && serverError) return serverError;
  return err instanceof Error && err.message ? err.message : fallback;
}

type TabType =
  | 'all'
  | 'priority'
  | 'vinyl'
  | 'cd_only'
  | 'affordable'
  | 'price_alerts'
  | 'monitoring'
  | 'new_releases';
const TAB_TYPES: readonly TabType[] = [
  'all',
  'priority',
  'vinyl',
  'cd_only',
  'affordable',
  'price_alerts',
  'monitoring',
  'new_releases',
];

/** The list a link opens on (`list=`), e.g. New Releases from the bell */
const tabFromUrl = (): TabType => {
  const list = getHashParam('list');
  return TAB_TYPES.find(tab => tab === list) ?? 'all';
};

type SortOption =
  | 'date'
  | 'priority'
  | 'price'
  | 'artist'
  | 'album'
  | 'scrobbles'
  | 'store';

interface VersionsModalState {
  isOpen: boolean;
  item: EnrichedWishlistItem | null;
  versions: ReleaseVersion[];
  loading: boolean;
}

interface WishlistPageProps {
  embedded?: boolean;
}

const WishlistPage: React.FC<WishlistPageProps> = ({ embedded = false }) => {
  const { state } = useApp();
  const { authStatus } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<EnrichedWishlistItem[]>([]);
  const [localWantItems, setLocalWantItems] = useState<LocalWantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pocketListOpen, setPocketListOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<WishlistSyncStatus | null>(null);
  const [settings, setSettings] = useState<WishlistSettings | null>(null);
  const [priceRefreshStatus, setPriceRefreshStatus] =
    useState<WishlistPriceRefreshStatus | null>(null);

  // Tab and sorting state
  const [activeTab, setActiveTab] = useState<TabType>(tabFromUrl);
  // The list picked goes in the address (without a navigation), so a link
  // to another list, e.g. from the bell, always changes it
  const selectTab = (tab: TabType) => {
    setActiveTab(tab);
    const [route, query = ''] = window.location.hash
      .replace(/^#/, '')
      .split('?');
    const params = new URLSearchParams(query);
    params.set('list', tab);
    window.history.replaceState(null, '', `#${route}?${params}`);
  };

  // A link to a list while the page is open (e.g. from the bell)
  useEffect(() => {
    const onHashChange = () => {
      if (getHashParam('list')) setActiveTab(tabFromUrl());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const [sortBy, setSortBy] = useState<SortOption>('date');
  const [searchQuery, setSearchQuery] = useState('');

  // Include monitored albums toggle (Phase 2)
  const [includeMonitored, setIncludeMonitored] = useState(false);

  // Local want list vinyl check state
  const [checkingLocalVinyl, setCheckingLocalVinyl] = useState(false);
  // The Monitoring album being moved to the Discogs wishlist
  const [movingLocalId, setMovingLocalId] = useState<string | null>(null);

  // New releases count (Feature 5.5)
  const [newReleasesCount, setNewReleasesCount] = useState(0);

  // Versions modal state
  const [versionsModal, setVersionsModal] = useState<VersionsModalState>({
    isOpen: false,
    item: null,
    versions: [],
    loading: false,
  });

  // Polling for sync status
  const [isPolling, setIsPolling] = useState(false);

  // Play counts state for scrobbles sorting (Feature 8)
  const [playCounts, setPlayCounts] = useState<
    Map<string, AlbumPlayCountResult>
  >(new Map());
  const [loadingPlayCounts, setLoadingPlayCounts] = useState(false);

  // Record store order: each want's rowId → its place in the Pocket List
  const [storeOrder, setStoreOrder] = useState<Map<string, number> | null>(
    null
  );
  const [loadingStoreOrder, setLoadingStoreOrder] = useState(false);
  // How many wants, from the start of the record store order, are hip hop
  const [storeHipHop, setStoreHipHop] = useState(0);

  const api = getApiService(state.serverUrl);

  const priorities = useWishlistPriorities(state.serverUrl);
  const { reload: reloadPriorities, rankByWantId, rankByLocalId } = priorities;

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [wishlistItems, status, wishlistSettings, localItems] =
        await Promise.all([
          api.getWishlist(),
          api.getWishlistSyncStatus(),
          api.getWishlistSettings(),
          api.getLocalWantList(),
        ]);

      setItems(wishlistItems);
      setSyncStatus(status);
      setSettings(wishlistSettings);
      setLocalWantItems(localItems);

      // If a sync is already in progress, start polling
      if (status.status === 'syncing' || status.status === 'checking_vinyl') {
        setIsPolling(true);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load wishlist data'
      );
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Ranked records come and go with the wants
  useEffect(() => {
    void reloadPriorities();
  }, [items, localWantItems, reloadPriorities]);

  // Merged monitored items have negative IDs: -(index in localWantItems + 1)
  const rankOf = useCallback(
    (item: EnrichedWishlistItem): number | undefined => {
      if (item.id > 0) return rankByWantId.get(item.id);
      const local = localWantItems[-item.id - 1];
      return local ? rankByLocalId.get(local.id) : undefined;
    },
    [localWantItems, rankByLocalId, rankByWantId]
  );

  // Background price refresh progress; purely informational, so fail silently
  const loadPriceRefreshStatus = useCallback(async () => {
    try {
      setPriceRefreshStatus(await api.getWishlistPriceRefreshStatus());
    } catch (err) {
      logger.warn('Could not load price refresh status', err);
    }
  }, [api]);

  useEffect(() => {
    loadPriceRefreshStatus();
  }, [loadPriceRefreshStatus]);

  // Prices are checked in the background; re-read them without a loading
  // state so new prices and alerts show up while the page is open
  const refreshPricesQuietly = useCallback(async () => {
    try {
      const [wishlistItems, status] = await Promise.all([
        api.getWishlist(),
        api.getWishlistPriceRefreshStatus(),
      ]);
      setItems(wishlistItems);
      setPriceRefreshStatus(status);
    } catch (err) {
      logger.warn('Could not refresh wishlist prices', err);
    }
  }, [api]);

  const pricesPending = (priceRefreshStatus?.pressingsUnchecked ?? 0) > 0;
  useEffect(() => {
    const timer = setInterval(
      refreshPricesQuietly,
      pricesPending ? PRICE_POLL_MS : PRICE_IDLE_POLL_MS
    );
    return () => clearInterval(timer);
  }, [pricesPending, refreshPricesQuietly]);

  const recheckTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(
    () => () => recheckTimers.current.forEach(timer => clearTimeout(timer)),
    []
  );

  const handleSavePriceAlert = useCallback(
    async (masterId: number, maxPrice: number) => {
      try {
        const updated = await api.setWishlistPriceAlert(masterId, maxPrice);
        // Several wanted releases can share a master: copy the master-level
        // price fields onto each rather than replacing the items
        setItems(prev =>
          prev.map(item =>
            item.masterId === masterId
              ? {
                  ...item,
                  priceAlert: updated.priceAlert,
                  lowestListing: updated.lowestListing,
                  lowestVinylPrice: updated.lowestVinylPrice,
                  priceCurrency: updated.priceCurrency,
                }
              : item
          )
        );
        loadPriceRefreshStatus();
        // The server re-checks this record's pressings right after saving
        recheckTimers.current.push(
          setTimeout(refreshPricesQuietly, ALERT_PRICE_RECHECK_MS)
        );
      } catch (err) {
        showToast('error', getErrorMessage(err, 'Failed to save price alert'));
        throw err;
      }
    },
    [api, showToast, loadPriceRefreshStatus, refreshPricesQuietly]
  );

  const handleRemovePriceAlert = useCallback(
    async (masterId: number) => {
      try {
        await api.removeWishlistPriceAlert(masterId);
        setItems(prev =>
          prev.map(item =>
            item.masterId === masterId
              ? { ...item, priceAlert: undefined }
              : item
          )
        );
      } catch (err) {
        showToast(
          'error',
          getErrorMessage(err, 'Failed to remove price alert')
        );
        throw err;
      }
    },
    [api, showToast]
  );

  // Helper to create a cache key for play counts
  const getPlayCountKey = useCallback(
    (artist: string, title: string): string => {
      return `${artist.toLowerCase()}|${title.toLowerCase()}`;
    },
    []
  );

  // Albums whose play counts were already requested. Without this, an album
  // the server returns no result for stays "uncached", and every cache
  // update would request it again in an endless loop.
  const requestedPlayCounts = useRef(new Set<string>());

  // Fetch play counts when scrobbles sort is selected
  const fetchPlayCounts = useCallback(
    async (albums: AlbumIdentifier[]) => {
      if (albums.length === 0) return;

      // Filter out albums we already have cached or asked for
      const uncachedAlbums = albums.filter(album => {
        const key = getPlayCountKey(album.artist, album.title);
        return !playCounts.has(key) && !requestedPlayCounts.current.has(key);
      });

      if (uncachedAlbums.length === 0) return;
      for (const album of uncachedAlbums) {
        requestedPlayCounts.current.add(
          getPlayCountKey(album.artist, album.title)
        );
      }

      try {
        setLoadingPlayCounts(true);
        const response = await api.getAlbumPlayCounts(uncachedAlbums);

        // Update the cache with new results
        if (response.results.length > 0) {
          setPlayCounts(prev => {
            const newMap = new Map(prev);
            for (const result of response.results) {
              newMap.set(getPlayCountKey(result.artist, result.title), result);
            }
            return newMap;
          });
        }
      } catch (err) {
        // Let a later render try these again
        for (const album of uncachedAlbums) {
          requestedPlayCounts.current.delete(
            getPlayCountKey(album.artist, album.title)
          );
        }
        logger.error('Error fetching play counts', err);
      } finally {
        setLoadingPlayCounts(false);
      }
    },
    [api, playCounts, getPlayCountKey]
  );

  // Fetch play counts eagerly on load for all wishlist items, and monitored
  // albums: their saved count is from the day they were added
  useEffect(() => {
    const albums: AlbumIdentifier[] = [];

    // Add Discogs wishlist items
    for (const item of items) {
      albums.push({ artist: item.artist, title: item.title });
    }

    for (const item of localWantItems) {
      albums.push({ artist: item.artist, title: item.album });
    }

    if (albums.length > 0) {
      fetchPlayCounts(albums);
    }
  }, [items, localWantItems, fetchPlayCounts]);

  // Ask for the record store order when it's chosen, and again when the
  // wishlist changes. A reply for an older list, another sort or a page
  // that's gone is dropped; a failure is told once until it works again or
  // the sort is chosen again.
  const storeOrderFailed = useRef(false);
  useEffect(() => {
    if (sortBy !== 'store') {
      storeOrderFailed.current = false;
      return;
    }
    let live = true;
    const current = () => live;
    setLoadingStoreOrder(true);
    api
      .getWishlistStoreOrder()
      .then(({ order, hipHop }) => {
        if (!current()) return;
        storeOrderFailed.current = false;
        setStoreOrder(new Map(order.map((rowId, i) => [rowId, i])));
        setStoreHipHop(hipHop);
      })
      .catch(() => {
        if (!current()) return;
        setStoreOrder(new Map());
        setStoreHipHop(0);
        if (storeOrderFailed.current) return;
        storeOrderFailed.current = true;
        showToast(
          'error',
          "Couldn't load the record store order, so the list is sorted by artist"
        );
      })
      .finally(() => {
        if (current()) setLoadingStoreOrder(false);
      });
    return () => {
      live = false;
      setLoadingStoreOrder(false);
    };
  }, [sortBy, items, localWantItems, api, showToast]);

  // Poll for sync status when syncing
  useEffect(() => {
    if (!isPolling) return;

    const interval = setInterval(async () => {
      try {
        const status = await api.getWishlistSyncStatus();
        setSyncStatus(status);

        if (status.status === 'completed' || status.status === 'error') {
          setIsPolling(false);
          // Reload data after sync completes
          if (status.status === 'completed') {
            const wishlistItems = await api.getWishlist();
            setItems(wishlistItems);
          }
        }
      } catch (err) {
        logger.error('Error polling sync status', err);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [isPolling, api]);

  // Track if sync is starting (for immediate feedback)
  const [syncStarting, setSyncStarting] = useState(false);

  const handleSync = async (forceRefresh = false) => {
    try {
      setSyncStarting(true);
      setError(null);
      const result = await api.startWishlistSync(forceRefresh);
      setSyncStatus(result.status);
      setIsPolling(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start sync');
    } finally {
      setSyncStarting(false);
    }
  };

  // Helper to normalize artist/album for deduplication
  const normalizeForComparison = useCallback((str: string): string => {
    return str.toLowerCase().trim();
  }, []);

  // Create set of monitored album keys for deduplication and badge display
  const monitoredAlbumKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const item of localWantItems) {
      keys.add(
        `${normalizeForComparison(item.artist)}|${normalizeForComparison(item.album)}`
      );
    }
    return keys;
  }, [localWantItems, normalizeForComparison]);

  // Check if an item is also being monitored locally
  const isItemMonitored = useCallback(
    (artist: string, title: string): boolean => {
      return monitoredAlbumKeys.has(
        `${normalizeForComparison(artist)}|${normalizeForComparison(title)}`
      );
    },
    [monitoredAlbumKeys, normalizeForComparison]
  );

  // Case-insensitive artist/album match for the search box
  const matchesSearch = useCallback(
    (artist: string, album: string): boolean => {
      const query = normalizeForComparison(searchQuery);
      if (!query) return true;
      return (
        artist.toLowerCase().includes(query) ||
        album.toLowerCase().includes(query)
      );
    },
    [searchQuery, normalizeForComparison]
  );

  // Filter items based on active tab
  const filteredItems = useMemo(() => {
    // Start with Discogs wishlist items
    let filtered = [...items];
    // Pocket List rowId of each item, for the record store order
    const rowIdOf = new Map<EnrichedWishlistItem, string>(
      items.map(item => [item, `discogs-want:${item.id}`])
    );

    // If includeMonitored is ON, merge in local want items that aren't already in Discogs
    if (includeMonitored && activeTab !== 'monitoring') {
      // Create set of existing Discogs items for deduplication
      const discogsKeys = new Set<string>();
      for (const item of items) {
        discogsKeys.add(
          `${normalizeForComparison(item.artist)}|${normalizeForComparison(item.title)}`
        );
      }

      // Convert local want items to wishlist-compatible format
      for (const localItem of localWantItems) {
        const key = `${normalizeForComparison(localItem.artist)}|${normalizeForComparison(localItem.album)}`;

        // Skip if already in Discogs (Discogs item will show with "Monitored" badge)
        if (discogsKeys.has(key)) continue;

        // Convert to EnrichedWishlistItem format
        // Use negative ID to ensure uniqueness from Discogs items (which have positive IDs)
        const uniqueId = -(localWantItems.indexOf(localItem) + 1);
        const converted: EnrichedWishlistItem = {
          id: uniqueId,
          masterId: localItem.masterId || 0,
          releaseId: 0,
          artist: localItem.artist,
          title: localItem.album,
          coverImage: localItem.coverImage,
          dateAdded: new Date(localItem.addedAt).toISOString(),
          vinylStatus: localItem.vinylStatus,
          vinylVersions: [],
          notes: '',
          rating: 0,
        };
        filtered.push(converted);
        rowIdOf.set(converted, `local-want:${localItem.id}`);
      }
    }

    switch (activeTab) {
      case 'vinyl':
        filtered = filtered.filter(item => item.vinylStatus === 'has_vinyl');
        break;
      case 'cd_only':
        filtered = filtered.filter(item => item.vinylStatus === 'cd_only');
        break;
      case 'affordable':
        if (settings) {
          // Only include items with price data (excludes most monitored items)
          filtered = filtered.filter(
            item =>
              item.vinylStatus === 'has_vinyl' &&
              item.lowestVinylPrice !== undefined &&
              (settings.priceThreshold === undefined ||
                item.lowestVinylPrice <= settings.priceThreshold)
          );
        }
        break;
      case 'price_alerts':
        filtered = filtered.filter(item => item.priceAlert);
        break;
    }

    filtered = filtered.filter(item => matchesSearch(item.artist, item.title));

    // Sort items
    switch (sortBy) {
      case 'date':
        filtered.sort(
          (a, b) =>
            new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime()
        );
        break;
      case 'priority':
        // Ranked first, in order; pressings of a record and the unranked by
        // newest added
        filtered.sort(
          (a, b) =>
            (rankOf(a) ?? Infinity) - (rankOf(b) ?? Infinity) ||
            new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime()
        );
        break;
      case 'price':
        filtered.sort((a, b) => {
          const priceA = a.lowestVinylPrice ?? Infinity;
          const priceB = b.lowestVinylPrice ?? Infinity;
          return priceA - priceB;
        });
        break;
      case 'artist':
        filtered.sort((a, b) => a.artist.localeCompare(b.artist));
        break;
      case 'album':
        filtered.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case 'store': {
        // The Pocket List's filing order; records it doesn't know yet (just
        // added, or the order is still loading) last, by artist
        const placeOf = (item: EnrichedWishlistItem) =>
          storeOrder?.get(rowIdOf.get(item) ?? '') ?? Infinity;
        filtered.sort(
          (a, b) =>
            placeOf(a) - placeOf(b) ||
            a.artist.localeCompare(b.artist) ||
            a.title.localeCompare(b.title)
        );
        break;
      }
      case 'scrobbles':
        // Sort by play count (descending), with secondary sort by date added
        filtered.sort((a, b) => {
          const keyA = getPlayCountKey(a.artist, a.title);
          const keyB = getPlayCountKey(b.artist, b.title);
          const countA = playCounts.get(keyA)?.playCount ?? 0;
          const countB = playCounts.get(keyB)?.playCount ?? 0;

          // Primary: descending by play count
          if (countB !== countA) {
            return countB - countA;
          }
          // Secondary: descending by date added (stable sort)
          return (
            new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime()
          );
        });
        break;
    }

    // Price alerts tab: triggered alerts first, keeping the chosen order within
    if (activeTab === 'price_alerts') {
      filtered.sort(
        (a, b) =>
          Number(Boolean(b.priceAlert?.triggered)) -
          Number(Boolean(a.priceAlert?.triggered))
      );
    }

    return filtered;
  }, [
    items,
    localWantItems,
    activeTab,
    sortBy,
    settings,
    playCounts,
    storeOrder,
    getPlayCountKey,
    rankOf,
    includeMonitored,
    normalizeForComparison,
    matchesSearch,
  ]);

  // "Hip hop first" only when the rows on screen show it: some hip hop,
  // then the rest (a tab, the search or price alerts can change that)
  const showHipHopHint = useMemo(() => {
    if (sortBy !== 'store' || !storeOrder || storeHipHop === 0) return false;
    const onHipHopShelf: boolean[] = [];
    for (const item of filteredItems) {
      // Monitored rows carry -(index + 1) as their id
      const rowId =
        item.id > 0
          ? `discogs-want:${item.id}`
          : `local-want:${localWantItems[-item.id - 1]?.id}`;
      const place = storeOrder.get(rowId);
      if (place !== undefined) onHipHopShelf.push(place < storeHipHop);
    }
    const firstOther = onHipHopShelf.indexOf(false);
    return (
      onHipHopShelf[0] === true &&
      firstOther > 0 &&
      !onHipHopShelf.slice(firstOther).includes(true)
    );
  }, [sortBy, storeOrder, storeHipHop, filteredItems, localWantItems]);

  /** A monitored album's plays now; the saved count until they load */
  const localWantPlays = (item: LocalWantItem) =>
    playCounts.get(getPlayCountKey(item.artist, item.album))?.playCount ??
    item.playCount;

  const filteredLocalWantItems = useMemo(
    () => localWantItems.filter(item => matchesSearch(item.artist, item.album)),
    [localWantItems, matchesSearch]
  );

  // Tab counts
  const tabCounts = useMemo(() => {
    const vinylCount = items.filter(i => i.vinylStatus === 'has_vinyl').length;
    const cdCount = items.filter(i => i.vinylStatus === 'cd_only').length;
    const affordableCount = settings
      ? items.filter(
          i =>
            i.vinylStatus === 'has_vinyl' &&
            i.lowestVinylPrice !== undefined &&
            (settings.priceThreshold === undefined ||
              i.lowestVinylPrice <= settings.priceThreshold)
        ).length
      : 0;

    return {
      all: items.length,
      vinyl: vinylCount,
      cd_only: cdCount,
      affordable: affordableCount,
      monitoring: localWantItems.length,
      priceAlerts: items.filter(i => i.priceAlert).length,
      priceAlertsTriggered: items.filter(i => i.priceAlert?.triggered).length,
    };
  }, [items, settings, localWantItems]);

  // Open versions modal
  const openVersionsModal = async (item: EnrichedWishlistItem) => {
    setVersionsModal({
      isOpen: true,
      item,
      versions: item.vinylVersions || [],
      loading: item.vinylVersions.length === 0,
    });

    // Fetch versions if not already loaded
    if (item.vinylVersions.length === 0 && item.masterId) {
      try {
        const { versions } = await api.getMasterVersions(item.masterId);
        setVersionsModal(prev => ({
          ...prev,
          versions,
          loading: false,
        }));
      } catch (err) {
        logger.error('Error loading versions', err);
        setVersionsModal(prev => ({ ...prev, loading: false }));
      }
    }
  };

  const closeVersionsModal = () => {
    setVersionsModal({
      isOpen: false,
      item: null,
      versions: [],
      loading: false,
    });
  };

  // Check local want list for vinyl availability
  const handleCheckLocalVinyl = async () => {
    try {
      setCheckingLocalVinyl(true);
      const newlyAvailable = await api.checkLocalWantListForVinyl();

      // Reload local want list to get updated statuses
      const updatedItems = await api.getLocalWantList();
      setLocalWantItems(updatedItems);

      // The cards show it; a first vinyl also goes to the bell, as a found
      // pressing (so it isn't announced twice)
      for (const item of newlyAvailable) {
        showToast('success', `Vinyl found for ${item.album}`);
      }
      checkVinylArrivalsNow();

      if (newlyAvailable.length > 0) {
        setError(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to check vinyl availability'
      );
    } finally {
      setCheckingLocalVinyl(false);
    }
  };

  // Monitoring album with vinyl -> Discogs wishlist, which then tracks it
  const handleMoveToDiscogs = async (item: LocalWantItem) => {
    setMovingLocalId(item.id);
    try {
      const { alreadyOnWishlist } = await api.moveMonitoredToDiscogs(item.id);
      setLocalWantItems(prev => prev.filter(local => local.id !== item.id));
      showToast(
        'success',
        alreadyOnWishlist
          ? `${item.album} was already on your Discogs wishlist, so it is no longer monitored`
          : `${item.album} is on your Discogs wishlist`
      );
      setItems(await api.getWishlist());
    } catch (err) {
      showToast(
        'error',
        getErrorMessage(err, 'Could not add it to your Discogs wishlist')
      );
    } finally {
      setMovingLocalId(null);
    }
  };

  // Remove item from local want list
  const handleRemoveFromLocalWant = async (id: string) => {
    try {
      await api.removeFromLocalWantList(id);
      setLocalWantItems(prev => prev.filter(item => item.id !== id));
    } catch (err) {
      logger.error('Error removing from local want list', err);
    }
  };

  // Open Discogs marketplace
  const openDiscogsMarketplace = (item: EnrichedWishlistItem) => {
    const url = `https://www.discogs.com/sell/list?master_id=${item.masterId}&format=Vinyl`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // Format date
  const formatDate = (dateStr: string): string => {
    const date = new Date(dateStr);
    return date.toLocaleDateString();
  };

  // Format price
  const formatPrice = (
    price: number | undefined,
    currency: string | undefined
  ): string => {
    if (price === undefined) return 'N/A';
    const currencySymbol =
      currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'GBP'
            ? '£'
            : currency || '$';
    return `${currencySymbol}${price.toFixed(2)}`;
  };

  // Get vinyl status badge
  const getStatusBadge = (status: VinylStatus) => {
    switch (status) {
      case 'has_vinyl':
        return (
          <span className='wishlist-badge wishlist-badge-vinyl'>Vinyl</span>
        );
      case 'cd_only':
        return (
          <span className='wishlist-badge wishlist-badge-cd'>CD Only</span>
        );
      case 'checking':
        return (
          <span className='wishlist-badge wishlist-badge-checking'>
            Checking...
          </span>
        );
      case 'unknown':
      default:
        return (
          <span className='wishlist-badge wishlist-badge-unknown'>Unknown</span>
        );
    }
  };

  if (!authStatus.discogs.authenticated && !embedded) {
    return (
      <div className='page'>
        <div className='page-header'>
          <h2>Wishlist</h2>
        </div>
        <div className='card'>
          <p className='text-secondary'>
            Please connect to Discogs to view your wishlist.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? 'wishlist-embedded' : 'page'}>
      {!embedded && (
        <div className='page-header'>
          <h2>Wishlist</h2>
          <div className='page-header-actions'>
            <Button
              onClick={() => handleSync(false)}
              disabled={
                syncStarting ||
                syncStatus?.status === 'syncing' ||
                syncStatus?.status === 'checking_vinyl'
              }
            >
              {syncStarting
                ? 'Starting...'
                : syncStatus?.status === 'syncing' ||
                    syncStatus?.status === 'checking_vinyl'
                  ? 'Syncing...'
                  : 'Sync Wishlist'}
            </Button>
            <Button
              variant='secondary'
              onClick={() => handleSync(true)}
              disabled={
                syncStarting ||
                syncStatus?.status === 'syncing' ||
                syncStatus?.status === 'checking_vinyl'
              }
              title='Re-check vinyl availability for all items (slower, makes more API calls)'
            >
              Refresh All
            </Button>
            <Button
              variant='secondary'
              className='pocket-list-button'
              onClick={() => setPocketListOpen(true)}
              iconLeft={<FileDown size={16} aria-hidden='true' />}
              title='Download an offline PDF checklist of your wishlist'
            >
              Pocket List
            </Button>
          </div>
        </div>
      )}
      {embedded && (
        <div className='wishlist-actions'>
          <Button
            onClick={() => handleSync(false)}
            disabled={
              syncStarting ||
              syncStatus?.status === 'syncing' ||
              syncStatus?.status === 'checking_vinyl'
            }
          >
            {syncStarting
              ? 'Starting...'
              : syncStatus?.status === 'syncing' ||
                  syncStatus?.status === 'checking_vinyl'
                ? 'Syncing...'
                : 'Sync Wishlist'}
          </Button>
          <Button
            variant='secondary'
            onClick={() => handleSync(true)}
            disabled={
              syncStarting ||
              syncStatus?.status === 'syncing' ||
              syncStatus?.status === 'checking_vinyl'
            }
            title='Re-check vinyl availability for all items (slower, makes more API calls)'
          >
            Refresh All
          </Button>
          <Button
            variant='secondary'
            className='pocket-list-button'
            onClick={() => setPocketListOpen(true)}
            iconLeft={<FileDown size={16} aria-hidden='true' />}
            title='Download an offline PDF checklist of your wishlist'
          >
            Pocket List
          </Button>
        </div>
      )}

      {/* Sync Status Bar */}
      {(syncStarting ||
        syncStatus?.status === 'syncing' ||
        syncStatus?.status === 'checking_vinyl') && (
        <div className='sync-status-bar'>
          <div className='sync-status-info'>
            <span className='sync-status-text'>
              {syncStarting
                ? 'Starting sync...'
                : syncStatus?.status === 'syncing'
                  ? 'Syncing wishlist...'
                  : 'Checking vinyl availability...'}
            </span>
            {syncStatus?.currentItem && (
              <span className='sync-status-current'>
                {syncStatus.currentItem}
              </span>
            )}
          </div>
          {!syncStarting && syncStatus && (
            <>
              <ProgressBar
                value={syncStatus.progress}
                size='small'
                showLabel
                animated
              />
            </>
          )}
          {syncStarting && (
            <Skeleton
              variant='circular'
              width={20}
              height={20}
              animation='pulse'
            />
          )}
        </div>
      )}

      {/* Last Sync Info */}
      {syncStatus?.lastSyncTimestamp && syncStatus.status !== 'syncing' && (
        <div className='wishlist-sync-info'>
          Last synced: {new Date(syncStatus.lastSyncTimestamp).toLocaleString()}
          {' • '}
          {items.length} items{' • '}
          {tabCounts.vinyl} with vinyl
        </div>
      )}

      {priceRefreshStatus &&
        (priceRefreshStatus.pressingsUnchecked > 0 ||
          priceRefreshStatus.lastCheckedAt !== undefined) && (
          <div className='wishlist-price-refresh-status'>
            {priceRefreshStatus.pressingsUnchecked > 0 ? (
              <span>
                Checking prices in the background:{' '}
                {(
                  priceRefreshStatus.pressingsTotal -
                  priceRefreshStatus.pressingsUnchecked
                ).toLocaleString()}{' '}
                of {priceRefreshStatus.pressingsTotal.toLocaleString()}{' '}
                pressings checked
              </span>
            ) : (
              <span>
                Prices of {priceRefreshStatus.pressingsTotal.toLocaleString()}{' '}
                pressings are rechecked every 12 hours (every 6 for records with
                an alert)
              </span>
            )}
            {priceRefreshStatus.lastCheckedAt !== undefined && (
              <span>
                {' '}
                · last check{' '}
                {formatCheckedAgo(priceRefreshStatus.lastCheckedAt)}
              </span>
            )}
          </div>
        )}

      {error && <div className='error-message'>{error}</div>}

      {/* Tabs */}
      <div className='tabs'>
        {(
          [
            'all',
            'priority',
            'vinyl',
            'cd_only',
            'affordable',
            'price_alerts',
            'monitoring',
            'new_releases',
          ] as TabType[]
        ).map(tab => (
          <button
            key={tab}
            className={`tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => selectTab(tab)}
          >
            {tab === 'all' && `All (${tabCounts.all})`}
            {tab === 'priority' &&
              (priorities.snapshot.ranked.length > 0
                ? `Priority (${priorities.snapshot.ranked.length})`
                : 'Priority')}
            {tab === 'vinyl' && `Has Vinyl (${tabCounts.vinyl})`}
            {tab === 'cd_only' && `CD Only (${tabCounts.cd_only})`}
            {tab === 'affordable' && `Affordable (${tabCounts.affordable})`}
            {tab === 'price_alerts' &&
              (tabCounts.priceAlertsTriggered > 0
                ? `Price alerts (${tabCounts.priceAlertsTriggered})`
                : 'Price alerts')}
            {tab === 'monitoring' && `Monitoring (${tabCounts.monitoring})`}
            {tab === 'new_releases' && (
              <>
                New Releases
                {newReleasesCount > 0 && (
                  <span className='tab-badge'>{newReleasesCount}</span>
                )}
              </>
            )}
          </button>
        ))}
      </div>

      {/* Search - applies to all tabs except New Releases */}
      {activeTab !== 'new_releases' && (
        <div className='wishlist-search search-input-wrapper'>
          <Search
            size={16}
            className='wishlist-search-icon'
            aria-hidden='true'
          />
          <input
            type='search'
            className='search-input wishlist-search-input'
            placeholder='Search artist or album...'
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            aria-label='Search wishlist'
          />
          {searchQuery && (
            <button
              type='button'
              className='wishlist-search-clear'
              onClick={() => setSearchQuery('')}
              aria-label='Clear search'
            >
              <X size={16} aria-hidden='true' />
            </button>
          )}
        </div>
      )}

      {/* Sort Options - hide for Priority, Monitoring and New Releases tabs */}
      {activeTab !== 'priority' &&
        activeTab !== 'monitoring' &&
        activeTab !== 'new_releases' && (
          <div className='wishlist-sort'>
            <label>Sort by:</label>
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              className='form-select'
            >
              <option value='date'>Date Added</option>
              <option value='priority'>Priority</option>
              <option value='scrobbles'>Scrobbles (Most Played)</option>
              <option value='price'>Price (Low to High)</option>
              <option value='artist'>Artist</option>
              <option value='album'>Album</option>
              <option value='store'>Record Store Order</option>
            </select>
            {sortBy === 'store' && loadingStoreOrder && (
              <span className='wishlist-sort-loading'>
                Loading record store order...
              </span>
            )}
            {!loadingStoreOrder && showHipHopHint && (
              <span className='wishlist-sort-hint'>
                Hip hop first, then everything else, each A–Z
              </span>
            )}
            {sortBy === 'scrobbles' && loadingPlayCounts && (
              <span className='wishlist-sort-loading'>
                Loading play counts...
              </span>
            )}

            {/* Include Monitored toggle (Phase 2) */}
            {localWantItems.length > 0 && (
              <label className='wishlist-toggle'>
                <input
                  type='checkbox'
                  checked={includeMonitored}
                  onChange={e => setIncludeMonitored(e.target.checked)}
                />
                <span>Include monitored ({localWantItems.length})</span>
              </label>
            )}
          </div>
        )}

      {/* New Releases Tab (Feature 5.5) */}
      {activeTab === 'new_releases' ? (
        <NewReleasesTab onCountChange={setNewReleasesCount} />
      ) : activeTab === 'priority' ? (
        <WishlistPriorityView
          priorities={priorities}
          serverUrl={state.serverUrl}
          currency={settings?.currency ?? 'USD'}
          searchQuery={searchQuery}
          matchesSearch={matchesSearch}
        />
      ) : /* Monitoring Tab - Monitored Albums */
      activeTab === 'monitoring' ? (
        <>
          <div className='monitoring-actions'>
            <Button
              onClick={handleCheckLocalVinyl}
              disabled={checkingLocalVinyl || localWantItems.length === 0}
            >
              {checkingLocalVinyl ? 'Checking...' : 'Check for Vinyl'}
            </Button>
            <span className='monitoring-info'>
              Albums added from Discovery page. Click "Check for Vinyl" to see
              if any are now available on vinyl.
            </span>
          </div>
          {checkingLocalVinyl && (
            <div className='monitoring-check-progress'>
              <span className='monitoring-check-text'>
                Checking vinyl availability...
              </span>
              <ProgressBar value={0} indeterminate size='small' animated />
            </div>
          )}
          {loading ? (
            <AlbumCardSkeleton count={4} />
          ) : localWantItems.length === 0 ? (
            <div className='empty-state'>
              <p>
                No albums being monitored. Use Discovery to find albums to
                monitor for vinyl availability.
              </p>
            </div>
          ) : filteredLocalWantItems.length === 0 ? (
            <div className='empty-state'>
              <p>No monitored albums match your search.</p>
            </div>
          ) : (
            <div className='wishlist-grid'>
              {filteredLocalWantItems.map(item => (
                <div
                  key={item.id}
                  className={`wishlist-card ${item.vinylStatus === 'has_vinyl' ? 'wishlist-card-highlight' : ''}`}
                >
                  <div className='wishlist-card-image'>
                    {item.coverImage ? (
                      <img src={item.coverImage} alt={item.album} />
                    ) : (
                      <div className='wishlist-card-placeholder'>No Image</div>
                    )}
                    {getStatusBadge(item.vinylStatus)}
                    {rankByLocalId.has(item.id) && (
                      <span className='wishlist-rank-badge'>
                        #{rankByLocalId.get(item.id)}
                      </span>
                    )}
                  </div>
                  <div className='wishlist-card-content'>
                    <h4 className='wishlist-card-title'>
                      <AlbumLink artist={item.artist} album={item.album} />
                    </h4>
                    <p className='wishlist-card-artist'>
                      <ArtistCreditLinks credit={item.artist} />
                    </p>
                    <div className='wishlist-card-meta'>
                      <span className='wishlist-card-date'>
                        Added: {new Date(item.addedAt).toLocaleDateString()}
                      </span>
                      {localWantPlays(item) > 0 && (
                        <span className='wishlist-card-plays'>
                          {localWantPlays(item)}{' '}
                          {localWantPlays(item) === 1 ? 'play' : 'plays'}
                        </span>
                      )}
                    </div>
                    {item.lastChecked && (
                      <div className='wishlist-card-checked'>
                        Last checked:{' '}
                        {new Date(item.lastChecked).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                  <div className='wishlist-card-actions'>
                    {item.vinylStatus === 'has_vinyl' && item.masterId && (
                      <Button
                        size='small'
                        onClick={() => {
                          const url = `https://www.discogs.com/sell/list?master_id=${item.masterId}&format=Vinyl`;
                          window.open(url, '_blank', 'noopener,noreferrer');
                        }}
                        title='Browse vinyl on Discogs Marketplace'
                      >
                        Shop
                      </Button>
                    )}
                    {item.vinylStatus === 'has_vinyl' && item.masterId && (
                      <Button
                        size='small'
                        onClick={() => handleMoveToDiscogs(item)}
                        disabled={movingLocalId === item.id}
                        title='Add the newest vinyl pressing to your Discogs wishlist and stop monitoring'
                      >
                        Add to Discogs wishlist
                      </Button>
                    )}
                    <Button
                      variant='danger'
                      size='small'
                      onClick={() => handleRemoveFromLocalWant(item.id)}
                      title='Stop monitoring this album'
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Regular Wishlist Items */
        <>
          {loading ? (
            <AlbumCardSkeleton count={6} />
          ) : activeTab === 'price_alerts' && tabCounts.priceAlerts === 0 ? (
            <div className='empty-state'>
              <p>
                No price alerts yet. On any record in the All tab, enter the
                most you would pay in the &quot;Alert at…&quot; box and choose
                Set alert. You will be notified when any vinyl pressing is
                listed at or below that price.
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className='empty-state'>
              <p>
                {items.length === 0
                  ? 'Your wishlist is empty. Sync to load items from Discogs.'
                  : searchQuery.trim()
                    ? 'No items match your search.'
                    : 'No items match the current filter.'}
              </p>
            </div>
          ) : (
            <div className='wishlist-grid'>
              {filteredItems.map(item => (
                <WishlistItemCard
                  key={item.id}
                  item={item}
                  isMonitored={isItemMonitored(item.artist, item.title)}
                  getStatusBadge={getStatusBadge}
                  formatDate={formatDate}
                  formatPrice={formatPrice}
                  playCount={playCounts.get(
                    getPlayCountKey(item.artist, item.title)
                  )}
                  onOpenVersions={openVersionsModal}
                  onOpenMarketplace={openDiscogsMarketplace}
                  rank={rankOf(item)}
                  className={
                    item.priceAlert?.triggered
                      ? 'wishlist-card-price-triggered'
                      : undefined
                  }
                  footer={
                    // Discogs wantlist records only (merged monitored items have negative IDs)
                    item.id > 0 && item.masterId > 0 ? (
                      <WishlistPriceAlert
                        item={item}
                        currency={settings?.currency ?? 'USD'}
                        onSave={handleSavePriceAlert}
                        onRemove={handleRemovePriceAlert}
                      />
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Versions Modal */}
      {versionsModal.item && (
        <Modal
          isOpen={versionsModal.isOpen}
          onClose={closeVersionsModal}
          title={`${versionsModal.item.artist} - ${versionsModal.item.title}`}
          size='large'
          loading={versionsModal.loading}
        >
          {versionsModal.loading ? (
            <table className='versions-table'>
              <tbody>
                <TableRowSkeleton count={5} columns={4} />
              </tbody>
            </table>
          ) : versionsModal.versions.length === 0 ? (
            <p className='text-secondary'>No versions found.</p>
          ) : (
            <div className='versions-table-wrapper'>
              <table className='versions-table'>
                <thead>
                  <tr>
                    <th>Format</th>
                    <th>Label</th>
                    <th>Country</th>
                    <th>Year</th>
                    <th>Vinyl</th>
                    <th>Price</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {versionsModal.versions.map(version => (
                    <tr
                      key={version.releaseId}
                      className={version.hasVinyl ? 'version-vinyl' : ''}
                    >
                      <td>{version.format.join(', ')}</td>
                      <td>{version.label}</td>
                      <td>{version.country}</td>
                      <td>{version.year || 'N/A'}</td>
                      <td>
                        {version.hasVinyl ? (
                          <span className='version-vinyl-yes'>Yes</span>
                        ) : (
                          <span className='version-vinyl-no'>No</span>
                        )}
                      </td>
                      <td>
                        {version.marketplaceStats?.lowestPrice
                          ? formatPrice(
                              version.marketplaceStats.lowestPrice,
                              version.marketplaceStats.currency
                            )
                          : 'N/A'}
                      </td>
                      <td>
                        <Button
                          variant='secondary'
                          size='small'
                          onClick={() =>
                            window.open(
                              `https://www.discogs.com/release/${version.releaseId}`,
                              '_blank'
                            )
                          }
                        >
                          View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      <PocketListExportDialog
        isOpen={pocketListOpen}
        onClose={() => setPocketListOpen(false)}
        initialList='wishlist'
      />
    </div>
  );
};

export default WishlistPage;
