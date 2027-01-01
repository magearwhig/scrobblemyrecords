import fs from 'fs';
import path from 'path';

import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';

// Load environment variables before any other imports
dotenv.config();

import { requireApiToken } from './backend/middleware/requireApiToken';
import createAlbumLabelsRouter from './backend/routes/albumLabels';
import { createArtistMappingRouter } from './backend/routes/artistMapping';
import { createAuthRouter } from './backend/routes/auth';
import createBackupRouter from './backend/routes/backup';
import createCollectionRouter from './backend/routes/collection';
import createCollectionAnalyticsRouter from './backend/routes/collectionAnalytics';
import { createCompoundArtistRouter } from './backend/routes/compoundArtists';
import createCratesRouter from './backend/routes/crates';
import { registerCrateSuggestionRoutes } from './backend/routes/crateSuggestions';
import { createDataQualityRouter } from './backend/routes/dataQuality';
import createDiscardPileRouter from './backend/routes/discardPile';
import { createEmbeddingsRouter } from './backend/routes/embeddings';
import createExportRouter from './backend/routes/export';
import createFilingRouter from './backend/routes/filing';
import createGenresRouter from './backend/routes/genres';
import createImagesRouter from './backend/routes/images';
import jobsRouter from './backend/routes/jobs';
import createLabelsRouter from './backend/routes/labels';
import createLookupRouter from './backend/routes/lookup';
import { createMemoryScrobbleRouter } from './backend/routes/memoryScrobble';
import createPlaylistsRouter from './backend/routes/playlists';
import { registerPocketListRoute } from './backend/routes/pocketListRoute';
import { createRecommendationsRouter } from './backend/routes/recommendations';
import createReleasesRouter from './backend/routes/releases';
import createScrobbleRouter from './backend/routes/scrobble';
import createSellersRouter from './backend/routes/sellers';
import createStatsRouter from './backend/routes/stats';
import createSuggestionsRouter from './backend/routes/suggestions';
import createUnresolvedHistoryRouter from './backend/routes/unresolvedHistory';
import createWebsitesRouter from './backend/routes/websites';
import createWishlistRouter from './backend/routes/wishlist';
import createWrappedRouter from './backend/routes/wrapped';
import {
  AlbumLabelCandidate,
  AlbumLabelService,
} from './backend/services/albumLabelService';
import { getAlbumPlayCounts } from './backend/services/albumPlayCountService';
import { AnalyticsService } from './backend/services/analyticsService';
import { artistMappingService } from './backend/services/artistMappingService';
import { ArtistNameResolver } from './backend/services/artistNameResolver';
import { ArtistSimilarityEnricherService } from './backend/services/artistSimilarityEnricherService';
import { ArtistSimilarityStorageService } from './backend/services/artistSimilarityStorageService';
import { AuthService } from './backend/services/authService';
import { BackupService } from './backend/services/backupService';
import { BuyingShortlistService } from './backend/services/buyingShortlistService';
import { CleanupService } from './backend/services/cleanupService';
import { CollectionAnalyticsService } from './backend/services/collectionAnalyticsService';
import { CollectionIndexerService } from './backend/services/collectionIndexerService';
import { CompoundArtistMappingService } from './backend/services/compoundArtistMappingService';
import { CrateAlbumTableBuilder } from './backend/services/crateAlbumTable';
import { CrateService } from './backend/services/crateService';
import { CrateSuggestionService } from './backend/services/crateSuggestionService';
import { DataQualityService } from './backend/services/dataQuality/dataQualityService';
import { createOllamaJudge } from './backend/services/dataQuality/judge';
import { DiscardPileService } from './backend/services/discardPileService';
import { DiscogsGenreEnricherService } from './backend/services/discogsGenreEnricherService';
import { DiscogsService } from './backend/services/discogsService';
import { DurationLookupService } from './backend/services/durationLookupService';
import { EmbeddingStorageService } from './backend/services/embeddingStorageService';
import { ExportDataService } from './backend/services/exportDataService';
import { RecordStoreFilingService } from './backend/services/filing/recordStoreFilingService';
import { GenreAnalysisService } from './backend/services/genreAnalysisService';
import { GenreService } from './backend/services/genres/genreService';
import { HiddenItemService } from './backend/services/hiddenItemService';
import { HiddenReleasesService } from './backend/services/hiddenReleasesService';
import { HistoryIndexMergeService } from './backend/services/historyIndexMergeService';
import { ImageService } from './backend/services/imageService';
import { LabelMonitoringService } from './backend/services/labelMonitoringService';
import { LastFmService } from './backend/services/lastfmService';
import { ListeningSessionStorageService } from './backend/services/listeningSessionStorageService';
import { MappingService } from './backend/services/mappingService';
import { MigrationService } from './backend/services/migrationService';
import { MusicBrainzGenreEnricherService } from './backend/services/musicbrainzGenreEnricherService';
import { MusicBrainzService } from './backend/services/musicbrainzService';
import { OllamaEmbedderService } from './backend/services/ollamaEmbedderService';
import { OllamaService } from './backend/services/ollamaService';
import { DiscographyService } from './backend/services/playlists/discographyService';
import { PlaylistService } from './backend/services/playlists/playlistService';
import { ChromiumPdfRenderer } from './backend/services/pocketList/pocketListPdfRenderer';
import { PocketListService } from './backend/services/pocketList/pocketListService';
import { ProfileBuilderService } from './backend/services/profileBuilderService';
import { RankingsService } from './backend/services/rankingsService';
import { RecommendationLogService } from './backend/services/recommendationLogService';
import { RecommendationService } from './backend/services/recommendationService';
import { RecordLookupService } from './backend/services/recordLookupService';
import { ReleaseTrackingService } from './backend/services/releaseTrackingService';
import { SavedCollectionService } from './backend/services/savedCollectionService';
import { ScoringEngineService } from './backend/services/scoringEngineService';
import { ScrobbleHistoryStorage } from './backend/services/scrobbleHistoryStorage';
import { ScrobbleHistorySyncService } from './backend/services/scrobbleHistorySyncService';
import { SellerMonitoringService } from './backend/services/sellerMonitoringService';
import { SessionEmbedderService } from './backend/services/sessionEmbedderService';
import { StatsService } from './backend/services/statsService';
import { SuggestionService } from './backend/services/suggestionService';
import { TagEnricherService } from './backend/services/tagEnricherService';
import { TrackMappingService } from './backend/services/trackMappingService';
import { UnresolvedHistoryService } from './backend/services/unresolvedHistoryService';
import { WebsiteMonitoringService } from './backend/services/websiteMonitoringService';
import { WishlistPriceService } from './backend/services/wishlistPriceService';
import { WishlistPriorityService } from './backend/services/wishlistPriorityService';
import { WishlistService } from './backend/services/wishlistService';
import { WrappedService } from './backend/services/wrappedService';
import { sendError } from './backend/utils/apiResponse';
import {
  AuthConfigurationError,
  AuthPolicy,
  resolveAuthPolicy,
} from './backend/utils/authPolicy';
import { getAllCachedCollectionItems } from './backend/utils/collectionCache';
import { resolveDataDir } from './backend/utils/dataDir';
import { FileStorage } from './backend/utils/fileStorage';
import { createLogger } from './backend/utils/logger';
import { CollectionItem, Track } from './shared/types';
import { stripDiscogsSuffix } from './shared/utils/albumMapping';
import { toDisplayName } from './shared/utils/displayName';
import { tracklistMatchTitles } from './shared/utils/tracklist';

