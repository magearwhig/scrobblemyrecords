import React, { Suspense, useState, useEffect } from 'react';

import HomePage from '../pages/HomePage';
import { ROUTES } from '../routes';

// Lazy-load all pages except HomePage (default route, should load instantly)
const AlbumDetailPage = React.lazy(() => import('../pages/AlbumDetailPage'));
const ArtistDetailPage = React.lazy(() => import('../pages/ArtistDetailPage'));
const CollectionAnalyticsPage = React.lazy(
  () => import('../pages/CollectionAnalyticsPage')
);
const CollectionPage = React.lazy(() => import('../pages/CollectionPage'));
const CratesPage = React.lazy(() => import('../pages/CratesPage'));
const PlaylistsPage = React.lazy(() => import('../pages/PlaylistsPage'));
const RankingsPage = React.lazy(() => import('../pages/RankingsPage'));
const CheckRecordPage = React.lazy(() => import('../pages/CheckRecordPage'));
const DiscardPilePage = React.lazy(() => import('../pages/DiscardPilePage'));
const DiscoveryPage = React.lazy(() => import('../pages/DiscoveryPage'));
const HistoryPage = React.lazy(() => import('../pages/HistoryPage'));
const LabelDetailPage = React.lazy(() => import('../pages/LabelDetailPage'));
const MarketplacePage = React.lazy(() => import('../pages/MarketplacePage'));
const RecommendationsPage = React.lazy(
  () => import('../pages/RecommendationsPage')
);
const ReleaseDetailsPage = React.lazy(
  () => import('../pages/ReleaseDetailsPage')
);
const ScrobblePage = React.lazy(() => import('../pages/ScrobblePage'));
const SettingsPage = React.lazy(() => import('../pages/SettingsPage'));
const StatsPage = React.lazy(() => import('../pages/StatsPage'));
const TrackDetailPage = React.lazy(() => import('../pages/TrackDetailPage'));
const WhatToPlayPage = React.lazy(() => import('../pages/WhatToPlayPage'));
const MemoryScrobblePage = React.lazy(
  () => import('../pages/MemoryScrobblePage')
);
const WrappedPage = React.lazy(() => import('../pages/WrappedPage'));

const PageLoadingFallback: React.FC = () => (
  <div className='page-loading-fallback'>
    <div className='spinner' />
  </div>
);

interface MainContentProps {
  currentPage: string;
}

const MainContent: React.FC<MainContentProps> = ({ currentPage }) => {
  // Track unique keys to force remount of detail pages when navigating to them
  const [releaseKey, setReleaseKey] = useState<string>('0');
  const [artistKey, setArtistKey] = useState<string>('0');
  const [trackKey, setTrackKey] = useState<string>('0');
  const [albumKey, setAlbumKey] = useState<string>('0');
  const [labelKey, setLabelKey] = useState<string>('0');

  useEffect(() => {
    // When navigating to detail pages, generate a new key to force remount
    // Use timestamp to always get a fresh key, ensuring the page reloads
    if (currentPage === ROUTES.RELEASE_DETAILS) {
      setReleaseKey(`release-${Date.now()}`);
    } else if (currentPage === ROUTES.ARTIST_DETAIL) {
      setArtistKey(`artist-${Date.now()}`);
    } else if (currentPage === ROUTES.TRACK_DETAIL) {
      setTrackKey(`track-${Date.now()}`);
    } else if (currentPage === ROUTES.ALBUM_DETAIL) {
      setAlbumKey(`album-${Date.now()}`);
    } else if (currentPage === ROUTES.LABEL_DETAIL) {
      setLabelKey(`label-${Date.now()}`);
    }
  }, [currentPage]);

  const renderPage = () => {
    switch (currentPage) {
      case ROUTES.HOME:
        return <HomePage />;
      case ROUTES.COLLECTION:
        return <CollectionPage />;
      case ROUTES.SCROBBLE:
        return <ScrobblePage />;
      case ROUTES.HISTORY:
        return <HistoryPage />;
      case ROUTES.SETTINGS:
        return <SettingsPage />;
      case ROUTES.RELEASE_DETAILS:
        // Use key to force remount when a different release is selected
        return <ReleaseDetailsPage key={releaseKey} />;
      case ROUTES.MARKETPLACE:
        return <MarketplacePage />;
      case ROUTES.WHAT_TO_PLAY:
        return <WhatToPlayPage />;
      case ROUTES.DISCOVERY:
        return <DiscoveryPage />;
      case ROUTES.STATS:
        return <StatsPage />;
      case ROUTES.CRATES:
        return <CratesPage />;
      case ROUTES.PLAYLISTS:
        return <PlaylistsPage />;
      case ROUTES.RANKINGS:
        return <RankingsPage />;
      case ROUTES.CHECK_RECORD:
        return <CheckRecordPage />;
      case ROUTES.DISCARD_PILE:
        return <DiscardPilePage />;
      case ROUTES.COLLECTION_ANALYTICS:
        return <CollectionAnalyticsPage />;
      case ROUTES.WRAPPED:
        return <WrappedPage />;
      case ROUTES.ARTIST_DETAIL:
        return <ArtistDetailPage key={artistKey} />;
      case ROUTES.TRACK_DETAIL:
        return <TrackDetailPage key={trackKey} />;
      case ROUTES.ALBUM_DETAIL:
        return <AlbumDetailPage key={albumKey} />;
      case ROUTES.LABEL_DETAIL:
        return <LabelDetailPage key={labelKey} />;
      case ROUTES.RECOMMENDATIONS:
        return <RecommendationsPage />;
      case ROUTES.MEMORY_SCROBBLE:
        return <MemoryScrobblePage />;
      default:
        return <HomePage />;
    }
  };

  return <Suspense fallback={<PageLoadingFallback />}>{renderPage()}</Suspense>;
};

export default MainContent;
