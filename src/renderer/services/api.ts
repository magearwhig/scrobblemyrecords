import axios, { AxiosInstance } from 'axios';

import {
  GenreAnswer,
  ListenedTrack,
  AddDiscardPileItemRequest,
  AlbumIdentifier,
  AlbumLabelInfo,
  AlbumLabelStatus,
  AlbumMapping,
  AlbumPlayCountResponse,
  AlbumTracklistMatch,
  ApiResponse,
  ArtistDisambiguationStatus,
  ArtistFilingOverride,
  ArtistFilingRow,
  ArtistMapping,
  ArtistMbidMapping,
  AuthStatus,
  AutoBackupInfo,
  BackupExportOptions,
  BackupImportOptions,
  BackupImportPreview,
  BackupImportResult,
  BackupPreview,
  BackupSettings,
  BuyingShortlist,
  CollectionArtist,
  CollectionFilterPreset,
  CollectionItem,
  CompoundArtistCandidate,
  Crate,
  CrateEvaluation,
  CrateInput,
  CratePatch,
  CrateRule,
  CrateSort,
  CrateSuggestionsResponse,
  CrateSummary,
  CrateTemplate,
  DashboardData,
  DataQualityAppliedFix,
  DataQualityBulkApplyResult,
  DataQualityBulkUndoResult,
  DataQualityJudgeStatus,
  DataQualityReport,
  DiscardPileItem,
  DiscardPileStats,
  DiscogsCollectionProgress,
  DiscogsPressingsSummary,
  DiscogsRelease,
  DiscogsUserIdentity,
  DurationLookupResult,
  EmbeddingStatus,
  EnrichedWishlistItem,
  EntireCollectionResponse,
  ExcludedArtistResponse,
  ExcludedHistoryArtist,
  ExclusionSuggestion,
  ExportSnapshotMeta,
  ForgottenArtist,
  ForgottenTrack,
  HiddenAlbum,
  HiddenArtist,
  HiddenRelease,
  LabelMonitoringSettings,
  LabelRelease,
  LabelScanStatus,
  LastFmConnectionTestResult,
  LastFmRecentTrack,
  LastFmSessionKeyInfo,
  LastFmTopArtist,
  LastFmTopTrack,
  LocalWantItem,
  MarketplaceStats,
  MissingAlbum,
  MissingArtist,
  MonitoredLabel,
  MonitoredMoveResult,
  MonitoredSeller,
  MonitoredWebsite,
  MusicBrainzArtistMatch,
  NewReleaseSyncStatus,
  Playlist,
  PlaylistEvaluation,
  PlaylistInput,
  PlaylistPatch,
  PlaylistSummary,
  PocketListOptions,
  RecommendationResult,
  RecommendationSettings,
  RecordCheckResult,
  RecordStoreFilingJobStatus,
  RecordStoreFilingStatus,
  ReleaseCacheRefreshStatus,
  ReleaseTrackingSyncStatus,
  ReleaseVersion,
  SavedCollection,
  SavedCollectionTrack,
  ScrobbleArtistMapping,
  ScrobbleArtistMappingStats,
  ScrobbleSession,
  ScrobbleSessionPage,
  ScrobbleTrack,
  SellerMatch,
  SellerMatchesResponse,
  SellerMonitoringSettings,
  SellerScanStatus,
  SuggestionResult,
  SuggestionSettings,
  SyncSettings,
  SyncStatus,
  TrackedRelease,
  TrackMapping,
  TrackSearchResult,
  UnresolvedAlbumLookup,
  UnresolvedArtistAlbumSuggestions,
  UnresolvedHistoryPage,
  UnresolvedHistorySummary,
  UnresolvedTrackResolution,
  UpdateDiscardPileItemRequest,
  WebsiteItem,
  WebsiteMonitoringSettings,
  WebsiteScanStatus,
  WishlistNewRelease,
  WishlistPriceRefreshStatus,
  WishlistPriorityChange,
  WishlistPrioritySnapshot,
  WishlistSettings,
  WishlistSyncStatus,
  WrappedData,
} from '../../shared/types';
import { compoundMappingsChanged } from '../utils/compoundMappingEvents';
import {
  filenameFromContentDisposition,
  readBlobText,
} from '../utils/downloadBlob';
import { createLogger } from '../utils/logger';

import { getApiToken } from './apiToken';
import { defaultServerUrl } from './serverUrl';

const log = createLogger('ApiService');

class ApiService {
  private api: AxiosInstance;
  private baseUrl: string;

