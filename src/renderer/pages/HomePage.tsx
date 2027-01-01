import {
  ArrowRight,
  BarChart3,
  Clock,
  Disc3,
  Flame,
  Mic2,
  Music,
  Radio,
  Target,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';

import './HomePage.page.css';

import {
  DashboardData,
  MilestoneInfo,
  OnThisDayResult,
} from '../../shared/types';
import { CheckRecordSearch } from '../components/checkRecord/CheckRecordSearch';
import {
  ConnectionStatus,
  DashboardStatCard,
  MonthlyHighlights,
  QuickActionsGrid,
  RecentAlbums,
  StatDetailsModal,
} from '../components/dashboard';
import { StatType } from '../components/dashboard/StatDetailsModal';
import { SetupProgress } from '../components/SetupProgress';
import { CalendarHeatmap } from '../components/stats/CalendarHeatmap';
import { MilestoneProgress } from '../components/stats/MilestoneProgress';
import { OnThisDay } from '../components/stats/OnThisDay';
import { rankingsHref } from '../components/stats/rankingLinks';
import { Button } from '../components/ui/Button';
import { ErrorState } from '../components/ui/EmptyState';
import { StatCardSkeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ROUTES, navigate } from '../routes';
import { getApiService } from '../services/api';
import { statsApi } from '../services/statsApi';
import { getTimezoneOffset } from '../utils/dateUtils';

const HomePage: React.FC = () => {
  const { authStatus, setAuthStatus } = useAuth();
  const { state } = useApp();

  const [serverStatus, setServerStatus] = useState<
    'checking' | 'connected' | 'error'
  >('checking');
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(
    null
  );
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [heatmapData, setHeatmapData] = useState<
    Array<{ date: string; count: number }>
  >([]);
  const [milestoneData, setMilestoneData] = useState<MilestoneInfo | null>(
    null
  );
  const [onThisDayData, setOnThisDayData] = useState<OnThisDayResult | null>(
    null
  );
  const [hasSyncedHistory, setHasSyncedHistory] = useState(false);
  const [secondaryDataLoaded, setSecondaryDataLoaded] = useState(false);

  // Stat details modal state
  const [statDetailsOpen, setStatDetailsOpen] = useState(false);
  const [selectedStat, setSelectedStat] = useState<StatType | null>(null);

  const openStatDetails = (statType: StatType) => {
    setSelectedStat(statType);
    setStatDetailsOpen(true);
  };

  const closeStatDetails = () => {
    setStatDetailsOpen(false);
  };

  // Check server connection and load auth status
  useEffect(() => {
    checkServerAndAuth();
  }, [state.serverUrl]);

  // Load dashboard data when server is connected and we have auth
  useEffect(() => {
    if (serverStatus === 'connected') {
      loadDashboardData();
    }
  }, [
    serverStatus,
    authStatus.discogs.authenticated,
    authStatus.lastfm.authenticated,
  ]);

  // Load secondary data (heatmap, milestones) after dashboard renders - non-blocking
  useEffect(() => {
    if (dashboardData && !secondaryDataLoaded) {
      loadSecondaryData();
    }
  }, [dashboardData, secondaryDataLoaded]);

  const checkServerAndAuth = async () => {
    try {
      setServerStatus('checking');
      const api = getApiService(state.serverUrl);

      // Check server health
      await api.healthCheck();
      setServerStatus('connected');

      // Get auth status
      const status = await api.getAuthStatus();
      setAuthStatus(status);

      // Check sync status for setup progress
      try {
        const syncData = await api.getHistorySyncStatus();
        setHasSyncedHistory(
          syncData.storage.totalScrobbles > 0 ||
            syncData.sync.status === 'completed'
        );
      } catch {
        // Non-critical — leave hasSyncedHistory as false
      }
    } catch {
      setServerStatus('error');
    }
  };

  const loadDashboardData = async () => {
    try {
      setDashboardLoading(true);
      setDashboardError(null);
      setSecondaryDataLoaded(false);
      const api = getApiService(state.serverUrl);

      // Load only critical dashboard data first for fast initial render
      const dashboard = await api.getDashboard();
      setDashboardData(dashboard);
    } catch (error) {
      setDashboardError(
        error instanceof Error ? error.message : 'Failed to load dashboard'
      );
    } finally {
      setDashboardLoading(false);
    }
  };

  // Load secondary data (heatmap, milestones) non-blocking after dashboard renders
  const loadSecondaryData = async () => {
    const api = getApiService(state.serverUrl);

    // Load heatmap and milestones in parallel, but don't block on failures
    const [heatmap, milestones, onThisDay] = await Promise.all([
      loadHeatmapData(api),
      loadMilestoneData(api),
      loadOnThisDayData(api),
    ]);

    setHeatmapData(heatmap);
    setMilestoneData(milestones);
    setOnThisDayData(onThisDay);
    setSecondaryDataLoaded(true);
  };

  const loadHeatmapData = async (
    api: ReturnType<typeof getApiService>
  ): Promise<Array<{ date: string; count: number }>> => {
    try {
      // Use correct endpoint path: /stats/heatmap (not /stats/calendar-heatmap)
      const response = await api['api'].get('/stats/heatmap');
      return response.data.data || [];
    } catch {
      return [];
    }
  };

  const loadMilestoneData = async (
    api: ReturnType<typeof getApiService>
  ): Promise<MilestoneInfo | null> => {
    try {
      const response = await api['api'].get('/stats/milestones');
      return response.data.data || null;
    } catch {
      return null;
    }
  };

  const loadOnThisDayData = async (
    _api: ReturnType<typeof getApiService>
  ): Promise<OnThisDayResult | null> => {
    try {
      const response = await statsApi.getOnThisDay();
      return response.success && response.data ? response.data : null;
    } catch {
      return null;
    }
  };

  const formatNumber = (n: number): string => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(0)}K`;
    return n.toLocaleString();
  };

  // Determine if user has completed onboarding
  const isOnboarded =
    authStatus.discogs.authenticated && authStatus.lastfm.authenticated;

  // If not onboarded, show the onboarding view
  if (!isOnboarded && serverStatus === 'connected') {
    return (
      <div className='dashboard'>
        <ConnectionStatus
          authStatus={authStatus}
          serverConnected={true}
          isLoading={false}
        />

        <div className='dashboard-empty'>
          <div className='dashboard-empty-icon'>
            <Music size={48} aria-hidden='true' />
          </div>
          <h2>Welcome to RecordScrobbles</h2>
          <p>
            Connect your Discogs and Last.fm accounts to start tracking your
            vinyl listening habits.
          </p>
          <Button type='button' onClick={() => navigate('/settings')}>
            Connect Accounts
          </Button>
        </div>

        <div className='dashboard-section'>
          <h3 className='dashboard-section-header'>How It Works</h3>
          <div className='dashboard-highlights-grid'>
            <div className='dashboard-highlights-column'>
              <h4 className='dashboard-highlights-title'>1. Connect</h4>
              <p className='dashboard-section-subtitle'>
                Link your Discogs collection and Last.fm profile.
              </p>
            </div>
            <div className='dashboard-highlights-column'>
              <h4 className='dashboard-highlights-title'>2. Scrobble</h4>
              <p className='dashboard-section-subtitle'>
                Select albums from your collection to log what you&apos;re
                listening to.
              </p>
            </div>
            <div className='dashboard-highlights-column'>
              <h4 className='dashboard-highlights-title'>3. Discover</h4>
              <p className='dashboard-section-subtitle'>
                Get insights about your listening habits and discover patterns.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Loading state
  if (dashboardLoading) {
    return (
      <div className='dashboard'>
        <div className='dashboard-stats-row'>
          <StatCardSkeleton count={5} />
        </div>
      </div>
    );
  }

  // Error state
  if (dashboardError) {
    return (
      <div className='dashboard'>
        <ErrorState
          description={dashboardError}
          actions={[{ label: 'Try Again', onClick: loadDashboardData }]}
        />
      </div>
    );
  }

  const quickStats = dashboardData?.quickStats;

  return (
    <div className='dashboard'>
      {/* Connection Status (collapsed when all connected) */}
      <ConnectionStatus
        authStatus={authStatus}
        serverConnected={serverStatus === 'connected'}
        isLoading={serverStatus === 'checking'}
      />

      {/* Setup Progress Banner (auto-hides when complete) */}
      <SetupProgress
        authStatus={authStatus}
        hasSyncedHistory={hasSyncedHistory}
      />

      {/* Check a Record: "do I have this?" from the first screen */}
      {authStatus.discogs.authenticated && (
        <div className='dashboard-section dashboard-check-record'>
          <h3 className='dashboard-section-header'>Holding a record?</h3>
          <p className='dashboard-section-subtitle'>
            Check whether you own it, want it, or traded it in.
          </p>
          <CheckRecordSearch variant='home' />
        </div>
      )}

      {/* Quick Stats Row */}
      {quickStats && (
        <section>
          <div className='dashboard-section-header-row'>
            <h3 className='dashboard-section-header'>Your listening</h3>
            <Button
              type='button'
              variant='ghost'
              size='small'
              iconRight={<ArrowRight size={16} aria-hidden='true' />}
              onClick={() => navigate(ROUTES.STATS)}
            >
              View stats
            </Button>
          </div>
          <div className='dashboard-stats-row'>
            <DashboardStatCard
              icon={<Flame size={20} aria-hidden='true' />}
              value={quickStats.currentStreak}
              label='Day Streak'
              subValue={
                quickStats.longestStreak > quickStats.currentStreak
                  ? `Best: ${quickStats.longestStreak}`
                  : undefined
              }
              onClick={() => navigate(ROUTES.STATS)}
            />
            <DashboardStatCard
              icon={<BarChart3 size={20} aria-hidden='true' />}
              value={formatNumber(quickStats.scrobblesThisMonth)}
              label='This Month'
              subValue={`Avg: ${formatNumber(quickStats.averageMonthlyScrobbles)}`}
              onClick={() => navigate(rankingsHref('albums', 'month'))}
            />
            <DashboardStatCard
              icon={<Mic2 size={20} aria-hidden='true' />}
              value={quickStats.newArtistsThisMonth}
              label='New Artists'
              subValue='This month'
              onClick={() => openStatDetails('new-artists')}
            />
            <DashboardStatCard
              icon={<Disc3 size={20} aria-hidden='true' />}
              value={`${quickStats.collectionCoverageThisMonth}%`}
              label='Collection Played'
              subValue='This month'
              onClick={() => navigate(ROUTES.STATS)}
            />
            <DashboardStatCard
              icon={<Clock size={20} aria-hidden='true' />}
              value={`${quickStats.listeningHoursThisMonth}h`}
              label='Listening Time'
              subValue='This month'
              onClick={() => navigate(ROUTES.STATS)}
            />
            <DashboardStatCard
              icon={<Target size={20} aria-hidden='true' />}
              value={formatNumber(quickStats.totalScrobbles)}
              label='All Time'
              subValue={
                quickStats.nextMilestone
                  ? `Next: ${formatNumber(quickStats.nextMilestone)}`
                  : undefined
              }
              onClick={() => navigate(ROUTES.STATS)}
            />
          </div>
        </section>
      )}

      {/* Quick Actions */}
      {dashboardData?.quickActions && (
        <QuickActionsGrid actions={dashboardData.quickActions} />
      )}

      {/* Main Content Grid */}
      <div className='dashboard-grid'>
        {/* Recent Albums */}
        {dashboardData?.recentAlbums &&
          dashboardData.recentAlbums.length > 0 && (
            <RecentAlbums
              albums={dashboardData.recentAlbums}
              timezone={getTimezoneOffset()}
            />
          )}

        {/* Monthly Highlights */}
        {((dashboardData?.monthlyTopArtists &&
          dashboardData.monthlyTopArtists.length > 0) ||
          (dashboardData?.monthlyTopAlbums &&
            dashboardData.monthlyTopAlbums.length > 0)) && (
          <MonthlyHighlights
            artists={dashboardData.monthlyTopArtists || []}
            albums={dashboardData.monthlyTopAlbums || []}
          />
        )}

        {/* On This Day */}
        {onThisDayData && (
          <div className='dashboard-section dashboard-grid-full'>
            <OnThisDay data={onThisDayData} />
          </div>
        )}

        {/* Calendar Heatmap */}
        {heatmapData.length > 0 && (
          <div className='dashboard-section dashboard-grid-full'>
            <CalendarHeatmap
              data={heatmapData}
              year={new Date().getFullYear()}
            />
          </div>
        )}

        {/* Milestone Progress */}
        {milestoneData && (
          <div className='dashboard-section dashboard-grid-full'>
            <MilestoneProgress milestones={milestoneData} />
          </div>
        )}
      </div>

      {/* Empty state if no data */}
      {!dashboardData?.recentAlbums?.length &&
        !dashboardData?.monthlyTopArtists?.length &&
        !heatmapData.length && (
          <div className='dashboard-empty'>
            <div className='dashboard-empty-icon'>
              <Radio size={48} aria-hidden='true' />
            </div>
            <h2>No listening data yet</h2>
            <p>
              Start scrobbling your vinyl collection to see your listening
              activity here.
            </p>
            <Button type='button' onClick={() => navigate('/collection')}>
              Browse Collection
            </Button>
          </div>
        )}

      {/* Stat Details Modal */}
      {selectedStat && (
        <StatDetailsModal
          isOpen={statDetailsOpen}
          onClose={closeStatDetails}
          statType={selectedStat}
        />
      )}
    </div>
  );
};

export default HomePage;
