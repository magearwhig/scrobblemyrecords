import React, { useEffect, useState, useCallback } from 'react';

import { ForgottenTrack } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { ROUTES, navigate } from '../../routes';
import { getApiService } from '../../services/api';
import { getHashParam } from '../../utils/tabUtils';
import ForgottenFavoritesTab from '../discovery/ForgottenFavoritesTab';
import { Button } from '../ui/Button';

import ForgottenArtistsView from './ForgottenArtistsView';

type ForgottenSortOption = 'plays' | 'artist' | 'track' | 'dormant';
type ForgottenView = 'tracks' | 'artists';

/** Tracks unless the address says Artists (`view=artists`) */
const viewFromUrl = (): ForgottenView =>
  getHashParam('view') === 'artists' ? 'artists' : 'tracks';

const ForgottenFavoritesContainer: React.FC = () => {
  const { state } = useApp();
  const api = getApiService(state.serverUrl);

  const [forgottenTracks, setForgottenTracks] = useState<ForgottenTrack[]>([]);
  const [forgottenLoading, setForgottenLoading] = useState(true);
  const [forgottenError, setForgottenError] = useState<string | null>(null);
  const [forgottenTotalMatching, setForgottenTotalMatching] = useState(0);
  const [dormantDays, setDormantDays] = useState(90);
  const [minPlays, setMinPlays] = useState(10);
  const [forgottenSort, setForgottenSort] =
    useState<ForgottenSortOption>('plays');
  // In the address, so back links and reloads return to the same view
  const [view, setView] = useState<ForgottenView>(viewFromUrl);

  useEffect(() => {
    const onHashChange = () => setView(viewFromUrl());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const showView = (next: ForgottenView) => {
    setView(next);
    navigate(ROUTES.WHAT_TO_PLAY, {
      tab: 'forgotten',
      ...(next === 'artists' && { view: 'artists' }),
    });
  };

  const loadForgottenFavorites = useCallback(async () => {
    try {
      setForgottenLoading(true);
      setForgottenError(null);
      const result = await api.getForgottenFavorites(
        dormantDays,
        minPlays,
        100
      );
      setForgottenTracks(result.tracks);
      setForgottenTotalMatching(result.meta.totalMatching);
    } catch (err) {
      setForgottenError(
        err instanceof Error
          ? err.message
          : 'Failed to load forgotten favorites'
      );
    } finally {
      setForgottenLoading(false);
    }
  }, [api, dormantDays, minPlays]);

  useEffect(() => {
    if (view === 'tracks') loadForgottenFavorites();
  }, [loadForgottenFavorites, view]);

  const formatDate = (timestamp: number): string => {
    const date = new Date(timestamp * 1000);
    return date.toLocaleDateString();
  };

  const openLink = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const viewSwitch = (
    <div
      className='forgotten-view-switch'
      role='group'
      aria-label='Forgotten tracks or artists'
    >
      {(['tracks', 'artists'] as const).map(option => (
        <Button
          key={option}
          size='small'
          variant={view === option ? 'primary' : 'ghost'}
          aria-pressed={view === option}
          onClick={() => showView(option)}
        >
          {option === 'tracks' ? 'Tracks' : 'Artists'}
        </Button>
      ))}
    </div>
  );

  if (view === 'artists') {
    return <ForgottenArtistsView api={api} viewSwitch={viewSwitch} />;
  }

  return (
    <ForgottenFavoritesTab
      viewSwitch={viewSwitch}
      forgottenTracks={forgottenTracks}
      forgottenLoading={forgottenLoading}
      forgottenError={forgottenError}
      forgottenTotalMatching={forgottenTotalMatching}
      dormantDays={dormantDays}
      setDormantDays={setDormantDays}
      minPlays={minPlays}
      setMinPlays={setMinPlays}
      forgottenSort={forgottenSort}
      setForgottenSort={setForgottenSort}
      loadForgottenFavorites={loadForgottenFavorites}
      formatDate={formatDate}
      openLink={openLink}
      api={api}
    />
  );
};

export default ForgottenFavoritesContainer;