const log = createLogger('Server');

/**
 * Validate that all required environment variables are set.
 * Throws with an actionable message referencing `.env.example` on failure.
 * Skipped in test environment where CI provides dummy values.
 */
function validateRequiredEnvVars(): void {
  if (process.env.NODE_ENV === 'test') return;

  const required: Array<{ name: string; description: string }> = [
    { name: 'ENCRYPTION_KEY', description: 'Token encryption key' },
    { name: 'DISCOGS_CLIENT_ID', description: 'Discogs OAuth consumer key' },
    {
      name: 'DISCOGS_CLIENT_SECRET',
      description: 'Discogs OAuth consumer secret',
    },
    { name: 'LASTFM_API_KEY', description: 'Last.fm API key' },
    { name: 'LASTFM_SECRET', description: 'Last.fm shared secret' },
  ];

  const missing = required.filter(
    v => !process.env[v.name] || process.env[v.name]!.trim() === ''
  );

  if (missing.length > 0) {
    const list = missing
      .map(v => `  - ${v.name} (${v.description})`)
      .join('\n');
    throw new Error(
      `Missing required environment variables:\n${list}\n\n` +
        'Copy .env.example to .env and fill in all required values.\n' +
        'See README.md for setup instructions.'
    );
  }
}

// Validate env vars before initializing any services
validateRequiredEnvVars();

// Server lock file to prevent multiple instances
const LOCK_FILE = path.join(resolveDataDir(), '.server.lock');

/**
 * Acquire a lock file to prevent multiple server instances.
 * Returns true if lock acquired, false if another instance is running.
 */
function acquireServerLock(): boolean {
  try {
    // Attempt atomic lock file creation -- fails if file already exists (TOCTOU-safe)
    fs.writeFileSync(
      LOCK_FILE,
      JSON.stringify({ pid: process.pid, startTime: Date.now() }),
      { flag: 'wx' }
    );
    return true;
  } catch {
    // File already exists -- check if the owning process is still alive
    try {
      const lockData = fs.readFileSync(LOCK_FILE, 'utf-8');
      const { pid, startTime } = JSON.parse(lockData);

      try {
        process.kill(pid, 0); // Signal 0 just checks if process exists
        // Process exists - another instance is running
        log.error(
          `Another server instance is already running (PID: ${pid}, started: ${new Date(startTime).toISOString()})`
        );
        return false;
      } catch {
        // Process doesn't exist - stale lock file, replace it
        log.warn('Removing stale lock file from previous crashed instance');
        fs.unlinkSync(LOCK_FILE);
        fs.writeFileSync(
          LOCK_FILE,
          JSON.stringify({ pid: process.pid, startTime: Date.now() }),
          { flag: 'wx' }
        );
        return true;
      }
    } catch (innerError) {
      log.error('Failed to acquire server lock', innerError);
      return false;
    }
  }
}

/**
 * Release the server lock file on shutdown.
 */
function releaseServerLock(): void {
  try {
    if (fs.existsSync(LOCK_FILE)) {
      const lockData = fs.readFileSync(LOCK_FILE, 'utf-8');
      const { pid } = JSON.parse(lockData);
      // Only remove if it's our lock
      if (pid === process.pid) {
        fs.unlinkSync(LOCK_FILE);
        log.info('Server lock released');
      }
    }
  } catch (error) {
    log.warn('Failed to release server lock', error);
  }
}

