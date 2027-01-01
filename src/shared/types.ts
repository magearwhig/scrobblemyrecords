export interface DiscogsRelease {
  id: number;
  master_id?: number;
  title: string;
  artist: string;
  year?: number;
  format: string[];
  genres?: string[];
  styles?: string[];
  label: string[];
  catalog_number?: string;
  cover_image?: string;
  resource_url: string;
  tracklist?: Track[];
  /** TRACKLIST_VERSION the tracklist was saved with; absent means 1 */
  tracklistVersion?: number;
  /** When these details were fetched from Discogs (ms) */
  fetchedAt?: number;
}

export interface Track {
  /** Empty for a heading ("Side A") */
  position: string;
  title: string;
  duration?: string;
  artist?: string;
  /**
   * Parts of one track that Discogs lists separately ("Intro", "Sweet
   * Jane"); scrobbled as one track unless split. See shared/utils/tracklist.
   */
  subTracks?: Track[];
}

/**
 * Custom note field from Discogs collection.
 * Users can define custom fields in their collection settings.
 */
export interface CollectionNote {
  field_id: number;
  value: string;
}

export interface CollectionItem {
  id: number;
  release: DiscogsRelease;
  folder_id?: number;
  date_added: string;
  rating?: number;
  notes?: CollectionNote[];
  selected?: boolean;
}

export interface ScrobbleTrack {
  artist: string;
  track: string;
  album?: string;
  timestamp?: number;
  duration?: number;
  albumCover?: string;
  scrobbleStatus?: 'success' | 'failed' | 'ignored';
}

export interface ScrobbleSession {
  id: string;
  tracks: ScrobbleTrack[];
  timestamp: number;
  status: 'pending' | 'in-progress' | 'completed' | 'failed';
  error?: string;
  progress?: {
    current: number;
    total: number;
    success: number;
    failed: number;
    ignored: number;
  };
}

/** One page of local scrobble sessions, newest first */
export interface ScrobbleSessionPage {
  sessions: ScrobbleSession[];
  /** Sessions matching the search, across all pages */
  total: number;
  /** Every session, search or not */
  unfilteredTotal: number;
}

export interface CollectionFilterPreset {
  id: string;
  name: string;
  filters: {
    format: string;
    yearFrom: string;
    yearTo: string;
    dateAdded: string;
  };
  createdAt: number; // milliseconds since epoch
}

/**
 * A single in-flight OAuth browser redirect awaiting its callback.
 *
 * Stored as a list rather than one slot per provider so that starting a second
 * sign-in does not silently break the first.
 */
export interface PendingOAuthTransaction {
  /** The value the callback must present: a request token or a nonce. */
  value: string;
  expiresAt: number;
}

export interface UserSettings {
  discogs: {
    token?: string;
    username?: string;
  };
  lastfm: {
    apiKey?: string;
    sessionKey?: string;
    username?: string;
  };
  preferences: {
    defaultTimestamp: 'now' | 'custom';
    batchSize: number;
    autoScrobble: boolean;
    historyDefaultTab?: 'sessions' | 'lastfm';
    collectionPresets?: CollectionFilterPreset[];
  };
  temp?: {
    oauthTokenSecret?: string;
    /**
     * One-use binding for in-flight OAuth browser redirects.
     *
     * The callback routes cannot carry an Authorization header, so they are
     * exempt from API auth. These fields are what stops that exemption being a
     * hole: a callback is only honoured if it matches a pending transaction
     * that an authenticated request started, and each is consumed on use.
     */
    pendingDiscogsRequests?: PendingOAuthTransaction[];
    pendingLastFmNonces?: PendingOAuthTransaction[];
  };
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  pagination?: {
    page: number;
    pages: number;
    per_page: number;
    items: number;
  };
  timestamp?: number;
}

export interface AuthStatus {
  discogs: {
    authenticated: boolean;
    username?: string;
  };
  lastfm: {
    authenticated: boolean;
    username?: string;
  };
}

export interface AppState {
  loading: boolean;
  error: string | null;
  serverUrl: string;
}

export interface ScrobbleProgress {
  current: number;
  total: number;
  track?: string;
  status: 'preparing' | 'scrobbling' | 'completed' | 'error';
}

// Cache and progress tracking interfaces
export interface CollectionCacheProgress {
  username: string;
  totalPages?: number;
  currentPage?: number;
  completedPages?: number[];
  startTime?: number;
  endTime?: number;
  status: 'loading' | 'completed' | 'failed';
  error?: string;
}

export interface CachedCollectionData {
  data: CollectionItem[];
  timestamp: number;
}

export type LastFmPeriodType =
  | '7day'
  | '1month'
  | '3month'
  | '6month'
  | '12month';

// ============================================
// Play Suggestion Types
// ============================================

export interface SuggestionFactors {
  recencyGap: number; // Days since last play (uses full Last.fm history)
  neverPlayed: boolean; // Never scrobbled from any source
  recentAddition: number; // Days since added to collection
  artistAffinity: number; // 0-1 score based on top artists
  eraPreference: number; // 0-1 score based on decade preference
  userRating: number; // 0-5 rating from Discogs
  timeOfDay: number; // 0-1 score based on time patterns
  diversityPenalty: number; // Penalty for recent suggestion repetition
  albumCompleteness: number; // 0-1 ratio of tracks typically played
}

export interface SuggestionWeights {
  recencyGap: number;
  neverPlayed: number;
  recentAddition: number;
  artistAffinity: number;
  eraPreference: number;
  userRating: number;
  timeOfDay: number;
  diversityPenalty: number;
  albumCompleteness: number;
}

export interface SuggestionResult {
  album: CollectionItem;
  score: number;
  factors: SuggestionFactors;
  reason: string; // Human-readable explanation
}

export interface SuggestionSettings {
  weights: SuggestionWeights;
  excludeRecentlyPlayed: boolean;
  preferNeverPlayed: boolean;
}

// ============================================
// Scrobble History Index Types
// ============================================

export interface ScrobbleHistoryEntry {
  timestamp: number;
  track?: string;
}

export interface AlbumHistoryEntry {
  lastPlayed: number;
  playCount: number;
  plays: ScrobbleHistoryEntry[];
  /**
   * MusicBrainz release MBID Last.fm reported for this album, from the newest
   * play that had one. Saved from 2026-11 on, so older albums may lack it
   * until a full history sync.
   */
  mbid?: string;
}

export interface ScrobbleHistoryIndex {
  /** Newest scrobble timestamp (ms) seen by a sync; the incremental watermark */
  lastSyncTimestamp: number;
  /** Listening events in the index: album plays + unresolved plays */
  totalScrobbles: number;
  oldestScrobbleDate: number;
  albums: Record<string, AlbumHistoryEntry>; // key: normalized "artist|album"
  /**
   * Scrobbles with artist, track and timestamp but no album, keyed by
   * normalized artist. Counted in listening stats, not album stats.
   * Missing in files written before schema v2.
   */
  unresolved?: Record<string, AlbumHistoryEntry>;
  /** Scrobble total Last.fm reported on the last sync */
  lastfmTotal?: number;
  /** When lastfmTotal was read (ms) */
  lastfmTotalCheckedAt?: number;
  /** When the last sync finished successfully (ms) */
  lastSyncCompletedAt?: number;
  /** When a full-range backfill last finished (ms) */
  lastFullBackfillAt?: number;
  /**
   * Set while a full sync is saved part-way (first sync only); the next sync
   * runs the full sync again instead of an incremental one
   */
  fullSyncIncomplete?: boolean;
  schemaVersion?: number;
}

export interface SyncStatus {
  status: 'idle' | 'syncing' | 'paused' | 'completed' | 'error';
  progress: number; // 0-100
  currentPage: number;
  totalPages: number;
  scrobblesFetched: number;
  totalScrobbles: number;
  estimatedTimeRemaining?: number; // seconds
  error?: string;
  lastSyncTimestamp?: number;
}

export interface SyncSettings {
  autoSyncOnStartup: boolean;
  syncPace: 'fast' | 'normal' | 'slow'; // requests per second
}

// ============================================
// History Index Merge Types
// ============================================

/**
 * A proposal to merge duplicate history index entries.
 * Represents one source key being folded into a canonical target key.
 */
export interface MergeProposal {
  sourceKey: string; // Original key to be merged (e.g., "billy woods, kenny segal|hiding places")
  targetKey: string; // Target canonical key (e.g., "billy woods|hiding places")
  sourcePlayCount: number;
  targetPlayCount: number;
  mergedPlayCount: number; // After dedup by timestamp
}

/**
 * Report generated after running a history index merge operation.
 */
export interface MergeReport {
  mergedCount: number;
  proposals: MergeProposal[];
  backupPath: string;
}

// ============================================
// Discovery Types (Missing from Collection)
// ============================================

export interface MissingAlbum {
  artist: string;
  album: string;
  playCount: number;
  lastPlayed: number;
}

export interface MissingArtist {
  artist: string;
  playCount: number;
  albumCount: number; // number of different albums scrobbled
  lastPlayed: number;
}

/**
 * A track that was frequently played but hasn't been listened to recently.
 * Used by the Forgotten Favorites feature to resurface dormant favorites.
 */
export interface ForgottenTrack {
  artist: string;
  album: string; // Empty string means single/unknown
  track: string;
  allTimePlayCount: number; // Total plays ever
  lastPlayed: number; // Unix timestamp (seconds)
  daysSincePlay: number; // Calculated for display
  firstPlayed?: number; // When first scrobbled (optional)
  /** The owned record, decided on the server (play identity) */
  collectionItem?: CollectionItem;
}

/**
 * An artist played a lot who has no scrobbles in the dormant period
 * (Forgotten Favorites, Artists view). Counted by play identity.
 * Timestamps are Unix seconds; years are local calendar years.
 */
export interface ForgottenArtist {
  artist: string;
  allTimePlayCount: number;
  /** Last scrobble: the history can't say when a record was last played */
  lastPlayed: number;
  firstPlayed: number;
  daysSincePlay: number;
  /** Days with at least one scrobble: a lasting favorite vs a brief binge */
  listeningDays: number;
  /** Calendar years with at least one scrobble */
  yearsPlayed: number;
  /**
   * The year with the most scrobbles, the run of years around it with at
   * least half as many, and the artist's rank among all artists that year
   */
  peak: { year: number; from: number; to: number; plays: number; rank: number };
  /** The most-played album; carries the owned record when you own it */
  topAlbum?: {
    artist: string;
    album: string;
    plays: number;
    collectionItem?: CollectionItem;
  };
  /** The most-played track; album null for plays with no album */
  topTrack?: {
    artist: string;
    album: string | null;
    track: string;
    plays: number;
  };
  /** The record to pull: the most-played one you own, or any you own */
  ownedAlbum?: {
    artist: string;
    album: string;
    plays: number;
    collectionItem: CollectionItem;
  };
  /** Records you own by the artist (play identity) */
  ownedCount: number;
  ownedCoverUrl?: string;
}

/** Stats → Emerging Favorites: what the list counts */
export type EmergingFavoriteKind = 'artists' | 'albums' | 'tracks';

/**
 * An artist, album or track you started scrobbling a lot in the window
 * (New), or barely scrobbled before it and a lot in it (Rising)
 */
export interface EmergingFavorite {
  artist: string;
  /** Albums: the album. Tracks: the album it's on (null: no album) */
  album?: string | null;
  /** Tracks only */
  track?: string;
  /** Scrobbles in the window */
  plays: number;
  /** Scrobbles before the window */
  playsBefore: number;
  firstPlayed: number;
  lastPlayed: number;
  /** Days in the window with at least one scrobble */
  listeningDays: number;
  /** Scrobbles per week in the window, oldest first, the last ending now */
  weeks: number[];
  /** Albums and tracks: the artist was scrobbled before the window */
  knownArtist?: boolean;
  /** Artists: where to start (the most scrobbled in the window) */
  topAlbum?: { artist: string; album: string; plays: number };
  /** Artists and albums: the most scrobbled track in the window */
  topTrack?: {
    artist: string;
    album: string | null;
    track: string;
    plays: number;
  };
  /** The record you own: the one scrobbled most, or any by the artist */
  ownedRecord?: CollectionItem;
  /** Artists: records you own by them (play identity) */
  ownedCount?: number;
}

export interface EmergingFavoritesLists {
  new: EmergingFavorite[];
  rising: EmergingFavorite[];
}

export interface EmergingFavoritesResult {
  windowDays: number;
  artists: EmergingFavoritesLists;
  albums: EmergingFavoritesLists;
  tracks: EmergingFavoritesLists;
  /** The fewest scrobbles in the window to be listed */
  minPlays: Record<EmergingFavoriteKind, number>;
  /** Rows left out because the artist (or album) is hidden in Discovery */
  hiddenCount: number;
}

/** A Data Quality rule that found names counted separately (Settings → Data Quality) */
export type DataQualityKind =
  | 'artist-spelling'
  | 'album-suffix'
  | 'album-edition'
  | 'track-number'
  | 'track-part'
  /** Near matches (confidence possible): a typo, a title like another */
  | 'artist-near'
  | 'album-near'
  | 'track-near'
  /** An owned record no play counts for, and an album with plays like it */
  | 'ownership'
  /** A linked album mapping whose record isn't in the collection */
  | 'mapping-record-gone'
  /** A mapping that maps a name to itself */
  | 'mapping-redundant'
  /** A mapping no play is counted through */
  | 'mapping-unused';

export type DataQualityGroup =
  | 'artists'
  | 'albums'
  | 'tracks'
  | 'ownership'
  | 'mappings';

/** One of the names an issue says are the same thing */
export interface DataQualityCandidate {
  /** Stable within the issue (its play identity key) */
  id: string;
  /** Artist, album or track name to show */
  name: string;
  plays: number;
  /** Every spelling counted as this name, most played first */
  spellings: Array<{ name: string; plays: number }>;
  /** Title of the owned record this album is */
  ownedTitle?: string;
  /** Whether this name can be the one kept */
  canKeep: boolean;
}

/** Artists, albums or tracks counted separately that look like one thing */
export interface DataQualityIssue {
  /** Same for the same names on every scan */
  id: string;
  kind: DataQualityKind;
  group: DataQualityGroup;
  /**
   * likely: a rule's match. possible: a near match (a typo, a title like
   * another) that needs a look; never fixed in bulk
   */
  confidence: 'likely' | 'possible';
  /** The artist an album or track is by */
  artist?: string;
  /** The album a track is on */
  album?: string;
  candidates: DataQualityCandidate[];
  /** The candidate proposed as the name to keep */
  targetId: string;
  evidence: string[];
  /** Plays across all candidates */
  plays: number;
  /** Mappings group: the mapping the issue is about (no candidates) */
  mapping?: {
    type: 'album' | 'track';
    from: string;
    to: string;
  };
  /** The fix button, when it isn't "Count as one" */
  fixLabel?: string;
  /**
   * Changes when anything shown changes (plays, names, what can be kept), so
   * Apply can refuse a fix the user didn't see
   */
  revision: string;
  /** Possible matches: what Ollama thought, for this evidence */
  aiVerdict?: DataQualityAiVerdict;
}

/** Ollama's opinion on a possible match (advice only) */
export interface DataQualityAiVerdict {
  verdict: 'same' | 'different' | 'unsure';
  /** The candidate whose name it would keep */
  keep?: string;
  reason: string;
  /** The evidence lines it relied on */
  evidence: string[];
  model: string;
}

/** Asking Ollama about possible matches, in the background */
export interface DataQualityJudgeStatus {
  /** Ollama is on in Settings → AI and answering */
  available: boolean;
  running: boolean;
  /** This run (or the last one) */
  done: number;
  total: number;
  /** Replies that weren't usable; asked again next run */
  failed: number;
  /** Open possible matches with no verdict for the current model */
  pending: number;
  model?: string;
  error?: string;
}

/** Ollama verdicts, by issue (data-quality/ai-verdicts.json) */
export interface DataQualityVerdictStore {
  schemaVersion: 1;
  verdicts: Record<
    string,
    Omit<DataQualityAiVerdict, 'model'> & {
      /** sha1 of the prompt: a verdict shows only for the same evidence */
      promptHash: string;
      /** model name @ digest: another version asks again */
      model: string;
      at: number;
    }
  >;
}

/** A fix that was applied, and can be undone */
export interface DataQualityAppliedFix {
  id: string;
  issueId: string;
  kind: DataQualityKind;
  group: DataQualityGroup;
  /** What the fix did, in plain words */
  summary: string;
  appliedAt: number;
  /** Mappings it added or changed */
  changes: number;
}

export interface DataQualityReport {
  /** Asking Ollama about possible matches; absent when not set up */
  judge?: DataQualityJudgeStatus;
  open: DataQualityIssue[];
  ignored: DataQualityIssue[];
  applied: DataQualityAppliedFix[];
}

/** What a bulk Count as one did */
export interface DataQualityBulkApplyResult {
  applied: DataQualityAppliedFix[];
  /** Issues left as they were, with why */
  skipped: Array<{ issueId: string; reason: string }>;
}

/** What a bulk Undo did */
export interface DataQualityBulkUndoResult {
  undone: string[];
  failed: Array<{ id: string; reason: string }>;
}

/** An issue the user chose to leave as it is */
export interface DataQualityIgnoredItem {
  issueId: string;
  kind: DataQualityKind;
  group: DataQualityGroup;
  /** The names, for reading the file */
  label: string;
  ignoredAt: number;
}

export interface DataQualityIgnoredStore {
  schemaVersion: 1;
  items: DataQualityIgnoredItem[];
  /**
   * Suggested Album Merges dismissals already moved into `items`, so a
   * restored issue stays restored
   */
  translatedMergeIds?: string[];
}

/** One mapping a fix added, changed or removed, as it was before and after */
export interface DataQualityMappingChange<T> {
  key: string;
  before: T | null;
  after: T | null;
}

/** An applied fix with every mapping it changed, so Undo can put them back */
export interface DataQualityJournalEntry {
  id: string;
  issueId: string;
  kind: DataQualityKind;
  group: DataQualityGroup;
  summary: string;
  appliedAt: number;
  undoneAt?: number;
  changes: {
    artists: Array<DataQualityMappingChange<ArtistMapping>>;
    albums: Array<DataQualityMappingChange<AlbumMapping>>;
    tracks: Array<DataQualityMappingChange<TrackMapping>>;
  };
}

