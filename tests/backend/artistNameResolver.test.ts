import {
  ArtistNameResolver,
  ArtistMappingServiceLike,
} from '../../src/backend/services/artistNameResolver';
import { CompoundArtistMappingServiceLike } from '../../src/backend/services/compoundArtistMappingService';
import { MappingService } from '../../src/backend/services/mappingService';
import {
  AlbumMapping,
  ArtistMapping,
  CompoundArtistMapping,
} from '../../src/shared/types';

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

describe('ArtistNameResolver', () => {
  let resolver: ArtistNameResolver;
  let mockArtistMappingService: ArtistMappingServiceLike;
  let mockMappingService: {
    getAllAlbumMappings: jest.Mock;
    getAllArtistMappings: jest.Mock;
  };

  beforeEach(() => {
    jest.clearAllMocks();

    mockArtistMappingService = {
      getAllMappings: jest.fn().mockReturnValue([]),
      hasMapping: jest.fn().mockReturnValue(false),
    };

    mockMappingService = {
      getAllAlbumMappings: jest.fn().mockResolvedValue([]),
      getAllArtistMappings: jest.fn().mockResolvedValue([]),
    };

    resolver = new ArtistNameResolver(
      mockArtistMappingService,
      mockMappingService as unknown as MappingService
    );
  });

  describe('Constructor and Build', () => {
    it('should build successfully with empty mapping sources', async () => {
      // Act
      await resolver.rebuild();

      // Assert
      expect(mockArtistMappingService.getAllMappings).toHaveBeenCalledTimes(1);
      expect(mockMappingService.getAllAlbumMappings).toHaveBeenCalledTimes(1);
      expect(mockMappingService.getAllArtistMappings).toHaveBeenCalledTimes(1);
    });

    it('should build from artistMappingService mappings (discogsName -> lastfmName)', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'Woods, Billy',
          lastfmName: 'billy woods',
          dateAdded: Date.now(),
        },
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.areSameArtist('Woods, Billy', 'billy woods')).toBe(true);
    });

    it('should build from album mappings where artists differ', async () => {
      // Arrange
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Radiohead',
          collectionArtist: 'Radiohead (UK)',
        }),
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.areSameArtist('Radiohead', 'Radiohead (UK)')).toBe(true);
    });

    it('should ignore unlinked album mappings (album merges only)', async () => {
      // Arrange
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Radiohead',
          collectionArtist: 'Thom Yorke',
          collectionId: 0,
        }),
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.areSameArtist('Radiohead', 'Thom Yorke')).toBe(false);
    });

    it('should not join two artists a link says are different', async () => {
      // Another orchestra's recording of a piece, counted as your record
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'John Williams/Boston Pops',
          collectionArtist: 'Gustav Holst, London Symphony Orchestra',
          collectionId: 5607050,
          sameArtist: false,
        }),
      ]);

      await resolver.rebuild();

      expect(
        resolver.areSameArtist(
          'John Williams/Boston Pops',
          'Gustav Holst, London Symphony Orchestra'
        )
      ).toBe(false);
    });

    it('should build from history artist mappings', async () => {
      // Arrange
      mockMappingService.getAllArtistMappings.mockResolvedValue([
        createArtistMapping({
          historyArtist: 'The Beatles',
          collectionArtist: 'Beatles, The',
        }),
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.areSameArtist('The Beatles', 'Beatles, The')).toBe(true);
    });

    it('should handle all three sources together', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'TOOL', lastfmName: 'Tool', dateAdded: Date.now() },
      ]);
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Pink Floyd',
          collectionArtist: 'Floyd, Pink',
        }),
      ]);
      mockMappingService.getAllArtistMappings.mockResolvedValue([
        createArtistMapping({
          historyArtist: 'The Beatles',
          collectionArtist: 'Beatles, The',
        }),
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.areSameArtist('TOOL', 'Tool')).toBe(true);
      expect(resolver.areSameArtist('Pink Floyd', 'Floyd, Pink')).toBe(true);
      expect(resolver.areSameArtist('The Beatles', 'Beatles, The')).toBe(true);
      // Different groups should NOT be same artist
      expect(resolver.areSameArtist('TOOL', 'Pink Floyd')).toBe(false);
    });
  });

  describe('Union-Find and Transitive Aliases', () => {
    it('should resolve A->B mapping so resolveArtist(A) === resolveArtist(B)', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'MF DOOM',
          lastfmName: 'MF Doom',
          dateAdded: Date.now(),
        },
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.resolveArtist('MF DOOM')).toBe(
        resolver.resolveArtist('MF Doom')
      );
    });

    it('should resolve transitive chains: if A->B and B->C, resolveArtist(A) === resolveArtist(C)', async () => {
      // Arrange - A->B via discogs mapping, B->C via album mapping
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'Variant A',
          lastfmName: 'Variant B',
          dateAdded: Date.now(),
        },
      ]);
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Variant B',
          collectionArtist: 'Variant C',
        }),
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.resolveArtist('Variant A')).toBe(
        resolver.resolveArtist('Variant C')
      );
      expect(resolver.areSameArtist('Variant A', 'Variant C')).toBe(true);
    });

    it('should handle self-referential mappings (A->A)', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'Tool', lastfmName: 'Tool', dateAdded: Date.now() },
      ]);

      // Act
      await resolver.rebuild();

      // Assert - should not throw and should resolve correctly
      expect(resolver.resolveArtist('Tool')).toBe('tool');
    });

    it('should be case insensitive: resolveArtist("TOOL") === resolveArtist("tool")', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'TOOL', lastfmName: 'Tool', dateAdded: Date.now() },
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.resolveArtist('TOOL')).toBe(
        resolver.resolveArtist('tool')
      );
      expect(resolver.resolveArtist('TOOL')).toBe(
        resolver.resolveArtist('Tool')
      );
    });
  });

  describe('resolveArtist', () => {
    it('should return canonical name for known alias', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'Woods, Billy',
          lastfmName: 'billy woods',
          dateAdded: Date.now(),
        },
      ]);
      await resolver.rebuild();

      // Act
      const result = resolver.resolveArtist('Woods, Billy');

      // Assert - canonical should be lastfmName lowercased
      expect(result).toBe('billy woods');
    });

    it('should return input lowercased for unknown name', () => {
      // Act
      const result = resolver.resolveArtist('Unknown Artist');

      // Assert
      expect(result).toBe('unknown artist');
    });

    it('should return empty string for empty input', () => {
      // Act
      const result = resolver.resolveArtist('');

      // Assert
      expect(result).toBe('');
    });

    it('should use the Last.fm/history name as canonical', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'Discogs Name',
          lastfmName: 'LastFM Name',
          dateAdded: Date.now(),
        },
      ]);
      await resolver.rebuild();

      // Act
      const fromDiscogs = resolver.resolveArtist('Discogs Name');
      const fromLastfm = resolver.resolveArtist('LastFM Name');

      // Assert - both should resolve to lastfm name lowercased
      expect(fromDiscogs).toBe('lastfm name');
      expect(fromLastfm).toBe('lastfm name');
    });
  });

  describe('getAliases', () => {
    it('should return all known variants for an artist', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'MF DOOM',
          lastfmName: 'mf doom',
          dateAdded: Date.now(),
        },
      ]);
      await resolver.rebuild();

      // Act
      const aliases = resolver.getAliases('MF DOOM');

      // Assert
      expect(aliases).toContain('mf doom');
      expect(aliases.length).toBeGreaterThanOrEqual(1);
    });

    it('should return array with the canonical name for unknown artist', () => {
      // Act
      const aliases = resolver.getAliases('Unknown Artist');

      // Assert
      expect(aliases).toEqual(['unknown artist']);
    });

    it('should return empty array for empty input', () => {
      // Act
      const aliases = resolver.getAliases('');

      // Assert
      expect(aliases).toEqual([]);
    });
  });

  describe('getDisplayName', () => {
    it('should return preferred display casing', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'woods, billy',
          lastfmName: 'Billy Woods',
          dateAdded: Date.now(),
        },
      ]);
      await resolver.rebuild();

      // Act
      const displayName = resolver.getDisplayName('woods, billy');

      // Assert
      expect(displayName).toBe('Billy Woods');
    });

    it('should fall back to input name for unknown artist', () => {
      // Act
      const displayName = resolver.getDisplayName('Unknown Artist');

      // Assert
      expect(displayName).toBe('Unknown Artist');
    });

    it('should return empty string for empty input', () => {
      // Act
      const displayName = resolver.getDisplayName('');

      // Assert
      expect(displayName).toBe('');
    });
  });

  describe('areSameArtist', () => {
    it('should return true for direct aliases', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'MF DOOM',
          lastfmName: 'MF Doom',
          dateAdded: Date.now(),
        },
      ]);
      await resolver.rebuild();

      // Act & Assert
      expect(resolver.areSameArtist('MF DOOM', 'MF Doom')).toBe(true);
    });

    it('should return true for transitive aliases', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'Name A', lastfmName: 'Name B', dateAdded: Date.now() },
      ]);
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Name B',
          collectionArtist: 'Name C',
        }),
      ]);
      await resolver.rebuild();

      // Act & Assert
      expect(resolver.areSameArtist('Name A', 'Name C')).toBe(true);
    });

    it('should return false for different artists', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'Artist A',
          lastfmName: 'Artist A2',
          dateAdded: Date.now(),
        },
        {
          discogsName: 'Artist B',
          lastfmName: 'Artist B2',
          dateAdded: Date.now(),
        },
      ]);
      await resolver.rebuild();

      // Act & Assert
      expect(resolver.areSameArtist('Artist A', 'Artist B')).toBe(false);
    });

    it('should return false for empty inputs', () => {
      // Act & Assert
      expect(resolver.areSameArtist('', 'Some Artist')).toBe(false);
      expect(resolver.areSameArtist('Some Artist', '')).toBe(false);
      expect(resolver.areSameArtist('', '')).toBe(false);
    });

    it('should be case insensitive', async () => {
      // Arrange
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'TOOL', lastfmName: 'Tool', dateAdded: Date.now() },
      ]);
      await resolver.rebuild();

      // Act & Assert
      expect(resolver.areSameArtist('tool', 'TOOL')).toBe(true);
      expect(resolver.areSameArtist('Tool', 'tOOL')).toBe(true);
    });
  });

  describe('compilation album handling', () => {
    it('should not link different artists via "Various" collection artist', async () => {
      // Arrange - simulate a compilation album where multiple track artists
      // are mapped to collectionArtist "Various"
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'DJ Quik',
          historyAlbum: 'Murder Was The Case (The Soundtrack)',
          collectionArtist: 'Various',
        }),
        createAlbumMapping({
          historyArtist: 'Young Soldierz',
          historyAlbum: 'Murder Was The Case (The Soundtrack)',
          collectionArtist: 'Various',
        }),
        createAlbumMapping({
          historyArtist: 'Snoop Dogg',
          historyAlbum: 'Murder Was The Case (The Soundtrack)',
          collectionArtist: 'Various',
        }),
      ]);

      // Act
      await resolver.rebuild();

      // Assert - these are all different artists, not aliases
      expect(resolver.areSameArtist('DJ Quik', 'Young Soldierz')).toBe(false);
      expect(resolver.areSameArtist('DJ Quik', 'Snoop Dogg')).toBe(false);
      expect(resolver.areSameArtist('Young Soldierz', 'Snoop Dogg')).toBe(
        false
      );
    });

    it('should not link different artists via "Various Artists" collection artist', async () => {
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Artist A',
          collectionArtist: 'Various Artists',
        }),
        createAlbumMapping({
          historyArtist: 'Artist B',
          collectionArtist: 'Various Artists',
        }),
      ]);

      await resolver.rebuild();

      expect(resolver.areSameArtist('Artist A', 'Artist B')).toBe(false);
    });
  });

  describe('rebuild', () => {
    it('should clear and rebuild from scratch', async () => {
      // Arrange - build with some mappings
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'Old Alias',
          lastfmName: 'Old Canonical',
          dateAdded: Date.now(),
        },
      ]);
      await resolver.rebuild();
      expect(resolver.areSameArtist('Old Alias', 'Old Canonical')).toBe(true);

      // Now rebuild with different mappings
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'New Alias',
          lastfmName: 'New Canonical',
          dateAdded: Date.now(),
        },
      ]);

      // Act
      await resolver.rebuild();

      // Assert - old mappings should be gone, new ones present
      expect(resolver.areSameArtist('Old Alias', 'Old Canonical')).toBe(false);
      expect(resolver.areSameArtist('New Alias', 'New Canonical')).toBe(true);
    });

    it('runs one rebuild at a time, so an older one never undoes a newer one', async () => {
      // The first rebuild is slow to read; a mapping is added meanwhile
      let releaseFirst: () => void = () => {};
      const firstRead = new Promise<void>(resolve => {
        releaseFirst = resolve;
      });
      mockMappingService.getAllAlbumMappings
        .mockImplementationOnce(async () => {
          await firstRead;
          return [];
        })
        .mockResolvedValue([
          createAlbumMapping({
            historyArtist: 'Godspeed',
            collectionArtist: 'Godspeed You Black Emperor',
          }),
        ]);

      const older = resolver.rebuild(new Map());
      const newer = resolver.rebuild(new Map());
      releaseFirst();
      await Promise.all([older, newer]);

      expect(
        resolver.areSameArtist('Godspeed', 'Godspeed You Black Emperor')
      ).toBe(true);
    });

    it('a failed rebuild does not stop the next one', async () => {
      mockMappingService.getAllAlbumMappings
        .mockRejectedValueOnce(new Error('disk'))
        .mockResolvedValue([]);

      await expect(resolver.rebuild(new Map())).rejects.toThrow('disk');
      await expect(resolver.rebuild(new Map())).resolves.toBeUndefined();
    });

    it('should change the fingerprint only when the aliases change', async () => {
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'A', lastfmName: 'B', dateAdded: Date.now() },
      ]);
      await resolver.rebuild();
      const first = resolver.getFingerprint();

      await resolver.rebuild();
      expect(resolver.getFingerprint()).toBe(first);

      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'A', lastfmName: 'C', dateAdded: Date.now() },
      ]);
      await resolver.rebuild();
      expect(resolver.getFingerprint()).not.toBe(first);
    });

    it('should handle newly added mappings after rebuild', async () => {
      // Arrange - first build with one mapping
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'A', lastfmName: 'B', dateAdded: Date.now() },
      ]);
      await resolver.rebuild();

      // Add a new mapping and rebuild
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        { discogsName: 'A', lastfmName: 'B', dateAdded: Date.now() },
        { discogsName: 'C', lastfmName: 'D', dateAdded: Date.now() },
      ]);

      // Act
      await resolver.rebuild();

      // Assert
      expect(resolver.areSameArtist('A', 'B')).toBe(true);
      expect(resolver.areSameArtist('C', 'D')).toBe(true);
      expect(resolver.areSameArtist('A', 'C')).toBe(false);
    });
  });

  describe('Compound artist decomposition', () => {
    let mockCompoundService: CompoundArtistMappingServiceLike;

    beforeEach(() => {
      mockCompoundService = {
        getAllMappings: jest.fn().mockResolvedValue([]),
        getMapping: jest.fn().mockResolvedValue(null),
      };
    });

    it('should decompose compound artists into components via resolveArtistMulti', async () => {
      const compoundMappings: CompoundArtistMapping[] = [
        {
          compoundName: 'Danny Brown (2), Jane Remover',
          components: ['Danny Brown', 'Jane Remover'],
          autoDetected: true,
          createdAt: 1000,
        },
      ];
      (mockCompoundService.getAllMappings as jest.Mock).mockResolvedValue(
        compoundMappings
      );

      const r = new ArtistNameResolver(
        mockArtistMappingService,
        mockMappingService as unknown as MappingService,
        mockCompoundService
      );
      await r.rebuild();

      const resolved = r.resolveArtistMulti('Danny Brown (2), Jane Remover');
      expect(resolved).toContain('danny brown');
      expect(resolved).toContain('jane remover');
      expect(resolved).toHaveLength(2);
    });

    describe('splitCredit (a configured split, or undefined)', () => {
      const build = async (compoundName: string, components: string[]) => {
        (mockCompoundService.getAllMappings as jest.Mock).mockResolvedValue([
          { compoundName, components, autoDetected: false, createdAt: 1 },
        ]);
        const r = new ArtistNameResolver(
          mockArtistMappingService,
          mockMappingService as unknown as MappingService,
          mockCompoundService
        );
        await r.rebuild();
        return r;
      };

      it('gives the artists of a split credit, in any case', async () => {
        const r = await build('M Slago, Homeboy Sandman', [
          'M Slago',
          'Homeboy Sandman',
        ]);

        expect(r.splitCredit('m slago, HOMEBOY SANDMAN')).toEqual([
          'm slago',
          'homeboy sandman',
        ]);
      });

      it('is undefined for a credit that is not split', async () => {
        const r = await build('M Slago, Homeboy Sandman', [
          'M Slago',
          'Homeboy Sandman',
        ]);

        expect(r.splitCredit('Homeboy Sandman')).toBeUndefined();
        expect(r.splitCredit('')).toBeUndefined();
      });

      it('finds a split with or without Discogs number suffixes', async () => {
        const r = await build('Danny Brown (2), Jane Remover', [
          'Danny Brown',
          'Jane Remover',
        ]);

        expect(r.splitCredit('Danny Brown, Jane Remover')).toEqual([
          'danny brown',
          'jane remover',
        ]);
        const plain = await build('Aesop Rock, Homeboy Sandman, Lice', [
          'Aesop Rock',
          'Homeboy Sandman',
          'Lice',
        ]);
        expect(
          plain.splitCredit('Aesop Rock, Homeboy Sandman, Lice (9)')
        ).toHaveLength(3);
      });

      const buildAll = async (
        mappings: Array<{ compoundName: string; components: string[] }>
      ) => {
        (mockCompoundService.getAllMappings as jest.Mock).mockResolvedValue(
          mappings.map(m => ({ ...m, autoDetected: false, createdAt: 1 }))
        );
        const r = new ArtistNameResolver(
          mockArtistMappingService,
          mockMappingService as unknown as MappingService,
          mockCompoundService
        );
        await r.rebuild();
        return r;
      };

      it('gives the one artist behind another name (a pseudonym)', async () => {
        const r = await build('Viktor Vaughn', ['MF Doom']);

        expect(r.splitCredit('Viktor Vaughn')).toEqual(['mf doom']);
      });

      it('counts a pseudonym in a split credit for the artist behind it, once', async () => {
        const r = await buildAll([
          { compoundName: 'Viktor Vaughn', components: ['MF Doom'] },
          { compoundName: 'King Geedorah', components: ['Viktor Vaughn'] },
          {
            compoundName: 'Madvillain, Viktor Vaughn',
            components: ['Madvillain', 'Viktor Vaughn'],
          },
          {
            compoundName: 'MF Doom, Viktor Vaughn',
            components: ['MF Doom', 'Viktor Vaughn'],
          },
        ]);

        expect(r.splitCredit('Madvillain, Viktor Vaughn')).toEqual([
          'madvillain',
          'mf doom',
        ]);
        expect(r.splitCredit('MF Doom, Viktor Vaughn')).toEqual(['mf doom']);
        // A pseudonym of a pseudonym
        expect(r.splitCredit('King Geedorah')).toEqual(['mf doom']);
      });

      it("never follows a group's split into its members", async () => {
        const r = await buildAll([
          {
            compoundName: 'Danger Doom',
            components: ['Danger Mouse', 'MF Doom'],
          },
          {
            compoundName: 'Danger Doom, Talib Kweli',
            components: ['Danger Doom', 'Talib Kweli'],
          },
        ]);

        expect(r.splitCredit('Danger Doom, Talib Kweli')).toEqual([
          'danger doom',
          'talib kweli',
        ]);
      });

      it("prefers a group's own split to another name spelled with a Discogs number", async () => {
        const r = await buildAll([
          { compoundName: 'X (2)', components: ['Y'] },
          { compoundName: 'X', components: ['A', 'B'] },
          { compoundName: 'X, Z', components: ['X', 'Z'] },
        ]);

        expect(r.splitCredit('X, Z')).toEqual(['x', 'z']);
      });

      it('stops at a loop of other names', async () => {
        const r = await buildAll([
          { compoundName: 'A', components: ['B'] },
          { compoundName: 'B', components: ['A'] },
        ]);

        expect(r.splitCredit('A')).toHaveLength(1);
        expect(r.splitCredit('B')).toHaveLength(1);
      });

      it('never splits an alias of a split credit', async () => {
        // "Lice" is another name for the credit (an artist mapping), but a
        // play scrobbled as Lice is Lice's
        mockArtistMappingService.getAllMappings = jest.fn().mockReturnValue([
          {
            discogsName: 'Aesop Rock, Homeboy Sandman',
            lastfmName: 'Lice',
            dateAdded: 1,
          },
        ]);
        const r = await build('Aesop Rock, Homeboy Sandman', [
          'Aesop Rock',
          'Homeboy Sandman',
        ]);

        expect(r.splitCredit('Lice')).toBeUndefined();
        expect(r.splitCredit('Aesop Rock, Homeboy Sandman')).toHaveLength(2);
      });
    });

    it('should return single artist for non-compound names', async () => {
      const r = new ArtistNameResolver(
        mockArtistMappingService,
        mockMappingService as unknown as MappingService,
        mockCompoundService
      );
      await r.rebuild();

      const resolved = r.resolveArtistMulti('Solo Artist');
      expect(resolved).toEqual(['solo artist']);
    });

    it('should resolve components through union-find', async () => {
      // Setup: "Danny Brown (2)" maps to "Danny Brown" via artist mappings
      mockArtistMappingService.getAllMappings = jest.fn().mockReturnValue([
        {
          discogsName: 'Danny Brown (2)',
          lastfmName: 'Danny Brown',
          dateAdded: Date.now(),
        },
      ]);

      const compoundMappings: CompoundArtistMapping[] = [
        {
          compoundName: 'Danny Brown (2), Jane Remover',
          components: ['Danny Brown (2)', 'Jane Remover'],
          autoDetected: true,
          createdAt: 1000,
        },
      ];
      (mockCompoundService.getAllMappings as jest.Mock).mockResolvedValue(
        compoundMappings
      );

      const r = new ArtistNameResolver(
        mockArtistMappingService,
        mockMappingService as unknown as MappingService,
        mockCompoundService
      );
      await r.rebuild();

      const resolved = r.resolveArtistMulti('Danny Brown (2), Jane Remover');
      // "Danny Brown (2)" should resolve to "danny brown" via union-find
      expect(resolved).toContain('danny brown');
      expect(resolved).toContain('jane remover');
    });

    it('getCompoundsForArtist should return compound names', async () => {
      const compoundMappings: CompoundArtistMapping[] = [
        {
          compoundName: 'A, B',
          components: ['A', 'B'],
          autoDetected: true,
          createdAt: 1000,
        },
      ];
      (mockCompoundService.getAllMappings as jest.Mock).mockResolvedValue(
        compoundMappings
      );

      const r = new ArtistNameResolver(
        mockArtistMappingService,
        mockMappingService as unknown as MappingService,
        mockCompoundService
      );
      await r.rebuild();

      const compounds = r.getCompoundsForArtist('A');
      expect(compounds).toContain('a, b');
    });

    it('isCompound should return true for known compound names', async () => {
      const compoundMappings: CompoundArtistMapping[] = [
        {
          compoundName: 'X, Y',
          components: ['X', 'Y'],
          autoDetected: false,
          createdAt: 1000,
        },
      ];
      (mockCompoundService.getAllMappings as jest.Mock).mockResolvedValue(
        compoundMappings
      );

      const r = new ArtistNameResolver(
        mockArtistMappingService,
        mockMappingService as unknown as MappingService,
        mockCompoundService
      );
      await r.rebuild();

      expect(r.isCompound('X, Y')).toBe(true);
      expect(r.isCompound('X')).toBe(false);
    });
  });

  describe('Compound artist preferredRoot fix', () => {
    it('should not let compound historyArtist become the root', async () => {
      // Setup: compound "Danny Brown (2), Jane Remover" -> "Danny Brown (2)"
      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Danny Brown (2), Jane Remover',
          collectionArtist: 'Danny Brown (2)',
          historyAlbum: 'Stardust',
          collectionAlbum: 'Stardust',
        }),
        createAlbumMapping({
          historyArtist: 'Danny Brown',
          collectionArtist: 'Danny Brown (2)',
          historyAlbum: 'Quaranta',
          collectionAlbum: 'Quaranta',
        }),
      ]);

      await resolver.rebuild();

      // The display name should NOT be the compound
      const displayName = resolver.getDisplayName('Danny Brown (2)');
      expect(displayName).not.toContain(', Jane Remover');
    });

    it('should handle pre-merged alias correctly with preferredRoot', async () => {
      // Scenario: step 2 maps "Danny Brown (2)" → "Danny Brown" via artist mappings.
      // Then step 3 album mapping unions compound "Danny Brown (2), Jane Remover"
      // with "Danny Brown (2)". The preferredRoot is "Danny Brown (2)" which is
      // already merged into the "Danny Brown" set. The root of that set should
      // remain "Danny Brown", not flip to the compound.
      mockArtistMappingService.getAllMappings = jest.fn().mockReturnValue([
        {
          discogsName: 'Danny Brown (2)',
          lastfmName: 'Danny Brown',
          dateAdded: Date.now(),
        },
      ]);

      mockMappingService.getAllAlbumMappings.mockResolvedValue([
        createAlbumMapping({
          historyArtist: 'Danny Brown (2), Jane Remover',
          collectionArtist: 'Danny Brown (2)',
          historyAlbum: 'Stardust',
          collectionAlbum: 'Stardust',
        }),
      ]);

      await resolver.rebuild();

      // "Danny Brown (2)" was already merged with "Danny Brown" in step 2.
      // The compound should be attached to that set, NOT become the root.
      expect(resolver.areSameArtist('Danny Brown', 'Danny Brown (2)')).toBe(
        true
      );
      expect(
        resolver.areSameArtist('Danny Brown', 'Danny Brown (2), Jane Remover')
      ).toBe(true);

      // Display name should be "Danny Brown", not the compound
      const displayName = resolver.getDisplayName(
        'Danny Brown (2), Jane Remover'
      );
      expect(displayName).not.toContain(', Jane Remover');
    });
  });

  describe('Compound decomposition deduplication', () => {
    it('should deduplicate components that resolve to the same canonical', async () => {
      // "Danny Brown" and "Danny Brown (2)" both resolve to same canonical
      mockArtistMappingService.getAllMappings = jest.fn().mockReturnValue([
        {
          discogsName: 'Danny Brown (2)',
          lastfmName: 'Danny Brown',
          dateAdded: Date.now(),
        },
      ]);

      const mockCompoundService: CompoundArtistMappingServiceLike = {
        getAllMappings: jest.fn().mockResolvedValue([
          {
            compoundName: 'Danny Brown (2), Jane Remover',
            components: ['Danny Brown (2)', 'Jane Remover'],
            autoDetected: true,
            createdAt: 1000,
          },
        ]),
        getMapping: jest.fn().mockResolvedValue(null),
      };

      const r = new ArtistNameResolver(
        mockArtistMappingService,
        mockMappingService as unknown as MappingService,
        mockCompoundService
      );
      await r.rebuild();

      const resolved = r.resolveArtistMulti('Danny Brown (2), Jane Remover');
      // Should be exactly 2 unique canonicals, not 2x "danny brown"
      expect(resolved).toHaveLength(2);
      expect(new Set(resolved).size).toBe(2);
    });
  });

  describe('Play-count-weighted display names', () => {
    it('should pick display name by highest play count', async () => {
      // Setup: "DB" and "Danny Brown" are aliases
      mockArtistMappingService.getAllMappings = jest.fn().mockReturnValue([
        {
          discogsName: 'DB',
          lastfmName: 'Danny Brown',
          dateAdded: Date.now(),
        },
      ]);

      const playCounts = new Map<string, number>();
      playCounts.set('danny brown', 235);
      playCounts.set('db', 5);

      await resolver.rebuild(playCounts);

      // Should pick "Danny Brown" because it has more plays
      const displayName = resolver.getDisplayName('DB');
      expect(displayName).toBe('Danny Brown');
    });

    it('should fallback to shortest alias when no play data', async () => {
      mockArtistMappingService.getAllMappings = jest.fn().mockReturnValue([
        {
          discogsName: 'Long Artist Name Here',
          lastfmName: 'Short',
          dateAdded: Date.now(),
        },
      ]);

      // Empty play counts - both have 0 plays, so shortest wins
      const playCounts = new Map<string, number>();

      await resolver.rebuild(playCounts);

      const displayName = resolver.getDisplayName('Long Artist Name Here');
      expect(displayName).toBe('Short');
    });

    it('should use playCountProvider when no explicit play counts passed', async () => {
      mockArtistMappingService.getAllMappings = jest.fn().mockReturnValue([
        {
          discogsName: 'X',
          lastfmName: 'Y',
          dateAdded: Date.now(),
        },
      ]);

      const provider = jest.fn().mockResolvedValue(
        new Map<string, number>([
          ['y', 100],
          ['x', 1],
        ])
      );

      resolver.setPlayCountProvider(provider);
      await resolver.rebuild();

      expect(provider).toHaveBeenCalled();
      expect(resolver.getDisplayName('X')).toBe('Y');
    });
  });

  describe('Spellings that differ only by punctuation, accents or spacing', () => {
    const rebuildWith = (names: Record<string, number>) =>
      resolver.rebuild(new Map(Object.entries(names)));

    it('count as one artist, keyed by the most-played spelling', async () => {
      await rebuildWith({
        'bobby bare, jr.': 206,
        'bobby bare jr': 9,
        'bobby bare jr.': 1,
      });

      expect(resolver.resolveArtist('Bobby Bare Jr.')).toBe('bobby bare, jr.');
      expect(resolver.resolveArtist('Bobby Bare Jr')).toBe('bobby bare, jr.');
      expect(resolver.resolveArtist('Bobby Bare, Jr.')).toBe('bobby bare, jr.');
      expect(resolver.getAliases('Bobby Bare Jr.').sort()).toEqual([
        'bobby bare jr',
        'bobby bare jr.',
        'bobby bare, jr.',
      ]);
    });

    it.each([
      ['st. vincent', 'st vincent'],
      ['p.j. harvey', 'pj harvey'],
      ['rodríguez', 'rodriguez'],
      ['låpsley', 'lapsley'],
      ['songs: ohia', 'songs:ohia'],
      ['bonnie "prince" billy', "bonnie 'prince' billy"],
      ['bonnie prince billy', 'bonnie “prince” billy'],
      ['godspeed you! black emperor', 'godspeed you black emperor!'],
      ['at the drive-in', 'at the drive in'],
      ['the  weather machines', 'the weather machines'],
      ["lil' wayne", 'lil wayne'],
      ['peter bjorn & john', 'peter bjorn and john'],
      ["margot & the nuclear so & so's", "margot & the nuclear so and so's"],
      ['nick cave & the bad seeds', 'nick cave and the bad seeds'],
      ['the jesus & mary chain', 'the jesus and mary chain'],
    ])('%s and %s', async (a, b) => {
      await rebuildWith({ [a]: 5, [b]: 2 });

      expect(resolver.areSameArtist(a, b)).toBe(true);
    });

    it.each([
      ['xiu xiu', 'xiuxiu'], // a missing space isn't punctuation
      ['pascal', 'pas/cal'],
      ['taku', 'ta-ku'],
      ['+/-', '¥$'], // no letters at all: nothing to compare
      ['!!!', '!!'],
      ['teenage fanclub & jad fair', 'teenage fanclub, jad fair'],
      ['&', 'and'], // "&" alone has no letters
      ['andrew bird', '&rew bird'], // only a whole word "and"
    ])('but %s and %s stay apart', async (a, b) => {
      await rebuildWith({ [a]: 5, [b]: 2 });

      expect(resolver.areSameArtist(a, b)).toBe(false);
    });

    it('a spelling first seen after the last rebuild joins the artist', async () => {
      await rebuildWith({ 'bobby bare, jr.': 206 });

      expect(resolver.resolveArtist('Bobby Bare Jr.')).toBe('bobby bare, jr.');
      expect(resolver.resolveArtist('Someone New')).toBe('someone new');
    });

    it('joins the names an artist mapping links', async () => {
      (mockArtistMappingService.getAllMappings as jest.Mock).mockReturnValue([
        {
          discogsName: 'Annie Clark',
          lastfmName: 'St. Vincent',
          dateAdded: 1,
        },
      ]);

      await rebuildWith({ 'st. vincent': 129, 'st vincent': 10 });

      expect(resolver.areSameArtist('Annie Clark', 'St Vincent')).toBe(true);
      expect(resolver.getDisplayName('St Vincent')).toBe('St. Vincent');
    });

    it('a new scrobbled spelling changes the fingerprint (cached keys move)', async () => {
      await rebuildWith({ 'bobby bare jr': 9 });
      const before = resolver.getFingerprint();

      await rebuildWith({ 'bobby bare, jr.': 206 });

      expect(resolver.getFingerprint()).not.toBe(before);
    });

    it("doesn't name the artist with a lowercase key", async () => {
      await rebuildWith({ 'bobby bare, jr.': 206, 'bobby bare jr': 9 });

      expect(resolver.getDisplayName('Bobby Bare Jr')).toBe('Bobby Bare Jr');
    });
  });
});
