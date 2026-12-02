import { detectIssues } from '../../../../src/backend/services/dataQuality/detectors';
import { createPlayIdentityResolver } from '../../../../src/backend/services/playIdentity';
import { TrackMapper } from '../../../../src/backend/services/trackMappingService';
import {
  AlbumHistoryEntry,
  AlbumMapping,
  CollectionItem,
} from '../../../../src/shared/types';
import { toDisplayName } from '../../../../src/shared/utils/displayName';

interface Entry {
  artist: string;
  album: string | null;
  entry: AlbumHistoryEntry;
}

/** n plays of each track, as the history index stores them (lowercase keys) */
const entry = (
  artist: string,
  album: string | null,
  tracks: Record<string, number>
): Entry => {
  const plays = Object.entries(tracks).flatMap(([track, n]) =>
    Array.from({ length: n }, (_, i) => ({ timestamp: 1000 + i, track }))
  );
  return {
    artist,
    album,
    entry: { playCount: plays.length, lastPlayed: 2000, plays },
  };
};

const item = (id: number, artist: string, title: string): CollectionItem => ({
  id,
  release: {
    id,
    title,
    artist,
    format: ['Vinyl'],
    label: [],
    resource_url: '',
  },
  date_added: '2024-01-01T00:00:00Z',
});

const noTrackMappings: TrackMapper = (artist, album, track) => ({
  artist,
  album,
  track,
  mapping: null,
});

const scan = (
  entries: Entry[],
  {
    aliases = {},
    collection = [],
    albumMappings = [],
  }: {
    aliases?: Record<string, string>;
    collection?: CollectionItem[];
    albumMappings?: AlbumMapping[];
  } = {}
) => {
  const resolveArtist = (name: string) =>
    aliases[name.toLowerCase()] ?? name.toLowerCase();
  const identity = createPlayIdentityResolver({
    albumMappings,
    mapTrack: noTrackMappings,
    resolveArtist,
    collection,
    fuzzyKey: (artist, album) =>
      `${artist.toLowerCase()}|${album.toLowerCase()}`,
  });
  return detectIssues(entries, identity, {
    albumMappings,
    collection,
    display: toDisplayName,
  });
};

describe('detectIssues: artists', () => {
  it('finds an artist scrobbled with and without "The"', () => {
    const issues = scan([
      entry('the murder city devils', 'empty bottles, broken hearts', {
        Dancin: 30,
      }),
      entry('murder city devils', 'empty bottles, broken hearts', {
        Dancin: 10,
      }),
      entry('murder city devils', 'in name and blood', { 'Rum to Whiskey': 5 }),
    ]);

    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue.kind).toBe('artist-spelling');
    expect(issue.group).toBe('artists');
    expect(issue.confidence).toBe('likely');
    expect(issue.plays).toBe(45);
    expect(issue.candidates.map(c => [c.name, c.plays])).toEqual([
      ['The Murder City Devils', 30],
      ['Murder City Devils', 15],
    ]);
    // The most played name is kept
    expect(issue.targetId).toBe(issue.candidates[0].id);
    expect(issue.evidence).toContain(
      'Both have plays of "Empty Bottles, Broken Hearts"'
    );
  });

  it('always gives a reason: with and without "The", or spelled differently', () => {
    const issues = scan([
      entry('the ramones', 'a', { x: 1 }),
      entry('ramones', 'b', { y: 3 }),
      entry('xiu xiu', 'c', { z: 3 }),
      entry('xiuxiu', 'd', { z: 1 }),
    ]);

    expect(issues.map(i => i.evidence[i.evidence.length - 1])).toEqual([
      'Same name with and without "The"',
      'Same name, spelled differently',
    ]);
  });

  it('reads "Murder City Devils, The" as the same name', () => {
    const issues = scan([
      entry('the murder city devils', 'a', { x: 3 }),
      entry('murder city devils, the', 'b', { y: 2 }),
    ]);

    expect(issues.map(i => i.candidates.length)).toEqual([2]);
  });

  it('says nothing once the spellings already count as one artist', () => {
    const issues = scan(
      [
        entry('the murder city devils', 'a', { x: 3 }),
        entry('murder city devils', 'b', { y: 2 }),
      ],
      { aliases: { 'the murder city devils': 'murder city devils' } }
    );

    expect(issues).toEqual([]);
  });

  it('keeps the spelling your records are credited to', () => {
    const issues = scan(
      [
        entry('the wrens', 'secaucus', { a: 2 }),
        entry('wrens', 'the meadowlands', { b: 9 }),
      ],
      { collection: [item(1, 'The Wrens', 'Secaucus')] }
    );

    const [issue] = issues;
    const target = issue.candidates.find(c => c.id === issue.targetId);
    expect(target?.name).toBe('The Wrens');
    expect(issue.evidence).toContain('Your records credit "The Wrens"');
  });

  it('leaves "The The" alone', () => {
    expect(
      scan([
        entry('the the', 'soul mining', { a: 4 }),
        entry('the', 'something', { b: 1 }),
      ])
    ).toEqual([]);
  });

  it('gives the same id on every scan, whatever the order', () => {
    const a = scan([
      entry('the murder city devils', 'a', { x: 3 }),
      entry('murder city devils', 'b', { y: 2 }),
    ]);
    const b = scan([
      entry('murder city devils', 'b', { y: 2 }),
      entry('the murder city devils', 'a', { x: 30 }),
    ]);

    expect(a[0].id).toBe(b[0].id);
  });
});