export interface DataQualityJournalStore {
  schemaVersion: 1;
  entries: DataQualityJournalEntry[];
}

/**
 * Manual mapping from Last.fm album/artist names to Discogs collection items.
 * Used when automatic matching fails (e.g., different naming conventions).
 */
export interface AlbumMapping {
  // The Last.fm naming (from scrobble history)
  historyArtist: string;
  historyAlbum: string;
  // The canonical album this history name is merged into. When collectionId is
  // set (> 0) this is a Discogs collection item and the mapping records
  // ownership; when 0 it is another history album name ("same album, not owned").
  collectionId: number; // CollectionItem.id, or 0 when not linked to the collection
  collectionArtist: string;
  collectionAlbum: string;
  /**
   * false: the plays' artist and the record's are different artists (e.g.
   * another orchestra's recording of a piece), so the link only counts the
   * plays toward the record and never makes the two names one artist.
   * Missing (or true): the same artist under another spelling.
   */
  sameArtist?: boolean;
  /**
   * With sameArtist false: the plays were scrobbled under the wrong artist
   * (e.g. Run The Jewels' RTJ4 as El-P's), so on this album they count for
   * the record's artist. The two artists stay separate everywhere else.
   */
  creditRecordArtist?: boolean;
  // Metadata
  createdAt: number;
}

export interface ArtistMapping {
  // The Last.fm artist name (from scrobble history)
  historyArtist: string;
  // The Discogs artist name (from collection)
  collectionArtist: string;
  // Metadata
  createdAt: number;
}

/**
 * Versioned store for album mappings (History->Collection)
 */
export interface AlbumMappingsStore {
  schemaVersion: 1;
  mappings: AlbumMapping[];
}

/**
 * Album merge suggestions the user dismissed (Suggested Album Merges, now
 * Settings → Data Quality). Kept so old backups still import.
 */
export interface DismissedAlbumMergesStore extends VersionedStore {
  schemaVersion: 1;
  items: Array<{ id: string; dismissedAt: number }>;
}

/**
 * Versioned store for artist mappings (History->Collection)
 */
export interface HistoryArtistMappingsStore {
  schemaVersion: 1;
  mappings: ArtistMapping[];
}

/**
 * Manual mapping for individual tracks in Forgotten Favorites.
 * Maps a track from Last.fm history (with different naming) to a track in the local cache.
 * Used when automatic normalization fails to match tracks.
 */
export interface TrackMapping {
  // The Last.fm naming (from scrobble history / Forgotten Favorites)
  historyArtist: string;
  historyAlbum: string;
  historyTrack: string;
  // The target track in local scrobble cache
  cacheArtist: string;
  cacheAlbum: string;
  cacheTrack: string;
  // Metadata
  createdAt: number;
}

/**
 * Versioned store for track mappings
 */
export interface TrackMappingsStore {
  schemaVersion: 1;
  mappings: TrackMapping[];
}

// ============================================
// Scrobble Artist Mappings (Discogs -> Last.fm)
// ============================================

/**
 * Artist mapping for scrobbling (Discogs name -> Last.fm name)
 * Used when Discogs artist names need to be corrected for Last.fm
 */
export interface ScrobbleArtistMapping {
  discogsName: string;
  lastfmName: string;
  dateAdded: number;
  lastUsed?: number;
}

/**
 * Statistics for scrobble artist mappings
 */
export interface ScrobbleArtistMappingStats {
  totalMappings: number;
  filePath: string;
  lastUpdated?: number;
}

/**
 * Suggestion for artist mapping (disambiguation artists)
 */
export interface ScrobbleArtistMappingSuggestion {
  artist: string;
  localScrobbles: number;
  suggestedMapping: string;
}

// ============================================
// Hidden Discovery Items
// ============================================

/**
 * Album hidden from Discovery page (e.g., podcasts, compilations)
 */
export interface HiddenAlbum {
  artist: string;
  album: string;
  hiddenAt: number; // Timestamp when hidden
}

/**
 * Artist hidden from Discovery page (e.g., podcast hosts)
 */
export interface HiddenArtist {
  artist: string;
  hiddenAt: number; // Timestamp when hidden
}

/**
 * Versioned store for hidden albums
 */
export interface HiddenAlbumsStore {
  schemaVersion: 1;
  items: HiddenAlbum[];
}

/**
 * Versioned store for hidden artists
 */
export interface HiddenArtistsStore {
  schemaVersion: 1;
  items: HiddenArtist[];
}

// ============================================
// AI Suggestion Types (Ollama)
// ============================================

export interface AISuggestionResult {
  album: CollectionItem | null;
  reasoning: string; // AI's explanation for the pick
  mood?: string; // Detected or suggested mood
  confidence: 'high' | 'medium' | 'low'; // Confidence level
}

// Alias for consistency
export type AISuggestion = AISuggestionResult;

export interface AISettings {
  enabled: boolean;
  ollamaUrl: string;
  model: string;
  connectionStatus: 'connected' | 'disconnected' | 'unknown';
}

export interface OllamaModel {
  name: string;
  size: number;
  modifiedAt: string;
}

// ============================================
// Stats Dashboard Types
// ============================================

export interface ArtistPlayCount {
  artist: string;
  playCount: number;
  imageUrl?: string;
  /** Records the artist owns, decided on the server (play identity) */
  ownedCount?: number;
  /** Cover of one owned record, used as the artist's picture */
  ownedCoverUrl?: string;
}

export interface NewArtistDetail {
  artist: string;
  firstPlayed: number; // Timestamp in milliseconds
  playCount: number; // Number of plays this month
}

export interface AlbumPlayCount {
  artist: string;
  album: string;
  playCount: number;
  lastPlayed: number;
  coverUrl?: string;
  inCollection?: boolean;
  collectionReleaseId?: number;
}

export interface TrackPlayCount {
  artist: string;
  album: string;
  track: string;
  playCount: number;
  lastPlayed: number;
}

export interface StreakInfo {
  currentStreak: number;
  longestStreak: number;
  currentStreakStart?: number; // Unix timestamp
  longestStreakStart?: number;
  longestStreakEnd?: number;
}

export interface ScrobbleCounts {
  today: number;
  thisWeek: number;
  thisMonth: number;
  thisYear: number;
  allTime: number;
}

export interface ListeningHours {
  today: number;
  thisWeek: number;
  thisMonth: number;
}

export interface CollectionCoverage {
  thisMonth: number; // Percentage 0-100
  thisYear: number;
  allTime: number;
  days30: number; // Rolling 30 days
  days90: number; // Rolling 90 days
  days365: number; // Rolling 365 days
  albumsPlayedThisMonth: number;
  albumsPlayedThisYear: number;
  albumsPlayedAllTime: number;
  albumsPlayedDays30: number;
  albumsPlayedDays90: number;
  albumsPlayedDays365: number;
  totalAlbums: number;
}

export interface MilestoneInfo {
  total: number;
  nextMilestone: number;
  scrobblesToNext: number;
  progressPercent: number;
  history: { milestone: number; reachedAt: number }[];
}

export interface CalendarHeatmapData {
  date: string; // YYYY-MM-DD
  count: number;
}

export interface StatsOverview {
  streaks: StreakInfo;
  counts: ScrobbleCounts;
  listeningHours: ListeningHours;
  newArtistsThisMonth: number;
  collectionCoverage: CollectionCoverage;
  milestones: MilestoneInfo;
}

export interface SourceBreakdownItem {
  source: string; // 'RecordScrobbles', 'Other'
  count: number;
  percentage: number;
}

export interface TimelineDataPoint {
  date: string; // YYYY-MM-DD or YYYY-MM or YYYY-Www depending on granularity
  count: number;
}

export interface DustyCornerAlbum {
  artist: string;
  album: string;
  coverUrl?: string;
  lastPlayed: number;
  daysSincePlay: number;
  collectionId: number;
}

export interface RankingItem {
  /**
   * Stable identity of the row across snapshots (two tracks can share a
   * name). Always sent by the server; optional for responses cached before it.
   */
  key?: string;
  name: string;
  artist?: string;
  /** Tracks: the album the track counts on; null when it has none */
  album?: string | null;
  count: number;
  rank: number;
}

export interface RankingSnapshot {
  period: string;
  timestamp: number;
  rankings: RankingItem[];
}

export interface RankingsOverTimeResponse {
  snapshots: RankingSnapshot[];
  type: 'tracks' | 'artists' | 'albums';
  topN: number;
}

// ============================================
// Listening Pattern Visualization Types (Feature 14)
// ============================================

/**
 * Single hour data point for hourly distribution
 */
export interface HourlyDistributionData {
  hour: number; // 0-23
  count: number;
}

/**
 * Hourly distribution result with insight
 */
export interface HourlyDistributionResult {
  distribution: HourlyDistributionData[];
  peakHour: number;
  totalScrobbles: number;
  insight: 'morning' | 'afternoon' | 'evening' | 'night';
}

/**
 * Single day data point for day-of-week distribution
 */
export interface DayOfWeekDistributionData {
  day: number; // 0=Sunday through 6=Saturday
  dayName: string;
  count: number;
}

/**
 * Day-of-week distribution result with insight
 */
export interface DayOfWeekDistributionResult {
  distribution: DayOfWeekDistributionData[];
  peakDay: number;
  weekdayAvg: number;
  weekendAvg: number;
  insight: 'weekend' | 'weekday';
}

/**
 * Single genre entry with normalized weight
 */
export interface GenreData {
  name: string;
  weight: number; // 0.0-1.0, normalized
  artistCount: number; // How many of user's artists have this tag
}

/** Where the genres of an album or artist came from */
export type GenreSource =
  | 'album-override'
  | 'artist-override'
  /** The Discogs genres of a record you own */
  | 'record'
  /** The Discogs genres of the artist's records you own */
  | 'artist-records'
  | 'lastfm';

/** What an album's or artist's plays count as in genre-filtered stats */
export interface GenreInfo {
  genres: string[];
  source: GenreSource;
}

/** GET /api/v1/genres: the genres of an album or artist */
export interface GenreAnswer {
  info: GenreInfo | null;
  /** You set this album's (or artist's) genres yourself */
  overridden: boolean;
  /** False for a credit split into several artists: set theirs instead */
  editable: boolean;
}

/** A genre you set for an artist (album absent) or one album */
export interface GenreOverride {
  artist: string;
  album?: string;
  genres: string[];
  setAt: number;
}

/** GET /api/v1/stats/top/genres/:period */
export interface GenreSummary {
  /** Most played first. A play of two genres counts in both. */
  genres: Array<{ genre: string; playCount: number }>;
  totalPlays: number;
  /** Plays whose genre isn't known */
  unknownPlays: number;
  /** Artists of those plays still to be looked up on Last.fm */
  pendingArtists: number;
}

/**
 * Genre distribution result from Last.fm tag analysis
 */
export interface GenreDistributionResult {
  genres: GenreData[];
  totalArtistsAnalyzed: number;
  lastUpdated: number; // milliseconds
}

/**
 * Cache store for Last.fm artist tags.
 * Per-entry TTL: 30 days.
 */
export interface ArtistTagsCacheStore extends VersionedStore {
  tags: Record<
    string,
    { tags: Array<{ name: string; count: number }>; fetchedAt: number }
  >;
}

/**
 * Album data for a single year in On This Day
 */
export interface OnThisDayYear {
  year: number;
  yearsAgo: number;
  totalScrobbles: number;
  albums: Array<{
    artist: string;
    album: string;
    playCount: number;
    coverUrl: string | null;
  }>;
}

/**
 * On This Day result across multiple years
 */
export interface OnThisDayResult {
  date: { month: number; day: number };
  years: OnThisDayYear[];
}

/**
 * Albums played on a specific date (heatmap drill-down)
 */
export interface DateAlbumsResult {
  date: string; // YYYY-MM-DD
  totalScrobbles: number;
  albums: Array<{
    artist: string;
    album: string;
    playCount: number;
    coverUrl: string | null;
  }>;
}

// ============================================
// Artist & Track Deep Dive Types
// ============================================

export interface ArtistDetailResponse {
  artist: string;
  totalPlayCount: number;
  firstPlayed: number | null; // Unix timestamp (seconds)
  lastPlayed: number | null; // Unix timestamp (seconds)
  /** The first and most recent track listened to (plays with a track) */
  firstTrack?: ListenedTrack;
  lastTrack?: ListenedTrack;
  periodCounts: {
    thisWeek: number;
    thisMonth: number;
    thisYear: number;
    allTime: number;
  };
  playTrend: Array<{
    period: string; // 'YYYY-MM' or 'YYYY-Www'
    count: number;
  }>;
  topTracks: Array<{
    track: string;
    album: string;
    playCount: number;
    lastPlayed: number;
  }>;
  /** Albums played, then records owned but never played (playCount 0) */
  albums: Array<{
    album: string;
    playCount: number;
    /** null for a record owned but never played */
    lastPlayed: number | null;
    coverUrl?: string;
    inCollection: boolean;
    collectionReleaseId?: number;
    /** Owned copy (CollectionItem.id and Discogs names), used as a merge target */
    collectionItemId?: number;
    collectionArtist?: string;
    collectionAlbum?: string;
    /** Raw scrobble history artist/album names merged into this entry */
    historyEntries?: Array<{ artist: string; album: string }>;
  }>;
  imageUrl?: string;
}

// Album labels for label pages (see backend AlbumLabelService)

export type AlbumLabelSource = 'musicbrainz' | 'discogs' | 'override';

/** What the app knows about an unowned album's label */
export interface AlbumLabelInfo {
  labels: string[];
  source: AlbumLabelSource;
  status: 'found' | 'unsure' | 'none' | 'override';
  matchedArtist?: string;
  matchedTitle?: string;
  year?: number;
}

export interface AlbumLabelStatus {
  total: number;
  checked: number;
  found: number;
  unsure: number;
  notFound: number;
  overridden: number;
  pending: number;
  running: boolean;
  lastRunAt?: number;
}

/**
 * Listening on albums you own on one label (GET /api/v1/stats/label/:name).
 * Plays count to the labels of the owned copy, so a play of an album on two
 * labels counts on both and label totals don't add up to total plays.
 */
/** One row of the Top Labels list on the stats page */
export interface LabelPlayCount {
  /** Most common spelling (from your copies when you own any) */
  label: string;
  /** Grouping key (see shared/utils/labels labelKey) */
  labelKey: string;
  playCount: number;
  /** Plays of albums you own on the label */
  ownedPlayCount: number;
  /** Albums on the label played in the period */
  albumCount: number;
  lastPlayed: number;
  /** Cover of the most played owned album on the label */
  coverUrl?: string;
}

export interface LabelDetailResponse {
  /** Grouping key (see shared/utils/labels labelKey) */
  labelKey: string;
  /** Most common spelling in the collection */
  label: string;
  /** Other spellings grouped under this label */
  otherSpellings: string[];
  totalPlayCount: number;
  /** Plays of albums you own on this label */
  ownedPlayCount: number;
  /** Plays of albums you don't own, by looked-up or owner-set label */
  lookedUpPlayCount: number;
  /** Whether albums you don't own were counted */
  includeUnowned: boolean;
  firstPlayed: number | null; // Unix timestamp (seconds)
  lastPlayed: number | null; // Unix timestamp (seconds)
  /** The first and most recent track listened to (plays with a track) */
  firstTrack?: ListenedTrack;
  lastTrack?: ListenedTrack;
  periodCounts: {
    thisWeek: number;
    thisMonth: number;
    thisYear: number;
    allTime: number;
  };
  playTrend: Array<{ period: string; count: number }>;
  topArtists: Array<{
    artist: string;
    playCount: number;
    albumCount: number;
    lastPlayed: number;
  }>;
  topAlbums: Array<{
    artist: string;
    album: string;
    playCount: number;
    lastPlayed: number;
    coverUrl?: string;
    /** Discogs release ids of the owned copies ([] when not owned) */
    collectionReleaseIds: number[];
    owned: boolean;
    /** Where the label came from: your copy, a lookup, or you */
    source: 'owned' | 'musicbrainz' | 'discogs' | 'override';
  }>;
  topTracks: Array<{
    artist: string;
    track: string;
    album: string;
    playCount: number;
    lastPlayed: number;
  }>;
  /** Copies in the collection on this label */
  ownedCopyCount: number;
  /** Owned albums on this label with no plays */
  unplayedCopies: Array<{ artist: string; album: string; releaseId: number }>;
}

export interface TrackDetailResponse {
  artist: string;
  track: string;
  totalPlayCount: number;
  firstPlayed: number | null; // Unix timestamp (seconds)
  lastPlayed: number | null; // Unix timestamp (seconds)
  playTrend: Array<{
    period: string; // 'YYYY-MM' or 'YYYY-Www'
    count: number;
  }>;
  appearsOn: Array<{
    album: string;
    artist: string;
    playCount: number;
    lastPlayed: number;
    coverUrl?: string;
    inCollection: boolean;
    collectionReleaseId?: number;
  }>;
}

// ============================================
// Album Detail Types
// ============================================

/**
 * A track entry within an album's detail response.
 * Used to render the track-level breakdown on the album detail page.
 */
export interface AlbumDetailTrack {
  track: string;
  playCount: number;
  lastPlayed: number; // Unix timestamp (seconds)
  /** Every name this track was scrobbled under, for merging rows by hand */
  spellings?: string[];
}

/**
 * A track mapping on the album detail page: plays scrobbled as
 * `historyTrack` count as `cacheTrack`
 */
export interface AlbumDetailMergedTrack {
  historyArtist: string;
  historyAlbum: string;
  historyTrack: string;
  cacheTrack: string;
}

/**
 * Manual album mapping fields surfaced on the album detail page.
 * Display-only subset of {@link AlbumMapping} (omits collectionId, createdAt).
 */
