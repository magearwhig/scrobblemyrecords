import * as fs from 'fs/promises';

import { MappingService } from '../../src/backend/services/mappingService';
import { FileStorage } from '../../src/backend/utils/fileStorage';
import { AlbumMapping, ArtistMapping } from '../../src/shared/types';

describe('MappingService', () => {
  let service: MappingService;
  let fileStorage: FileStorage;
  const testDataDir = './test-data-mapping-service';

  // Factory functions for test data
  const createAlbumMapping = (
    overrides: Partial<AlbumMapping> = {}
  ): AlbumMapping => ({
    historyArtist: 'Test Artist',
    historyAlbum: 'Test Album',
    collectionId: 123,
    collectionArtist: 'Test Artist (Discogs)',
    collectionAlbum: 'Test Album (Vinyl)',
    createdAt: Date.now(),
    ...overrides,
  });

  const createArtistMapping = (
    overrides: Partial<ArtistMapping> = {}
  ): ArtistMapping => ({
    historyArtist: 'Test Artist',
    collectionArtist: 'Test Artist (Discogs)',
    createdAt: Date.now(),
    ...overrides,
  });

  beforeEach(async () => {
    fileStorage = new FileStorage(testDataDir);
    await fileStorage.ensureDataDir();
    service = new MappingService(fileStorage);
  });

  afterEach(async () => {
    try {
      await fs.rm(testDataDir, { recursive: true, force: true });
    } catch {
      // Ignore errors if directory doesn't exist
    }
  });

  describe('loadMappings', () => {
    it('should load empty mappings when no files exist', async () => {
      // Act
      await service.loadMappings();
      const albumMappings = await service.getAllAlbumMappings();
      const artistMappings = await service.getAllArtistMappings();

      // Assert
      expect(albumMappings).toEqual([]);
      expect(artistMappings).toEqual([]);
    });

    it('should load album mappings from file', async () => {
      // Arrange
      const mappings: AlbumMapping[] = [
        createAlbumMapping({
          historyArtist: 'Artist1',
          historyAlbum: 'Album1',
        }),
        createAlbumMapping({
          historyArtist: 'Artist2',
          historyAlbum: 'Album2',
        }),
      ];
      await fileStorage.writeJSON('mappings/album-mappings.json', mappings);

      // Act
      await service.loadMappings();
      const result = await service.getAllAlbumMappings();

      // Assert
      expect(result).toHaveLength(2);
      expect(result[0].historyArtist).toBe('Artist1');
      expect(result[1].historyArtist).toBe('Artist2');
    });

    it('should load artist mappings from file', async () => {
      // Arrange
      const mappings: ArtistMapping[] = [
        createArtistMapping({ historyArtist: 'Artist1' }),
        createArtistMapping({ historyArtist: 'Artist2' }),
      ];
      await fileStorage.writeJSON(
        'mappings/history-artist-mappings.json',
        mappings
      );

      // Act
      await service.loadMappings();
      const result = await service.getAllArtistMappings();

      // Assert
      expect(result).toHaveLength(2);
      expect(result[0].historyArtist).toBe('Artist1');
      expect(result[1].historyArtist).toBe('Artist2');
    });

    it('should only load mappings once (caching)', async () => {
      // Arrange
      const mappings: AlbumMapping[] = [
        createAlbumMapping({ historyArtist: 'Original' }),
      ];
      await fileStorage.writeJSON('mappings/album-mappings.json', mappings);

      // Act - Load first time
      await service.loadMappings();

      // Write new data to file
      const newMappings: AlbumMapping[] = [
        createAlbumMapping({ historyArtist: 'New' }),
      ];
      await fileStorage.writeJSON('mappings/album-mappings.json', newMappings);

      // Load again - should use cached data
      await service.loadMappings();
      const result = await service.getAllAlbumMappings();

      // Assert - should still have old data
      expect(result[0].historyArtist).toBe('Original');
    });
  });

  describe('addAlbumMapping', () => {
    it('should add a new album mapping', async () => {
      // Arrange
      const mapping = {
        historyArtist: 'Pink Floyd',
        historyAlbum: 'Dark Side of the Moon',
        collectionId: 456,
        collectionArtist: 'Pink Floyd',
        collectionAlbum: 'The Dark Side Of The Moon',
      };

      // Act
      await service.addAlbumMapping(mapping);
      const result = await service.getAlbumMapping(
        mapping.historyArtist,
        mapping.historyAlbum
      );

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionId).toBe(456);
      expect(result!.createdAt).toBeDefined();
    });

    it('should update existing album mapping', async () => {
      // Arrange
      const mapping = {
        historyArtist: 'Artist',
        historyAlbum: 'Album',
        collectionId: 100,
        collectionArtist: 'Artist',
        collectionAlbum: 'Album V1',
      };

      // Act
      await service.addAlbumMapping(mapping);
      await service.addAlbumMapping({ ...mapping, collectionId: 200 });
      const result = await service.getAlbumMapping('Artist', 'Album');

      // Assert - should have updated value
      expect(result!.collectionId).toBe(200);
    });

    it('should persist album mapping to disk', async () => {
      // Arrange
      const mapping = {
        historyArtist: 'Persisted Artist',
        historyAlbum: 'Persisted Album',
        collectionId: 789,
        collectionArtist: 'Persisted Artist',
        collectionAlbum: 'Persisted Album',
      };

      // Act
      await service.addAlbumMapping(mapping);

      // Create new service instance to test persistence
      const newService = new MappingService(fileStorage);
      const result = await newService.getAlbumMapping(
        mapping.historyArtist,
        mapping.historyAlbum
      );

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionId).toBe(789);
    });
  });

  describe('addAlbumMappings (merging album versions)', () => {
    const A = 'the go-betweens';
    const unlinked = (historyAlbum: string, collectionAlbum: string) => ({
      historyArtist: A,
      historyAlbum,
      collectionId: 0,
      collectionArtist: A,
      collectionAlbum,
    });

    it('should store several mappings with a single save', async () => {
      const saveSpy = jest.spyOn(fileStorage, 'writeJSONWithBackup');

      const added = await service.addAlbumMappings([
        unlinked('live', 'studio'),
        unlinked('demo', 'studio'),
      ]);

      expect(added).toBe(2);
      expect(await service.getAllAlbumMappings()).toHaveLength(2);
      // One write per store (album + artist)
      expect(saveSpy).toHaveBeenCalledTimes(2);
    });

    it('should resolve a target that is itself mapped (one hop)', async () => {
      await service.addAlbumMapping(unlinked('b', 'a'));
      await service.addAlbumMapping(unlinked('c', 'b'));

      expect((await service.getAlbumMapping(A, 'c'))?.collectionAlbum).toBe(
        'a'
      );
    });

    it('should re-point mappings whose target becomes mapped', async () => {
      await service.addAlbumMapping(unlinked('c', 'b'));
      await service.addAlbumMapping(unlinked('b', 'a'));

      expect((await service.getAlbumMapping(A, 'b'))?.collectionAlbum).toBe(
        'a'
      );
      expect((await service.getAlbumMapping(A, 'c'))?.collectionAlbum).toBe(
        'a'
      );
    });

    it('should reverse an earlier merge when merging back the other way', async () => {
      await service.addAlbumMapping(unlinked('b', 'a'));
      await service.addAlbumMapping(unlinked('a', 'b'));

      expect(await service.getAlbumMapping(A, 'b')).toBeNull();
      expect((await service.getAlbumMapping(A, 'a'))?.collectionAlbum).toBe(
        'b'
      );
    });

    it('should resolve a chained batch to the final target', async () => {
      await service.addAlbumMappings([
        unlinked('a', 'b'),
        unlinked('b', 'c'),
        unlinked('c', 'd'),
      ]);

      for (const album of ['a', 'b', 'c']) {
        expect((await service.getAlbumMapping(A, album))?.collectionAlbum).toBe(
          'd'
        );
      }
    });

    it('should never redirect an explicit collection link', async () => {
      await service.addAlbumMapping(unlinked('a', 'b'));
      await service.addAlbumMapping({
        historyArtist: A,
        historyAlbum: 'b',
        collectionId: 7,
        collectionArtist: A,
        collectionAlbum: 'a',
      });

      for (const album of ['a', 'b']) {
        expect(await service.getAlbumMapping(A, album)).toMatchObject({
          collectionId: 7,
          collectionAlbum: 'a',
        });
      }
      expect(
        await service.getAllAlbumMappingsForCollection(A, 'a')
      ).toHaveLength(2);
    });

    it('should flatten chains when loading imported data', async () => {
      await fileStorage.writeJSON('mappings/album-mappings.json', {
        schemaVersion: 1,
        mappings: [
          { ...unlinked('a', 'b'), createdAt: 1 },
          { ...unlinked('b', 'c'), createdAt: 1 },
        ],
      });

      const fresh = new MappingService(fileStorage);
      expect((await fresh.getAlbumMapping(A, 'a'))?.collectionAlbum).toBe('c');
    });

    it('should keep a linked self-mapping because it records ownership', async () => {
      await service.addAlbumMapping({
        historyArtist: A,
        historyAlbum: 'tallulah',
        collectionId: 42,
        collectionArtist: 'The Go-Betweens',
        collectionAlbum: 'Tallulah',
      });

      expect((await service.getAlbumMapping(A, 'tallulah'))?.collectionId).toBe(
        42
      );
    });

    it('should propagate ownership to merged versions when the album becomes owned', async () => {
      await service.addAlbumMapping(unlinked('studio (live)', 'studio'));
      await service.addAlbumMapping({
        historyArtist: A,
        historyAlbum: 'studio',
        collectionId: 7,
        collectionArtist: 'The Go-Betweens',
        collectionAlbum: 'Studio',
      });

      expect(await service.getAlbumMapping(A, 'studio (live)')).toMatchObject({
        collectionId: 7,
        collectionAlbum: 'Studio',
      });
    });

    it('should copy the collection link when merging into an owned album', async () => {
      await service.addAlbumMapping({
        historyArtist: A,
        historyAlbum: 'studio',
        collectionId: 7,
        collectionArtist: 'The Go-Betweens',
        collectionAlbum: 'Studio',
      });
      await service.addAlbumMapping(unlinked('studio (live)', 'studio'));

      expect(await service.getAlbumMapping(A, 'studio (live)')).toMatchObject({
        collectionId: 7,
        collectionAlbum: 'Studio',
      });
    });
  });

  describe('collection reverse lookups', () => {
    it('should ignore unlinked mappings', async () => {
      await service.addAlbumMapping({
        historyArtist: 'artist',
        historyAlbum: 'album (live)',
        collectionId: 0,
        collectionArtist: 'Artist',
        collectionAlbum: 'Album',
      });

      expect(
        await service.getAlbumMappingForCollection('Artist', 'Album')
      ).toBeNull();
      expect(
        await service.getAllAlbumMappingsForCollection('Artist', 'Album')
      ).toEqual([]);
    });
  });

  describe('addArtistMapping', () => {
    it('should add a new artist mapping', async () => {
      // Arrange
      const mapping = {
        historyArtist: 'Beatles',
        collectionArtist: 'The Beatles',
      };

      // Act
      await service.addArtistMapping(mapping);
      const result = await service.getArtistMapping(mapping.historyArtist);

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionArtist).toBe('The Beatles');
      expect(result!.createdAt).toBeDefined();
    });

    it('should update existing artist mapping', async () => {
      // Arrange
      const mapping = {
        historyArtist: 'Some Artist',
        collectionArtist: 'Original Name',
      };

      // Act
      await service.addArtistMapping(mapping);
      await service.addArtistMapping({
        ...mapping,
        collectionArtist: 'Updated Name',
      });
      const result = await service.getArtistMapping('Some Artist');

      // Assert
      expect(result!.collectionArtist).toBe('Updated Name');
    });

    it('should persist artist mapping to disk', async () => {
      // Arrange
      const mapping = {
        historyArtist: 'Persisted',
        collectionArtist: 'Persisted Collection',
      };

      // Act
      await service.addArtistMapping(mapping);

      // Create new service instance
      const newService = new MappingService(fileStorage);
      const result = await newService.getArtistMapping(mapping.historyArtist);

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionArtist).toBe('Persisted Collection');
    });
  });

  describe('setAlbumMappingSameArtist (a link between different artists)', () => {
    const planets = createAlbumMapping({
      historyArtist: 'john williams/boston pops',
      historyAlbum: 'the planets',
      collectionId: 5607050,
      collectionArtist: 'Gustav Holst, London Symphony Orchestra',
      collectionAlbum: 'The Planets, Opus 32',
    });

    it('marks a link as between different artists and keeps it', async () => {
      await service.addAlbumMapping(planets);

      const found = await service.setAlbumMappingSameArtist(
        'John Williams/Boston Pops',
        'The Planets',
        false
      );

      expect(found).toBe(true);
      const [stored] = await service.getAllAlbumMappings();
      expect(stored.sameArtist).toBe(false);
      expect(stored.collectionId).toBe(5607050);
      // Saved
      const reloaded = new MappingService(fileStorage);
      expect((await reloaded.getAllAlbumMappings())[0].sameArtist).toBe(false);
    });

    it('marking it the same artist again goes back to the default', async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      await service.setAlbumMappingSameArtist(
        planets.historyArtist,
        planets.historyAlbum,
        true
      );

      const [stored] = await service.getAllAlbumMappings();
      expect(stored.sameArtist).toBeUndefined();
    });

    it('is false for a link that does not exist', async () => {
      expect(
        await service.setAlbumMappingSameArtist('nobody', 'nothing', false)
      ).toBe(false);
    });

    it('an album version merged into the link keeps it between different artists', async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      // The deluxe edition's plays merge into the linked album
      await service.addAlbumMapping({
        historyArtist: 'john williams/boston pops',
        historyAlbum: 'the planets (deluxe)',
        collectionId: 0,
        collectionArtist: 'john williams/boston pops',
        collectionAlbum: 'the planets',
      });

      const deluxe = (await service.getAllAlbumMappings()).find(
        m => m.historyAlbum === 'the planets (deluxe)'
      );
      expect(deluxe?.collectionId).toBe(5607050);
      expect(deluxe?.sameArtist).toBe(false);
    });

    it('linking the same plays to the same record again keeps the answer', async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      // e.g. merging album versions on the artist page rewrites every link
      await service.addAlbumMappings([{ ...planets }]);

      expect((await service.getAllAlbumMappings())[0].sameArtist).toBe(false);
    });

    it('linking them to another record starts afresh', async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      await service.addAlbumMappings([{ ...planets, collectionId: 99 }]);

      expect(
        (await service.getAllAlbumMappings())[0].sameArtist
      ).toBeUndefined();
    });

    it("another version linked to the record takes the link's answer", async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      // The artist page's merge links every version of an owned album to
      // the record directly, without saying whether it's the same artist
      await service.addAlbumMappings([
        { ...planets },
        {
          ...planets,
          historyArtist: 'John Williams/Boston Pops',
          historyAlbum: 'the planets (deluxe)',
        },
      ]);

      const deluxe = (await service.getAllAlbumMappings()).find(
        m => m.historyAlbum === 'the planets (deluxe)'
      );
      expect(deluxe?.collectionId).toBe(5607050);
      expect(deluxe?.sameArtist).toBe(false);
    });

    it("a version linked to the record that says it's the same artist is", async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      await service.addAlbumMapping({
        ...planets,
        historyAlbum: 'the planets (deluxe)',
        sameArtist: true,
      });

      const deluxe = (await service.getAllAlbumMappings()).find(
        m => m.historyAlbum === 'the planets (deluxe)'
      );
      expect(deluxe?.sameArtist).not.toBe(false);
    });

    it("another artist's plays linked to the record don't take the answer", async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      await service.addAlbumMapping({
        ...planets,
        historyArtist: 'london symphony orchestra',
      });

      const lso = (await service.getAllAlbumMappings()).find(
        m => m.historyArtist === 'london symphony orchestra'
      );
      expect(lso?.sameArtist).toBeUndefined();
    });

    it('a new link can say so when it is added', async () => {
      await service.addAlbumMapping({ ...planets, sameArtist: false });

      expect((await service.getAllAlbumMappings())[0].sameArtist).toBe(false);
    });
    describe("plays scrobbled under the wrong artist (credited to the record's)", () => {
      const rtj4 = createAlbumMapping({
        historyArtist: 'el-p',
        historyAlbum: 'rtj4',
        collectionId: 15872784,
        collectionArtist: 'Run The Jewels',
        collectionAlbum: 'Run The Jewels 4',
      });

      it('marks the link and keeps the artists apart', async () => {
        await service.addAlbumMapping(rtj4);

        await service.setAlbumMappingSameArtist('El-P', 'RTJ4', false, true);

        const [stored] = await service.getAllAlbumMappings();
        expect([stored.sameArtist, stored.creditRecordArtist]).toEqual([
          false,
          true,
        ]);
        const reloaded = new MappingService(fileStorage);
        expect(
          (await reloaded.getAllAlbumMappings())[0].creditRecordArtist
        ).toBe(true);
      });

      it('going back to different artists or the same artist clears it', async () => {
        await service.addAlbumMapping({
          ...rtj4,
          sameArtist: false,
          creditRecordArtist: true,
        });

        await service.setAlbumMappingSameArtist('el-p', 'rtj4', false);
        let [stored] = await service.getAllAlbumMappings();
        expect([stored.sameArtist, stored.creditRecordArtist]).toEqual([
          false,
          undefined,
        ]);

        await service.setAlbumMappingSameArtist('el-p', 'rtj4', false, true);
        await service.setAlbumMappingSameArtist('el-p', 'rtj4', true);
        [stored] = await service.getAllAlbumMappings();
        expect([stored.sameArtist, stored.creditRecordArtist]).toEqual([
          undefined,
          undefined,
        ]);
      });

      it("linking it again keeps its own answer, not another version's", async () => {
        await service.addAlbumMapping({
          ...rtj4,
          historyAlbum: 'rtj4 (deluxe)',
          sameArtist: false,
        });
        await service.addAlbumMapping({
          ...rtj4,
          sameArtist: false,
          creditRecordArtist: true,
        });

        await service.addAlbumMappings([{ ...rtj4 }]);

        const m = (await service.getAllAlbumMappings()).find(
          x => x.historyAlbum === 'rtj4'
        );
        expect(m?.creditRecordArtist).toBe(true);
      });

      it('another version linked or merged into the link takes the answer', async () => {
        await service.addAlbumMapping({
          ...rtj4,
          sameArtist: false,
          creditRecordArtist: true,
        });

        await service.addAlbumMappings([
          { ...rtj4, historyAlbum: 'rtj4 (deluxe)' },
          {
            historyArtist: 'el-p',
            historyAlbum: 'rtj4 [explicit]',
            collectionId: 0,
            collectionArtist: 'el-p',
            collectionAlbum: 'rtj4',
          },
        ]);

        for (const album of ['rtj4 (deluxe)', 'rtj4 [explicit]']) {
          const m = (await service.getAllAlbumMappings()).find(
            x => x.historyAlbum === album
          );
          expect([
            m?.collectionId,
            m?.sameArtist,
            m?.creditRecordArtist,
          ]).toEqual([15872784, false, true]);
        }
      });
    });
  });

  describe('removeAlbumMapping', () => {
    it('should remove existing album mapping', async () => {
      // Arrange
      await service.addAlbumMapping({
        historyArtist: 'ToRemove',
        historyAlbum: 'Album',
        collectionId: 1,
        collectionArtist: 'ToRemove',
        collectionAlbum: 'Album',
      });

      // Act
      const removed = await service.removeAlbumMapping('ToRemove', 'Album');
      const result = await service.getAlbumMapping('ToRemove', 'Album');

      // Assert
      expect(removed).toBe(true);
      expect(result).toBeNull();
    });

    it('should return false when removing non-existent mapping', async () => {
      // Act
      const removed = await service.removeAlbumMapping(
        'NonExistent',
        'NonExistent'
      );

      // Assert
      expect(removed).toBe(false);
    });

    it('should persist removal to disk', async () => {
      // Arrange
      await service.addAlbumMapping({
        historyArtist: 'ToRemove',
        historyAlbum: 'Album',
        collectionId: 1,
        collectionArtist: 'ToRemove',
        collectionAlbum: 'Album',
      });

      // Act
      await service.removeAlbumMapping('ToRemove', 'Album');

      // Create new service instance
      const newService = new MappingService(fileStorage);
      const result = await newService.getAlbumMapping('ToRemove', 'Album');

      // Assert
      expect(result).toBeNull();
    });
  });

  describe('removeArtistMapping', () => {
    it('should remove existing artist mapping', async () => {
      // Arrange
      await service.addArtistMapping({
        historyArtist: 'ToRemove',
        collectionArtist: 'ToRemove Collection',
      });

      // Act
      const removed = await service.removeArtistMapping('ToRemove');
      const result = await service.getArtistMapping('ToRemove');

      // Assert
      expect(removed).toBe(true);
      expect(result).toBeNull();
    });

    it('should return false when removing non-existent mapping', async () => {
      // Act
      const removed = await service.removeArtistMapping('NonExistent');

      // Assert
      expect(removed).toBe(false);
    });

    it('should persist removal to disk', async () => {
      // Arrange
      await service.addArtistMapping({
        historyArtist: 'ToRemove',
        collectionArtist: 'ToRemove Collection',
      });

      // Act
      await service.removeArtistMapping('ToRemove');

      // Create new service instance
      const newService = new MappingService(fileStorage);
      const result = await newService.getArtistMapping('ToRemove');

      // Assert
      expect(result).toBeNull();
    });
  });

  describe('replaceArtistMappings (undo)', () => {
    it('removes and puts back exact mappings in one save, keeping createdAt', async () => {
      await service.addArtistMapping({
        historyArtist: 'Murder City Devils',
        collectionArtist: 'The Murder City Devils',
      });
      const earlier = createArtistMapping({
        historyArtist: 'MCD',
        collectionArtist: 'Someone',
        createdAt: 42,
      });

      await service.replaceArtistMappings(['murder city devils'], [earlier]);

      expect(await service.getArtistMapping('Murder City Devils')).toBeNull();
      const reloaded = new MappingService(fileStorage);
      expect(await reloaded.getArtistMapping('MCD')).toEqual(earlier);
    });
  });

  describe('replaceAlbumMappings (undo)', () => {
    it('puts mappings back exactly, createdAt included', async () => {
      await service.addAlbumMappings([
        {
          historyArtist: 'Wavves',
          historyAlbum: 'Dilaudid - EP',
          collectionId: 0,
          collectionArtist: 'Wavves',
          collectionAlbum: 'Dilaudid',
        },
      ]);
      const earlier = createAlbumMapping({
        historyArtist: 'X',
        historyAlbum: 'A',
        collectionId: 9,
        collectionArtist: 'X',
        collectionAlbum: 'B',
        createdAt: 7,
      });

      await service.replaceAlbumMappings(
        [{ historyArtist: 'wavves', historyAlbum: 'dilaudid - ep' }],
        [earlier]
      );

      expect(
        await service.getAlbumMapping('Wavves', 'Dilaudid - EP')
      ).toBeNull();
      const reloaded = new MappingService(fileStorage);
      expect(await reloaded.getAlbumMapping('X', 'A')).toEqual(earlier);
    });
  });

  describe('replace keeps a mapping put back in its place', () => {
    // The first mapping into an album names it and decides its record, so
    // undo must not move one to the end
    it('album mappings', async () => {
      const base = {
        collectionId: 0,
        collectionArtist: 'X',
        collectionAlbum: 'B',
      };
      await service.addAlbumMappings([
        { ...base, historyArtist: 'X', historyAlbum: 'A1' },
        { ...base, historyArtist: 'X', historyAlbum: 'A2' },
      ]);
      const [first] = await service.getAllAlbumMappings();
      await service.addAlbumMappings([
        { ...first, collectionAlbum: 'C', collectionArtist: 'X' },
      ]);

      await service.replaceAlbumMappings([first], [first]);

      expect(
        (await service.getAllAlbumMappings()).map(m => m.historyAlbum)
      ).toEqual(['A1', 'A2']);
    });

    it('artist mappings', async () => {
      await service.addArtistMapping({
        historyArtist: 'One',
        collectionArtist: 'Uno',
      });
      await service.addArtistMapping({
        historyArtist: 'Two',
        collectionArtist: 'Dos',
      });
      const [first] = await service.getAllArtistMappings();

      await service.replaceArtistMappings(['one'], [first]);

      expect(
        (await service.getAllArtistMappings()).map(m => m.historyArtist)
      ).toEqual(['One', 'Two']);
    });
  });

  describe('replaceAlbumMappings keeps mappings one hop deep', () => {
    it('a mapping put back onto an album merged since follows it', async () => {
      await service.addAlbumMappings([
        {
          historyArtist: 'X',
          historyAlbum: 'B',
          collectionId: 0,
          collectionArtist: 'X',
          collectionAlbum: 'D',
        },
      ]);

      await service.replaceAlbumMappings(
        [],
        [
          createAlbumMapping({
            historyArtist: 'X',
            historyAlbum: 'A',
            collectionId: 0,
            collectionArtist: 'X',
            collectionAlbum: 'B',
            createdAt: 7,
          }),
        ]
      );

      expect(await service.getAlbumMapping('X', 'A')).toEqual(
        expect.objectContaining({ collectionAlbum: 'D', createdAt: 7 })
      );
    });
  });

  describe('getAlbumMapping', () => {
    it('should return null when no mapping exists', async () => {
      // Act
      const result = await service.getAlbumMapping('Unknown', 'Unknown');

      // Assert
      expect(result).toBeNull();
    });

    it('should find mapping with case-insensitive lookup', async () => {
      // Arrange
      await service.addAlbumMapping({
        historyArtist: 'Pink Floyd',
        historyAlbum: 'The Wall',
        collectionId: 123,
        collectionArtist: 'Pink Floyd',
        collectionAlbum: 'The Wall',
      });

      // Act
      const result = await service.getAlbumMapping('PINK FLOYD', 'THE WALL');

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionId).toBe(123);
    });

    it('should find mapping with trimmed input', async () => {
      // Arrange
      await service.addAlbumMapping({
        historyArtist: 'Artist',
        historyAlbum: 'Album',
        collectionId: 456,
        collectionArtist: 'Artist',
        collectionAlbum: 'Album',
      });

      // Act
      const result = await service.getAlbumMapping('  Artist  ', '  Album  ');

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionId).toBe(456);
    });
  });

  describe('getArtistMapping', () => {
    it('should return null when no mapping exists', async () => {
      // Act
      const result = await service.getArtistMapping('Unknown');

      // Assert
      expect(result).toBeNull();
    });

    it('should find mapping with case-insensitive lookup', async () => {
      // Arrange
      await service.addArtistMapping({
        historyArtist: 'The Beatles',
        collectionArtist: 'Beatles, The',
      });

      // Act
      const result = await service.getArtistMapping('THE BEATLES');

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionArtist).toBe('Beatles, The');
    });

    it('should find mapping with trimmed input', async () => {
      // Arrange
      await service.addArtistMapping({
        historyArtist: 'Artist',
        collectionArtist: 'Artist Collection',
      });

      // Act
      const result = await service.getArtistMapping('  Artist  ');

      // Assert
      expect(result).not.toBeNull();
    });
  });

  describe('hasAlbumMapping', () => {
    it('should return true when mapping exists', async () => {
      // Arrange
      await service.addAlbumMapping({
        historyArtist: 'Artist',
        historyAlbum: 'Album',
        collectionId: 1,
        collectionArtist: 'Artist',
        collectionAlbum: 'Album',
      });

      // Act
      const result = await service.hasAlbumMapping('Artist', 'Album');

      // Assert
      expect(result).toBe(true);
    });

    it('should return false when mapping does not exist', async () => {
      // Act
      const result = await service.hasAlbumMapping('Unknown', 'Unknown');

      // Assert
      expect(result).toBe(false);
    });
  });

  describe('hasArtistMapping', () => {
    it('should return true when mapping exists', async () => {
      // Arrange
      await service.addArtistMapping({
        historyArtist: 'Artist',
        collectionArtist: 'Artist Collection',
      });

      // Act
      const result = await service.hasArtistMapping('Artist');

      // Assert
      expect(result).toBe(true);
    });

    it('should return false when mapping does not exist', async () => {
      // Act
      const result = await service.hasArtistMapping('Unknown');

      // Assert
      expect(result).toBe(false);
    });
  });

  describe('getAllAlbumMappings', () => {
    it('should return empty array when no mappings', async () => {
      // Act
      const result = await service.getAllAlbumMappings();

      // Assert
      expect(result).toEqual([]);
    });

    it('should return all album mappings', async () => {
      // Arrange
      await service.addAlbumMapping({
        historyArtist: 'Artist1',
        historyAlbum: 'Album1',
        collectionId: 1,
        collectionArtist: 'Artist1',
        collectionAlbum: 'Album1',
      });
      await service.addAlbumMapping({
        historyArtist: 'Artist2',
        historyAlbum: 'Album2',
        collectionId: 2,
        collectionArtist: 'Artist2',
        collectionAlbum: 'Album2',
      });

      // Act
      const result = await service.getAllAlbumMappings();

      // Assert
      expect(result).toHaveLength(2);
    });
  });

  describe('getAllArtistMappings', () => {
    it('should return empty array when no mappings', async () => {
      // Act
      const result = await service.getAllArtistMappings();

      // Assert
      expect(result).toEqual([]);
    });

    it('should return all artist mappings', async () => {
      // Arrange
      await service.addArtistMapping({
        historyArtist: 'Artist1',
        collectionArtist: 'Artist1 Collection',
      });
      await service.addArtistMapping({
        historyArtist: 'Artist2',
        collectionArtist: 'Artist2 Collection',
      });

      // Act
      const result = await service.getAllArtistMappings();

      // Assert
      expect(result).toHaveLength(2);
    });
  });

  describe('edge cases', () => {
    it('should handle special characters in artist/album names', async () => {
      // Arrange
      await service.addAlbumMapping({
        historyArtist: 'AC/DC',
        historyAlbum: "Rock 'n' Roll",
        collectionId: 999,
        collectionArtist: 'AC/DC',
        collectionAlbum: "Rock 'n' Roll",
      });

      // Act
      const result = await service.getAlbumMapping('AC/DC', "Rock 'n' Roll");

      // Assert
      expect(result).not.toBeNull();
      expect(result!.collectionId).toBe(999);
    });

    it('should handle unicode characters', async () => {
      // Arrange
      await service.addArtistMapping({
        historyArtist: 'Björk',
        collectionArtist: 'Björk',
      });

      // Act
      const result = await service.getArtistMapping('Björk');

      // Assert
      expect(result).not.toBeNull();
    });

    it('should handle empty string inputs gracefully', async () => {
      // Act
      const albumResult = await service.getAlbumMapping('', '');
      const artistResult = await service.getArtistMapping('');

      // Assert
      expect(albumResult).toBeNull();
      expect(artistResult).toBeNull();
    });
  });
});