  constructor(baseUrl: string = defaultServerUrl()) {
    this.baseUrl = baseUrl;
    this.api = axios.create({
      baseURL: `${baseUrl}/api/v1`,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Request interceptor: attach the API token (when the backend requires one)
    // and log. Read per-request rather than captured at construction, so a
    // token entered after startup takes effect without a reload.
    this.api.interceptors.request.use(
      config => {
        const token = getApiToken();
        if (token) {
          config.headers.set('Authorization', `Bearer ${token}`);
        }
        log.debug(`API Request: ${config.method?.toUpperCase()} ${config.url}`);
        return config;
      },
      error => {
        log.error('API Request Error', error);
        return Promise.reject(error);
      }
    );

    // Response interceptor for error handling
    this.api.interceptors.response.use(
      response => {
        return response;
      },
      error => {
        log.error('API Response Error', {
          code: error.code,
          message: error.message,
        });
        if (error.code === 'ECONNREFUSED') {
          throw new Error(
            'Unable to connect to server. Please ensure the backend is running.'
          );
        }
        throw error;
      }
    );
  }

  // Health check
  async healthCheck(): Promise<{ status: string; timestamp: string }> {
    // Health endpoint is at root level, not under /api/v1
    const response = await axios.get(`${this.baseUrl}/health`);
    return response.data;
  }

  // Authentication methods
  async getAuthStatus(): Promise<AuthStatus> {
    const response = await this.api.get('/auth/status');
    return response.data.data;
  }

  async saveDiscogsToken(token: string, username?: string): Promise<void> {
    await this.api.post('/auth/discogs/token', { token, username });
  }

  async testDiscogsConnection(): Promise<DiscogsUserIdentity> {
    const response = await this.api.get('/auth/discogs/test');
    return response.data.data;
  }

  async getLastfmAuthUrl(apiKey?: string): Promise<string> {
    const params = apiKey ? { apiKey } : {};
    const response = await this.api.get('/auth/lastfm/auth-url', {
      params,
    });
    return response.data.data.authUrl;
  }

  async handleLastfmCallback(token: string): Promise<{ username: string }> {
    const response = await this.api.post('/auth/lastfm/callback', { token });
    return response.data.data;
  }

  async testLastfmConnection(): Promise<LastFmConnectionTestResult> {
    const response = await this.api.get('/auth/lastfm/test');
    return response.data.data;
  }

  async getLastfmSessionKey(): Promise<LastFmSessionKeyInfo> {
    const response = await this.api.get('/auth/lastfm/session-key');
    return response.data.data;
  }

  async getLastfmRecentScrobbles(
    limit: number = 10
  ): Promise<LastFmRecentTrack[]> {
    const response = await this.api.get('/auth/lastfm/recent-scrobbles', {
      params: { limit },
    });
    return response.data.data;
  }

  async getLastfmTopTracks(
    period: string = '7day',
    limit: number = 10
  ): Promise<LastFmTopTrack[]> {
    const response = await this.api.get('/auth/lastfm/top-tracks', {
      params: { period, limit },
    });
    return response.data.data;
  }

  async getLastfmTopArtists(
    period: string = '7day',
    limit: number = 10
  ): Promise<LastFmTopArtist[]> {
    const response = await this.api.get('/auth/lastfm/top-artists', {
      params: { period, limit },
    });
    return response.data.data;
  }

  async clearAuth(): Promise<void> {
    await this.api.post('/auth/clear');
  }

  async getUserPreferences(): Promise<{
    defaultTimestamp: 'now' | 'custom';
    batchSize: number;
    autoScrobble: boolean;
    historyDefaultTab?: 'sessions' | 'lastfm';
    collectionPresets?: CollectionFilterPreset[];
  }> {
    const response = await this.api.get('/auth/preferences');
    return response.data.data;
  }

  async updateUserPreferences(updates: {
    historyDefaultTab?: 'sessions' | 'lastfm';
    collectionPresets?: CollectionFilterPreset[];
  }): Promise<void> {
    await this.api.patch('/auth/preferences', updates);
  }

  // OAuth methods
  async getDiscogsAuthUrl(): Promise<string> {
    const response = await this.api.get('/auth/discogs/auth-url');
    return response.data.data.authUrl;
  }

  // Collection methods
  async getUserCollection(
    username: string,
    page: number = 1,
    perPage: number = 50,
    forceReload: boolean = false
  ): Promise<ApiResponse<CollectionItem[]>> {
    const response = await this.api.get(`/collection/${username}`, {
      params: { page, per_page: perPage, force_reload: forceReload },
    });
    return response.data;
  }

  async getEntireCollection(
    username: string,
    forceReload: boolean = false
  ): Promise<EntireCollectionResponse> {
    const response = await this.api.get(`/collection/${username}/all`, {
      params: { force_reload: forceReload },
    });
    return response.data;
  }

  async searchCollection(
    username: string,
    query: string
  ): Promise<CollectionItem[]> {
    const response = await this.api.get(`/collection/${username}/search`, {
      params: { q: query },
    });
    return response.data.data;
  }

  async searchCollectionPaginated(
    username: string,
    query: string,
    page: number = 1,
    perPage: number = 50
  ): Promise<{
    items: CollectionItem[];
    total: number;
    totalPages: number;
    page: number;
    perPage: number;
  }> {
    const response = await this.api.get(
      `/collection/${username}/search-paginated`,
      {
        params: { q: query, page, per_page: perPage },
      }
    );
    return {
      items: response.data.data,
      total: response.data.pagination.total,
      totalPages: response.data.pagination.pages,
      page: response.data.pagination.page,
      perPage: response.data.pagination.per_page,
    };
  }

  async preloadCollection(username: string): Promise<void> {
    await this.api.post(`/collection/${username}/preload`);
  }

  async getReleaseDetails(releaseId: number): Promise<DiscogsRelease> {
    const response = await this.api.get(`/collection/release/${releaseId}`);
    return response.data.data;
  }

  /** Fetch a release's details from Discogs again */
  async refreshRelease(releaseId: number): Promise<DiscogsRelease> {
    const response = await this.api.post(
      `/collection/release/${releaseId}/refresh`
    );
    return response.data.data;
  }

  /** Whether this exact release is in the collection */
  async isReleaseOwned(releaseId: number): Promise<boolean> {
    const response = await this.api.get(
      `/collection/release/${releaseId}/owned`
    );
    return response.data.data.owned === true;
  }

  async getCacheProgress(username: string): Promise<DiscogsCollectionProgress> {
    const response = await this.api.get(`/collection/${username}/progress`);
    return response.data.data;
  }

  async clearCollectionCache(): Promise<void> {
    await this.api.delete('/collection/cache');
  }

  async checkForNewItems(username: string): Promise<{
    success: boolean;
    data?: {
      newItemsCount: number;
      latestCacheDate?: string;
      latestDiscogsDate?: string;
    };
    error?: string;
  }> {
    const response = await this.api.get(`/collection/${username}/check-new`);
    return response.data;
  }

  async updateCacheWithNewItems(username: string): Promise<{
    success: boolean;
    data?: {
      newItemsAdded: number;
    };
    error?: string;
  }> {
    const response = await this.api.post(`/collection/${username}/update-new`);
    return response.data;
  }

  // Scrobbling methods
  async scrobbleTrack(track: ScrobbleTrack): Promise<void> {
    await this.api.post('/scrobble/track', track);
  }

  async scrobbleBatch(
    tracks: ScrobbleTrack[],
    baseTimestamp?: number,
    collectionRelease?: {
      releaseId: number;
      artist: string;
      album: string;
    }
  ): Promise<{
    success: number;
    failed: number;
    ignored: number;
    errors: string[];
    failedTracks: ScrobbleTrack[];
    sessionId: string;
  }> {
    const response = await this.api.post(
      '/scrobble/batch',
      {
        tracks,
        baseTimestamp,
        collectionRelease,
      },
      {
        timeout: 300000, // 5 minutes — each track can take 10s+ with Last.fm retries
      }
    );
    return response.data.data.results;
  }

  async getScrobbleProgress(sessionId: string): Promise<{
    sessionId: string;
    status: string;
    progress?: {
      current: number;
      total: number;
      success: number;
      failed: number;
      ignored: number;
    };
    error?: string;
  }> {
    const response = await this.api.get(`/scrobble/progress/${sessionId}`);
    return response.data.data;
  }

  async prepareTracksFromRelease(
    release: DiscogsRelease,
    selectedTracks?: number[],
    startTime?: number,
    /** Tracks to scrobble as their parts (see Track.subTracks) */
    splitTracks?: number[]
  ): Promise<{
    tracks: ScrobbleTrack[];
    release: DiscogsRelease;
    startTime: number;
    totalDuration: number;
  }> {
    const response = await this.api.post('/scrobble/prepare-from-release', {
      release,
      selectedTracks,
      splitTracks,
      startTime,
    });
    return response.data.data;
  }

  async getScrobbleHistory(): Promise<ScrobbleSession[]> {
    const response = await this.api.get('/scrobble/history');
    return response.data.data;
  }

  /** One page of local sessions, newest first, optionally searched */
  async getScrobbleHistoryPage(opts: {
    offset: number;
    limit: number;
    q?: string;
  }): Promise<ScrobbleSessionPage> {
    const response = await this.api.get('/scrobble/history', {
      params: {
        offset: opts.offset,
        limit: opts.limit,
        q: opts.q || undefined,
      },
    });
    return response.data.data;
  }

  async getScrobbleSession(sessionId: string): Promise<ScrobbleSession> {
    const response = await this.api.get(`/scrobble/session/${sessionId}`);
    return response.data.data;
  }

  async deleteScrobbleSession(sessionId: string): Promise<{ message: string }> {
    const response = await this.api.delete(`/scrobble/session/${sessionId}`);
    return response.data.data;
  }

  async resubmitScrobbleSession(sessionId: string): Promise<{
    message: string;
    results: {
      success: number;
      failed: number;
      ignored: number;
      errors: string[];
    };
  }> {
    const response = await this.api.post(
      `/scrobble/session/${sessionId}/resubmit`
    );
    return response.data.data;
  }

  async resubmitSessionTrack(
    sessionId: string,
    trackIndex: number
  ): Promise<{
    trackIndex: number;
    scrobbleStatus: string;
    message: string;
    session: {
      status: string;
      progress: { success: number; failed: number; ignored: number };
    };
  }> {
    const response = await this.api.post(
      `/scrobble/session/${sessionId}/resubmit-track/${trackIndex}`
    );
    return response.data.data;
  }

  // Artist mapping methods
  async getArtistMappings(): Promise<{
    mappings: ScrobbleArtistMapping[];
    stats: ScrobbleArtistMappingStats;
  }> {
    const response = await this.api.get('/artist-mappings');
    return response.data.data;
  }

  async addArtistMapping(
    discogsName: string,
    lastfmName: string
  ): Promise<{
    message: string;
    discogsName: string;
    lastfmName: string;
  }> {
    const response = await this.api.post('/artist-mappings', {
      discogsName,
      lastfmName,
    });
    return response.data.data;
  }

  async updateArtistMapping(
    discogsName: string,
    lastfmName: string
  ): Promise<{
    message: string;
    discogsName: string;
    lastfmName: string;
  }> {
    const response = await this.api.put(
      `/artist-mappings/${encodeURIComponent(discogsName)}`,
      {
        lastfmName,
      }
    );
    return response.data.data;
  }

  async removeArtistMapping(discogsName: string): Promise<{
    message: string;
    discogsName: string;
  }> {
    const response = await this.api.delete(
      `/artist-mappings/${encodeURIComponent(discogsName)}`
    );
    return response.data.data;
  }

  async lookupArtistMapping(discogsName: string): Promise<{
    discogsName: string;
    lastfmName: string;
    hasMapping: boolean;
    isOriginal: boolean;
  }> {
    const response = await this.api.get(
      `/artist-mappings/lookup/${encodeURIComponent(discogsName)}`
    );
    return response.data.data;
  }

  async importArtistMappings(mappings: ScrobbleArtistMapping[]): Promise<{
    message: string;
    imported: number;
    skipped: number;
    errors: string[];
  }> {
    const response = await this.api.post('/artist-mappings/import', {
      mappings,
    });
    return response.data.data;
  }

  async exportArtistMappings(): Promise<{
    mappings: ScrobbleArtistMapping[];
    version: string;
    lastUpdated: number;
  }> {
    const response = await this.api.get('/artist-mappings/export');
    return response.data;
  }

  async clearArtistMappings(): Promise<{
    message: string;
  }> {
    const response = await this.api.delete('/artist-mappings');
    return response.data.data;
  }

  async getArtistMappingStats(): Promise<ScrobbleArtistMappingStats> {
    const response = await this.api.get('/artist-mappings/stats');
    return response.data.data;
  }

  async getArtistMappingSuggestions(username: string): Promise<{
    suggestions: Array<{
      artist: string;
      localScrobbles: number;
      suggestedMapping: string;
    }>;
    total: number;
  }> {
    const response = await this.api.get('/artist-mappings/suggestions', {
      params: { username },
    });
    return response.data.data;
  }

  async backfillAlbumCovers(username: string): Promise<{
    message: string;
    updatedSessions: number;
    updatedTracks: number;
    totalSessions: number;
  }> {
    const response = await this.api.post('/scrobble/backfill-covers', {
      username,
    });
    return response.data.data;
  }

  // ============================================
  // Compound artist mapping methods
  // ============================================

  // Album labels: labels looked up for albums you don't own, and your
  // corrections to them

  async getAlbumLabel(
    artist: string,
    album: string
  ): Promise<AlbumLabelInfo | null> {
    const response = await this.api.get('/album-labels', {
      params: { artist, album },
    });
    return response.data.data;
  }

  async getAlbumLabelStatus(): Promise<AlbumLabelStatus> {
    const response = await this.api.get('/album-labels/status');
    return response.data.data;
  }

  /** Set an album's labels yourself; [] counts it on no label */
  async setAlbumLabel(
    artist: string,
    album: string,
    labels: string[]
  ): Promise<void> {
    await this.api.put('/album-labels', { artist, album, labels });
  }

  /** Go back to the looked-up label */
  async clearAlbumLabel(artist: string, album: string): Promise<void> {
    await this.api.delete('/album-labels', { params: { artist, album } });
  }

  async confirmAlbumLabel(artist: string, album: string): Promise<void> {
    await this.api.post('/album-labels/confirm', { artist, album });
  }

  async rejectAlbumLabel(artist: string, album: string): Promise<void> {
    await this.api.post('/album-labels/reject', { artist, album });
  }

  /** The genres an album's plays count in; without an album, the artist's */
  async getGenres(artist: string, album?: string): Promise<GenreAnswer> {
    const response = await this.api.get('/genres', {
      params: { artist, album },
    });
    return response.data.data;
  }

  /** Set the genres of an album, or of everything by an artist */
  async setGenres(
    artist: string,
    album: string | undefined,
    genres: string[]
  ): Promise<void> {
    await this.api.put('/genres', { artist, album, genres });
  }

  /** Go back to the genres found */
  async clearGenres(artist: string, album?: string): Promise<void> {
    await this.api.delete('/genres', { params: { artist, album } });
  }

  async getCompoundArtistMappings(): Promise<{
    mappings: Array<{
      compoundName: string;
      components: string[];
      autoDetected: boolean;
      createdAt: number;
    }>;
    total: number;
  }> {
    const response = await this.api.get('/compound-artist-mappings');
    return response.data.data;
  }

  async addCompoundArtistMapping(
    compoundName: string,
    components: string[]
  ): Promise<{ message: string; compoundName: string; components: string[] }> {
    const response = await this.api.post('/compound-artist-mappings', {
      compoundName,
      components,
    });
    compoundMappingsChanged();
    return response.data.data;
  }

  async deleteCompoundArtistMapping(
    compoundName: string
  ): Promise<{ message: string; compoundName: string }> {
    const response = await this.api.delete(
      `/compound-artist-mappings/${encodeURIComponent(compoundName)}`
    );
    compoundMappingsChanged();
    return response.data.data;
  }

  /** Credits of several artists you could split; nothing is split here */
  async getCompoundArtistCandidates(): Promise<CompoundArtistCandidate[]> {
    const response = await this.api.get('/compound-artist-mappings/candidates');
    return response.data.data.candidates;
  }

  /** Never split this credit, and stop suggesting it */
  async dismissCompoundArtist(compoundName: string): Promise<void> {
    await this.api.post('/compound-artist-mappings/dismiss', { compoundName });
    compoundMappingsChanged();
  }

  // ============================================
  // Suggestion methods
  // ============================================

  async getSuggestions(count: number = 5): Promise<SuggestionResult[]> {
    const response = await this.api.get('/suggestions', {
      params: { count },
    });
    return response.data.data;
  }

  async dismissSuggestion(albumId: number): Promise<void> {
    await this.api.post('/suggestions/dismiss', { albumId });
  }

  async refreshSuggestions(): Promise<void> {
    await this.api.post('/suggestions/refresh');
  }

  async getSuggestionSettings(): Promise<SuggestionSettings> {
    const response = await this.api.get('/suggestions/settings');
    return response.data.data;
  }

  async saveSuggestionSettings(settings: SuggestionSettings): Promise<void> {
    await this.api.post('/suggestions/settings', settings);
  }

  async getSuggestionDefaults(): Promise<SuggestionSettings> {
    const response = await this.api.get('/suggestions/settings/defaults');
    return response.data.data;
  }

  async getSuggestionAnalytics(): Promise<{
    hasHistory: boolean;
    totalScrobbles: number;
    uniqueAlbums: number;
    uniqueArtists: number;
    topArtists: Array<{ artist: string; playCount: number }>;
    listeningPatterns: {
      peakHour: number;
      peakDay: string;
    };
  }> {
    const response = await this.api.get('/suggestions/analytics');
    return response.data.data;
  }

  // ============================================
  // History sync methods
  // ============================================

  async getHistorySyncStatus(): Promise<{
    sync: SyncStatus;
    storage: {
      totalAlbums: number;
      totalScrobbles: number;
      oldestScrobble: Date | null;
      newestScrobble: Date | null;
      lastSync: Date | null;
      estimatedSizeBytes: number;
    };
  }> {
    const response = await this.api.get('/suggestions/history/status');
    return response.data.data;
  }

  async startHistorySync(incremental: boolean = false): Promise<{
    message: string;
    status: SyncStatus;
  }> {
    const response = await this.api.post('/suggestions/history/sync/start', {
      incremental,
    });
    return response.data.data;
  }

  async pauseHistorySync(): Promise<{
    message: string;
    status: SyncStatus;
  }> {
    const response = await this.api.post('/suggestions/history/sync/pause');
    return response.data.data;
  }

  async resumeHistorySync(): Promise<{
    message: string;
    status: SyncStatus;
  }> {
    const response = await this.api.post('/suggestions/history/sync/resume');
    return response.data.data;
  }

  async clearHistoryIndex(): Promise<void> {
    await this.api.delete('/suggestions/history/index');
  }

  async getSyncSettings(): Promise<SyncSettings> {
    const response = await this.api.get('/suggestions/history/sync/settings');
    return response.data.data;
  }

  async saveSyncSettings(
    settings: Partial<SyncSettings>
  ): Promise<SyncSettings> {
    const response = await this.api.post(
      '/suggestions/history/sync/settings',
      settings
    );
    return response.data.data;
  }

  /**
   * Start a background backfill that re-reads Last.fm history and adds plays
   * the index is missing. Omit from/to (Unix seconds) for a full-range run.
   * Progress is reported by getHistorySyncStatus(). Rejects with 409 when a
   * sync is already running.
   */
  async startHistoryBackfill(
    range: { from?: number; to?: number } = {}
  ): Promise<{ message: string }> {
    const response = await this.api.post(
      '/suggestions/history/sync/backfill',
      range
    );
    return response.data.data;
  }

  // ============================================
  // Unresolved listening history (albumless plays)
  // ============================================

  async getUnresolvedHistory(
    options: {
      search?: string;
      sort?: 'plays' | 'artist' | 'recent';
      page?: number;
      limit?: number;
      includeHidden?: boolean;
    } = {}
  ): Promise<UnresolvedHistoryPage> {
    const params: Record<string, string | number | boolean> = {};
    if (options.search) params.search = options.search;
    if (options.sort) params.sort = options.sort;
    if (options.page !== undefined) params.page = options.page;
    if (options.limit !== undefined) params.limit = options.limit;
    if (options.includeHidden !== undefined) {
      params.includeHidden = options.includeHidden;
    }
    const response = await this.api.get('/stats/unresolved-history', {
      params,
    });
    return response.data.data;
  }

  async getUnresolvedHistorySummary(): Promise<UnresolvedHistorySummary> {
    const response = await this.api.get('/stats/unresolved-history/summary');
    return response.data.data;
  }

  /**
   * Last.fm's album for a track, with a check of that album's tracklist
   * (verification) when the backend could look the album up.
   */
  async lookupUnresolvedAlbum(
    artist: string,
    track: string
  ): Promise<UnresolvedAlbumLookup> {
    const response = await this.api.post('/stats/unresolved-history/lookup', {
      artist,
      track,
    });
    return response.data.data;
  }

  /**
   * Suggested albums for each of an artist's unresolved tracks, from albums
   * in the listening history that have the track and the user's collection.
   * @param artist Normalized artist key (UnresolvedHistoryGroup.artist)
   */
  async getUnresolvedAlbumSuggestions(
    artist: string,
    options: { includeHidden?: boolean } = {}
  ): Promise<UnresolvedArtistAlbumSuggestions> {
    const params: Record<string, string | boolean> = { artist };
    if (options.includeHidden !== undefined) {
      params.includeHidden = options.includeHidden;
    }
    const response = await this.api.get(
      '/stats/unresolved-history/album-suggestions',
      { params }
    );
    return response.data.data;
  }

  /**
   * Match an artist's unresolved tracks against the tracklist of a Discogs
   * master or release the user points at.
   * @param artist Normalized artist key (UnresolvedHistoryGroup.artist)
   * @param url Discogs master/release link, or a short id like "m123"/"r456"
   */
  async matchUnresolvedFromDiscogsAlbum(
    artist: string,
    url: string,
    options: { includeHidden?: boolean } = {}
  ): Promise<AlbumTracklistMatch> {
    const body: { artist: string; url: string; includeHidden?: boolean } = {
      artist,
      url,
    };
    if (options.includeHidden !== undefined) {
      body.includeHidden = options.includeHidden;
    }
    const response = await this.api.post(
      '/stats/unresolved-history/discogs-album-match',
      body
    );
    return response.data.data;
  }

  async getUnresolvedResolutions(): Promise<UnresolvedTrackResolution[]> {
    const response = await this.api.get(
      '/stats/unresolved-history/resolutions'
    );
    return response.data.data;
  }

  async saveUnresolvedResolutions(
    resolutions: Array<{
      artist: string;
      track: string;
      album: string;
      source?: UnresolvedTrackResolution['source'];
    }>
  ): Promise<{ saved: UnresolvedTrackResolution[] }> {
    const response = await this.api.post(
      '/stats/unresolved-history/resolutions',
      { resolutions }
    );
    return response.data.data;
  }

  async deleteUnresolvedResolution(id: string): Promise<{ removed: boolean }> {
    const response = await this.api.delete(
      `/stats/unresolved-history/resolutions/${encodeURIComponent(id)}`
    );
    return response.data.data;
  }

  async hideUnresolvedTracks(keys: string[]): Promise<{ changed: number }> {
    const response = await this.api.post('/stats/unresolved-history/hide', {
      keys,
    });
    return response.data.data;
  }

  async unhideUnresolvedTracks(keys: string[]): Promise<{ changed: number }> {
    const response = await this.api.post('/stats/unresolved-history/unhide', {
      keys,
    });
    return response.data.data;
  }

  /** Artists left out of all listening stats (e.g. podcasts). */
  async getExcludedHistoryArtists(): Promise<ExcludedHistoryArtist[]> {
    const response = await this.api.get(
      '/stats/unresolved-history/excluded-artists'
    );
    return response.data.data;
  }

  /** Exclude artists (normalized keys) from all listening stats. */
  async excludeHistoryArtists(artists: string[]): Promise<{ changed: number }> {
    const response = await this.api.post(
      '/stats/unresolved-history/excluded-artists',
      { artists }
    );
    return response.data.data;
  }

  /** Count excluded artists (normalized keys) in listening stats again. */
  async includeHistoryArtists(artists: string[]): Promise<{ changed: number }> {
    const response = await this.api.post(
      '/stats/unresolved-history/excluded-artists/remove',
      { artists }
    );
    return response.data.data;
  }

  /** Artists whose plays look like podcast episodes. */
  async getHistoryExclusionSuggestions(): Promise<ExclusionSuggestion[]> {
    const response = await this.api.get(
      '/stats/unresolved-history/exclusion-suggestions'
    );
    return response.data.data;
  }

  // ============================================
  // Album history paginated (for History page)
  // ============================================

  async getAlbumHistoryPaginated(
    page: number = 1,
    perPage: number = 50,
    sortBy: 'playCount' | 'lastPlayed' | 'artist' | 'album' = 'playCount',
    sortOrder: 'asc' | 'desc' = 'desc',
    search?: string
  ): Promise<{
    items: Array<{
      artist: string;
      artistName?: string;
      album: string;
      playCount: number;
      firstPlayed?: number;
      lastPlayed: number;
    }>;
    total: number;
    totalPages: number;
    page: number;
    maxPlayCount?: number;
  }> {
    const params: Record<string, string | number> = {
      page,
      per_page: perPage,
      sort_by: sortBy,
      sort_order: sortOrder,
    };
    if (search) {
      params.search = search;
    }
    const response = await this.api.get('/suggestions/history/albums', {
      params,
    });
    return response.data.data;
  }

  // ============================================
  // Track history paginated (for History page)
  // ============================================

  async getTrackHistoryPaginated(
    page: number = 1,
    perPage: number = 50,
    sortBy:
      | 'playCount'
      | 'lastPlayed'
      | 'artist'
      | 'album'
      | 'track' = 'playCount',
    sortOrder: 'asc' | 'desc' = 'desc',
    search?: string
  ): Promise<{
    items: Array<{
      artist: string;
      artistName?: string;
      album: string;
      albumUnknown?: boolean;
      track: string;
      playCount: number;
      firstPlayed?: number;
      lastPlayed: number;
    }>;
    total: number;
    totalPages: number;
    page: number;
    maxPlayCount?: number;
  }> {
    const params: Record<string, string | number> = {
      page,
      per_page: perPage,
      sort_by: sortBy,
      sort_order: sortOrder,
    };
    if (search) {
      params.search = search;
    }
    const response = await this.api.get('/suggestions/history/tracks', {
      params,
    });
    return response.data.data;
  }

  // ============================================
  // Artist history paginated (for History page)
  // ============================================

  async getArtistHistoryPaginated(
    page: number = 1,
    perPage: number = 50,
    sortBy: 'playCount' | 'lastPlayed' | 'artist' | 'albumCount' = 'playCount',
    sortOrder: 'asc' | 'desc' = 'desc',
    search?: string
  ): Promise<{
    items: Array<{
      artist: string;
      playCount: number;
      albumCount: number;
      firstPlayed?: number;
      lastPlayed: number;
    }>;
    total: number;
    totalPages: number;
    page: number;
    maxPlayCount?: number;
  }> {
    const params: Record<string, string | number> = {
      page,
      per_page: perPage,
      sort_by: sortBy,
      sort_order: sortOrder,
    };
    if (search) {
      params.search = search;
    }
    const response = await this.api.get('/suggestions/history/artists', {
      params,
    });
    return response.data.data;
  }

  // ============================================
  // Album history methods (for release details)
  // ============================================

  async getAlbumHistory(
    artist: string,
    album: string
  ): Promise<{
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
    firstTrack?: ListenedTrack;
    lastTrack?: ListenedTrack;
  }> {
    const response = await this.api.get(
      `/suggestions/album-history/${encodeURIComponent(artist)}/${encodeURIComponent(album)}`
    );
    return response.data.data;
  }

  // ============================================
  // Discovery methods (missing from collection)
  // ============================================

  async getMissingAlbums(limit: number = 20): Promise<MissingAlbum[]> {
    const response = await this.api.get(
      '/suggestions/discovery/missing-albums',
      {
        params: { limit },
      }
    );
    return response.data.data;
  }

  async getMissingArtists(limit: number = 20): Promise<MissingArtist[]> {
    const response = await this.api.get(
      '/suggestions/discovery/missing-artists',
      {
        params: { limit },
      }
    );
    return response.data.data;
  }

  /**
   * Get tracks with high play counts that haven't been played recently.
   * @param dormantDays - Days since last play to consider "forgotten" (default: 90)
   * @param minPlays - Minimum all-time play count (default: 10)
   * @param limit - Max results (default: 100, max: 100)
   */
  async getForgottenFavorites(
    dormantDays: number = 90,
    minPlays: number = 10,
    limit: number = 100
  ): Promise<{
    tracks: ForgottenTrack[];
    meta: {
      dormantDays: number;
      minPlays: number;
      limit: number;
      returned: number;
      totalMatching: number;
    };
  }> {
    const response = await this.api.get('/stats/forgotten-favorites', {
      params: { dormantDays, minPlays, limit },
    });
    return { tracks: response.data.data, meta: response.data.meta };
  }

  /**
   * Artists played a lot with no scrobbles in the dormant period (Forgotten
   * Favorites, Artists). Artists hidden in Discovery are left out.
   */
  async getForgottenArtists(
    dormantDays: number = 365,
    minPlays: number = 50
  ): Promise<{
    artists: ForgottenArtist[];
    meta: {
      dormantDays: number;
      minPlays: number;
      totalMatching: number;
      hiddenCount: number;
    };
  }> {
    const response = await this.api.get('/stats/forgotten-artists', {
      params: { dormantDays, minPlays },
    });
    return { artists: response.data.data, meta: response.data.meta };
  }

  // ============================================
  // Data Quality (Settings → Data Quality)
  // ============================================

  /** Open, ignored and applied: names counted separately that look like one */
  async getDataQuality(): Promise<DataQualityReport> {
    const response = await this.api.get('/data-quality');
    return response.data.data;
  }

  /**
   * Fix an issue, keeping `targetId`'s name (the proposed one if omitted).
   * With `revision`, the server refuses if the issue changed since it was
   * shown.
   */
  async applyDataQualityFix(
    issueId: string,
    targetId?: string,
    revision?: string
  ): Promise<DataQualityAppliedFix> {
    const response = await this.api.post(
      `/data-quality/issues/${encodeURIComponent(issueId)}/apply`,
      { targetId, revision }
    );
    return response.data.data;
  }

  /** Fix several issues at once; ones it can't fix now come back as skipped */
  async applyDataQualityFixes(
    items: Array<{ issueId: string; targetId?: string; revision?: string }>
  ): Promise<DataQualityBulkApplyResult> {
    const response = await this.api.post('/data-quality/issues/apply', {
      items,
    });
    return response.data.data;
  }

  async ignoreDataQualityIssues(ids: string[]): Promise<void> {
    await this.api.post('/data-quality/issues/ignore', { ids });
  }

  async restoreDataQualityIssues(ids: string[]): Promise<void> {
    await this.api.post('/data-quality/issues/restore', { ids });
  }

  async undoDataQualityFixes(
    ids: string[]
  ): Promise<DataQualityBulkUndoResult> {
    const response = await this.api.post('/data-quality/fixes/undo', { ids });
    return response.data.data;
  }

  /** Ask Ollama about the open possible matches, in the background */
  async startDataQualityJudge(): Promise<DataQualityJudgeStatus> {
    const response = await this.api.post('/data-quality/judge');
    return response.data.data;
  }

  async cancelDataQualityJudge(): Promise<void> {
    await this.api.delete('/data-quality/judge');
  }

  async ignoreDataQualityIssue(issueId: string): Promise<void> {
    await this.api.post(
      `/data-quality/issues/${encodeURIComponent(issueId)}/ignore`
    );
  }

  async restoreDataQualityIssue(issueId: string): Promise<void> {
    await this.api.delete(
      `/data-quality/issues/${encodeURIComponent(issueId)}/ignore`
    );
  }

  async undoDataQualityFix(fixId: string): Promise<void> {
    await this.api.post(
      `/data-quality/fixes/${encodeURIComponent(fixId)}/undo`
    );
  }

  /**
   * Get aggregated dashboard data for the homepage.
   * Returns all sections needed for the dashboard in a single call.
   */
  async getDashboard(): Promise<DashboardData> {
    const response = await this.api.get('/stats/dashboard');
    return response.data.data;
  }

  /**
   * Get play counts for multiple albums in a batch.
   * Uses fuzzy matching to find albums in scrobble history.
   * @param albums - Array of album identifiers (artist + title)
   * @returns Play count results with match type for each album
   */
  async getAlbumPlayCounts(
    albums: AlbumIdentifier[]
  ): Promise<AlbumPlayCountResponse> {
    const response = await this.api.post('/stats/album-play-counts', {
      albums,
    });
    return response.data.data;
  }

  // ============================================
  // Wrapped (Period In Review)
  // ============================================

  /**
   * Generate wrapped data for a date range.
   * @param startDate Start of range in milliseconds
   * @param endDate End of range in milliseconds
   */
  async getWrapped(startDate: number, endDate: number): Promise<WrappedData> {
    const response = await this.api.get('/wrapped', {
      params: { startDate, endDate },
      timeout: 60000, // Allow up to 60s for data aggregation
    });
    return response.data.data;
  }

  // ============================================
  // Discovery Mapping methods (mark "missing" items as in collection)
  // ============================================

  async getDiscoveryAlbumMappings(): Promise<AlbumMapping[]> {
    const response = await this.api.get('/suggestions/mappings/albums');
    return response.data.data;
  }

  async createDiscoveryAlbumMapping(mapping: {
    historyArtist: string;
    historyAlbum: string;
    collectionId: number;
    collectionArtist: string;
    collectionAlbum: string;
    /** false: different artists; the plays only count toward the record */
    sameArtist?: boolean;
    /** true: the record also scrobbles under the plays' artist name */
    scrobbleAs?: boolean;
  }): Promise<void> {
    await this.api.post('/suggestions/mappings/albums', mapping);
  }

  /**
   * Say whether a link's plays and record are by the same artist, and when
   * not, whether the plays count for the record's artist on that album
   * (scrobbled under the wrong artist)
   */
  async setAlbumMappingSameArtist(
    historyArtist: string,
    historyAlbum: string,
    sameArtist: boolean,
    creditRecordArtist = false
  ): Promise<void> {
    await this.api.put('/suggestions/mappings/albums/same-artist', {
      historyArtist,
      historyAlbum,
      sameArtist,
      creditRecordArtist,
    });
  }

  /**
   * Create several album mappings in one save (e.g. merging album versions).
   * collectionId 0 merges into another history album without a collection link.
   */
  async createAlbumMappingsBatch(
    mappings: Array<{
      historyArtist: string;
      historyAlbum: string;
      collectionId: number;
      collectionArtist: string;
      collectionAlbum: string;
    }>
  ): Promise<{ added: number }> {
    const response = await this.api.post('/suggestions/mappings/albums/batch', {
      mappings,
    });
    return response.data.data;
  }

  async removeDiscoveryAlbumMapping(
    historyArtist: string,
    historyAlbum: string
  ): Promise<void> {
    await this.api.delete('/suggestions/mappings/albums', {
      data: { historyArtist, historyAlbum },
    });
  }

  async getDiscoveryArtistMappings(): Promise<ArtistMapping[]> {
    const response = await this.api.get('/suggestions/mappings/artists');
    return response.data.data;
  }

  async createDiscoveryArtistMapping(mapping: {
    historyArtist: string;
    collectionArtist: string;
  }): Promise<void> {
    await this.api.post('/suggestions/mappings/artists', mapping);
  }

  async removeDiscoveryArtistMapping(historyArtist: string): Promise<void> {
    await this.api.delete('/suggestions/mappings/artists', {
      data: { historyArtist },
    });
  }

  // ============================================
  // Track Mapping methods (Forgotten Favorites, album page merges)
  // ============================================

  async getTrackMappings(): Promise<TrackMapping[]> {
    const response = await this.api.get('/suggestions/mappings/tracks');
    return response.data.data;
  }

  async createTrackMapping(mapping: {
    historyArtist: string;
    historyAlbum: string;
    historyTrack: string;
    cacheArtist: string;
    cacheAlbum: string;
    cacheTrack: string;
  }): Promise<void> {
    await this.api.post('/suggestions/mappings/tracks', mapping);
  }

  async removeTrackMapping(
    historyArtist: string,
    historyAlbum: string,
    historyTrack: string
  ): Promise<void> {
    await this.api.delete('/suggestions/mappings/tracks', {
      data: { historyArtist, historyAlbum, historyTrack },
    });
  }

  /** Count several tracks of one album as one song, named `canonical` */
  async mergeTracks(
    artist: string,
    album: string,
    tracks: string[],
    canonical: string
  ): Promise<number> {
    const response = await this.api.post('/suggestions/mappings/tracks/merge', {
      artist,
      album,
      tracks,
      canonical,
    });
    return response.data.data.mapped;
  }

  async getTrackMappingCount(): Promise<number> {
    const response = await this.api.get('/suggestions/mappings/tracks/count');
    return response.data.count;
  }

  // ============================================
  // AI Suggestion methods (Ollama)
  // ============================================

  async getAIStatus(): Promise<{
    enabled: boolean;
    connected: boolean;
    error?: string;
    model: string;
    baseUrl: string;
  }> {
    const response = await this.api.get('/suggestions/ai/status');
    return response.data.data;
  }

  async getAIModels(): Promise<
    Array<{
      name: string;
      size: number;
      sizeFormatted: string;
      modifiedAt: string;
    }>
  > {
    const response = await this.api.get('/suggestions/ai/models');
    return response.data.data;
  }

  async getAISettings(): Promise<{
    enabled: boolean;
    baseUrl: string;
    model: string;
    timeout: number;
  }> {
    const response = await this.api.get('/suggestions/ai/settings');
    return response.data.data;
  }

  async saveAISettings(settings: {
    enabled?: boolean;
    baseUrl?: string;
    model?: string;
    timeout?: number;
  }): Promise<{
    enabled: boolean;
    baseUrl: string;
    model: string;
    timeout: number;
  }> {
    const response = await this.api.post('/suggestions/ai/settings', settings);
    return response.data.data;
  }

  async testAIConnection(
    baseUrl?: string,
    model?: string
  ): Promise<{
    connected: boolean;
    error?: string;
    modelAvailable?: boolean;
    availableModels?: string[];
  }> {
    const response = await this.api.post('/suggestions/ai/test', {
      baseUrl,
      model,
    });
    return response.data.data;
  }

  async getAISuggestion(mood?: string): Promise<{
    suggestions: Array<{
      album: CollectionItem;
      reasoning: string;
      confidence: 'high' | 'medium' | 'low';
    }>;
    rawResponse: string;
    context: {
      timeOfDay: string;
      dayOfWeek: string;
      collectionSize: number;
    };
  }> {
    // AI requests can take longer, especially first call when model loads
    const response = await this.api.get('/suggestions/ai/suggestion', {
      params: mood ? { mood } : undefined,
      timeout: 90000, // 90 seconds for AI requests
    });
    return response.data.data;
  }

  // ============================================
  // Hidden Discovery Items methods
  // ============================================

  async getHiddenAlbums(): Promise<HiddenAlbum[]> {
    const response = await this.api.get('/suggestions/hidden/albums');
    return response.data.albums;
  }

  async hideAlbum(artist: string, album: string): Promise<void> {
    await this.api.post('/suggestions/hidden/albums', { artist, album });
  }

  async unhideAlbum(artist: string, album: string): Promise<boolean> {
    const response = await this.api.delete('/suggestions/hidden/albums', {
      data: { artist, album },
    });
    return response.data.removed;
  }

  async getHiddenArtists(): Promise<HiddenArtist[]> {
    const response = await this.api.get('/suggestions/hidden/artists');
    return response.data.artists;
  }

  async hideArtist(artist: string): Promise<void> {
    await this.api.post('/suggestions/hidden/artists', { artist });
  }

  async unhideArtist(artist: string): Promise<boolean> {
    const response = await this.api.delete('/suggestions/hidden/artists', {
      data: { artist },
    });
    return response.data.removed;
  }

  async getHiddenCounts(): Promise<{ albums: number; artists: number }> {
    const response = await this.api.get('/suggestions/hidden/counts');
    return { albums: response.data.albums, artists: response.data.artists };
  }

  // ============================================
  // Wishlist methods
  // ============================================

  async getWishlist(): Promise<EnrichedWishlistItem[]> {
    const response = await this.api.get('/wishlist');
    return response.data.data;
  }

  async getWishlistSyncStatus(): Promise<WishlistSyncStatus> {
    const response = await this.api.get('/wishlist/sync');
    return response.data.data;
  }

  async startWishlistSync(forceRefresh = false): Promise<{
    message: string;
    status: WishlistSyncStatus;
  }> {
    const response = await this.api.post('/wishlist/sync', { forceRefresh });
    return {
      message: response.data.message,
      status: response.data.data,
    };
  }

  async getMasterVersions(masterId: number): Promise<{
    versions: ReleaseVersion[];
    vinylCount: number;
  }> {
    const response = await this.api.get(`/wishlist/${masterId}/versions`);
    return {
      versions: response.data.data,
      vinylCount: response.data.vinylCount,
    };
  }

  async getMarketplaceStats(
    releaseId: number
  ): Promise<MarketplaceStats | null> {
    try {
      const response = await this.api.get(`/wishlist/${releaseId}/marketplace`);
      return response.data.data;
    } catch {
      return null;
    }
  }

  /**
   * Set the price alert for a wishlist record (any vinyl pressing of the
   * master at or below maxPrice, in the wishlist currency). Returns the
   * record with its updated alert; its prices are re-checked in the
   * background.
   */
  async setWishlistPriceAlert(
    masterId: number,
    maxPrice: number
  ): Promise<EnrichedWishlistItem> {
    const response = await this.api.put(`/wishlist/price-alerts/${masterId}`, {
      maxPrice,
    });
    return response.data.data;
  }

  async removeWishlistPriceAlert(masterId: number): Promise<void> {
    await this.api.delete(`/wishlist/price-alerts/${masterId}`);
  }

  async getBuyingShortlist(budget: number): Promise<BuyingShortlist> {
    const response = await this.api.get('/wishlist/shortlist', {
      params: { budget },
    });
    return response.data.data;
  }

  async getWishlistPriorities(): Promise<WishlistPrioritySnapshot> {
    const response = await this.api.get('/wishlist/priorities');
    return response.data.data;
  }

  async changeWishlistPriority(
    change: WishlistPriorityChange
  ): Promise<WishlistPrioritySnapshot> {
    const response = await this.api.patch('/wishlist/priorities', change);
    return response.data.data;
  }

  async getWishlistPriceRefreshStatus(): Promise<WishlistPriceRefreshStatus> {
    const response = await this.api.get('/wishlist/price-alerts/status');
    return response.data.data;
  }

  async getWishlistSettings(): Promise<WishlistSettings> {
    const response = await this.api.get('/wishlist/settings');
    return response.data.data;
  }

  async saveWishlistSettings(
    settings: Partial<WishlistSettings>
  ): Promise<WishlistSettings> {
    const response = await this.api.post('/wishlist/settings', settings);
    return response.data.data;
  }

  // Search Discogs for releases to add to wantlist
  async searchDiscogsForWishlist(
    artist: string,
    album: string
  ): Promise<
    {
      masterId: number;
      title: string;
      artist: string;
      year?: number;
      coverImage?: string;
      formats: string[];
    }[]
  > {
    const response = await this.api.get('/wishlist/search', {
      params: { artist, album },
    });
    return response.data.data;
  }

  // Add a release to the user's Discogs wantlist
  async addToDiscogsWantlist(
    releaseId: number,
    notes?: string,
    rating?: number
  ): Promise<void> {
    await this.api.post('/wishlist/add', { releaseId, notes, rating });
  }

  // Remove a release from the user's Discogs wantlist
  async removeFromDiscogsWantlist(releaseId: number): Promise<void> {
    await this.api.delete(`/wishlist/remove/${releaseId}`);
  }

  // Local want list (albums from Discovery)
  async getLocalWantList(): Promise<LocalWantItem[]> {
    const response = await this.api.get('/wishlist/local');
    return response.data.data;
  }

  async addToLocalWantList(item: {
    artist: string;
    album: string;
    playCount: number;
    lastPlayed: number;
  }): Promise<LocalWantItem> {
    const response = await this.api.post('/wishlist/local', item);
    return response.data.data;
  }

  async removeFromLocalWantList(id: string): Promise<void> {
    await this.api.delete(`/wishlist/local/${id}`);
  }

  async checkLocalWantListForVinyl(): Promise<LocalWantItem[]> {
    const response = await this.api.post('/wishlist/local/check');
    return response.data.data;
  }

  /**
   * Add a Monitoring album's newest vinyl pressing to the Discogs wishlist
   * (unless it's already there) and stop monitoring it
   */
  async moveMonitoredToDiscogs(id: string): Promise<MonitoredMoveResult> {
    const response = await this.api.post(
      `/wishlist/local/${encodeURIComponent(id)}/move-to-discogs`
    );
    return response.data.data;
  }

  /** First vinyl of Monitoring albums not yet shown in the bell */
  async checkVinylArrivals(): Promise<WishlistNewRelease[]> {
    const response = await this.api.post('/wishlist/vinyl-arrivals/check');
    return response.data.data;
  }

  /** The bell shows these now */
  async markVinylArrivalsSeen(ids: string[]): Promise<void> {
    await this.api.post('/wishlist/vinyl-arrivals/seen', { ids });
  }

  // ============================================
  // Feature 5.5: New Release Tracking methods
  // ============================================

  /**
   * Get detected new releases
   */
  async getWishlistNewReleases(options?: {
    source?: 'wishlist' | 'local_want';
    days?: number;
    showDismissed?: boolean;
  }): Promise<{
    lastCheck: number;
    releases: WishlistNewRelease[];
    count: number;
  }> {
    const params = new URLSearchParams();
    if (options?.source) params.set('source', options.source);
    if (options?.days) params.set('days', options.days.toString());
    if (options?.showDismissed) params.set('showDismissed', 'true');

    const response = await this.api.get(
      `/wishlist/new-releases?${params.toString()}`
    );
    return response.data.data;
  }

  /**
   * Get new release check sync status
   */
  async getNewReleaseSyncStatus(): Promise<NewReleaseSyncStatus> {
    const response = await this.api.get('/wishlist/new-releases/status');
    return response.data.data;
  }

  /**
   * Trigger check for new releases
   */
  async checkForNewReleases(options?: {
    everyRecord?: boolean;
  }): Promise<void> {
    await this.api.post('/wishlist/new-releases/check', options ?? {});
  }

  /**
   * What the Discogs pressings catalogue holds (tracked records, seller lookups)
   */
  async getPressingsSummary(): Promise<DiscogsPressingsSummary> {
    const response = await this.api.get('/wishlist/pressings/summary');
    return response.data.data;
  }

  /**
   * Dismiss a new release alert
   */
  async dismissNewRelease(id: string): Promise<void> {
    await this.api.patch(`/wishlist/new-releases/${id}/dismiss`);
  }

  /**
   * Dismiss multiple new release alerts at once
   */
  async dismissNewReleasesBulk(ids: string[]): Promise<number> {
    const response = await this.api.post(
      '/wishlist/new-releases/dismiss-bulk',
      {
        ids,
      }
    );
    return response.data.data.dismissed;
  }

  /**
   * Dismiss all non-dismissed new releases
   */
  async dismissAllNewReleases(): Promise<number> {
    const response = await this.api.post('/wishlist/new-releases/dismiss-all');
    return response.data.data.dismissed;
  }

  /**
   * Clean up old dismissed releases
   */
  async cleanupDismissedReleases(maxAgeDays = 90): Promise<number> {
    const response = await this.api.post('/wishlist/new-releases/cleanup', {
      maxAgeDays,
    });
    return response.data.data.removed;
  }

  // ============================================
  // Seller Monitoring methods
  // ============================================

  async getSellers(): Promise<MonitoredSeller[]> {
    const response = await this.api.get('/sellers');
    return response.data.data;
  }

  async addSeller(
    username: string,
    displayName?: string
  ): Promise<MonitoredSeller> {
    const response = await this.api.post('/sellers', { username, displayName });
    return response.data.data;
  }

  async removeSeller(username: string): Promise<void> {
    await this.api.delete(`/sellers/${encodeURIComponent(username)}`);
  }

  async getSellerMatches(username?: string): Promise<SellerMatch[]> {
    const url = username
      ? `/sellers/${encodeURIComponent(username)}/matches`
      : '/sellers/matches';
    const response = await this.api.get(url);
    return response.data.data;
  }

  async triggerSellerScan(forceFresh = false): Promise<SellerScanStatus> {
    const response = await this.api.post('/sellers/scan', { forceFresh });
    return response.data.data;
  }

  async triggerSingleSellerScan(username: string): Promise<SellerScanStatus> {
    const response = await this.api.post(
      `/sellers/${encodeURIComponent(username)}/scan`
    );
    return response.data.data;
  }

  async getSellerScanStatus(): Promise<SellerScanStatus> {
    const response = await this.api.get('/sellers/scan/status');
    return response.data.data;
  }

  async cancelSellerScan(): Promise<{ cancelled: boolean }> {
    const response = await this.api.post('/sellers/scan/cancel');
    return response.data.data;
  }

  async getRateLimitState(): Promise<{
    limit: number;
    used: number;
    remaining: number;
    isThrottled: boolean;
    lastUpdated: number;
  }> {
    const response = await this.api.get('/sellers/scan/ratelimit');
    return response.data.data;
  }

  async markMatchAsSeen(matchId: string): Promise<void> {
    await this.api.post(`/sellers/matches/${matchId}/seen`);
  }

  async dismissMatch(matchId: string): Promise<void> {
    await this.api.post(`/sellers/matches/${matchId}/dismiss`);
  }

  async markMatchAsNotified(matchId: string): Promise<void> {
    await this.api.post(`/sellers/matches/${matchId}/notified`);
  }

  async verifyMatch(
    matchId: string
  ): Promise<{ updated: boolean; status: string; error?: string }> {
    const response = await this.api.post(`/sellers/matches/${matchId}/verify`);
    return response.data.data;
  }

  async getSellerMatchesWithCacheInfo(): Promise<SellerMatchesResponse> {
    const response = await this.api.get(
      '/sellers/matches?includeCacheInfo=true'
    );
    return {
      matches: response.data.data,
      cacheInfo: response.data.cacheInfo,
    };
  }

  async getSellerSettings(): Promise<SellerMonitoringSettings> {
    const response = await this.api.get('/sellers/settings');
    return response.data.data;
  }

  async saveSellerSettings(
    settings: Partial<SellerMonitoringSettings>
  ): Promise<SellerMonitoringSettings> {
    const response = await this.api.post('/sellers/settings', settings);
    return response.data.data;
  }

  async getReleaseCacheStats(): Promise<{
    totalReleases: number;
    totalMasters: number;
    lastUpdated: number;
    staleMasters: number;
  }> {
    const response = await this.api.get('/sellers/cache/stats');
    return response.data.data;
  }

  /** Start a background refresh; poll getReleaseCacheRefreshStatus for progress */
  async refreshReleaseCache(): Promise<ReleaseCacheRefreshStatus> {
    const response = await this.api.post('/sellers/cache/refresh');
    return response.data.data;
  }

  async getReleaseCacheRefreshStatus(): Promise<ReleaseCacheRefreshStatus> {
    const response = await this.api.get('/sellers/cache/refresh/status');
    return response.data.data;
  }

  // ============================================
  // Label Monitoring methods (Feature: Label Discovery)
  // ============================================

  async getLabels(): Promise<MonitoredLabel[]> {
    const response = await this.api.get('/labels');
    return response.data.data;
  }

  async addLabel(
    discogsLabelId: number,
    displayName?: string,
    lookbackMonths?: number
  ): Promise<MonitoredLabel> {
    const response = await this.api.post('/labels', {
      discogsLabelId,
      displayName,
      lookbackMonths,
    });
    return response.data.data;
  }

  async removeLabel(labelId: string): Promise<void> {
    await this.api.delete(`/labels/${encodeURIComponent(labelId)}`);
  }

  async searchDiscogsLabels(query: string): Promise<
    Array<{
      id: number;
      name: string;
      thumbUrl?: string;
    }>
  > {
    const response = await this.api.get('/labels/search', {
      params: { q: query },
    });
    return response.data.data;
  }

  async getWishlistLabelOptions(): Promise<
    Array<{
      name: string;
      artists: string[];
      count: number;
    }>
  > {
    const response = await this.api.get('/labels/wishlist-label-options');
    return response.data.data;
  }

  async getWishlistArtistOptions(): Promise<
    Array<{
      name: string;
      count: number;
      sources: Array<'wishlist' | 'local-want'>;
    }>
  > {
    const response = await this.api.get('/labels/wishlist-artist-options');
    return response.data.data;
  }

  async getArtistWebsiteUrls(artistName: string): Promise<
    Array<{
      url: string;
      kind: 'bandcamp' | 'soundcloud' | 'homepage' | 'other';
    }>
  > {
    const response = await this.api.get('/labels/artist-urls', {
      params: { artistName },
    });
    return response.data.data;
  }

  async getWebsiteSuggestions(excludeUrls: string[] = []): Promise<
    Array<{
      url: string;
      suggestedName: string;
      sourceType: 'label' | 'artist';
      sourceName: string;
      kind: 'bandcamp' | 'soundcloud' | 'homepage' | 'other';
    }>
  > {
    const params: Record<string, string> = {};
    if (excludeUrls.length > 0) params.exclude = excludeUrls.join(',');
    const response = await this.api.get('/labels/website-suggestions', {
      params,
    });
    return response.data.data;
  }

  async scanLabels(): Promise<LabelScanStatus> {
    const response = await this.api.post('/labels/scan');
    return response.data.data;
  }

  async scanSingleLabel(labelId: string): Promise<LabelScanStatus> {
    const response = await this.api.post(
      `/labels/${encodeURIComponent(labelId)}/scan`
    );
    return response.data.data;
  }

  async cancelLabelScan(): Promise<{ cancelled: boolean }> {
    const response = await this.api.post('/labels/scan/cancel');
    return response.data.data;
  }

  async getLabelScanStatus(): Promise<LabelScanStatus> {
    const response = await this.api.get('/labels/scan/status');
    return response.data.data;
  }

  async getLabelReleases(labelId?: string): Promise<LabelRelease[]> {
    const response = await this.api.get('/labels/releases', {
      params: labelId ? { labelId } : undefined,
    });
    return response.data.data;
  }

  async bulkMarkLabelReleasesSeen(
    releaseIds: string[]
  ): Promise<{ updated: number; missing: string[] }> {
    const response = await this.api.post('/labels/releases/bulk-seen', {
      releaseIds,
    });
    return response.data.data;
  }

  async bulkDismissLabelReleases(
    releaseIds: string[]
  ): Promise<{ updated: number; missing: string[] }> {
    const response = await this.api.post('/labels/releases/bulk-dismiss', {
      releaseIds,
    });
    return response.data.data;
  }

  async markLabelReleaseSeen(releaseId: string): Promise<void> {
    await this.api.post(
      `/labels/releases/${encodeURIComponent(releaseId)}/seen`
    );
  }

  async dismissLabelRelease(releaseId: string): Promise<void> {
    await this.api.post(
      `/labels/releases/${encodeURIComponent(releaseId)}/dismiss`
    );
  }

  async getLabelSettings(): Promise<LabelMonitoringSettings> {
    const response = await this.api.get('/labels/settings');
    return response.data.data;
  }

  async updateLabelSettings(
    settings: Partial<LabelMonitoringSettings>
  ): Promise<LabelMonitoringSettings> {
    const response = await this.api.post('/labels/settings', settings);
    return response.data.data;
  }

  // ============================================
  // Website Monitoring methods (Feature: Website Discovery via Ollama)
  // ============================================

  async getWebsites(): Promise<MonitoredWebsite[]> {
    const response = await this.api.get('/websites');
    return response.data.data;
  }

  async addWebsite(input: {
    name: string;
    url: string;
    cssSelector?: string;
    useOllama?: boolean;
    enabled?: boolean;
  }): Promise<MonitoredWebsite> {
    const response = await this.api.post('/websites', input);
    return response.data.data;
  }

  async updateWebsite(
    id: string,
    updates: Partial<
      Pick<
        MonitoredWebsite,
        'name' | 'url' | 'cssSelector' | 'useOllama' | 'enabled'
      >
    >
  ): Promise<MonitoredWebsite> {
    const response = await this.api.patch(
      `/websites/${encodeURIComponent(id)}`,
      updates
    );
    return response.data.data;
  }

  async removeWebsite(id: string): Promise<void> {
    await this.api.delete(`/websites/${encodeURIComponent(id)}`);
  }

  async previewWebsite(input: {
    url: string;
    cssSelector?: string;
    useOllama?: boolean;
  }): Promise<{
    items: WebsiteItem[];
    rawText?: string;
    ollamaAvailable: boolean;
    warning?: string;
    suggestedCssSelector?: string;
  }> {
    const response = await this.api.post('/websites/preview', input, {
      timeout: 90000, // Ollama extraction can be slow
    });
    return response.data.data;
  }

  async scanWebsites(): Promise<WebsiteScanStatus> {
    const response = await this.api.post('/websites/scan');
    return response.data.data;
  }

  async scanSingleWebsite(id: string): Promise<WebsiteScanStatus> {
    const response = await this.api.post(
      `/websites/${encodeURIComponent(id)}/scan`
    );
    return response.data.data;
  }

  async cancelWebsiteScan(): Promise<{ cancelled: boolean }> {
    const response = await this.api.post('/websites/scan/cancel');
    return response.data.data;
  }

  async getWebsiteScanStatus(): Promise<WebsiteScanStatus> {
    const response = await this.api.get('/websites/scan/status');
    return response.data.data;
  }

  async getWebsiteItems(websiteId?: string): Promise<WebsiteItem[]> {
    const response = await this.api.get('/websites/items', {
      params: websiteId ? { websiteId } : undefined,
    });
    return response.data.data;
  }

  async bulkMarkWebsiteItemsSeen(
    itemIds: string[]
  ): Promise<{ updated: number; missing: string[] }> {
    const response = await this.api.post('/websites/items/bulk-seen', {
      itemIds,
    });
    return response.data.data;
  }

  async bulkDismissWebsiteItems(
    itemIds: string[]
  ): Promise<{ updated: number; missing: string[] }> {
    const response = await this.api.post('/websites/items/bulk-dismiss', {
      itemIds,
    });
    return response.data.data;
  }

  async markWebsiteItemSeen(itemId: string): Promise<void> {
    await this.api.post(`/websites/items/${encodeURIComponent(itemId)}/seen`);
  }

  async dismissWebsiteItem(itemId: string): Promise<void> {
    await this.api.post(
      `/websites/items/${encodeURIComponent(itemId)}/dismiss`
    );
  }

  async getWebsiteSettings(): Promise<WebsiteMonitoringSettings> {
    const response = await this.api.get('/websites/settings');
    return response.data.data;
  }

  async updateWebsiteSettings(
    settings: Partial<WebsiteMonitoringSettings>
  ): Promise<WebsiteMonitoringSettings> {
    const response = await this.api.post('/websites/settings', settings);
    return response.data.data;
  }

  async getOllamaStatus(): Promise<{
    available: boolean;
    model?: string;
    error?: string;
  }> {
    const response = await this.api.get('/websites/ollama/status');
    return response.data.data;
  }

  // ============================================
  // Release Tracking methods (Feature 5)
  // ============================================

  async getTrackedReleases(options?: {
    types?: string;
    vinylOnly?: boolean;
    upcomingOnly?: boolean;
    reissuesOnly?: boolean;
    artistMbid?: string;
    sortBy?: string;
    sortOrder?: string;
    limit?: number;
  }): Promise<{
    releases: TrackedRelease[];
    total: number;
  }> {
    const response = await this.api.get('/releases', { params: options });
    return { releases: response.data.data, total: response.data.total };
  }

  async getReleaseTrackingSyncStatus(): Promise<ReleaseTrackingSyncStatus> {
    const response = await this.api.get('/releases/sync');
    return response.data.data;
  }

  async startReleaseTrackingSync(): Promise<{
    message: string;
    status: ReleaseTrackingSyncStatus;
  }> {
    // Returns once the sync is running; poll getReleaseTrackingSyncStatus
    const response = await this.api.post('/releases/sync', {});
    return { message: response.data.message, status: response.data.data };
  }

  async cancelReleaseTrackingSync(): Promise<{ cancelled: boolean }> {
    const response = await this.api.post('/releases/sync/cancel');
    return response.data.data;
  }

  async getReleaseTrackingSettings(): Promise<{
    autoCheckOnStartup: boolean;
    checkFrequencyDays: number;
    notifyOnNewRelease: boolean;
    includeEps: boolean;
    includeSingles: boolean;
    includeCompilations: boolean;
    includeReissues: boolean;
  }> {
    const response = await this.api.get('/releases/settings');
    return response.data.data;
  }

  async saveReleaseTrackingSettings(settings: {
    autoCheckOnStartup?: boolean;
    checkFrequencyDays?: number;
    notifyOnNewRelease?: boolean;
    includeEps?: boolean;
    includeSingles?: boolean;
    includeCompilations?: boolean;
    includeReissues?: boolean;
  }): Promise<{
    autoCheckOnStartup: boolean;
    checkFrequencyDays: number;
    notifyOnNewRelease: boolean;
    includeEps: boolean;
    includeSingles: boolean;
    includeCompilations: boolean;
    includeReissues: boolean;
  }> {
    const response = await this.api.post('/releases/settings', settings);
    return response.data.data;
  }

  async getPendingDisambiguations(): Promise<{
    disambiguations: ArtistDisambiguationStatus[];
    total: number;
  }> {
    const response = await this.api.get('/releases/disambiguations');
    return { disambiguations: response.data.data, total: response.data.total };
  }

  async resolveDisambiguation(
    id: string,
    mbid: string | null
  ): Promise<ArtistDisambiguationStatus> {
    const response = await this.api.post(
      `/releases/disambiguations/${id}/resolve`,
      { mbid }
    );
    return response.data.data;
  }

  async skipDisambiguation(id: string): Promise<void> {
    await this.api.post(`/releases/disambiguations/${id}/skip`);
  }

  async getArtistMbidMappings(): Promise<{
    mappings: ArtistMbidMapping[];
    total: number;
  }> {
    const response = await this.api.get('/releases/mappings');
    return { mappings: response.data.data, total: response.data.total };
  }

  async setArtistMbidMapping(
    artistName: string,
    mbid: string | null
  ): Promise<ArtistMbidMapping> {
    const response = await this.api.post('/releases/mappings', {
      artistName,
      mbid,
    });
    return response.data.data;
  }

  async removeArtistMbidMapping(artistName: string): Promise<void> {
    await this.api.delete(
      `/releases/mappings/${encodeURIComponent(artistName)}`
    );
  }

  async searchMusicBrainzArtist(
    name: string
  ): Promise<MusicBrainzArtistMatch[]> {
    const response = await this.api.get('/releases/search/artist', {
      params: { name },
    });
    return response.data.data;
  }

  async checkVinylAvailability(): Promise<{ checked: number }> {
    const response = await this.api.post('/releases/check-vinyl');
    return response.data.data;
  }

  async checkSingleReleaseVinyl(mbid: string): Promise<TrackedRelease> {
    const response = await this.api.post(`/releases/check-vinyl/${mbid}`);
    return response.data.data;
  }

  async fetchReleaseCoverArt(): Promise<{ updated: number }> {
    // One Cover Art Archive lookup (about 2s) per release without a cover,
    // which can be hundreds after a sync that found reissues
    const response = await this.api.post('/releases/fetch-covers', undefined, {
      timeout: 900000, // 15 minutes
    });
    return response.data.data;
  }

  async addReleaseToWishlist(mbid: string): Promise<void> {
    await this.api.post(`/releases/${mbid}/wishlist`);
  }

  async getCollectionArtistsForReleases(): Promise<{
    artists: CollectionArtist[];
    total: number;
  }> {
    const response = await this.api.get('/releases/collection-artists');
    return { artists: response.data.data, total: response.data.total };
  }

  // Hidden releases and excluded artists

  async getHiddenReleases(): Promise<HiddenRelease[]> {
    const response = await this.api.get('/releases/hidden');
    return response.data.data;
  }

  async hideRelease(
    mbid: string,
    title: string,
    artistName: string
  ): Promise<void> {
    await this.api.post('/releases/hidden', { mbid, title, artistName });
  }

  async unhideRelease(mbid: string): Promise<void> {
    await this.api.delete(`/releases/hidden/${mbid}`);
  }

  async getExcludedArtists(): Promise<ExcludedArtistResponse[]> {
    const response = await this.api.get('/releases/excluded-artists');
    return response.data.data;
  }

  async excludeArtist(artistName: string, artistMbid?: string): Promise<void> {
    await this.api.post('/releases/excluded-artists', {
      artistName,
      artistMbid,
    });
  }

  async includeArtist(artistName: string): Promise<void> {
    await this.api.delete(
      `/releases/excluded-artists/${encodeURIComponent(artistName)}`
    );
  }

  async getReleaseFiltersCounts(): Promise<{
    releases: number;
    artists: number;
  }> {
    const response = await this.api.get('/releases/filters/counts');
    return response.data.data;
  }

  // ===================================
  // Backup & Restore
  // ===================================

  /**
   * Get a preview of what would be included in a backup.
   */
  async getBackupPreview(): Promise<BackupPreview> {
    const response = await this.api.get('/backup/preview');
    return response.data.data;
  }

  /**
   * Export a backup file.
   * Returns the backup as a Blob for download.
   */
  async exportBackup(options: BackupExportOptions): Promise<Blob> {
    const response = await this.api.post('/backup/export', options, {
      responseType: 'blob',
    });
    return response.data;
  }

  // ============================================
  // Export (see .plan/done/pocket-list-export-plan.md)
  // ============================================

  /**
   * Snapshot freshness of the cached data the exports read from
   * (wishlist sync time, collection cache completeness).
   */
  async getExportMeta(): Promise<ExportSnapshotMeta> {
    const response = await this.api.get('/export/meta');
    return response.data.data;
  }

  /**
   * Every want's rowId ("discogs-want:<WishlistItem.id>",
   * "local-want:<LocalWantItem.id>") in the Pocket List's record store
   * order; the first `hipHop` of them are on the Hip Hop shelf
   */
  async getWishlistStoreOrder(): Promise<{ order: string[]; hipHop: number }> {
    const response = await this.api.get('/export/pocket-list/wishlist-order');
    const { order, hipHop } = response.data.data;
    return { order, hipHop: typeof hipHop === 'number' ? hipHop : 0 };
  }

  /**
   * Check a Record: whether a record is owned, wanted or was traded away,
   * from an artist/title search or a Discogs release URL or id
   */
  async checkRecord(query: string): Promise<RecordCheckResult> {
    const response = await this.api.get('/lookup/check', {
      params: { q: query },
    });
    return response.data.data;
  }

  /**
   * Generate the Pocket List PDF. Goes through the shared axios instance (as a
   * blob, like `exportBackup`) so the API-token header is attached; a plain
   * `<a href>` would not send it. Rendering can take a while, hence the longer
   * per-request timeout. Error bodies arrive as a JSON blob, so the server's
   * message is read out of it and rethrown as the Error message.
   */
  async exportPocketList(
    options: PocketListOptions,
    signal?: AbortSignal
  ): Promise<{ blob: Blob; filename: string }> {
    const includesWishlist = options.lists.includes('wishlist');
    const params: Record<string, string> = {
      lists: options.lists.join(','),
      details: (['format', 'pressing', 'notes'] as const)
        .filter(key => options.details[key])
        .join(','),
      flagOwned: String(options.flagOwnedVersions),
    };
    if (includesWishlist) {
      params.sources = options.wishlistSources.join(',');
    }

    try {
      const response = await this.api.get('/export/pocket-list', {
        params,
        responseType: 'blob',
        timeout: 90000,
        signal,
      });
      const header = response.headers?.['content-disposition'];
      const filename =
        filenameFromContentDisposition(
          typeof header === 'string' ? header : null
        ) ?? defaultPocketListFilename(options.lists);
      return { blob: response.data, filename };
    } catch (error) {
      throw new Error(await pocketListErrorMessage(error));
    }
  }

  /**
   * Record-store filing (Pocket List order): cache coverage and the
   * background refresh's progress
   */
  async getFilingStatus(): Promise<RecordStoreFilingStatus> {
    const response = await this.api.get('/filing/status');
    return response.data.data;
  }

  /** Start fetching missing MusicBrainz sort names and Discogs master years */
  async startFilingRefresh(full = false): Promise<RecordStoreFilingJobStatus> {
    const response = await this.api.post('/filing/refresh', { full });
    return response.data.data;
  }

  async cancelFilingRefresh(): Promise<void> {
    await this.api.post('/filing/cancel');
  }

  /** Every artist in the collection and wishlist, in filing order */
  async getFilingArtists(): Promise<ArtistFilingRow[]> {
    const response = await this.api.get('/filing/artists');
    return response.data.data;
  }

  /** Set "file under" for an artist; an empty value removes the override */
  async setFilingOverride(
    artist: string,
    fileUnder: string
  ): Promise<ArtistFilingOverride | null> {
    const response = await this.api.put('/filing/overrides', {
      artist,
      fileUnder,
    });
    return response.data.data;
  }

  /**
   * Preview what would happen if a backup was imported.
   */
  async previewBackupImport(backupJson: string): Promise<BackupImportPreview> {
    const response = await this.api.post('/backup/import/preview', {
      backup: backupJson,
    });
    return response.data.data;
  }

  /**
   * Import a backup file.
   */
  async importBackup(
    backupJson: string,
    options: BackupImportOptions
  ): Promise<BackupImportResult> {
    const response = await this.api.post('/backup/import', {
      backup: backupJson,
      ...options,
    });
    return response.data.data;
  }

  /**
   * Get auto-backup settings.
   */
  async getBackupSettings(): Promise<BackupSettings> {
    const response = await this.api.get('/backup/settings');
    return response.data.data;
  }

  /**
   * Update auto-backup settings.
   */
  async updateBackupSettings(
    settings: Partial<BackupSettings>
  ): Promise<BackupSettings> {
    const response = await this.api.put('/backup/settings', settings);
    return response.data.data;
  }

  /**
   * List available auto-backup files.
   */
  async listAutoBackups(): Promise<AutoBackupInfo[]> {
    const response = await this.api.get('/backup/auto-backups');
    return response.data.data;
  }

  /**
   * Delete an auto-backup file.
   */
  async deleteAutoBackup(filename: string): Promise<void> {
    await this.api.delete(
      `/backup/auto-backups/${encodeURIComponent(filename)}`
    );
  }

  /**
   * Manually trigger an auto-backup.
   */
  async runAutoBackup(): Promise<void> {
    await this.api.post('/backup/auto-backup/run');
  }

  // ============================================
  // Discard Pile methods (Feature 7)
  // ============================================

  /**
   * Get all discard pile items.
   */
  async getDiscardPile(): Promise<DiscardPileItem[]> {
    const response = await this.api.get('/discard-pile');
    return response.data.data;
  }

  /**
   * Get discard pile statistics.
   */
  async getDiscardPileStats(): Promise<DiscardPileStats> {
    const response = await this.api.get('/discard-pile/stats');
    return response.data.data;
  }

  /**
   * Get collection IDs in discard pile (for badges in collection view).
   */
  async getDiscardPileCollectionIds(): Promise<number[]> {
    const response = await this.api.get('/discard-pile/ids');
    return response.data.data;
  }

  /**
   * Add an item to the discard pile.
   */
  async addToDiscardPile(
    item: AddDiscardPileItemRequest
  ): Promise<DiscardPileItem> {
    const response = await this.api.post('/discard-pile', item);
    return response.data.data;
  }

  /**
   * Bulk add multiple items to the discard pile.
   */
  async bulkAddToDiscardPile(
    items: AddDiscardPileItemRequest[]
  ): Promise<{ items: DiscardPileItem[]; total: number; skipped: number }> {
    const response = await this.api.post('/discard-pile/bulk', { items });
    return {
      items: response.data.data,
      total: response.data.total,
      skipped: response.data.skipped,
    };
  }

  /**
   * Update a discard pile item.
   */
  async updateDiscardPileItem(
    id: string,
    updates: UpdateDiscardPileItemRequest
  ): Promise<DiscardPileItem> {
    const response = await this.api.put(`/discard-pile/${id}`, updates);
    return response.data.data;
  }

  /**
   * Remove an item from the discard pile.
   */
  async removeFromDiscardPile(id: string): Promise<void> {
    await this.api.delete(`/discard-pile/${id}`);
  }

  /**
   * Bulk remove multiple items from the discard pile.
   */
  async bulkRemoveFromDiscardPile(ids: string[]): Promise<number> {
    const response = await this.api.delete('/discard-pile/bulk', {
      data: { ids },
    });
    return response.data.removed;
  }

  /**
   * Mark a discard pile item as sold.
   */
  async markDiscardItemSold(
    id: string,
    salePrice?: number
  ): Promise<DiscardPileItem> {
    const response = await this.api.post(`/discard-pile/${id}/sold`, {
      salePrice,
    });
    return response.data.data;
  }

  /**
   * Mark a discard pile item as listed for sale.
   */
  async markDiscardItemListed(
    id: string,
    marketplaceUrl: string
  ): Promise<DiscardPileItem> {
    const response = await this.api.post(`/discard-pile/${id}/listed`, {
      marketplaceUrl,
    });
    return response.data.data;
  }

  /**
   * Mark a discard pile item as traded in.
   */
  async markDiscardItemTradedIn(id: string): Promise<DiscardPileItem> {
    const response = await this.api.post(`/discard-pile/${id}/traded-in`);
    return response.data.data;
  }

  /**
   * Bulk mark discard pile items as traded in.
   */
  async bulkMarkDiscardItemsTradedIn(
    ids: string[]
  ): Promise<{ succeeded: string[]; failed: string[] }> {
    const response = await this.api.post('/discard-pile/bulk/traded-in', {
      ids,
    });
    return response.data.data;
  }

  /**
   * Bulk refresh estimated values from Discogs marketplace data.
   */
  async refreshDiscardPileValues(): Promise<{
    jobId?: string;
    updated?: number;
  }> {
    const response = await this.api.post('/discard-pile/refresh-values');
    return response.data;
  }

  // Job status tracking
  async getJobStatuses(): Promise<
    {
      id: string;
      type: string;
      status: string;
      message: string;
      error?: string;
      startedAt: number;
      completedAt?: number;
    }[]
  > {
    const response = await this.api.get('/jobs');
    return response.data.data;
  }

  // ============================================
  // Recommendations methods
  // ============================================

  async getRecommendations(params?: {
    count?: number;
    window?: number;
    excludeRecent?: boolean;
    minScore?: number;
  }): Promise<ApiResponse<RecommendationResult[]>> {
    const response = await this.api.get('/recommendations', { params });
    return response.data;
  }

  async getRecommendationDebug(releaseId: number): Promise<
    ApiResponse<{
      release: DiscogsRelease;
      breakdown: {
        cosine: number;
        artistSimilarity: number;
        recency: number;
        diversity: number;
      };
      explanation: string;
    }>
  > {
    const response = await this.api.get(`/recommendations/debug/${releaseId}`);
    return response.data;
  }

  async submitRecommendationFeedback(
    releaseId: number,
    action: 'played' | 'skipped' | 'not_interested'
  ): Promise<ApiResponse<{ success: boolean }>> {
    const response = await this.api.post('/recommendations/feedback', {
      releaseId,
      action,
    });
    return response.data;
  }

  async getRecommendationSettings(): Promise<
    ApiResponse<RecommendationSettings>
  > {
    const response = await this.api.get('/recommendations/settings');
    return response.data;
  }

  async updateRecommendationSettings(
    settings: Partial<RecommendationSettings>
  ): Promise<ApiResponse<RecommendationSettings>> {
    const response = await this.api.put('/recommendations/settings', settings);
    return response.data;
  }

  // ============================================
  // Embeddings methods
  // ============================================

  async getEmbeddingStatus(): Promise<ApiResponse<EmbeddingStatus>> {
    const response = await this.api.get('/embeddings/status');
    return response.data;
  }

  async rebuildEmbeddings(): Promise<ApiResponse<{ status: string }>> {
    const response = await this.api.post('/embeddings/rebuild');
    return response.data;
  }

  async refreshEmbedding(
    releaseId: number
  ): Promise<ApiResponse<{ success: boolean }>> {
    const response = await this.api.post(`/embeddings/refresh/${releaseId}`);
    return response.data;
  }

  async cancelEmbeddingRebuild(): Promise<ApiResponse<{ success: boolean }>> {
    const response = await this.api.post('/embeddings/cancel');
    return response.data;
  }

  // ============================================
  // Memory Scrobble methods
  // ============================================

  async getMemoryScrobbleCollections(): Promise<
    ApiResponse<SavedCollection[]>
  > {
    const response = await this.api.get('/memory-scrobble/collections');
    return response.data;
  }

  async createMemoryScrobbleCollection(
    name: string,
    description?: string
  ): Promise<ApiResponse<SavedCollection>> {
    const response = await this.api.post('/memory-scrobble/collections', {
      name,
      description,
    });
    return response.data;
  }

  async getMemoryScrobbleCollection(
    id: string
  ): Promise<ApiResponse<SavedCollection>> {
    const response = await this.api.get(`/memory-scrobble/collections/${id}`);
    return response.data;
  }

  async updateMemoryScrobbleCollection(
    id: string,
    name?: string,
    description?: string
  ): Promise<ApiResponse<SavedCollection>> {
    const response = await this.api.put(`/memory-scrobble/collections/${id}`, {
      name,
      description,
    });
    return response.data;
  }

  async deleteMemoryScrobbleCollection(id: string): Promise<ApiResponse<void>> {
    const response = await this.api.delete(
      `/memory-scrobble/collections/${id}`
    );
    return response.data;
  }

  async importMemoryScrobbleCollectionCsv(
    id: string,
    csvContent: string
  ): Promise<
    ApiResponse<{
      imported: number;
      errors: string[];
      unmatched: SavedCollectionTrack[];
    }>
  > {
    const response = await this.api.post(
      `/memory-scrobble/collections/${id}/import`,
      { csvContent }
    );
    return response.data;
  }

  async addMemoryScrobbleCollectionTrack(
    id: string,
    track: {
      artist: string;
      track: string;
      album?: string;
      duration?: number;
      lastfmMatch?: boolean;
    }
  ): Promise<ApiResponse<SavedCollection>> {
    const response = await this.api.post(
      `/memory-scrobble/collections/${id}/tracks`,
      track
    );
    return response.data;
  }

  async removeMemoryScrobbleCollectionTrack(
    id: string,
    position: number
  ): Promise<ApiResponse<void>> {
    const response = await this.api.delete(
      `/memory-scrobble/collections/${id}/tracks/${position}`
    );
    return response.data;
  }

  async replaceMemoryScrobbleCollectionTrack(
    id: string,
    position: number,
    track: {
      artist: string;
      track: string;
      album?: string;
      duration?: number;
      lastfmMatch?: boolean;
    }
  ): Promise<ApiResponse<SavedCollectionTrack>> {
    const response = await this.api.put(
      `/memory-scrobble/collections/${id}/tracks/${position}`,
      track
    );
    return response.data;
  }

  async searchMemoryScrobbleTracks(
    query: string,
    limit?: number
  ): Promise<ApiResponse<TrackSearchResult[]>> {
    const response = await this.api.get('/memory-scrobble/search', {
      params: { q: query, limit },
    });
    return response.data;
  }

  async lookupMemoryScrobbleDuration(
    artist: string,
    track: string,
    album?: string
  ): Promise<ApiResponse<DurationLookupResult>> {
    const response = await this.api.get('/memory-scrobble/duration', {
      params: { artist, track, album },
    });
    return response.data;
  }

  async prepareMemoryScrobble(
    sessionStart: number,
    sessionEnd: number,
    tracks: Array<{
      artist: string;
      track: string;
      album?: string;
      duration?: number;
      source: string;
    }>
  ): Promise<ApiResponse<{ tracks: ScrobbleTrack[]; overflows: boolean }>> {
    const response = await this.api.post('/memory-scrobble/prepare', {
      sessionStart,
      sessionEnd,
      tracks,
    });
    return response.data;
  }

  // ============================================
  // Smart Crates
  // ============================================

  // Smart track playlists

  async getPlaylists(): Promise<PlaylistSummary[]> {
    const response = await this.api.get('/playlists');
    return response.data.data;
  }

  async getPlaylist(id: string): Promise<PlaylistEvaluation> {
    const response = await this.api.get(`/playlists/${id}`);
    return response.data.data;
  }

  async previewPlaylist(input: PlaylistInput): Promise<PlaylistEvaluation> {
    const response = await this.api.post('/playlists/preview', input);
    return response.data.data;
  }

  async createPlaylist(input: PlaylistInput): Promise<Playlist> {
    const response = await this.api.post('/playlists', input);
    return response.data.data;
  }

  async updatePlaylist(id: string, patch: PlaylistPatch): Promise<Playlist> {
    const response = await this.api.put(`/playlists/${id}`, patch);
    return response.data.data;
  }

  async deletePlaylist(id: string): Promise<void> {
    await this.api.delete(`/playlists/${id}`);
  }

  /** Leave a song out of a playlist, or put it back */
  async setPlaylistSongExcluded(
    id: string,
    songKey: string,
    label: string,
    excluded: boolean
  ): Promise<Playlist> {
    const response = await this.api.put(`/playlists/${id}/excluded`, {
      songKey,
      label,
      excluded,
    });
    return response.data.data;
  }

  async getCrates(): Promise<CrateSummary[]> {
    const response = await this.api.get('/crates');
    return response.data.data;
  }

  async getCrateTemplates(): Promise<CrateTemplate[]> {
    const response = await this.api.get('/crates/templates');
    return response.data.data;
  }

  async getCrate(
    id: string
  ): Promise<{ crate: Crate; evaluation: CrateEvaluation }> {
    const response = await this.api.get(`/crates/${id}`);
    return response.data.data;
  }

  async createCrate(input: CrateInput): Promise<Crate> {
    const response = await this.api.post('/crates', input);
    return response.data.data;
  }

  async updateCrate(id: string, patch: CratePatch): Promise<Crate> {
    const response = await this.api.put(`/crates/${id}`, patch);
    return response.data.data;
  }

  async deleteCrate(id: string): Promise<void> {
    await this.api.delete(`/crates/${id}`);
  }

  async previewCrate(
    rules: CrateRule[],
    sort?: CrateSort
  ): Promise<CrateEvaluation> {
    const response = await this.api.post('/crates/preview', { rules, sort });
    return response.data.data;
  }

  async setCrateOverride(
    id: string,
    releaseIds: number[],
    action: 'include' | 'exclude'
  ): Promise<Crate> {
    const response = await this.api.post(`/crates/${id}/overrides`, {
      releaseIds,
      action,
    });
    return response.data.data;
  }

  async clearCrateOverrides(id: string, releaseIds: number[]): Promise<Crate> {
    const response = await this.api.delete(`/crates/${id}/overrides`, {
      data: { releaseIds },
    });
    return response.data.data;
  }

  async removeStaleCrateOverrides(id: string): Promise<Crate> {
    const response = await this.api.delete(`/crates/${id}/overrides/stale`);
    return response.data.data;
  }

  async getCratesForRelease(
    releaseId: number
  ): Promise<Array<{ id: string; name: string }>> {
    const response = await this.api.get(`/crates/for-release/${releaseId}`);
    return response.data.data;
  }

  /** Seconds per release ID, for releases whose every track has a length */
  async getReleaseRuntimes(): Promise<Record<number, number>> {
    const response = await this.api.get('/crates/release-runtimes');
    return response.data.data;
  }

  async getCrateSuggestions(
    limit: 1 | 3 = 3
  ): Promise<CrateSuggestionsResponse> {
    const response = await this.api.get('/crates/suggestions', {
      params: { limit },
    });
    return response.data.data;
  }

  async rerollCrateSuggestions(): Promise<CrateSuggestionsResponse> {
    const response = await this.api.post('/crates/suggestions/reroll');
    return response.data.data;
  }

  async dismissCrateSuggestion(
    candidateKey: string
  ): Promise<CrateSuggestionsResponse> {
    const response = await this.api.post(
      `/crates/suggestions/${encodeURIComponent(candidateKey)}/dismiss`
    );
    return response.data.data;
  }

  async resetCrateSuggestionHistory(): Promise<void> {
    await this.api.delete('/crates/suggestions/history');
  }

  // Update base URL (for when server URL changes)
  updateBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl;
    this.api.defaults.baseURL = `${baseUrl}/api/v1`;
  }
}

/** Fallback when `Content-Disposition` isn't readable (e.g. not CORS-exposed) */
function defaultPocketListFilename(lists: PocketListOptions['lists']): string {
  const kinds = (['wishlist', 'collection'] as const).filter(kind =>
    lists.includes(kind)
  );
  const date = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `listenography-pocket-list-${kinds.join('-')}-${ymd}.pdf`;
}

/**
 * The server's error message for a failed blob request. The body of an error
 * response is a Blob holding `{ success: false, error }`.
 */
async function pocketListErrorMessage(error: unknown): Promise<string> {
  const err = error as {
    code?: string;
    message?: string;
    response?: { status?: number; data?: unknown };
  };
  const data = err?.response?.data;
  let body: unknown = data;
  try {
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      body = JSON.parse(await readBlobText(data));
    } else if (typeof data === 'string') {
      body = JSON.parse(data);
    }
  } catch {
    body = undefined;
  }
  const serverError = (body as { error?: unknown } | undefined)?.error;
  if (typeof serverError === 'string' && serverError) return serverError;
  if (err?.code === 'ECONNABORTED') {
    return 'The PDF took too long to generate. Please try again.';
  }
  if (err?.response?.status) {
    return `Pocket List export failed (HTTP ${err.response.status})`;
  }
  return error instanceof Error && error.message
    ? error.message
    : 'Pocket List export failed';
}

// Create a singleton instance
let apiService: ApiService;

export const getApiService = (baseUrl?: string): ApiService => {
  if (!apiService) {
    apiService = new ApiService(baseUrl);
  } else if (baseUrl && apiService['baseUrl'] !== baseUrl) {
    apiService.updateBaseUrl(baseUrl);
  }
  return apiService;
};

export default ApiService;