export interface AlbumDetailAlbumMapping {
  historyArtist: string;
  historyAlbum: string;
  collectionArtist: string;
  collectionAlbum: string;
  /** True when the target is a collection item; false when it's another history album */
  collectionLinked?: boolean;
}

/**
 * Manual artist mapping fields surfaced on the album detail page.
 * Uses display-friendly aliases (discogsName / lastfmName) over the raw
 * collectionArtist / historyArtist field names from {@link ArtistMapping}.
 */
export interface AlbumDetailArtistMapping {
  discogsName: string;
  lastfmName: string;
}

/**
 * Compound artist mapping summary from compoundArtistMappingService.getMapping().
 * Subset of the underlying mapping (omits autoDetected, createdAt) for UI display.
 */
export interface AlbumDetailCompoundArtist {
  compoundName: string;
  components: string[];
}

/**
 * Manual / forward-compat mappings relevant to an album, surfaced for
 * transparency on the album detail page.
 */
export interface AlbumDetailMappings {
  albumMapping?: AlbumDetailAlbumMapping;
  artistMapping?: AlbumDetailArtistMapping;
  compoundArtist?: AlbumDetailCompoundArtist;
  /** Track names counted as another track of this album (track mappings) */
  mergedTracks?: AlbumDetailMergedTrack[];
  /** Other history album names merged into this album via album mappings */
  mergedVersions?: AlbumDetailAlbumMapping[];
}

/** One record (pressing) you own of an album; see AlbumDetailResponse.records */
export interface AlbumDetailRecord {
  /** Discogs release id: opens Release Details for this record */
  releaseId: number;
  /** As credited on Discogs */
  artist: string;
  title: string;
  year?: number;
  format: string[];
  label: string[];
  catalogNumber?: string;
  coverUrl?: string;
}

/**
 * Response shape for the album deep-dive page (e.g. /api/album/:artist/:album).
 * Mirrors {@link ArtistDetailResponse} and {@link TrackDetailResponse} for
 * structural symmetry. Wrapped at the route boundary as `ApiResponse<AlbumDetailResponse>`.
 */
export interface AlbumDetailResponse {
  artist: string; // Display name (resolved via artistNameResolver.getDisplayName)
  album: string; // Album title as queried
  playCount: number;
  firstPlayed: number | null; // Unix timestamp (seconds)
  lastPlayed: number | null; // Unix timestamp (seconds)
  /** The first and most recent track listened to (plays with a track) */
  firstTrack?: ListenedTrack;
  lastTrack?: ListenedTrack;
  tracks: AlbumDetailTrack[];
  /** Artist and album that track merges on this page are saved under */
  trackMappingAlbum?: { artist: string; album: string };
  arc: AlbumArcBucket[]; // Monthly listening pattern (reused from existing definition)

  // Collection info
  inCollection: boolean;
  collectionReleaseId?: number;
  collectionArtist?: string; // Discogs name (may differ from display name)
  collectionAlbum?: string;
  coverUrl?: string;
  /**
   * Every record you own of this album, each pressing once, the one above
   * first. Plays belong to the album: there are no per-record counts.
   */
  records: AlbumDetailRecord[];

  mappings: AlbumDetailMappings;
}

// ============================================
// Notification System Types
// ============================================

export interface AppNotification {
  id: string;
  type: 'info' | 'success' | 'warning' | 'alert';
  title: string;
  message: string;
  timestamp: number;
  read: boolean;
  /** Names what it's about, so the same notification is only added once */
  key?: string;
  action?: {
    label: string;
    route: string;
    externalUrl?: string;
  };
}

export interface NotificationStore {
  schemaVersion: 1;
  notifications: AppNotification[];
}

// ============================================
// Stats Cache Types
// ============================================

export interface StatsCache {
  schemaVersion: 1;
  lastUpdated: number; // Unix timestamp UTC
  streaks: StreakInfo;
  milestoneHistory: { milestone: number; reachedAt: number }[];
  /**
   * Warm cache block — populated by warmCache() after each sync.
   * Contains all stats that do NOT require collection data.
   * Keyed by syncTimestamp so stale entries are automatically ignored.
   */
  warm?: {
    warmedAt: number; // Unix timestamp seconds when cache was built
    syncTimestamp: number; // historyStorage.lastSyncTimestamp at warm time (ms)
    /** Stats grouping logic version; older caches are recomputed */
    version?: number;
    /** ArtistNameResolver fingerprint at warm time; artist alias changes invalidate */
    artistAliasFingerprint?: string;
    /** Collection and play identity rules ('' with no collection): split records credit their artists */
    collectionFingerprint?: string;
    /** Album mappings fingerprint at warm time; mapping changes invalidate */
    albumMappingFingerprint?: string;
    /** Track mappings fingerprint at warm time; merged tracks invalidate */
    trackMappingFingerprint?: string;
    /** History contents at warm time (play totals); backfills and moves invalidate */
    historyFingerprint?: string;
    streaks: StreakInfo;
    counts: ScrobbleCounts;
    listeningHours: ListeningHours;
    newArtistsThisMonth: number;
    milestones: MilestoneInfo;
    topArtists: Record<string, ArtistPlayCount[]>; // keyed by period
    topAlbums: Record<string, AlbumPlayCount[]>; // keyed by period (no collection enrichment)
    topTracks: Record<string, TrackPlayCount[]>; // keyed by period
    hourlyDistribution: HourlyDistributionResult;
    dayOfWeekDistribution: DayOfWeekDistributionResult;
  };
}

// ============================================
// Date Range Selection Types
// ============================================

/**
 * Custom date range for filtering stats.
 * Timestamps are in Unix seconds (not milliseconds).
 */
export interface DateRange {
  startDate: number; // Unix timestamp (seconds)
  endDate: number; // Unix timestamp (seconds)
}

// ============================================
// Wishlist & Vinyl Tracking Types
// ============================================

/**
 * Wishlist item from Discogs wants list
 */
export interface WishlistItem {
  id: number; // Discogs want list item ID
  masterId: number; // Master release ID for grouping versions
  releaseId: number; // Specific release ID in wishlist
  artist: string;
  title: string;
  year?: number;
  coverImage?: string;
  dateAdded: string; // ISO date when added to wishlist
  notes?: string; // User notes from Discogs
  rating?: number; // Want priority (0-5)
  /** Discogs genres and styles of the release; absent on items synced before they were saved */
  genres?: string[];
  styles?: string[];
}

/**
 * Marketplace price statistics for a release
 */
export interface MarketplaceStats {
  lowestPrice?: number;
  medianPrice?: number;
  highestPrice?: number;
  numForSale: number;
  currency: string; // e.g., "USD"
  lastFetched: number; // Unix timestamp
  // Price suggestions by condition (from /marketplace/price_suggestions)
  priceSuggestions?: PriceSuggestions;
}

/**
 * Price suggestions by vinyl condition from Discogs
 * Returned by /marketplace/price_suggestions/{release_id}
 */
export interface PriceSuggestions {
  mint?: PriceSuggestion;
  nearMint?: PriceSuggestion;
  veryGoodPlus?: PriceSuggestion;
  veryGood?: PriceSuggestion;
  goodPlus?: PriceSuggestion;
  good?: PriceSuggestion;
  fair?: PriceSuggestion;
  poor?: PriceSuggestion;
}

export interface PriceSuggestion {
  value: number;
  currency: string;
}

/**
 * Version/pressing info from Master release
 */
export interface ReleaseVersion {
  releaseId: number;
  title: string;
  format: string[]; // e.g., ["Vinyl", "LP", "Album"]
  label: string;
  country: string;
  year: number;
  hasVinyl: boolean; // Derived from format
  marketplaceStats?: MarketplaceStats;
  lastFetched?: number; // Timestamp for cache invalidation
}

export type VinylStatus = 'has_vinyl' | 'cd_only' | 'unknown' | 'checking';

/**
 * Enriched wishlist item with vinyl availability info
 */
export interface EnrichedWishlistItem extends WishlistItem {
  vinylStatus: VinylStatus;
  vinylVersions: ReleaseVersion[];
  /** Lowest current asking price across vinyl pressings (from the price cache) */
  lowestVinylPrice?: number;
  priceCurrency?: string;
  lastChecked?: number; // Unix timestamp
  /**
   * Cheapest current vinyl listing across all pressings. Undefined until any
   * pressing's price has been checked; null when checked and none for sale.
   */
  lowestListing?: WishlistLowestListing | null;
  /** The user's price alert for this record (keyed by master), if set */
  priceAlert?: WishlistPriceAlertView;
}

/**
 * Cheapest current vinyl listing for a wishlist record, from Discogs
 * marketplace stats (asking prices before shipping, any seller country).
 */
export interface WishlistLowestListing {
  price: number;
  currency: string;
  /** Pressing with the lowest price */
  releaseId: number;
  /** Copies for sale of that pressing */
  numForSale: number;
  /** Copies for sale across all vinyl pressings that have been checked */
  totalForSale: number;
  /** Details of the cheapest pressing, for display */
  country?: string;
  year?: number;
  format?: string[];
  label?: string;
  /** Oldest price check among this record's vinyl pressings (ms) */
  checkedAt: number;
  /** Vinyl pressings with a price check, out of all vinyl pressings */
  pressingsChecked: number;
  pressingsTotal: number;
}

/**
 * Stored price alert: notify when any vinyl pressing of the master is listed
 * at or below `maxPrice` (in `currency`, before shipping).
 */
export interface WishlistPriceAlert {
  masterId: number;
  maxPrice: number;
  currency: string;
  createdAt: number;
  updatedAt: number;
  /** Price that last produced a notification; re-notify only below it */
  lastNotifiedPrice?: number;
  lastNotifiedAt?: number;
}

export interface WishlistPriceAlertStore {
  schemaVersion: 1;
  /** Keyed by master ID (as a string) */
  alerts: Record<string, WishlistPriceAlert>;
}

/** Alert as shown with a wishlist item */
export interface WishlistPriceAlertView {
  maxPrice: number;
  currency: string;
  /** True while the lowest listing is at or below maxPrice */
  triggered: boolean;
  lastNotifiedAt?: number;
}

/** Cached lowest asking price for one pressing (release) */
export interface PressingPriceEntry {
  /** Null when nothing is for sale */
  lowestPrice: number | null;
  currency: string;
  numForSale: number;
  /** When fetched (ms) */
  fetchedAt: number;
}

export interface PressingPriceStore {
  schemaVersion: 1;
  /** Keyed by release ID (as a string) */
  prices: Record<string, PressingPriceEntry>;
}

/** Progress of the background wishlist price refresh */
export interface WishlistPriceRefreshStatus {
  pressingsTotal: number;
  /** Pressings with a price check younger than the refresh interval */
  pressingsFresh: number;
  /** Pressings never checked */
  pressingsUnchecked: number;
  lastRunAt?: number;
  /** Newest saved price check of any wishlist pressing (survives restarts) */
  lastCheckedAt?: number;
  /** Records whose alert is currently triggered */
  alertsTriggered: number;
  alertsTotal: number;
}

/**
 * Sync status for wishlist operations
 */
export interface WishlistSyncStatus {
  status: 'idle' | 'syncing' | 'checking_vinyl' | 'completed' | 'error';
  progress: number; // 0-100
  currentItem?: string; // Artist - Title being processed
  itemsProcessed: number;
  totalItems: number;
  vinylChecked: number;
  lastSyncTimestamp?: number;
  error?: string;
}

/**
 * User settings for wishlist feature
 */
export interface WishlistSettings {
  schemaVersion: 1;
  priceThreshold?: number; // Max price for "affordable" filter (undefined = no limit)
  currency: string; // Preferred currency
  autoSyncInterval: number; // Days between auto-sync (0 = manual only)
  notifyOnVinylAvailable: boolean;
  newReleaseTracking?: WishlistNewReleaseSettings; // Feature 5.5: New release tracking
}

/** The owner's own order for wishlist records (first = top) */
export interface WishlistPriorityStore {
  schemaVersion: 1;
  /** Ranked record keys; may include records no longer on the wishlist */
  orderedKeys: string[];
}

/** One rankable record: a master's wants, a want with no master, or a local want */
export interface WishlistPriorityRecord {
  /** "master:{id}" | "release:{id}" | "local:{id}" */
  key: string;
  /** 1-based among records that exist now; null = not ranked */
  rank: number | null;
  /** A local want is part of this record */
  monitored: boolean;
  artist: string;
  title: string;
  year?: number;
  coverImage?: string;
  masterId?: number;
  /** The first want's release, to open its record page; absent for a local want */
  releaseId?: number;
  /** Discogs wants in this record (one per pressing) */
  wantIds: number[];
  /** Local wants in this record */
  localIds: string[];
}

export interface WishlistPrioritySnapshot {
  ranked: WishlistPriorityRecord[];
  /** By artist, then title */
  unranked: WishlistPriorityRecord[];
}

export type WishlistPriorityChange =
  /** 1-based; also ranks an unranked record. Past the end means last. */
  | { action: 'move'; key: string; position: number }
  | { action: 'unrank'; key: string };

export interface BuyingShortlistReason {
  kind:
    | 'priority'
    | 'plays'
    | 'alert'
    | 'wishlist-age'
    | 'possibly-owned'
    | 'stale-price';
  text: string;
}

/** A record suggested to buy, and why */
export interface BuyingShortlistPick {
  key: string;
  /** The owner's rank; null when picked by score */
  rank: number | null;
  artist: string;
  title: string;
  coverImage?: string;
  listing: WishlistLowestListing;
  reasons: BuyingShortlistReason[];
}

/** A ranked record the shortlist had to pass over */
export interface BuyingShortlistSkip {
  key: string;
  /** Opens its record page; absent for a local want */
  releaseId?: number;
  rank: number;
  artist: string;
  title: string;
  reason: 'over-budget' | 'none-for-sale' | 'no-price' | 'owned';
  text: string;
}

export interface BuyingShortlist {
  budget: number;
  currency: string;
  picks: BuyingShortlistPick[];
  /** Ranked records passed over before the slots filled */
  skipped: BuyingShortlistSkip[];
  total: number;
  leftOver: number;
  /** The collection isn't fully loaded, so ownership may be incomplete */
  ownershipUnknown: boolean;
}

/**
 * Stored wishlist data file
 */
/**
 * A wishlist item as saved. Its pressings live in the Discogs pressings
 * catalogue and are filled in when read; files saved before that may still
 * hold a stale `vinylVersions`, which is ignored.
 */
export type StoredWishlistItem = Omit<EnrichedWishlistItem, 'vinylVersions'> & {
  vinylVersions?: ReleaseVersion[];
};

/**
 * What the Discogs pressings catalogue holds, for the status shown on Local
 * Sellers and New Releases. Tracked records are the wishlist and local want
 * list; seller lookups are releases seen in seller listings whose album is
 * not tracked (kept so scans don't look them up again).
 */
export interface DiscogsPressingsSummary {
  tracked: {
    records: number;
    /** Every page of pressings fetched within the last 30 days */
    fetchedInFull: number;
    /** Never fetched in full, or over 30 days ago */
    fullFetchDue: number;
    /** When the next record falls due for a full fetch (null if none fetched) */
    nextFullFetchAt: number | null;
    /** Newest pressings fetched within the last 7 days */
    newestCheckedThisWeek: number;
    releases: number;
    releasesWithDetails: number;
  };
  /** Every other album in the catalogue: seller-listing lookups, albums no longer tracked */
  sellerLookups: { albums: number; releases: number };
}

export interface WishlistStore {
  schemaVersion: 1;
  lastUpdated: number;
  items: StoredWishlistItem[];
}

/**
 * Local want list item - albums user wants but aren't on Discogs wantlist
 * These are tracked locally from the Discovery page
 */
export interface LocalWantItem {
  id: string; // Generated unique ID (artist-album hash)
  artist: string;
  album: string;
  playCount: number; // From Last.fm history
  lastPlayed: number; // Unix timestamp
  addedAt: number; // When added to local want list
  source: 'discovery'; // Where the item came from
  // Discogs search results (cached)
  masterId?: number; // If found on Discogs
  releaseId?: number;
  coverImage?: string;
  // Vinyl tracking
  vinylStatus: 'unknown' | 'checking' | 'has_vinyl' | 'cd_only';
  lastChecked?: number; // When vinyl status was last checked
  vinylAvailableSince?: number; // When vinyl first became available (for notifications)
  notified: boolean; // Whether user was notified of vinyl availability
}

/** What moving a Monitoring album to the Discogs wishlist did */
export interface MonitoredMoveResult {
  /** The release now on the Discogs wishlist */
  releaseId: number;
  /** The album was already there, so only monitoring stopped */
  alreadyOnWishlist: boolean;
}

/**
 * Stored local want list
 */
export interface LocalWantStore {
  schemaVersion: 1;
  items: LocalWantItem[];
}

/**
 * Stored version cache per master
 */
export interface VersionsCacheEntry {
  masterId: number;
  versions: ReleaseVersion[];
  fetchedAt: number;
}

export interface VersionsCache {
  schemaVersion: 1;
  entries: Record<number, VersionsCacheEntry>; // masterId -> cache entry
}

/** A pressing's details as listed on its master's versions page */
export interface DiscogsPressingVersion {
  title: string;
  format: string[];
  label: string;
  country: string;
  year: number; // 0 when Discogs has no date
  hasVinyl: boolean;
}

export interface DiscogsPressingRow {
  masterId: number;
  /** Absent for pressings known only by ID (seller lookups, old caches) */
  version?: DiscogsPressingVersion;
  firstSeenAt: number;
}

export interface DiscogsPressingsMaster {
  /** First newest-first or complete fetch; nothing is flagged before it */
  baselineSince?: number;
  /** A list with every pressing has been seen, so undated ones are known */
  everComplete?: boolean;
  /** Last successful newest-first or complete fetch */
  newestCheckedAt?: number;
  /** Last successful fetch of every page */
  completeCheckedAt?: number;
}

/**
 * Every Discogs pressing seen, by release ID: the one store of master ->
 * pressings data (data/discogs/pressings.json). Rows are never removed, so the
 * pressings of a master before a fetch are what new-pressing detection
 * compares against.
 */
