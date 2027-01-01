import {
  rankingsHref,
  rankingsFromHash,
} from '../../../../src/renderer/components/stats/rankingLinks';

describe('rankings links', () => {
  it("a box's View all opens its full list for the same period", () => {
    expect(rankingsHref('albums', 'year')).toBe(
      '#rankings?type=albums&period=year'
    );
    expect(
      rankingsHref('labels', 'custom', {
        startDate: 1700000000,
        endDate: 1710000000,
      })
    ).toBe(
      '#rankings?type=labels&period=custom&start=1700000000&end=1710000000'
    );
  });

  it('reads the list, period and page back', () => {
    expect(
      rankingsFromHash(
        '#rankings?type=tracks&period=custom&start=1700000000&end=1710000000&page=3'
      )
    ).toEqual({
      type: 'tracks',
      period: 'custom',
      dateRange: { startDate: 1700000000, endDate: 1710000000 },
      page: 3,
    });
  });

  it('carries a genre', () => {
    const href = rankingsHref(
      'tracks',
      'year',
      undefined,
      1,
      'Folk, World, & Country'
    );
    expect(rankingsFromHash(href)).toEqual({
      type: 'tracks',
      period: 'year',
      page: 1,
      genre: 'Folk, World, & Country',
    });
    // Not one of Discogs' genres
    expect(rankingsFromHash('#rankings?genre=Nope').genre).toBeUndefined();
  });

  it('opens the genres list, which has no genre or page of its own', () => {
    expect(rankingsHref('genres', 'year')).toBe(
      '#rankings?type=genres&period=year'
    );
    expect(
      rankingsFromHash('#rankings?type=genres&period=year&genre=Jazz&page=2')
    ).toEqual({ type: 'genres', period: 'year', page: 1 });
  });

  it('falls back to albums, this month, page 1', () => {
    expect(
      rankingsFromHash('#rankings?type=nope&period=decade&page=-2')
    ).toEqual({ type: 'albums', period: 'month', page: 1 });
    // A custom period without its dates is this month
    expect(rankingsFromHash('#rankings?period=custom').period).toBe('month');
  });
});
