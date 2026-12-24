import { firstAndLastTrack } from '../../../src/backend/utils/firstAndLastTrack';

describe('firstAndLastTrack', () => {
  const play = (
    timestamp: number,
    track?: string,
    album: string | null = 'Labor Days'
  ) => ({
    timestamp,
    artist: 'Aesop Rock',
    album,
    ...(track !== undefined && { track }),
  });

  it('the earliest and latest plays with a track', () => {
    expect(
      firstAndLastTrack([
        play(300, 'Daylight'),
        play(100, 'Save Yourself'),
        play(500, 'No Regrets', null),
        play(200, 'Battery'),
      ])
    ).toEqual({
      firstTrack: {
        track: 'Save Yourself',
        artist: 'Aesop Rock',
        album: 'Labor Days',
        timestamp: 100,
      },
      lastTrack: {
        track: 'No Regrets',
        artist: 'Aesop Rock',
        album: null,
        timestamp: 500,
      },
    });
  });

  it('skips plays scrobbled without a track name', () => {
    expect(
      firstAndLastTrack([play(50), play(100, 'Daylight'), play(900, '')])
    ).toEqual({
      firstTrack: expect.objectContaining({
        track: 'Daylight',
        timestamp: 100,
      }),
      lastTrack: expect.objectContaining({ track: 'Daylight', timestamp: 100 }),
    });
  });

  it('names tracks, albums and artists the way the page shows them', () => {
    const { firstTrack } = firstAndLastTrack(
      [play(1, 'daylight', 'labor days')],
      {
        track: t => t.toUpperCase(),
        album: a => `${a}!`,
        artist: a => a.toLowerCase(),
      }
    );

    expect(firstTrack).toEqual({
      track: 'DAYLIGHT',
      artist: 'aesop rock',
      album: 'labor days!',
      timestamp: 1,
    });
  });

  it('nothing without plays', () => {
    expect(firstAndLastTrack([])).toEqual({});
  });
});