export interface DiscogsPressingsStore {
  schemaVersion: 1;
  releases: Record<number, DiscogsPressingRow>;
  masters: Record<number, DiscogsPressingsMaster>;
}

// ============================================
// Wishlist New Release Tracking Types (Feature 5.5)
// ============================================

/**
 * Settings for new release tracking
 */
export interface WishlistNewReleaseSettings {
  enabled: boolean; // Enable/disable tracking
  checkFrequencyDays: number; // How often to check (default: 7)
  notifyOnNewRelease: boolean; // Create notifications
  autoCheck: boolean; // Check on app startup
  trackLocalWantList: boolean; // Include local want list items
}

/**
 * A newly detected release for a tracked master
 */
export interface WishlistNewRelease {
  id: string; // Unique ID (masterId-releaseId)
  masterId: number; // Parent master release
  releaseId: number; // New release ID detected

  // Release info (from Discogs)
  title: string; // Release-specific title (may include edition info)
  artist: string;
  year: number; // Year pressed (from Discogs)
  country: string;
  format: string[]; // e.g., ["LP", "Album", "180g"]
  label: string;
  catalogNumber?: string;

  // Pricing (if available)
  lowestPrice?: number;
  priceCurrency?: string;
  numForSale?: number;

  // Tracking
  source: 'wishlist' | 'local_want'; // Where the master came from
  sourceItemId: string | number; // ID of the source item
  detectedAt: number; // When we first saw this release
  notified: boolean; // Have we notified the user?
  dismissed: boolean; // User dismissed this alert
  /**
   * The first vinyl of an album on the Monitoring list (no vinyl known
   * before). Shown first, sent to the notification bell, and left by
   * Dismiss all.
   */
  firstVinyl?: boolean;

  // Links
  discogsUrl: string; // Direct link to release page
  coverImage?: string; // Cover art URL
}

/**
 * Store for tracking new releases
 */
export interface WishlistNewReleasesStore {
  schemaVersion: 1;
  lastCheck: number; // Last time we completed a check
  releases: WishlistNewRelease[];
}

/**
 * Sync status for new release checking (parallels ReleaseTrackingSyncStatus)
 */
export interface NewReleaseSyncStatus {
  status: 'idle' | 'syncing' | 'completed' | 'error';
  lastFullCheck: number | null; // Last completed full cycle
  mastersProcessed: number; // Current progress
  totalMasters: number; // Total to process
  newReleasesFound: number; // Found in current/last run
  lastCheckedIndex: number; // For resumable batching
  progress: number; // 0-100 percentage
  currentMaster?: string; // Artist - Album being checked
  estimatedTimeRemaining?: number; // Seconds
  error?: string; // Error message if status is 'error'
  lastError?: {
    // Last error details for retry
    message: string;
    masterId?: number;
    timestamp: number;
    retryCount: number;
  };
}

/**
 * Info about a tracked master's source
 */
export interface TrackedMasterInfo {
  source: 'wishlist' | 'local_want';
  itemId: string | number;
  artistAlbum: string;
  coverImage?: string;
}

// ============================================
// Seller Monitoring Types
// ============================================

/**
 * A seller being monitored for inventory matches
 */
export interface MonitoredSeller {
  username: string; // Discogs seller username
  displayName: string; // Friendly name for UI
  addedAt: number; // Unix timestamp when added
  lastScanned?: number; // Last full inventory scan timestamp
  lastQuickCheck?: number; // Last page-1-only check timestamp
  inventorySize?: number; // Estimated total items
  matchCount?: number; // Current active matches
}

/**
 * Store for monitored sellers
 */
export interface MonitoredSellersStore {
  schemaVersion: 1;
  sellers: MonitoredSeller[];
}

/**
 * A match found in a seller's inventory
 */
export interface SellerMatch {
  id: string; // Deterministic: `${listingId}` for stable identity
  sellerId: string; // Seller username
  releaseId: number; // Discogs release ID
  masterId?: number; // Master release ID (for grouping)
  artist: string;
  title: string;
  format: string[]; // Format array
  condition: string; // Vinyl/sleeve condition
  price: number; // Normalized numeric price
  currency: string; // Currency code (USD, EUR, etc.)
  listingUrl: string; // Direct URL to listing
  listingId: number; // Discogs listing ID (used as stable ID)
  dateFound: number; // When we found this match
  notified: boolean; // Whether notification was created (client-side)
  status: 'active' | 'sold' | 'seen'; // Match status
  statusChangedAt?: number; // When status last changed (for cleanup of sold matches)
  statusConfidence?: 'verified' | 'unverified'; // Confidence level of sold status
  coverImage?: string; // Album cover URL
  lastVerifiedAt?: number; // When status was last verified via API
  dismissedAt?: number; // Dismissed by the user: hidden, kept so scans don't find it again
}

/**
 * Store for all matches
 */
export interface SellerMatchesStore {
  schemaVersion: 1;
  lastUpdated: number;
  matches: SellerMatch[];
}

/**
 * How fresh the seller data is. A quick check reads each store's newest
 * listings (daily); a full scan reads its whole inventory (weekly).
 */
export interface SellerMatchesCacheInfo {
  lastUpdated: number; // When matches were last updated
  oldestScanAge: number; // ms since the least recent full scan of a store
  newListingsAge: number; // ms since the least recent check (quick or full) of a store
  nextScanDue: number; // ms until a full scan is due (0 if overdue)
  refreshRecommended: boolean; // A quick check or full scan is overdue
}

/**
 * Response for matches endpoint with cache metadata
 */
export interface SellerMatchesResponse {
  matches: SellerMatch[];
  cacheInfo: SellerMatchesCacheInfo;
}

/**
 * Cached inventory for a seller
 */
export interface SellerInventoryCache {
  username: string;
  fetchedAt: number; // Full scan timestamp
  quickCheckAt?: number; // Last page-1 check
  totalItems: number;
  items: SellerInventoryItem[];
}

/**
 * Single inventory item from a seller
 */
export interface SellerInventoryItem {
  listingId: number;
  releaseId: number;
  masterId?: number;
  artist: string;
  title: string;
  format: string[];
  condition: string;
  price: number; // Normalized from Discogs { currency, value }
  currency: string;
  listingUrl: string;
  coverImage?: string;
  listedAt?: string; // ISO date when listed
}

/**
 * Scan status tracking
 */
export interface SellerScanStatus {
  status:
    | 'idle'
    | 'scanning'
    | 'matching'
    | 'completed'
    | 'error'
    | 'cancelled';
  currentSeller?: string;
  sellersScanned: number;
  totalSellers: number;
  currentPage?: number;
  totalPages?: number;
  progress: number; // 0-100
  newMatches: number; // Matches found in this scan
  lastScanTimestamp?: number;
  error?: string;
  // Matching phase progress
  matchingProgress?: {
    itemsProcessed: number;
    totalItems: number;
    cacheHits: number;
    apiCalls: number;
    rateLimited: number;
  };
  // Rate limit state (from Discogs API headers)
  rateLimitInfo?: {
    remaining: number;
    limit: number;
    isThrottled: boolean;
  };
  // Set when scanning a single seller (vs all sellers)
  targetSeller?: string;
}

/**
 * Progress of a background release matching cache refresh.
 * Held in memory on the server - a restart ends any running refresh.
 */
export interface ReleaseCacheRefreshStatus {
  status: 'idle' | 'running' | 'completed' | 'error';
  /** Wishlist masters that need fetching in this run (missing or stale) */
  mastersTotal: number;
  mastersProcessed: number;
  /** Wishlist masters already fresh, not fetched */
  mastersSkipped: number;
  /** Masters whose versions could not be fetched */
  mastersFailed: number;
  staleRefreshed: number;
  releasesAdded: number;
  startedAt?: number;
  completedAt?: number;
  error?: string;
}

/**
 * Settings for seller monitoring
 */
export interface SellerMonitoringSettings {
  schemaVersion: 1;
  scanFrequencyDays: number; // Full scan interval (default: 7)
  quickCheckFrequencyHours: number; // Page-1 check interval (default: 24)
  notifyOnNewMatch: boolean; // Enable notifications
  vinylFormatsOnly: boolean; // Only match vinyl formats (default: true)
}

// ============================================
// Schema Versioning & Migration Types
// ============================================

/**
 * Base interface for all versioned data stores.
 * All data files MUST extend this interface.
 */
export interface VersionedStore {
  schemaVersion: number;
}

/**
 * Migration function signature for schema upgrades.
 * Takes data at version N and returns data at version N+1.
 */
export type MigrationFn<TFrom, TTo> = (data: TFrom) => TTo;

/**
 * Metadata for a registered data file in the migration system.
 */
export interface DataFileMeta {
  /** Relative path from data directory (e.g., 'history/scrobble-history-index.json') */
  path: string;
  /** Current schema version expected by the application */
  currentVersion: number;
  /** Ordered list of migrations to apply when upgrading */
  migrations: MigrationDefinition[];
  /** If true, skip stamping (file doesn't exist yet or is optional) */
  optional?: boolean;
  /**
   * If set, the file stores a raw array that needs to be wrapped in a versioned object.
   * The array will be placed under this key (e.g., 'items' -> { schemaVersion: 1, items: [...] })
   */
  arrayWrapperKey?: string;
}

/**
 * A single migration step from one version to the next.
 */
export interface MigrationDefinition {
  fromVersion: number;
  toVersion: number;
  migrate: MigrationFn<unknown, unknown>;
  /** Human-readable description for logging */
  description?: string;
}

/**
 * Report generated after running migrations on startup.
 */
export interface MigrationReport {
  checked: number;
  migrated: number;
  stamped: number;
  errors: { file: string; error: string }[];
  startTime: number;
  endTime: number;
}

// ============================================
// New Release Tracking Types (Feature 5)
// ============================================

/**
 * MusicBrainz artist match result for disambiguation
 */
export interface MusicBrainzArtistMatch {
  mbid: string; // MusicBrainz artist ID
  name: string; // Artist name
  sortName?: string; // e.g. "Smith, Elliott"; record-store filing
  type?: string | null; // "Person", "Group", …
  disambiguation?: string; // Disambiguation text (e.g., "UK rock band")
  country?: string; // Country of origin
  beginYear?: number; // Year artist started
  endYear?: number; // Year artist ended (if applicable)
  releaseCount?: number; // Number of releases
  score: number; // Match score (0-100)
}

/**
 * Stored artist mapping from Discogs to MusicBrainz
 */
export interface ArtistMbidMapping {
  discogsArtistId?: number; // Discogs artist ID (if available)
  discogsArtistName: string; // Original name from Discogs (canonical)
  normalizedName: string; // Lowercase, normalized for lookup
  mbid: string | null; // MusicBrainz ID (null if "none of these" selected)
  confirmedAt: number; // When user confirmed this mapping
  confirmedBy: 'auto' | 'user'; // How it was confirmed
}

/**
 * A release from MusicBrainz
 */
export interface MusicBrainzRelease {
  mbid: string; // Release group MBID
  title: string;
  artistName: string;
  artistMbid: string;
  releaseDate: string | null; // ISO date string (YYYY-MM-DD or YYYY-MM or YYYY)
  releaseType: 'album' | 'ep' | 'single' | 'compilation' | 'other';
  primaryType?: string; // MusicBrainz primary type
  secondaryTypes?: string[]; // MusicBrainz secondary types
  coverArtUrl?: string; // Cover art URL from Cover Art Archive
}

/**
 * A tracked release with vinyl availability info
 */
export interface TrackedRelease {
  mbid: string;
  title: string;
  artistName: string;
  artistMbid: string;
  releaseDate: string | null;
  releaseType: MusicBrainzRelease['releaseType'];
  coverArtUrl?: string;

  // Vinyl availability (from Discogs lookup)
  vinylStatus: 'unknown' | 'checking' | 'available' | 'cd-only' | 'not-found';
  vinylPriceRange?: {
    min: number;
    max: number;
    currency: string;
  };
  discogsUrl?: string; // Link to Discogs release/master
  discogsMasterId?: number; // For wishlist integration

  // Tracking
  firstSeen: number; // When we first detected this release
  isUpcoming: boolean; // Release date is in the future
  inWishlist: boolean; // Already in user's wishlist
  vinylCheckedAt?: number; // When vinyl availability was last checked

  // Reissue / discovery source metadata (Feature: Reissue Detection)
  isReissue?: boolean; // True when discovered via MB /release endpoint as a reissue of an existing release group
  releaseGroupMbid?: string; // Parent release-group MBID (when this entry represents an individual /release pressing)
  originalReleaseDate?: string | null; // Parent release-group's first-release-date (the album's original release year), populated for reissues
  sourceType?: 'musicbrainz' | 'discogs' | 'website'; // Discovery source — MB release-group/release, Discogs label monitoring, or website monitoring
  labelName?: string; // Label name reported by MusicBrainz `/release` (e.g., "Backwoodz Studioz")
  country?: string; // ISO country code reported by MusicBrainz `/release` (e.g., "US")
}

/**
 * Artist disambiguation status
 */
export interface ArtistDisambiguationStatus {
  id: string; // Unique ID for this disambiguation request
  artistName: string;
  normalizedName: string;
  status: 'pending' | 'resolved' | 'skipped';
  candidates?: MusicBrainzArtistMatch[];
  selectedMbid?: string | null;
  createdAt: number; // When this was added to pending list
  resolvedAt?: number; // When user resolved (for cleanup)
}

/**
 * Release tracking sync status
 */
export interface ReleaseTrackingSyncStatus {
  status: 'idle' | 'syncing' | 'completed' | 'error' | 'cancelled';
  lastSync: number | null;
  artistsProcessed: number;
  totalArtists: number;
  releasesFound: number;
  pendingDisambiguations: number;
  error?: string;
  // Progress details (for live UI updates)
  progress: number; // 0-100 percentage
  currentArtist?: string; // Artist currently being processed
  estimatedTimeRemaining?: number; // Seconds remaining
}

/**
 * Release tracking settings
 */
export interface ReleaseTrackingSettings extends VersionedStore {
  schemaVersion: 1;
  autoCheckOnStartup: boolean; // Check for new releases on app startup
  checkFrequencyDays: number; // How often to re-check (default: 7)
  notifyOnNewRelease: boolean; // Create notification for new releases
  includeEps: boolean; // Include EPs in results
  includeSingles: boolean; // Include singles in results
  includeCompilations: boolean; // Include compilations in results
  includeReissues: boolean; // Query MusicBrainz /release endpoint for reissues (default: true)
}

/**
 * Collection artist entry (for caching)
 */
export interface CollectionArtist {
  name: string;
  id?: number; // Discogs artist ID if available
  normalizedName: string;
}

/**
 * Stored artist MBID mappings
 */
export interface ArtistMbidMappingsStore extends VersionedStore {
  schemaVersion: 1;
  mappings: ArtistMbidMapping[];
}

/**
 * Stored tracked releases
 */
export interface TrackedReleasesStore extends VersionedStore {
  schemaVersion: 1;
  lastUpdated: number;
  releases: TrackedRelease[];
}

/**
 * Hidden release from New Releases page
 */
export interface HiddenRelease {
  mbid: string;
  title: string;
  artistName: string;
  hiddenAt: number;
}

/**
 * Excluded artist from release tracking sync
 */
export interface ExcludedArtist {
  artistName: string;
  normalizedName: string;
  artistMbid?: string;
  excludedAt: number;
}

/**
 * Versioned store for hidden releases
 */
export interface HiddenReleasesStore extends VersionedStore {
  schemaVersion: 1;
  items: HiddenRelease[];
}

/**
 * Versioned store for excluded artists (release tracking)
 */
export interface ExcludedArtistsStore extends VersionedStore {
  schemaVersion: 1;
  items: ExcludedArtist[];
}

/**
 * Compound artist mapping — maps a multi-artist credit (e.g. "Danny Brown (2), Jane Remover")
 * to its individual component artists so plays count toward each.
 */
export interface CompoundArtistMapping {
  compoundName: string;
  components: string[];
  autoDetected: boolean;
  createdAt: number;
}

/** A credit of several artists you could split (Settings → Mappings) */
export interface CompoundArtistCandidate {
  compoundName: string;
  /** The artists it would split into, without Discogs "(N)" suffixes */
  components: string[];
  /** Titles of your records with this credit */
  records: string[];
  /** The name it scrobbles under (an artist mapping), or null */
  scrobblesAs: string | null;
  /** Every part is one artist under two names: don't split, alias them */
  oneArtist: boolean;
}

/**
 * Versioned store for compound artist mappings
 */
export interface CompoundArtistMappingsStore extends VersionedStore {
  schemaVersion: 1;
  mappings: CompoundArtistMapping[];
  /** Compound names the user removed; auto-detection skips them */
  dismissed?: string[];
}

/**
 * Stored pending disambiguations
 */
export interface PendingDisambiguationsStore extends VersionedStore {
  schemaVersion: 1;
  pending: ArtistDisambiguationStatus[];
}

/**
 * Stored collection artists cache
 */
export interface CollectionArtistsCacheStore extends VersionedStore {
  schemaVersion: 1;
  fetchedAt: number;
  artists: CollectionArtist[];
}

/**
 * Release tracking sync status store
 */
export interface ReleaseSyncStatusStore extends VersionedStore {
  schemaVersion: 1;
  status: ReleaseTrackingSyncStatus;
}

// ============================================
// Label Monitoring Types (Feature: Label Discovery)
// ============================================

/**
 * A Discogs label being monitored for new releases
 */
export interface MonitoredLabel {
  id: string; // Local UUID for stable identity
  discogsLabelId: number; // Discogs label ID
  name: string; // Label display name
  addedAt: number; // Unix timestamp (ms) when added
  lastScannedAt?: number; // Unix timestamp (ms) of last completed scan
  lookbackMonths: number; // How many months back to scan for releases
}

/**
 * A release detected for a monitored label
 */
export interface LabelRelease {
  id: string; // Local UUID for stable identity
  labelId: string; // MonitoredLabel.id (local UUID)
  discogsReleaseId: number; // Discogs release ID
  title: string;
  artist: string;
  year?: number; // Release year reported by Discogs
  format: string[]; // Format descriptors (e.g., ['Vinyl', 'LP'])
  thumbUrl?: string; // Cover thumbnail URL from Discogs
  addedAt: number; // Unix timestamp (ms) when first detected
  isInCollection: boolean; // Match exists in user's Discogs collection
  isInWishlist: boolean; // Match exists in user's Discogs wantlist
  status: 'new' | 'in-collection' | 'in-wishlist' | 'seen' | 'dismissed';
}