const app = express();
const PORT = parseInt(
  process.env.BACKEND_PORT || process.env.PORT || '3001',
  10
);
const HOST = process.env.HOST || '127.0.0.1';

// Ensure the data directory exists before any service or lock file touches it.
// New users cloning the repo won't have it because it's gitignored.
fs.mkdirSync(resolveDataDir(), { recursive: true });

// Initialize file storage
const fileStorage = new FileStorage();

// The built UI, served from the backend's own address so a phone on the
// network can open http://<laptop-ip>:<port> and call the API on the same
// origin; Chrome blocks a plain-HTTP page from calling another port on the
// local network. Mounted before helmet, whose API headers (CSP with
// upgrade-insecure-requests, img-src 'self') would break the page over HTTP,
// and before the API token check, so the page loads to ask for the token.
const webDir = path.join(__dirname, 'web');
if (fs.existsSync(path.join(webDir, 'index.html'))) {
  app.use(
    express.static(webDir, {
      index: 'index.html',
      // Recheck the page on every load so a phone never keeps an old build
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html'))
          res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );
}

// Security middleware
app.use(helmet());

// CORS configuration with strict origin allowlist
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, tests, etc.)
      if (!origin) {
        return callback(null, true);
      }

      // Strict allowlist of permitted origins
      const allowedOrigins = [
        'http://localhost:8080', // Development frontend
        'http://127.0.0.1:8080', // Alternative localhost
        'http://localhost:3000', // Test environment
        'http://127.0.0.1:3000', // Alternative test environment
        // Other frontend URLs, comma-separated (e.g. a LAN address for a phone)
        ...(process.env.FRONTEND_URL ?? '').split(',').map(url => url.trim()),
      ].filter(Boolean); // Remove empty entries

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      // For tests, be more permissive
      if (process.env.NODE_ENV === 'test') {
        return callback(null, true);
      }

      // Log rejected CORS requests for security monitoring
      log.warn(`CORS request rejected from origin: ${origin || 'null'}`);
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // Lets the frontend read download filenames (Pocket List PDF)
    exposedHeaders: ['Content-Disposition'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    optionsSuccessStatus: 200, // Some legacy browsers choke on 204
  })
);

// Body parsing middleware with size limits to prevent memory exhaustion
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// JSON parsing error handler
app.use(
  (
    err: Error,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return sendError(res, 400, 'Invalid JSON format');
    }
    next(err);
  }
);

// Rate limiting for API routes
// Single-user local app with 3s job polling (~300 reqs/15min from poller alone),
// plus sync status, preferences, and navigation requests. Set high to avoid
// blocking legitimate use while still protecting against runaway loops.
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 1500, // 1500 requests per window per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many requests, please try again later',
  },
});
app.use('/api/', apiLimiter);

// API authentication.
//
// Installed only when the server is actually exposed — see authPolicy.ts. It
// sits after CORS and body parsing (so preflight and malformed-JSON handling
// still work) but before every route, so no route can be added later that
// accidentally sits outside the gate.
let authPolicy: AuthPolicy;
try {
  authPolicy = resolveAuthPolicy(HOST);
} catch (error) {
  // Fail closed and legibly: this is the message a user hits when they first
  // try to expose the app on their network, so print it plainly rather than
  // as a stack trace.
  if (error instanceof AuthConfigurationError) {
    // eslint-disable-next-line no-console
    console.error(`\n${error.message}\n`);
    if (process.env.NODE_ENV !== 'test') process.exit(1);
  }
  throw error;
}

if (authPolicy.authRequired && authPolicy.token) {
  app.use(requireApiToken(authPolicy.token));
  log.info(
    `API authentication enabled (${authPolicy.reason}). Clients must send an ` +
      'Authorization: Bearer header.'
  );
}

// HTTP request logging via morgan, piped through the secure logger.
// Uses 'dev' format in development (colored, concise) and 'combined' in production.
// Skips health-check noise.
if (process.env.NODE_ENV !== 'test') {
  const requestLog = createLogger('HTTP');
  app.use(
    morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev', {
      stream: { write: (msg: string) => requestLog.info(msg.trimEnd()) },
      skip: req => req.url === '/health',
    })
  );
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  });
});

// Initialize services
const authService = new AuthService(fileStorage);
const lastfmService = new LastFmService(fileStorage, authService);
const discogsService = new DiscogsService(fileStorage, authService);

