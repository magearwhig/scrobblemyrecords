import { earliestReleaseTracks } from '../../../src/backend/services/musicbrainzService';
import { DiscographyService } from '../../../src/backend/services/playlists/discographyService';
import { FileStorage } from '../../../src/backend/utils/fileStorage';

const memoryStorage = () => {
  const files = new Map<string, unknown>();
  return {
    files,
    storage: {
      readJSON: jest.fn(async (path: string) => files.get(path) ?? null),
      writeJSON: jest.fn(async (path: string, data: unknown) => {
        files.set(path, JSON.parse(JSON.stringify(data)));
      }),
    } as unknown as FileStorage,
  };
};

const AESOP = 'aba64937-3334-4c65-90a1-4e6b9d4d7ada';

const musicBrainz = () => ({
  getArtistAlbumGroups: jest.fn().mockResolvedValue([
    {
      id: 'rg1',
      title: 'Skelethon',
      primaryType: 'Album',
      secondaryTypes: [],
      firstReleaseDate: '2012-07-10',
    },
    {
      id: 'rg2',
      title: 'All Day: Instrumentals',
      primaryType: 'Album',
      secondaryTypes: ['Compilation'],
    },
    {
      id: 'rg3',
      title: 'Live at the Garage',
      primaryType: 'Album',
      secondaryTypes: ['Live'],
    },
    {
      id: 'rg4',
      title: 'Fishtank',
      primaryType: 'EP',
      secondaryTypes: [],
      firstReleaseDate: '2023',
    },
  ]),
  getReleaseGroupTracks: jest.fn(async (id: string) =>
    id === 'rg1'
      ? { releaseId: 'r1', tracks: [{ position: '1', title: 'Leisureforce' }] }
      : null
  ),
  searchArtist: jest.fn().mockResolvedValue([]),
});

/** Resolves once every queued fetch has finished */
const settle = (service: DiscographyService) => service.whenIdle();

describe('DiscographyService', () => {
  it("fetches an artist's albums and EPs in the background, then serves them", async () => {
    const { storage } = memoryStorage();
    const mb = musicBrainz();
    // MusicBrainz answers when the test lets it
    let answer: () => void = () => undefined;
    const gate = new Promise<void>(resolve => {
      answer = resolve;
    });
    const groups = mb.getArtistAlbumGroups.getMockImplementation();
    mb.getArtistAlbumGroups.mockImplementation(async (id: string) => {
      await gate;
      return groups?.(id);
    });
    const service = new DiscographyService(storage, mb, async () => AESOP);

    expect((await service.get('Aesop Rock')).status).toBe('fetching');
    answer();
    await settle(service);
    const ready = await service.get('Aesop Rock');

    expect(ready.status).toBe('ready');
    // Compilations and live albums aren't the artist's albums
    expect(mb.getReleaseGroupTracks).toHaveBeenCalledTimes(2);
    expect(ready.albums).toEqual([
      {
        title: 'Skelethon',
        year: 2012,
        tracks: [{ position: '1', title: 'Leisureforce' }],
      },
    ]);
    // Fishtank has no release with tracks
    expect([ready.albumsWithTracks, ready.albumsTotal]).toEqual([1, 2]);
  });

  it('keeps what it fetched on disk', async () => {
    const { storage } = memoryStorage();
    const first = new DiscographyService(
      storage,
      musicBrainz(),
      async () => AESOP
    );
    await first.get('Aesop Rock');
    await settle(first);

    const mb = musicBrainz();
    const second = new DiscographyService(storage, mb, async () => AESOP);
    expect((await second.get('Aesop Rock')).status).toBe('ready');
    expect(mb.getArtistAlbumGroups).not.toHaveBeenCalled();
  });

  it('finds the artist by exact name when release tracking has no ID', async () => {
    const { storage } = memoryStorage();
    const mb = musicBrainz();
    mb.searchArtist.mockResolvedValue([
      { mbid: 'x', name: 'Aesop Rockers', score: 100 },
      { mbid: AESOP, name: 'Aesop Rock', score: 98 },
    ]);
    const service = new DiscographyService(storage, mb, async () => null);
    await service.get('aesop rock');
    await settle(service);

    expect(mb.getArtistAlbumGroups).toHaveBeenCalledWith(AESOP);
  });

  it("says when the artist isn't on MusicBrainz, or the fetch failed", async () => {
    const { storage } = memoryStorage();
    const mb = musicBrainz();
    const missing = new DiscographyService(storage, mb, async () => null);
    await missing.get('Nobody');
    await settle(missing);
    expect((await missing.get('Nobody')).status).toBe('notFound');

    mb.getArtistAlbumGroups.mockRejectedValue(new Error('down'));
    const failing = new DiscographyService(storage, mb, async () => AESOP);
    await failing.get('Aesop Rock');
    await settle(failing);
    expect((await failing.get('Aesop Rock')).status).toBe('failed');
  });

  it('stops after a few albums in a row fail, so a MusicBrainz outage frees the queue', async () => {
    const { storage } = memoryStorage();
    const mb = musicBrainz();
    mb.getArtistAlbumGroups.mockResolvedValue(
      Array.from({ length: 6 }, (_, i) => ({
        id: `rg${i}`,
        title: `Album ${i}`,
        primaryType: 'Album',
        secondaryTypes: [],
      }))
    );
    mb.getReleaseGroupTracks.mockRejectedValue(new Error('down'));
    const service = new DiscographyService(storage, mb, async () => AESOP);

    await service.get('Aesop Rock');
    await settle(service);

    expect(mb.getReleaseGroupTracks).toHaveBeenCalledTimes(3);
    expect((await service.get('Aesop Rock')).status).toBe('failed');
  });

  it('an album MusicBrainz fails on is skipped, then asked again later', async () => {
    const { storage } = memoryStorage();
    let now = 0;
    const mb = musicBrainz();
    const tracks = mb.getReleaseGroupTracks.getMockImplementation();
    mb.getReleaseGroupTracks.mockImplementationOnce(async () => {
      throw new Error('busy');
    });
    const service = new DiscographyService(
      storage,
      mb,
      async () => AESOP,
      () => now
    );

    await service.get('Aesop Rock');
    await settle(service);
    // Fishtank was still asked
    expect(mb.getReleaseGroupTracks.mock.calls).toEqual([['rg1'], ['rg4']]);
    expect((await service.get('Aesop Rock')).status).toBe('failed');

    mb.getReleaseGroupTracks.mockImplementation(tracks);
    now += 11 * 60 * 1000;
    await service.get('Aesop Rock');
    await settle(service);
    const ready = await service.get('Aesop Rock');
    expect(ready.status).toBe('ready');
    expect(ready.albums.map(a => a.title)).toEqual(['Skelethon']);
  });
});

