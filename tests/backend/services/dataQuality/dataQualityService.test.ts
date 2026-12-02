import {
  DataQualityConflictError,
  DataQualityJudgeUnavailableError,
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

interface FakeJudge {
  model: jest.Mock;
  ask: jest.Mock;
}

function setup({
  collection = [],
  albums = {},
  files: initialFiles = {},
  judge,
}: {
  collection?: CollectionItem[];
  albums?: ScrobbleHistoryIndex['albums'];
  files?: Record<string, unknown>;
  judge?: FakeJudge;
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
    ...(judge && { judge }),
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

  describe('bulk', () => {
    it('applies several issues on one scan, each undoable alone, refreshing once', async () => {
      const { service, afterRulesChange } = setup();
      const open = (await service.getReport()).open;
      afterRulesChange.mockClear();

      const result = await service.applyMany(
        open.map(i => ({ issueId: i.id }))
      );

      expect(result.applied).toHaveLength(3);
      expect(result.skipped).toEqual([]);
      expect(afterRulesChange).toHaveBeenCalledTimes(1);
      const report = await service.getReport();
      expect(report.open).toEqual([]);
      expect(report.applied).toHaveLength(3);

      await service.undo(result.applied[1].id);
      expect((await service.getReport()).open).toHaveLength(1);
    });

    it('leaves a fix by an artist already fixed in the batch for the next run', async () => {
      const { service } = setup({
        albums: {
          'murder city devils|in name and blood': album({ Rum: 2 }),
          'murder city devils|in name and blood - ep': album({ Rum: 1 }),
        },
      });
      const open = (await service.getReport()).open;
      const artist = open.find(i => i.kind === 'artist-spelling')!;
      const ep = open.find(
        i => i.kind === 'album-suffix' && i.artist === 'Murder City Devils'
      )!;

      const result = await service.applyMany([
        { issueId: artist.id },
        { issueId: ep.id },
      ]);

      expect(result.applied.map(f => f.issueId)).toEqual([artist.id]);
      expect(result.skipped).toEqual([
        {
          issueId: ep.id,
          reason:
            'Depends on another fix in this batch: run it again to fix it',
        },
      ]);
    });

    it('refreshes after a batch whose first fix failed part way', async () => {
      const { service, mappingService, afterRulesChange } = setup();
      const issue = (await service.getReport()).open.find(
        i => i.kind === 'album-suffix'
      )!;
      jest
        .spyOn(mappingService, 'addAlbumMappings')
        .mockRejectedValueOnce(new Error('disk full'));
      afterRulesChange.mockClear();

      await expect(service.applyMany([{ issueId: issue.id }])).rejects.toThrow(
        'disk full'
      );
      expect(afterRulesChange).toHaveBeenCalledTimes(1);
    });

    it('refuses an issue that changed since it was shown', async () => {
      const { service } = setup();
      const issue = (await service.getReport()).open[0];
      expect(issue.revision).toMatch(/^[0-9a-f]{12}$/);

      await expect(
        service.apply(issue.id, undefined, 'stale')
      ).rejects.toBeInstanceOf(DataQualityNotFoundError);
      const result = await service.applyMany([
        { issueId: issue.id, revision: 'stale' },
      ]);
      expect(result.skipped).toEqual([
        {
          issueId: issue.id,
          reason: 'Changed since it was shown: reload to see it now',
        },
      ]);
      await service.apply(issue.id, undefined, issue.revision);
    });

    it('skips an issue already fixed in the batch, or sharing a name with one', async () => {
      const { service } = setup({
        collection: [
          record(7, 'Shearwater', 'Palo Santo'),
          record(8, 'Shearwater', 'Palo Santo (Deluxe)'),
        ],
        albums: {
          'shearwater|palo santo - ep': album({ Seventy: 4 }),
          'shearwater|palo santo (deluxe)': album({ Seventy: 2 }),
        },
      });
      const open = (await service.getReport()).open;
      const edition = open.find(i => i.kind === 'album-edition')!;
      const ownership = open.find(i => i.kind === 'ownership')!;
      expect(edition).toBeDefined();
      expect(ownership).toBeDefined();

      const result = await service.applyMany([
        { issueId: edition.id },
        { issueId: edition.id },
        { issueId: ownership.id },
        { issueId: 'gone' },
      ]);

      expect(result.applied.map(f => f.issueId)).toEqual([edition.id]);
      expect(result.skipped).toEqual([
        { issueId: edition.id, reason: 'Already in this batch' },
        {
          issueId: ownership.id,
          reason: 'Shares a name with another fix in this batch',
        },
        { issueId: 'gone', reason: 'No longer found: it may already be fixed' },
      ]);
    });

    it("undoes several fixes, newest first, reporting the ones it can't", async () => {
      const { service, mappingService, afterRulesChange } = setup();
      const open = (await service.getReport()).open;
      const { applied } = await service.applyMany(
        open.map(i => ({ issueId: i.id }))
      );
      const artistFix = applied.find(f => f.kind === 'artist-spelling')!;
      await mappingService.addArtistMapping({
        historyArtist: 'murder city devils',
        collectionArtist: 'Someone Else',
      });
      afterRulesChange.mockClear();

      const result = await service.undoMany(applied.map(f => f.id));

      expect(result.undone.sort()).toEqual(
        applied
          .filter(f => f !== artistFix)
          .map(f => f.id)
          .sort()
      );
      expect(result.failed).toEqual([
        {
          id: artistFix.id,
          reason: expect.stringMatching(/changed since/),
        },
      ]);
      expect(afterRulesChange).toHaveBeenCalledTimes(1);
      expect((await service.getReport()).applied.map(f => f.id)).toEqual([
        artistFix.id,
      ]);
    });

    it('ignores and restores several issues with one save each', async () => {
      const { service, files } = setup();
      const open = (await service.getReport()).open;
      const ids = open.map(i => i.id);

      await service.ignoreMany([...ids, 'gone']);
      let report = await service.getReport();
      expect(report.open).toEqual([]);
      expect(report.ignored.map(i => i.id).sort()).toEqual([...ids].sort());
      expect(
        (files['data-quality/ignored.json'] as { items: unknown[] }).items
      ).toHaveLength(3);

      await service.restoreMany(ids.slice(0, 2));
      report = await service.getReport();
      expect(report.open.map(i => i.id).sort()).toEqual(ids.slice(0, 2).sort());
    });
  });

  describe('asking Ollama about possible matches', () => {
    const near = {
      'the format|dog problems': album({ 'Dog Problems': 9, Snails: 3 }),
      'teh format|dog problems': album({ 'Dog Problems': 1 }),
    };
    const same = JSON.stringify({
      verdict: 'same',
      keep: 'C1',
      reason: '"Teh" is a typo.',
      evidence: ['E1'],
    });
    const fakeJudge = (reply = same, digest = 'abc') => ({
      model: jest.fn().mockResolvedValue({ name: 'qwen3.5:9b', digest }),
      ask: jest.fn().mockResolvedValue(reply),
    });
    const possibleOf = async (service: DataQualityService) =>
      (await service.getReport()).open.find(i => i.confidence === 'possible')!;

    it('asks once per possible issue, saves the verdict and shows it', async () => {
      const judge = fakeJudge();
      const { service, files } = setup({ albums: near, judge });
      expect((await service.getReport()).judge).toEqual(
        expect.objectContaining({ available: true, pending: 1, running: false })
      );

      await service.startJudging();
      await service.whenJudged();

      const report = await service.getReport();
      expect(report.judge).toEqual(
        expect.objectContaining({
          running: false,
          done: 1,
          total: 1,
          failed: 0,
          pending: 0,
          model: 'qwen3.5:9b',
        })
      );
      const issue = report.open.find(i => i.confidence === 'possible')!;
      expect(issue.aiVerdict).toEqual({
        verdict: 'same',
        keep: 'the format',
        reason: '"Teh" is a typo.',
        evidence: ['Names one letter apart'],
        model: 'qwen3.5:9b',
      });
      expect(files['data-quality/ai-verdicts.json']).toBeDefined();

      await service.startJudging();
      await service.whenJudged();
      expect(judge.ask).toHaveBeenCalledTimes(1);
    });

    it('asks again after a malformed reply, or with another model version', async () => {
      const judge = fakeJudge('not json');
      const { service } = setup({ albums: near, judge });

      await service.startJudging();
      await service.whenJudged();
      expect((await service.getReport()).judge?.failed).toBe(1);
      expect((await possibleOf(service)).aiVerdict).toBeUndefined();

      judge.ask.mockResolvedValue(same);
      await service.startJudging();
      await service.whenJudged();
      expect((await possibleOf(service)).aiVerdict?.verdict).toBe('same');

      judge.model.mockResolvedValue({ name: 'qwen3.5:9b', digest: 'new' });
      // Starting looks the model up again (the report checks once a minute)
      await service.startJudging();
      await service.whenJudged();
      expect(judge.ask).toHaveBeenCalledTimes(3);
    });

    it('starts one run when asked twice at once, and asks the model it started with', async () => {
      const judge = fakeJudge();
      const { service } = setup({ albums: near, judge });

      await Promise.all([service.startJudging(), service.startJudging()]);
      await service.whenJudged();

      expect(judge.ask).toHaveBeenCalledTimes(1);
      expect(judge.ask).toHaveBeenCalledWith(expect.any(Array), 'qwen3.5:9b');
    });

    it('leaves out ignored issues, and stops when cancelled', async () => {
      const judge = fakeJudge();
      const { service } = setup({ albums: near, judge });
      let release!: () => void;
      judge.ask.mockImplementation(
        () =>
          new Promise(resolve => {
            release = () => resolve(same);
          })
      );

      await service.startJudging();
      expect((await service.getReport()).judge?.running).toBe(true);
      service.cancelJudging();
      release();
      await service.whenJudged();
      expect((await service.getReport()).judge?.running).toBe(false);

      await service.ignore((await possibleOf(service)).id);
      judge.ask.mockClear();
      await service.startJudging();
      await service.whenJudged();
      expect(judge.ask).not.toHaveBeenCalled();
    });

    it('looks the model up before scanning (a scan blocks for seconds)', async () => {
      const judge = fakeJudge();
      const { service, historyStorage } = setup({ albums: near, judge });
      let answer!: (model: { name: string; digest: string }) => void;
      judge.model.mockReturnValue(
        new Promise(resolve => {
          answer = resolve;
        })
      );

      const report = service.getReport();
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(historyStorage.getIndex).not.toHaveBeenCalled();

      answer({ name: 'qwen3.5:9b', digest: 'abc' });
      expect((await report).judge?.available).toBe(true);
    });

    it('says when Ollama is off', async () => {
      const judge = fakeJudge();
      judge.model.mockResolvedValue(null);
      const { service } = setup({ albums: near, judge });

      expect((await service.getReport()).judge?.available).toBe(false);
      await expect(service.startJudging()).rejects.toBeInstanceOf(
        DataQualityJudgeUnavailableError
      );
    });
  });
});
