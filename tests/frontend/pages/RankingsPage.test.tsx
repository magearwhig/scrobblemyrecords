import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import RankingsPage from '../../../src/renderer/pages/RankingsPage';
import { statsApi } from '../../../src/renderer/services/statsApi';

jest.mock('../../../src/renderer/services/statsApi', () => ({
  statsApi: { getRankingPage: jest.fn(), getGenreSummary: jest.fn() },
  imagesApi: {
    batchGetAlbumCovers: jest
      .fn()
      .mockResolvedValue({ success: true, data: {} }),
    batchGetArtistImages: jest
      .fn()
      .mockResolvedValue({ success: true, data: {} }),
  },
}));

const mockPage = statsApi.getRankingPage as jest.Mock;

const artists = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    artist: `Artist ${from + i + 1}`,
    playCount: 500 - from - i,
  }));

describe('RankingsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (statsApi.getGenreSummary as jest.Mock).mockResolvedValue({
      success: true,
      data: {
        genres: [
          { genre: 'Rock', playCount: 1200 },
          { genre: 'Hip Hop', playCount: 90 },
        ],
        totalPlays: 1500,
        unknownPlays: 210,
        pendingArtists: 12,
      },
    });
    mockPage.mockImplementation(
      async (_type: string, _period: string, offset: number) => ({
        success: true,
        data: artists(offset, offset >= 100 ? 20 : 50),
        total: 120,
        offset,
      })
    );
  });

  it('opens the list and period from the link, from the top', async () => {
    window.location.hash = '#rankings?type=artists&period=year';
    render(<RankingsPage />);

    expect(await screen.findByText('Artist 1')).toBeInTheDocument();
    expect(mockPage).toHaveBeenCalledWith(
      'artists',
      'year',
      0,
      50,
      undefined,
      undefined
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Top Artists'
    );
    expect(screen.getByRole('button', { name: 'Year' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByText('1–50 of 120')).toBeInTheDocument();
  });

  it('pages through, numbering from where the page starts, and keeps the page in the address', async () => {
    const user = userEvent.setup();
    window.location.hash = '#rankings?type=artists&period=year';
    render(<RankingsPage />);
    await screen.findByText('Artist 1');

    await user.click(screen.getByRole('button', { name: 'Next page' }));

    expect(await screen.findByText('Artist 51')).toBeInTheDocument();
    expect(mockPage).toHaveBeenLastCalledWith(
      'artists',
      'year',
      50,
      50,
      undefined,
      undefined
    );
    expect(screen.getByRole('list')).toHaveAttribute('start', '51');
    expect(window.location.hash).toBe(
      '#rankings?type=artists&period=year&page=2'
    );

    await user.click(screen.getByRole('button', { name: 'Last page' }));
    expect(await screen.findByText('101–120 of 120')).toBeInTheDocument();
  });

  it('a page past the end goes to the last page', async () => {
    window.location.hash = '#rankings?type=artists&period=year&page=9';
    render(<RankingsPage />);

    expect(await screen.findByText('101–120 of 120')).toBeInTheDocument();
    expect(mockPage).toHaveBeenLastCalledWith(
      'artists',
      'year',
      100,
      50,
      undefined,
      undefined
    );
  });

  it("doesn't show the last list's rows while the next loads", async () => {
    const user = userEvent.setup();
    window.location.hash = '#rankings?type=artists&period=year';
    render(<RankingsPage />);
    await screen.findByText('Artist 1');
    mockPage.mockReturnValueOnce(new Promise(() => undefined));

    await user.click(screen.getByRole('button', { name: 'Next page' }));

    expect(screen.queryByText('Artist 1')).not.toBeInTheDocument();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('a custom range comes from the link', async () => {
    window.location.hash =
      '#rankings?type=tracks&period=custom&start=1700000000&end=1710000000&page=2';
    render(<RankingsPage />);

    await waitFor(() =>
      expect(mockPage).toHaveBeenCalledWith(
        'tracks',
        'custom',
        50,
        50,
        { startDate: 1700000000, endDate: 1710000000 },
        undefined
      )
    );
  });

  it('another period or list starts again at the top', async () => {
    const user = userEvent.setup();
    window.location.hash = '#rankings?type=artists&period=year&page=2';
    render(<RankingsPage />);
    await screen.findByText('Artist 51');

    await user.click(screen.getByRole('button', { name: 'All Time' }));
    await waitFor(() =>
      expect(mockPage).toHaveBeenLastCalledWith(
        'artists',
        'all',
        0,
        50,
        undefined,
        undefined
      )
    );

    await user.selectOptions(screen.getByLabelText('List'), 'labels');
    await waitFor(() =>
      expect(mockPage).toHaveBeenLastCalledWith(
        'labels',
        'all',
        0,
        50,
        undefined,
        undefined
      )
    );
    expect(window.location.hash).toBe('#rankings?type=labels&period=all');
  });

  it('a genre comes from the link, and choosing one starts at the top', async () => {
    const user = userEvent.setup();
    window.location.hash =
      '#rankings?type=tracks&period=all&page=2&genre=Hip+Hop';
    render(<RankingsPage />);

    await waitFor(() =>
      expect(mockPage).toHaveBeenCalledWith(
        'tracks',
        'all',
        50,
        50,
        undefined,
        'Hip Hop'
      )
    );
    const select = screen.getByRole('combobox', { name: 'Genre' });
    expect(select).toHaveValue('Hip Hop');
    expect(await screen.findByText(/no known genre/)).toBeInTheDocument();

    await user.selectOptions(select, 'All genres');

    await waitFor(() =>
      expect(mockPage).toHaveBeenLastCalledWith(
        'tracks',
        'all',
        0,
        50,
        undefined,
        undefined
      )
    );
    expect(window.location.hash).toBe('#rankings?type=tracks&period=all');
  });

  it('lists the top genres, each opening its albums', async () => {
    const user = userEvent.setup();
    window.location.hash = '#rankings?type=artists&period=year&genre=Rock';
    render(<RankingsPage />);
    await screen.findByText('Artist 1');
    mockPage.mockClear();

    await user.selectOptions(screen.getByLabelText('List'), 'genres');

    const row = await screen.findByRole('button', { name: /Hip Hop/ });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Top Genres'
    );
    expect(window.location.hash).toBe('#rankings?type=genres&period=year');
    expect(screen.queryByLabelText('Genre')).not.toBeInTheDocument();
    expect(screen.queryByText('Artist 1')).not.toBeInTheDocument();
    expect(mockPage).not.toHaveBeenCalled();
    // It opens another list, so it isn't an on/off button
    expect(row).not.toHaveAttribute('aria-pressed');

    let finish: (value: unknown) => void = () => undefined;
    mockPage.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    await user.click(row);

    await waitFor(() =>
      expect(mockPage).toHaveBeenLastCalledWith(
        'albums',
        'year',
        0,
        50,
        undefined,
        'Hip Hop'
      )
    );
    expect(window.location.hash).toBe(
      '#rankings?type=albums&period=year&genre=Hip+Hop'
    );
    // Not the last list's page count while this one loads
    expect(screen.queryByText(/^Page 1 of/)).not.toBeInTheDocument();
    await act(async () => finish({ success: true, data: [], total: 0 }));
  });
});
