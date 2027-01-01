import {
  GenreLookupCandidate,
  GenreService,
} from '../../../src/backend/services/genres/genreService';
import { createPlayIdentityResolver } from '../../../src/backend/services/playIdentity';
import { FileStorage } from '../../../src/backend/utils/fileStorage';
import { CollectionItem } from '../../../src/shared/types';

const DAY_MS = 24 * 60 * 60 * 1000;

function memoryStorage(initial: Record<string, unknown> = {}) {
  const files = new Map<string, unknown>(Object.entries(initial));
  const write = async (path: string, data: unknown) => {
    files.set(path, JSON.parse(JSON.stringify(data)));
  };
  const storage = {
    readJSON: jest.fn(async (path: string) =>
      files.has(path) ? JSON.parse(JSON.stringify(files.get(path))) : null
    ),
    writeJSON: jest.fn(write),
    writeJSONWithBackup: jest.fn(write),
  } as unknown as jest.Mocked<FileStorage>;
  return { storage, files };
}

const record = (id: number, artist: string, title: string): CollectionItem =>
  ({
    id,
    date_added: '2024-01-01T00:00:00Z',
    release: { id, title, artist, format: [], label: [], resource_url: '' },
  }) as CollectionItem;

const skelethon = record(1, 'Aesop Rock', 'Skelethon');