describe('earliestReleaseTracks', () => {
  it("takes the earliest release's tracks, numbered by disc when there are several", () => {
    expect(
      earliestReleaseTracks([
        {
          id: 'deluxe',
          date: '2013-01-01',
          media: [{ position: 1, tracks: [{ number: '1', title: 'X' }] }],
        },
        {
          id: 'original',
          date: '2012-07-10',
          media: [
            { position: 1, tracks: [{ number: '1', title: 'Leisureforce' }] },
            { position: 2, tracks: [{ number: '1', title: 'Fryerstarter' }] },
          ],
        },
      ])
    ).toEqual({
      releaseId: 'original',
      tracks: [
        { position: '1-1', title: 'Leisureforce' },
        { position: '2-1', title: 'Fryerstarter' },
      ],
    });
    expect(earliestReleaseTracks([{ id: 'empty', media: [] }])).toBeNull();
  });
});

describe('DiscographyService lookups', () => {
  it('a lookup that fails is "failed", and is tried again later', async () => {
    const { storage } = memoryStorage();
    let now = 0;
    const known = jest
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(AESOP);
    const service = new DiscographyService(
      storage,
      musicBrainz(),
      known,
      () => now
    );

    await service.get('Aesop Rock');
    await settle(service);
    expect((await service.get('Aesop Rock')).status).toBe('failed');

    now += 11 * 60 * 1000;
    await service.get('Aesop Rock');
    await settle(service);
    expect((await service.get('Aesop Rock')).status).toBe('ready');
  });

  it('asks again for albums that had no tracklist when refreshing', async () => {
    const { storage } = memoryStorage();
    let now = 0;
    const mb = musicBrainz();
    const service = new DiscographyService(
      storage,
      mb,
      async () => AESOP,
      () => now
    );
    await service.get('Aesop Rock');
    await settle(service);
    mb.getReleaseGroupTracks.mockClear();

    now += 31 * 24 * 60 * 60 * 1000;
    await service.get('Aesop Rock');
    await settle(service);

    // Skelethon is kept; Fishtank had none and is asked again
    expect(mb.getReleaseGroupTracks.mock.calls).toEqual([['rg4']]);
  });
});
