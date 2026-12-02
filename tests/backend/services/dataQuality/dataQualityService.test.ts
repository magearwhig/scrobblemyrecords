import {
  DataQualityConflictError,
  DataQualityNotFoundError,
  DataQualityService,
} from '../../../../src/backend/services/dataQuality/dataQualityService';
import { FixTargetError } from '../../../../src/backend/services/dataQuality/fixes';
import { MappingService } from '../../../../src/backend/services/mappingService';
import { PlayIdentityService } from '../../../../src/backend/services/playIdentity/service';
import { ScrobbleHistoryStorage } from '../../../../src/backend/services/scrobbleHistoryStorage';
import { TrackMappingService } from '../../../../src/backend/services/trackMappingService';
import { FileStorage } from '../../../../src/backend/utils/fileStorage';
import {
  CollectionItem,
  DataQualityIssue,
  ScrobbleHistoryIndex,
} from '../../../../src/shared/types';

jest.mock('../../../../src/backend/utils/logger', () => ({
  createLogger: () => ({
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const plays = (tracks: Record<string, number>) =>
  Object.entries(tracks).flatMap(([track, n]) =>
    Array.from({ length: n }, (_, i) => ({ timestamp: 1000 + i, track }))
  );
const album = (tracks: Record<string, number>) => {
  const list = plays(tracks);
  return { playCount: list.length, lastPlayed: 2000, plays: list };
};

const index = {
  albums: {
    'the murder city devils|empty bottles, broken hearts': album({
      Dancin: 30,
    }),
    'murder city devils|empty bottles, broken hearts': album({ Dancin: 10 }),
    'wavves|dilaudid - ep': album({ Dilaudid: 1 }),
    'wavves|dilaudid': album({ Dilaudid: 3 }),
    'waxahatchee|cerulean salt': album({
      'Hollow Bedroom': 6,
      '01 Hollow Bedroom': 2,
      '02 Dixie Cups and Jars': 1,
    }),
  },
  unresolved: {},
  totalScrobbles: 53,
  lastSyncTimestamp: 2000,
  oldestScrobbleDate: 1000,
} as unknown as ScrobbleHistoryIndex;

/** A FileStorage kept in memory, copying values like a disk would */
function memoryStorage(files: Record<string, unknown> = {}) {
  const copy = <T>(v: T): T =>
    v === undefined ? v : JSON.parse(JSON.stringify(v));
  const write = jest.fn(async (path: string, data: unknown) => {
    files[path] = copy(data);
  });
  return {
    files,
    storage: {
      readJSON: jest.fn(async (path: string) => copy(files[path]) ?? null),
      writeJSON: write,
      writeJSONWithBackup: write,
    } as unknown as FileStorage,
  };
}

const record = (id: number, artist: string, title: string) =>
  ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: { id, artist, title },
  }) as unknown as CollectionItem;

function setup({
  collection = [],
  albums = {},
  files: initialFiles = {},
}: {
  collection?: CollectionItem[];
  albums?: ScrobbleHistoryIndex['albums'];
  files?: Record<string, unknown>;
} = {}) {
  const { files, storage } = memoryStorage(initialFiles);
  const mappingService = new MappingService(storage);
  const trackMappingService = new TrackMappingService(storage);

  // Artist aliases from history artist mappings, rebuilt on request
  let aliases = new Map<string, string>();
  let fingerprint = 0;
  const artistResolver = {
    resolveArtist: (name: string) =>
      aliases.get(name.toLowerCase()) ?? name.toLowerCase(),
    getFingerprint: () => String(fingerprint),
    rebuild: async () => {
      aliases = new Map(
        (await mappingService.getAllArtistMappings()).map(m => [
          m.historyArtist.toLowerCase(),
          m.collectionArtist.toLowerCase(),
        ])
      );
      fingerprint++;
    },
  };

  const historyStorage = {
    getIndex: jest
      .fn()
      .mockResolvedValue({ ...index, albums: { ...index.albums, ...albums } }),
    fuzzyNormalizeKey: (artist: string, name: string) =>
      `${artist.toLowerCase()}|${name.toLowerCase()}`,
  } as unknown as ScrobbleHistoryStorage;
  const playIdentity = new PlayIdentityService(historyStorage);
  playIdentity.setMappingService(mappingService);
  playIdentity.setTrackMappingService(trackMappingService);
  playIdentity.setArtistNameResolver(artistResolver);

  const afterRulesChange = jest.fn(async () => {
    await artistResolver.rebuild();
  });
  let clock = 5000;
  const service = new DataQualityService({
    fileStorage: storage,
    historyStorage,
    playIdentity,
    loadCollection: async () => collection,
    mappingService,
    trackMappingService,
    afterRulesChange,
    now: () => clock++,
  });
  return {
    service,
    files,
    mappingService,
    trackMappingService,
    afterRulesChange,
    historyStorage,
  };
}

const byName = (issues: DataQualityIssue[], name: string) =>
  issues.find(i => i.candidates.some(c => c.name === name))!;

describe('DataQualityService', () => {
  it('lists open issues for the browser, without the server-only parts', async () => {
    const { service } = setup();

    const report = await service.getReport();

    expect(report.open.map(i => i.kind)).toEqual([
      'artist-spelling',
      'album-suffix',
      'track-number',
    ]);
    expect(report.ignored).toEqual([]);
    expect(report.applied).toEqual([]);
    const json = JSON.stringify(report);
    expect(json).not.toMatch(/"sources"|"rawName"|"link"/);
  });

  it('Apply adds the mappings, refreshes, and the issue is gone', async () => {
    const { service, mappingService, afterRulesChange } = setup();
    const issue = byName(
      (await service.getReport()).open,
      'Murder City Devils'
    );

    const fix = await service.apply(issue.id);

    expect(await mappingService.getAllArtistMappings()).toEqual([
      expect.objectContaining({
        historyArtist: 'murder city devils',
        collectionArtist: 'The Murder City Devils',
      }),
    ]);
    expect(afterRulesChange).toHaveBeenCalledTimes(1);
    expect(fix.summary).toBe(
      'Counted "Murder City Devils" as "The Murder City Devils"'
    );
    expect(fix.changes).toBe(1);

    const report = await service.getReport();
    expect(report.open.map(i => i.kind)).toEqual([
      'album-suffix',
      'track-number',
    ]);
    expect(report.applied).toEqual([
      expect.objectContaining({ id: fix.id, issueId: issue.id }),
    ]);
  });

  it('Apply can keep the other name', async () => {
    const { service, mappingService } = setup();
    const issue = byName((await service.getReport()).open, 'Dilaudid');
    const other = issue.candidates.find(c => c.id !== issue.targetId)!;

    await service.apply(issue.id, other.id);

    expect(await mappingService.getAllAlbumMappings()).toEqual([
      expect.objectContaining({
        historyArtist: 'wavves',
        historyAlbum: 'dilaudid',
        collectionAlbum: 'dilaudid - ep',
      }),
    ]);
  });

  it('refuses an issue that is no longer found, and a name it does not have', async () => {
    const { service } = setup();
    const issue = byName((await service.getReport()).open, 'Dilaudid');

    await expect(service.apply('nope')).rejects.toBeInstanceOf(
      DataQualityNotFoundError
    );
    await expect(service.apply(issue.id, 'nope')).rejects.toBeInstanceOf(
      FixTargetError
    );
  });

  it('applying the same issue twice at once applies it once', async () => {
    const { service, mappingService } = setup();
    const issue = byName((await service.getReport()).open, 'Dilaudid');

    const results = await Promise.allSettled([
      service.apply(issue.id),
      service.apply(issue.id),
    ]);

    expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(await mappingService.getAllAlbumMappings()).toHaveLength(1);
  });

  it('Undo puts every mapping back exactly as it was', async () => {
    const { service, trackMappingService } = setup();
    // An earlier mapping on the numbered spelling, which the fix replaces
    await trackMappingService.replaceTrackMappings(
      [],
      [
        {
          historyArtist: 'waxahatchee',
          historyAlbum: 'cerulean salt',
          historyTrack: '01 Hollow Bedroom',
          cacheArtist: 'waxahatchee',
          cacheAlbum: 'cerulean salt',
          cacheTrack: '01 Hollow Bedroom!',
          createdAt: 42,
        },
      ]
    );
    const before = await trackMappingService.getAllTrackMappings();
    const issue = byName((await service.getReport()).open, 'Hollow Bedroom');

    const fix = await service.apply(issue.id);
    expect(await trackMappingService.getAllTrackMappings()).toEqual([
      expect.objectContaining({ cacheTrack: 'Hollow Bedroom' }),
    ]);

    await service.undo(fix.id);

    expect(await trackMappingService.getAllTrackMappings()).toEqual(before);
    const report = await service.getReport();
    expect(report.applied).toEqual([]);
    expect(report.open.map(i => i.id)).toContain(issue.id);
  });

  it('a mapping someone else saves while a fix is saved is not undone with it', async () => {
    const { service, mappingService, trackMappingService } = setup();
    const issue = byName((await service.getReport()).open, 'Hollow Bedroom');
    const save = trackMappingService.addTrackMapping.bind(trackMappingService);
    jest
      .spyOn(trackMappingService, 'addTrackMapping')
      .mockImplementation(async m => {
        await mappingService.addArtistMapping({
          historyArtist: 'someone',
          collectionArtist: 'Someone Else',
        });
        await save(m);
      });

    const fix = await service.apply(issue.id);
    expect(fix.changes).toBe(1);
    await service.undo(fix.id);

    expect(await mappingService.getAllArtistMappings()).toEqual([
      expect.objectContaining({ historyArtist: 'someone' }),
    ]);
  });

  it('scans again when the history changes, even with the same counts', async () => {
    const { service, historyStorage } = setup();
    expect(byName((await service.getReport()).open, 'Dilaudid')).toBeDefined();
    const albums = { ...index.albums } as Record<string, unknown>;
    delete albums['wavves|dilaudid - ep'];
    (historyStorage.getIndex as jest.Mock).mockResolvedValue({
      ...index,
      albums,
    });

    expect(
      (await service.getReport()).open.some(i => i.kind === 'album-suffix')
    ).toBe(false);
  });

  it('Undo refuses when a mapping it made was changed since', async () => {
    const { service, mappingService } = setup();
    const issue = byName(
      (await service.getReport()).open,
      'Murder City Devils'
    );
    const fix = await service.apply(issue.id);
    await mappingService.addArtistMapping({
      historyArtist: 'murder city devils',
      collectionArtist: 'Someone Else',
    });

    await expect(service.undo(fix.id)).rejects.toBeInstanceOf(
      DataQualityConflictError
    );
    expect(await mappingService.getAllArtistMappings()).toEqual([
      expect.objectContaining({ collectionArtist: 'Someone Else' }),
    ]);
    expect((await service.getReport()).applied).toHaveLength(1);
  });

  it('Undo of an unknown or undone fix is not found', async () => {
    const { service } = setup();
    const issue = byName((await service.getReport()).open, 'Dilaudid');
    const fix = await service.apply(issue.id);
    await service.undo(fix.id);

    await expect(service.undo(fix.id)).rejects.toBeInstanceOf(
      DataQualityNotFoundError
    );
    await expect(service.undo('nope')).rejects.toBeInstanceOf(
      DataQualityNotFoundError
    );
  });

  it('Ignore moves an issue to Ignored, saved; Restore brings it back', async () => {
    const { service, files } = setup();
    const issue = byName((await service.getReport()).open, 'Dilaudid');

    await service.ignore(issue.id);

    let report = await service.getReport();
    expect(report.open.map(i => i.id)).not.toContain(issue.id);
    expect(report.ignored.map(i => i.id)).toEqual([issue.id]);
    expect(files['data-quality/ignored.json']).toEqual({
      schemaVersion: 1,
      items: [
        expect.objectContaining({
          issueId: issue.id,
          kind: 'album-suffix',
          label: 'Dilaudid / Dilaudid - Ep',
        }),
      ],
    });

    await service.restore(issue.id);

    report = await service.getReport();
    expect(report.ignored).toEqual([]);
    expect(report.open.map(i => i.id)).toContain(issue.id);
  });

  it('links an album to a record no play counted for, and Undo unlinks it', async () => {
    const { service, mappingService } = setup({
      collection: [
        record(7, 'Wavves', 'Afraid of Heights'),
        record(8, 'Wavves', 'Dilaudid'),
      ],
      albums: { 'wavves|afraid of heights - ep': album({ Demon: 4 }) },
    });
    const issue = (await service.getReport()).open.find(
      i => i.kind === 'ownership'
    )!;
    expect(issue.candidates.map(c => [c.name, c.plays])).toEqual([
      ['Afraid of Heights', 0],
      ['Afraid of Heights - Ep', 4],
    ]);

    const fix = await service.apply(issue.id);

    expect(fix.summary).toBe(
      'Counted "Afraid of Heights - Ep" as your record "Afraid of Heights" by Wavves'
    );
    expect(
      await mappingService.getAlbumMapping('wavves', 'afraid of heights - ep')
    ).toEqual(expect.objectContaining({ collectionId: 7 }));
    expect(
      (await service.getReport()).open.filter(i => i.kind === 'ownership')
    ).toEqual([]);

    await service.undo(fix.id);

    expect(
      await mappingService.getAlbumMapping('wavves', 'afraid of heights - ep')
    ).toBeNull();
  });

  it('repairs a mapping linked to a record you no longer have, and Undo relinks it', async () => {
    const gone = {
      historyArtist: 'Wavves',
      historyAlbum: 'Dilaudid',
      collectionId: 99,
      collectionArtist: 'Wavves',
      collectionAlbum: 'Dilaudid',
      createdAt: 42,
    };
    const { service, mappingService, files } = setup({
      collection: [record(8, 'Wavves', 'King of the Beach')],
      albums: { 'wavves|king of the beach': album({ Green: 1 }) },
      files: {
        'mappings/album-mappings.json': { schemaVersion: 1, mappings: [gone] },
      },
    });
    const report = await service.getReport();
    const issue = report.open.find(i => i.kind === 'mapping-record-gone')!;
    expect(issue.fixLabel).toBe('Unlink');
    expect(JSON.stringify(report)).not.toMatch(/"repair"/);

    const fix = await service.apply(issue.id);
    // It only linked the album to the record, so unlinking removes it
    expect(
      await mappingService.getAlbumMapping('wavves', 'dilaudid')
    ).toBeNull();

    await service.ignore(
      (await service.getReport()).open.find(i => i.kind === 'album-suffix')!.id
    );
    await service.undo(fix.id);
    expect(await mappingService.getAlbumMapping('wavves', 'dilaudid')).toEqual(
      gone
    );

    await service.ignore(issue.id);
    expect(files['data-quality/ignored.json']).toEqual(
      expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({
            issueId: issue.id,
            label: 'Wavves — Dilaudid → Wavves — Dilaudid',
          }),
        ]),
      })
    );
  });

  it('unlinks an album merged into another album linked to the same missing record', async () => {
    const link = (historyAlbum: string) => ({
      historyArtist: 'Wavves',
      historyAlbum,
      collectionId: 99,
      collectionArtist: 'Wavves',
      collectionAlbum: 'Dilaudid',
      createdAt: 42,
    });
    const { service, mappingService } = setup({
      collection: [record(8, 'Wavves', 'King of the Beach')],
      albums: { 'wavves|king of the beach': album({ Green: 1 }) },
      files: {
        'mappings/album-mappings.json': {
          schemaVersion: 1,
          mappings: [link('Dilaudid - EP'), link('Dilaudid')],
        },
      },
    });
    const issue = (await service.getReport()).open.find(
      i => i.kind === 'mapping-record-gone'
    )!;

    const fix = await service.apply(issue.id);

    expect(await mappingService.getAllAlbumMappings()).toEqual([
      expect.objectContaining({
        historyAlbum: 'Dilaudid - EP',
        collectionId: 0,
        collectionAlbum: 'Dilaudid',
      }),
    ]);
    expect(
      (await service.getReport()).open.filter(
        i => i.kind === 'mapping-record-gone'
      )
    ).toEqual([]);

    await service.undo(fix.id);
    expect(
      (await mappingService.getAllAlbumMappings()).map(m => m.collectionId)
    ).toEqual([99, 99]);
  });

  it('keeps the journal on disk', async () => {
    const { service, files } = setup();
    const issue = byName((await service.getReport()).open, 'Dilaudid');

    await service.apply(issue.id);

    expect(files['data-quality/journal.json']).toEqual({
      schemaVersion: 1,
      entries: [
        expect.objectContaining({
          issueId: issue.id,
          changes: {
            artists: [],
            albums: [
              {
                key: 'wavves|dilaudid - ep',
                before: null,
                after: expect.objectContaining({ collectionAlbum: 'dilaudid' }),
              },
            ],
            tracks: [],
          },
        }),
      ],
    });
  });
});
