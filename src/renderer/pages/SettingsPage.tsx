import {
  ArrowLeftRight,
  Database,
  Eye,
  Link2,
  Music,
  Plug,
  SearchCheck,
} from 'lucide-react';
import React, { useState, useEffect } from 'react';

import './SettingsPage.page.css';

import {
  SettingsApiTokenSection,
  SettingsConnectionsSection,
  SettingsIntegrationsSection,
  SettingsFilingSection,
  SettingsMappingsSection,
  SettingsFiltersSection,
  SettingsWishlistSection,
  SettingsBackupSection,
  SettingsDataQualitySection,
} from '../components/settings';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useTabKeyNavigation } from '../hooks/useTabKeyNavigation';
import { getApiService } from '../services/api';
import { createLogger } from '../utils/logger';

const logger = createLogger('SettingsPage');

type SettingsTab =
  | 'connections'
  | 'integrations'
  | 'mappings'
  | 'data-quality'
  | 'filters'
  | 'wishlist'
  | 'backup';

interface TabConfig {
  id: SettingsTab;
  label: string;
  icon: React.ReactNode;
  description: string;
}

const TABS: TabConfig[] = [
  {
    id: 'connections',
    label: 'Connections',
    icon: <Link2 size={16} aria-hidden='true' />,
    description: 'Discogs & Last.fm accounts',
  },
  {
    id: 'integrations',
    label: 'Integrations',
    icon: <Plug size={16} aria-hidden='true' />,
    description: 'Sync & AI connections',
  },
  {
    id: 'mappings',
    label: 'Mappings',
    icon: <ArrowLeftRight size={16} aria-hidden='true' />,
    description: 'Artist, album & track mappings',
  },
  {
    id: 'data-quality',
    label: 'Data Quality',
    icon: <SearchCheck size={16} aria-hidden='true' />,
    description: 'Names counted separately that look like one',
  },
  {
    id: 'filters',
    label: 'Filters',
    icon: <Eye size={16} aria-hidden='true' />,
    description: 'Hidden items',
  },
  {
    id: 'wishlist',
    label: 'Wishlist',
    icon: <Music size={16} aria-hidden='true' />,
    description: 'Wishlist & sellers',
  },
  {
    id: 'backup',
    label: 'Backup',
    icon: <Database size={16} aria-hidden='true' />,
    description: 'Export & restore',
  },
];

// Helper to parse tab from URL hash query params
const getTabFromUrl = (): SettingsTab | null => {
  const hash = window.location.hash;
  const queryIndex = hash.indexOf('?');
  if (queryIndex === -1) return null;

  const queryString = hash.slice(queryIndex + 1);
  const params = new URLSearchParams(queryString);
  const tab = params.get('tab');

  if (tab && TABS.some(t => t.id === tab)) {
    return tab as SettingsTab;
  }
  return null;
};

const SettingsPage: React.FC = () => {
  const { state } = useApp();
  const { authStatus } = useAuth();
  const handleTabKeyDown = useTabKeyNavigation();

  // Initialize with URL tab param or default to 'connections'
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    return getTabFromUrl() || 'connections';
  });

  // Badge counts for tabs
  const [mappingsCount, setMappingsCount] = useState(0);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [dataQualityCount, setDataQualityCount] = useState(0);

  const api = getApiService(state.serverUrl);

  // Listen for hash changes to handle tab parameter
  useEffect(() => {
    const handleHashChange = () => {
      const tabFromUrl = getTabFromUrl();
      if (tabFromUrl) {
        setActiveTab(tabFromUrl);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Load badge counts
  useEffect(() => {
    const loadCounts = async () => {
      try {
        // Load mappings count
        const mappingsData = await api.getArtistMappings();
        const [discoveryAlbums, discoveryArtists, trackMappings, mbidMappings] =
          await Promise.all([
            api.getDiscoveryAlbumMappings(),
            api.getDiscoveryArtistMappings(),
            api.getTrackMappings(),
            api.getArtistMbidMappings(),
          ]);
        setMappingsCount(
          mappingsData.stats.totalMappings +
            discoveryAlbums.length +
            discoveryArtists.length +
            trackMappings.length +
            mbidMappings.mappings.length
        );

        // Load hidden counts
        const [hiddenAlbums, hiddenArtists] = await Promise.all([
          api.getHiddenAlbums(),
          api.getHiddenArtists(),
        ]);
        setHiddenCount(hiddenAlbums.length + hiddenArtists.length);
      } catch (error) {
        logger.warn('Failed to load settings counts', error);
      }
    };

    loadCounts();
  }, [api, authStatus.discogs.authenticated]);

  // Open Data Quality issues; a scan of the whole history, so on its own
  useEffect(() => {
    api
      .getDataQuality()
      .then(report => setDataQualityCount(report.open.length))
      .catch(error => logger.warn('Failed to load data quality count', error));
  }, [api]);

  const getBadgeCount = (tabId: SettingsTab): number | null => {
    switch (tabId) {
      case 'mappings':
        return mappingsCount > 0 ? mappingsCount : null;
      case 'filters':
        return hiddenCount > 0 ? hiddenCount : null;
      case 'data-quality':
        return dataQualityCount > 0 ? dataQualityCount : null;
      default:
        return null;
    }
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'connections':
        return (
          <>
            <SettingsConnectionsSection api={api} />
            <SettingsApiTokenSection />
          </>
        );
      case 'integrations':
        return <SettingsIntegrationsSection api={api} />;
      case 'mappings':
        return (
          <>
            <SettingsMappingsSection api={api} />
            <SettingsFilingSection api={api} />
          </>
        );
      case 'data-quality':
        return (
          <SettingsDataQualitySection
            api={api}
            onOpenCount={setDataQualityCount}
          />
        );
      case 'filters':
        return <SettingsFiltersSection api={api} />;
      case 'wishlist':
        return <SettingsWishlistSection api={api} />;
      case 'backup':
        return <SettingsBackupSection api={api} />;
      default:
        return null;
    }
  };

  return (
    <div className='settings-page'>
      {/* Header */}
      <div className='settings-header-card'>
        <h1>Settings</h1>
        <p className='settings-page-description'>
          Configure your connections, integrations, mappings, and preferences
        </p>
      </div>

      {/* Tab Navigation */}
      <div className='settings-tabs-container'>
        <div
          className='settings-tabs'
          role='tablist'
          aria-label='Settings sections'
        >
          {TABS.map(tab => {
            const badgeCount = getBadgeCount(tab.id);
            return (
              <button
                key={tab.id}
                role='tab'
                className={`settings-tab ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={handleTabKeyDown}
                aria-selected={activeTab === tab.id}
                tabIndex={activeTab === tab.id ? 0 : -1}
              >
                <span className='settings-tab-icon'>{tab.icon}</span>
                <span className='settings-tab-label'>{tab.label}</span>
                {badgeCount !== null && (
                  <span className='settings-tab-badge'>{badgeCount}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div className='settings-tab-content'>{renderTabContent()}</div>
    </div>
  );
};

export default SettingsPage;
