import {
  DetectedCandidate,
  DetectedIssue,
} from '../../../../src/backend/services/dataQuality/detectors';
import { planFix } from '../../../../src/backend/services/dataQuality/fixes';

const candidate = (
  over: Partial<DetectedCandidate> & Pick<DetectedCandidate, 'id' | 'name'>
): DetectedCandidate => ({
  rawName: over.name.toLowerCase(),
  plays: 1,
  spellings: [],
  canKeep: true,
  sources: [],
  ...over,
});

const issue = (
  over: Partial<DetectedIssue> & Pick<DetectedIssue, 'kind' | 'group'>
): DetectedIssue => ({
  id: 'issue-1',
  confidence: 'likely',
  candidates: [],
  targetId: '',
  evidence: [],
  plays: 0,
  ...over,
});

const mcd = issue({
  kind: 'artist-spelling',
  group: 'artists',
  targetId: 'the murder city devils',
  candidates: [
    candidate({
      id: 'the murder city devils',
      name: 'The Murder City Devils',
      sources: [{ artist: 'the murder city devils', plays: 30 }],
    }),
    candidate({
      id: 'murder city devils',
      name: 'Murder City Devils',
      sources: [
        { artist: 'murder city devils', plays: 10 },
        { artist: 'murder city devils, the', plays: 2 },
      ],
    }),
  ],
});

