import express from 'express';
import request from 'supertest';

import { createCompoundArtistRouter } from '../../../src/backend/routes/compoundArtists';
import { ArtistNameResolver } from '../../../src/backend/services/artistNameResolver';
import { CompoundArtistMappingService } from '../../../src/backend/services/compoundArtistMappingService';
import { MappingService } from '../../../src/backend/services/mappingService';

jest.mock('../../../src/backend/services/compoundArtistMappingService');
jest.mock('../../../src/backend/services/mappingService');
jest.mock('../../../src/backend/services/artistNameResolver');

describe('Compound Artist Routes', () => {
  let app: express.Application;
  let mockCompoundService: jest.Mocked<CompoundArtistMappingService>;
  let mockMappingService: jest.Mocked<MappingService>;
  let mockResolver: jest.Mocked<ArtistNameResolver>;

  beforeEach(() => {
    jest.clearAllMocks();

    mockCompoundService = {
      getAllMappings: jest.fn().mockResolvedValue([]),
      addMapping: jest.fn().mockResolvedValue(undefined),
      removeMapping: jest.fn().mockResolvedValue(true),
      getMapping: jest.fn().mockResolvedValue(null),
      load: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<CompoundArtistMappingService>;

    mockMappingService = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<MappingService>;

    mockResolver = {
      rebuild: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<ArtistNameResolver>;

    app = express();
    app.use(express.json());
    app.use(
      '/api/v1/compound-artist-mappings',
      createCompoundArtistRouter(
        mockCompoundService,
        mockMappingService,
        mockResolver
      )
    );
  });

  describe('GET /', () => {
    it('should return all compound mappings', async () => {
      mockCompoundService.getAllMappings.mockResolvedValue([
        {
          compoundName: 'A, B',
          components: ['A', 'B'],
          autoDetected: true,
          createdAt: 1000,
        },
      ]);

      const res = await request(app).get('/api/v1/compound-artist-mappings');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.mappings).toHaveLength(1);
      expect(res.body.data.total).toBe(1);
    });
  });

  describe('POST /', () => {
    it('should add a compound mapping', async () => {
      const res = await request(app)
        .post('/api/v1/compound-artist-mappings')
        .send({ compoundName: 'A, B', components: ['A', 'B'] });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockCompoundService.addMapping).toHaveBeenCalledWith(
        'A, B',
        ['A', 'B'],
        false
      );
      expect(mockResolver.rebuild).toHaveBeenCalled();
    });

    it('should reject missing fields', async () => {
      const res = await request(app)
        .post('/api/v1/compound-artist-mappings')
        .send({ compoundName: 'A, B' });

      expect(res.status).toBe(400);
    });

    it('adds another name of one artist (a pseudonym)', async () => {
      const res = await request(app)
        .post('/api/v1/compound-artist-mappings')
        .send({ compoundName: 'Viktor Vaughn', components: ['MF Doom'] });

      expect(res.status).toBe(200);
      expect(mockCompoundService.addMapping).toHaveBeenCalledWith(
        'Viktor Vaughn',
        ['MF Doom'],
        false
      );
    });

    it('rejects a credit counted only for itself', async () => {
      const res = await request(app)
        .post('/api/v1/compound-artist-mappings')
        .send({
          compoundName: 'Viktor Vaughn',
          components: [' viktor vaughn '],
        });

      expect(res.status).toBe(400);
      expect(mockCompoundService.addMapping).not.toHaveBeenCalled();
    });

    it('rejects an empty list of artists', async () => {
      const res = await request(app)
        .post('/api/v1/compound-artist-mappings')
        .send({ compoundName: 'A', components: [] });

      expect(res.status).toBe(400);
    });

    it('should reject non-string compoundName', async () => {
      const res = await request(app)
        .post('/api/v1/compound-artist-mappings')
        .send({ compoundName: 123, components: ['A', 'B'] });

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /:compoundName', () => {
    it('should delete a mapping', async () => {
      const res = await request(app).delete(
        `/api/v1/compound-artist-mappings/${encodeURIComponent('A, B')}`
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockCompoundService.removeMapping).toHaveBeenCalledWith('A, B');
      expect(mockResolver.rebuild).toHaveBeenCalled();
    });

    it('should return 404 for unknown mapping', async () => {
      mockCompoundService.removeMapping.mockResolvedValue(false);

      const res = await request(app).delete(
        `/api/v1/compound-artist-mappings/${encodeURIComponent('Unknown')}`
      );

      expect(res.status).toBe(404);
    });
  });

  describe('GET /candidates (collaborations you could split)', () => {
    const record = (id: number, artist: string, title: string) => ({
      id,
      date_added: '2024-01-01T00:00:00Z',
      release: {
        id,
        title,
        artist,
        format: ['Vinyl'],
        label: [],
        resource_url: '',
      },
    });

    const appWith = (collection: ReturnType<typeof record>[]) => {
      const withCollection = express();
      withCollection.use(express.json());
      withCollection.use(
        '/api/v1/compound-artist-mappings',
        createCompoundArtistRouter(
          mockCompoundService,
          mockMappingService,
          mockResolver,
          {
            loadCollection: async () => collection,
            scrobbleNameOf: credit =>
              credit === 'Aesop Rock, Blockhead' ? 'aesop rock' : null,
          }
        )
      );
      return withCollection;
    };

    beforeEach(() => {
      mockCompoundService.findCandidates = jest.fn(async names =>
        Array.from(new Set(names))
          .filter(name => name.includes(', '))
          .map(name => ({
            compoundName: name,
            components: name.split(', '),
          }))
      );
      mockResolver.areSameArtist = jest.fn(
        (a: string, b: string) =>
          new Set([a, b].map(n => n.toLowerCase())).size === 1 ||
          [a, b].every(n => ['the genius', 'gza'].includes(n.toLowerCase()))
      );
      mockMappingService.getAllAlbumMappings = jest.fn().mockResolvedValue([
        {
          historyArtist: 'Danny Brown, Jane Remover',
          historyAlbum: 'Stardust',
          collectionArtist: 'Danny Brown',
          collectionAlbum: 'Stardust',
          collectionId: 9,
          createdAt: 1,
        },
      ]);
    });

    it("lists your collection's collaborations with their records and how they scrobble", async () => {
      const res = await request(
        appWith([
          record(1, 'Aesop Rock, Blockhead', 'Garbology'),
          record(2, 'Aesop Rock, Blockhead', 'The Recycling Bin'),
          record(3, 'Aesop Rock', 'Skelethon'),
        ])
      ).get('/api/v1/compound-artist-mappings/candidates');

      expect(res.status).toBe(200);
      const garbology = res.body.data.candidates.find(
        (c: { compoundName: string }) =>
          c.compoundName === 'Aesop Rock, Blockhead'
      );
      expect(garbology).toEqual({
        compoundName: 'Aesop Rock, Blockhead',
        components: ['Aesop Rock', 'Blockhead'],
        records: ['Garbology', 'The Recycling Bin'],
        scrobblesAs: 'aesop rock',
        oneArtist: false,
      });
      // Nothing is split by listing them
      expect(mockCompoundService.addMapping).not.toHaveBeenCalled();
    });

    it('also lists credits from linked plays, after the collection', async () => {
      const res = await request(
        appWith([record(1, 'Aesop Rock, Blockhead', 'Garbology')])
      ).get('/api/v1/compound-artist-mappings/candidates');

      expect(
        res.body.data.candidates.map(
          (c: { compoundName: string }) => c.compoundName
        )
      ).toEqual(['Aesop Rock, Blockhead', 'Danny Brown, Jane Remover']);
      expect(res.body.data.candidates[1].records).toEqual([]);
    });

    it('says when every part is one artist under two names', async () => {
      const res = await request(
        appWith([record(4, 'The Genius, GZA', 'Liquid Swords')])
      ).get('/api/v1/compound-artist-mappings/candidates');

      expect(res.body.data.candidates[0].oneArtist).toBe(true);
    });
  });

  describe('POST /dismiss', () => {
    it('stops suggesting the credit and rebuilds', async () => {
      mockCompoundService.dismiss = jest.fn().mockResolvedValue(undefined);

      const res = await request(app)
        .post('/api/v1/compound-artist-mappings/dismiss')
        .send({ compoundName: 'Prince, The New Power Generation' });

      expect(res.status).toBe(200);
      expect(mockCompoundService.dismiss).toHaveBeenCalledWith(
        'Prince, The New Power Generation'
      );
      expect(mockResolver.rebuild).toHaveBeenCalled();
    });

    it('needs a credit', async () => {
      const res = await request(app)
        .post('/api/v1/compound-artist-mappings/dismiss')
        .send({});

      expect(res.status).toBe(400);
    });
  });

  it('tells the app when a split changes', async () => {
    const onChange = jest.fn();
    mockCompoundService.dismiss = jest.fn().mockResolvedValue(undefined);
    const watched = express();
    watched.use(express.json());
    watched.use(
      '/api/v1/compound-artist-mappings',
      createCompoundArtistRouter(
        mockCompoundService,
        mockMappingService,
        mockResolver,
        { onChange }
      )
    );

    await request(watched)
      .post('/api/v1/compound-artist-mappings')
      .send({ compoundName: 'A, B', components: ['A', 'B'] });
    await request(watched).delete('/api/v1/compound-artist-mappings/A%2C%20B');
    await request(watched)
      .post('/api/v1/compound-artist-mappings/dismiss')
      .send({ compoundName: 'C, D' });

    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('no longer splits anything by itself', async () => {
    const res = await request(app).post(
      '/api/v1/compound-artist-mappings/auto-detect'
    );

    expect(res.status).toBe(404);
  });
});