// Initialize suggestion-related services
const historyStorage = new ScrobbleHistoryStorage(fileStorage);
// Unresolved Listening History rules are applied whenever the index is read
const unresolvedHistoryService = new UnresolvedHistoryService(
  fileStorage,
  lastfmService
);
historyStorage.setResolutionRulesProvider(() =>
  unresolvedHistoryService.getRules()
);
historyStorage.setExcludedArtistsProvider(() =>
  unresolvedHistoryService.getExcludedArtists()
);
const syncService = new ScrobbleHistorySyncService(
  fileStorage,
  authService,
  historyStorage
);
const mappingService = new MappingService(fileStorage);
const trackMappingService = new TrackMappingService(fileStorage);
const hiddenItemService = new HiddenItemService(fileStorage);
const hiddenReleasesService = new HiddenReleasesService(fileStorage);
const analyticsService = new AnalyticsService(historyStorage, lastfmService);
analyticsService.setMappingService(mappingService);
const suggestionService = new SuggestionService(
  analyticsService,
  historyStorage
);
suggestionService.setMappingService(mappingService);
/** The cached collection; empty when Discogs isn't connected */
const loadOwnedCollection = async () => {
  const username = (await authService.getUserSettings()).discogs.username;
  return username ? getAllCachedCollectionItems(username, fileStorage) : [];
};
const statsService = new StatsService(fileStorage, historyStorage);
statsService.setTrackMappingService(trackMappingService);
statsService.setMappingService(mappingService);
// Lists by artist credit each artist of a split record
statsService.setCollectionLoader(loadOwnedCollection);
// One play identity service for the whole app: every service counts plays
// and finds a record's plays the same way (see AGENTS.md)
const playIdentityService = statsService.getPlayIdentityService();
analyticsService.setPlayIdentityService(playIdentityService);
suggestionService.setPlayIdentityService(playIdentityService);

// Wire up stats cache warming: after each sync StatsService precomputes
// expensive stats and persists them so dashboard reads are instant.
syncService.setStatsWarmer(statsService);
const rankingsService = new RankingsService(historyStorage);
rankingsService.setMappingService(mappingService);
rankingsService.setTrackMappingService(trackMappingService);
rankingsService.setPlayIdentity(playIdentityService, loadOwnedCollection);
const imageService = new ImageService(fileStorage, lastfmService);
imageService.setMappingService(mappingService);
imageService.setPlayIdentityService(playIdentityService);
const wishlistService = new WishlistService(fileStorage, authService);
// Cached vinyl prices and price alerts for wishlist records (rolling
// background refresh; started in startServer outside tests)
const wishlistPriceService = new WishlistPriceService(
  fileStorage,
  wishlistService
);
const wishlistPriorityService = new WishlistPriorityService(
  fileStorage,
  wishlistService
);
const collectionAnalyticsService = new CollectionAnalyticsService(
  fileStorage,
  authService,
  wishlistService
);
const sellerMonitoringService = new SellerMonitoringService(
  fileStorage,
  authService,
  wishlistService
);
const labelMonitoringService = new LabelMonitoringService(
  fileStorage,
  authService,
  wishlistService,
  discogsService
);
const musicBrainzService = new MusicBrainzService();
// Labels for albums you don't own: looked up in the background (MusicBrainz,
// then Discogs), corrected by you, and counted on label pages
const albumLabelService = new AlbumLabelService(
  fileStorage,
  {
    musicbrainz: query => musicBrainzService.findAlbumLabels(query),
    discogs: query => wishlistService.findAlbumLabels(query),
  },
  { keyFor: (artist, album) => statsService.albumLabelKey(artist, album) }
);
statsService.setAlbumLabelService(albumLabelService);
// Genres of plays, for genre-filtered rankings: your records' Discogs genres,
// Last.fm tags for artists you own nothing by (looked up in the background)
// and your corrections
const genreService = new GenreService(fileStorage, {
  playIdentity: playIdentityService,
  loadCollection: loadOwnedCollection,
  lookUpTags: artist => lastfmService.lookUpArtistTags(artist),
  fetchRelease: id => discogsService.getReleaseDetails(id),
});
statsService.setGenreService(genreService);
const releaseTrackingService = new ReleaseTrackingService(
  fileStorage,
  discogsService,
  musicBrainzService,
  wishlistService,
  hiddenReleasesService
);
// Pass the resolved data dir explicitly: BackupService uses raw fs for the
// backups subdirectory, so a relative 'data' would resolve against cwd and
// bypass DATA_DIR entirely.
const backupService = new BackupService(fileStorage, resolveDataDir());
const discardPileService = new DiscardPileService(fileStorage);
const savedCollectionService = new SavedCollectionService(fileStorage);
const crateTableBuilder = new CrateAlbumTableBuilder(
  fileStorage,
  historyStorage,
  mappingService,
  discardPileService
);
crateTableBuilder.setPlayIdentityService(playIdentityService);
const crateService = new CrateService(
  fileStorage,
  crateTableBuilder,
  authService
);
const crateSuggestionService = new CrateSuggestionService(
  fileStorage,
  crateService
);
crateService.setSuggestionHook(crateSuggestionService);
// Smart track playlists; display names come from the artist resolver once
// it's built (see below)
let playlistArtistNames: { getDisplayName(name: string): string } | null = null;
const playlistService = new PlaylistService({
  fileStorage,
  historyStorage,
  playIdentity: playIdentityService,
  loadCollection: loadOwnedCollection,
  discography: new DiscographyService(
    fileStorage,
    musicBrainzService,
    async artist =>
      (await releaseTrackingService.findArtistMapping(artist))?.mbid ?? null
  ),
  // History names are lower case: shown the way other pages show them
  displayArtist: (artistKey, name) =>
    toDisplayName(playlistArtistNames?.getDisplayName(name) ?? name),
});
// Read-only rows for data exports and the Pocket List (Backlog #9)
const exportDataService = new ExportDataService(
  fileStorage,
  wishlistService,
  historyStorage
);
// Records to buy within a budget: the owner's ranking first, then by score
const buyingShortlistService = new BuyingShortlistService({
  getPricedWants: async () =>
    wishlistPriceService.enrichItems(await wishlistService.getWishlistItems()),
  getSettings: () => wishlistService.getSettings(),
  getPriorities: () => wishlistPriorityService.getSnapshot(),
  getWishlistRows: () => exportDataService.getWishlistRows(),
  getPlayCounts: async albums =>
    getAlbumPlayCounts(albums, {
      playIdentity: statsService.getPlayIdentityService(),
      collection: await loadOwnedCollection(),
    }),
});
// Check a Record: one lookup across collection, wants and discard pile
const recordLookupService = new RecordLookupService({
  exportData: exportDataService,
  discardPile: discardPileService,
});
// Record-store filing for the Pocket List: MusicBrainz sort names, Discogs
// master years and the user's overrides; fetched only by its refresh job
const recordStoreFilingService = new RecordStoreFilingService(
  fileStorage,
  exportDataService,
  musicBrainzService,
  wishlistService,
  releaseTrackingService
);
// Offline PDF of the wishlist/collection; Chromium launches on first export
const pocketListService = new PocketListService(
  exportDataService,
  new ChromiumPdfRenderer(),
  { filing: recordStoreFilingService }
);
const durationLookupService = new DurationLookupService(
  fileStorage,
  lastfmService,
  discogsService
);
const genreAnalysisService = new GenreAnalysisService(
  lastfmService,
  historyStorage,
  fileStorage
);
const wrappedService = new WrappedService(
  statsService,
  historyStorage,
  discogsService,
  imageService,
  fileStorage
);
wrappedService.setMappingService(mappingService);
wrappedService.setPlayIdentityService(playIdentityService);

