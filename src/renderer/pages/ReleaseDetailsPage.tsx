import {
  AlertTriangle,
  BarChart3,
  Check,
  ExternalLink,
  Package,
  Play,
  Split,
  XCircle,
} from 'lucide-react';
import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import './ReleaseDetailsPage.page.css';

import {
  ListenedTrack,
  DiscogsRelease,
  DiscardReason,
  AddDiscardPileItemRequest,
  MarketplaceStats,
  Track,
} from '../../shared/types';
import {
  isTracklistHeading,
  trackSeconds,
  tracksToScrobble,
} from '../../shared/utils/tracklist';
import { trackMatchKey } from '../../shared/utils/trackNormalization';
import AlbumScrobbleHistory from '../components/AlbumScrobbleHistory';
import ArtistLink from '../components/ArtistLink';
import AddToCrateMenu from '../components/crates/AddToCrateMenu';
import LabelLink from '../components/LabelLink';
import ListenedTracks from '../components/ListenedTracks';
import ReleaseDataAge from '../components/ReleaseDataAge';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { ProgressBar } from '../components/ui/ProgressBar';
import { ReleaseDetailsSkeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useHistorySynced } from '../hooks/useHistorySynced';
import { navigate, ROUTES } from '../routes';
import { getApiService } from '../services/api';
import {
  artistsOfCredit,
  listOfArtists,
  useCreditLinks,
  useSplitCredit,
} from '../utils/artistCredits';
import { formatLocalTimeClean, formatRelativeTime } from '../utils/dateUtils';
import { backLink, openAlbum, recordPage } from '../utils/detailLinks';
import { createLogger } from '../utils/logger';
import { playAlbumOnSpotify, playTrackOnSpotify } from '../utils/spotifyUtils';
import { getHashParam } from '../utils/tabUtils';

const logger = createLogger('ReleaseDetailsPage');

interface TrackScrobbleStats {
  count: number;
  lastPlayed: number | null;
}

interface AlbumHistoryData {
  found: boolean;
  artist: string;
  album: string;
  lastPlayed: number | null;
  playCount: number;
  plays: Array<{ timestamp: number; track?: string }>;
  /** Plays per track over all plays, keyed by trackMatchKey */
  trackStats?: Record<string, { count: number; lastPlayed: number }>;
  /** trackMatchKey of a mapped track name -> key of the track it counts as */
  trackAliases?: Record<string, string>;
  /** The record's first and most recent track, as they count */
  firstTrack?: ListenedTrack;
  lastTrack?: ListenedTrack;
}

/**
 * Vinyl side of a track position: "A1", "A1a" or a bare "C" (a one-track
 * side) give the letter. Positions like "CD-01" for a bundled CD are not
 * sides, so they don't get pulled into side C.
 */
const vinylSideOf = (position: string): string | null => {
  // "AI.1" (side A, part I) counts too
  const match = position.trim().match(/^([A-Z])(?:\d|[IVX]+\.|$)/);
  return match ? match[1] : null;
};

/** Indices of a release's real tracks, without section headings */
const trackIndices = (release: DiscogsRelease | null): number[] =>
  release?.tracklist
    ?.map((track, index) => ({ track, index }))
    .filter(({ track }) => !isTracklistHeading(track))
    .map(({ index }) => index) ?? [];

/** localStorage key of a release's split tracks (convenience only) */
const splitTracksKey = (releaseId: number) =>
  `listenography.splitTracks.${releaseId}`;

function readSplitTracks(releaseId: number): Set<number> {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(splitTracksKey(releaseId)) ?? '[]'
    );
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((n): n is number => Number.isInteger(n))
        : []
    );
  } catch {
    return new Set();
  }
}

function writeSplitTracks(releaseId: number, split: Set<number>): void {
  try {
    if (split.size === 0) localStorage.removeItem(splitTracksKey(releaseId));
    else
      localStorage.setItem(
        splitTracksKey(releaseId),
        JSON.stringify(Array.from(split))
      );
  } catch {
    // Storage unavailable: the choice just isn't remembered
  }
}

