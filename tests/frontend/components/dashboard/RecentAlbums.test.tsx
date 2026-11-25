import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { RecentAlbums } from '../../../../src/renderer/components/dashboard/RecentAlbums';
import { DashboardRecentAlbum } from '../../../../src/shared/types';

const album = (
  overrides: Partial<DashboardRecentAlbum> = {}
): DashboardRecentAlbum =>
  ({
    artist: 'U2',
    album: 'The Unforgettable Fire',
    coverUrl: null,
    lastPlayed: 0,
    inCollection: true,
    releaseId: 42,
    ...overrides,
  }) as DashboardRecentAlbum;

const seconds = (d: Date) => Math.floor(d.getTime() / 1000);

describe('RecentAlbums', () => {
  afterEach(() => {
    jest.useRealTimers();
    window.location.hash = '';
  });

  it('labels last night as Yesterday even under 24 hours later', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 9, 23, 14, 0));
    render(
      <RecentAlbums
        albums={[album({ lastPlayed: seconds(new Date(2026, 9, 22, 19, 43)) })]}
      />
    );

    expect(screen.getByText('Yesterday')).toBeInTheDocument();
    expect(screen.queryByText(/Today/)).not.toBeInTheDocument();
  });

  it('labels a play earlier today as Today', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 9, 23, 14, 0));
    render(
      <RecentAlbums
        albums={[album({ lastPlayed: seconds(new Date(2026, 9, 23, 0, 30)) })]}
      />
    );

    expect(screen.getByText(/^Today/)).toBeInTheDocument();
  });

  it('opens the album overview when a row is clicked, owned or not', () => {
    window.location.hash = '#home';
    const { container } = render(
      <RecentAlbums
        albums={[album({ inCollection: false, releaseId: undefined })]}
      />
    );

    fireEvent.click(
      container.querySelector('.dashboard-album-item') as HTMLElement
    );

    const params = new URLSearchParams(window.location.hash.split('?')[1]);
    expect(window.location.hash.startsWith('#album?')).toBe(true);
    expect(params.get('artist')).toBe('U2');
    expect(params.get('album')).toBe('The Unforgettable Fire');
    expect(params.get('from')).toBe('home');
  });

  it('opens your record from its own button', () => {
    window.location.hash = '#home';
    render(
      <RecentAlbums albums={[album({ lastPlayed: seconds(new Date()) })]} />
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Open your record of The Unforgettable Fire',
      })
    );

    expect(window.location.hash).toBe('#release-details?id=42&from=home');
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'selectedCollectionItemId',
      '42'
    );
  });

  it('has no record button for an album you do not own', () => {
    render(
      <RecentAlbums
        albums={[album({ inCollection: false, releaseId: undefined })]}
      />
    );

    expect(
      screen.queryByRole('button', { name: /open your record/i })
    ).not.toBeInTheDocument();
  });
});