// API routes
app.use(
  '/api/v1/auth',
  createAuthRouter(fileStorage, authService, discogsService, lastfmService)
);
app.use(
  '/api/v1/collection',
  createCollectionRouter(fileStorage, authService, discogsService)
);
app.use(
  '/api/v1/scrobble',
  createScrobbleRouter(
    fileStorage,
    authService,
    lastfmService,
    discogsService,
    syncService,
    mappingService,
    durationLookupService
  )
);
// Artist mapping, suggestions, and stats routes are mounted in startServer() to inject runtime dependencies
app.use(
  '/api/v1/images',
  createImagesRouter(fileStorage, authService, imageService)
);
app.use(
  '/api/v1/wishlist',
  createWishlistRouter(
    fileStorage,
    authService,
    wishlistService,
    sellerMonitoringService,
    wishlistPriceService,
    wishlistPriorityService,
    buyingShortlistService
  )
);
app.use(
  '/api/v1/sellers',
  createSellersRouter(fileStorage, authService, sellerMonitoringService)
);
app.use('/api/v1/labels', createLabelsRouter(labelMonitoringService));
app.use(
  '/api/v1/releases',
  createReleasesRouter(
    authService,
    releaseTrackingService,
    hiddenReleasesService
  )
);
app.use('/api/v1/backup', createBackupRouter(backupService));
app.use(
  '/api/v1/discard-pile',
  createDiscardPileRouter(discardPileService, wishlistService)
);
app.use(
  '/api/v1/memory-scrobble',
  createMemoryScrobbleRouter(
    savedCollectionService,
    durationLookupService,
    historyStorage
  )
);
app.use(
  '/api/v1/crates',
  createCratesRouter(crateService, router =>
    registerCrateSuggestionRoutes(router, crateSuggestionService)
  )
);
app.use('/api/v1/playlists', createPlaylistsRouter(playlistService));
app.use('/api/v1/wrapped', createWrappedRouter(wrappedService));
// Pocket List routes join this router through the extraRoutes callback
app.use(
  '/api/v1/export',
  createExportRouter(exportDataService, router =>
    registerPocketListRoute(router, pocketListService)
  )
);
app.use('/api/v1/filing', createFilingRouter(recordStoreFilingService));
app.use('/api/v1/lookup', createLookupRouter(recordLookupService));
app.use(
  '/api/v1/collection-analytics',
  createCollectionAnalyticsRouter(
    fileStorage,
    authService,
    collectionAnalyticsService
  )
);
app.use('/api/v1/jobs', jobsRouter);

// API info endpoint
app.get('/api/v1', (req, res) => {
  res.json({
    message: 'Discogs to Last.fm Scrobbler API',
    version: '1.0.0',
    endpoints: {
      auth: '/api/v1/auth',
      collection: '/api/v1/collection',
      scrobble: '/api/v1/scrobble',
      suggestions: '/api/v1/suggestions',
      stats: '/api/v1/stats',
      images: '/api/v1/images',
      wishlist: '/api/v1/wishlist',
      sellers: '/api/v1/sellers',
      labels: '/api/v1/labels',
      websites: '/api/v1/websites',
      releases: '/api/v1/releases',
      backup: '/api/v1/backup',
      discardPile: '/api/v1/discard-pile',
      memoryScrobble: '/api/v1/memory-scrobble',
      crates: '/api/v1/crates',
      wrapped: '/api/v1/wrapped',
      export: '/api/v1/export',
      collectionAnalytics: '/api/v1/collection-analytics',
      jobs: '/api/v1/jobs',
      recommendations: '/api/v1/recommendations',
      embeddings: '/api/v1/embeddings',
    },
  });
});

// Error handling and 404 handlers are registered in startServer() after all routes

