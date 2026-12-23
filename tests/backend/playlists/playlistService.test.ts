import express from 'express';
import request from 'supertest';

import createPlaylistsRouter from '../../../src/backend/routes/playlists';
import { createPlayIdentityResolver } from '../../../src/backend/services/playIdentity';
import {
  PlaylistError,
  PlaylistService,
} from '../../../src/backend/services/playlists/playlistService';
import {
  CollectionItem,
  ScrobbleHistoryIndex,
} from '../../../src/shared/types';

const skelethon: CollectionItem = {
  id: 2,
  release: {
    id: 2,
    title: 'Skelethon',
    artist: 'Aesop Rock',
    year: 2012,
    format: ['Vinyl'],
    label: [],
    resource_url: '',
  },
  date_added: '2024-01-01T00:00:00Z',
};

const index = {
  albums: {
    'aesop rock|skelethon': {
      lastPlayed: 1000,
      playCount: 6,
      plays: Array.from({ length: 6 }, (_, i) => ({
        timestamp: 1000 + i,
        track: 'Leisureforce',
      })),
    },
  },
  unresolved: {},
} as unknown as ScrobbleHistoryIndex;

const setup = () => {
  const files = new Map<string, unknown>([
    [
      'collections/release-2.json',
      {
        tracklist: [
          { position: 'A1', title: 'Leisureforce' },
          { position: 'A2', title: 'Zero Dark Thirty' },
        ],
      },
    ],
  ]);
  const fileStorage = {
    readJSON: jest.fn(async (path: string) => files.get(path) ?? null),
    writeJSONWithBackup: jest.fn(async (path: string, data: unknown) => {
      files.set(path, data);
    }),
  };
  const discography = {
    get: jest.fn().mockResolvedValue({
      status: 'fetching',
      albums: [
        {
          title: 'The Impossible Kid',
          year: 2016,
          tracks: [{ position: '1', title: 'Mystery Fish' }],
        },
      ],
      albumsWithTracks: 1,
      albumsTotal: 12,
    }),
  };
  const service = new PlaylistService({
    fileStorage: fileStorage as never,
    historyStorage: { getIndex: async () => index },
    playIdentity: {
      resolver: async collection =>
        createPlayIdentityResolver({
          albumMappings: [],
          mapTrack: (artist, album, track) => ({
            artist,
            album,
            track,
            mapping: null,
          }),
          resolveArtist: name => name.toLowerCase(),
          collection: collection ?? [],
          fuzzyKey: (a, b) => `${a.toLowerCase()}|${b.toLowerCase()}`,
        }),
    },
    loadCollection: async () => [skelethon],
    discography,
    displayArtist: (_key, name) => name,
    now: () => 2_000_000,
  });
  return { service, files, fileStorage, discography };
};

const rare = {
  name: 'Rarely played Aesop Rock',
  source: 'owned+played' as const,
  rules: [
    {
      id: 'a',
      field: 'artist' as const,
      op: 'anyOf' as const,
      values: ['Aesop Rock'],
    },
    { id: 'p', field: 'plays' as const, op: 'atMost' as const, value: 4 },
  ],
};

