import { CompoundArtistMappingService } from '../../../src/backend/services/compoundArtistMappingService';
import { FileStorage } from '../../../src/backend/utils/fileStorage';

jest.mock('../../../src/backend/utils/fileStorage');

const MockedFileStorage = FileStorage as jest.MockedClass<typeof FileStorage>;

describe('CompoundArtistMappingService', () => {
  let service: CompoundArtistMappingService;
  let mockFileStorage: jest.Mocked<FileStorage>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockFileStorage = new MockedFileStorage('test') as jest.Mocked<FileStorage>;
    mockFileStorage.readJSON = jest.fn().mockResolvedValue(null);
    mockFileStorage.writeJSONWithBackup = jest
      .fn()
      .mockResolvedValue(undefined);
    service = new CompoundArtistMappingService(mockFileStorage);
  });

  describe('load', () => {
    it('should load from empty state', async () => {
      const mappings = await service.getAllMappings();
      expect(mappings).toEqual([]);
    });

    it('should load persisted mappings', async () => {
      mockFileStorage.readJSON = jest.fn().mockResolvedValue({
        schemaVersion: 1,
        mappings: [
          {
            compoundName: 'Danny Brown (2), Jane Remover',
            components: ['Danny Brown', 'Jane Remover'],
            autoDetected: true,
            createdAt: 1000,
          },
        ],
      });

      const freshService = new CompoundArtistMappingService(mockFileStorage);
      const mappings = await freshService.getAllMappings();
      expect(mappings).toHaveLength(1);
      expect(mappings[0].compoundName).toBe('Danny Brown (2), Jane Remover');
      expect(mappings[0].components).toEqual(['Danny Brown', 'Jane Remover']);
    });
  });

  describe('clearCache', () => {
    it('reloads from disk on next access', async () => {
      const mapping = {
        compoundName: 'A & B',
        components: ['a', 'b'],
        autoDetected: false,
        createdAt: 0,
      };
      await service.getAllMappings(); // loads the empty store
      mockFileStorage.readJSON = jest
        .fn()
        .mockResolvedValue({ schemaVersion: 1, mappings: [mapping] });

      expect(await service.getAllMappings()).toEqual([]);
      service.clearCache();
      expect(await service.getAllMappings()).toEqual([mapping]);
    });
  });

  describe('addMapping', () => {
    it('should add a mapping and persist', async () => {
      await service.addMapping('A, B', ['A', 'B']);

      const mappings = await service.getAllMappings();
      expect(mappings).toHaveLength(1);
      expect(mappings[0].compoundName).toBe('A, B');
      expect(mappings[0].components).toEqual(['A', 'B']);
      expect(mappings[0].autoDetected).toBe(false);
      expect(mockFileStorage.writeJSONWithBackup).toHaveBeenCalledTimes(1);
    });

    it('should overwrite existing mapping with same compound name', async () => {
      await service.addMapping('A, B', ['A', 'B']);
      await service.addMapping('A, B', ['A', 'C']);

      const mappings = await service.getAllMappings();
      expect(mappings).toHaveLength(1);
      expect(mappings[0].components).toEqual(['A', 'C']);
    });

    it('should be case-insensitive on lookup', async () => {
      await service.addMapping('Danny Brown (2), Jane Remover', [
        'Danny Brown',
        'Jane Remover',
      ]);

      const mapping = await service.getMapping('danny brown (2), jane remover');
      expect(mapping).not.toBeNull();
      expect(mapping!.compoundName).toBe('Danny Brown (2), Jane Remover');
    });
  });

  describe('removeMapping', () => {
    it('should remove an existing mapping', async () => {
      await service.addMapping('A, B', ['A', 'B']);
      const removed = await service.removeMapping('A, B');

      expect(removed).toBe(true);
      const mappings = await service.getAllMappings();
      expect(mappings).toHaveLength(0);
    });

    it('should return false for non-existent mapping', async () => {
      const removed = await service.removeMapping('nonexistent');
      expect(removed).toBe(false);
    });
  });

  describe('getMapping', () => {
    it('should return null for unknown mapping', async () => {
      const mapping = await service.getMapping('unknown');
      expect(mapping).toBeNull();
    });
  });

  describe('findCandidates (splits to suggest; nothing is saved)', () => {
    it('suggests a credit of several artists, without Discogs suffixes', async () => {
      const found = await service.findCandidates([
        'Danny Brown (2), Jane Remover',
        'Simple Artist',
      ]);

      expect(found).toEqual([
        {
          compoundName: 'Danny Brown (2), Jane Remover',
          components: ['Danny Brown', 'Jane Remover'],
        },
      ]);
      expect(await service.getAllMappings()).toEqual([]);
      expect(mockFileStorage.writeJSONWithBackup).not.toHaveBeenCalled();
    });

    it('suggests each credit once, whatever its case', async () => {
      const found = await service.findCandidates(['A, B', 'a, b', 'A, B']);

      expect(found).toHaveLength(1);
    });

    it('never suggests a credit that is already split', async () => {
      await service.addMapping('A, B', ['A', 'B']);

      expect(await service.findCandidates(['a, b'])).toEqual([]);
    });

    it.each([
      'Ted Leo & The Pharmacists',
      'Ben Harper and the Innocent Criminals',
      'Peter Bjorn and John',
      'Bobby Bare, Jr.',
    ])('does not suggest splitting the band name "%s"', async name => {
      expect(await service.findCandidates([name])).toEqual([]);
    });

    it('suggests " x " collaborations', async () => {
      const [found] = await service.findCandidates(['Foo x Bar']);

      expect(found.components).toEqual(['Foo', 'Bar']);
    });

    it('never suggests a credit you said not to split', async () => {
      await service.dismiss('Foo, Bar');

      expect(await service.findCandidates(['foo, bar'])).toEqual([]);
    });
  });

  describe('one credit, with or without Discogs numbers', () => {
    it('a credit you said not to split stays unsplit under any spelling', async () => {
      await service.dismiss('Low (2), Shearwater');

      expect(await service.findCandidates(['Low, Shearwater'])).toEqual([]);
    });

    it('a split credit is not suggested again under another spelling', async () => {
      await service.addMapping('Danny Brown (2), Jane Remover', [
        'Danny Brown',
        'Jane Remover',
      ]);

      expect(
        await service.findCandidates(['Danny Brown, Jane Remover'])
      ).toEqual([]);
    });
  });

  describe('dismiss (do not split this credit)', () => {
    it('remembers the credit and removes its split', async () => {
      await service.addMapping('Foo, Bar', ['Foo', 'Bar']);

      await service.dismiss('Foo, Bar');

      expect(await service.getMapping('Foo, Bar')).toBeNull();
      const calls = mockFileStorage.writeJSONWithBackup.mock.calls;
      const saved = calls[calls.length - 1][1];
      expect(saved).toEqual(
        expect.objectContaining({ dismissed: ['foo, bar'] })
      );
    });

    it('splitting by hand afterwards clears it', async () => {
      await service.dismiss('Foo, Bar');
      await service.addMapping('Foo, Bar', ['Foo', 'Bar']);

      const calls = mockFileStorage.writeJSONWithBackup.mock.calls;
      const saved = calls[calls.length - 1][1];
      expect(saved).not.toHaveProperty('dismissed');
      expect(await service.findCandidates(['Foo, Bar'])).toEqual([]);
    });
  });

  describe('removeMapping', () => {
    it('stops suggesting a split you removed', async () => {
      await service.addMapping('Foo, Bar', ['Foo', 'Bar']);
      await service.removeMapping('foo, bar');

      expect(await service.findCandidates(['Foo, Bar'])).toEqual([]);
    });
  });
});