/**
 * Scan status for label monitoring
 */
export interface LabelScanStatus {
  status: 'idle' | 'scanning' | 'completed' | 'cancelled' | 'error';
  currentLabelId?: string; // MonitoredLabel.id currently being scanned
  currentLabelName?: string; // Display name for UI
  totalLabels?: number; // Total labels in this scan
  processedLabels?: number; // Labels completed so far
  releasesFound?: number; // New releases discovered in this scan
  startedAt?: number; // Unix timestamp (ms) when scan started
  completedAt?: number; // Unix timestamp (ms) when scan finished
  error?: string;
}

/**
 * Settings for label monitoring
 */
export interface LabelMonitoringSettings extends VersionedStore {
  schemaVersion: 1;
  defaultLookbackMonths: number; // Default lookback window for new labels (default: 6)
  autoScanIntervalHours?: number; // Optional auto-scan cadence in hours
  maxReleasesPerLabel?: number; // Hard cap on releases fetched per label per scan
}

/**
 * Versioned store for monitored labels
 */
export interface MonitoredLabelsStore extends VersionedStore {
  schemaVersion: 1;
  labels: MonitoredLabel[];
}

/**
 * Versioned store for detected label releases
 */
export interface LabelReleasesStore extends VersionedStore {
  schemaVersion: 1;
  lastUpdated: number;
  releases: LabelRelease[];
}

/**
 * Versioned store for label scan status
 */
export interface LabelScanStatusStore extends VersionedStore {
  schemaVersion: 1;
  status: LabelScanStatus;
}

// ============================================
// Website Monitoring Types (Feature: Website Discovery via Ollama)
// ============================================

/**
 * A website being monitored for new music product listings
 */
export interface MonitoredWebsite {
  id: string; // Local UUID for stable identity
  name: string; // Friendly name for UI
  url: string; // URL to fetch
  cssSelector?: string; // Optional CSS selector to scope HTML extraction
  useOllama: boolean; // Whether to extract structured data with Ollama
  enabled: boolean; // Skip during scans when false
  addedAt: number; // Unix timestamp (ms) when added
  lastScannedAt?: number; // Unix timestamp (ms) of last completed scan
}

/**
 * A product item extracted from a monitored website
 */
export interface WebsiteItem {
  id: string; // Local UUID for stable identity
  websiteId: string; // MonitoredWebsite.id
  title: string;
  artist?: string;
  format?: string; // e.g., 'LP', '2xLP', '7"', 'CD'
  /** Vinyl-classification of `format`. 'unknown' when format wasn't extractable. */
  formatKind?: 'vinyl' | 'non-vinyl' | 'unknown';
  releaseDate?: string; // ISO date string when known
  price?: number; // Numeric price; currency tracked separately if needed
  url?: string; // Direct product URL when extractable
  extractedAt: number; // Unix timestamp (ms) when first detected
  confidence: number; // 0-1 quality score from extraction (1 = high confidence)
  status: 'new' | 'seen' | 'purchased' | 'dismissed';
  rawText?: string; // Raw text snippet retained for fallback / debugging
  /** Cross-reference flags computed at extraction time so the UI can highlight
   *  items the user already cares about. All optional; absent = unmatched. */
  matches?: {
    onWishlist?: boolean; // Title+artist match against Discogs wishlist
    onLocalWant?: boolean; // Title+artist match against local want list
    artistInCollection?: boolean; // Artist appears in Discogs collection
    artistInLastfmTop?: boolean; // Artist appears in Last.fm top artists
  };
}

/**
 * Scan status for website monitoring
 */
export interface WebsiteScanStatus {
  status: 'idle' | 'scanning' | 'completed' | 'cancelled' | 'error';
  currentWebsiteId?: string; // MonitoredWebsite.id currently being scanned
  currentWebsiteName?: string; // Display name for UI
  totalWebsites?: number; // Total websites in this scan
  processedWebsites?: number; // Websites completed so far
  itemsFound?: number; // New items discovered in this scan
  startedAt?: number; // Unix timestamp (ms) when scan started
  completedAt?: number; // Unix timestamp (ms) when scan finished
  ollamaAvailable?: boolean; // Whether Ollama responded during scan
  error?: string;
}

/**
 * Settings for website monitoring
 */
export interface WebsiteMonitoringSettings extends VersionedStore {
  schemaVersion: 1;
  ollamaModel: string; // Ollama model used for structured extraction
  ollamaEnabled: boolean; // Enable Ollama-based extraction
  fetchTimeoutMs: number; // HTTP fetch timeout in milliseconds
  maxBytes: number; // Maximum bytes to read from a single page
  /** Filter mode for extracted items. 'vinyl-only' keeps explicit vinyl + items
   *  whose format couldn't be determined; 'all' keeps everything. */
  formatFilter?: 'vinyl-only' | 'all';
}

/**
 * Versioned store for monitored websites
 */
export interface MonitoredWebsitesStore extends VersionedStore {
  schemaVersion: 1;
  websites: MonitoredWebsite[];
}

/**
 * Versioned store for extracted website items
 */
export interface WebsiteItemsStore extends VersionedStore {
  schemaVersion: 1;
  lastUpdated: number;
  items: WebsiteItem[];
}

/**
 * Versioned store for website scan status
 */
export interface WebsiteScanStatusStore extends VersionedStore {
  schemaVersion: 1;
  status: WebsiteScanStatus;
}

// ============================================
// Backup & Restore Types (Feature 10)
// ============================================

/**
 * Data included in a backup file.
 * Contains all user-generated data that cannot be recovered from external APIs.
 */
export interface BackupData {
  // Settings (credentials only if opt-in)
  userSettings: Omit<UserSettings, 'discogs' | 'lastfm'> | UserSettings;
  suggestionSettings: SuggestionSettings | null;
  aiSettings: AISettings | null;
  wishlistSettings: WishlistSettings | null;
  sellerMonitoringSettings: SellerMonitoringSettings | null;
  releaseTrackingSettings: ReleaseTrackingSettings | null;
  syncSettings: SyncSettings | null;

  // Mappings
  albumMappings: AlbumMapping[];
  artistMappings: ArtistMapping[];
  historyArtistMappings: ArtistMapping[];
  // Optional for backward compatibility (added 2026-10, M32)
  trackMappings?: TrackMapping[];
  compoundArtistMappings?: CompoundArtistMapping[];
  dismissedAlbumMerges?: DismissedAlbumMergesStore['items'];
  /** Unresolved Listening History rules and hidden list (added 2026-10) */
  unresolvedHistory?: Pick<
    UnresolvedHistoryStore,
    'resolutions' | 'hidden' | 'excludedArtists'
  >;

  // Discovery
  hiddenAlbums: HiddenAlbum[];
  hiddenArtists: HiddenArtist[];

  // Wishlist
  localWantList: LocalWantItem[];
  /** Price alerts per wishlist master (optional for older backups) */
  wishlistPriceAlerts?: WishlistPriceAlertStore['alerts'];
  /** The owner's wishlist order (optional for older backups) */
  wishlistPriorities?: string[];

  // Sellers
  monitoredSellers: MonitoredSeller[];

  // Labels (Feature B: Label Monitoring) — optional for backward compatibility
  monitoredLabels?: MonitoredLabel[];
  labelMonitoringSettings?: LabelMonitoringSettings | null;

  // Websites (Feature C: Website Monitoring) — optional for backward compatibility
  monitoredWebsites?: MonitoredWebsite[];
  websiteMonitoringSettings?: WebsiteMonitoringSettings | null;

  // Release tracking
  artistMbidMappings: ArtistMbidMapping[];
  hiddenReleases: HiddenRelease[];
  excludedArtists: ExcludedArtist[];

  // Discard Pile
  discardPileItems: DiscardPileItem[];

  // Saved Collections (Memory Scrobble)
  savedCollections: SavedCollection[];

  // Smart Crates (optional so older backups still validate)
  crates?: Crate[];
  /** Suggestion records only; the daily batch is never backed up */
  crateSuggestions?: CrateSuggestionRecord[];

  /** Record-store "file under" overrides (optional for older backups) */
  artistFilingOverrides?: ArtistFilingOverride[];

  /** Labels you set for albums you don't own (optional for older backups) */
  albumLabelOverrides?: Array<{ key: string; labels: string[]; setAt: number }>;
  /** Genres you set for artists and albums (optional for older backups) */
  genreOverrides?: GenreOverride[];
  /** Data Quality: ignored issues and applied fixes (added 2026-12) */
  dataQualityIgnored?: DataQualityIgnoredItem[];
  dataQualityJournal?: DataQualityJournalEntry[];
}

/**
 * Full backup file structure with metadata and checksum.
 */
export interface BackupFile {
  version: 2; // Backup format version
  exportedAt: number; // Unix timestamp
  appVersion: string;
  includesCredentials: boolean;
  checksum: string; // SHA-256 of stable JSON serialization of data
  data: BackupData;
}

/**
 * Preview of what would be included in a backup export.
 */
export interface BackupPreview {
  // Settings
  hasUserSettings: boolean;
  hasSuggestionSettings: boolean;
  hasAiSettings: boolean;
  hasWishlistSettings: boolean;
  hasSellerSettings: boolean;
  hasLabelSettings?: boolean;
  hasWebsiteSettings?: boolean;
  hasReleaseSettings: boolean;
  hasSyncSettings: boolean;

  // Counts
  albumMappingsCount: number;
  artistMappingsCount: number;
  historyArtistMappingsCount: number;
  trackMappingsCount?: number;
  compoundArtistMappingsCount?: number;
  dismissedAlbumMergesCount?: number;
  unresolvedResolutionsCount?: number;
  hiddenAlbumsCount: number;
  hiddenArtistsCount: number;
  localWantListCount: number;
  monitoredSellersCount: number;
  monitoredLabelsCount?: number;
  monitoredWebsitesCount?: number;
  artistMbidMappingsCount: number;
  hiddenReleasesCount: number;
  excludedArtistsCount: number;
  discardPileItemsCount: number;
  savedCollectionsCount: number;
  cratesCount?: number;
  crateSuggestionsCount?: number;
  wishlistPriceAlertsCount?: number;
  wishlistPrioritiesCount?: number;
  artistFilingOverridesCount?: number;
  albumLabelOverridesCount?: number;
  genreOverridesCount?: number;
  dataQualityIgnoredCount?: number;
  /** Applied fixes that have not been undone */
  dataQualityFixesCount?: number;
}

/**
 * Summary of import changes for a specific data category.
 */
export interface ImportCategorySummary {
  new: number;
  existing: number;
}

/**
 * Preview of what would happen during a backup import.
 */
export interface BackupImportPreview {
  valid: boolean;
  error?: string;
  exportedAt: number;
  appVersion: string;
  includesCredentials: boolean;
  checksumValid: boolean;
  summary: {
    albumMappings: ImportCategorySummary;
    artistMappings: ImportCategorySummary;
    historyArtistMappings: ImportCategorySummary;
    trackMappings?: ImportCategorySummary;
    compoundArtistMappings?: ImportCategorySummary;
    dismissedAlbumMerges?: ImportCategorySummary;
    unresolvedResolutions?: ImportCategorySummary;
    hiddenAlbums: ImportCategorySummary;
    hiddenArtists: ImportCategorySummary;
    localWantList: ImportCategorySummary;
    monitoredSellers: ImportCategorySummary;
    monitoredLabels?: ImportCategorySummary;
    monitoredWebsites?: ImportCategorySummary;
    artistMbidMappings: ImportCategorySummary;
    hiddenReleases: ImportCategorySummary;
    excludedArtists: ImportCategorySummary;
    discardPileItems: ImportCategorySummary;
    savedCollections: ImportCategorySummary;
    crates?: ImportCategorySummary;
    crateSuggestions?: ImportCategorySummary;
    artistFilingOverrides?: ImportCategorySummary;
    albumLabelOverrides?: ImportCategorySummary;
    genreOverrides?: ImportCategorySummary;
    dataQualityIgnored?: ImportCategorySummary;
    dataQualityJournal?: ImportCategorySummary;
    settingsWillMerge: boolean;
  };
}

/**
 * Result of a backup import operation.
 */
export interface BackupImportResult {
  success: boolean;
  itemsAdded: number;
  itemsUpdated: number;
  settingsMerged: boolean;
  errors: string[];
}

/**
 * Options for exporting a backup.
 */
export interface BackupExportOptions {
  includeCredentials: boolean;
  password?: string; // Required if includeCredentials is true
}

/**
 * Options for importing a backup.
 */
export interface BackupImportOptions {
  mode: 'merge' | 'replace';
  password?: string; // Required if backup includes encrypted credentials
}

// ============================================
// Dashboard Types (Feature 9)
// ============================================

/**
 * Quick stats for the dashboard header row
 */
export interface DashboardQuickStats {
  currentStreak: number;
  longestStreak: number;
  scrobblesThisMonth: number;
  averageMonthlyScrobbles: number;
  newArtistsThisMonth: number;
  collectionCoverageThisMonth: number;
  listeningHoursThisMonth: number;
  totalScrobbles: number;
  nextMilestone: number;
}

/**
 * Quick action counts for actionable items
 */
/** Missing-album and dusty-corner counts on the dashboard stop at this many */
export const DASHBOARD_COUNT_CAP = 100;

export interface DashboardQuickActions {
  newSellerMatches: number;
  missingAlbumsCount: number;
  wantListCount: number;
  dustyCornersCount: number;
}

/**
 * Recent album for dashboard display
 */
export interface DashboardRecentAlbum {
  artist: string;
  album: string;
  coverUrl: string | null;
  lastPlayed: number; // Unix timestamp (seconds)
  releaseId?: number; // Present if album is in collection
  inCollection: boolean;
}

/**
 * Artist entry for monthly highlights
 */
export interface DashboardTopArtist {
  name: string;
  playCount: number;
  imageUrl: string | null;
}

/**
 * Album entry for monthly highlights
 */
export interface DashboardTopAlbum {
  artist: string;
  album: string;
  playCount: number;
  coverUrl: string | null;
}

/**
 * Aggregated dashboard data returned by /api/v1/stats/dashboard
 * Each section can fail independently - null means the section failed to load
 */
export interface DashboardData {
  errors: {
    quickStats?: string;
    quickActions?: string;
    recentAlbums?: string;
    monthlyTop?: string;
  };
  quickStats: DashboardQuickStats | null;
  quickActions: DashboardQuickActions | null;
  recentAlbums: DashboardRecentAlbum[] | null;
  monthlyTopArtists: DashboardTopArtist[] | null;
  monthlyTopAlbums: DashboardTopAlbum[] | null;
}

/**
 * Auto-backup settings.
 * Note: Auto-backups never include credentials since they require interactive
 * password input. Users must use manual export for credential backup.
 */
export interface BackupSettings extends VersionedStore {
  schemaVersion: 1;
  enabled: boolean;
  frequency: 'daily' | 'weekly' | 'monthly';
  retentionCount: number; // Keep last N backups (default: 5)
  lastBackup?: number; // Unix timestamp of last auto-backup
}

/**
 * Information about an auto-backup file.
 */
export interface AutoBackupInfo {
  filename: string;
  createdAt: number;
  size: number;
}

/**
 * Versioned store for backup settings.
 */
export interface BackupSettingsStore extends VersionedStore {
  schemaVersion: 1;
  settings: BackupSettings;
}

// ============================================
// Discard Pile Types (Feature 7)
// ============================================

/**
 * Reasons for discarding a record
 */
export type DiscardReason =
  | 'selling' // Planning to sell
  | 'duplicate' // Have multiple copies
  | 'damaged' // Physical damage
  | 'upgrade' // Replacing with better pressing
  | 'not_listening' // No longer interested
  | 'gift' // Giving away
  | 'other'; // Custom reason

/**
 * Status of a discard pile item
 */
export type DiscardStatus =
  | 'marked' // Just added to discard pile
  | 'listed' // Listed for sale somewhere
  | 'sold' // Successfully sold
  | 'gifted' // Given away
  | 'removed' // Actually removed from collection
  | 'traded_in'; // Traded in at a store

/**
 * Item marked for discard/sale tracking
 */
export interface DiscardPileItem {
  id: string; // Generated hash of collectionItemId
  collectionItemId: number; // Discogs collection instance ID (CollectionItem.id)
  releaseId: number; // Discogs release ID (for lookups)
  masterId?: number; // Discogs master ID (for grouping pressings)
  artist: string;
  title: string;
  coverImage?: string;
  format?: string[]; // ["Vinyl", "LP", "Album"]
  year?: number;
  reason: DiscardReason;
  reasonNote?: string; // Custom note for 'other' reason
  rating?: number; // Original rating from collection
  addedAt: number; // When added to discard pile (timestamp)
  status: DiscardStatus;
  statusChangedAt: number; // When status last changed (initialize to addedAt)
  estimatedValue?: number; // User's estimate
  actualSalePrice?: number; // What it actually sold for
  currency: string; // ISO currency code (e.g., 'USD', 'EUR', 'GBP')
  marketplaceUrl?: string; // Link if listed for sale (Discogs, eBay, etc.)
  notes?: string; // General notes
  orphaned: boolean; // True if no longer in collection (sold/removed externally)
}

/**
 * Versioned store for discard pile items
 */
export interface DiscardPileStore extends VersionedStore {
  schemaVersion: 1;
  items: DiscardPileItem[];
  lastUpdated: number;
}

/**
 * Aggregated statistics for discard pile
 */
export interface DiscardPileStats {
  totalItems: number;
  byStatus: Record<DiscardStatus, number>;
  byReason: Record<DiscardReason, number>;
  totalEstimatedValue: number;
  totalActualSales: number;
  currency: string; // Primary currency for totals
}

/**
 * Request DTO for adding item to discard pile
 */
