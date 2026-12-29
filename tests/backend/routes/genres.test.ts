import express from 'express';
import request from 'supertest';

import createGenresRouter from '../../../src/backend/routes/genres';

describe('/api/v1/genres', () => {
  let app: express.Application;
  const service = {
    get: jest.fn(),
    setOverride: jest.fn(),
    clearOverride: jest.fn(),
  };
  const answer = {
    info: { genres: ['Hip Hop'], source: 'record' },
    overridden: false,
    editable: true,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    service.get.mockResolvedValue(answer);
    app = express();
    app.use(express.json());
    app.use('/genres', createGenresRouter(service as never));
  });

  it('answers for an album, or an artist without one', async () => {
    const res = await request(app).get(
      '/genres?artist=Aesop%20Rock&album=Skelethon'
    );
    expect(res.body).toEqual({ success: true, data: answer });
    expect(service.get).toHaveBeenCalledWith('Aesop Rock', 'Skelethon');

    await request(app).get('/genres?artist=Aesop%20Rock');
    expect(service.get).toHaveBeenLastCalledWith('Aesop Rock', undefined);
  });

  it('needs an artist', async () => {
    expect((await request(app).get('/genres?album=X')).status).toBe(400);
    expect((await request(app).delete('/genres')).status).toBe(400);
  });

  it('sets genres Discogs has, at least one', async () => {
    const put = (body: object) => request(app).put('/genres').send(body);

    expect(
      (await put({ artist: 'WHY?', genres: ['Hip Hop', 'Rock'] })).status
    ).toBe(200);
    expect(service.setOverride).toHaveBeenCalledWith('WHY?', undefined, [
      'Hip Hop',
      'Rock',
    ]);
    for (const genres of [[], ['Boom Bap'], 'Rock', undefined]) {
      expect((await put({ artist: 'WHY?', genres })).status).toBe(400);
    }
    expect(service.setOverride).toHaveBeenCalledTimes(1);
  });

  it("refuses an artist's genres for a credit split into several", async () => {
    service.get.mockResolvedValue({ ...answer, editable: false });

    const res = await request(app)
      .put('/genres')
      .send({ artist: 'A, B', genres: ['Rock'] });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch('several artists');
  });

  it('goes back to the genres found', async () => {
    await request(app).delete('/genres?artist=WHY%3F&album=Alopecia');
    expect(service.clearOverride).toHaveBeenCalledWith('WHY?', 'Alopecia');
  });
});
