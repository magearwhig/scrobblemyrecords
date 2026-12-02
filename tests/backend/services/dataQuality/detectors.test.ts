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