export interface AddDiscardPileItemRequest {
  collectionItemId: number; // Required: Discogs collection instance ID
  releaseId: number; // Required: Discogs release ID
  masterId?: number;
  artist: string;
  title: string;
  coverImage?: string;
  format?: string[];
  year?: number;
  reason: DiscardReason;
  reasonNote?: string;
  rating?: number;
  estimatedValue?: number;
  currency?: string; // Defaults to 'USD' if not provided
  notes?: string;
}

/**
 * Request DTO for updating discard pile item
 */
export interface UpdateDiscardPileItemRequest {
  reason?: DiscardReason;
  reasonNote?: string;
  status?: DiscardStatus;
  estimatedValue?: number;
  actualSalePrice?: number;
  currency?: string;
  marketplaceUrl?: string;
  notes?: string;
}

// ============================================
// Album Play Count Batch Types (Feature 8)
// ============================================

/**
 * Single album identifier for batch play count lookup
 */
export interface AlbumIdentifier {
  artist: string;
  title: string;
}

/**
 * Request body for batch album play count endpoint
 */
export interface AlbumPlayCountRequest {
  albums: AlbumIdentifier[];
}

/**
 * Play count result for a single album
 */
export interface AlbumPlayCountResult {
  artist: string;
  title: string;
  playCount: number;
  lastPlayed: number | null; // Unix timestamp (seconds) or null if never played
  matchType: 'exact' | 'fuzzy' | 'none';
}

/**
 * Response from batch album play count endpoint
 */
export interface AlbumPlayCountResponse {
  results: AlbumPlayCountResult[];
}

/**
 * Response for album tracks played endpoint.
 * Returns which tracks from an album have been scrobbled.
 */
export interface AlbumTracksPlayedResponse {
  artist: string;
  album: string;
  tracksPlayed: string[];
  totalScrobbledTracks: number;
}

// ============================================
// Wrapped (Period In Review) types
// ============================================

/**
 * Complete wrapped data for a date range -- generated fresh, not persisted
 */
export interface WrappedData {
  startDate: number; // milliseconds
  endDate: number; // milliseconds
  generatedAt: number; // milliseconds

  listening: WrappedListeningStats;
  collection: WrappedCollectionStats;
  crossSource: WrappedCrossSourceStats;
}

export interface WrappedListeningStats {
  totalScrobbles: number;
  estimatedListeningHours: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  topArtists: WrappedTopItem[];
  topAlbums: WrappedTopItem[];
  topTracks: WrappedTopItem[];
  newArtistsDiscovered: number;
  newArtistsList: WrappedNewArtist[];
  peakListeningDay: {
    date: string; // YYYY-MM-DD
    scrobbleCount: number;
  } | null;
  peakListeningHour: {
    hour: number; // 0-23
    scrobbleCount: number;
  } | null;
  longestStreak: {
    days: number;
    startDate: string; // YYYY-MM-DD
    endDate: string; // YYYY-MM-DD
  } | null;
  heatmapData: { date: string; count: number }[];
}

export interface WrappedTopItem {
  name: string; // Artist name or "Artist - Album" or track name
  artist: string;
  album?: string;
  playCount: number;
  imageUrl?: string;
}

export interface WrappedNewArtist {
  name: string;
  playCount: number;
  firstPlayDate: number; // milliseconds
  imageUrl?: string;
}

export interface WrappedCollectionStats {
  recordsAdded: number;
  recordsList: WrappedCollectionItem[];
  mostPlayedNewAddition: {
    artist: string;
    title: string;
    coverUrl?: string;
    dateAdded: number; // milliseconds
    playCount: number;
  } | null;
}

export interface WrappedCollectionItem {
  artist: string;
  title: string;
  coverUrl?: string;
  dateAdded: number; // milliseconds
  year?: number;
}

export interface WrappedCrossSourceStats {
  collectionCoverage: number; // 0-100 percentage
  totalCollectionSize: number;
  albumsPlayed: number;
  vinylScrobbles: number; // From RecordScrobbles
  otherScrobbles: number; // From other sources
  vinylPercentage: number; // 0-100
}

// ============================================
// Discogs Raw API Response Types
// ============================================

/**
 * Raw artist object from Discogs API responses.
 * Used in release, collection, and search endpoints.
 */
export interface DiscogsRawArtist {
  name: string;
  id?: number;
  resource_url?: string;
  anv?: string;
  join?: string;
  role?: string;
  tracks?: string;
}

/**
 * Raw format object from Discogs API responses.
 */
export interface DiscogsRawFormat {
  name: string;
  qty?: string;
  text?: string;
  descriptions?: string[];
}

/**
 * Raw label object from Discogs API responses.
 */
export interface DiscogsRawLabel {
  name: string;
  id?: number;
  catno?: string;
  resource_url?: string;
  entity_type?: string;
}

/**
 * Raw track object from Discogs API release responses.
 */
export interface DiscogsRawTrack {
  position: string;
  title: string;
  duration: string;
  artists?: DiscogsRawArtist[];
  /** "track", "heading" or "index" (a track made of sub_tracks) */
  type_?: string;
  sub_tracks?: DiscogsRawTrack[];
}

/**
 * Raw image object from Discogs API responses.
 */
export interface DiscogsRawImage {
  uri: string;
  uri150?: string;
  type?: string;
  width?: number;
  height?: number;
  resource_url?: string;
}

/**
 * Raw basic_information object from Discogs collection item responses.
 */
export interface DiscogsRawBasicInformation {
  id: number;
  master_id?: number;
  title: string;
  year: number;
  artists?: DiscogsRawArtist[];
  formats?: DiscogsRawFormat[];
  labels?: DiscogsRawLabel[];
  catalog_number?: string;
  cover_image?: string;
  resource_url: string;
  thumb?: string;
}

/**
 * Raw collection item from Discogs /collection/folders/{id}/releases endpoint.
 */
export interface DiscogsRawCollectionItem {
  id: number;
  date_added: string;
  rating: number;
  notes?: CollectionNote[];
  basic_information: DiscogsRawBasicInformation;
}

/**
 * Raw release data from Discogs /releases/{id} endpoint.
 */
export interface DiscogsRawReleaseResponse {
  id: number;
  master_id?: number;
  title: string;
  year: number;
  artists?: DiscogsRawArtist[];
  formats?: DiscogsRawFormat[];
  genres?: string[];
  styles?: string[];
  labels?: DiscogsRawLabel[];
  catalog_number?: string;
  images?: DiscogsRawImage[];
  resource_url: string;
  tracklist?: DiscogsRawTrack[];
}

/**
 * Raw user identity from Discogs /oauth/identity endpoint.
 */
export interface DiscogsUserIdentity {
  id: number;
  username: string;
  resource_url: string;
  consumer_name?: string;
}

/**
 * OAuth header object returned by oauth-1.0a library.
 */
export interface OAuthHeader {
  [key: string]: string;
  Authorization: string;
}

/**
 * Discogs collection cache progress tracking.
 */
export interface DiscogsCollectionProgress {
  username: string;
  totalPages?: number;
  currentPage?: number;
  completedPages?: number[];
  startTime?: number;
  endTime?: number;
  status: 'loading' | 'completed' | 'failed';
  error?: string;
}

/**
 * Cache entry with a timestamp for validation.
 */
export interface TimestampedCache {
  timestamp?: number;
}

// ============================================
// Last.fm Raw API Response Types
// ============================================

/**
 * Raw top track from Last.fm user.getTopTracks endpoint.
 */
export interface LastFmTopTrack {
  name: string;
  playcount: string;
  url: string;
  artist: { name: string; mbid?: string; url?: string };
  image?: Array<{ '#text': string; size: string }>;
  duration?: string;
  '@attr'?: { rank: string };
}

// ============================================
// Discogs Connection Test Result
// ============================================

/**
 * Result of testing Discogs connection (token validation).
 */
export interface DiscogsConnectionTestResult {
  valid: boolean;
  username?: string;
}

/**
 * Last.fm session key response shape.
 */
export interface LastFmSessionKeyInfo {
  sessionKey: string;
  username?: string;
}

/**
 * Extended collection response from /collection/{username}/all endpoint.
 * Includes cache status metadata beyond the standard ApiResponse.
 */
export interface EntireCollectionResponse {
  success: boolean;
  data: CollectionItem[];
  total: number;
  timestamp: number;
  cacheStatus?: 'valid' | 'expired' | 'partially_expired' | 'unknown';
  refreshing?: boolean;
  message?: string;
}

/**
 * Excluded artist from release tracking (as returned by API).
 */
export interface ExcludedArtistResponse {
  artistName: string;
  normalizedName: string;
  artistMbid?: string;
  excludedAt: number;
}

/**
 * Sort option type for CollectionPage sort dropdown.
 */
export type CollectionSortBy =
  | 'artist'
  | 'title'
  | 'year'
  | 'date_added'
  | 'scrobbles'
  | 'runtime';

// ============================================
// Last.fm API Response Types (for renderer)
// ============================================

/**
 * Last.fm user info from user.getInfo API.
 */
export interface LastFmUserInfo {
  name: string;
  realname?: string;
  url: string;
  playcount: string;
  registered?: { '#text': number; unixtime: string };
  image?: Array<{ '#text': string; size: string }>;
}

/**
 * Last.fm recent track from user.getRecentTracks API.
 */
export interface LastFmRecentTrack {
  name: string;
  artist: { '#text': string; mbid?: string };
  album?: { '#text': string; mbid?: string };
  url: string;
  date?: { uts: string; '#text': string };
  image?: Array<{ '#text': string; size: string }>;
  '@attr'?: { nowplaying: string };
}

/**
 * Last.fm top artist from user.getTopArtists API.
 */
export interface LastFmTopArtist {
  name: string;
  playcount: string;
  url: string;
  mbid?: string;
  image?: Array<{ '#text': string; size: string }>;
}

/**
 * Result of testing Last.fm connection.
 */
export interface LastFmConnectionTestResult {
  message: string;
  userInfo?: LastFmUserInfo;
}

// ============================================
// Collection Analytics Types (Feature 13)
// ============================================

/**
 * Summary stats for the collection
 */
export interface CollectionSummary {
  totalItems: number;
  totalArtists: number;
  totalLabels: number;
  oldestRelease: { year: number; artist: string; title: string } | null;
  newestRelease: { year: number; artist: string; title: string } | null;
  oldestAddition: { date: string; artist: string; title: string } | null;
  newestAddition: { date: string; artist: string; title: string } | null;
  averageReleaseYear: number | null;
  ratedCount: number;
  averageRating: number | null;
}

/**
 * Format breakdown (LP, 7", 12", etc.)
 */
export interface FormatBreakdown {
  categories: FormatCategory[];
  totalItems: number;
}

export interface FormatCategory {
  name: string;
  count: number;
  percentage: number;
  examples: { artist: string; title: string; coverImage?: string }[];
}

/**
 * Label distribution (top labels in collection)
 */
export interface LabelDistribution {
  labels: LabelCount[];
  totalLabels: number;
  totalItems: number;
}

export interface LabelCount {
  name: string;
  count: number;
  percentage: number;
  variants: string[];
}

/**
 * Decade/year histogram
 */
export interface DecadeHistogram {
  decades: DecadeBucket[];
  years: YearBucket[];
  unknownYearCount: number;
}

export interface DecadeBucket {
  decade: string;
  startYear: number;
  count: number;
  percentage: number;
}

export interface YearBucket {
  year: number;
  count: number;
}

// ============================================
// Embedding & Recommendation Types
// ============================================

/**
 * Single record's embedding data stored in file.
 * embedding is a base64-encoded Float32Array.
 */
export interface RecordEmbeddingEntry {
  discogsReleaseId: number;
  textProfile: string;
  embedding: string; // base64-encoded Float32Array
  embeddingModel: string; // e.g. 'nomic-embed-text'
  lastEnrichedAt: number; // millisecond timestamp
  tagsJson?: Record<string, string[]>; // cached tag data
  artistSimilarJson?: Array<{ name: string; match: number }>; // cached similar artists
}

/**
 * Store for all record embeddings.
 * Keyed by discogsReleaseId as string.
 */
export interface RecordEmbeddingStore extends VersionedStore {
  schemaVersion: 1;
  embeddings: Record<string, RecordEmbeddingEntry>;
}

/**
 * Single artist similarity entry from Last.fm.
 */
export interface ArtistSimilarityEntry {
  artistName: string;
  similarArtistName: string;
  matchScore: number;
  lastFetchedAt: number; // millisecond timestamp
}

/**
 * Store for artist similarity data.
 * Keyed by artistName.
 */
export interface ArtistSimilarityStore extends VersionedStore {
  schemaVersion: 1;
  similarities: Record<string, ArtistSimilarityEntry[]>;
}

/**
 * Single recommendation log entry.
 */
export interface RecommendationLogEntry {
  discogsReleaseId: number;
  recommendedAt: number; // millisecond timestamp
  score: number;
  wasSelected: boolean;
}

/**
 * Store for recommendation log history.
 */
export interface RecommendationLogStore extends VersionedStore {
  schemaVersion: 1;
  entries: RecommendationLogEntry[];
}

/**
 * A snapshot of the user's listening session for embedding.
 * sessionEmbedding is a base64-encoded Float32Array.
 */
export interface ListeningSessionEntry {
  sessionTextProfile: string;
  sessionEmbedding: string; // base64-encoded Float32Array
  createdAt: number; // millisecond timestamp
  scrobbleWindowHours: number;
}

/**
 * Store for listening session snapshots.
 */
export interface ListeningSessionStore extends VersionedStore {
  schemaVersion: 1;
  sessions: ListeningSessionEntry[];
}

/**
 * Configuration for the Ollama embedding model.
 */
export interface EmbeddingSettings {
  model: string; // default 'nomic-embed-text'
  ollamaUrl: string; // default 'http://localhost:11434'
  batchSize: number; // default 5
  concurrency: number; // default 2
  cacheMaxAgeDays: number; // default 30
}

/**
 * Weight configuration for recommendation scoring factors.
 */
export interface RecommendationWeights {
  cosineSimilarity: number;
  artistSimilarity: number;
  recencyDecay: number;
  diversityBonus: number;
}

/**
 * Full recommendation settings configuration.
 */
export interface RecommendationSettings extends VersionedStore {
  schemaVersion: 1;
  defaultCount: number; // default 10
  defaultWindowHours: number; // default 168
  weights: RecommendationWeights;
  recencyDecayHalfLifeDays: number; // default 90
  excludeRecentlyPlayed: boolean;
  excludeRecentlyRecommended: boolean;
  recentlyRecommendedWindowDays: number; // default 7
  embedding: EmbeddingSettings;
}

/**
 * A single recommendation result with scoring details.
 */
export interface RecommendationResult {
  release: DiscogsRelease;
  score: number;
  explanation: string;
  breakdown: {
    cosine: number;
    artistSimilarity: number;
    recency: number;
    diversity: number;
  };
}

/**
 * Embedding index status information.
 */
export interface EmbeddingStatus {
  totalRecords: number;
  embeddedRecords: number;
  lastRebuildAt: number | null;
  averageEmbeddingAge: number | null; // days
  staleRecords: number;
  isRebuilding: boolean;
  rebuildProgress?: {
    current: number;
    total: number;
    phase: string;
  };
}

/**
 * Collection growth over time
 */
export interface GrowthTimeline {
  dataPoints: GrowthDataPoint[];
  granularity: 'month' | 'year';
  totalAdded: number;
}

export interface GrowthDataPoint {
  period: string;
  added: number;
  cumulative: number;
}

/**
 * Collection value estimation
 */
export interface CollectionValueEstimation {
  totalEstimatedValue: number;
  totalLowestValue: number;
  totalHighestValue: number;
  currency: string;
  itemsWithPricing: number;
  itemsWithoutPricing: number;
  totalItems: number;
  averageItemValue: number;
  mostValuableItems: CollectionValueItem[];
  leastValuableItems: CollectionValueItem[];
  valueByDecade: { decade: string; value: number; count: number }[];
  valueByFormat: { format: string; value: number; count: number }[];
  mixedCurrencies: boolean;
}

export interface CollectionValueItem {
  releaseId: number;
  artist: string;
  title: string;
  year?: number;
  format: string[];
  coverImage?: string;
  estimatedValue: number;
  lowestPrice?: number;
  highestPrice?: number;
  numForSale: number;
  currency: string;
}

/**
 * Value scan progress tracking
 */
export interface ValueScanStatus {
  status: 'idle' | 'scanning' | 'completed' | 'error';
  itemsScanned: number;
  totalItems: number;
  progress: number;
  currentItem?: string;
  estimatedTimeRemaining?: number;
  error?: string;
  lastScanTimestamp?: number;
  startedAt?: number;
}

/**
 * Cached value data per release
 */
export interface CachedReleaseValue {
  releaseId: number;
  lowestPrice?: number;
  medianPrice?: number;
  highestPrice?: number;
  numForSale: number;
  currency: string;
  fetchedAt: number;
}

/**
 * Versioned store for collection analytics value cache
 */
export interface CollectionValueCacheStore extends VersionedStore {
  schemaVersion: 1;
  lastUpdated: number;
  items: Record<number, CachedReleaseValue>;
}

/**
 * Versioned store for analytics scan status
 */
export interface CollectionValueScanStatusStore extends VersionedStore {
  schemaVersion: 1;
  status: ValueScanStatus;
}

/**
 * Combined analytics overview (returned by /overview endpoint)
 */
export interface CollectionAnalyticsOverview {
  summary: CollectionSummary;
  formats: FormatBreakdown;
  labels: LabelDistribution;
  decades: DecadeHistogram;
  growth: GrowthTimeline;
}

// ============================================
// Analytics Trio Types
// ============================================

export interface RoiScoreItem {
  artist: string;
  album: string;
  playCount: number;
  medianPrice: number;
  currency: string;
  roiScore: number; // playCount / medianPrice
  releaseId: number;
  coverUrl?: string;
}

export interface AlbumArcBucket {
  period: string; // YYYY-MM
  playCount: number;
  trackCount: number;
}

export interface TasteDriftGenre {
  name: string;
  weight: number;
  playCount: number;
}

