import express from 'express';
import request from 'supertest';

import { createDataQualityRouter } from '../../../src/backend/routes/dataQuality';
import {
  DataQualityConflictError,
  DataQualityJudgeUnavailableError,
  DataQualityNotFoundError,
  DataQualityService,
} from '../../../src/backend/services/dataQuality/dataQualityService';
import { FixTargetError } from '../../../src/backend/services/dataQuality/fixes';

jest.mock('../../../src/backend/utils/logger', () => {
  const log = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  return { createLogger: () => log, logger: log };
});

const report = { open: [], ignored: [], applied: [] };
const fix = {
  id: 'fix-1',
  issueId: 'abc',
  kind: 'artist-spelling',
  group: 'artists',
  summary: 'Counted "A" as "B"',
  appliedAt: 1,
  changes: 1,
};

function setup() {
  const service = {
    getReport: jest.fn().mockResolvedValue(report),
    apply: jest.fn().mockResolvedValue(fix),
    undo: jest.fn().mockResolvedValue(undefined),
    ignore: jest.fn().mockResolvedValue(undefined),
    restore: jest.fn().mockResolvedValue(undefined),
    applyMany: jest.fn().mockResolvedValue({ applied: [fix], skipped: [] }),
    undoMany: jest.fn().mockResolvedValue({ undone: ['fix-1'], failed: [] }),
    ignoreMany: jest.fn().mockResolvedValue(undefined),
    restoreMany: jest.fn().mockResolvedValue(undefined),
    startJudging: jest.fn().mockResolvedValue({ running: true }),
    cancelJudging: jest.fn(),
  };
  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1/data-quality',
    createDataQualityRouter(service as unknown as DataQualityService)
  );
  return { app, service };
}

describe('Data Quality routes', () => {
  it('GET / returns the report', async () => {
    const { app } = setup();

    const res = await request(app).get('/api/v1/data-quality');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: report });
  });

  it('POST /issues/:id/apply applies with the chosen name to keep', async () => {
    const { app, service } = setup();

    const res = await request(app)
      .post('/api/v1/data-quality/issues/abc/apply')
      .send({ targetId: 'the murder city devils' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: fix });
    expect(service.apply).toHaveBeenCalledWith(
      'abc',
      'the murder city devils',
      undefined
    );
  });

  it('apply without a target keeps the proposed name', async () => {
    const { app, service } = setup();

    await request(app).post('/api/v1/data-quality/issues/abc/apply').send({});

    expect(service.apply).toHaveBeenCalledWith('abc', undefined, undefined);
  });

  it('rejects a target that is not a string', async () => {
    const { app, service } = setup();

    const res = await request(app)
      .post('/api/v1/data-quality/issues/abc/apply')
      .send({ targetId: 5 });

    expect(res.status).toBe(400);
    expect(service.apply).not.toHaveBeenCalled();
  });

  it('an issue no longer found is 404, a bad target 400, a changed mapping 409', async () => {
    const { app, service } = setup();
    service.apply
      .mockRejectedValueOnce(new DataQualityNotFoundError('gone'))
      .mockRejectedValueOnce(new FixTargetError('bad target'));
    service.undo.mockRejectedValueOnce(new DataQualityConflictError('changed'));

    const gone = await request(app).post(
      '/api/v1/data-quality/issues/abc/apply'
    );
    const bad = await request(app).post(
      '/api/v1/data-quality/issues/abc/apply'
    );
    const conflict = await request(app).post(
      '/api/v1/data-quality/fixes/fix-1/undo'
    );

    expect([gone.status, gone.body.error]).toEqual([404, 'gone']);
    expect([bad.status, bad.body.error]).toEqual([400, 'bad target']);
    expect([conflict.status, conflict.body.error]).toEqual([409, 'changed']);
  });

  it('POST /fixes/:id/undo undoes a fix', async () => {
    const { app, service } = setup();

    const res = await request(app).post(
      '/api/v1/data-quality/fixes/fix-1/undo'
    );

    expect(res.status).toBe(200);
    expect(service.undo).toHaveBeenCalledWith('fix-1');
  });

  it('POST and DELETE /issues/:id/ignore ignore and restore', async () => {
    const { app, service } = setup();

    await request(app).post('/api/v1/data-quality/issues/abc/ignore');
    await request(app).delete('/api/v1/data-quality/issues/abc/ignore');

    expect(service.ignore).toHaveBeenCalledWith('abc');
    expect(service.restore).toHaveBeenCalledWith('abc');
  });

  it('an unexpected error is a 500', async () => {
    const { app, service } = setup();
    service.getReport.mockRejectedValueOnce(new Error('disk'));

    const res = await request(app).get('/api/v1/data-quality');

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });

  it('POST /issues/:id/apply passes the revision shown', async () => {
    const { app, service } = setup();
    await request(app)
      .post('/api/v1/data-quality/issues/abc/apply')
      .send({ revision: 'r1' });
    expect(service.apply).toHaveBeenCalledWith('abc', undefined, 'r1');
  });

  describe('bulk', () => {
    it('POST /issues/apply applies several', async () => {
      const { app, service } = setup();
      const items = [
        { issueId: 'a', revision: 'r' },
        { issueId: 'b', targetId: 'x' },
      ];

      const res = await request(app)
        .post('/api/v1/data-quality/issues/apply')
        .send({ items });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ applied: [fix], skipped: [] });
      expect(service.applyMany).toHaveBeenCalledWith(items);
    });

    it('rejects a malformed list', async () => {
      const { app } = setup();
      for (const body of [
        {},
        { items: 'a' },
        { items: [{ issueId: 1 }] },
        { items: [{ issueId: 'a', targetId: 2 }] },
      ]) {
        const res = await request(app)
          .post('/api/v1/data-quality/issues/apply')
          .send(body);
        expect(res.status).toBe(400);
      }
      const res = await request(app)
        .post('/api/v1/data-quality/issues/ignore')
        .send({ ids: [1] });
      expect(res.status).toBe(400);
    });

    it('ignores, restores and undoes several', async () => {
      const { app, service } = setup();
      await request(app)
        .post('/api/v1/data-quality/issues/ignore')
        .send({ ids: ['a', 'b'] })
        .expect(200);
      await request(app)
        .post('/api/v1/data-quality/issues/restore')
        .send({ ids: ['a'] })
        .expect(200);
      const res = await request(app)
        .post('/api/v1/data-quality/fixes/undo')
        .send({ ids: ['fix-1'] })
        .expect(200);
      expect(service.ignoreMany).toHaveBeenCalledWith(['a', 'b']);
      expect(service.restoreMany).toHaveBeenCalledWith(['a']);
      expect(res.body.data).toEqual({ undone: ['fix-1'], failed: [] });
    });
  });

  describe('judge', () => {
    it('POST /judge starts asking Ollama; DELETE stops it', async () => {
      const { app, service } = setup();
      const res = await request(app)
        .post('/api/v1/data-quality/judge')
        .expect(200);
      expect(res.body.data).toEqual({ running: true });
      await request(app).delete('/api/v1/data-quality/judge').expect(200);
      expect(service.cancelJudging).toHaveBeenCalled();
    });

    it('says when Ollama is off (503)', async () => {
      const { app, service } = setup();
      service.startJudging.mockRejectedValue(
        new DataQualityJudgeUnavailableError('Ollama is off')
      );
      const res = await request(app).post('/api/v1/data-quality/judge');
      expect(res.status).toBe(503);
      expect(res.body.error).toBe('Ollama is off');
    });
  });
});
