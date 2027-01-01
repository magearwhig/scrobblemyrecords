import { RefreshCw } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';

import { DiscogsRelease } from '../../shared/types';
import { useApp } from '../context/AppContext';
import { getApiService } from '../services/api';
import { formatLocalDateOnly, formatLocalTimeClean } from '../utils/dateUtils';

import { Button } from './ui/Button';
import './ReleaseDataAge.css';

interface ReleaseDataAgeProps {
  release: DiscogsRelease;
  /** The new details, and whether the tracklist is different */
  onRefreshed: (release: DiscogsRelease, newTracklist: boolean) => void;
  /** True from the click until Discogs answers */
  onBusyChange?: (busy: boolean) => void;
  /** While the tracks on screen are in use */
  disabled?: boolean;
}

// Discogs signs cover links anew, so they differ when nothing changed
const comparable = (release: DiscogsRelease) =>
  JSON.stringify({ ...release, cover_image: undefined, fetchedAt: undefined });
const tracksOf = (release: DiscogsRelease) =>
  JSON.stringify(release.tracklist ?? []);

/** When a record's Discogs details were saved, and a button to get them again */
const ReleaseDataAge: React.FC<ReleaseDataAgeProps> = ({
  release,
  onRefreshed,
  onBusyChange,
  disabled = false,
}) => {
  const { state } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  // The page's latest handler, as its state may change meanwhile; none once
  // the record is closed
  const handler = useRef<typeof onRefreshed | null>(null);
  useEffect(() => {
    handler.current = onRefreshed;
    return () => {
      handler.current = null;
    };
  }, [onRefreshed]);

  const handleRefresh = async () => {
    setRefreshing(true);
    onBusyChange?.(true);
    setResult('');
    setError('');
    try {
      const fresh = await getApiService(state.serverUrl).refreshRelease(
        release.id
      );
      if (!handler.current) return;
      const newTracklist = tracksOf(fresh) !== tracksOf(release);
      handler.current(fresh, newTracklist);
      setResult(
        newTracklist
          ? 'Updated: the tracklist changed'
          : comparable(fresh) !== comparable(release)
            ? 'Updated'
            : 'No changes on Discogs'
      );
    } catch (err) {
      setError(
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error ?? "Couldn't refresh this record."
      );
    } finally {
      setRefreshing(false);
      onBusyChange?.(false);
    }
  };

  const { fetchedAt } = release;
  return (
    <div className='release-data-age'>
      <span title={fetchedAt ? formatLocalTimeClean(fetchedAt) : undefined}>
        Details from Discogs
        {fetchedAt ? `, saved ${formatLocalDateOnly(fetchedAt)}` : ''}
      </span>
      <Button
        variant='ghost'
        size='small'
        onClick={handleRefresh}
        disabled={disabled || refreshing}
        aria-label='Refresh from Discogs'
        title='Get this record from Discogs again'
        iconLeft={<RefreshCw size={14} aria-hidden='true' />}
      >
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </Button>
      <span role='status'>{result}</span>
      {error && (
        <span role='alert' className='release-data-age-error'>
          {error}
        </span>
      )}
    </div>
  );
};

export default ReleaseDataAge;