export interface TasteDriftSnapshot {
  period: string; // YYYY-QN
  genres: TasteDriftGenre[];
}

export interface TasteDriftResult {
  snapshots: TasteDriftSnapshot[];
  totalQuarters: number;
  topGenresOverall: string[];
}

// ============================================
// Memory Scrobble Types
// ============================================

/**
 * A track within a saved collection (e.g., swimming playlist).
 * Duration is in seconds (0 = unknown, resolve lazily via DurationLookupService).
 */
export interface SavedCollectionTrack {
  artist: string;
  track: string;
  album?: string;
  duration: number; // seconds (0 = unknown)
  position: number; // order in collection
  lastfmMatch: boolean; // validated against Last.fm history on import
}

/**
 * A named collection of tracks for offline listening sessions.
 */
export interface SavedCollection {
  id: string;
  name: string; // e.g., "OpenSwim Pro"
  description?: string;
  tracks: SavedCollectionTrack[];
  createdAt: number; // ms (Date.now())
  updatedAt: number; // ms (Date.now())
}

/**
 * Versioned store for saved track collections.
 */
export interface SavedCollectionsStore extends VersionedStore {
  schemaVersion: 1;
  collections: SavedCollection[];
}

/**
 * A track in the memory scrobble list, extending ScrobbleTrack with source info.
 */
export interface MemoryScrobbleTrack extends ScrobbleTrack {
  source: 'history' | 'collection' | 'freeform';
  sourceCollectionId?: string;
  order: number;
}

/**
 * Result from the unified typeahead search across history and saved collections.
 */
export interface TrackSearchResult {
  artist: string;
  track: string;
  album?: string;
  duration?: number; // seconds, if known
  source: 'history' | 'collection';
  sourceCollectionId?: string;
  sourceCollectionName?: string;
  playCount?: number; // history only
  lastPlayed?: number; // history only, ms
}

/**
 * Result from the duration lookup chain.
 * Duration is in seconds; null if not found anywhere.
 */
export interface DurationLookupResult {
  artist: string;
  track: string;
  duration: number | null; // seconds, null if not found
  source: 'discogs_collection' | 'lastfm' | 'discogs_search' | 'not_found';
}

// ============================================
// Unresolved Listening History (albumless scrobbles)
// ============================================

/** A rule attributing an unresolved artist + track to an album. */
export interface UnresolvedTrackResolution {
  id: string;
  /** Normalized scrobbled artist */
  artist: string;
  /** Normalized scrobbled track */
  track: string;
  /** Album to attribute (display name) */
  album: string;
  source: 'user' | 'lastfm-track-info';
  createdAt: number;
}

/** Stored at mappings/unresolved-track-resolutions.json */
export interface UnresolvedHistoryStore extends VersionedStore {
  schemaVersion: 1;
  resolutions: UnresolvedTrackResolution[];
  /** "artist|track" keys hidden from the list (still counted in stats) */
  hidden: string[];
  /**
   * Normalized artists left out of all listening stats (e.g. podcasts).
   * Their plays stay in the stored history, so un-excluding is instant.
   */
  excludedArtists?: string[];
}

/** An artist excluded from listening stats */
export interface ExcludedHistoryArtist {
  /** Normalized artist key */
  artist: string;
  /** Display name */
  artistName: string;
  /** Plays in the stored history that are being left out */
  plays: number;
}

/** An artist whose plays look like podcast episodes */
export interface ExclusionSuggestion {
  /** Normalized artist key */
  artist: string;
  /** Display name */
  artistName: string;
  plays: number;
  distinctTracks: number;
  /** Share of plays with no album info (0-1) */
  unresolvedShare: number;
  /** Share of plays whose title looks like an episode (0-1) */
  episodeTitleShare: number;
}

/** One unresolved track of an artist, as listed in the Unresolved tab. */
export interface UnresolvedHistoryTrack {
  /** "artist|track" (normalized), used to hide and resolve */
  key: string;
  track: string;
  playCount: number;
  firstPlayed: number;
  lastPlayed: number;
  hidden: boolean;
}

/** An artist's unresolved tracks. */
export interface UnresolvedHistoryGroup {
  /** Normalized artist */
  artist: string;
  /** Display name */
  artistName: string;
  playCount: number;
  lastPlayed: number;
  tracks: UnresolvedHistoryTrack[];
  /** Albums this artist already has in the history index (for resolving) */
  knownAlbums: string[];
}

export interface UnresolvedHistoryPage {
  groups: UnresolvedHistoryGroup[];
  total: number;
  page: number;
  limit: number;
}

export interface UnresolvedHistorySummary {
  /** Listening events in the index (album + unresolved) */
  indexedTotal: number;
  /** Plays still without an album (after rules) */
  unresolvedCount: number;
  /** Plays given an album by a resolution rule */
  resolvedByRuleCount: number;
  /** Unresolved plays hidden from the list */
  hiddenCount: number;
  resolutionCount: number;
  /** Artists left out of listening stats (e.g. podcasts) */
  excludedArtistCount: number;
  /** Plays by excluded artists (stored, but not counted) */
  excludedPlayCount: number;
  lastfmTotal: number | null;
  lastfmTotalCheckedAt: number | null;
  /** lastfmTotal - indexedTotal, when known */
  gap: number | null;
  lastFullBackfillAt: number | null;
}

/** Where a suggested album for an unresolved track came from */
export type UnresolvedAlbumSuggestionSource = 'history' | 'collection';

/** An album that has a given track */
export interface UnresolvedAlbumOption {
  album: string;
  source: UnresolvedAlbumSuggestionSource;
  /** Plays of this track on this album in your history (0 for collection) */
  trackPlays: number;
}

/** Suggested album for one unresolved track */
export interface UnresolvedTrackAlbumSuggestion {
  /** "artist|track" key, as in UnresolvedHistoryTrack */
  key: string;
  track: string;
  playCount: number;
  hidden: boolean;
  /** Best match (most plays of this track), or null if none found */
  suggestion: UnresolvedAlbumOption | null;
  /** Other albums that have this track, best first */
  alternatives: UnresolvedAlbumOption[];
}

export interface UnresolvedArtistAlbumSuggestions {
  /** Normalized artist key */
  artist: string;
  artistName: string;
  tracks: UnresolvedTrackAlbumSuggestion[];
}

/** Check of a Last.fm album suggestion against that album's tracklist */
export interface UnresolvedAlbumVerification {
  /**
   * true: the song is on the album's tracklist; false: the album was found
   * but the song isn't listed; null: the tracklist couldn't be checked
   */
  onTracklist: boolean | null;
  /** 1-based position on the album, when found */
  position?: number;
  /** Number of tracks on the album, when known */
  trackCount?: number;
  /** Album cover from Last.fm, when available */
  imageUrl?: string;
  /** Last.fm page for the album */
  albumUrl?: string;
}

/** Result of POST /stats/unresolved-history/lookup */
export interface UnresolvedAlbumLookup {
  album: string | null;
  verification?: UnresolvedAlbumVerification;
}

/** How an unresolved track matched a song on a chosen album */
export type AlbumTrackMatchQuality =
  /** Same title */
  | 'exact'
  /** Same title once bracketed tags like "(live)" are ignored */
  | 'tags'
  /** Close but not identical (e.g. "Landscapes" vs "Landscape") */
  | 'near';

export interface AlbumTrackMatch {
  /** "artist|track" key of the unresolved track */
  key: string;
  track: string;
  playCount: number;
  /** Title on the album's tracklist */
  albumTrack: string;
  /** 1-based position in the tracklist */
  position: number;
  /** Position label from the source, e.g. "A3" or "12" */
  positionLabel?: string;
  quality: AlbumTrackMatchQuality;
  /** One side says "live" and the other doesn't: may be a different version */
  liveMismatch: boolean;
}

/** An artist's unresolved tracks matched against one album's tracklist */
export interface AlbumTracklistMatch {
  album: string;
  albumArtist: string;
  trackCount: number;
  imageUrl?: string;
  albumUrl?: string;
  matches: AlbumTrackMatch[];
  /** Unresolved tracks of the artist that weren't on the album */
  unmatchedCount: number;
}

// ============================================
// Smart Crates (see .plan/done/smart-crates-plan.md)
// ============================================

/** What a rule does when the data it needs is missing */
export type CrateUnknownPolicy = 'exclude' | 'include';

export type CratePeriod =
  | { kind: 'calendarYear' }
  | { kind: 'lastDays'; days: number }
  /** ISO yyyy-mm-dd */
  | { kind: 'since'; date: string };

interface CrateRuleBase {
  /** Stable within the crate */
  id: string;
}

export type CrateRule = CrateRuleBase &
  (
    | { field: 'format'; op: 'anyOf' | 'noneOf'; values: string[] }
    | { field: 'artist'; op: 'anyOf'; values: string[] }
    | {
        field: 'genre' | 'style';
        op: 'anyOf' | 'noneOf';
        values: string[];
        ifUnknown?: CrateUnknownPolicy;
      }
    | {
        field: 'pressingYear';
        op: 'between';
        from?: number;
        to?: number;
        ifUnknown?: CrateUnknownPolicy;
      }
    | { field: 'dateAdded'; op: 'withinDays' | 'olderThanDays'; days: number }
    | { field: 'dateAdded'; op: 'between'; from?: string; to?: string }
    | {
        field: 'rating';
        op: 'atLeast';
        value: number;
        ifUnknown?: CrateUnknownPolicy;
      }
    | { field: 'rating'; op: 'isUnrated' }
    | {
        field: 'runtime';
        op: 'atMost' | 'atLeast';
        minutes: number;
        ifUnknown?: CrateUnknownPolicy;
      }
    | {
        field: 'runtime';
        op: 'between';
        minMinutes: number;
        maxMinutes: number;
        ifUnknown?: CrateUnknownPolicy;
      }
    | { field: 'discardPile'; op: 'exclude' | 'only' }
    | { field: 'scrobbleCount'; op: 'atLeast' | 'atMost'; value: number }
    | { field: 'scrobbleCount'; op: 'topPercent'; percent: number }
    | { field: 'scrobblesInPeriod'; period: CratePeriod; op: 'none' }
    | {
        field: 'scrobblesInPeriod';
        period: CratePeriod;
        op: 'atLeast' | 'atMost';
        value: number;
      }
    | {
        field: 'lastRecordedPlay';
        op: 'olderThanDays';
        days: number;
        includeNoRecordedPlays: boolean;
      }
    | { field: 'lastRecordedPlay'; op: 'withinDays'; days: number }
    | { field: 'playsSinceAdded'; op: 'none' }
    | { field: 'playsSinceAdded'; op: 'atLeast'; value: number }
  );

export type CrateRuleField = CrateRule['field'];

export interface CrateOverride {
  id: string;
  action: 'include' | 'exclude';
  /** Release IDs of the album's copies when the choice was made */
  releaseIds: number[];
  snapshot: { artist: string; title: string; coverUrl?: string };
  /** ms */
  createdAt: number;
}

export type CrateSort =
  | 'artist'
  | 'album'
  | 'lastPlayedAsc'
  | 'lastPlayedDesc'
  | 'scrobblesDesc'
  | 'scrobblesAsc'
  | 'dateAddedDesc'
  | 'dateAddedAsc'
  | 'yearAsc'
  | 'yearDesc'
  | 'runtimeAsc'
  | 'runtimeDesc';

export interface Crate {
  /** crypto.randomUUID() */
  id: string;
  /** 1-80 chars, unique (case-insensitive) */
  name: string;
  description?: string;
  /** ANDed; at most 20 */
  rules: CrateRule[];
  overrides: CrateOverride[];
  sort: CrateSort;
  pinnedToWhatToPlay: boolean;
  templateId?: string;
  /** Set when created from a suggested crate */
  sourceSuggestionKey?: string;
  /** ms */
  createdAt: number;
  /** ms */
  updatedAt: number;
}

export interface CratesStore extends VersionedStore {
  schemaVersion: 1;
  crates: Crate[];
}

export type CrateRuleOutcome = 'match' | 'noMatch' | 'unknown';

export interface CrateRuleResult {
  ruleId: string;
  outcome: CrateRuleOutcome;
  evidence: {
    /** Copy that satisfied (or was judged for) a copy-level rule */
    releaseId?: number;
    value?: number | string | string[];
    knownSeconds?: number;
    tracksWithDuration?: number;
    trackCount?: number;
    scrobbles?: number;
    rank?: number;
    rankOf?: number;
    /** seconds */
    lastPlayed?: number | null;
    /** For playsSinceAdded */
    playsBeforeAdded?: number;
    /** seconds; set when a period starts before the history does */
    historyFrom?: number;
    /** ISO date for dateAdded evidence */
    dateAdded?: string;
  };
}

export interface CrateAlbumCopy {
  releaseId: number;
  title: string;
  artist: string;
  year?: number;
  format: string[];
  dateAdded: string;
  /** Number of collection entries with this release ID */
  copyCount: number;
  coverUrl?: string;
}

export interface CrateAlbumResult {
  /** albumGroupKey (display/debug only; not persisted) */
  albumKey: string;
  artist: string;
  album: string;
  coverUrl?: string;
  copies: CrateAlbumCopy[];
  /** Copy satisfying all copy-level rules; the "Open release" target */
  witnessReleaseId: number;
  membership: 'rules' | 'included' | 'includedAndRules' | 'excluded';
  listening: {
    scrobbleCount: number;
    /** seconds */
    lastPlayed: number | null;
    matchType: 'exact' | 'fuzzy' | 'none';
    matchedKeys: string[];
  };
  /** When some copy's runtime is complete */
  runtimeSeconds?: number;
  results: CrateRuleResult[];
  /** When this album was included/excluded by hand (ms) */
  overrideAt?: number;
}

export interface CrateCoverage {
  totalAlbums: number;
  totalReleases: number;
  /** seconds (index.oldestScrobbleDate) */
  historyFrom: number | null;
  /** ms (newest scrobble, not sync time) */
  newestScrobbleAt: number | null;
  /** ms (null for older indexes) */
  lastSyncCompletedAt: number | null;
  hasHistory: boolean;
  collection: {
    complete: boolean;
    pagesRead: number;
    pagesExpected: number | null;
  };
  /** null when release details weren't loaded (no genre/style/runtime rule) */
  runtimeKnownAlbums: number | null;
  genreKnownAlbums: number | null;
  ratedAlbums: number;
}

export interface CrateEvaluation {
  /** null for an unsaved preview */
  crateId: string | null;
  /** ms */
  evaluatedAt: number;
  /** Members, sorted per the crate's sort */
  albums: CrateAlbumResult[];
  /** Albums excluded by hand that are still owned */
  excluded: CrateAlbumResult[];
  /** Albums kept out only by missing data, per rule */
  unknownOnly: { ruleId: string; count: number; sample: CrateAlbumResult[] }[];
  /** Albums kept out only by missing data, each counted once */
  unknownOnlyAlbums: number;
  staleOverrides: CrateOverride[];
  coverage: CrateCoverage;
}

export interface CrateSummary {
  id: string;
  name: string;
  description?: string;
  pinnedToWhatToPlay: boolean;
  count: number;
  unknownCount: number;
  staleOverrideCount: number;
  /** Up to 4 release IDs' covers for the card */
  sampleCovers: string[];
  updatedAt: number;
}

export interface CrateTemplate {
  id: string;
  name: string;
  description: string;
  rules: CrateRule[];
  sort: CrateSort;
}

/** Input to create a crate */
export interface CrateInput {
  name: string;
  description?: string;
  rules: CrateRule[];
  sort?: CrateSort;
  pinnedToWhatToPlay?: boolean;
  templateId?: string;
  sourceSuggestionKey?: string;
}

/** Fields that can change on an existing crate */
export type CratePatch = Partial<
  Pick<Crate, 'name' | 'description' | 'rules' | 'sort' | 'pinnedToWhatToPlay'>
>;

// ---- Suggested crates ----

export type CrateSuggestionRecipe =
  | 'style-quiet'
  | 'artist'
  | 'decade-quiet'
  | 'top-quiet'
  | 'added-quiet'
  | 'short'
  | 'template';

export interface CrateSuggestionRecord {
  candidateKey: string;
  status: 'active' | 'dismissed' | 'added';
  /** local YYYY-MM-DD */
  lastShownDay?: string;
  /** Distinct days shown (informational) */
  daysShown: number;
  /** ms */
  dismissedAt?: number;
  /** ms */
  addedAt?: number;
  addedCrateId?: string;
  /** ms; backup merge keeps the newer record */
  updatedAt: number;
}

export interface CrateSuggestionBatch {
  /** local YYYY-MM-DD */
  day: string;
  /** Current batch, display order */
  keys: string[];
  /** Every key shown today: batch, rerolls, backfills */
  shownToday: string[];
  /** Last batch served on the previous day it was built */
  previousKeys: string[];
}

export interface CrateSuggestionStore extends VersionedStore {
  schemaVersion: 1;
  records: CrateSuggestionRecord[];
  batch?: CrateSuggestionBatch;
}

export interface CrateSuggestion {
  candidateKey: string;
  recipe: CrateSuggestionRecipe;
  name: string;
  description: string;
  /** Why it was suggested, from the reviewed copy */
  reason: string;
  rules: CrateRule[];
  sort: CrateSort;
  count: number;
  sampleCovers: string[];
}

export interface CrateSuggestionsResponse {
  suggestions: CrateSuggestion[];
  exhausted: boolean;
  reason?: 'collectionLoading' | 'noCandidates';
}

// ============================================
// Export Types (Backlog #9)
// See .plan/data-export-plan.md, "Shared export data layer"
// ============================================

export const EXPORT_SCHEMA_VERSION = 1;

export type ExportRowSource =
  | 'discogs-collection'
  | 'discogs-want'
  | 'local-want';

/** Whether a wanted item is already in the collection */
export type OwnedMatchStatus =
  | 'owned-same-release' // a collection row has the same confirmed releaseId
  | 'owned-other-version' // a collection row has the same masterId (> 0)
  | 'owned-name-match' // no id match; the name keys match
  | 'not-owned'
  | 'unknown'; // collection cache missing, unreadable, or partial