describe('planFix', () => {
  it('artists: one alias joining the other name to the name kept', () => {
    const plan = planFix(mcd, mcd.targetId);

    expect(plan.artistMappings).toEqual([
      {
        historyArtist: 'murder city devils',
        collectionArtist: 'The Murder City Devils',
      },
    ]);
    expect(plan.albumMappings).toEqual([]);
    expect(plan.trackMappings).toEqual([]);
    expect(plan.summary).toBe(
      'Counted "Murder City Devils" as "The Murder City Devils"'
    );
  });

  it('artists: never replaces an alias a spelling already has', () => {
    expect(
      planFix(mcd, mcd.targetId, {
        artistMappingKeys: new Set(['murder city devils']),
      }).artistMappings
    ).toEqual([
      {
        historyArtist: 'murder city devils, the',
        collectionArtist: 'The Murder City Devils',
      },
    ]);
    // Every other spelling has one: join from the kept name instead
    expect(
      planFix(mcd, mcd.targetId, {
        artistMappingKeys: new Set([
          'murder city devils',
          'murder city devils, the',
        ]),
      }).artistMappings
    ).toEqual([
      {
        historyArtist: 'the murder city devils',
        collectionArtist: 'Murder City Devils',
      },
    ]);
    expect(() =>
      planFix(mcd, mcd.targetId, {
        artistMappingKeys: new Set([
          'murder city devils',
          'murder city devils, the',
          'the murder city devils',
        ]),
      })
    ).toThrow(/Settings → Mappings/);
  });

  it('the other name can be kept instead', () => {
    const plan = planFix(mcd, 'murder city devils');

    expect(plan.artistMappings).toEqual([
      {
        historyArtist: 'the murder city devils',
        collectionArtist: 'Murder City Devils',
      },
    ]);
    expect(plan.summary).toBe(
      'Counted "The Murder City Devils" as "Murder City Devils"'
    );
  });

  it('refuses a name that is not one of the candidates, or cannot be kept', () => {
    expect(() => planFix(mcd, 'someone')).toThrow(/not one of/);
    const locked = {
      ...mcd,
      candidates: [mcd.candidates[0], { ...mcd.candidates[1], canKeep: false }],
    };
    expect(() => planFix(locked, 'murder city devils')).toThrow(
      /can't be kept/
    );
  });

  it('albums: merges every other album name into the one kept', () => {
    const dilaudid = issue({
      kind: 'album-suffix',
      group: 'albums',
      artist: 'Wavves',
      targetId: 'wavves|dilaudid',
      candidates: [
        candidate({
          id: 'wavves|dilaudid',
          name: 'Dilaudid',
          sources: [
            { artist: 'wavves', album: 'dilaudid', plays: 4 },
            { artist: 'wavves', album: 'dilaudid (remastered)', plays: 1 },
          ],
        }),
        candidate({
          id: 'wavves|dilaudidep',
          name: 'Dilaudid - Ep',
          sources: [{ artist: 'wavves', album: 'dilaudid - ep', plays: 2 }],
        }),
      ],
    });

    const plan = planFix(dilaudid, dilaudid.targetId);

    expect(plan.albumMappings).toEqual([
      {
        historyArtist: 'wavves',
        historyAlbum: 'dilaudid - ep',
        collectionId: 0,
        collectionArtist: 'wavves',
        collectionAlbum: 'dilaudid',
      },
    ]);
    expect(plan.summary).toBe(
      'Counted "Dilaudid - Ep" as "Dilaudid" by Wavves'
    );
  });

  it('albums: keeping a record-linked album links the others to that record', () => {
    const link = {
      historyArtist: 'wavves',
      historyAlbum: 'dilaudid - ep',
      collectionArtist: 'Wavves',
      collectionAlbum: 'Dilaudid EP',
      collectionId: 7,
      createdAt: 1,
    };
    const linked = issue({
      kind: 'album-suffix',
      group: 'albums',
      artist: 'Wavves',
      targetId: 'ep',
      candidates: [
        candidate({
          id: 'ep',
          name: 'Dilaudid - Ep',
          link,
          sources: [{ artist: 'wavves', album: 'dilaudid - ep', plays: 1 }],
        }),
        candidate({
          id: 'plain',
          name: 'Dilaudid',
          canKeep: false,
          sources: [{ artist: 'wavves', album: 'dilaudid', plays: 9 }],
        }),
      ],
    });

    expect(planFix(linked, 'ep').albumMappings).toEqual([
      {
        historyArtist: 'wavves',
        historyAlbum: 'dilaudid',
        collectionId: 7,
        collectionArtist: 'Wavves',
        collectionAlbum: 'Dilaudid EP',
      },
    ]);
  });

  it('tracks: renames each scrobbled spelling, editing a mapping that already places it', () => {
    const earlier = {
      historyArtist: 'waxahatchee',
      historyAlbum: 'singles',
      historyTrack: '01 hollow bedroom',
      cacheArtist: 'waxahatchee',
      cacheAlbum: 'cerulean salt',
      cacheTrack: '01 Hollow Bedroom',
      createdAt: 5,
    };
    const hollow = issue({
      kind: 'track-number',
      group: 'tracks',
      artist: 'Waxahatchee',
      album: 'Cerulean Salt',
      targetId: 'clean',
      candidates: [
        candidate({
          id: 'clean',
          name: 'Hollow Bedroom',
          rawName: 'Hollow Bedroom',
        }),
        candidate({
          id: 'numbered',
          name: '01 Hollow Bedroom',
          sources: [
            {
              artist: 'waxahatchee',
              scrobbledAlbum: 'cerulean salt',
              track: '01 Hollow Bedroom',
              plays: 2,
            },
            {
              // Moved here by an earlier track mapping: that mapping is
              // edited, so the play stays where it was moved
              artist: 'waxahatchee',
              scrobbledAlbum: 'singles',
              track: '01 hollow bedroom',
              mapping: earlier,
              plays: 1,
            },
          ],
        }),
      ],
    });

    const plan = planFix(hollow, 'clean');

    expect(plan.trackMappings).toEqual([
      {
        historyArtist: 'waxahatchee',
        historyAlbum: 'cerulean salt',
        historyTrack: '01 Hollow Bedroom',
        cacheArtist: 'waxahatchee',
        cacheAlbum: 'cerulean salt',
        cacheTrack: 'Hollow Bedroom',
      },
      {
        historyArtist: 'waxahatchee',
        historyAlbum: 'singles',
        historyTrack: '01 hollow bedroom',
        cacheArtist: 'waxahatchee',
        cacheAlbum: 'cerulean salt',
        cacheTrack: 'Hollow Bedroom',
      },
    ]);
    expect(plan.summary).toBe(
      'Counted "01 Hollow Bedroom" as "Hollow Bedroom" on Cerulean Salt'
    );
  });

  it('tracks: one mapping shared by several spellings is edited once', () => {
    const shared = {
      historyArtist: 'a',
      historyAlbum: 'b-sides',
      historyTrack: '01 song',
      cacheArtist: 'a',
      cacheAlbum: 'album',
      cacheTrack: '01 Song',
      createdAt: 5,
    };
    const songs = issue({
      kind: 'track-number',
      group: 'tracks',
      targetId: 'clean',
      candidates: [
        candidate({ id: 'clean', name: 'Song', rawName: 'Song' }),
        candidate({
          id: 'numbered',
          name: '01 Song',
          sources: [
            {
              artist: 'a',
              scrobbledAlbum: 'b-sides',
              track: '01 Song',
              mapping: shared,
              plays: 1,
            },
            {
              artist: 'a',
              scrobbledAlbum: 'b-sides (deluxe)',
              track: '01 Song',
              mapping: shared,
              plays: 1,
            },
          ],
        }),
      ],
    });

    expect(planFix(songs, 'clean').trackMappings).toHaveLength(1);
  });

  it('ownership: links every album like the record to it', () => {
    const plan = planFix(
      issue({
        kind: 'ownership',
        group: 'ownership',
        artist: 'Wavves',
        targetId: 'record:7',
        candidates: [
          candidate({
            id: 'record:7',
            name: 'Dilaudid',
            plays: 0,
            link: {
              historyArtist: 'Wavves',
              historyAlbum: 'Dilaudid',
              collectionId: 7,
              collectionArtist: 'Wavves',
              collectionAlbum: 'Dilaudid',
              createdAt: 0,
            },
          }),
          candidate({
            id: 'wavves|dilaudid - ep',
            name: 'Dilaudid - Ep',
            canKeep: false,
            sources: [
              { artist: 'wavves', album: 'dilaudid - ep', plays: 3 },
              { artist: 'wavves', album: 'Dilaudid - EP', plays: 1 },
            ],
          }),
        ],
      }),
      'record:7'
    );

    expect(plan.summary).toBe(
      'Counted "Dilaudid - Ep" as your record "Dilaudid" by Wavves'
    );
    expect(plan.albumMappings).toEqual(
      ['dilaudid - ep', 'Dilaudid - EP'].map(historyAlbum => ({
        historyArtist: 'wavves',
        historyAlbum,
        collectionId: 7,
        collectionArtist: 'Wavves',
        collectionAlbum: 'Dilaudid',
      }))
    );
  });

  it('mappings: saves the repaired mapping', () => {
    const repaired = {
      historyArtist: 'the arcade fire',
      historyAlbum: 'Open Your Heart Or Die Trying',
      collectionId: 0,
      collectionArtist: 'Arcade Fire',
      collectionAlbum: 'Open Your Heart Or Die Trying',
    };
    const plan = planFix(
      issue({
        kind: 'mapping-record-gone',
        group: 'mappings',
        repair: {
          summary: 'Unlinked "Open Your Heart Or Die Trying"',
          albumMappings: [repaired],
        },
      }),
      ''
    );
    expect(plan.summary).toBe('Unlinked "Open Your Heart Or Die Trying"');
    expect(plan.albumMappings).toEqual([repaired]);
    expect(plan.artistMappings).toEqual([]);
    expect(plan.trackMappings).toEqual([]);
  });

  it('names several other spellings together', () => {
    const three = {
      ...mcd,
      candidates: [
        ...mcd.candidates,
        candidate({
          id: 'mcd',
          name: 'MCD',
          sources: [{ artist: 'mcd', plays: 1 }],
        }),
      ],
    };

    expect(planFix(three, mcd.targetId).summary).toBe(
      'Counted "Murder City Devils" and "MCD" as "The Murder City Devils"'
    );
  });
});
