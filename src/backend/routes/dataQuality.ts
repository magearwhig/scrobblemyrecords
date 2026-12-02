import { Request, Response, Router } from 'express';

import {
  DataQualityConflictError,
  DataQualityJudgeUnavailableError,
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
 * GET    /                     open, ignored and applied (and the judge)
 * POST   /issues/:id/apply     { targetId?, revision? } the name to keep
 * POST   /issues/:id/ignore    leave it as it is
 * DELETE /issues/:id/ignore    bring it back
 * POST   /fixes/:id/undo       put the mappings back
 * POST   /issues/apply         { items: [{ issueId, targetId?, revision? }] }
 * POST   /issues/ignore        { ids }
 * POST   /issues/restore       { ids }
 * POST   /fixes/undo           { ids }
 * POST   /judge                ask Ollama about possible matches
 * DELETE /judge                stop asking
 */
export function createDataQualityRouter(
  service: Pick<
    DataQualityService,
    | 'getReport'
    | 'apply'
    | 'undo'
    | 'ignore'
    | 'restore'
    | 'applyMany'
    | 'undoMany'
    | 'ignoreMany'
    | 'restoreMany'
    | 'startJudging'
    | 'cancelJudging'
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
    if (error instanceof DataQualityJudgeUnavailableError) {
      return res.status(503).json({ success: false, error: message });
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

  const optionalString = (value: unknown) =>
    value === undefined || typeof value === 'string';
  const isIds = (value: unknown): value is string[] =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(id => typeof id === 'string');

  router.post('/issues/apply', async (req: Request, res: Response) => {
    const items: unknown = req.body?.items;
    const valid =
      Array.isArray(items) &&
      items.length > 0 &&
      items.every(
        (item: Record<string, unknown>) =>
          item !== null &&
          typeof item === 'object' &&
          typeof item.issueId === 'string' &&
          optionalString(item.targetId) &&
          optionalString(item.revision)
      );
    if (!valid) {
      return res.status(400).json({
        success: false,
        error: 'items must be [{ issueId, targetId?, revision? }]',
      });
    }
    try {
      const data = await service.applyMany(
        items as Array<{
          issueId: string;
          targetId?: string;
          revision?: string;
        }>
      );
      res.json({ success: true, data });
    } catch (error) {
      fail(res, error, 'bulk apply');
    }
  });

  const bulk = (
    path: string,
    action: string,
    run: (ids: string[]) => Promise<unknown>
  ) =>
    router.post(path, async (req: Request, res: Response) => {
      const ids: unknown = req.body?.ids;
      if (!isIds(ids)) {
        return res
          .status(400)
          .json({ success: false, error: 'ids must be a list of ids' });
      }
      try {
        const data = await run(ids);
        res.json({ success: true, ...(data !== undefined && { data }) });
      } catch (error) {
        fail(res, error, action);
      }
    });
  bulk('/issues/ignore', 'bulk ignore', ids => service.ignoreMany(ids));
  bulk('/issues/restore', 'bulk restore', ids => service.restoreMany(ids));
  bulk('/fixes/undo', 'bulk undo', ids => service.undoMany(ids));

  router.post('/judge', async (_req: Request, res: Response) => {
    try {
      res.json({ success: true, data: await service.startJudging() });
    } catch (error) {
      fail(res, error, 'ask Ollama');
    }
  });

  router.delete('/judge', (_req: Request, res: Response) => {
    service.cancelJudging();
    res.json({ success: true });
  });

  router.post('/issues/:id/apply', async (req: Request, res: Response) => {
    const targetId: unknown = req.body?.targetId;
    const revision: unknown = req.body?.revision;
    if (!optionalString(targetId) || !optionalString(revision)) {
      return res.status(400).json({
        success: false,
        error: 'targetId and revision must be strings',
      });
    }
    try {
      const fix = await service.apply(
        req.params.id,
        targetId as string | undefined,
        revision as string | undefined
      );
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
