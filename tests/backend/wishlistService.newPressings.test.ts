import { AuthService } from '../../src/backend/services/authService';
import { WishlistService } from '../../src/backend/services/wishlistService';
import { FileStorage } from '../../src/backend/utils/fileStorage';
import {
  DiscogsPressingsStore,
  EnrichedWishlistItem,
  LocalWantItem,
  WishlistNewReleasesStore,
  WishlistSettings,
} from '../../src/shared/types';

jest.mock('../../src/backend/utils/logger', () => ({
  createLogger: () => ({
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const mockAxios = {
  get: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
  interceptors: {
    request: { use: jest.fn() },
    response: { use: jest.fn() },
  },
};
jest.mock('../../src/backend/utils/discogsAxios', () => ({
  getDiscogsAxios: () => mockAxios,
}));

const CATALOGUE = 'discogs/pressings.json';
const NEW_RELEASES = 'wishlist/new-releases.json';
const DAY = 24 * 60 * 60 * 1000;
const THIS_YEAR = new Date().getFullYear();

const settings = (
  tracking: Partial<NonNullable<WishlistSettings['newReleaseTracking']>> = {}
): WishlistSettings => ({
  schemaVersion: 1,
  priceThreshold: 40,
  currency: 'USD',
  autoSyncInterval: 24,
  notifyOnVinylAvailable: true,
  newReleaseTracking: {
    enabled: true,
    checkFrequencyDays: 7,
    notifyOnNewRelease: true,
    autoCheck: false,
    trackLocalWantList: true,
    ...tracking,
  },
});

const wishlistItem = (masterId: number): EnrichedWishlistItem => ({
  id: masterId * 10,
  masterId,
  releaseId: masterId * 10,
  artist: 'TV On The Radio',
  title: 'Return To Cookie Mountain',
  coverImage: 'https://example.com/cover.jpg',
  dateAdded: '2026-01-01T00:00:00Z',
  vinylStatus: 'has_vinyl',
  vinylVersions: [],
});

const localWant = (masterId: number): LocalWantItem => ({
  id: `local-${masterId}`,
  artist: 'Lucero',
  album: 'Tennessee',
  playCount: 1,
  lastPlayed: 1,
  addedAt: 1,
  source: 'discovery',
  vinylStatus: 'unknown',
  notified: false,
  masterId,
});

/** A row of Discogs /masters/:id/versions */
const row = (id: number, released = `${THIS_YEAR}`, format = 'LP') => ({
  id,
  title: 'Return To Cookie Mountain',
  format,
  label: 'Interscope',
  country: 'UK',
  released,
});

/** A CD pressing released this year */
const cd = (id: number) => row(id, `${THIS_YEAR}`, 'CD');

const page = (rows: unknown[]) => ({
  data: { versions: rows, pagination: { pages: 1 } },
});

describe('WishlistService new pressings', () => {
  let files: Record<string, unknown>;
  let service: WishlistService;

  const alerts = () =>
    (files[NEW_RELEASES] as WishlistNewReleasesStore | undefined)?.releases ??
    [];
  /** Fetch a master's pressings now (as any feature would) */
  const fetchWith = async (
    masterId: number,
    rows: unknown[],
    alertOverride = false
  ) => {
    mockAxios.get.mockResolvedValueOnce(page(rows));
    return service.pressings.getPressings(masterId, {
      need: 'newest',
      maxAgeMs: 0,
      alertOverride,
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockAxios.get.mockReset();
    files = {
      'wishlist/settings.json': settings(),
      'wishlist/wishlist-items.json': {
        schemaVersion: 1,
        lastUpdated: 1,
        items: [wishlistItem(100)],
      },
      'wishlist/local-want-list.json': {
        schemaVersion: 1,
        items: [localWant(200)],
      },
    };
    const write = jest.fn(async (path: string, data: unknown) => {
      files[path] = JSON.parse(JSON.stringify(data));
    });
    const storage = {
      readJSON: jest.fn(async (path: string) =>
        files[path] === undefined
          ? null
          : JSON.parse(JSON.stringify(files[path]))
      ),
      writeJSON: write,
      writeJSONWithBackup: write,
      exists: jest.fn(async (path: string) => files[path] !== undefined),
      delete: jest.fn(async (path: string) => {
        delete files[path];
      }),
    } as unknown as FileStorage;
    const auth = {
      getDiscogsToken: jest.fn().mockResolvedValue('Discogs token=t'),
      getUserSettings: jest.fn().mockResolvedValue({
        discogs: { username: 'me' },
        lastfm: {},
      }),
    } as unknown as AuthService;
    service = new WishlistService(storage, auth);
  });

  it('raises an alert for a new pressing of a wishlist record', async () => {
    await fetchWith(100, [row(1)]);

    const { alerts: found } = await fetchWith(100, [row(1), row(2)]);

    expect(found).toHaveLength(1);
    expect(alerts()).toEqual([
      expect.objectContaining({
        id: '100-2',
        masterId: 100,
        releaseId: 2,
        artist: 'TV On The Radio',
        country: 'UK',
        source: 'wishlist',
        sourceItemId: 1000,
        coverImage: 'https://example.com/cover.jpg',
        dismissed: false,
      }),
    ]);
  });

  it('raises nothing for records nobody tracks', async () => {
    await fetchWith(999, [row(1)]);
    await fetchWith(999, [row(1), row(2)], true);

    expect(alerts()).toEqual([]);
  });

  it('keeps learning pressings but raises no alerts while tracking is off', async () => {
    files['wishlist/settings.json'] = settings({ enabled: false });
    await fetchWith(100, [row(1)]);

    await fetchWith(100, [row(1), row(2)]);
    expect(alerts()).toEqual([]);

    // The pressing is known now, so it is not flagged later either
    files['wishlist/settings.json'] = settings();
    await fetchWith(100, [row(1), row(2)]);
    expect(alerts()).toEqual([]);
  });

  it('raises alerts for a manual check even while tracking is off', async () => {
    files['wishlist/settings.json'] = settings({ enabled: false });
    await fetchWith(100, [row(1)]);

    await fetchWith(100, [row(1), row(2)], true);

    expect(alerts().map(r => r.id)).toEqual(['100-2']);
  });

  it('raises no alerts for want-list records when that tracking is off', async () => {
    files['wishlist/settings.json'] = settings({ trackLocalWantList: false });
    await fetchWith(200, [row(1)]);

    await fetchWith(200, [row(1), row(2)], true);

    expect(alerts()).toEqual([]);
  });

  it('never raises a dismissed alert again', async () => {
    await fetchWith(100, [row(1)]);
    await fetchWith(100, [row(1), row(2)]);
    await service.dismissNewRelease('100-2');
    // The catalogue forgets the pressing (e.g. restored from an older copy)
    const store = files[CATALOGUE] as DiscogsPressingsStore;
    delete store.releases[2];
    const reloaded = new WishlistService(
      (service as unknown as { fileStorage: FileStorage }).fileStorage,
      (service as unknown as { authService: AuthService }).authService
    );
    service = reloaded;

    await fetchWith(100, [row(1), row(2)]);

    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].dismissed).toBe(true);
  });

  it('keeps every alert and dismissal when they happen at once', async () => {
    await fetchWith(100, [row(1)]);
    await fetchWith(200, [row(21)]);
    await fetchWith(100, [row(1), row(2)]);

    await Promise.all([
      fetchWith(200, [row(21), row(3)]),
      service.dismissNewRelease('100-2'),
    ]);

    expect(alerts().map(r => [r.id, r.dismissed])).toEqual([
      ['100-2', true],
      ['200-3', false],
    ]);
  });

  describe('getMasterVersions', () => {
    it('reads the catalogue while the pressings are under a week old', async () => {
      mockAxios.get.mockResolvedValue(page([row(1), row(2, '2006')]));

      const first = await service.getMasterVersions(100);
      const second = await service.getMasterVersions(100);

      expect(mockAxios.get).toHaveBeenCalledTimes(1);
      expect(second).toEqual(first);
      expect(first.map(v => v.releaseId)).toEqual([1, 2]);
    });

    it('flags a new pressing seen by a wishlist sync fetch', async () => {
      await fetchWith(100, [row(1)]);
      const store = files[CATALOGUE] as DiscogsPressingsStore;
      store.masters[100].newestCheckedAt = Date.now() - 8 * DAY;
      store.masters[100].completeCheckedAt = Date.now() - 8 * DAY;
      service = new WishlistService(
        (service as unknown as { fileStorage: FileStorage }).fileStorage,
        (service as unknown as { authService: AuthService }).authService
      );
      mockAxios.get.mockResolvedValue(page([row(1), row(2)]));

      await service.getMasterVersions(100);

      expect(alerts().map(r => r.id)).toEqual(['100-2']);
    });
  });

  describe('vinyl older than the newest pressings', () => {
    /** Answers /masters/:id/versions by page: CD-only first page, vinyl on page 2 */
    const twoPages = () =>
      mockAxios.get.mockImplementation(
        async (_url: string, opts: { params: { page: number } }) =>
          opts.params.page === 1
            ? {
                data: {
                  versions: [row(1, '2020', 'CD')],
                  pagination: { pages: 2 },
                },
              }
            : {
                data: {
                  versions: [row(2, '1990', 'LP')],
                  pagination: { pages: 2 },
                },
              }
      );

    it('fetches every page when the newest pressings have no vinyl', async () => {
      twoPages();

      const versions = await service.getMasterVersions(100);

      expect(versions.some(v => v.hasVinyl)).toBe(true);
      // Then served from the catalogue
      mockAxios.get.mockClear();
      await service.getMasterVersions(100);
      expect(mockAxios.get).not.toHaveBeenCalled();
    });

    it('raises nothing for vinyl found by the full fetch of a first look', async () => {
      mockAxios.get.mockImplementation(
        async (_url: string, opts: { params: { page: number } }) => ({
          data: {
            versions:
              opts.params.page === 1
                ? [row(1, `${THIS_YEAR}`, 'CD')]
                : [row(2, `${THIS_YEAR}`, 'LP')],
            pagination: { pages: 2 },
          },
        })
      );

      await service.getMasterVersions(100);

      expect(alerts()).toEqual([]);
    });

    it('does not call a record CD-only when the page with its vinyl fails', async () => {
      mockAxios.get.mockImplementation(
        async (_url: string, opts: { params: { page: number } }) => {
          if (opts.params.page === 2) throw new Error('boom');
          return {
            data: {
              versions: [row(1, '2020', 'CD')],
              pagination: { pages: 2 },
            },
          };
        }
      );

      await expect(service.checkMasterVinyl(100)).rejects.toThrow();
      // The versions list still shows what is known
      expect(
        (await service.getMasterVersions(100)).map(v => v.releaseId)
      ).toEqual([1]);
    });

    it('keeps the saved status when a sync cannot tell', async () => {
      mockAxios.get.mockImplementation(
        async (url: string, opts: { params: { page: number } }) => {
          if (url.startsWith('/users/')) {
            return {
              data: {
                pagination: { pages: 1, items: 1 },
                wants: [
                  {
                    id: 1000,
                    basic_information: { id: 1000, master_id: 100 },
                  },
                ],
              },
            };
          }
          if (opts.params.page === 2) throw new Error('boom');
          return {
            data: {
              versions: [row(1, '2020', 'CD')],
              pagination: { pages: 2 },
            },
          };
        }
      );

      await service.syncWishlist('me', true);

      const [saved] = (
        files['wishlist/wishlist-items.json'] as {
          items: EnrichedWishlistItem[];
        }
      ).items;
      expect(saved.vinylStatus).toBe('has_vinyl');
    });

    it('stops at the newest pressings when they include vinyl', async () => {
      mockAxios.get.mockResolvedValue({
        data: { versions: [row(1)], pagination: { pages: 5 } },
      });

      await service.getMasterVersions(100);

      expect(mockAxios.get).toHaveBeenCalledTimes(1);
    });
  });

  describe('wishlist items', () => {
    const savedItems = () =>
      (files['wishlist/wishlist-items.json'] as { items: unknown[] }).items;

    it('takes their pressings from the catalogue, not the saved file', async () => {
      await fetchWith(100, [row(1), row(2, '2006', 'CD')]);
      // A copy saved by an older version, after the catalogue was made
      (savedItems()[0] as EnrichedWishlistItem).vinylVersions = [
        {
          releaseId: 999,
          title: 'Stale',
          format: ['LP'],
          label: 'Old',
          country: 'US',
          year: 2006,
          hasVinyl: true,
        },
      ];

      const [item] = await service.getWishlistItems();

      expect(item.vinylVersions.map(v => v.releaseId)).toEqual([1, 2]);
    });

    it('shows vinyl once the catalogue knows a vinyl pressing', async () => {
      (savedItems()[0] as EnrichedWishlistItem).vinylStatus = 'cd_only';
      await fetchWith(100, [row(1)]);

      const [item] = await service.getWishlistItems();

      expect(item.vinylStatus).toBe('has_vinyl');
    });

    it('are still listed when the catalogue cannot be read', async () => {
      // Exists but unreadable
      files[CATALOGUE] = null;

      const items = await service.getWishlistItems();

      expect(items.map(i => [i.masterId, i.vinylStatus])).toEqual([
        [100, 'has_vinyl'],
      ]);
    });

    it('keeps the saved status when the catalogue knows no vinyl', async () => {
      await fetchWith(100, [row(1, '2020', 'CD')]);

      const [item] = await service.getWishlistItems();

      expect(item.vinylStatus).toBe('has_vinyl');
    });

    it('are saved by a sync without their pressings', async () => {
      mockAxios.get.mockImplementation(async (url: string) =>
        url.startsWith('/users/')
          ? {
              data: {
                pagination: { pages: 1, items: 1 },
                wants: [
                  {
                    id: 1000,
                    date_added: '2026-01-01T00:00:00Z',
                    basic_information: {
                      id: 1000,
                      master_id: 100,
                      title: 'Return To Cookie Mountain',
                      artists: [{ name: 'TV On The Radio' }],
                    },
                  },
                ],
              },
            }
          : // Each record its own pressing
            page([row(Number(url.split('/')[2]))])
      );

      await service.syncWishlist('me', true);

      const [saved] = savedItems() as EnrichedWishlistItem[];
      expect(saved.vinylStatus).toBe('has_vinyl');
      expect(saved).not.toHaveProperty('vinylVersions');
      const [item] = await service.getWishlistItems();
      expect(item.vinylVersions.map(v => v.releaseId)).toEqual([100]);
    });
  });

  describe('checkForNewReleases', () => {
    const pagedRows = () =>
      mockAxios.get.mockImplementation(
        async (url: string, opts: { params: { page: number } }) => ({
          data: {
            versions: [row(Number(url.split('/')[2]) + opts.params.page)],
            pagination: { pages: 2 },
          },
        })
      );

    it('fetches every page of a record not fetched in full for 30 days', async () => {
      pagedRows();

      await service.checkForNewReleases(true);

      // Two masters, two pages each
      expect(mockAxios.get).toHaveBeenCalledTimes(4);
    });

    it('fetches only the newest page once fetched in full this month', async () => {
      files[CATALOGUE] = {
        schemaVersion: 1,
        releases: {},
        masters: {
          100: {
            baselineSince: 1,
            newestCheckedAt: Date.now() - 8 * DAY,
            completeCheckedAt: Date.now() - 10 * DAY,
          },
          200: {
            baselineSince: 1,
            newestCheckedAt: Date.now() - 8 * DAY,
            completeCheckedAt: Date.now() - 10 * DAY,
          },
        },
      } satisfies DiscogsPressingsStore;
      pagedRows();

      await service.checkForNewReleases(true);

      expect(mockAxios.get).toHaveBeenCalledTimes(2);
    });

    it('skips records fetched in the last week and compares the rest', async () => {
      await fetchWith(100, [row(1)]);
      await fetchWith(200, [row(21)]);
      const store = files[CATALOGUE] as DiscogsPressingsStore;
      store.masters[200].newestCheckedAt = Date.now() - 8 * DAY;
      store.masters[200].completeCheckedAt = Date.now() - 8 * DAY;
      service = new WishlistService(
        (service as unknown as { fileStorage: FileStorage }).fileStorage,
        (service as unknown as { authService: AuthService }).authService
      );
      mockAxios.get.mockReset();
      mockAxios.get.mockResolvedValue(page([row(21), row(3)]));

      const found = await service.checkForNewReleases(true);

      expect(mockAxios.get).toHaveBeenCalledTimes(1);
      expect(mockAxios.get).toHaveBeenCalledWith(
        '/masters/200/versions',
        expect.anything()
      );
      expect(found.map(r => r.id)).toEqual(['200-3']);
      expect(
        (files[NEW_RELEASES] as WishlistNewReleasesStore).lastCheck
      ).toBeGreaterThan(0);
    });

    it('only learns the pressings of a record it has never fetched', async () => {
      mockAxios.get.mockResolvedValue(page([row(1, '2006'), row(2)]));

      const found = await service.checkForNewReleases(true);

      expect(found).toEqual([]);
      expect(alerts()).toEqual([]);
      const store = files[CATALOGUE] as DiscogsPressingsStore;
      expect(store.masters[100].baselineSince).toEqual(expect.any(Number));
      expect(store.masters[200].baselineSince).toEqual(expect.any(Number));
    });
  });

  describe('checking every record now', () => {
    it('runs one check at a time when two start together', async () => {
      await fetchWith(100, [row(1)]);
      await fetchWith(200, [row(21)]);
      mockAxios.get.mockReset();
      mockAxios.get.mockImplementation(async (url: string) =>
        page([row(url === '/masters/100/versions' ? 1 : 21)])
      );

      const [first, second] = await Promise.all([
        service.checkForNewReleases(true, { everyRecord: true }),
        service.checkForNewReleases(true, { everyRecord: true }),
      ]);

      // Two tracked records, fetched once each
      expect(mockAxios.get).toHaveBeenCalledTimes(2);
      expect(second).toEqual([]);
      expect(first).toEqual([]);
    });

    it('covers want-list records too, without alerts when their tracking is off', async () => {
      files['wishlist/settings.json'] = settings({ trackLocalWantList: false });
      await fetchWith(100, [row(1)]);
      await fetchWith(200, [row(21)]);
      mockAxios.get.mockReset();
      mockAxios.get.mockImplementation(async (url: string) =>
        url === '/masters/100/versions'
          ? page([row(1)])
          : page([row(21), row(3)])
      );

      await service.checkForNewReleases(true, { everyRecord: true });

      expect(mockAxios.get).toHaveBeenCalledWith(
        '/masters/200/versions',
        expect.anything()
      );
      expect(alerts()).toEqual([]);
    });

    it('fetches records checked this week too, in one pass', async () => {
      await fetchWith(100, [row(1)]);
      await fetchWith(200, [row(21)]);
      files['wishlist/new-release-sync-status.json'] = {
        status: 'completed',
        lastCheckedIndex: 1,
        totalMasters: 2,
        mastersProcessed: 0,
        newReleasesFound: 0,
        progress: 100,
      };
      mockAxios.get.mockReset();
      mockAxios.get.mockImplementation(async (url: string) =>
        url === '/masters/100/versions'
          ? page([row(1), row(2)])
          : page([row(21)])
      );

      const found = await service.checkForNewReleases(true, {
        everyRecord: true,
      });

      expect(mockAxios.get).toHaveBeenCalledTimes(2);
      expect(found.map(r => r.id)).toEqual(['100-2']);
      expect((await service.getNewReleaseSyncStatus()).lastCheckedIndex).toBe(
        0
      );
    });
  });

  describe('getPressingsSummary', () => {
    it('separates tracked records from seller lookups', async () => {
      await fetchWith(100, [row(1), row(2, '2006', 'CD')]);
      await service.pressings.noteReleaseMaster(5, 999);
      await service.pressings.noteReleaseMaster(6, 999);
      await service.pressings.noteReleaseMaster(7, 998);

      const summary = await service.getPressingsSummary();

      expect(summary.tracked).toEqual({
        records: 2,
        fetchedInFull: 1,
        fullFetchDue: 1,
        nextFullFetchAt: expect.any(Number),
        newestCheckedThisWeek: 1,
        releases: 2,
        releasesWithDetails: 2,
      });
      expect(summary.tracked.nextFullFetchAt).toBeGreaterThan(
        Date.now() + 29 * DAY
      );
      expect(summary.sellerLookups).toEqual({ albums: 2, releases: 3 });
    });
  });
  describe('the first vinyl of a monitored album', () => {
    const MONITORING = 'wishlist/local-want-list.json';
    const monitored = () =>
      (files[MONITORING] as { items: LocalWantItem[] }).items;

    beforeEach(() => {
      monitored()[0].vinylStatus = 'cd_only';
    });

    it('marks the alert as the first vinyl', async () => {
      await fetchWith(200, [cd(1)]);

      await fetchWith(200, [cd(1), row(2)]);

      expect(alerts().map(r => [r.id, r.firstVinyl])).toEqual([
        ['200-2', true],
      ]);
    });

    it('is not the first when a vinyl pressing was already known', async () => {
      await fetchWith(200, [row(1)]);

      await fetchWith(200, [row(1), row(2)]);

      expect(alerts().map(r => [r.id, !!r.firstVinyl])).toEqual([
        ['200-2', false],
      ]);
    });

    it('is not the first when the card already showed vinyl', async () => {
      monitored()[0].vinylStatus = 'has_vinyl';
      await fetchWith(200, [cd(1)]);

      await fetchWith(200, [cd(1), row(2)]);

      expect(alerts().map(r => !!r.firstVinyl)).toEqual([false]);
    });

    it('is never set for a record only on the Discogs wishlist', async () => {
      await fetchWith(100, [cd(1)]);

      await fetchWith(100, [cd(1), row(2)]);

      expect(alerts().map(r => [r.id, !!r.firstVinyl])).toEqual([
        ['100-2', false],
      ]);
    });

    it('shows on the Monitoring card as soon as the pressing is seen', async () => {
      await fetchWith(200, [cd(1)]);
      expect((await service.getMonitoredAlbums())[0].vinylStatus).toBe(
        'cd_only'
      );

      await fetchWith(200, [cd(1), row(2)]);

      expect((await service.getMonitoredAlbums())[0].vinylStatus).toBe(
        'has_vinyl'
      );
    });

    it('lists the Monitoring card when the catalogue cannot be read', async () => {
      files[CATALOGUE] = null;

      const items = await service.getMonitoredAlbums();

      expect(items.map(i => [i.id, i.vinylStatus])).toEqual([
        ['local-200', 'cd_only'],
      ]);
    });

    it('is left by Dismiss all, until dismissed on its own', async () => {
      await fetchWith(100, [cd(1)]);
      await fetchWith(200, [cd(11)]);
      await fetchWith(100, [cd(1), row(2)]);
      await fetchWith(200, [cd(11), row(12)]);

      expect(await service.dismissAllNewReleases()).toBe(1);
      expect(alerts().map(r => [r.id, r.dismissed])).toEqual([
        ['100-2', true],
        ['200-12', false],
      ]);

      await service.dismissNewRelease('200-12');
      expect(alerts().every(r => r.dismissed)).toBe(true);
    });

    describe('vinyl arrivals (the bell)', () => {
      it('are handed over until seen', async () => {
        await fetchWith(200, [cd(1)]);
        await fetchWith(200, [cd(1), row(2), row(3)]);

        const pending = await service.checkVinylArrivals();
        expect(pending.map(r => r.id)).toEqual(['200-2', '200-3']);
        // Not yet seen: a lost answer is handed over again
        expect((await service.checkVinylArrivals()).map(r => r.id)).toEqual([
          '200-2',
          '200-3',
        ]);

        await service.markNewReleasesAsNotified(['200-2', '200-3']);
        expect(await service.checkVinylArrivals()).toEqual([]);
        expect(alerts().every(r => r.notified)).toBe(true);
      });

      it('are not handed over while vinyl notifications are off', async () => {
        await fetchWith(200, [cd(1)]);
        await fetchWith(200, [cd(1), row(2)]);
        files['wishlist/settings.json'] = {
          ...settings(),
          notifyOnVinylAvailable: false,
        };

        expect(await service.checkVinylArrivals()).toEqual([]);
      });

      it('skip one already dismissed', async () => {
        await fetchWith(200, [cd(1)]);
        await fetchWith(200, [cd(1), row(2), row(3)]);
        await service.dismissNewRelease('200-2');

        expect((await service.checkVinylArrivals()).map(r => r.id)).toEqual([
          '200-3',
        ]);
      });
    });

    describe('found some other way than a new pressing', () => {
      const firstVinylAlerts = () =>
        alerts()
          .filter(r => r.firstVinyl)
          .map(r => r.id);

      it('raises it when a seller lookup saw the pressing first', async () => {
        await fetchWith(200, [cd(1)]);
        // Known by id only, so the next fetch doesn't count it as new
        await service.pressings.noteReleaseMaster(2, 200);
        await fetchWith(200, [cd(1), row(2)]);
        expect(firstVinylAlerts()).toEqual([]);

        const pending = await service.checkVinylArrivals();

        expect(pending.map(r => [r.id, r.source, r.sourceItemId])).toEqual([
          ['200-2', 'local_want', 'local-200'],
        ]);
        expect(monitored()[0].vinylStatus).toBe('has_vinyl');
      });

      it('raises it while new-release tracking is off', async () => {
        files['wishlist/settings.json'] = settings({ enabled: false });
        await fetchWith(200, [cd(1)]);
        await fetchWith(200, [cd(1), row(2)]);
        expect(alerts()).toEqual([]);

        expect((await service.checkVinylArrivals()).map(r => r.id)).toEqual([
          '200-2',
        ]);
      });

      it('raises it on the first look at an album the card called CD only', async () => {
        await fetchWith(200, [row(2, '2019'), cd(1)]);

        expect((await service.checkVinylArrivals()).map(r => r.id)).toEqual([
          '200-2',
        ]);
      });

      it('raises it once, and not again after it is dismissed', async () => {
        await fetchWith(200, [row(2)]);
        await service.checkVinylArrivals();
        await service.dismissNewRelease('200-2');
        monitored()[0].vinylStatus = 'cd_only';

        expect(await service.checkVinylArrivals()).toEqual([]);
        expect(alerts()).toHaveLength(1);
      });

      it('raises it next time when saving the alert failed', async () => {
        await fetchWith(200, [row(2)]);
        const storage = (service as unknown as { fileStorage: FileStorage })
          .fileStorage as unknown as { writeJSONWithBackup: jest.Mock };
        const save = storage.writeJSONWithBackup.getMockImplementation()!;
        storage.writeJSONWithBackup.mockImplementationOnce(
          async (path: string, data: unknown) => {
            if (path === NEW_RELEASES) throw new Error('disk full');
            return save(path, data);
          }
        );

        await expect(service.checkVinylArrivals()).rejects.toThrow('disk full');

        expect((await service.checkVinylArrivals()).map(r => r.id)).toEqual([
          '200-2',
        ]);
      });

      it('only updates a card that never said CD only', async () => {
        monitored()[0].vinylStatus = 'unknown';
        await fetchWith(200, [row(2)]);

        expect(await service.checkVinylArrivals()).toEqual([]);
        expect(alerts()).toEqual([]);
        expect(monitored()[0].vinylStatus).toBe('has_vinyl');
      });
    });

    it('is not the first for a card that never said CD only', async () => {
      monitored()[0].vinylStatus = 'unknown';
      await fetchWith(200, [cd(1)]);

      await fetchWith(200, [cd(1), row(2)]);

      expect(alerts().map(r => !!r.firstVinyl)).toEqual([false]);
    });

    it('keeps an album removed while the list was being checked', async () => {
      let answer: (value: unknown) => void = () => undefined;
      mockAxios.get.mockReturnValueOnce(
        new Promise(resolve => {
          answer = resolve;
        })
      );
      const checking = service.checkLocalWantListForVinyl();
      await new Promise(resolve => setTimeout(resolve, 0));

      await service.removeFromLocalWantList('local-200');
      answer(page([row(2)]));
      await checking;

      expect(monitored()).toEqual([]);
    });
  });

  describe('moveMonitoredToDiscogs', () => {
    const MONITORING = 'wishlist/local-want-list.json';
    const monitored = () =>
      (files[MONITORING] as { items: LocalWantItem[] }).items;
    const savedItems = () =>
      (
        files['wishlist/wishlist-items.json'] as {
          items: EnrichedWishlistItem[];
        }
      ).items;
    const want = {
      data: {
        id: 555,
        date_added: '2026-11-28T10:00:00-08:00',
        basic_information: {
          id: 3,
          master_id: 200,
          title: 'Tennessee',
          year: THIS_YEAR,
          cover_image: 'https://example.com/lp.jpg',
          artists: [{ name: 'Lucero' }],
          genres: ['Rock'],
          styles: ['Alt-Country'],
        },
      },
    };

    it('adds the newest vinyl pressing to the Discogs wishlist and stops monitoring', async () => {
      await fetchWith(200, [row(3), cd(2), row(1, '2019')]);
      mockAxios.put.mockResolvedValueOnce(want);

      const result = await service.moveMonitoredToDiscogs('local-200');

      expect(result).toEqual({ releaseId: 3, alreadyOnWishlist: false });
      expect(mockAxios.put).toHaveBeenCalledWith(
        '/users/me/wants/3',
        {},
        expect.anything()
      );
      expect(monitored()).toEqual([]);
      expect(savedItems().map(i => [i.id, i.masterId, i.releaseId])).toEqual([
        [1000, 100, 1000],
        [555, 200, 3],
      ]);
      const [, added] = await service.getWishlistItems();
      expect(added).toEqual(
        expect.objectContaining({
          artist: 'Lucero',
          title: 'Tennessee',
          coverImage: 'https://example.com/lp.jpg',
          vinylStatus: 'has_vinyl',
          genres: ['Rock'],
          styles: ['Alt-Country'],
        })
      );
    });

    it('only stops monitoring an album already on the Discogs wishlist', async () => {
      monitored()[0].masterId = 100;
      await fetchWith(100, [row(1)]);

      const result = await service.moveMonitoredToDiscogs('local-200');

      expect(result).toEqual({ releaseId: 1000, alreadyOnWishlist: true });
      expect(mockAxios.put).not.toHaveBeenCalled();
      expect(monitored()).toEqual([]);
      expect(savedItems()).toHaveLength(1);
    });

    it('keeps monitoring when no vinyl pressing is known', async () => {
      await fetchWith(200, [cd(1)]);

      await expect(service.moveMonitoredToDiscogs('local-200')).rejects.toThrow(
        /no vinyl/i
      );
      expect(mockAxios.put).not.toHaveBeenCalled();
      expect(monitored()).toHaveLength(1);
    });

    it('keeps monitoring when Discogs refuses', async () => {
      await fetchWith(200, [row(3)]);
      mockAxios.put.mockRejectedValueOnce(new Error('429'));

      await expect(service.moveMonitoredToDiscogs('local-200')).rejects.toThrow(
        '429'
      );
      expect(monitored()).toHaveLength(1);
      expect(savedItems()).toHaveLength(1);
    });

    it('keeps a record moved while a wishlist sync is running', async () => {
      await fetchWith(200, [row(3)]);
      let answer: (value: unknown) => void = () => undefined;
      const wantsPage = new Promise(resolve => {
        answer = resolve;
      });
      mockAxios.get.mockImplementation((url: string) =>
        url.includes('/wants') ? wantsPage : Promise.resolve(page([row(1)]))
      );
      const sync = service.syncWishlist('me');
      await new Promise(resolve => setTimeout(resolve, 0));

      mockAxios.put.mockResolvedValueOnce(want);
      await service.moveMonitoredToDiscogs('local-200');
      // Discogs's list as fetched before the record was added
      answer({
        data: {
          pagination: { pages: 1, items: 1 },
          wants: [
            {
              id: 1000,
              date_added: '2026-01-01T00:00:00Z',
              basic_information: {
                id: 1000,
                master_id: 100,
                title: 'Return To Cookie Mountain',
                artists: [{ name: 'TV On The Radio' }],
              },
            },
          ],
        },
      });
      await sync;

      expect(savedItems().map(i => i.releaseId)).toEqual([1000, 3]);
    });

    it('saves a record once when it was moved twice during a sync', async () => {
      const again: LocalWantItem = { ...monitored()[0], id: 'local-again' };
      monitored().push(again);
      await fetchWith(200, [row(3)]);
      let answer: (value: unknown) => void = () => undefined;
      const wantsPage = new Promise(resolve => {
        answer = resolve;
      });
      mockAxios.get.mockImplementation((url: string) =>
        url.includes('/wants') ? wantsPage : Promise.resolve(page([row(1)]))
      );
      const sync = service.syncWishlist('me');
      await new Promise(resolve => setTimeout(resolve, 0));
      mockAxios.put.mockResolvedValue(want);

      await Promise.all([
        service.moveMonitoredToDiscogs('local-200'),
        service.moveMonitoredToDiscogs('local-again'),
      ]);
      answer({ data: { pagination: { pages: 1, items: 0 }, wants: [] } });
      await sync;

      expect(savedItems().map(i => i.releaseId)).toEqual([3]);
    });

    it('keeps both records when two are moved at once', async () => {
      const second: LocalWantItem = {
        ...monitored()[0],
        id: 'local-300',
        masterId: 300,
      };
      monitored().push(second);
      await fetchWith(200, [row(3)]);
      await fetchWith(300, [row(4)]);
      mockAxios.put.mockResolvedValueOnce(want).mockResolvedValueOnce({
        data: { ...want.data, id: 556, basic_information: { id: 4 } },
      });

      await Promise.all([
        service.moveMonitoredToDiscogs('local-200'),
        service.moveMonitoredToDiscogs('local-300'),
      ]);

      expect(
        savedItems()
          .map(i => i.releaseId)
          .sort()
      ).toEqual([1000, 3, 4]);
      expect(monitored()).toEqual([]);
    });

    it('is refused for an album not being monitored', async () => {
      await expect(service.moveMonitoredToDiscogs('nope')).rejects.toThrow(
        /not monitored/i
      );
    });
  });
});
