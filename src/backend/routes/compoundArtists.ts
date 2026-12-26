import { Router, Request, Response } from 'express';

import { CollectionItem } from '../../shared/types';
import { ArtistNameResolver } from '../services/artistNameResolver';
import { CompoundArtistMappingService } from '../services/compoundArtistMappingService';
import { MappingService } from '../services/mappingService';
import { logger } from '../utils/logger';

export function createCompoundArtistRouter(
  compoundMappingService: CompoundArtistMappingService,
  mappingService: MappingService,
  artistNameResolver?: ArtistNameResolver,
  options: {
    /** The cached collection, whose credits are suggested first */
    loadCollection?: () => Promise<CollectionItem[]>;
    /** The name a credit scrobbles under (artist mapping), or null */
    scrobbleNameOf?: (credit: string) => string | null;
    /** After a split is added, removed or dismissed (clear caches) */
    onChange?: () => void;
  } = {}
) {
  const router = Router();

  // List all compound artist mappings
  router.get('/', async (_req: Request, res: Response) => {
    try {
      const mappings = await compoundMappingService.getAllMappings();
      res.json({
        success: true,
        data: { mappings, total: mappings.length },
      });
    } catch (error) {
      logger.error('Error getting compound artist mappings:', error);
      res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to get compound artist mappings',
      });
    }
  });

  // Add a compound artist mapping
  router.post('/', async (req: Request, res: Response) => {
    try {
      const { compoundName, components } = req.body;

      if (!compoundName || !components) {
        return res.status(400).json({
          success: false,
          error: 'compoundName and components are required',
        });
      }

      if (typeof compoundName !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'compoundName must be a string',
        });
      }

      // One artist: the credit is another name of that artist (a pseudonym)
      if (
        !Array.isArray(components) ||
        components.length < 1 ||
        !components.every((c: unknown) => typeof c === 'string' && c.trim())
      ) {
        return res.status(400).json({
          success: false,
          error: 'components must be an array of non-empty strings',
        });
      }

      const self = compoundName.trim().toLowerCase();
      if (components.every((c: string) => c.trim().toLowerCase() === self)) {
        return res.status(400).json({
          success: false,
          error: 'A credit cannot count only for itself',
        });
      }

      await compoundMappingService.addMapping(
        compoundName.trim(),
        components.map((c: string) => c.trim()),
        false
      );
      await artistNameResolver?.rebuild();
      options.onChange?.();

      res.json({
        success: true,
        data: {
          message: 'Compound artist mapping added successfully',
          compoundName: compoundName.trim(),
          components: components.map((c: string) => c.trim()),
        },
      });
    } catch (error) {
      logger.error('Error adding compound artist mapping:', error);
      res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to add compound artist mapping',
      });
    }
  });

  // Delete a compound artist mapping
  router.delete('/:compoundName', async (req: Request, res: Response) => {
    try {
      const { compoundName } = req.params;
      const decoded = decodeURIComponent(compoundName);

      const removed = await compoundMappingService.removeMapping(decoded);
      if (!removed) {
        return res.status(404).json({
          success: false,
          error: 'Compound artist mapping not found',
        });
      }

      await artistNameResolver?.rebuild();
      options.onChange?.();

      res.json({
        success: true,
        data: {
          message: 'Compound artist mapping removed successfully',
          compoundName: decoded,
        },
      });
    } catch (error) {
      logger.error('Error removing compound artist mapping:', error);
      res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to remove compound artist mapping',
      });
    }
  });

  /**
   * GET /candidates: credits of several artists you could split, from your
   * collection and then from plays linked to records. Nothing is split here.
   * Each comes with its records, the name it scrobbles under (an artist
   * mapping) and whether its parts are one artist under two names.
   */
  router.get('/candidates', async (_req: Request, res: Response) => {
    try {
      const collection = (await options.loadCollection?.()) ?? [];
      const albumMappings = await mappingService.getAllAlbumMappings();
      const credits = collection.map(item => item.release.artist);
      const found = await compoundMappingService.findCandidates([
        ...credits,
        ...albumMappings.map(m => m.historyArtist),
      ]);
      const recordsOf = new Map<string, string[]>();
      for (const item of collection) {
        const key = item.release.artist.toLowerCase();
        const titles = recordsOf.get(key) ?? [];
        if (!titles.includes(item.release.title)) {
          titles.push(item.release.title);
        }
        recordsOf.set(key, titles);
      }
      const candidates = found.map(({ compoundName, components }) => ({
        compoundName,
        components,
        records: recordsOf.get(compoundName.toLowerCase()) ?? [],
        scrobblesAs: options.scrobbleNameOf?.(compoundName) ?? null,
        oneArtist:
          !!artistNameResolver &&
          components.every(part =>
            artistNameResolver.areSameArtist(part, components[0])
          ),
      }));
      res.json({ success: true, data: { candidates } });
    } catch (error) {
      logger.error('Error finding compound artist candidates:', error);
      res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to find compound artist candidates',
      });
    }
  });

  /** POST /dismiss: never split this credit, and stop suggesting it */
  router.post('/dismiss', async (req: Request, res: Response) => {
    try {
      const { compoundName } = req.body ?? {};
      if (typeof compoundName !== 'string' || !compoundName.trim()) {
        return res
          .status(400)
          .json({ success: false, error: 'compoundName is required' });
      }
      await compoundMappingService.dismiss(compoundName.trim());
      await artistNameResolver?.rebuild();
      options.onChange?.();
      res.json({ success: true });
    } catch (error) {
      logger.error('Error dismissing compound artist:', error);
      res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to dismiss compound artist',
      });
    }
  });

  return router;
}
