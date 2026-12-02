import { Request, Response, Router } from 'express';

import {
  DataQualityConflictError,
  DataQualityNotFoundError,
  DataQualityService,
} from '../services/dataQuality/dataQualityService';
import { FixTargetError } from '../services/dataQuality/fixes';
import { createLogger } from '../utils/logger';

const logger = createLogger('DataQualityRoutes');

/**
 * Settings → Data Quality: names counted separately that look like one
 * artist, album or track, with Apply, Ignore and Undo.
 *
 * GET    /                     open, ignored and applied
 * POST   /issues/:id/apply     { targetId? } the name to keep
 * POST   /issues/:id/ignore    leave it as it is
 * DELETE /issues/:id/ignore    bring it back
 * POST   /fixes/:id/undo       put the mappings back
 */
export function createDataQualityRouter(
  service: Pick<
    DataQualityService,
    'getReport' | 'apply' | 'undo' | 'ignore' | 'restore'
  >
): Router {
  const router = Router();

  const fail = (res: Response, error: unknown, action: string) => {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof DataQualityNotFoundError) {
      return res.status(404).json({ success: false, error: message });
    }
    if (error instanceof FixTargetError) {
      return res.status(400).json({ success: false, error: message });
    }
    if (error instanceof DataQualityConflictError) {
      return res.status(409).json({ success: false, error: message });
    }
    logger.error(`Data quality: ${action} failed`, error);
    return res.status(500).json({ success: false, error: message });
  };

  router.get('/', async (_req: Request, res: Response) => {
    try {
      res.json({ success: true, data: await service.getReport() });
    } catch (error) {
      fail(res, error, 'scan');
    }
  });

  router.post('/issues/:id/apply', async (req: Request, res: Response) => {
    const targetId: unknown = req.body?.targetId;
    if (targetId !== undefined && typeof targetId !== 'string') {
      return res
        .status(400)
        .json({ success: false, error: 'targetId must be a string' });
    }
    try {
      const fix = await service.apply(req.params.id, targetId);
      res.json({ success: true, data: fix });
    } catch (error) {
      fail(res, error, 'apply');
    }
  });

  router.post('/issues/:id/ignore', async (req: Request, res: Response) => {
    try {
      await service.ignore(req.params.id);
      res.json({ success: true });
    } catch (error) {
      fail(res, error, 'ignore');
    }
  });

  router.delete('/issues/:id/ignore', async (req: Request, res: Response) => {
    try {
      await service.restore(req.params.id);
      res.json({ success: true });
    } catch (error) {
      fail(res, error, 'restore');
    }
  });

  router.post('/fixes/:id/undo', async (req: Request, res: Response) => {
    try {
      await service.undo(req.params.id);
      res.json({ success: true });
    } catch (error) {
      fail(res, error, 'undo');
    }
  });

  return router;
}
