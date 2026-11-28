import React, { useEffect, useState, useCallback, useRef } from 'react';

import {
  DiscogsPressingsSummary,
  NewReleaseSyncStatus,
  WishlistNewRelease,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import {
  VINYL_ARRIVALS_FOUND_EVENT,
  checkVinylArrivalsNow,
} from '../../hooks/useVinylArrivals';
import { getApiService } from '../../services/api';
import { Button } from '../ui/Button';
import { ProgressBar } from '../ui/ProgressBar';

import { NewReleaseCard } from './NewReleaseCard';
import { PressingsSummary } from './PressingsSummary';

interface Props {
  onCountChange: (count: number) => void;
}

type SourceFilter = '' | 'wishlist' | 'local_want';
type DaysFilter = '' | '7' | '30' | '90';

/**
 * Tab component for displaying newly detected vinyl releases
 */
export const NewReleasesTab: React.FC<Props> = ({ onCountChange }) => {
  const { state } = useApp();
  const api = getApiService(state.serverUrl);

  const [releases, setReleases] = useState<WishlistNewRelease[]>([]);
  const [lastCheck, setLastCheck] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<NewReleaseSyncStatus | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [checkStarting, setCheckStarting] = useState(false);
  const [pressingsSummary, setPressingsSummary] =
    useState<DiscogsPressingsSummary | null>(null);

  // Auto-continue mode state
  const [autoContinue, setAutoContinue] = useState(false);
  const autoContinueRef = useRef(false);

  // Filter state
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('');
  const [daysFilter, setDaysFilter] = useState<DaysFilter>('');
  const [showDismissed, setShowDismissed] = useState(false);

  // Keep ref in sync with state for use in callbacks
  useEffect(() => {
    autoContinueRef.current = autoContinue;
  }, [autoContinue]);

  const fetchNewReleases = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const options: {
        source?: 'wishlist' | 'local_want';
        days?: number;
        showDismissed?: boolean;
      } = {};

      if (sourceFilter) {
        options.source = sourceFilter;
      }
      if (daysFilter) {
        options.days = parseInt(daysFilter, 10);
      }
      if (showDismissed) {
        options.showDismissed = true;
      }

      const data = await api.getWishlistNewReleases(options);
      setReleases(data.releases);
      setLastCheck(data.lastCheck);
      onCountChange(data.count);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load new releases'
      );
    } finally {
      setLoading(false);
    }
  }, [api, sourceFilter, daysFilter, showDismissed, onCountChange]);

  const fetchSyncStatus = useCallback(async () => {
    try {
      const status = await api.getNewReleaseSyncStatus();
      setSyncStatus(status);
      return status;
    } catch {
      // Ignore status fetch errors
      return null;
    }
  }, [api]);

  const fetchPressingsSummary = useCallback(async () => {
    try {
      setPressingsSummary(await api.getPressingsSummary());
    } catch {
      // The summary is informational; the tab works without it
    }
  }, [api]);

  // Initial load
  useEffect(() => {
    fetchNewReleases();
    fetchSyncStatus();
  }, [fetchNewReleases, fetchSyncStatus]);

  useEffect(() => {
    fetchPressingsSummary();
  }, [fetchPressingsSummary]);

  // A first vinyl found some other way (it goes to the bell too)
  useEffect(() => {
    const reload = () => {
      fetchNewReleases();
    };
    window.addEventListener(VINYL_ARRIVALS_FOUND_EVENT, reload);
    return () => window.removeEventListener(VINYL_ARRIVALS_FOUND_EVENT, reload);
  }, [fetchNewReleases]);

  // Poll sync status while syncing or auto-continuing
  useEffect(() => {
    // Keep polling if syncing OR if auto-continue is enabled (to catch completion and trigger next batch)
    const shouldPoll = syncStatus?.status === 'syncing' || autoContinue;
    if (!shouldPoll) return;

    const interval = setInterval(async () => {
      const status = await fetchSyncStatus();

      if (status?.status === 'syncing') {
        // Still syncing, just update status (already done by fetchSyncStatus)
        return;
      }

      if (status?.status === 'completed' || status?.status === 'error') {
        // Refresh releases after sync completes
        await fetchNewReleases();
        await fetchPressingsSummary();
        // A first vinyl it found goes to the bell now, not at the next poll
        checkVinylArrivalsNow();

        // Auto-continue: if there are more masters to check and auto-continue is enabled
        if (
          status?.status === 'completed' &&
          autoContinueRef.current &&
          status.lastCheckedIndex > 0 &&
          status.lastCheckedIndex < status.totalMasters
        ) {
          // Trigger next batch after a short delay, unless stopped by then
          setTimeout(async () => {
            if (!autoContinueRef.current) return;
            try {
              await api.checkForNewReleases();
              await fetchSyncStatus();
            } catch (err) {
              setError(
                err instanceof Error ? err.message : 'Auto-continue failed'
              );
              setAutoContinue(false);
              autoContinueRef.current = false;
            }
          }, 500);
        } else if (
          status?.status === 'completed' &&
          autoContinueRef.current &&
          status.lastCheckedIndex === 0
        ) {
          // Full cycle completed, turn off auto-continue
          setAutoContinue(false);
          autoContinueRef.current = false;
        } else if (status?.status === 'error') {
          // Error occurred, turn off auto-continue
          setAutoContinue(false);
          autoContinueRef.current = false;
        }
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [
    syncStatus?.status,
    autoContinue,
    fetchSyncStatus,
    fetchNewReleases,
    fetchPressingsSummary,
    api,
  ]);

  const handleCheckNow = async (
    withAutoContinue = false,
    everyRecord = false
  ) => {
    try {
      setCheckStarting(true);
      setError(null);
      if (withAutoContinue) {
        setAutoContinue(true);
        // Update ref immediately so polling loop sees it
        autoContinueRef.current = true;
      } else if (everyRecord) {
        // One pass over every record replaces any batches still queued
        setAutoContinue(false);
        autoContinueRef.current = false;
      }
      await api.checkForNewReleases(everyRecord ? { everyRecord } : undefined);

      // Poll until status becomes 'syncing' (backend may take a moment to start)
      // This ensures the UI shows the progress bar immediately
      let attempts = 0;
      const maxAttempts = 5;
      while (attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 300));
        const status = await fetchSyncStatus();
        if (status?.status === 'syncing') {
          break;
        }
        attempts++;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check failed');
      setAutoContinue(false);
    } finally {
      setCheckStarting(false);
    }
  };

  const handleStopAutoContinue = () => {
    setAutoContinue(false);
    autoContinueRef.current = false;
  };

  const handleDismiss = async (id: string) => {
    try {
      await api.dismissNewRelease(id);
      setReleases(prev => prev.filter(r => r.id !== id));
      onCountChange(releases.length - 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dismiss failed');
    }
  };

  // Dismiss All leaves the first vinyl of a Monitoring album, which is
  // dismissed on its own
  const dismissibleCount = releases.filter(
    r => !r.dismissed && !r.firstVinyl
  ).length;

  const handleDismissAll = async () => {
    if (!confirm(`Dismiss all ${dismissibleCount} new releases?`)) {
      return;
    }
    try {
      await api.dismissAllNewReleases();
      // Refresh to get updated list
      await fetchNewReleases();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dismiss all failed');
    }
  };

  const formatRelativeTime = (timestamp: number): string => {
    if (!timestamp) return 'Never';
    const diff = Date.now() - timestamp;
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    if (days > 0) {
      return days === 1 ? '1 day ago' : `${days} days ago`;
    }
    if (hours > 0) {
      return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
    }
    return 'Just now';
  };

  const isSyncing = checkStarting || syncStatus?.status === 'syncing';

  // Calculate overall progress for display
  const totalMasters = syncStatus?.totalMasters || 0;
  const lastCheckedIndex = syncStatus?.lastCheckedIndex || 0;
  const currentBatchProcessed = syncStatus?.mastersProcessed || 0;
  const overallChecked = lastCheckedIndex + currentBatchProcessed;
  const overallProgress =
    totalMasters > 0 ? Math.round((overallChecked / totalMasters) * 100) : 0;

  // Check if there are more batches to process
  const hasMoreBatches =
    syncStatus?.status === 'completed' &&
    lastCheckedIndex > 0 &&
    lastCheckedIndex < totalMasters;

  return (
    <div className='new-releases-tab'>
      {/* Header with sync status */}
      <div className='new-releases-header'>
        <div className='new-releases-last-check'>
          Last checked: {formatRelativeTime(lastCheck)}
          {totalMasters > 0 && !isSyncing && (
            <span className='new-releases-progress-summary'>
              {' '}
              •{' '}
              {lastCheckedIndex === 0
                ? 'Full scan complete'
                : `${lastCheckedIndex} of ${totalMasters} masters checked`}
            </span>
          )}
        </div>

        {isSyncing ? (
          <div className='new-releases-sync-progress'>
            <span className='sync-text'>
              {syncStatus?.currentMaster
                ? `Checking: ${syncStatus.currentMaster}`
                : 'Checking for new releases...'}
            </span>
            <div className='sync-progress-info'>
              <span className='sync-masters-count'>
                {overallChecked} of {totalMasters} masters
              </span>
              {autoContinue && (
                <span className='sync-auto-continue-badge'>Auto-continue</span>
              )}
            </div>
            <ProgressBar value={overallProgress} size='small' animated />
            <div className='sync-progress-actions'>
              <span className='sync-percent'>{overallProgress}%</span>
              {autoContinue && (
                <Button
                  variant='ghost'
                  size='small'
                  onClick={handleStopAutoContinue}
                >
                  Stop
                </Button>
              )}
            </div>
          </div>
        ) : hasMoreBatches ? (
          <div className='new-releases-continue-actions'>
            <span className='continue-hint'>
              {totalMasters - lastCheckedIndex} masters remaining
            </span>
            <Button
              variant='secondary'
              onClick={() => handleCheckNow(false)}
              disabled={isSyncing}
            >
              Check Next Batch
            </Button>
            <Button onClick={() => handleCheckNow(true)} disabled={isSyncing}>
              Check All Remaining
            </Button>
          </div>
        ) : (
          <Button onClick={() => handleCheckNow(false)} disabled={isSyncing}>
            Check Now
          </Button>
        )}
      </div>

      {pressingsSummary && (
        <PressingsSummary summary={pressingsSummary}>
          <Button
            variant='secondary'
            size='small'
            onClick={() => handleCheckNow(false, true)}
            disabled={isSyncing}
            title='Fetch the newest pressings of every wishlist and want-list record now, even ones checked this week (about one Discogs request per record; more for records due a full fetch)'
          >
            Check All Now
          </Button>
          <span className='pressings-summary-hint'>
            Check Now skips records checked in the last 7 days. Check All Now
            asks Discogs about every record, about{' '}
            {Math.max(1, Math.ceil(pressingsSummary.tracked.records / 60))} min.
          </span>
        </PressingsSummary>
      )}

      {/* Error state */}
      {(error || syncStatus?.status === 'error') && (
        <div className='new-releases-error'>
          <span>{error || syncStatus?.error}</span>
          <Button variant='ghost' size='small' onClick={() => handleCheckNow()}>
            Retry
          </Button>
        </div>
      )}

      {/* Filters */}
      <div className='new-releases-filters'>
        <select
          value={sourceFilter}
          onChange={e => setSourceFilter(e.target.value as SourceFilter)}
          className='form-select'
        >
          <option value=''>All Sources</option>
          <option value='wishlist'>Discogs Wishlist</option>
          <option value='local_want'>Local Want List</option>
        </select>

        <select
          value={daysFilter}
          onChange={e => setDaysFilter(e.target.value as DaysFilter)}
          className='form-select'
        >
          <option value=''>Detected: All Time</option>
          <option value='7'>Detected: Past 7 Days</option>
          <option value='30'>Detected: Past 30 Days</option>
          <option value='90'>Detected: Past 90 Days</option>
        </select>

        <label className='new-releases-show-dismissed'>
          <input
            type='checkbox'
            checked={showDismissed}
            onChange={e => setShowDismissed(e.target.checked)}
          />
          Show dismissed
        </label>

        {/* Dismiss All button - only show when there are releases it dismisses */}
        {dismissibleCount > 0 && (
          <Button
            variant='secondary'
            size='small'
            onClick={handleDismissAll}
            disabled={isSyncing}
          >
            Dismiss All ({dismissibleCount})
          </Button>
        )}
      </div>

      {/* Content */}
      {loading ? (
        <div className='loading-spinner'>Loading new releases...</div>
      ) : releases.length === 0 ? (
        <div className='empty-state'>
          <p>No new releases detected.</p>
          <p className='text-secondary'>
            New vinyl pressings for albums on your wishlist will appear here.{' '}
            {hasMoreBatches
              ? `${totalMasters - lastCheckedIndex} of ${totalMasters} masters haven't been checked yet — click "Check Next Batch" or "Check All Remaining".`
              : 'Click "Check Now" to scan again.'}
          </p>
        </div>
      ) : (
        <div className='new-releases-list'>
          {releases.map(release => (
            <NewReleaseCard
              key={release.id}
              release={release}
              onDismiss={handleDismiss}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default NewReleasesTab;