describe('detectIssues: albums', () => {
  it('finds an album with and without "- EP"', () => {
    const issues = scan([
      entry('wavves', 'dilaudid - ep', { a: 3, b: 2 }),
      entry('wavves', 'dilaudid', { a: 1 }),
    ]);

    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue.kind).toBe('album-suffix');
    expect(issue.group).toBe('albums');
    expect(issue.artist).toBe('Wavves');
    expect(issue.candidates.map(c => [c.name, c.plays])).toEqual([
      ['Dilaudid - Ep', 5],
      ['Dilaudid', 1],
    ]);
    expect(issue.evidence).toEqual([
      '1 track in common',
      'Same title with and without "EP" or "Single"',
    ]);
  });

  it('matches "[EP]", "(Single)", "- Single" and a bare " EP"', () => {
    const issues = scan([
      entry('a', 'one [ep]', { x: 1 }),
      entry('a', 'one', { x: 1 }),
      entry('b', 'two (single)', { x: 1 }),
      entry('b', 'two', { x: 1 }),
      entry('c', 'three - single', { x: 1 }),
      entry('c', 'three', { x: 1 }),
      entry('d', 'four ep', { x: 1 }),
      entry('d', 'four', { x: 1 }),
    ]);

    expect(issues.map(i => i.artist).sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('keeps the album you own', () => {
    const issues = scan(
      [
        entry('wavves', 'dilaudid - ep', { a: 9 }),
        entry('wavves', 'dilaudid', { a: 1 }),
      ],
      { collection: [item(7, 'Wavves', 'Dilaudid')] }
    );

    const [issue] = issues;
    const target = issue.candidates.find(c => c.id === issue.targetId);
    expect(target?.name).toBe('Dilaudid');
    expect(target?.ownedTitle).toBe('Dilaudid');
    // Keeping the other name could lose the record's plays
    expect(issue.candidates.map(c => c.canKeep)).toEqual([true, false]);
  });

  it('leaves two different records you own alone', () => {
    expect(
      scan(
        [
          entry('wavves', 'dilaudid - ep', { a: 9 }),
          entry('wavves', 'dilaudid', { a: 1 }),
        ],
        {
          collection: [
            item(7, 'Wavves', 'Dilaudid'),
            item(8, 'Wavves', 'Dilaudid - EP'),
          ],
        }
      )
    ).toEqual([]);
  });

  it('only the album linked to a record can be the one kept', () => {
    const linked: AlbumMapping = {
      historyArtist: 'wavves',
      historyAlbum: 'dilaudid - ep',
      collectionArtist: 'Wavves',
      collectionAlbum: 'Dilaudid EP',
      collectionId: 7,
      createdAt: 1,
    };
    const issues = scan(
      [
        entry('wavves', 'dilaudid - ep', { a: 1 }),
        entry('wavves', 'dilaudid', { a: 9 }),
      ],
      {
        collection: [item(7, 'Wavves', 'Dilaudid EP')],
        albumMappings: [linked],
      }
    );

    const [issue] = issues;
    const keep = issue.candidates.filter(c => c.canKeep);
    expect(keep).toHaveLength(1);
    expect(issue.targetId).toBe(keep[0].id);
  });

  it('does not join albums by different artists', () => {
    expect(
      scan([
        entry('wavves', 'dilaudid - ep', { a: 1 }),
        entry('someone else', 'dilaudid', { a: 1 }),
      ])
    ).toEqual([]);
  });
});

describe('detectIssues: album editions', () => {
  it('finds an album with and without edition tags', () => {
    const issues = scan([
      entry('danny brown', 'old', { a: 59 }),
      entry('danny brown', 'old [explicit] [+digital booklet]', { a: 53 }),
      entry('danny brown', 'xxx', { b: 10 }),
    ]);

    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue.kind).toBe('album-edition');
    expect(issue.group).toBe('albums');
    expect(issue.candidates.map(c => [c.name, c.plays])).toEqual([
      ['Old', 59],
      [toDisplayName('old [explicit] [+digital booklet]'), 53],
    ]);
    expect(issue.evidence).toEqual([
      '1 track in common',
      `Same title apart from "${toDisplayName('old [explicit] [+digital booklet]').slice(4)}"`,
    ]);
  });

  it('keeps the plain title over a more played edition', () => {
    const [issue] = scan([
      entry('glass animals', 'zaba (deluxe)', { a: 15 }),
      entry('glass animals', 'zaba', { a: 11 }),
    ]);
    const target = issue.candidates.find(c => c.id === issue.targetId);
    expect(target?.name).toBe('Zaba');
  });

  it('reads "- 2012 Remaster" and "(Expanded Edition)" as editions', () => {
    const issues = scan([
      entry('interpol', 'turn on the bright lights - 2012 remaster', { a: 1 }),
      entry('interpol', 'turn on the bright lights', { a: 1 }),
      entry('shearwater', 'palo santo (expanded edition)', { a: 1 }),
      entry('shearwater', 'palo santo', { a: 1 }),
    ]);
    expect(issues.map(i => i.kind)).toEqual(['album-edition', 'album-edition']);
  });

  it('keeps live, demo and other recordings apart', () => {
    expect(
      scan([
        entry('the go-betweens', 'tallulah', { a: 1 }),
        entry('the go-betweens', 'tallulah (live)', { a: 1 }),
        entry('the go-betweens', 'tallulah [live]', { a: 1 }),
        entry('the go-betweens', 'tallulah (live version)', { a: 1 }),
        entry('the go-betweens', 'tallulah (demos edition)', { a: 1 }),
      ]).filter(i => i.kind === 'album-edition')
    ).toEqual([]);
  });

  it('keeps re-recordings, mixes and language versions apart', () => {
    expect(
      scan([
        entry('taylor swift', 'fearless', { a: 1 }),
        entry('taylor swift', "fearless (taylor's version)", { a: 1 }),
        entry('the knife', 'silent shout', { a: 1 }),
        entry('the knife', 'silent shout (extended mix)', { a: 1 }),
        entry('the knife', 'silent shout (spanish version)', { a: 1 }),
        entry('metric', 'black sheep', { a: 1 }),
        entry('metric', 'black sheep (brie larson vocal version)', { a: 1 }),
      ]).filter(i => i.kind === 'album-edition')
    ).toEqual([]);
  });

  it('reads "(Deluxe Version)", "(U.S. Version)" and store exclusives as editions', () => {
    const issues = scan([
      entry('talking heads', 'remain in light (deluxe version)', { a: 1 }),
      entry('talking heads', 'remain in light', { a: 1 }),
      entry('of montreal', 'hissing fauna (bonus track version)', { a: 1 }),
      entry('of montreal', 'hissing fauna', { a: 1 }),
      entry('bloc party', 'silent alarm (u.s. version)', { a: 1 }),
      entry('bloc party', 'silent alarm', { a: 1 }),
      entry('generationals', 'actor-caster (amazon mp3 exclusive version)', {
        a: 1,
      }),
      entry('generationals', 'actorcaster', { a: 1 }),
      entry('the knife', 'silent shout (japanese version)', { a: 1 }),
      entry('the knife', 'silent shout', { a: 1 }),
    ]);
    expect(issues.map(i => i.kind)).toEqual(Array(5).fill('album-edition'));
  });

  it('keeps the edition you own', () => {
    const [issue] = scan(
      [
        entry('talking heads', 'remain in light (deluxe version)', { a: 15 }),
        entry('talking heads', 'remain in light', { a: 11 }),
      ],
      {
        collection: [
          item(34312918, 'Talking Heads', 'Remain In Light (Deluxe Version)'),
        ],
      }
    );
    const target = issue.candidates.find(c => c.id === issue.targetId);
    expect(target?.ownedTitle).toBe('Remain In Light (Deluxe Version)');
  });

  it('treats two copies of one record as one owner', () => {
    const issues = scan(
      [
        entry('killer mike', 'r.a.p. music [explicit] [+digital booklet]', {
          a: 66,
        }),
        entry('killer mike', 'r.a.p. music', { a: 20 }),
      ],
      {
        collection: [
          item(1, 'Killer Mike', 'R.A.P. Music'),
          item(2, 'Killer Mike', 'R.A.P. Music'),
        ],
      }
    );
    expect(issues.map(i => i.kind)).toEqual(['album-edition']);
  });

  it('says nothing once an album mapping counts them as one', () => {
    expect(
      scan(
        [
          entry('the go-betweens', 'tallulah', { a: 3 }),
          entry('the go-betweens', 'tallulah (remastered)', { a: 4 }),
        ],
        {
          albumMappings: [
            {
              historyArtist: 'the go-betweens',
              historyAlbum: 'tallulah (remastered)',
              collectionId: 0,
              collectionArtist: 'the go-betweens',
              collectionAlbum: 'tallulah',
              createdAt: 1,
            },
          ],
        }
      )
    ).toEqual([]);
  });
});

describe('detectIssues: ownership', () => {
  it('finds a record with no plays and an album like it with plays', () => {
    const issues = scan(
      [
        entry('wavves', 'dilaudid - ep', { a: 3, b: 2 }),
        entry('wavves', 'king of the beach', { c: 1 }),
      ],
      {
        collection: [
          item(7, 'Wavves', 'Dilaudid'),
          item(8, 'Wavves', 'King of the Beach'),
        ],
      }
    );

    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue.kind).toBe('ownership');
    expect(issue.group).toBe('ownership');
    expect(issue.artist).toBe('Wavves');
    const target = issue.candidates.find(c => c.id === issue.targetId);
    expect(target).toEqual(
      expect.objectContaining({
        name: 'Dilaudid',
        plays: 0,
        ownedTitle: 'Dilaudid',
        canKeep: true,
      })
    );
    expect(issue.candidates.map(c => [c.name, c.plays, c.canKeep])).toEqual([
      ['Dilaudid', 0, true],
      ['Dilaudid - Ep', 5, false],
    ]);
    expect(issue.evidence).toEqual([
      'No plays count for your record "Dilaudid"',
      'Same title with and without "EP" or "Single"',
    ]);
  });

  it('finds the record under its Discogs "(2)" artist name', () => {
    const issues = scan([entry('girls', 'album (deluxe edition)', { a: 4 })], {
      collection: [item(9, 'Girls (5)', 'Album')],
    });
    expect(issues.map(i => i.kind)).toEqual(['ownership']);
  });

  it('is one issue with every album like the record, not an album issue too', () => {
    const issues = scan(
      [
        entry('wavves', 'dilaudid - ep', { a: 3 }),
        entry('wavves', 'dilaudid [explicit]', { a: 2 }),
      ],
      { collection: [item(7, 'Wavves', 'Dilaudid (Remastered)')] }
    );
    expect(issues.map(i => i.kind)).toEqual(['ownership']);
    expect(issues[0].candidates.map(c => c.plays)).toEqual([0, 3, 2]);
  });

  it('says nothing when the record has plays', () => {
    expect(
      scan([entry('wavves', 'dilaudid', { a: 3 })], {
        collection: [item(7, 'Wavves', 'Dilaudid')],
      })
    ).toEqual([]);
  });

  it('leaves an album another record owns alone', () => {
    const linked: AlbumMapping = {
      historyArtist: 'wavves',
      historyAlbum: 'dilaudid - ep',
      collectionId: 8,
      collectionArtist: 'Wavves',
      collectionAlbum: 'Dilaudid EP',
      createdAt: 1,
    };
    expect(
      scan([entry('wavves', 'dilaudid - ep', { a: 3 })], {
        collection: [
          item(7, 'Wavves', 'Dilaudid'),
          item(8, 'Wavves', 'Dilaudid EP'),
        ],
        albumMappings: [linked],
      }).filter(i => i.group === 'ownership')
    ).toEqual([]);
  });

  it('leaves an album two unplayed records could both claim alone', () => {
    expect(
      scan([entry('wavves', 'dilaudid - ep', { a: 3 })], {
        collection: [
          item(7, 'Wavves', 'Dilaudid'),
          item(8, 'Wavves', 'Dilaudid (Deluxe Edition)'),
        ],
      }).filter(i => i.group === 'ownership')
    ).toEqual([]);
  });

  it('does not match another artist or another title', () => {
    expect(
      scan(
        [
          entry('someone else', 'dilaudid - ep', { a: 3 }),
          entry('wavves', 'afraid of heights', { a: 3 }),
        ],
        { collection: [item(7, 'Wavves', 'Dilaudid')] }
      )
    ).toEqual([]);
  });
});

