import express, { Request, Response } from 'express';

import { WishlistPriorityChange } from '../../shared/types';
import { AuthService } from '../services/authService';
import {
  BuyingShortlistService,
  MAX_SHORTLIST_COUNT,
  MIN_SHORTLIST_COUNT,
} from '../services/buyingShortlistService';
import { jobStatusService } from '../services/jobStatusService';
import { MonitoredMoveError } from '../services/monitoredMoveError';
import { SellerMonitoringService } from '../services/sellerMonitoringService';
import {
  WishlistPriceAlertError,
  WishlistPriceService,
} from '../services/wishlistPriceService';
import {
  WishlistPriorityError,
  WishlistPriorityService,
} from '../services/wishlistPriorityService';
import { WishlistService } from '../services/wishlistService';
import { FileStorage } from '../utils/fileStorage';
import { createLogger } from '../utils/logger';

/**
 * Create wishlist routes with dependency injection
 *
 * IMPORTANT: Route ordering matters in Express!
 * Static routes must be defined BEFORE parameterized routes.
 * Otherwise, requests like GET /settings would match /:masterId/versions
 */
export default function createWishlistRouter(
  _fileStorage: FileStorage,
  authService: AuthService,
  wishlistService: WishlistService,
  sellerMonitoringService?: SellerMonitoringService,
  wishlistPriceService?: WishlistPriceService,
  wishlistPriorityService?: WishlistPriorityService,
  buyingShortlistService?: BuyingShortlistService
) {
  const router = express.Router();
  const logger = createLogger('WishlistRoutes');

  // ============================================
  // Static Routes (must come before parameterized routes)
  // ============================================

  // ---- Wishlist Items ----

  /**
   * GET /api/v1/wishlist
   * Get all wishlist items
   */
  router.get('/', async (_req: Request, res: Response) => {
    try {
      const stored = await wishlistService.getWishlistItems();
      // Add cached vinyl prices and price alerts
      const items = wishlistPriceService
        ? await wishlistPriceService.enrichItems(stored)
        : stored;

      res.json({
        success: true,
        data: items,
        total: items.length,
      });
    } catch (error) {
      logger.error('Error getting wishlist items', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // ---- Price Alerts ----
  // Registered before the /:masterId/... and /:releaseId/... routes below.

  /** Positive integer master ID from a route param, or null */
  const parseMasterId = (value: string): number | null => {
    if (!/^\d+$/.test(value)) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  };

  const priceServiceUnavailable = (res: Response) =>
    res.status(503).json({
      success: false,
      error: 'Wishlist price alerts are not available',
    });

  /**
   * GET /api/v1/wishlist/price-alerts/status
   * Progress of the background price refresh and alert counts
   */
  router.get('/price-alerts/status', async (_req: Request, res: Response) => {
    if (!wishlistPriceService) return priceServiceUnavailable(res);
    try {
      const status = await wishlistPriceService.getStatus();
      res.json({ success: true, data: status });
    } catch (error) {
      logger.error('Error getting price refresh status', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * PUT /api/v1/wishlist/price-alerts/:masterId
   * Body: { maxPrice: number } (in the wishlist currency)
   * Returns the wishlist item with its updated alert
   */
  router.put('/price-alerts/:masterId', async (req: Request, res: Response) => {
    if (!wishlistPriceService) return priceServiceUnavailable(res);
    const masterId = parseMasterId(req.params.masterId);
    if (masterId === null) {
      return res
        .status(400)
        .json({ success: false, error: 'Invalid master ID' });
    }
    const maxPrice = (req.body as { maxPrice?: unknown } | undefined)?.maxPrice;
    if (
      typeof maxPrice !== 'number' ||
      !Number.isFinite(maxPrice) ||
      maxPrice <= 0
    ) {
      return res.status(400).json({
        success: false,
        error: 'maxPrice must be a positive number',
      });
    }
    try {
      const item = await wishlistPriceService.setAlert(masterId, maxPrice);
      res.json({ success: true, data: item });
    } catch (error) {
      if (error instanceof WishlistPriceAlertError) {
        return res
          .status(error.code === 'not_found' ? 404 : 400)
          .json({ success: false, error: error.message });
      }
      logger.error('Error setting price alert', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * DELETE /api/v1/wishlist/price-alerts/:masterId
   * Remove a record's price alert (succeeds if there was none)
   */
  router.delete(
    '/price-alerts/:masterId',
    async (req: Request, res: Response) => {
      if (!wishlistPriceService) return priceServiceUnavailable(res);
      const masterId = parseMasterId(req.params.masterId);
      if (masterId === null) {
        return res
          .status(400)
          .json({ success: false, error: 'Invalid master ID' });
      }
      try {
        await wishlistPriceService.removeAlert(masterId);
        res.json({ success: true });
      } catch (error) {
        logger.error('Error removing price alert', error);
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  );

  // ---- Priorities ----

  const priorityServiceUnavailable = (res: Response) =>
    res.status(503).json({
      success: false,
      error: 'Wishlist priorities are not available',
    });

  const sendPriorityError = (res: Response, error: unknown) => {
    if (error instanceof WishlistPriorityError) {
      return res
        .status(error.code === 'not_found' ? 404 : 503)
        .json({ success: false, error: error.message });
    }
    logger.error('Error with wishlist priorities', error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  };

  /** A valid change from a request body, or null */
  const parsePriorityChange = (
    body: unknown
  ): WishlistPriorityChange | null => {
    const { action, key, position } = (body ?? {}) as Record<string, unknown>;
    if (typeof key !== 'string' || !key) return null;
    if (action === 'unrank') return { action, key };
    if (
      action === 'move' &&
      typeof position === 'number' &&
      Number.isSafeInteger(position) &&
      position >= 1
    ) {
      return { action, key, position };
    }
    return null;
  };

  /**
   * GET /api/v1/wishlist/priorities
   * Ranked records in order, and the records not ranked yet
   */
  router.get('/priorities', async (_req: Request, res: Response) => {
    if (!wishlistPriorityService) return priorityServiceUnavailable(res);
    try {
      const snapshot = await wishlistPriorityService.getSnapshot();
      res.json({ success: true, data: snapshot });
    } catch (error) {
      sendPriorityError(res, error);
    }
  });

  /**
   * PATCH /api/v1/wishlist/priorities
   * Body: { action: 'move', key, position } | { action: 'unrank', key }
   * Returns the updated ranked and unranked records
   */
  router.patch('/priorities', async (req: Request, res: Response) => {
    if (!wishlistPriorityService) return priorityServiceUnavailable(res);
    const change = parsePriorityChange(req.body);
    if (!change) {
      return res.status(400).json({
        success: false,
        error:
          "Expected { action: 'move', key, position } or { action: 'unrank', key }",
      });
    }
    try {
      const snapshot = await wishlistPriorityService.applyChange(change);
      res.json({ success: true, data: snapshot });
    } catch (error) {
      sendPriorityError(res, error);
    }
  });

  // ---- Buying Shortlist ----

  /**
   * GET /api/v1/wishlist/shortlist?budget=100&count=5
   * Records to buy within a budget: the owner's ranking first, then by score
   */
  router.get('/shortlist', async (req: Request, res: Response) => {
    if (!buyingShortlistService) {
      return res.status(503).json({
        success: false,
        error: 'The buying shortlist is not available',
      });
    }
    const budget = Number(req.query.budget);
    if (
      typeof req.query.budget !== 'string' ||
      !(budget > 0) ||
      !isFinite(budget)
    ) {
      return res.status(400).json({
        success: false,
        error: 'budget must be a positive number',
      });
    }
    const count =
      req.query.count === undefined ? undefined : Number(req.query.count);
    if (
      count !== undefined &&
      (!Number.isInteger(count) ||
        count < MIN_SHORTLIST_COUNT ||
        count > MAX_SHORTLIST_COUNT)
    ) {
      return res.status(400).json({
        success: false,
        error: `count must be from ${MIN_SHORTLIST_COUNT} to ${MAX_SHORTLIST_COUNT}`,
      });
    }
    try {
      const shortlist = await buyingShortlistService.getShortlist({
        budget,
        count,
      });
      res.json({ success: true, data: shortlist });
    } catch (error) {
      sendPriorityError(res, error);
    }
  });

  // ---- Sync Operations ----

  /**
   * GET /api/v1/wishlist/sync
   * Get sync status
   */
  router.get('/sync', async (_req: Request, res: Response) => {
    try {
      const status = await wishlistService.getSyncStatus();

      res.json({
        success: true,
        data: status,
      });
    } catch (error) {
      logger.error('Error getting sync status', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/sync
   * Trigger wishlist sync
   * Body: { forceRefresh?: boolean } - If true, re-check vinyl status for all items
   *
   * Note: The sync operation runs synchronously and returns after completion.
   * For large wishlists, this may take several minutes due to rate limiting.
   * After sync, updates the seller monitoring release cache for any new masters.
   */
  router.post('/sync', async (req: Request, res: Response) => {
    try {
      const settings = await authService.getUserSettings();
      const username = settings.discogs.username;
      const { forceRefresh } = req.body;

      if (!username) {
        return res.status(401).json({
          success: false,
          error: 'Discogs authentication required',
        });
      }

      // Capture existing master IDs before sync
      const existingItems = await wishlistService.getWishlistItems();
      const existingMasterIds = new Set(
        existingItems
          .map(item => item.masterId)
          .filter((id): id is number => !!id)
      );

      // Run the sync
      const status = await wishlistService.syncWishlist(
        username,
        forceRefresh === true
      );

      // After sync, check for new master IDs and update the release cache
      let cacheUpdateResult:
        | { mastersProcessed: number; releasesAdded: number }
        | undefined;
      if (sellerMonitoringService) {
        const updatedItems = await wishlistService.getWishlistItems();
        const newMasterIds = updatedItems
          .map(item => item.masterId)
          .filter((id): id is number => !!id && !existingMasterIds.has(id));

        if (newMasterIds.length > 0) {
          logger.info(
            `Found ${newMasterIds.length} new master IDs after wishlist sync, updating release cache...`
          );
          cacheUpdateResult =
            await sellerMonitoringService.updateCacheForMasters(newMasterIds);
        }

        // Then look for newly wanted albums in the stores' saved
        // inventories (in the background: each find is confirmed with
        // Discogs)
        const sellers = sellerMonitoringService;
        void sellers
          .checkSavedInventories()
          .catch(error =>
            logger.warn('Checking saved store inventories failed', error)
          );
      }

      res.json({
        success: true,
        message: forceRefresh
          ? 'Full wishlist refresh completed'
          : 'Wishlist sync completed',
        data: status,
        cacheUpdate: cacheUpdateResult,
      });
    } catch (error) {
      logger.error('Error during wishlist sync', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // ---- Settings ----

  /**
   * GET /api/v1/wishlist/settings
   * Get wishlist settings
   */
  router.get('/settings', async (_req: Request, res: Response) => {
    try {
      const settings = await wishlistService.getSettings();

      res.json({
        success: true,
        data: settings,
      });
    } catch (error) {
      logger.error('Error getting wishlist settings', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/settings
   * Save wishlist settings
   */
  router.post('/settings', async (req: Request, res: Response) => {
    try {
      const {
        priceThreshold,
        currency,
        autoSyncInterval,
        notifyOnVinylAvailable,
        newReleaseTracking,
      } = req.body;

      const settings = await wishlistService.saveSettings({
        priceThreshold,
        currency,
        autoSyncInterval,
        notifyOnVinylAvailable,
        newReleaseTracking,
      });

      res.json({
        success: true,
        data: settings,
      });
    } catch (error) {
      logger.error('Error saving wishlist settings', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // ---- Local Want List Vinyl Check ----

  /**
   * POST /api/v1/wishlist/local-want/check-vinyl
   * Check local want list for newly available vinyl
   */
  router.post(
    '/local-want/check-vinyl',
    async (_req: Request, res: Response) => {
      try {
        const newlyAvailable =
          await wishlistService.checkLocalWantListForVinyl();

        res.json({
          success: true,
          data: newlyAvailable,
          newlyAvailableCount: newlyAvailable.length,
        });
      } catch (error) {
        logger.error('Error checking local want list for vinyl', error);
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  );

  // ---- Discogs Wantlist Management ----

  /**
   * GET /api/v1/wishlist/search
   * Search Discogs for releases to add to wantlist
   */
  router.get('/search', async (req: Request, res: Response) => {
    try {
      const { artist, album } = req.query;

      if (!artist || !album) {
        return res.status(400).json({
          success: false,
          error: 'artist and album query parameters are required',
        });
      }

      const results = await wishlistService.searchForRelease(
        artist as string,
        album as string
      );

      res.json({
        success: true,
        data: results,
        total: results.length,
      });
    } catch (error) {
      logger.error('Error searching Discogs', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/add
   * Add a release to the user's Discogs wantlist
   */
  router.post('/add', async (req: Request, res: Response) => {
    try {
      const { releaseId, notes, rating } = req.body;

      if (!releaseId) {
        return res.status(400).json({
          success: false,
          error: 'releaseId is required',
        });
      }

      await wishlistService.addToDiscogsWantlist(releaseId, notes, rating);

      res.json({
        success: true,
        message: 'Added to Discogs wantlist',
      });
    } catch (error) {
      logger.error('Error adding to wantlist', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // ---- Local Want List (Discovery tracking) ----

  /**
   * GET /api/v1/wishlist/local
   * Get the local want list (albums from Discovery page)
   */
  router.get('/local', async (_req: Request, res: Response) => {
    try {
      const items = await wishlistService.getMonitoredAlbums();

      res.json({
        success: true,
        data: items,
        total: items.length,
      });
    } catch (error) {
      logger.error('Error getting local want list', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/local
   * Add an album to the local want list
   */
  router.post('/local', async (req: Request, res: Response) => {
    try {
      const { artist, album, playCount, lastPlayed } = req.body;

      if (!artist || !album) {
        return res.status(400).json({
          success: false,
          error: 'artist and album are required',
        });
      }

      const item = await wishlistService.addToLocalWantList({
        artist,
        album,
        playCount: playCount || 0,
        lastPlayed: lastPlayed || Date.now(),
      });

      res.json({
        success: true,
        message: 'Added to local want list',
        data: item,
      });
    } catch (error) {
      logger.error('Error adding to local want list', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/local/check
   * Check local want list items for vinyl availability
   */
  router.post('/local/check', async (_req: Request, res: Response) => {
    try {
      const newlyAvailable = await wishlistService.checkLocalWantListForVinyl();

      res.json({
        success: true,
        data: newlyAvailable,
        newlyAvailableCount: newlyAvailable.length,
      });
    } catch (error) {
      logger.error('Error checking local want list', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // ============================================
  // Routes with Specific Path Prefixes + Params
  // (Must come before generic parameterized routes)
  // ============================================

  /**
   * DELETE /api/v1/wishlist/remove/:releaseId
   * Remove a release from the user's Discogs wantlist
   */
  router.delete('/remove/:releaseId', async (req: Request, res: Response) => {
    try {
      const releaseId = parseInt(req.params.releaseId, 10);

      if (isNaN(releaseId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid release ID',
        });
      }

      await wishlistService.removeFromDiscogsWantlist(releaseId);

      res.json({
        success: true,
        message: 'Removed from Discogs wantlist',
      });
    } catch (error) {
      logger.error('Error removing from wantlist', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/local/:id/move-to-discogs
   * Add a Monitoring album's newest vinyl pressing to the Discogs wishlist
   * (unless it's already there) and stop monitoring it
   */
  router.post(
    '/local/:id/move-to-discogs',
    async (req: Request, res: Response) => {
      try {
        const result = await wishlistService.moveMonitoredToDiscogs(
          req.params.id
        );
        res.json({ success: true, data: result });
      } catch (error) {
        if (error instanceof MonitoredMoveError) {
          return res.status(error.reason === 'not_monitored' ? 404 : 409).json({
            success: false,
            error: error.message,
          });
        }
        logger.error('Error moving a monitored album to Discogs', error);
        res.status(502).json({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  );

  /**
   * POST /api/v1/wishlist/vinyl-arrivals/check
   * The first vinyl of Monitoring albums not yet shown in the notification
   * bell, after catching up on vinyl found some other way (so a POST)
   */
  router.post('/vinyl-arrivals/check', async (_req: Request, res: Response) => {
    try {
      const arrivals = await wishlistService.checkVinylArrivals();
      res.json({ success: true, data: arrivals });
    } catch (error) {
      logger.error('Error checking vinyl arrivals', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/vinyl-arrivals/seen
   * The bell shows these now; don't hand them over again
   * Body: { ids: string[] }
   */
  router.post('/vinyl-arrivals/seen', async (req: Request, res: Response) => {
    const { ids } = req.body ?? {};
    if (
      !Array.isArray(ids) ||
      !ids.every((id: unknown) => typeof id === 'string')
    ) {
      return res.status(400).json({
        success: false,
        error: 'ids must be a list of alert ids',
      });
    }
    try {
      await wishlistService.markNewReleasesAsNotified(ids);
      res.json({ success: true });
    } catch (error) {
      logger.error('Error marking vinyl arrivals seen', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * DELETE /api/v1/wishlist/local/:id
   * Remove an album from the local want list
   */
  router.delete('/local/:id', async (req: Request, res: Response) => {
    try {
      const { id } = req.params;

      const removed = await wishlistService.removeFromLocalWantList(id);

      if (!removed) {
        return res.status(404).json({
          success: false,
          error: 'Item not found in local want list',
        });
      }

      res.json({
        success: true,
        message: 'Removed from local want list',
      });
    } catch (error) {
      logger.error('Error removing from local want list', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // ============================================
  // Feature 5.5: New Release Tracking Routes
  // ============================================

  /**
   * GET /api/v1/wishlist/new-releases
   * Get detected new releases
   * Query params:
   *   - source: 'wishlist' | 'local_want' (optional)
   *   - days: number (filter by detectedAt, e.g., 7, 30, 90)
   *   - showDismissed: 'true' to include dismissed items
   */
  router.get('/new-releases', async (req: Request, res: Response) => {
    try {
      const store = await wishlistService.getNewReleases();
      const { source, days, showDismissed } = req.query;

      let releases = store.releases;

      // Filter out dismissed unless explicitly requested
      if (showDismissed !== 'true') {
        releases = releases.filter(r => !r.dismissed);
      }

      // Filter by source
      if (source && typeof source === 'string') {
        releases = releases.filter(r => r.source === source);
      }

      // Filter by time (detectedAt)
      if (days && typeof days === 'string') {
        const cutoff = Date.now() - parseInt(days, 10) * 24 * 60 * 60 * 1000;
        releases = releases.filter(r => r.detectedAt >= cutoff);
      }

      // The first vinyl of a Monitoring album first, then newest first
      releases.sort(
        (a, b) =>
          Number(!!b.firstVinyl && !b.dismissed) -
            Number(!!a.firstVinyl && !a.dismissed) ||
          b.detectedAt - a.detectedAt
      );

      res.json({
        success: true,
        data: {
          lastCheck: store.lastCheck,
          releases,
          count: releases.length,
        },
      });
    } catch (error) {
      logger.error('Error getting new releases', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * GET /api/v1/wishlist/pressings/summary
   * What the Discogs pressings catalogue holds (tracked records, seller lookups)
   */
  router.get('/pressings/summary', async (_req: Request, res: Response) => {
    try {
      const summary = await wishlistService.getPressingsSummary();
      res.json({ success: true, data: summary });
    } catch (error) {
      logger.error('Error getting pressings summary', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * GET /api/v1/wishlist/new-releases/status
   * Get new release check sync status
   */
  router.get('/new-releases/status', async (_req: Request, res: Response) => {
    try {
      const status = await wishlistService.getNewReleaseSyncStatus();
      res.json({ success: true, data: status });
    } catch (error) {
      logger.error('Error getting new release sync status', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * POST /api/v1/wishlist/new-releases/check
   * Trigger check for new releases
   * Returns immediately, check runs in background
   */
  router.post('/new-releases/check', async (req: Request, res: Response) => {
    try {
      // Return immediately
      res.json({ success: true, data: { message: 'Check started' } });

      // Run check asynchronously
      const jobId = jobStatusService.startJob(
        'new-release-check',
        'Checking for new releases...'
      );
      // everyRecord: fetch every tracked record now, even ones checked this
      // week; otherwise the next batch of records due a check
      const everyRecord = req.body?.everyRecord === true;
      wishlistService
        .checkForNewReleases(true, everyRecord ? { everyRecord } : undefined)
        .then(() =>
          jobStatusService.completeJob(jobId, 'New release check complete')
        )
        .catch(error => {
          logger.error('Background new release check failed', error);
          jobStatusService.failJob(jobId, 'New release check failed');
        });
    } catch (error) {
      logger.error('Error starting new release check', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * PATCH /api/v1/wishlist/new-releases/:id/dismiss
   * Dismiss a new release alert
   */
  router.patch(
    '/new-releases/:id/dismiss',
    async (req: Request, res: Response) => {
      try {
        await wishlistService.dismissNewRelease(req.params.id);
        res.json({ success: true });
      } catch (error) {
        logger.error('Error dismissing new release', error);
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  );

  /**
   * POST /api/v1/wishlist/new-releases/dismiss-bulk
   * Dismiss multiple new release alerts at once
   * Body: { ids: string[] } - Array of release IDs to dismiss
   */
  router.post(
    '/new-releases/dismiss-bulk',
    async (req: Request, res: Response) => {
      try {
        const { ids } = req.body || {};

        if (!ids || !Array.isArray(ids)) {
          return res.status(400).json({
            success: false,
            error: 'ids array is required',
          });
        }

        const dismissed = await wishlistService.dismissNewReleasesBulk(ids);
        res.json({ success: true, data: { dismissed } });
      } catch (error) {
        logger.error('Error bulk dismissing new releases', error);
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  );

  /**
   * POST /api/v1/wishlist/new-releases/dismiss-all
   * Dismiss all non-dismissed new releases
   */
  router.post(
    '/new-releases/dismiss-all',
    async (req: Request, res: Response) => {
      try {
        const dismissed = await wishlistService.dismissAllNewReleases();
        res.json({ success: true, data: { dismissed } });
      } catch (error) {
        logger.error('Error dismissing all new releases', error);
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  );

  /**
   * POST /api/v1/wishlist/new-releases/cleanup
   * Clean up old dismissed items
   * Body: { maxAgeDays?: number } - Default 90
   */
  router.post('/new-releases/cleanup', async (req: Request, res: Response) => {
    try {
      const { maxAgeDays = 90 } = req.body || {};
      const removed =
        await wishlistService.cleanupDismissedReleases(maxAgeDays);
      res.json({ success: true, data: { removed } });
    } catch (error) {
      logger.error('Error cleaning up dismissed releases', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // ============================================
  // Generic Parameterized Routes (must be last!)
  // These would otherwise match static paths like /settings
  // ============================================

  /**
   * GET /api/v1/wishlist/:masterId/versions
   * Get all versions for a master release
   */
  router.get('/:masterId/versions', async (req: Request, res: Response) => {
    try {
      const masterId = parseInt(req.params.masterId, 10);

      if (isNaN(masterId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid master ID',
        });
      }

      const versions = await wishlistService.getMasterVersions(masterId);

      res.json({
        success: true,
        data: versions,
        total: versions.length,
        vinylCount: versions.filter(v => v.hasVinyl).length,
      });
    } catch (error) {
      logger.error('Error getting master versions', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * GET /api/v1/wishlist/:releaseId/marketplace
   * Get marketplace stats for a release
   */
  router.get('/:releaseId/marketplace', async (req: Request, res: Response) => {
    try {
      const releaseId = parseInt(req.params.releaseId, 10);

      if (isNaN(releaseId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid release ID',
        });
      }

      const stats = await wishlistService.getMarketplaceStats(releaseId);

      if (!stats) {
        return res.status(404).json({
          success: false,
          error: 'Marketplace stats not available',
        });
      }

      res.json({
        success: true,
        data: stats,
      });
    } catch (error) {
      logger.error('Error getting marketplace stats', error);
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  return router;
}