describe('PlaylistService', () => {
  it('saves a playlist and lists its songs', async () => {
    const { service, files } = setup();
    const created = await service.create(rare);

    expect(created).toMatchObject({ sort: 'playsAsc', excluded: [] });
    expect(files.get('collections/playlists.json')).toEqual({
      schemaVersion: 1,
      playlists: [created],
    });
    const { songs, coverage } = await service.evaluate(created.id);
    expect(songs.map(s => [s.title, s.plays])).toEqual([
      ['Zero Dark Thirty', 0],
    ]);
    expect(coverage).toEqual({
      ownedRecords: 1,
      ownedWithTracklist: 1,
      discography: [],
    });
    expect(await service.summaries()).toEqual([
      { playlist: created, songCount: 1 },
    ]);
  });

  it('adds the discography when asked, with how much of it there is', async () => {
    const { service, discography } = setup();
    const { songs, coverage } = await service.preview({
      ...rare,
      source: 'discography',
    });

    expect(discography.get).toHaveBeenCalledWith('Aesop Rock');
    expect(songs.map(s => s.title)).toEqual([
      'Zero Dark Thirty',
      'Mystery Fish',
    ]);
    expect(coverage.discography).toEqual([
      { artist: 'Aesop Rock', status: 'fetching', albums: 1, albumsTotal: 12 },
    ]);
  });

  it('leaves a song out by hand, and puts it back', async () => {
    const { service } = setup();
    const { id } = await service.create(rare);
    const songKey = 'aesop rock|zerodarkthirty';

    await service.setExcluded(
      id,
      { songKey, label: 'Aesop Rock - Zero Dark Thirty' },
      true
    );
    let result = await service.evaluate(id);
    expect(result.songs).toEqual([]);
    expect(result.excludedSongs.map(s => s.title)).toEqual([
      'Zero Dark Thirty',
    ]);

    await service.setExcluded(id, { songKey, label: '' }, false);
    result = await service.evaluate(id);
    expect(result.songs.map(s => s.title)).toEqual(['Zero Dark Thirty']);
  });

  it('changes and deletes playlists, and refuses bad ones', async () => {
    const { service } = setup();
    const { id } = await service.create(rare);

    const renamed = await service.patch(id, {
      name: 'Deep cuts',
      sort: 'title',
    });
    expect(renamed).toMatchObject({ name: 'Deep cuts', sort: 'title' });
    await expect(service.create({ ...rare, name: ' ' })).rejects.toBeInstanceOf(
      PlaylistError
    );
    await expect(
      service.patch(id, { source: 'everything' as never })
    ).rejects.toMatchObject({ status: 400 });
    await service.remove(id);
    await expect(service.evaluate(id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('playlists routes', () => {
  const app = (service: PlaylistService) =>
    express()
      .use(express.json())
      .use('/playlists', createPlaylistsRouter(service));

  it('creates, reads and lists playlists', async () => {
    const { service } = setup();
    const created = await request(app(service)).post('/playlists').send(rare);
    expect(created.status).toBe(201);

    const read = await request(app(service)).get(
      `/playlists/${created.body.data.id}`
    );
    expect(read.body.data.songs).toHaveLength(1);
    const list = await request(app(service)).get('/playlists');
    expect(list.body.data).toHaveLength(1);
  });

  it('explains what is wrong with a playlist', async () => {
    const { service } = setup();
    const response = await request(app(service))
      .post('/playlists')
      .send({
        ...rare,
        rules: [{ id: 'p', field: 'plays', op: 'atMost', value: -1 }],
      });

    expect(response.status).toBe(400);
    expect(response.body.details).toHaveLength(1);
  });

  it('refuses ids that are not playlist ids, and unknown playlists', async () => {
    const { service } = setup();
    expect((await request(app(service)).get('/playlists/nope')).status).toBe(
      400
    );
    expect(
      (
        await request(app(service)).get(
          '/playlists/00000000-0000-4000-8000-000000000000'
        )
      ).status
    ).toBe(404);
  });

  it('excludes a song', async () => {
    const { service } = setup();
    const { id } = await service.create(rare);
    const response = await request(app(service))
      .put(`/playlists/${id}/excluded`)
      .send({
        songKey: 'aesop rock|zerodarkthirty',
        label: 'x',
        excluded: true,
      });

    expect(response.status).toBe(200);
    expect(response.body.data.excluded).toHaveLength(1);
    expect(
      (
        await request(app(service))
          .put(`/playlists/${id}/excluded`)
          .send({ songKey: 'x' })
      ).status
    ).toBe(400);
  });
});

describe('PlaylistService: what a playlist may be', () => {
  it('two quick exclusions both stick', async () => {
    const { service } = setup();
    const { id } = await service.create(rare);

    await Promise.all([
      service.setExcluded(id, { songKey: 'a', label: 'A' }, true),
      service.setExcluded(id, { songKey: 'b', label: 'B' }, true),
    ]);

    expect((await service.get(id)).excluded.map(e => e.songKey).sort()).toEqual(
      ['a', 'b']
    );
  });

  it('refuses no rules list, a discography with no artist, and repeated rules', async () => {
    const { service } = setup();
    const { id } = await service.create(rare);

    await expect(
      service.patch(id, { rules: null as never })
    ).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      service.patch(id, { source: 'discography', rules: [] })
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.preview({ name: 'x', source: 'discography', rules: [] })
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.create({
        ...rare,
        rules: [
          ...rare.rules,
          { id: 'p2', field: 'plays', op: 'atLeast', value: 1 },
        ],
      })
    ).rejects.toMatchObject({ status: 400 });
    expect((await service.get(id)).rules).toEqual(rare.rules);
  });
});