/**
 * Where a masterId came from.
 * - 'release-data': from Discogs data for this exact release (a confirmed master)
 * - 'search-guess': first hit of a Discogs master search (local wants), never
 *   confirmed by the user
 */
export type MasterIdSource = 'release-data' | 'search-guess';

/** How sure a cross-row link is. Consumers decide what to show or merge. */
export type MatchConfidence =
  | 'certain' // same confirmed releaseId
  | 'confident' // same confirmed (release-data) masterId on both sides
  | 'likely'; // involves a search-guess masterId, or names only

export type MatchBasis =
  | 'release-id'
  | 'master-id'
  | 'search-master-id'
  | 'name';

export interface ExportRowLink {
  rowId: string;
  basis: MatchBasis;
  confidence: MatchConfidence;
}

export interface ExportCollectionRow {
  /** "discogs-collection:{releaseId}:{copyIndex}" */
  rowId: string;
  source: 'discogs-collection';
  releaseId: number;
  /** null when absent or 0 */
  masterId: number | null;
  /** 'release-data' whenever masterId is set */
  masterIdSource: MasterIdSource | null;
  /** 1-based among copies of this release, ordered by dateAdded then cache order */
  copyIndex: number;
  /**
   * Copies of this release in the collection, repeated on every copy's row.
   * Count copies by counting rows; never sum copyCount.
   */
  copyCount: number;
  /** Exactly as cached from Discogs, e.g. "Turnstile (2), Someone (3)" */
  artistRaw: string;
  /** Discogs "(N)" suffixes stripped from every joined artist */
  artistDisplay: string;
  /** Keeps the "(N)" suffixes; see discogsArtistIdentityKey */
  artistIdentityKey: string;
  /** albumGroupKey(artistDisplay, title); suffix-insensitive */
  albumNameKey: string;
  title: string;
  /** Discogs 0 → null */
  year: number | null;
  formats: string[];
  labels: string[];
  /** [] until data-export Phase 4 captures labels[].catno */
  catalogNumbers: string[];
  /** From the release details cache when present, else null */
  genres: string[] | null;
  styles: string[] | null;
  /** Discogs 0 → null */
  rating: number | null;
  /** CollectionNote field_id 1 */
  mediaCondition: string | null;
  /** CollectionNote field_id 2 */
  sleeveCondition: string | null;
  /** CollectionNote field_id 3 (free text) */
  notes: string | null;
  /** Any other field ids */
  customFields: Array<{ fieldId: number; value: string }>;
  /**
   * ISO 8601 UTC, second precision, e.g. "2020-12-05T03:42:05Z"; null when
   * the raw value can't be parsed (dateAddedRaw keeps the original)
   */
  dateAdded: string | null;
  /** seconds; null when the raw value can't be parsed */
  dateAddedUnix: number | null;
  /** Discogs original string with offset */
  dateAddedRaw: string;
  coverImageUrl: string | null;
}

export interface ExportWishlistRow {
  /** "discogs-want:{wantId}" | "local-want:{localId}" */
  rowId: string;
  source: 'discogs-want' | 'local-want';
  /** discogs-want: WishlistItem.releaseId. local-want: always null */
  releaseId: number | null;
  /** null when absent or 0 */
  masterId: number | null;
  /** discogs-want: 'release-data'; local-want: 'search-guess' */
  masterIdSource: MasterIdSource | null;
  artistRaw: string;
  artistDisplay: string;
  /** null for local wants (Last.fm names carry no Discogs identity) */
  artistIdentityKey: string | null;
  albumNameKey: string;
  /** WishlistItem.title / LocalWantItem.album */
  title: string;
  year: number | null;
  /** discogs-want: from the versions cache entry matching releaseId, else [] */
  formats: string[];
  /** Same source; [] for local wants */
  labels: string[];
  /** [] until data-export Phase 4 */
  catalogNumbers: string[];
  /**
   * Discogs genres and styles saved at wishlist sync; null for local wants
   * and for wants synced before they were saved
   */
  genres: string[] | null;
  styles: string[] | null;
  /** WishlistItem.notes; null for local wants */
  notes: string | null;
  /** WishlistItem.rating (0–5); null for local wants */
  priority: number | null;
  /**
   * ISO 8601 UTC; null when the raw value can't be parsed (dateAddedRaw
   * keeps the original)
   */
  dateAdded: string | null;
  /** seconds; null when the raw value can't be parsed */
  dateAddedUnix: number | null;
  /** Discogs ISO string, or LocalWantItem.addedAt (ms) */
  dateAddedRaw: string | number;
  vinylStatus: 'has_vinyl' | 'cd_only' | 'unknown' | 'checking';
  lowestVinylPrice: number | null;
  priceCurrency: string | null;
  /** LocalWantItem.playCount; null for Discogs wants */
  playCount: number | null;
  ownedMatch: OwnedMatchStatus;
  /** null for not-owned / unknown */
  ownedMatchConfidence: MatchConfidence | null;
  /** Every collection rowId that produced the match */
  ownedCollectionRowIds: string[];
  /** Same rows, with basis and confidence per row */
  ownedCollectionLinks: ExportRowLink[];
  /**
   * Same release/master/album in the OTHER wishlist source, every confidence
   * included; consumers must not treat 'likely' as "same item"
   */
  relatedWishlistLinks: ExportRowLink[];
  /**
   * local-want only: the stored LocalWantItem.releaseId when it differs from
   * masterId (provenance only; never used for matching)
   */
  searchMasterIdCandidate: number | null;
  coverImageUrl: string | null;
}

export interface ExportCollectionCacheInfo {
  status: 'complete' | 'partial' | 'missing';
  /** page-1 pagination.pages */
  pagesExpected: number | null;
  /** Consecutive pages read from page 1 */
  pagesRead: number;
  /** page-1 pagination.items */
  itemsExpected: number | null;
  itemsRead: number;
  /** ISO; the age of the stalest data */
  oldestPageAt: string | null;
  newestPageAt: string | null;
}

export interface ExportSnapshotMeta {
  schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  /** ISO 8601 UTC */
  generatedAt: string;
  /** Oldest page timestamp of the pages read (= collectionCache.oldestPageAt) */
  collectionCachedAt: string | null;
  collectionCache: ExportCollectionCacheInfo;
  /** WishlistStore.lastUpdated (ISO) */
  wishlistUpdatedAt: string | null;
  /** ScrobbleHistoryIndex.lastSyncTimestamp (ms → ISO) */
  historySyncedAt: string | null;
  /** Identifies whose data it is; no tokens */
  discogsUsername: string | null;
}

// ============================================
// Check a Record (site review 2026-10-23, feature #1)
// ============================================

/** How a result group was found */
export type RecordCheckMatch = 'release-id' | 'master-id' | 'text' | 'linked';

/** One collection copy in a Check a Record result */
export interface RecordCheckCopy {
  rowId: string;
  releaseId: number;
  artist: string;
  title: string;
  year: number | null;
  formats: string[];
  labels: string[];
  /** ISO date added to the collection */
  dateAdded: string | null;
  /** The release the query named (release URL or id queries only) */
  isQueriedRelease: boolean;
}

/** One Discogs want or monitored (local) want */
export interface RecordCheckWant {
  rowId: string;
  source: 'discogs-want' | 'local-want';
  releaseId: number | null;
  artist: string;
  title: string;
  year: number | null;
  formats: string[];
  /** Whether the collection already has it (see ExportWishlistRow) */
  ownedMatch: OwnedMatchStatus;
  ownedMatchConfidence: MatchConfidence | null;
  lowestVinylPrice: number | null;
  priceCurrency: string | null;
  dateAdded: string | null;
}

/** One discard pile item: still on the pile, or sold/traded/gifted/removed */
export interface RecordCheckDiscard {
  id: string;
  releaseId: number;
  artist: string;
  title: string;
  year: number | null;
  status: DiscardStatus;
  reason: DiscardReason;
  /** ms */
  addedAt: number;
  /** ms */
  statusChangedAt: number;
}

/**
 * One album in the results: rows grouped by confirmed Discogs master (or
 * release), never merged through name-only or search-guess links
 */
export interface RecordCheckGroup {
  key: string;
  artist: string;
  title: string;
  year: number | null;
  coverImageUrl: string | null;
  matchedBy: RecordCheckMatch;
  owned: RecordCheckCopy[];
  wants: RecordCheckWant[];
  monitored: RecordCheckWant[];
  discards: RecordCheckDiscard[];
}

export interface RecordCheckResult {
  query: string;
  /** Set when the query was a Discogs release URL or id */
  releaseId: number | null;
  /** For release queries: whether any cached source knows that release */
  releaseRecognized: boolean | null;
  groups: RecordCheckGroup[];
  /** Groups left out after the cap */
  hasMore: boolean;
  /** Without a complete cache, "no match" can't mean "not owned" */
  collectionCache: ExportCollectionCacheInfo;
  /** ISO; when the data behind the results was read */
  generatedAt: string;
}

// ============================================
// Pocket List Types
// See .plan/done/pocket-list-export-plan.md
// ============================================

export type PocketListKind = 'wishlist' | 'collection';

export type PocketListWishlistSource = 'discogs-want' | 'local-want';

export interface PocketListOptions {
  lists: PocketListKind[];
  wishlistSources: PocketListWishlistSource[];
  details: { format: boolean; pressing: boolean; notes: boolean };
  /** Default true */
  flagOwnedVersions: boolean;
}

// ============================================
// Record-Store Filing Types
// See .plan/done/record-store-filing-plan.md
// ============================================

/** One MusicBrainz lookup result, keyed by filing name key */
export type ArtistFilingCacheEntry =
  | {
      /** Name as looked up */
      name: string;
      status: 'found';
      /** MusicBrainz sort-name, e.g. "Smith, Elliott" */
      sortName: string;
      /** MusicBrainz artist type, e.g. "Person", "Group"; null when unset */
      type: string | null;
      /** null when several agreeing candidates matched */
      mbid: string | null;
      via: 'mbid-map' | 'search';
      /** ms */
      fetchedAt: number;
    }
  | {
      name: string;
      /**
       * not-found: no candidate with this exact name; ambiguous: exact
       * candidates disagree; none: the user chose "none of these" in
       * release tracking
       */
      status: 'not-found' | 'ambiguous' | 'none';
      /** ms */
      fetchedAt: number;
      /** The tracker mbid this result was based on ('none' only) */
      mbid?: null;
    };

export interface ArtistFilingCacheStore {
  schemaVersion: 1;
  entries: Record<string, ArtistFilingCacheEntry>;
}

export interface MasterYearCacheStore {
  schemaVersion: 1;
  /** Keyed by Discogs master id; year null when Discogs has none */
  entries: Record<string, { year: number | null; fetchedAt: number }>;
}

/** A user's "file under" for one artist name */
export interface ArtistFilingOverride {
  /** filingNameKey(artist) */
  key: string;
  /** Spelling the user saw when saving */
  artist: string;
  /** Sort name, e.g. "Cooper, Alice" */
  fileUnder: string;
  /** ms */
  updatedAt: number;
}

export interface ArtistFilingOverridesStore {
  schemaVersion: 1;
  overrides: ArtistFilingOverride[];
}

export type ArtistFilingSource = 'override' | 'musicbrainz' | 'default';

/** One artist credit as the Pocket List files it (Settings list) */
export interface ArtistFilingRow {
  /** Credit as shown, e.g. "Elliott Smith" */
  artist: string;
  key: string;
  /** Sort name in effect, e.g. "Smith, Elliott" */
  fileUnder: string;
  /** Section label it lands in, e.g. "S", "#", "Various Artists" */
  section: string;
  source: ArtistFilingSource;
  /** Set when a collaboration files under its first artist */
  filedAs: string | null;
  /** Cached MusicBrainz status for the credit; 'missing' when not fetched */
  lookup: ArtistFilingCacheEntry['status'] | 'missing';
  /** MusicBrainz type when found */
  type: string | null;
  override: string | null;
  /** Rows in the collection and wishlist with this credit */
  count: number;
}

export interface RecordStoreFilingJobStatus {
  running: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  artistsDone: number;
  artistsTotal: number;
  mastersDone: number;
  mastersTotal: number;
  /** Lookups that failed (network) and will be retried next run */
  failures: number;
  cancelled: boolean;
  error: string | null;
}

export interface RecordStoreFilingStatus {
  artists: {
    /** Distinct credits in the collection and wishlist (Various excluded) */
    total: number;
    musicbrainz: number;
    override: number;
    /** Looked up, but filed by today's rule (not found, ambiguous, none) */
    unmatched: number;
    /** Not looked up yet, or due for a retry */
    missing: number;
  };
  masters: { total: number; cached: number; missing: number };
  job: RecordStoreFilingJobStatus;
}

// ============================================
// History lists (Last.fm Listening History tab), grouped by play identity
// ============================================

export interface HistoryListQuery<SortBy extends string> {
  page: number;
  perPage: number;
  sortBy: SortBy;
  sortOrder: 'asc' | 'desc';
  search?: string;
}

export interface HistoryListPage<Row> {
  items: Row[];
  total: number;
  totalPages: number;
  page: number;
  /** Highest play count among all matching items, to scale play bars */
  maxPlayCount: number;
}

export interface HistoryTrackRow {
  artist: string;
  /** Artist name with display casing, where a mapping provides one */
  artistName: string;
  album: string;
  /** True for plays without album info (album is a placeholder label) */
  albumUnknown?: boolean;
  track: string;
  playCount: number;
  firstPlayed: number;
  lastPlayed: number;
  /** The owned record, decided on the server (play identity) */
  collectionItem?: CollectionItem;
}

export interface HistoryAlbumRow {
  artist: string;
  /** Artist name with display casing, where a mapping provides one */
  artistName: string;
  album: string;
  playCount: number;
  firstPlayed: number;
  lastPlayed: number;
  /** The owned record, decided on the server (play identity) */
  collectionItem?: CollectionItem;
}

export interface HistoryArtistRow {
  artist: string;
  playCount: number;
  /** Albums played, versions joined by album mappings counted once */
  albumCount: number;
  firstPlayed: number;
  lastPlayed: number;
  /** Records owned by the artist (see PlayIdentityResolver.ownedByArtist) */
  ownedCount: number;
  /** Cover of one owned record, used as the artist's picture */
  ownedCoverUrl?: string;
}

// ============================================
// Smart track playlists (.plan/track-playlists-plan.md)
// ============================================

/**
 * Where a playlist's songs come from (each includes the one before):
 * owned: tracklists of records you own, songs never played included;
 * owned+played: also every song you have played;
 * discography: also the artist's albums and EPs from MusicBrainz.
 */
export type PlaylistSource = 'owned' | 'owned+played' | 'discography';

export const PLAYLIST_SOURCES: readonly PlaylistSource[] = [
  'owned',
  'owned+played',
  'discography',
];

export type PlaylistRule = { id: string } & (
  | { field: 'artist'; op: 'anyOf'; values: string[] }
  | { field: 'plays'; op: 'atMost' | 'atLeast'; value: number }
  | {
      field: 'playsInLastDays';
      op: 'atMost' | 'atLeast';
      value: number;
      days: number;
    }
  /** Never played counts as played long ago */
  | { field: 'lastPlayed'; op: 'olderThanDays' | 'withinDays'; days: number }
  | { field: 'owned'; op: 'only' | 'exclude' }
);

export type PlaylistSort =
  | 'playsAsc'
  | 'playsDesc'
  | 'albumOrder'
  | 'lastPlayedAsc'
  | 'title';

export const PLAYLIST_SORTS: readonly PlaylistSort[] = [
  'playsAsc',
  'playsDesc',
  'albumOrder',
  'lastPlayedAsc',
  'title',
];

/** A song left out of a playlist by hand */
export interface PlaylistExclusion {
  songKey: string;
  /** "Artist - Title", shown in the excluded list */
  label: string;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  source: PlaylistSource;
  /** ANDed */
  rules: PlaylistRule[];
  sort: PlaylistSort;
  excluded: PlaylistExclusion[];
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistsStore {
  schemaVersion: 1;
  playlists: Playlist[];
}

export type PlaylistInput = Pick<Playlist, 'name' | 'source' | 'rules'> &
  Partial<Pick<Playlist, 'description' | 'sort' | 'excluded'>>;

export type PlaylistPatch = Partial<PlaylistInput>;

/** One song in a playlist */
export interface PlaylistSong {
  /** Identifies the song: one artist's title across every album */
  songKey: string;
  artist: string;
  title: string;
  /** The album shown: an owned record first, then the most played, then the earliest */
  album: string | null;
  /** Year of that album, when known */
  year?: number;
  /** Position on that album's tracklist ("A1", "3") */
  position?: string;
  /** The owned record it's on, if any */
  collectionItemId?: number;
  coverUrl?: string;
  /** Every play, on any album */
  plays: number;
  /** Unix seconds; null when never played */
  lastPlayed: number | null;
  owned: boolean;
  /** Where the song was found */
  foundIn: Array<'owned' | 'played' | 'discography'>;
  /** Albums it's on (by name), for "also on" */
  albums: string[];
}

/** How complete the tracklists behind a playlist are */
export interface PlaylistCoverage {
  /** Owned records by the playlist's artists */
  ownedRecords: number;
  /** ...of which have a cached Discogs tracklist */
  ownedWithTracklist: number;
  /** Per artist, for discography playlists */
  discography: Array<{
    artist: string;
    status: 'ready' | 'fetching' | 'notFound' | 'failed';
    /** Albums and EPs with a tracklist / found */
    albums: number;
    albumsTotal: number;
  }>;
}

export interface PlaylistEvaluation {
  playlist: Playlist;
  songs: PlaylistSong[];
  /** Songs matching the rules but excluded by hand */
  excludedSongs: PlaylistSong[];
  coverage: PlaylistCoverage;
}

export interface PlaylistSummary {
  playlist: Playlist;
  songCount: number;
}

/**
 * A track listened to, as a stats page shows it: the first or most recent on
 * an artist, album, label or record page
 */
export interface ListenedTrack {
  track: string;
  artist: string;
  /** null for a play scrobbled with no album */
  album: string | null;
  /** Unix seconds */
  timestamp: number;
}