describe('GenreService', () => {
  let now: number;
  let rules: string;
  let collection: CollectionItem[];
  let lookUpTags: jest.Mock;
  let fetchRelease: jest.Mock;
  let memory: ReturnType<typeof memoryStorage>;

  const make = () =>
    new GenreService(memory.storage, {
      playIdentity: {
        rulesKey: async items => `${rules}|${items.length}`,
        resolver: async items =>
          createPlayIdentityResolver({
            albumMappings: [],
            mapTrack: (artist, album, track) => ({
              artist,
              album,
              track,
              mapping: null,
            }),
            resolveArtist: name => name.toLowerCase(),
            collection: items ?? [],
            fuzzyKey: (a, b) => `${a.toLowerCase()}|${b.toLowerCase()}`,
            splitCredit: credit =>
              credit.toLowerCase() === 'a, b' ? ['a', 'b'] : undefined,
          }),
      },
      loadCollection: async () => collection,
      lookUpTags,
      fetchRelease,
      now: () => now,
    });

  const candidate = (
    artistKey: string,
    playCount = 1
  ): GenreLookupCandidate => ({
    artistKey,
    name: artistKey,
    playCount,
  });

  beforeEach(() => {
    now = Date.UTC(2026, 11, 28);
    rules = 'r1';
    collection = [skelethon];
    lookUpTags = jest.fn(async () => [{ name: 'Hip-Hop', count: 100 }]);
    fetchRelease = jest.fn(async () => undefined);
    memory = memoryStorage({
      'collections/release-1.json': { id: 1, genres: ['Hip Hop'] },
    });
  });

  it("answers for an album from your record's saved Discogs genres", async () => {
    expect(await make().get('Aesop Rock', 'Skelethon')).toEqual({
      info: { genres: ['Hip Hop'], source: 'record' },
      overridden: false,
      editable: true,
    });
  });

  it('looks up the most played artists first and remembers the answer', async () => {
    const service = make();

    await service.scan([candidate('small', 1), candidate('big boi', 90)], 1);

    expect(lookUpTags.mock.calls).toEqual([['big boi']]);
    expect((await service.get('Big Boi'))?.info).toEqual({
      genres: ['Hip Hop'],
      source: 'lastfm',
    });
    // Kept on disk, and not asked again
    const again = make();
    expect((await again.get('Big Boi'))?.info?.genres).toEqual(['Hip Hop']);
    await again.scan([candidate('big boi', 90)], 5);
    expect(lookUpTags).toHaveBeenCalledTimes(1);
  });

  it('a failed lookup is tried again; an artist without tags after 90 days', async () => {
    const service = make();
    lookUpTags.mockRejectedValueOnce(new Error('rate limited'));
    await service.scan([candidate('x')], 5);
    now += 2 * 60 * 60 * 1000;
    lookUpTags.mockResolvedValue([]);
    await service.scan([candidate('x')], 5);
    await service.scan([candidate('x')], 5);
    expect(lookUpTags).toHaveBeenCalledTimes(2);

    now += 91 * DAY_MS;
    await service.scan([candidate('x')], 5);
    expect(lookUpTags).toHaveBeenCalledTimes(3);
  });

  it('stops the batch when Last.fm is failing or not connected', async () => {
    const service = make();
    lookUpTags.mockRejectedValue(new Error('down'));
    await service.scan(
      ['a', 'b', 'c', 'd', 'e'].map(name => candidate(name)),
      5
    );
    expect(lookUpTags).toHaveBeenCalledTimes(3);

    lookUpTags.mockClear();
    lookUpTags.mockResolvedValue(null);
    await service.scan([candidate('f'), candidate('g')], 5);
    expect(lookUpTags).toHaveBeenCalledTimes(1);
    expect((await service.resolver()).lookedUp('a')).toBe(false);
  });

  it("artists that keep failing don't hold up the rest", async () => {
    const service = make();
    lookUpTags.mockImplementation(async (name: string) => {
      if (name !== 'd') throw new Error('no');
      return [{ name: 'jazz', count: 100 }];
    });
    const all = ['a', 'b', 'c', 'd'].map((name, i) => candidate(name, 9 - i));

    await service.scan(all, 5);
    await service.scan(all, 5);

    expect(lookUpTags.mock.calls.flat()).toEqual(['a', 'b', 'c', 'd']);
    expect((await service.get('D')).info?.genres).toEqual(['Jazz']);
  });

  it('shows a batch all at once: looked up means the genre is known', async () => {
    const service = make();
    await service.resolver();
    let during: boolean | undefined;
    lookUpTags.mockImplementation(async (name: string) => {
      if (name === 'second') {
        during = (await service.resolver()).lookedUp('first');
      }
      return [{ name: 'jazz', count: 100 }];
    });

    await service.scan([candidate('first', 2), candidate('second')], 5);

    expect(during).toBe(false);
    expect((await service.resolver()).lookedUp('first')).toBe(true);
  });

  it('copes with an artist called Constructor', async () => {
    const service = make();
    expect((await service.resolver()).lookedUp('constructor')).toBe(false);

    await service.scan([candidate('constructor')], 5);

    expect((await service.get('Constructor')).info?.genres).toEqual([
      'Hip Hop',
    ]);
  });

  it('tries a record again later when Discogs gave nothing', async () => {
    collection = [record(2, 'New', 'Record')];
    const service = make();
    await service.scan([], 5);
    await service.scan([], 5);
    expect(fetchRelease).toHaveBeenCalledTimes(1);

    now += 2 * 60 * 60 * 1000;
    await service.scan([], 5);
    expect(fetchRelease).toHaveBeenCalledTimes(2);
  });

  it("never writes over corrections it couldn't read", async () => {
    const service = make();
    await service.setOverride('Aesop Rock', undefined, ['Rock']);
    service.clearCache();
    memory.storage.readJSON.mockRejectedValueOnce(new Error('EIO'));

    await expect(
      service.setOverride('Blockhead', undefined, ['Jazz'])
    ).rejects.toThrow('EIO');
    await service.setOverride('Blockhead', undefined, ['Jazz']);

    expect(memory.files.get('mappings/genre-overrides.json')).toMatchObject({
      overrides: [{ artist: 'Aesop Rock' }, { artist: 'Blockhead' }],
    });
  });

  it('an edit builds on what a restore just wrote', async () => {
    const service = make();
    await service.get('Aesop Rock');
    memory.files.set('mappings/genre-overrides.json', {
      schemaVersion: 1,
      overrides: [{ artist: 'Restored', genres: ['Rock'], setAt: 1 }],
    });

    await service.setOverride('Aesop Rock', undefined, ['Jazz']);

    expect(memory.files.get('mappings/genre-overrides.json')).toMatchObject({
      overrides: [{ artist: 'Restored' }, { artist: 'Aesop Rock' }],
    });
  });

  it('fetches the details of records without saved genres, once', async () => {
    collection = [skelethon, record(2, 'New', 'Record')];
    fetchRelease.mockImplementation(async (id: number) => {
      memory.files.set(`collections/release-${id}.json`, {
        id,
        genres: ['Jazz'],
      });
    });
    const service = make();
    expect((await service.get('New', 'Record'))?.info).toBeNull();

    await service.scan([], 5);
    await service.scan([], 5);

    expect(fetchRelease.mock.calls).toEqual([[2]]);
    expect((await service.get('New', 'Record'))?.info?.genres).toEqual([
      'Jazz',
    ]);
  });

  it('keeps your genres for an album or artist, and goes back', async () => {
    const service = make();

    await service.setOverride('Aesop Rock', undefined, ['Rock']);
    await service.setOverride('Aesop Rock', 'Skelethon', ['Jazz']);

    expect(await service.get('Aesop Rock')).toEqual({
      info: { genres: ['Rock'], source: 'artist-override' },
      overridden: true,
      editable: true,
    });
    expect((await make().get('aesop rock', 'skelethon'))?.info?.genres).toEqual(
      ['Jazz']
    );
    expect(memory.files.get('mappings/genre-overrides.json')).toEqual({
      schemaVersion: 1,
      overrides: [
        { artist: 'Aesop Rock', genres: ['Rock'], setAt: now },
        {
          artist: 'Aesop Rock',
          album: 'Skelethon',
          genres: ['Jazz'],
          setAt: now,
        },
      ],
    });

    await service.clearOverride('Aesop Rock', 'Skelethon');
    expect(await service.get('Aesop Rock', 'Skelethon')).toMatchObject({
      info: { genres: ['Rock'], source: 'artist-override' },
      overridden: false,
    });
    await service.clearOverride('aesop rock');
    expect((await service.get('Aesop Rock'))?.info?.source).toBe(
      'artist-records'
    );
  });

  it('setting it again under another spelling replaces it', async () => {
    const service = make();
    await service.setOverride('Aesop Rock', undefined, ['Rock']);
    await service.setOverride('AESOP ROCK', undefined, ['Jazz']);

    expect(
      (
        memory.files.get('mappings/genre-overrides.json') as {
          overrides: unknown[];
        }
      ).overrides
    ).toHaveLength(1);
    expect((await service.get('Aesop Rock'))?.info?.genres).toEqual(['Jazz']);
  });

  it("a credit split into several artists can't be set as an artist", async () => {
    const service = make();

    await service.setOverride('A', undefined, ['Pop']);
    // A's correction shows, but isn't this credit's to undo
    expect(await service.get('A, B')).toMatchObject({
      info: { genres: ['Pop'] },
      editable: false,
      overridden: false,
    });
    await expect(
      service.setOverride('A, B', undefined, ['Rock'])
    ).rejects.toThrow('several artists');
  });

  it('reuses the resolver until a rule changes', async () => {
    const service = make();
    const first = await service.resolver(collection);
    expect(await service.resolver(collection)).toBe(first);

    rules = 'r2';
    const second = await service.resolver(collection);
    expect(second).not.toBe(first);

    await service.setOverride('Aesop Rock', undefined, ['Rock']);
    expect(await service.resolver(collection)).not.toBe(second);
  });

  it('requests arriving together read each record and build once', async () => {
    const service = make();

    const [a, b] = await Promise.all([
      service.resolver(collection),
      service.resolver(collection),
    ]);

    expect(b).toBe(a);
    expect(
      memory.storage.readJSON.mock.calls.filter(([path]) =>
        path.startsWith('collections/')
      )
    ).toHaveLength(1);
  });

  it("reads a record's genres again once it was refreshed", async () => {
    const service = make();
    await service.get('Aesop Rock', 'Skelethon');
    memory.files.set('collections/release-1.json', { id: 1, genres: ['Rock'] });

    service.forgetRelease(1);

    expect(
      (await service.get('Aesop Rock', 'Skelethon'))?.info?.genres
    ).toEqual(['Rock']);
  });

  it('reads restored genres after clearCache', async () => {
    const service = make();
    await service.get('Aesop Rock');
    memory.files.set('mappings/genre-overrides.json', {
      schemaVersion: 1,
      overrides: [{ artist: 'Aesop Rock', genres: ['Rock'], setAt: 1 }],
    });

    service.clearCache();

    expect((await service.get('Aesop Rock')).info?.genres).toEqual(['Rock']);
  });
});