describe('detectIssues: mappings', () => {
  const gone: AlbumMapping = {
    historyArtist: 'the arcade fire',
    historyAlbum: 'Open Your Heart Or Die Trying',
    collectionId: 99,
    collectionArtist: 'Arcade Fire',
    collectionAlbum: 'Open Your Heart Or Die Trying',
    createdAt: 1,
  };
  const played = [
    entry('the arcade fire', 'open your heart or die trying', { a: 5 }),
    entry('wavves', 'dilaudid', { a: 1 }),
  ];
  const wavves = item(7, 'Wavves', 'Dilaudid');

  it('finds an album mapping linked to a record no longer in the collection', () => {
    const issues = scan(played, {
      collection: [wavves],
      albumMappings: [gone],
    });

    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue).toEqual(
      expect.objectContaining({
        kind: 'mapping-record-gone',
        group: 'mappings',
        candidates: [],
        plays: 5,
        fixLabel: 'Unlink',
        mapping: {
          type: 'album',
          from: 'The Arcade Fire — Open Your Heart Or Die Trying',
          to: 'Arcade Fire — Open Your Heart Or Die Trying',
        },
      })
    );
    expect(issue.evidence).toEqual([
      'The record it links to is no longer in your collection',
      'Unlinking keeps the albums it counts as one together',
    ]);
    expect(issue.repair?.albumMappings).toEqual([
      expect.objectContaining({
        historyAlbum: 'Open Your Heart Or Die Trying',
        collectionId: 0,
        collectionAlbum: 'Open Your Heart Or Die Trying',
      }),
    ]);
  });

  it('links to the one other copy you own of that record', () => {
    const [issue] = scan(played, {
      collection: [
        wavves,
        item(12, 'Arcade Fire', 'Open Your Heart or Die Trying'),
      ],
      albumMappings: [gone],
    });
    expect(issue.fixLabel).toBe('Link to your copy');
    expect(issue.repair?.albumMappings).toEqual([
      expect.objectContaining({ collectionId: 12 }),
    ]);
  });

  it('removes a mapping that only linked an album to that record', () => {
    const [issue] = scan(played, {
      collection: [wavves],
      albumMappings: [{ ...gone, historyArtist: 'Arcade Fire' }],
    });
    expect(issue.fixLabel).toBe('Unlink');
    expect(issue.evidence[1]).toBe(
      'It only links the album to that record, so unlinking removes it'
    );
    expect(issue.repair).toEqual(
      expect.objectContaining({
        albumMappings: [],
        removeAlbumMappings: [
          expect.objectContaining({ historyArtist: 'Arcade Fire' }),
        ],
      })
    );
  });

  it('two broken links with the same plays are two issues (no crash)', () => {
    const issues = scan([entry('wavves', 'dilaudid', { a: 1 })], {
      collection: [wavves],
      albumMappings: [
        { ...gone, historyAlbum: 'one', collectionId: 98 },
        { ...gone, historyAlbum: 'two', collectionId: 99 },
      ],
    });
    expect(issues.map(i => i.kind)).toEqual([
      'mapping-record-gone',
      'mapping-record-gone',
    ]);
  });

  it('an edition linked to a deleted record next to one you own: only the link is raised', () => {
    const issues = scan(
      [
        entry('wavves', 'dilaudid', { a: 3 }),
        entry('wavves', 'dilaudid (deluxe)', { a: 2 }),
      ],
      {
        collection: [wavves],
        albumMappings: [
          {
            ...gone,
            historyArtist: 'wavves',
            historyAlbum: 'dilaudid (deluxe)',
            collectionArtist: 'Wavves',
            collectionAlbum: 'Dilaudid (Deluxe)',
          },
        ],
      }
    );
    expect(issues.map(i => i.kind)).toEqual(['mapping-record-gone']);
  });

  it('every mapping linked to one missing record is one repair', () => {
    const issues = scan(played, {
      collection: [wavves],
      albumMappings: [
        gone,
        {
          ...gone,
          historyArtist: 'Arcade Fire',
          historyAlbum: 'Open Your Heart Or Die Trying (Deluxe)',
        },
      ],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0].evidence).toContain(
      'Also links "Arcade Fire — Open Your Heart Or Die Trying (Deluxe)"'
    );
    expect(issues[0].repair?.albumMappings).toHaveLength(2);
  });

  it('says nothing when the collection is not loaded', () => {
    expect(scan(played, { albumMappings: [gone] })).toEqual([]);
  });

  it('says nothing when many links look broken (a partly loaded collection)', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({
      ...gone,
      historyAlbum: `album ${i}`,
      collectionId: 100 + i,
    }));
    expect(
      scan(played, { collection: [wavves], albumMappings: many }).filter(
        i => i.group === 'mappings'
      )
    ).toEqual([]);
  });
});

