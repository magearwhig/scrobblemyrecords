import express from 'express';
import request from 'supertest';

import createStatsRouter from '../../../src/backend/routes/stats';
import { AuthService } from '../../../src/backend/services/authService';
import { StatsService } from '../../../src/backend/services/statsService';
import { FileStorage } from '../../../src/backend/utils/fileStorage';
import { LabelPlayCount } from '../../../src/shared/types';

jest.mock('../../../src/backend/services/authService');
jest.mock('../../../src/backend/services/statsService');
jest.mock('../../../src/backend/utils/fileStorage');

describe('GET /api/v1/stats/top/labels/:period', () => {
  let app: express.Application;
  let statsService: jest.Mocked<StatsService>;

  const rows: LabelPlayCount[] = [
    {
      label: 'Sub Pop',
      labelKey: 'sub pop',
      playCount: 9,
      ownedPlayCount: 5,
      albumCount: 2,
      lastPlayed: 100,
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    const fileStorage = new (FileStorage as jest.MockedClass<
      typeof FileStorage
    >)('test') as jest.Mocked<FileStorage>;
    fileStorage.readJSON = jest.fn().mockResolvedValue(null);
    const authService = new (AuthService as jest.MockedClass<
      typeof AuthService
    >)(fileStorage) as jest.Mocked<AuthService>;
    authService.getUserSettings = jest
      .fn()
      .mockResolvedValue({ discogs: { username: 'testuser' }, lastfm: {} });
    statsService = new (StatsService as jest.MockedClass<typeof StatsService>)(
      fileStorage,
      {} as never
    ) as jest.Mocked<StatsService>;
    statsService.getTopLabels = jest.fn().mockResolvedValue(rows);

    app = express();
    app.use(
      '/api/v1/stats',
      createStatsRouter(fileStorage, authService, statsService)
    );
  });

  it('returns the top labels for a period', async () => {
    const response = await request(app).get(
      '/api/v1/stats/top/labels/year?limit=5'
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: rows,
      period: 'year',
    });
    expect(statsService.getTopLabels).toHaveBeenCalledWith(
      'year',
      5,
      expect.any(Array),
      { startDate: undefined, endDate: undefined, includeUnowned: true }
    );
  });

  it('passes a custom range and owned-only through', async () => {
    const response = await request(app).get(
      '/api/v1/stats/top/labels/custom?startDate=10&endDate=20&includeUnowned=false'
    );

    expect(response.status).toBe(200);
    expect(statsService.getTopLabels).toHaveBeenCalledWith(
      'custom',
      10,
      expect.any(Array),
      { startDate: 10, endDate: 20, includeUnowned: false }
    );
  });

  it('rejects a bad period or a custom period without dates', async () => {
    expect(
      (await request(app).get('/api/v1/stats/top/labels/decade')).status
    ).toBe(400);
    expect(
      (await request(app).get('/api/v1/stats/top/labels/custom')).status
    ).toBe(400);
    expect(statsService.getTopLabels).not.toHaveBeenCalled();
  });

  it('passes a genre on to every list, and refuses one Discogs lacks', async () => {
    statsService.getTopArtists = jest.fn().mockResolvedValue([]);
    statsService.getTopAlbums = jest.fn().mockResolvedValue([]);
    statsService.getTopTracks = jest.fn().mockResolvedValue([]);

    for (const type of ['labels', 'artists', 'albums', 'tracks']) {
      const url = `/api/v1/stats/top/${type}/year?genre=`;
      expect((await request(app).get(`${url}Hip%20Hop`)).status).toBe(200);
      expect((await request(app).get(`${url}Nope`)).status).toBe(400);
    }

    expect(statsService.getTopLabels.mock.calls[0][3]).toMatchObject({
      genre: 'Hip Hop',
    });
    for (const call of [
      statsService.getTopArtists,
      statsService.getTopAlbums,
      statsService.getTopTracks,
    ]) {
      expect(call).toHaveBeenCalledTimes(1);
      const args: unknown[] = jest.mocked(call).mock.calls[0];
      expect(args[args.length - 1]).toBe('Hip Hop');
    }
  });

  it("splits a period's plays into genres", async () => {
    const summary = {
      genres: [{ genre: 'Rock', playCount: 3 }],
      totalPlays: 4,
      unknownPlays: 1,
      pendingArtists: 1,
    };
    statsService.getGenreSummary = jest.fn().mockResolvedValue(summary);

    const res = await request(app).get(
      '/api/v1/stats/top/genres/custom?startDate=10&endDate=20'
    );

    expect(res.body).toEqual({ success: true, data: summary });
    expect(statsService.getGenreSummary).toHaveBeenCalledWith('custom', 10, 20);
    for (const path of ['decade', 'custom']) {
      expect(
        (await request(app).get(`/api/v1/stats/top/genres/${path}`)).status
      ).toBe(400);
    }
  });
});