const ReleaseDetailsPage: React.FC = () => {
  const { authStatus } = useAuth();
  const { state } = useApp();
  // Back to the page this record was opened from (e.g. the exact album),
  // else to the collection
  const [back, setBack] = useState(() => backLink(ROUTES.COLLECTION));
  useEffect(() => {
    const onHashChange = () => {
      if (!window.location.hash.startsWith(`#${ROUTES.RELEASE_DETAILS}`))
        return;
      setBack(current => {
        const next = backLink(ROUTES.COLLECTION);
        return current.target === next.target ? current : next;
      });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const backLabel = back.label;
  const handleBackClick = () => navigate(back.target);
  const [release, setRelease] = useState<DiscogsRelease | null>(null);
  const [loading, setLoading] = useState(true);
  const [scrobbling, setScrobbling] = useState(false);
  // Getting the record from Discogs again
  const [refreshing, setRefreshing] = useState(false);
  const [selectedTracks, setSelectedTracks] = useState<Set<number>>(new Set());
  // Tracks with parts to scrobble as their parts, remembered per release
  const [splitTracks, setSplitTracks] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string>('');
  const [scrobbleResult, setScrobbleResult] = useState<{
    success: number;
    failed: number;
    ignored: number;
    errors: string[];
  } | null>(null);
  const [connectionTest, setConnectionTest] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [sessionKey, setSessionKey] = useState<string>('');
  const [startTime, setStartTime] = useState<string>('');
  // Whether startTime came from Auto Timing (not typed or nudged)
  const [autoTimed, setAutoTimed] = useState(false);
  const [scrobbleProgress, setScrobbleProgress] = useState<{
    current: number;
    total: number;
    success: number;
    failed: number;
    ignored: number;
  } | null>(null);
  const [artistMapping, setArtistMapping] = useState<{
    lastfmName: string;
    hasMapping: boolean;
    isOriginal: boolean;
  } | null>(null);
  // The artists a credit of several artists counts for, when it's split
  // Split here before the new splits load (a split made elsewhere loads)
  const [justSplit, setJustSplit] = useState<string[] | null>(null);
  const splitCredit = useSplitCredit(release?.artist) ?? justSplit;
  // The "by" links: another name shows as credited, opening the artist's page
  const creditLinks =
    useCreditLinks(release?.artist) ??
    justSplit?.map(name => ({ label: name, artist: name })) ??
    null;
  const [showDisambiguationWarning, setShowDisambiguationWarning] =
    useState(false);
  const [disambiguationArtists, setDisambiguationArtists] = useState<string[]>(
    []
  );

  // Discard pile state
  const [discardModalOpen, setDiscardModalOpen] = useState(false);
  const [discardReason, setDiscardReason] = useState<DiscardReason>('selling');
  const [discardReasonNote, setDiscardReasonNote] = useState('');
  const [discardEstimatedValue, setDiscardEstimatedValue] = useState('');
  const [discardNotes, setDiscardNotes] = useState('');
  const [addingToDiscard, setAddingToDiscard] = useState(false);
  const [discardSuccess, setDiscardSuccess] = useState<string | null>(null);
  const [isInDiscardPile, setIsInDiscardPile] = useState(false);
  const [marketplaceStats, setMarketplaceStats] =
    useState<MarketplaceStats | null>(null);
  const [loadingMarketplaceStats, setLoadingMarketplaceStats] = useState(false);
  const [collectionItemId, setCollectionItemId] = useState<number | null>(null);

  // Track scrobble stats state
  const [albumHistory, setAlbumHistory] = useState<AlbumHistoryData | null>(
    null
  );

  const api = getApiService(state.serverUrl);

  // Pattern to detect Discogs disambiguation suffix like (2), (11), etc.
  const DISAMBIGUATION_PATTERN = /\s*\(\d+\)\s*$/;

  // Id of the release on screen, to tell a new ?id= from the current one
  const loadedIdRef = useRef<number | null>(null);
  // The release last asked for, so a late ownership answer for another is ignored
  const requestedIdRef = useRef<number | null>(null);

  // Load release details on mount - the key prop from MainContent ensures
  // this component remounts when navigating to a different release
  useEffect(() => {
    // Small delay to ensure localStorage is fully written before reading
    // This handles potential race conditions during rapid navigation
    const timeoutId = setTimeout(() => {
      loadReleaseDetails();
    }, 0);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The route name stays the same when only the id changes
  // (#release-details?id=1 → ?id=2), so nothing remounts: reload here
  useEffect(() => {
    const onHashChange = () => {
      if (!window.location.hash.startsWith(`#${ROUTES.RELEASE_DETAILS}`))
        return;
      const urlId = parseInt(getHashParam('id') ?? '', 10);
      if (Number.isFinite(urlId) && urlId !== loadedIdRef.current) {
        loadReleaseDetails();
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (release?.artist) {
      loadArtistMapping(release.artist);
      setJustSplit(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release?.artist]);

  // Load album history function (must be defined before useEffect that uses it)
  // Only the latest request's answer is shown, so a slow answer for the
  // record opened before can't replace this one's
  const albumHistoryRequest = useRef(0);
  const loadAlbumHistory = useCallback(
    async (artist: string, album: string) => {
      const request = ++albumHistoryRequest.current;
      try {
        const data = await api.getAlbumHistory(artist, album);
        if (request === albumHistoryRequest.current) setAlbumHistory(data);
      } catch (err) {
        logger.warn('Failed to load album history for track stats', err);
        if (request === albumHistoryRequest.current) setAlbumHistory(null);
      }
    },
    [api]
  );

  // Fetch album history when release is loaded (another record's is cleared)
  useEffect(() => {
    setAlbumHistory(null);
    if (release?.artist && release?.title) {
      loadAlbumHistory(release.artist, release.title);
    }
  }, [release?.artist, release?.title, loadAlbumHistory]);

  // Reload per-track play counts when a history sync finishes, e.g. the
  // automatic one a few seconds after scrobbling from this page
  useHistorySynced(() => {
    if (release?.artist && release?.title) {
      loadAlbumHistory(release.artist, release.title);
    }
  });

  // Per-track scrobble stats from album history, keyed by trackMatchKey:
  // the server's counts over every play, else counted from the plays list
  const trackScrobbleStats = useMemo((): Map<string, TrackScrobbleStats> => {
    const stats = new Map<string, TrackScrobbleStats>();
    if (albumHistory?.trackStats) {
      for (const [key, stat] of Object.entries(albumHistory.trackStats)) {
        stats.set(key, { count: stat.count, lastPlayed: stat.lastPlayed });
      }
      return stats;
    }

    for (const play of albumHistory?.plays ?? []) {
      if (!play.track) continue;
      const key = trackMatchKey(play.track);
      const existing = stats.get(key);
      if (existing) {
        existing.count++;
        // Keep the most recent play timestamp
        if (play.timestamp > (existing.lastPlayed || 0)) {
          existing.lastPlayed = play.timestamp;
        }
      } else {
        stats.set(key, { count: 1, lastPlayed: play.timestamp });
      }
    }
    return stats;
  }, [albumHistory?.trackStats, albumHistory?.plays]);

  // Helper to get scrobble stats for a tracklist title. A title that a
  // track mapping counts as another track (e.g. a typo) uses that track.
  const getTrackStats = (trackTitle: string): TrackScrobbleStats | null => {
    const key = trackMatchKey(trackTitle);
    // Own keys only: a track called "Constructor" must not find Object's
    const aliases = albumHistory?.trackAliases;
    const aliased =
      aliases && Object.prototype.hasOwnProperty.call(aliases, key)
        ? aliases[key]
        : key;
    return trackScrobbleStats.get(aliased) || null;
  };

  // Stats for a tracklist row: a track with parts also counts plays of its
  // parts (e.g. scrobbled from a service that lists them separately)
  const getRowStats = (track: Track): TrackScrobbleStats | null => {
    const titles = [track.title, ...(track.subTracks ?? []).map(p => p.title)];
    const seen = new Set<TrackScrobbleStats>();
    let combined: TrackScrobbleStats | null = null;
    for (const title of titles) {
      const stats = getTrackStats(title);
      if (!stats || seen.has(stats)) continue;
      seen.add(stats);
      combined = combined
        ? {
            count: combined.count + stats.count,
            lastPlayed:
              Math.max(combined.lastPlayed ?? 0, stats.lastPlayed ?? 0) || null,
          }
        : stats;
    }
    return combined;
  };

  // Scrobbles the selection makes: a split track counts once per part
  const scrobbleCount = release
    ? tracksToScrobble(release.tracklist, selectedTracks, splitTracks).length
    : 0;

  const toggleSplit = (index: number) => {
    if (!release) return;
    const next = new Set(splitTracks);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setSplitTracks(next);
    writeSplitTracks(release.id, next);
  };

  const loadReleaseDetails = async () => {
    try {
      setLoading(true);
      setError('');

      // Get release from localStorage (set by AlbumCard)
      const releaseData = localStorage.getItem('selectedRelease');
      const storedCollectionItemId = localStorage.getItem(
        'selectedCollectionItemId'
      );
      logger.info('loadReleaseDetails called');
      logger.info(
        `releaseData from localStorage: ${releaseData ? 'exists' : 'null'}`
      );

      // An id in the URL (#release-details?id=123) wins over the stored
      // selection, which may belong to the previously viewed release
      const urlId = parseInt(getHashParam('id') ?? '', 10);
      const storedInfo = releaseData ? JSON.parse(releaseData) : null;
      const releaseInfo =
        Number.isFinite(urlId) && storedInfo?.id !== urlId
          ? { id: urlId }
          : storedInfo;

      if (!releaseInfo) {
        setError('No release data found. Please go back and select an album.');
        return;
      }
      logger.info('Parsed releaseInfo', {
        id: releaseInfo.id,
        title: releaseInfo.title,
        artist: releaseInfo.artist,
      });

      // Store collection item ID if available. Navigation paths that don't set
      // it leave the previous release's ID behind, so only accept an ID that
      // belongs to this release (CollectionItem.id is the Discogs release id).
      const parsedCollectionItemId = storedCollectionItemId
        ? parseInt(storedCollectionItemId, 10)
        : NaN;
      setCollectionItemId(
        parsedCollectionItemId === releaseInfo.id
          ? parsedCollectionItemId
          : null
      );
      // The stored id is only a hint (a record opened from its URL has
      // none): the server knows whether this exact release is owned
      const askedFor: number = releaseInfo.id;
      requestedIdRef.current = askedFor;
      Promise.resolve()
        .then(() => api.isReleaseOwned(askedFor))
        .then(owned => {
          if (typeof owned !== 'boolean') return;
          if (requestedIdRef.current !== askedFor) return;
          setCollectionItemId(owned ? askedFor : null);
        })
        .catch(err => logger.warn('Failed to check ownership', err));

      // Fetch full release details from API
      const fullRelease = await api.getReleaseDetails(releaseInfo.id);
      logger.info('API returned fullRelease', {
        id: fullRelease.id,
        title: fullRelease.title,
      });
      setRelease(fullRelease);
      loadedIdRef.current = fullRelease.id;
      // Keep the stored selection in step with what is shown, so pages that
      // come back here (artist and track links) reopen this release
      if (storedInfo?.id !== fullRelease.id) {
        localStorage.setItem('selectedRelease', JSON.stringify(fullRelease));
      }

      // Fetch marketplace stats in background
      setLoadingMarketplaceStats(true);
      api
        .getMarketplaceStats(fullRelease.id)
        .then(stats => setMarketplaceStats(stats))
        .catch(err => logger.warn('Failed to fetch marketplace stats', err))
        .finally(() => setLoadingMarketplaceStats(false));

      // Select all actual tracks by default (filter out section headers)
      setSelectedTracks(new Set(trackIndices(fullRelease)));
      setSplitTracks(readSplitTracks(fullRelease.id));

      // Check if this release is in the discard pile (it holds owned records
      // only, by release id, so no ownership hint is needed)
      setIsInDiscardPile(false);
      try {
        const discardPileIds = await api.getDiscardPileCollectionIds();
        if (requestedIdRef.current === releaseInfo.id) {
          setIsInDiscardPile(
            Array.isArray(discardPileIds) &&
              discardPileIds.includes(releaseInfo.id)
          );
        }
      } catch (err) {
        logger.warn('Failed to check discard pile status', err);
      }
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Failed to load release details'
      );
    } finally {
      setLoading(false);
    }
  };

  /** Show details just fetched from Discogs again */
  const handleRefreshed = (fresh: DiscogsRelease, newTracklist: boolean) => {
    setRelease(fresh);
    if (!newTracklist) return;
    // Selections, splits and the automatic start time go by the old tracks
    setSelectedTracks(new Set(trackIndices(fresh)));
    setSplitTracks(new Set());
    writeSplitTracks(fresh.id, new Set());
    setShowDisambiguationWarning(false);
    if (autoTimed) {
      setStartTime('');
      setAutoTimed(false);
    }
  };

  /** Count this record for each artist of its credit */
  const handleCountForEachArtist = async () => {
    if (!release) return;
    const artists = artistsOfCredit(release.artist);
    try {
      await api.addCompoundArtistMapping(release.artist, artists);
      setJustSplit(artists);
    } catch (error) {
      logger.warn('Failed to split the credit', error);
    }
  };

  const loadArtistMapping = async (artistName: string) => {
    try {
      const mapping = await api.lookupArtistMapping(artistName);
      setArtistMapping(mapping);
    } catch (error) {
      logger.warn('Failed to load artist mapping', error);
      setArtistMapping(null);
    }
  };

  // Discard pile handlers
  const handleOpenDiscardModal = async () => {
    if (!release) return;
    setDiscardModalOpen(true);
    setDiscardReason('selling');
    setDiscardReasonNote('');
    setDiscardNotes('');

    // Auto-populate estimated value from already-fetched marketplace data
    if (marketplaceStats) {
      const autoValue =
        marketplaceStats.priceSuggestions?.veryGoodPlus?.value ??
        marketplaceStats.medianPrice ??
        marketplaceStats.lowestPrice;
      setDiscardEstimatedValue(autoValue != null ? autoValue.toFixed(2) : '');
    } else {
      setDiscardEstimatedValue('');
    }
  };

  const handleCloseDiscardModal = () => {
    setDiscardModalOpen(false);
  };

  const handleAddToDiscardPile = async () => {
    if (!release || !collectionItemId) return;

    setAddingToDiscard(true);
    try {
      const request: AddDiscardPileItemRequest = {
        collectionItemId,
        releaseId: release.id,
        masterId: release.master_id,
        artist: release.artist,
        title: release.title,
        coverImage: release.cover_image,
        format: release.format,
        year: release.year,
        reason: discardReason,
        reasonNote: discardReasonNote || undefined,
        estimatedValue: discardEstimatedValue
          ? parseFloat(discardEstimatedValue)
          : undefined,
        notes: discardNotes || undefined,
      };

      await api.addToDiscardPile(request);
      setIsInDiscardPile(true);
      setDiscardSuccess('Added to discard pile');
      setTimeout(() => setDiscardSuccess(null), 5000);
      handleCloseDiscardModal();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to add to discard pile'
      );
    } finally {
      setAddingToDiscard(false);
    }
  };

  const handleTrackToggle = (trackIndex: number) => {
    const newSelected = new Set(selectedTracks);
    if (newSelected.has(trackIndex)) {
      newSelected.delete(trackIndex);
    } else {
      newSelected.add(trackIndex);
    }
    setSelectedTracks(newSelected);
  };

  // Indices of real tracks (section headings have no position)
  const getActualTrackIndices = (): number[] => trackIndices(release);

  const handleSelectAllTracks = () => {
    const actualTrackIndices = getActualTrackIndices();

    if (selectedTracks.size === actualTrackIndices.length) {
      setSelectedTracks(new Set());
    } else {
      setSelectedTracks(new Set(actualTrackIndices));
    }
  };

  // Parse track positions to determine sides and groups
  const parseSides = () => {
    if (!release?.tracklist) return { sides: [], discs: [] };

    const sides: string[] = [];
    const discs: { [key: string]: string[] } = {};

    release.tracklist.forEach(track => {
      const side = vinylSideOf(track.position);
      if (side) {
        if (!sides.includes(side)) {
          sides.push(side);
        }

        // Group sides into discs (A&B = Disc 1, C&D = Disc 2, etc.)
        const discNumber = Math.floor((side.charCodeAt(0) - 65) / 2) + 1;
        const discKey = `Disc ${discNumber}`;
        if (!discs[discKey]) {
          discs[discKey] = [];
        }
        if (!discs[discKey].includes(side)) {
          discs[discKey].push(side);
        }
      }
    });

    // Sort sides alphabetically
    sides.sort();

    // Sort disc sides
    Object.keys(discs).forEach(disc => {
      discs[disc].sort();
    });

    return { sides, discs };
  };

  const getSideTrackIndices = (side: string): number[] => {
    if (!release?.tracklist) return [];

    return release.tracklist
      .map((track, index) => ({ track, index }))
      .filter(({ track }) => vinylSideOf(track.position) === side)
      .map(({ index }) => index);
  };

  const getDiscTrackIndices = (sides: string[]): number[] => {
    const allIndices: number[] = [];
    sides.forEach(side => {
      allIndices.push(...getSideTrackIndices(side));
    });
    return allIndices;
  };

  const handleSideToggle = (side: string) => {
    const sideIndices = getSideTrackIndices(side);
    const allSelected = sideIndices.every(index => selectedTracks.has(index));

    const newSelected = new Set(selectedTracks);

    if (allSelected) {
      // Deselect all tracks from this side
      sideIndices.forEach(index => newSelected.delete(index));
    } else {
      // Select all tracks from this side
      sideIndices.forEach(index => newSelected.add(index));
    }

    setSelectedTracks(newSelected);
  };

  const handleDiscToggle = (discSides: string[]) => {
    const discIndices = getDiscTrackIndices(discSides);
    const allSelected = discIndices.every(index => selectedTracks.has(index));

    const newSelected = new Set(selectedTracks);

    if (allSelected) {
      // Deselect all tracks from this disc
      discIndices.forEach(index => newSelected.delete(index));
    } else {
      // Select all tracks from this disc
      discIndices.forEach(index => newSelected.add(index));
    }

    setSelectedTracks(newSelected);
  };

  const isSideSelected = (side: string): boolean => {
    const sideIndices = getSideTrackIndices(side);
    return (
      sideIndices.length > 0 &&
      sideIndices.every(index => selectedTracks.has(index))
    );
  };

  const isDiscSelected = (sides: string[]): boolean => {
    const discIndices = getDiscTrackIndices(sides);
    return (
      discIndices.length > 0 &&
      discIndices.every(index => selectedTracks.has(index))
    );
  };

  // Get unique artists from selected tracks
  const getUniqueArtistsFromSelectedTracks = (): string[] => {
    if (!release || selectedTracks.size === 0) return [];

    const artists = new Set<string>();
    // The tracks actually scrobbled, so split parts' own artists count
    for (const track of tracksToScrobble(
      release.tracklist,
      selectedTracks,
      splitTracks
    )) {
      // Use track artist if available, otherwise release artist
      const artist = track.artist || release.artist;
      if (artist) {
        artists.add(artist);
      }
    }

    return Array.from(artists);
  };

  // Check for disambiguation warning before scrobbling
  const checkDisambiguationWarning = async () => {
    if (!release || selectedTracks.size === 0) return;

    // Find artists with (number) suffix
    const allArtists = getUniqueArtistsFromSelectedTracks();
    const artistsWithSuffix = allArtists.filter(artist =>
      DISAMBIGUATION_PATTERN.test(artist)
    );

    if (artistsWithSuffix.length === 0) {
      // No disambiguation needed, proceed directly
      return proceedWithScrobble();
    }

    // Check which ones already have mappings
    const unmappedArtists: string[] = [];
    for (const artist of artistsWithSuffix) {
      try {
        const mapping = await api.lookupArtistMapping(artist);
        // If no mapping exists or mapping is same as original, it's unmapped
        if (!mapping.hasMapping || mapping.lastfmName === artist) {
          unmappedArtists.push(artist);
        }
      } catch {
        // If lookup fails, assume unmapped
        unmappedArtists.push(artist);
      }
    }

    if (unmappedArtists.length === 0) {
      // All have mappings, proceed directly
      return proceedWithScrobble();
    }

    // Show warning for unmapped artists
    setDisambiguationArtists(unmappedArtists);
    setShowDisambiguationWarning(true);
  };

  // Navigate to settings with artist pre-filled for mapping
  /** The album's listening page: plays, arc, merged versions */
  const handleViewListening = () => {
    if (!release) return;
    // Back from the album comes to this record (its id in the URL)
    openAlbum(release.artist, release.title, recordPage(release.id));
  };

  const navigateToMappingWithArtist = (artist: string) => {
    setShowDisambiguationWarning(false);
    navigate(`settings?prefillArtist=${encodeURIComponent(artist)}`);
  };

  // The actual scrobble logic (called after disambiguation check passes)
  const proceedWithScrobble = async () => {
    setShowDisambiguationWarning(false);
    await handleScrobbleInternal();
  };

  const handleScrobble = async () => {
    if (!release || selectedTracks.size === 0) return;
    // Check for disambiguation warning before proceeding
    await checkDisambiguationWarning();
  };

  const handleScrobbleInternal = async () => {
    if (!release || selectedTracks.size === 0) return;

    try {
      setScrobbling(true);
      setScrobbleResult(null);
      setScrobbleProgress(null);

      // Parse start time
      let startTimestamp: number;
      if (startTime) {
        // If user provided a specific time, use it
        const date = new Date(startTime);
        startTimestamp = Math.floor(date.getTime() / 1000);
      } else {
        // Default to current time minus total duration of selected tracks
        // +1 s gap between tracks
        const totalDuration = tracksToScrobble(
          release.tracklist,
          selectedTracks,
          splitTracks
        ).reduce((total, track) => total + trackSeconds(track) + 1, 0);
        startTimestamp = Math.floor(Date.now() / 1000) - totalDuration;
      }

      // Prepare tracks for scrobbling with proper timing
      const selectedTrackIndices = Array.from(selectedTracks);
      const result = await api.prepareTracksFromRelease(
        release,
        selectedTrackIndices,
        startTimestamp,
        Array.from(splitTracks)
      );

      logger.info(
        'Prepared tracks with timing',
        result.tracks.map(t => ({
          track: t.track,
          timestamp: t.timestamp
            ? formatLocalTimeClean(t.timestamp * 1000)
            : 'No timestamp',
          duration: t.duration,
        }))
      );

      // Start scrobbling and get session ID
      // Pass collection release info for auto-mapping (handles Various Artists, etc.)
      const scrobbleResult = await api.scrobbleBatch(result.tracks, undefined, {
        releaseId: release.id,
        artist: release.artist,
        album: release.title,
      });

      // Start polling for progress
      const pollProgress = async () => {
        try {
          const progress = await api.getScrobbleProgress(
            scrobbleResult.sessionId
          );
          if (progress.progress) {
            setScrobbleProgress(progress.progress);
          }

          if (progress.status === 'completed' || progress.status === 'failed') {
            setScrobbleResult({
              success: progress.progress?.success || 0,
              failed: progress.progress?.failed || 0,
              ignored: progress.progress?.ignored || 0,
              errors: progress.error ? [progress.error] : [],
            });
            setScrobbling(false);
            setScrobbleProgress(null);
            return;
          }

          // Continue polling
          setTimeout(pollProgress, 1000);
        } catch (error) {
          logger.error('Error polling progress', error);
          setScrobbling(false);
        }
      };

      // Start polling after a short delay
      setTimeout(pollProgress, 500);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Failed to scrobble tracks'
      );
      setScrobbling(false);
    }
  };

  // Handle auto timing button - calculates timing so tracks end at current time
  const handleAutoTiming = () => {
    if (selectedTracks.size === 0) {
      setStartTime('');
      return;
    }

    // Calculate total duration of selected tracks
    // +1 s gap between tracks
    const totalDuration = tracksToScrobble(
      release?.tracklist,
      selectedTracks,
      splitTracks
    ).reduce((total, track) => total + trackSeconds(track) + 1, 0);

    // Calculate start time so that scrobbles end at current time
    const now = new Date();
    const startDate = new Date(now.getTime() - totalDuration * 1000);

    // Format for datetime-local input (YYYY-MM-DDTHH:MM)
    const year = startDate.getFullYear();
    const month = String(startDate.getMonth() + 1).padStart(2, '0');
    const day = String(startDate.getDate()).padStart(2, '0');
    const hours = String(startDate.getHours()).padStart(2, '0');
    const minutes = String(startDate.getMinutes()).padStart(2, '0');

    const formattedTime = `${year}-${month}-${day}T${hours}:${minutes}`;
    setStartTime(formattedTime);
    setAutoTimed(true);
  };

  const getLastfmProfileUrl = () => {
    if (authStatus.lastfm.username) {
      return `https://www.last.fm/user/${authStatus.lastfm.username}`;
    }
    return undefined;
  };

  const testLastfmConnection = async () => {
    try {
      const result = await api.testLastfmConnection();
      setConnectionTest({ success: true, message: result.message });
    } catch (error) {
      setConnectionTest({
        success: false,
        message:
          error instanceof Error ? error.message : 'Connection test failed',
      });
    }
  };

  const getSessionKey = async () => {
    try {
      const result = await api.getLastfmSessionKey();
      setSessionKey(result.sessionKey);
    } catch (error) {
      setSessionKey(
        `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  };

  if (loading) {
    return <ReleaseDetailsSkeleton />;
  }

  if (error) {
    return (
      <div className='card'>
        <div className='error-message'>
          {error}
          <Button
            size='small'
            className='release-details-button-margin-left'
            onClick={() => navigate('collection')}
          >
            Back to Collection
          </Button>
        </div>
      </div>
    );
  }

  if (!release) {
    return (
      <div className='card'>
        <div className='error-message'>
          No release data available
          <Button
            size='small'
            className='release-details-button-margin-left'
            onClick={() => navigate('collection')}
          >
            Back to Collection
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Disambiguation Warning Modal */}
      <Modal
        isOpen={showDisambiguationWarning}
        onClose={() => setShowDisambiguationWarning(false)}
        title='Artist Name Contains Disambiguation'
        size='small'
        footer={
          <>
            <Button
              variant='outline'
              onClick={() => setShowDisambiguationWarning(false)}
            >
              Cancel
            </Button>
            <Button
              variant='secondary'
              onClick={() =>
                navigateToMappingWithArtist(disambiguationArtists[0])
              }
            >
              Create Mapping
            </Button>
            <Button onClick={proceedWithScrobble}>Continue Anyway</Button>
          </>
        }
      >
        <p className='release-details-modal-description'>
          The following artist(s) have Discogs disambiguation suffixes (numbers
          in parentheses) that may not match Last.fm:
        </p>
        <ul className='release-details-modal-list'>
          {disambiguationArtists.map(artist => (
            <li key={artist} className='release-details-modal-list-item'>
              <strong>{artist}</strong>
              <a
                href={`https://www.discogs.com/search/?q=${encodeURIComponent(artist)}&type=artist`}
                target='_blank'
                rel='noopener noreferrer'
                className='release-details-modal-link'
              >
                View on Discogs
              </a>
            </li>
          ))}
        </ul>
        <p className='release-details-modal-muted-text'>
          You can create an artist mapping to scrobble with a different name on
          Last.fm.
        </p>
      </Modal>

      <div className='detail-page release-details-page'>
        {/* Back navigation */}
        <button
          className='detail-page-back-link'
          onClick={handleBackClick}
          aria-label={backLabel}
        >
          &larr; {backLabel}
        </button>

        {/* Header: cover, title, artist, release facts, actions */}
        <div className='detail-page-header album-detail-header'>
          <img
            src={release.cover_image}
            alt={`${release.title} cover`}
            className='album-detail-cover'
          />
          <div className='detail-page-info'>
            <h1 className='detail-page-title' title={release.title}>
              {release.title}
            </h1>
            <p className='detail-page-meta album-detail-artist-line'>
              by{' '}
              {creditLinks ? (
                // Each artist's own page; the credit's page is the first one's
                creditLinks.map((link, i) => (
                  <React.Fragment key={`${link.label}-${i}`}>
                    {i > 0 && ', '}
                    <ArtistLink
                      artist={link.artist}
                      label={
                        link.label === link.artist ? undefined : link.label
                      }
                    />
                  </React.Fragment>
                ))
              ) : (
                <ArtistLink artist={release.artist} />
              )}
              {artistMapping && artistMapping.hasMapping && (
                <span className='release-details-artist-mapping'>
                  {' '}
                  &middot; scrobbles as {artistMapping.lastfmName}
                </span>
              )}
              {splitCredit ? (
                <span className='release-details-artist-mapping'>
                  {' '}
                  &middot;{' '}
                  <a href='#settings?tab=mappings'>
                    counts for {listOfArtists(splitCredit)}
                  </a>
                </span>
              ) : (
                artistsOfCredit(release.artist).length > 1 && (
                  <Button
                    size='small'
                    variant='secondary'
                    className='release-details-split-credit'
                    onClick={handleCountForEachArtist}
                  >
                    Count for each artist
                  </Button>
                )
              )}
            </p>
            <p className='detail-page-meta'>
              {/* Discogs repeats formats ("Vinyl, Vinyl, All Media") */}
              {[
                release.year || null,
                Array.from(new Set(release.format)).join(', ') || null,
              ]
                .filter(Boolean)
                .join(' · ')}
              {release.label && release.label.length > 0 && (
                <>
                  {' · '}
                  {release.label.map((name, i) => (
                    <React.Fragment key={`${name}-${i}`}>
                      {i > 0 && ', '}
                      <LabelLink label={name} />
                    </React.Fragment>
                  ))}
                </>
              )}
              {release.catalog_number && (
                <> &middot; Catalog: {release.catalog_number}</>
              )}
            </p>
            <ListenedTracks
              firstTrack={albumHistory?.firstTrack}
              lastTrack={albumHistory?.lastTrack}
              pageArtist={release.artist}
              pageAlbum={release.title}
            />

            <div className='album-detail-actions'>
              <Button
                variant='outline'
                size='small'
                onClick={() =>
                  playAlbumOnSpotify(release.artist, release.title)
                }
                iconLeft={<Play size={14} aria-hidden='true' />}
                title='Play on Spotify'
              >
                Play on Spotify
              </Button>
              <a
                className='album-detail-external-link'
                href={`https://www.discogs.com/release/${release.id}`}
                target='_blank'
                rel='noopener noreferrer'
                title='View on Discogs'
              >
                <ExternalLink size={14} aria-hidden='true' /> View on Discogs
              </a>
              <Button
                variant='outline'
                size='small'
                onClick={handleViewListening}
                iconLeft={<BarChart3 size={14} aria-hidden='true' />}
              >
                Listening stats
              </Button>
              {/* Crates and the discard pile hold owned albums only */}
              {collectionItemId && (
                <AddToCrateMenu
                  // A refresh can move the record in or out of a smart crate
                  key={release.fetchedAt}
                  releaseIds={[collectionItemId]}
                  albumTitle={release.title}
                />
              )}
              {collectionItemId &&
                (isInDiscardPile ? (
                  <span className='release-details-discard-indicator'>
                    <Package size={14} aria-hidden='true' /> In Discard Pile
                  </span>
                ) : (
                  <Button
                    variant='outline'
                    size='small'
                    onClick={handleOpenDiscardModal}
                    iconLeft={<Package size={14} aria-hidden='true' />}
                  >
                    Add to Discard Pile
                  </Button>
                ))}
            </div>
            <ReleaseDataAge
              key={release.id}
              release={release}
              onRefreshed={handleRefreshed}
              onBusyChange={setRefreshing}
              disabled={scrobbling}
            />
          </div>
        </div>

        {/* Discard success message */}
        {discardSuccess && (
          <div className='message success release-details-message-margin'>
            {discardSuccess}
          </div>
        )}

        <div className='album-detail-content-grid release-details-grid'>
          {/* Scrobble: the page's main job */}
          <section
            className='detail-page-section release-details-scrobble-section'
            aria-label='Scrobble tracks'
          >
            {scrobbleProgress && (
              <div className='message info release-details-message-margin'>
                <div className='release-details-progress-header'>
                  <strong>Scrobbling Progress:</strong>
                  <span>
                    {scrobbleProgress.current} / {scrobbleProgress.total}
                  </span>
                </div>
                <ProgressBar
                  value={scrobbleProgress.current}
                  max={scrobbleProgress.total}
                  size='small'
                  animated
                />
                <div className='release-details-progress-stats'>
                  <Check size={14} aria-hidden='true' />{' '}
                  {scrobbleProgress.success} successful •{' '}
                  <AlertTriangle size={14} aria-hidden='true' />{' '}
                  {scrobbleProgress.ignored} ignored •{' '}
                  <XCircle size={14} aria-hidden='true' />{' '}
                  {scrobbleProgress.failed} failed
                </div>
              </div>
            )}

            {scrobbleResult && (
              <div
                className={`message ${scrobbleResult.failed === 0 && scrobbleResult.ignored === 0 ? 'success' : scrobbleResult.failed > 0 ? 'error' : 'warning'} release-details-message-margin`}
              >
                <strong>Scrobble Results:</strong>
                {scrobbleResult.success > 0 && (
                  <span className='text-success'>
                    {' '}
                    {scrobbleResult.success} successful
                  </span>
                )}
                {scrobbleResult.ignored > 0 && (
                  <span className='text-warning'>
                    {' '}
                    {scrobbleResult.ignored} ignored
                  </span>
                )}
                {scrobbleResult.failed > 0 && (
                  <span className='text-error'>
                    {' '}
                    {scrobbleResult.failed} failed
                  </span>
                )}

                {scrobbleResult.errors.length > 0 && (
                  <div className='release-details-error-details'>
                    <strong>Details:</strong>
                    <ul className='release-details-error-list'>
                      {scrobbleResult.errors.map((error, index) => (
                        <li key={index}>{error}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {scrobbleResult.ignored > 0 && (
                  <div className='release-details-ignored-note'>
                    <strong>Note:</strong> Ignored scrobbles aren&apos;t on
                    Last.fm. The reason for each is listed above; retry them
                    from History once it&apos;s fixed.
                  </div>
                )}

                {getLastfmProfileUrl() && (
                  <div className='release-details-profile-link'>
                    <a
                      href={getLastfmProfileUrl()}
                      target='_blank'
                      rel='noopener noreferrer'
                      className='button button--primary button--small'
                    >
                      View on Last.fm
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className='release-details-tracks-header'>
              <h3 className='release-details-tracks-heading'>
                Tracks ({selectedTracks.size} selected)
              </h3>
            </div>

            {/* Side Selection Buttons */}
            {(() => {
              const { sides, discs } = parseSides();
              if (sides.length > 1) {
                return (
                  <div className='release-details-side-selection'>
                    <h5 className='release-details-side-heading'>
                      Select by Side
                    </h5>

                    {/* Disc-level buttons for multi-disc albums */}
                    {Object.keys(discs).length > 1 && (
                      <div className='release-details-disc-group'>
                        <div className='release-details-selection-label'>
                          By Disc:
                        </div>
                        <div className='release-details-selection-buttons'>
                          {Object.entries(discs).map(
                            ([discName, discSides]) => (
                              <Button
                                key={discName}
                                variant='outline'
                                size='small'
                                className={`release-details-chip${isDiscSelected(discSides) ? ' release-details-chip--on' : ''}`}
                                iconLeft={
                                  isDiscSelected(discSides) ? (
                                    <Check size={12} aria-hidden='true' />
                                  ) : undefined
                                }
                                onClick={() => handleDiscToggle(discSides)}
                                aria-pressed={isDiscSelected(discSides)}
                                aria-label={`${isDiscSelected(discSides) ? 'Deselect' : 'Select'} ${discName} with sides ${discSides.join(' and ')}`}
                              >
                                {discName} ({discSides.join('/')})
                              </Button>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {/* Individual side buttons */}
                    <div>
                      <div className='release-details-selection-label'>
                        By Side:
                      </div>
                      <div className='release-details-selection-buttons'>
                        {sides.map(side => {
                          const sideTrackCount =
                            getSideTrackIndices(side).length;
                          return (
                            <Button
                              key={side}
                              variant='outline'
                              size='small'
                              className={`release-details-chip${isSideSelected(side) ? ' release-details-chip--on' : ''}`}
                              iconLeft={
                                isSideSelected(side) ? (
                                  <Check size={12} aria-hidden='true' />
                                ) : undefined
                              }
                              onClick={() => handleSideToggle(side)}
                              aria-pressed={isSideSelected(side)}
                              aria-label={`${isSideSelected(side) ? 'Deselect' : 'Select'} side ${side} with ${sideTrackCount} track${sideTrackCount === 1 ? '' : 's'}`}
                            >
                              Side {side} ({sideTrackCount})
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              }
              return null;
            })()}

            <div className='release-details-tracklist'>
              {release.tracklist?.map((track, index) => {
                if (isTracklistHeading(track)) {
                  // Render section header as non-selectable informational item
                  return (
                    <div key={index} className='release-details-section-header'>
                      <div className='release-details-section-header-text'>
                        {track.title}
                      </div>
                    </div>
                  );
                }

                // Render actual track as selectable item
                const trackStats = getRowStats(track);
                const parts = track.subTracks ?? [];
                const isSplit = parts.length > 0 && splitTracks.has(index);

                return (
                  <div
                    key={index}
                    className={`release-details-track-item${selectedTracks.has(index) ? ' release-details-track-item--selected' : ''}`}
                    onClick={() => handleTrackToggle(index)}
                  >
                    <input
                      type='checkbox'
                      checked={selectedTracks.has(index)}
                      onChange={() => handleTrackToggle(index)}
                      className='release-details-track-checkbox'
                      aria-label={`Select ${track.position} ${track.title}`}
                    />

                    <div className='release-details-track-content'>
                      <div className='release-details-track-title'>
                        {track.position} {track.title}
                      </div>
                      {track.artist && track.artist !== release.artist && (
                        <div className='release-details-track-artist'>
                          {track.artist}
                        </div>
                      )}
                      {parts.length > 0 && (
                        <div className='release-details-track-parts'>
                          {isSplit ? 'Scrobbled as ' : 'Parts: '}
                          {parts.map(p => p.title).join(' / ')}
                        </div>
                      )}
                      {track.duration && (
                        <div className='release-details-track-duration'>
                          {track.duration}
                        </div>
                      )}
                    </div>

                    {parts.length > 0 && (
                      <Button
                        variant={isSplit ? 'secondary' : 'ghost'}
                        size='small'
                        onClick={e => {
                          e.stopPropagation();
                          toggleSplit(index);
                        }}
                        aria-pressed={isSplit}
                        title={
                          isSplit
                            ? 'Scrobble as one track'
                            : `Scrobble as ${parts.length} separate tracks`
                        }
                        iconLeft={<Split size={14} aria-hidden='true' />}
                      >
                        {isSplit ? `${parts.length} parts` : 'Split'}
                      </Button>
                    )}

                    {/* Spotify play button */}
                    <Button
                      variant='outline'
                      size='small'
                      className='release-details-spotify-button-margin'
                      onClick={e => {
                        e.stopPropagation();
                        playTrackOnSpotify(
                          track.artist || release.artist,
                          track.title,
                          release.title
                        );
                      }}
                      title='Play on Spotify'
                    >
                      <Play size={14} aria-hidden='true' />
                    </Button>

                    {/* Track scrobble stats; the column stays when empty
                        so the play buttons line up */}
                    <div className='release-details-track-stats'>
                      {trackStats && trackStats.count > 0 && (
                        <>
                          <span className='release-details-play-count'>
                            {trackStats.count}{' '}
                            {trackStats.count === 1 ? 'play' : 'plays'}
                          </span>
                          {trackStats.lastPlayed && (
                            <span
                              className='release-details-last-played'
                              title={formatLocalTimeClean(
                                trackStats.lastPlayed * 1000
                              )}
                            >
                              {formatRelativeTime(trackStats.lastPlayed)}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedTracks.size > 0 && (
              <div className='release-details-timing-container'>
                <h5 className='release-details-timing-heading'>
                  Scrobble Timing
                </h5>
                <p className='release-details-timing-description'>
                  Set when you started listening to the first track, or leave
                  empty to use realistic timing.
                </p>
                <div className='release-details-timing-inputs'>
                  <div className='form-group release-details-form-group'>
                    <label
                      htmlFor='start-time-input'
                      className='form-label release-details-label-small'
                    >
                      Start Time:
                    </label>
                    <div className='release-details-input-container'>
                      <input
                        id='start-time-input'
                        type='datetime-local'
                        className='form-input release-details-input-small'
                        value={startTime}
                        onChange={e => {
                          setStartTime(e.target.value);
                          setAutoTimed(false);
                        }}
                      />
                      {startTime && (
                        <>
                          <Button
                            variant='outline'
                            size='small'
                            className='release-details-time-adjust-button'
                            onClick={() => {
                              // Parse the datetime-local value and adjust in local time
                              const [datePart, timePart] = startTime.split('T');
                              const [year, month, day] = datePart
                                .split('-')
                                .map(Number);
                              const [hours, minutes] = timePart
                                .split(':')
                                .map(Number);

                              const date = new Date(
                                year,
                                month - 1,
                                day,
                                hours,
                                minutes
                              );
                              date.setMinutes(date.getMinutes() - 5);

                              const newValue = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
                              setStartTime(newValue);
                              setAutoTimed(false);
                            }}
                            title='Move back 5 minutes'
                          >
                            ← 5m
                          </Button>
                          <Button
                            variant='outline'
                            size='small'
                            className='release-details-time-adjust-button'
                            onClick={() => {
                              // Parse the datetime-local value and adjust in local time
                              const [datePart, timePart] = startTime.split('T');
                              const [year, month, day] = datePart
                                .split('-')
                                .map(Number);
                              const [hours, minutes] = timePart
                                .split(':')
                                .map(Number);

                              const date = new Date(
                                year,
                                month - 1,
                                day,
                                hours,
                                minutes
                              );
                              date.setMinutes(date.getMinutes() + 5);

                              const newValue = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
                              setStartTime(newValue);
                              setAutoTimed(false);
                            }}
                            title='Move forward 5 minutes'
                          >
                            5m →
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className='release-details-auto-timing-buttons'>
                    <Button
                      variant='outline'
                      size='small'
                      onClick={handleAutoTiming}
                      disabled={selectedTracks.size === 0}
                      title={
                        selectedTracks.size === 0
                          ? 'Select tracks first'
                          : 'Set timing so tracks end at current time'
                      }
                    >
                      Auto Timing (Just Finished)
                    </Button>
                    {startTime && (
                      <Button
                        variant='outline'
                        size='small'
                        onClick={() => {
                          setStartTime('');
                          setAutoTimed(false);
                        }}
                        title='Clear custom timing'
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </div>
                {startTime && (
                  <div className='release-details-timing-display'>
                    Tracks will be scrobbled starting from:{' '}
                    {formatLocalTimeClean(new Date(startTime))}
                  </div>
                )}
                {!startTime && selectedTracks.size > 0 && (
                  <div className='release-details-timing-display'>
                    Tracks will be scrobbled with realistic timing (as if you
                    just finished listening)
                  </div>
                )}
                {startTime && autoTimed && selectedTracks.size > 0 && (
                  <div className='release-details-timing-success'>
                    Auto timing: Tracks will end at current time (as if you just
                    finished listening)
                  </div>
                )}
              </div>
            )}

            {!authStatus.lastfm.authenticated && (
              <div className='warning-message release-details-message-margin'>
                Please authenticate with Last.fm to scrobble tracks.
                <Button
                  size='small'
                  className='release-details-button-margin-left'
                  onClick={() => navigate('settings?tab=connections')}
                >
                  Connect Last.fm
                </Button>
              </div>
            )}

            {authStatus.lastfm.authenticated && (
              <details className='release-details-connection'>
                <summary>Last.fm connection</summary>
                <div className='release-details-tracks-section'>
                  <Button
                    variant='secondary'
                    size='small'
                    className='release-details-button-margin-right'
                    onClick={testLastfmConnection}
                  >
                    Test Last.fm Connection
                  </Button>
                  <Button
                    variant='secondary'
                    size='small'
                    className='release-details-button-margin-right'
                    onClick={getSessionKey}
                  >
                    Get Session Key
                  </Button>
                  {connectionTest && (
                    <div
                      className={`message ${connectionTest.success ? 'success' : 'warning'}`}
                    >
                      {connectionTest.message}
                    </div>
                  )}
                  {sessionKey && (
                    <div className='message info release-details-session-key'>
                      <strong>Session Key:</strong> {sessionKey}
                      <br />
                      <small>
                        Use this in the debug script to test scrobbling
                      </small>
                    </div>
                  )}
                </div>
              </details>
            )}

            {/* Always in reach while picking tracks further down the list */}
            <div className='release-details-scrobble-bar'>
              <span className='release-details-scrobble-count'>
                {selectedTracks.size} selected
              </span>
              <div className='release-details-scrobble-buttons'>
                <Button
                  variant='outline'
                  size='small'
                  onClick={handleSelectAllTracks}
                  disabled={!release.tracklist?.length}
                >
                  {selectedTracks.size === getActualTrackIndices().length
                    ? 'Deselect All'
                    : 'Select All'}
                </Button>

                <Button
                  onClick={handleScrobble}
                  disabled={
                    selectedTracks.size === 0 ||
                    scrobbling ||
                    refreshing ||
                    !authStatus.lastfm.authenticated
                  }
                >
                  {scrobbling
                    ? 'Scrobbling...'
                    : `Scrobble ${scrobbleCount} Track${scrobbleCount !== 1 ? 's' : ''}`}
                </Button>
              </div>
            </div>
          </section>

          {/* Side cards, as on the album page */}
          <div className='album-detail-mappings-column'>
            <AlbumScrobbleHistory
              artist={release.artist}
              album={release.title}
              collectionId={collectionItemId}
            />
            <div className='detail-page-section'>
              <h3>Marketplace</h3>
              <div className='marketplace-stats-info'>
                {loadingMarketplaceStats ? (
                  <div className='marketplace-stats-loading'>
                    Loading marketplace prices...
                  </div>
                ) : marketplaceStats ? (
                  <div className='marketplace-stats-content'>
                    <div className='marketplace-stats-prices'>
                      <span className='marketplace-stats-label'>
                        Discogs Marketplace:
                      </span>
                      {marketplaceStats.lowestPrice !== undefined ? (
                        <>
                          <span className='marketplace-stats-range'>
                            {marketplaceStats.highestPrice !== undefined &&
                            marketplaceStats.highestPrice !==
                              marketplaceStats.lowestPrice ? (
                              <>
                                {new Intl.NumberFormat('en-US', {
                                  style: 'currency',
                                  currency: marketplaceStats.currency || 'USD',
                                }).format(marketplaceStats.lowestPrice)}
                                {' - '}
                                {new Intl.NumberFormat('en-US', {
                                  style: 'currency',
                                  currency: marketplaceStats.currency || 'USD',
                                }).format(marketplaceStats.highestPrice)}
                              </>
                            ) : (
                              <>
                                from{' '}
                                {new Intl.NumberFormat('en-US', {
                                  style: 'currency',
                                  currency: marketplaceStats.currency || 'USD',
                                }).format(marketplaceStats.lowestPrice)}
                              </>
                            )}
                          </span>
                          <span className='marketplace-stats-count'>
                            ({marketplaceStats.numForSale} for sale)
                          </span>
                        </>
                      ) : (
                        <span className='marketplace-stats-none'>
                          No listings
                        </span>
                      )}
                    </div>
                    {marketplaceStats.priceSuggestions ? (
                      <div className='marketplace-stats-suggestions'>
                        <span className='marketplace-stats-suggestion-label'>
                          Suggested prices by condition:
                        </span>
                        <div className='marketplace-stats-condition-list'>
                          {marketplaceStats.priceSuggestions.nearMint && (
                            <span className='condition-price'>
                              NM:{' '}
                              {new Intl.NumberFormat('en-US', {
                                style: 'currency',
                                currency:
                                  marketplaceStats.priceSuggestions.nearMint
                                    .currency || 'USD',
                              }).format(
                                marketplaceStats.priceSuggestions.nearMint.value
                              )}
                            </span>
                          )}
                          {marketplaceStats.priceSuggestions.veryGoodPlus && (
                            <span className='condition-price'>
                              VG+:{' '}
                              {new Intl.NumberFormat('en-US', {
                                style: 'currency',
                                currency:
                                  marketplaceStats.priceSuggestions.veryGoodPlus
                                    .currency || 'USD',
                              }).format(
                                marketplaceStats.priceSuggestions.veryGoodPlus
                                  .value
                              )}
                            </span>
                          )}
                          {marketplaceStats.priceSuggestions.veryGood && (
                            <span className='condition-price'>
                              VG:{' '}
                              {new Intl.NumberFormat('en-US', {
                                style: 'currency',
                                currency:
                                  marketplaceStats.priceSuggestions.veryGood
                                    .currency || 'USD',
                              }).format(
                                marketplaceStats.priceSuggestions.veryGood.value
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      marketplaceStats.lowestPrice !== undefined && (
                        <div className='marketplace-stats-suggestions'>
                          <span className='marketplace-stats-no-suggestions'>
                            Seller profile required for price suggestions
                          </span>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <div className='marketplace-stats-unavailable'>
                    Marketplace data unavailable
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Add to Discard Pile Modal */}
      {discardModalOpen && release && (
        <div className='modal-overlay' onClick={handleCloseDiscardModal}>
          <div className='modal' onClick={e => e.stopPropagation()}>
            <div className='modal-header'>
              <h3>Add to Discard Pile</h3>
              <button
                className='modal-close'
                onClick={handleCloseDiscardModal}
                aria-label='Close'
              >
                ×
              </button>
            </div>
            <div className='modal-body'>
              <div className='discard-modal-item-info'>
                <strong>{release.artist}</strong>
                <span> - </span>
                <span>{release.title}</span>
                {!!release.year && (
                  <span className='text-muted'> ({release.year})</span>
                )}
              </div>

              {/* Marketplace Price Stats */}
              <div className='marketplace-stats-info'>
                {loadingMarketplaceStats ? (
                  <div className='marketplace-stats-loading'>
                    Loading marketplace prices...
                  </div>
                ) : marketplaceStats ? (
                  <div className='marketplace-stats-content'>
                    <div className='marketplace-stats-prices'>
                      <span className='marketplace-stats-label'>
                        Discogs Marketplace:
                      </span>
                      {marketplaceStats.lowestPrice !== undefined ? (
                        <>
                          <span className='marketplace-stats-range'>
                            {marketplaceStats.highestPrice !== undefined &&
                            marketplaceStats.highestPrice !==
                              marketplaceStats.lowestPrice ? (
                              <>
                                {new Intl.NumberFormat('en-US', {
                                  style: 'currency',
                                  currency: marketplaceStats.currency || 'USD',
                                }).format(marketplaceStats.lowestPrice)}
                                {' - '}
                                {new Intl.NumberFormat('en-US', {
                                  style: 'currency',
                                  currency: marketplaceStats.currency || 'USD',
                                }).format(marketplaceStats.highestPrice)}
                              </>
                            ) : (
                              <>
                                from{' '}
                                {new Intl.NumberFormat('en-US', {
                                  style: 'currency',
                                  currency: marketplaceStats.currency || 'USD',
                                }).format(marketplaceStats.lowestPrice)}
                              </>
                            )}
                          </span>
                          <span className='marketplace-stats-count'>
                            ({marketplaceStats.numForSale} for sale)
                          </span>
                        </>
                      ) : (
                        <span className='marketplace-stats-none'>
                          No listings
                        </span>
                      )}
                    </div>
                    {marketplaceStats.priceSuggestions ? (
                      <div className='marketplace-stats-suggestions'>
                        <span className='marketplace-stats-suggestion-label'>
                          Suggested prices by condition:
                        </span>
                        <div className='marketplace-stats-condition-list'>
                          {marketplaceStats.priceSuggestions.nearMint && (
                            <span className='condition-price'>
                              NM:{' '}
                              {new Intl.NumberFormat('en-US', {
                                style: 'currency',
                                currency:
                                  marketplaceStats.priceSuggestions.nearMint
                                    .currency || 'USD',
                              }).format(
                                marketplaceStats.priceSuggestions.nearMint.value
                              )}
                            </span>
                          )}
                          {marketplaceStats.priceSuggestions.veryGoodPlus && (
                            <span className='condition-price'>
                              VG+:{' '}
                              {new Intl.NumberFormat('en-US', {
                                style: 'currency',
                                currency:
                                  marketplaceStats.priceSuggestions.veryGoodPlus
                                    .currency || 'USD',
                              }).format(
                                marketplaceStats.priceSuggestions.veryGoodPlus
                                  .value
                              )}
                            </span>
                          )}
                          {marketplaceStats.priceSuggestions.veryGood && (
                            <span className='condition-price'>
                              VG:{' '}
                              {new Intl.NumberFormat('en-US', {
                                style: 'currency',
                                currency:
                                  marketplaceStats.priceSuggestions.veryGood
                                    .currency || 'USD',
                              }).format(
                                marketplaceStats.priceSuggestions.veryGood.value
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      marketplaceStats.lowestPrice !== undefined && (
                        <div className='marketplace-stats-suggestions'>
                          <span className='marketplace-stats-no-suggestions'>
                            Seller profile required for price suggestions
                          </span>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <div className='marketplace-stats-unavailable'>
                    Marketplace data unavailable
                  </div>
                )}
              </div>

              <div className='form-group'>
                <label htmlFor='discard-reason'>Reason for discarding</label>
                <select
                  id='discard-reason'
                  className='form-select'
                  value={discardReason}
                  onChange={e =>
                    setDiscardReason(e.target.value as DiscardReason)
                  }
                >
                  <option value='selling'>Selling</option>
                  <option value='duplicate'>Duplicate</option>
                  <option value='damaged'>Damaged</option>
                  <option value='upgrade'>Upgrading to better pressing</option>
                  <option value='not_listening'>Not listening anymore</option>
                  <option value='gift'>Gifting to someone</option>
                  <option value='other'>Other</option>
                </select>
              </div>

              {discardReason === 'other' && (
                <div className='form-group'>
                  <label htmlFor='discard-reason-note'>Specify reason</label>
                  <input
                    type='text'
                    id='discard-reason-note'
                    className='form-input'
                    value={discardReasonNote}
                    onChange={e => setDiscardReasonNote(e.target.value)}
                    placeholder='Enter your reason...'
                  />
                </div>
              )}

              <div className='form-group'>
                <label htmlFor='discard-value'>Estimated value (USD)</label>
                <input
                  type='number'
                  id='discard-value'
                  className='form-input'
                  value={discardEstimatedValue}
                  onChange={e => setDiscardEstimatedValue(e.target.value)}
                  placeholder='0.00'
                  min='0'
                  step='0.01'
                />
              </div>

              <div className='form-group'>
                <label htmlFor='discard-notes'>Notes (optional)</label>
                <textarea
                  id='discard-notes'
                  className='form-textarea'
                  value={discardNotes}
                  onChange={e => setDiscardNotes(e.target.value)}
                  placeholder='Condition, pressing details, etc.'
                  rows={3}
                />
              </div>
            </div>
            <div className='modal-footer'>
              <Button
                variant='secondary'
                onClick={handleCloseDiscardModal}
                disabled={addingToDiscard}
              >
                Cancel
              </Button>
              <Button
                onClick={handleAddToDiscardPile}
                disabled={addingToDiscard}
              >
                {addingToDiscard ? 'Adding...' : 'Add to Discard Pile'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReleaseDetailsPage;