async function startServer() {
  try {
    // Initialize data directories
    await fileStorage.ensureDataDir();
    log.info('Data directories initialized');

    // Acquire server lock - prevent multiple instances
    if (process.env.NODE_ENV !== 'test') {
      if (!acquireServerLock()) {
        log.error(
          'Cannot start server: another instance is already running. ' +
            'Stop the other instance or delete data/.server.lock if it crashed.'
        );
        process.exit(1);
      }
      log.info(`Server lock acquired (PID: ${process.pid})`);
    }

    // Await migrations before accepting requests to prevent hitting un-migrated schemas
    const migrationService = new MigrationService(fileStorage);
    const cleanupService = new CleanupService(fileStorage);

    const migrationReport = await migrationService.migrateAllOnStartup(
      (file, status) => {
        if (status === 'migrating') {
          log.info(`Migrating data file: ${file}`);
        }
      }
    );
    if (migrationReport.errors.length > 0) {
      log.warn(
        `Migration completed with ${migrationReport.errors.length} errors`
      );
    }

    // Cleanup and backup are best-effort -- don't block server startup
    const cleanupPromise = cleanupService
      .runCleanup()
      .then(cleanupReport => {
        if (cleanupReport && cleanupReport.errors.length > 0) {
          log.warn(
            `Cleanup completed with ${cleanupReport.errors.length} errors`
          );
        }
      })
      .catch(err => {
        log.error('Startup cleanup failed:', err);
      });

    const backupPromise = backupService.checkAndRunAutoBackup().catch(err => {
      log.error('Startup auto-backup check failed:', err);
    });

    // In test environment, await startup tasks to prevent async leaks
    if (process.env.NODE_ENV === 'test') {
      await Promise.allSettled([cleanupPromise, backupPromise]);
    }

    // Build compound artist mapping service (persisted 1-to-N decompositions)
    const compoundMappingService = new CompoundArtistMappingService(
      fileStorage
    );
    statsService.setCompoundArtistMappingService(compoundMappingService);

    // Build artist name resolver from all mapping sources
    const artistNameResolver = new ArtistNameResolver(
      artistMappingService,
      mappingService,
      compoundMappingService
    );

    // Build play counts for display name weighting, register provider
    const playCountMap = await statsService.buildArtistPlayCountMap();
    artistNameResolver.setPlayCountProvider(() =>
      statsService.buildArtistPlayCountMap()
    );
    await artistNameResolver.rebuild(playCountMap);
    playlistArtistNames = artistNameResolver;

    // Linking plays to a record (an album mapping) never changes what it
    // scrobbles as: artist mappings are only made by hand

    // Collaborations are split only when you choose (Settings → Mappings →
    // Compound Artist Mappings lists the ones you could split)

    // A sync can bring new spellings of an artist ("Bobby Bare Jr." for
    // "Bobby Bare, Jr."): rebuild so they count as the same artist
    syncService.on('statusChange', (status: { status: string }) => {
      if (status.status !== 'completed') return;
      artistNameResolver.rebuild().catch(err => {
        log.warn('Artist names not rebuilt after sync', err);
      });
    });

    // Mount artist mapping routes with resolver for rebuild-on-change
    app.use(
      '/api/v1/artist-mappings',
      createArtistMappingRouter(artistNameResolver)
    );

    // Mount compound artist mapping routes
    app.use(
      '/api/v1/compound-artist-mappings',
      createCompoundArtistRouter(
        compoundMappingService,
        mappingService,
        artistNameResolver,
        {
          loadCollection: loadOwnedCollection,
          scrobbleNameOf: credit =>
            artistMappingService.hasMapping(credit)
              ? artistMappingService.getLastfmName(credit)
              : null,
          // Excluded artists are matched through splits and aliases
          onChange: () => historyStorage.invalidateCache(),
        }
      )
    );

    // Mount suggestions routes now that artistNameResolver is available
    app.use(
      '/api/v1/suggestions',
      createSuggestionsRouter(
        fileStorage,
        authService,
        discogsService,
        historyStorage,
        syncService,
        analyticsService,
        suggestionService,
        mappingService,
        trackMappingService,
        hiddenItemService,
        statsService,
        artistNameResolver
      )
    );

    // Settings → Data Quality: fixes go through the mappings above, then
    // artist aliases are rebuilt and cached stats refreshed
    const dataQualityService = new DataQualityService({
      fileStorage,
      judge: createOllamaJudge(fileStorage),
      historyStorage,
      playIdentity: playIdentityService,
      loadCollection: loadOwnedCollection,
      mappingService,
      trackMappingService,
      afterRulesChange: async () => {
        await artistNameResolver.rebuild();
        statsService.clearForgottenFavoritesCache();
        void (async () => {
          try {
            await statsService.invalidateStatsCache();
            await statsService.warmCache();
          } catch (err) {
            log.error('Failed to refresh stats after a data quality fix', err);
          }
        })();
      },
    });
    app.use(
      '/api/v1/data-quality',
      createDataQualityRouter(dataQualityService)
    );

    // Inject resolver into services that support artist name resolution
    statsService.setArtistNameResolver(artistNameResolver);
    historyStorage.setArtistNameResolver(artistNameResolver);
    wrappedService.setArtistNameResolver(artistNameResolver);
    rankingsService.setArtistNameResolver(artistNameResolver);
    analyticsService.setArtistNameResolver(artistNameResolver);
    crateTableBuilder.setArtistNameResolver(artistNameResolver);
    recordLookupService.setArtistNameResolver(artistNameResolver);

    // A backup restore rewrites mapping files; reload everything that keeps
    // them in memory so the restore takes effect without a restart
    backupService.setAfterImport(async () => {
      mappingService.clearCache();
      trackMappingService.clearCache();
      compoundMappingService.clearCache();
      artistMappingService.reload();
      // Restored wishlist price alerts
      wishlistPriceService.reload();
      // Restored crates, discard pile and history rules all feed crates
      await crateService.reload();
      await crateSuggestionService.reload();
      await playlistService.reload();
      discardPileService.clearCache();
      // Restored album label overrides
      albumLabelService.clearCache();
      // Restored genres you set
      genreService.clearCache();
      crateService.invalidate();
      // Restored unresolved-history rules change the derived index
      historyStorage.invalidateCache();
      await artistNameResolver.rebuild();
      await statsService.invalidateStatsCache();
    });

    // Create merge service for detecting and merging split history index entries
    const historyIndexMergeService = new HistoryIndexMergeService(
      artistNameResolver,
      fileStorage
    );

    // Log split entry warnings at startup
    const splitEntries = await historyIndexMergeService.findSplitEntries();
    if (splitEntries.length > 0) {
      log.warn(
        `Found ${splitEntries.length} split history index entries that can be merged via /api/v1/stats/merge-split-entries`
      );
    }

    // Owned releases' tracklists for album suggestions. Release files only
    // change on a refresh, so tracklists are kept; the collection list is
    // re-read after 5 minutes.
    const releaseTracklists = new Map<number, string[] | null>();
    let collectionItems: { at: number; items: CollectionItem[] } | null = null;
    // A record's details were fetched again: drop what was read from the old
    let refreshes = 0;
    discogsService.onReleaseRefreshed(id => {
      refreshes++;
      releaseTracklists.delete(id);
      playlistService.forgetTracklist(id);
      genreService.forgetRelease(id);
      crateService.invalidate();
    });
    const ownedReleaseTracks = async (isArtist: (name: string) => boolean) => {
      const username = (await authService.getUserSettings()).discogs.username;
      if (!username) return [];
      if (!collectionItems || Date.now() - collectionItems.at > 5 * 60 * 1000) {
        collectionItems = {
          at: Date.now(),
          items: await getAllCachedCollectionItems(username, fileStorage),
        };
      }
      const releases: Array<{ title: string; tracks: string[] }> = [];
      const seen = new Set<number>();
      for (const item of collectionItems.items) {
        const id = item.release.id;
        if (
          seen.has(id) ||
          !isArtist(stripDiscogsSuffix(item.release.artist))
        ) {
          continue;
        }
        seen.add(id);
        let tracks = releaseTracklists.get(id);
        if (tracks === undefined) {
          const before = refreshes;
          const details = await fileStorage.readJSON<{ tracklist?: Track[] }>(
            `collections/release-${id}.json`
          );
          // Tracks and the parts of tracks that have them
          const titles = tracklistMatchTitles(details?.tracklist).map(
            t => t.title
          );
          tracks = titles.length > 0 ? titles : null;
          // Not kept when a refresh came in during the read
          if (before === refreshes) releaseTracklists.set(id, tracks);
        }
        if (tracks) releases.push({ title: item.release.title, tracks });
      }
      return releases;
    };

    // Unresolved Listening History (mounted before the stats router)
    app.use(
      '/api/v1/stats/unresolved-history',
      createUnresolvedHistoryRouter(
        unresolvedHistoryService,
        historyStorage,
        {
          // Resolution and exclusion rules change album plays without
          // touching the index file, so crates can't see them by mtime
          invalidateStatsCache: async () => {
            crateService.invalidate();
            await statsService.invalidateStatsCache();
          },
          warmCache: () => statsService.warmCache(),
          clearForgottenFavoritesCache: () =>
            statsService.clearForgottenFavoritesCache(),
        },
        () => artist => artistNameResolver.getDisplayName(artist),
        {
          getSameArtist: () => (a, b) => artistNameResolver.areSameArtist(a, b),
          fetchDiscogsAlbum: (kind, id) =>
            wishlistService.getDiscogsAlbum(kind, id),
          ownedReleases: isArtist => ownedReleaseTracks(isArtist),
        }
      )
    );

    // Albums whose label is looked up in the background (see albumLabelService)
    let labelCandidates: { at: number; items: AlbumLabelCandidate[] } | null =
      null;
    const getLabelCandidates = async (): Promise<AlbumLabelCandidate[]> => {
      if (labelCandidates && Date.now() - labelCandidates.at < 5 * 60 * 1000) {
        return labelCandidates.items;
      }
      const username = (await authService.getUserSettings()).discogs.username;
      const collection = username
        ? await getAllCachedCollectionItems(username, fileStorage)
        : [];
      labelCandidates = {
        at: Date.now(),
        items: await statsService.getAlbumLabelCandidates(collection, 3),
      };
      return labelCandidates.items;
    };
    app.use(
      '/api/v1/album-labels',
      createAlbumLabelsRouter(albumLabelService, getLabelCandidates)
    );
    // 20 albums a minute, starting two minutes after startup
    albumLabelService.start(getLabelCandidates, {
      initialDelayMs: 2 * 60 * 1000,
      intervalMs: 60 * 1000,
      batchSize: 20,
    });

    app.use('/api/v1/genres', createGenresRouter(genreService));
    // Up to 40 artists a minute (lastfmService allows one request a second),
    // starting a minute after startup
    genreService.start(() => statsService.getGenreLookupCandidates(), {
      initialDelayMs: 60 * 1000,
      intervalMs: 60 * 1000,
      batchSize: 40,
    });

    // Mount stats routes now that historyIndexMergeService is available
    app.use(
      '/api/v1/stats',
      createStatsRouter(
        fileStorage,
        authService,
        statsService,
        historyStorage,
        wishlistService,
        sellerMonitoringService,
        analyticsService,
        rankingsService,
        mappingService,
        historyIndexMergeService,
        imageService,
        genreAnalysisService,
        hiddenItemService
      )
    );

    // Instantiate embedding & recommendation services
    const embeddingStorageService = new EmbeddingStorageService(fileStorage);
    const tagEnricherService = new TagEnricherService(
      lastfmService,
      embeddingStorageService
    );
    const artistSimilarityStorageService = new ArtistSimilarityStorageService(
      fileStorage
    );
    const artistSimilarityEnricherService = new ArtistSimilarityEnricherService(
      lastfmService,
      artistSimilarityStorageService
    );
    const discogsGenreEnricherService = new DiscogsGenreEnricherService(
      discogsService
    );
    const musicBrainzGenreEnricherService = new MusicBrainzGenreEnricherService(
      musicBrainzService,
      releaseTrackingService,
      fileStorage
    );
    const profileBuilderService = new ProfileBuilderService(
      tagEnricherService,
      artistSimilarityEnricherService,
      mappingService,
      musicBrainzGenreEnricherService
    );
    const ollamaService = new OllamaService();
    const websiteMonitoringService = new WebsiteMonitoringService(
      fileStorage,
      ollamaService,
      wishlistService
    );
    websiteMonitoringService.setHistoryStorage(historyStorage);
    const ollamaEmbedderService = new OllamaEmbedderService(ollamaService);
    const listeningSessionStorageService = new ListeningSessionStorageService(
      fileStorage
    );
    const sessionEmbedderService = new SessionEmbedderService(
      ollamaEmbedderService,
      listeningSessionStorageService
    );
    const collectionIndexerService = new CollectionIndexerService(
      ollamaEmbedderService,
      embeddingStorageService
    );
    const recommendationLogService = new RecommendationLogService(fileStorage);
    const scoringEngineService = new ScoringEngineService(
      artistSimilarityStorageService,
      recommendationLogService
    );
    const recommendationService = new RecommendationService(
      embeddingStorageService,
      scoringEngineService,
      sessionEmbedderService,
      profileBuilderService,
      collectionIndexerService,
      recommendationLogService,
      fileStorage,
      artistSimilarityStorageService,
      historyStorage
    );

    // Mount embedding & recommendation routes
    app.use(
      '/api/v1/embeddings',
      createEmbeddingsRouter(
        collectionIndexerService,
        embeddingStorageService,
        profileBuilderService,
        discogsService,
        authService,
        fileStorage,
        discogsGenreEnricherService,
        musicBrainzGenreEnricherService
      )
    );
    app.use(
      '/api/v1/recommendations',
      createRecommendationsRouter(
        recommendationService,
        lastfmService,
        authService,
        fileStorage
      )
    );
    app.use(
      '/api/v1/websites',
      createWebsitesRouter(websiteMonitoringService, ollamaService)
    );

    // Error handling middleware (registered after all routes including stats)
    app.use(
      (
        err: Error,
        req: express.Request,
        res: express.Response,
        _next: express.NextFunction
      ) => {
        log.error('Request error', { message: err.message, path: req.path });
        sendError(
          res,
          500,
          process.env.NODE_ENV === 'production'
            ? 'Internal server error'
            : err.message
        );
      }
    );

    // 404 handler
    app.use((_req: express.Request, res: express.Response) => {
      sendError(res, 404, 'Route not found');
    });

    // Only start server if not in test environment
    if (process.env.NODE_ENV !== 'test') {
      const server = app.listen(PORT, HOST, () => {
        log.info(`Server running on ${HOST}:${PORT}`);
        log.info(`Health check: http://${HOST}:${PORT}/health`);
        log.info(`Server bound to: ${HOST}:${PORT} (localhost only)`);
        if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
          log.warn(
            `Server bound to ${HOST} - ensure this is intentional for security`
          );
        }
      });

      server.on('error', error => {
        log.error('Server error', error);
      });

      // Rolling wishlist price refresh (a few pressings every 5 minutes)
      wishlistPriceService.start();

      // Periodic auto-backup check every 6 hours (in addition to startup check)
      // This ensures backups happen even during long-running sessions
      const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
      setInterval(() => {
        backupService.checkAndRunAutoBackup().catch(err => {
          log.warn('Periodic auto-backup check failed:', err);
        });
      }, SIX_HOURS_MS);
    }
  } catch (error) {
    log.error('Failed to start server', error);
    releaseServerLock();
    process.exit(1);
  }
}

// Graceful shutdown handlers
process.on('SIGINT', () => {
  log.info('Received SIGINT, shutting down gracefully...');
  releaseServerLock();
  process.exit(0);
});

process.on('SIGTERM', () => {
  log.info('Received SIGTERM, shutting down gracefully...');
  releaseServerLock();
  process.exit(0);
});

process.on('exit', () => {
  releaseServerLock();
});

// Initialize the server
// Store the startup promise so tests can await full initialization
// (prevents fire-and-forget cleanup/backup from leaking across test boundaries)
export const serverStartup = startServer();

export default app;