describe('detectIssues: tracks', () => {
  const ceruleanSalt = (extra: Record<string, number>) =>
    entry('waxahatchee', 'cerulean salt', {
      'Hollow Bedroom': 6,
      '01 Hollow Bedroom': 2,
      '02 Dixie Cups and Jars': 1,
      ...extra,
    });

  it('finds a track scrobbled with a track number in front', () => {
    const issues = scan([ceruleanSalt({})]);

    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue.kind).toBe('track-number');
    expect(issue.group).toBe('tracks');
    expect(issue.artist).toBe('Waxahatchee');
    expect(issue.album).toBe('Cerulean Salt');
    expect(issue.candidates.map(c => [c.name, c.plays])).toEqual([
      ['Hollow Bedroom', 6],
      ['01 Hollow Bedroom', 2],
    ]);
    expect(issue.evidence).toContain(
      '"01 Hollow Bedroom" has a track number in front'
    );
  });

  it('keeps the name without the number, even with fewer plays', () => {
    const issues = scan([
      entry('waxahatchee', 'cerulean salt', {
        'Hollow Bedroom': 1,
        '01 Hollow Bedroom': 8,
        '02 Dixie Cups and Jars': 1,
      }),
    ]);

    const [issue] = issues;
    expect(issue.candidates.find(c => c.id === issue.targetId)?.name).toBe(
      'Hollow Bedroom'
    );
  });

  it('leaves real numbers in titles alone ("99 Problems", "3 Days")', () => {
    expect(
      scan([
        entry('jay-z', 'the black album', { '99 Problems': 5, Problems: 1 }),
      ])
    ).toEqual([]);
  });

  it('leaves the same title under two different numbers alone (episodes)', () => {
    expect(
      scan([
        entry('earwolf', 'sklarbro country', {
          '16 Patton Oswalt,Chris Cox': 2,
          '31 Patton Oswalt,Chris Cox': 1,
        }),
      ])
    ).toEqual([]);
  });

  it('finds part numbers written two ways, including with a track number', () => {
    const issues = scan([
      entry('neutral milk hotel', 'in the aeroplane over the sea', {
        'King of Carrot Flowers Pt. 1': 5,
        'King of Carrot Flowers Part 1': 2,
        'King of Carrot Flowers Pts. 2 & 3': 4,
      }),
      ceruleanSalt({ 'Blue, Pt. 2': 3, '04 Blue Pt. II': 1 }),
    ]);

    const parts = issues.filter(i => i.kind === 'track-part');
    expect(parts.map(i => i.candidates.map(c => c.name))).toEqual([
      ['King of Carrot Flowers Pt. 1', 'King of Carrot Flowers Part 1'],
    ]);
    // A number and a part number together: a track-number issue
    const blue = issues.find(i =>
      i.candidates.some(c => c.name === 'Blue, Pt. 2')
    );
    expect(blue?.kind).toBe('track-number');
    expect(blue?.candidates.map(c => c.name)).toEqual([
      'Blue, Pt. 2',
      '04 Blue Pt. II',
    ]);
  });

  it('keeps different part numbers apart', () => {
    expect(
      scan([
        entry('the flaming lips', 'yoshimi', {
          'Yoshimi Pt. 1': 3,
          'Yoshimi Pt. 2': 3,
        }),
      ])
    ).toEqual([]);
  });

  it('ignores plays with no album', () => {
    expect(
      scan([
        entry('waxahatchee', null, {
          'Hollow Bedroom': 1,
          '01 Hollow Bedroom': 1,
          '02 Dixie Cups and Jars': 1,
        }),
      ])
    ).toEqual([]);
  });
});

