import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import ListenedTracks from '../../../src/renderer/components/ListenedTracks';
import { ListenedTrack } from '../../../src/shared/types';

const first: ListenedTrack = {
  track: 'Save Yourself',
  artist: 'Aesop Rock',
  album: 'Labor Days',
  timestamp: Date.UTC(2008, 5, 3, 12) / 1000,
};
const last: ListenedTrack = {
  track: 'Jazz Hands',
  artist: 'Blockhead',
  album: 'Garbology',
  timestamp: Math.floor(Date.now() / 1000) - 2 * 86400,
};

describe('ListenedTracks', () => {
  it('shows the first and most recent track with their albums and dates', () => {
    render(<ListenedTracks firstTrack={first} lastTrack={last} />);

    const firstRow = screen.getByText('First track').closest('div')!;
    expect(within(firstRow).getByText('Save Yourself')).toBeInTheDocument();
    expect(firstRow).toHaveTextContent('Aesop Rock');
    expect(firstRow).toHaveTextContent('Labor Days');
    expect(firstRow).toHaveTextContent('Jun 3, 2008');

    const lastRow = screen.getByText('Most recent track').closest('div')!;
    expect(within(lastRow).getByText('Jazz Hands')).toBeInTheDocument();
    expect(lastRow).toHaveTextContent('2 days ago');
  });

  it("leaves out the page's own artist and album", () => {
    render(
      <ListenedTracks
        firstTrack={first}
        lastTrack={first}
        pageArtist='aesop rock'
        pageAlbum='Labor Days'
      />
    );

    const firstRow = screen.getByText('First track').closest('div')!;
    expect(firstRow).not.toHaveTextContent('Aesop Rock');
    expect(firstRow).not.toHaveTextContent('Labor Days');
  });

  it('a track scrobbled with no album opens those plays, not every album', async () => {
    render(<ListenedTracks firstTrack={{ ...first, album: null }} />);

    await userEvent.click(screen.getByText('Save Yourself'));

    // (localStorage is a mock in these tests)
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'selectedTrack',
      JSON.stringify({
        artist: 'Aesop Rock',
        track: 'Save Yourself',
        album: 'Unknown album',
      })
    );
  });

  it('shows nothing without plays of a track', () => {
    const { container } = render(<ListenedTracks />);
    expect(container).toBeEmptyDOMElement();
  });
});
