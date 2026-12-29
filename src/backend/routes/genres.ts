import express, { Request, Response } from 'express';

import { isDiscogsGenre } from '../../shared/utils/genres';
import { GenreService } from '../services/genres/genreService';
import { createLogger } from '../utils/logger';

const logger = createLogger('GenresRoutes');

const MAX_NAME_LENGTH = 500;

type Service = Pick<GenreService, 'get' | 'setOverride' | 'clearOverride'>;

const isName = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim() !== '' &&
  value.length <= MAX_NAME_LENGTH;

/** The artist, and the album when one is given; null when invalid */
function subjectFrom(
  source: Record<string, unknown>
): { artist: string; album?: string } | null {
  const { artist, album } = source;
  if (!isName(artist)) return null;
  if (album === undefined) return { artist };
  return isName(album) ? { artist, album } : null;
}

/**
 * The genres an album's or artist's plays count in, and your corrections.
 * Mounted at /api/v1/genres; without an album, it's the artist's.
 */
export default function createGenresRouter(service: Service) {
  const router = express.Router();

  const badRequest = (res: Response, error: string) =>
    res.status(400).json({ success: false, error });

  const handle =
    (
      work: (
        subject: { artist: string; album?: string },
        req: Request,
        res: Response
      ) => Promise<unknown>
    ) =>
    async (req: Request, res: Response) => {
      const subject = subjectFrom(
        req.method === 'PUT' ? (req.body ?? {}) : req.query
      );
      if (!subject) return badRequest(res, 'artist is required');
      try {
        await work(subject, req, res);
      } catch (error) {
        logger.error('Genre request failed', error);
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    };

  router.get(
    '/',
    handle(async ({ artist, album }, _req, res) => {
      res.json({ success: true, data: await service.get(artist, album) });
    })
  );

  // Set the genres yourself
  router.put(
    '/',
    handle(async ({ artist, album }, req, res) => {
      const genres: unknown = req.body.genres;
      if (
        !Array.isArray(genres) ||
        genres.length === 0 ||
        !genres.every(isDiscogsGenre)
      ) {
        return badRequest(res, 'genres must be a list of Discogs genres');
      }
      if (album === undefined && !(await service.get(artist)).editable) {
        return badRequest(
          res,
          `"${artist}" counts for several artists: set their genres instead`
        );
      }
      await service.setOverride(artist, album, genres);
      res.json({ success: true });
    })
  );

  // Go back to the genres found
  router.delete(
    '/',
    handle(async ({ artist, album }, _req, res) => {
      await service.clearOverride(artist, album);
      res.json({ success: true });
    })
  );

  return router;
}