describe('detectIssues: order', () => {
  it('lists artists, then albums, then tracks, most plays first', () => {
    const issues = scan([
      entry('wavves', 'dilaudid - ep', { a: 1 }),
      entry('wavves', 'dilaudid', { a: 1 }),
      entry('the murder city devils', 'x', { a: 3 }),
      entry('murder city devils', 'y', { a: 2 }),
      entry('the wrens', 'x', { a: 30 }),
      entry('wrens', 'y', { a: 20 }),
    ]);

    expect(issues.map(i => [i.group, i.candidates[0].name] as const)).toEqual([
      ['artists', 'The Wrens'],
      ['artists', 'The Murder City Devils'],
      // On a tie, the name without the suffix is kept, and listed first
      ['albums', 'Dilaudid'],
    ]);
  });
});

describe('detectIssues: near matches (possible)', () => {
  const possible = (issues: ReturnType<typeof scan>) =>
    issues.filter(i => i.confidence === 'possible');

  it('finds an artist name one letter off that shares an album', () => {
    const issues = possible(
      scan([
        entry('the format', 'dog problems', { 'Dog Problems': 9, Snails: 3 }),
        entry('teh format', 'dog problems', { 'Dog Problems': 1 }),
      ])
    );
    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue.kind).toBe('artist-near');
    expect(issue.group).toBe('artists');
    expect(issue.candidates.map(c => [c.name, c.plays])).toEqual([
      ['The Format', 12],
      ['Teh Format', 1],
    ]);
    expect(issue.evidence).toEqual([
      'Names one letter apart',
      'Both have plays of "Dog Problems"',
    ]);
  });

  it('needs more than a generic shared title, and leaves collaborations alone', () => {
    expect(
      possible(
        scan([
          entry('the pixies', 'greatest hits', { a: 1 }),
          entry('the pixxes', 'greatest hits', { b: 1 }),
          entry('aesop rock & blockhead', 'garbology', { c: 1 }),
          entry('aesop rock & blockheads', 'garbology', { c: 1 }),
          entry('sufjan stevens', 'carrie', { d: 1 }),
          entry('sufjan stevenz', 'other', { e: 1 }),
        ])
      )
    ).toEqual([]);
  });

  it('finds an album with a title like another that shares most of its tracks', () => {
    const tracks = { 'Rattled by the Rush': 2, Fight: 2, Billie: 1, Jarvis: 1 };
    const issues = possible(
      scan([
        entry(
          '...and you will know us by the trail of dead',
          'source tags & codes',
          tracks
        ),
        entry('...and you will know us by the trail of dead', 'source codes', {
          'Rattled by the Rush': 1,
          Fight: 1,
          Billie: 1,
        }),
      ])
    );
    expect(issues.map(i => i.kind)).toEqual(['album-near']);
    expect(issues[0].evidence).toEqual([
      '3 of 3 tracks in common',
      'Titles alike: "Source Tags & Codes" and "Source Codes"',
    ]);
  });

  it('keeps albums apart that differ in number, recording or are compilations', () => {
    const tracks = { One: 1, Two: 1, Three: 1 };
    expect(
      possible(
        scan([
          entry('a', 'volume 1', tracks),
          entry('a', 'volume 2', tracks),
          entry('b', 'songs', tracks),
          entry('b', 'songs (live)', tracks),
          entry('b', 'songs (acoustic)', tracks),
          entry('c', 'hits collection', tracks),
          entry('c', 'hits', tracks),
          entry('e', 'beast rest forth mouth', tracks),
          entry('e', 'beast rest forth mouth: remixed', tracks),
          entry('d', 'farther', { One: 1, Two: 1 }),
          entry('d', 'further', { One: 1, Two: 1 }),
        ])
      )
    ).toEqual([]);
  });

  it('finds a track name one letter off on the same album', () => {
    const issues = possible(
      scan([
        entry('the national', 'boxer', {
          'Fake Empire': 9,
          'Fake Empier': 1,
          Mistaken: 1,
        }),
      ])
    );
    expect(issues.map(i => i.kind)).toEqual(['track-near']);
    expect(issues[0].candidates.map(c => c.name)).toEqual([
      'Fake Empire',
      'Fake Empier',
    ]);
  });

  it('keeps tracks apart that differ in number, a plural or a tag', () => {
    expect(
      possible(
        scan([
          entry('a', 'album', {
            'Song Part 1': 1,
            'Song Part 2': 1,
            Mother: 1,
            Mothers: 1,
            'Untitled 1': 1,
            'Untitled 2': 1,
            'My Radio (AM mix)': 1,
            'My Radio (FM mix)': 1,
            'Lovesong [demo]': 1,
            'Lovesong [demos]': 1,
          }),
        ])
      )
    ).toEqual([]);
  });

  it('pairs names, never chaining one near match onto another', () => {
    const issues = possible(
      scan([entry('x', 'album', { Abcdefgh: 1, Abcdefgx: 1, Abcdefxx: 1 })])
    );
    expect(issues.map(i => i.candidates.length)).toEqual([2, 2]);
  });

  it('says nothing about names a rule already matched', () => {
    const issues = scan([
      entry('the murder city devils', 'empty bottles', { Dancin: 3 }),
      entry('murder city devils', 'empty bottles', { Dancin: 1 }),
    ]);
    expect(issues.map(i => i.kind)).toEqual(['artist-spelling']);
  });
});
