import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import { TopGenres } from '../../../../src/renderer/components/stats/TopGenres';

const summary = {
  genres: [
    { genre: 'Rock', playCount: 1200 },
    { genre: 'Hip Hop', playCount: 90 },
    { genre: 'Jazz', playCount: 1 },
  ],
  totalPlays: 1500,
  unknownPlays: 210,
  pendingArtists: 12,
};

describe('TopGenres', () => {
  it('ranks the genres, with plays and share of all plays', () => {
    render(<TopGenres summary={summary} onSelect={jest.fn()} />);

    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows.map(row => row.textContent)).toEqual([
      '1Rock80%1,200 plays',
      '2Hip Hop6%90 plays',
      '3Jazz<1%1 play',
    ]);
  });

  it('choosing a genre selects it, and again clears it', async () => {
    const user = userEvent.setup();
    const onSelect = jest.fn();
    const { rerender } = render(
      <TopGenres summary={summary} selected={null} onSelect={onSelect} />
    );
    expect(screen.getByRole('button', { name: /Rock/ })).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    await user.click(screen.getByRole('button', { name: /Hip Hop/ }));
    expect(onSelect).toHaveBeenLastCalledWith('Hip Hop');

    rerender(
      <TopGenres summary={summary} selected='Hip Hop' onSelect={onSelect} />
    );
    const row = screen.getByRole('button', { name: /Hip Hop/ });
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Rock/ })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    await user.click(row);
    expect(onSelect).toHaveBeenLastCalledWith(undefined);
  });

  it('says when it is loading, failed or has nothing', () => {
    const { rerender } = render(
      <TopGenres summary={null} onSelect={jest.fn()} />
    );
    expect(screen.getByText('Loading...')).toBeInTheDocument();

    rerender(<TopGenres summary={null} failed onSelect={jest.fn()} />);
    expect(screen.getByText('Could not load this list')).toBeInTheDocument();

    rerender(
      <TopGenres summary={{ ...summary, genres: [] }} onSelect={jest.fn()} />
    );
    expect(screen.getByText('No genres for this period')).toBeInTheDocument();
  });
});
