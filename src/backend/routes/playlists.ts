import express, { Request, Response } from 'express';

import {
  PlaylistError,
  PlaylistService,
} from '../services/playlists/playlistService';
import { createLogger } from '../utils/logger';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Smart track playlists (.plan/track-playlists-plan.md)
 *
 * Static routes (/preview) come before /:id.
 */
export default function createPlaylistsRouter(service: PlaylistService) {
  const router = express.Router();
  const logger = createLogger('PlaylistsRoutes');

  const handleError = (res: Response, error: unknown, action: string) => {
    if (error instanceof PlaylistError) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        ...(error.details && { details: error.details }),
      });
    }
    logger.error(`Error ${action}`, error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  };

  const validId = (req: Request, res: Response): string | null => {
    if (!UUID_PATTERN.test(req.params.id)) {
      res.status(400).json({ success: false, error: 'Invalid playlist id' });
      return null;
    }
    return req.params.id;
  };

  const inputOf = (body: Record<string, unknown> | undefined) => {
    const { name, description, source, rules, sort, excluded } = body ?? {};
    return { name, description, source, rules, sort, excluded } as never;
  };

  /** GET /api/v1/playlists: every playlist with its song count */
  router.get('/', async (_req, res) => {
    try {
      res.json({ success: true, data: await service.summaries() });
    } catch (error) {
      handleError(res, error, 'listing playlists');
    }
  });

  /** POST /api/v1/playlists */
  router.post('/', async (req, res) => {
    try {
      const playlist = await service.create(inputOf(req.body));
      res.status(201).json({ success: true, data: playlist });
    } catch (error) {
      handleError(res, error, 'creating playlist');
    }
  });

  /** POST /api/v1/playlists/preview: songs for unsaved settings */
  router.post('/preview', async (req, res) => {
    try {
      res.json({
        success: true,
        data: await service.preview(inputOf(req.body)),
      });
    } catch (error) {
      handleError(res, error, 'previewing playlist');
    }
  });

  /** GET /api/v1/playlists/:id: the playlist and its songs */
  router.get('/:id', async (req, res) => {
    const id = validId(req, res);
    if (!id) return;
    try {
      res.json({ success: true, data: await service.evaluate(id) });
    } catch (error) {
      handleError(res, error, 'loading playlist');
    }
  });

  /** PUT /api/v1/playlists/:id: change any of its settings */
  router.put('/:id', async (req, res) => {
    const id = validId(req, res);
    if (!id) return;
    try {
      const body = req.body ?? {};
      const patch = Object.fromEntries(
        Object.entries(inputOf(body) as Record<string, unknown>).filter(
          ([, value]) => value !== undefined
        )
      );
      res.json({ success: true, data: await service.patch(id, patch) });
    } catch (error) {
      handleError(res, error, 'updating playlist');
    }
  });

  /** DELETE /api/v1/playlists/:id */
  router.delete('/:id', async (req, res) => {
    const id = validId(req, res);
    if (!id) return;
    try {
      await service.remove(id);
      res.json({ success: true });
    } catch (error) {
      handleError(res, error, 'deleting playlist');
    }
  });

  /**
   * PUT /api/v1/playlists/:id/excluded
   * Body: { songKey, label, excluded: boolean }: leave a song out, or put it back
   */
  router.put('/:id/excluded', async (req, res) => {
    const id = validId(req, res);
    if (!id) return;
    const { songKey, label, excluded } = req.body ?? {};
    if (typeof excluded !== 'boolean') {
      return res
        .status(400)
        .json({ success: false, error: 'excluded must be a boolean' });
    }
    try {
      const playlist = await service.setExcluded(
        id,
        { songKey, label },
        excluded
      );
      res.json({ success: true, data: playlist });
    } catch (error) {
      handleError(res, error, 'changing excluded songs');
    }
  });

  return router;
}
