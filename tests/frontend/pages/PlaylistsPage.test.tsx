import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import PlaylistsPage from '../../../src/renderer/pages/PlaylistsPage';
import {
  Playlist,
  PlaylistEvaluation,
  PlaylistSong,
} from '../../../src/shared/types';

const mockApi = {
  getPlaylists: jest.fn(),
  getPlaylist: jest.fn(),
  previewPlaylist: jest.fn(),
  createPlaylist: jest.fn(),
  updatePlaylist: jest.fn(),
  deletePlaylist: jest.fn(),
  setPlaylistSongExcluded: jest.fn(),
};

jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => mockApi,
}));

const mockAddNotification = jest.fn();
jest.mock('../../../src/renderer/hooks/useNotifications', () => ({
  useNotifications: () => ({ addNotification: mockAddNotification }),
  createSuccessNotification: (title: string, message: string) => ({
    title,
    message,
  }),
  createAlertNotification: (title: string, message: string) => ({
    title,
    message,
  }),
}));

const mockPlay = jest.fn();
jest.mock('../../../src/renderer/utils/spotifyUtils', () => ({
  playTrackOnSpotify: (...args: unknown[]) => mockPlay(...args),
}));

const rare: Playlist = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Rarely played Aesop Rock',
  source: 'owned+played',
  rules: [
    { id: 'artist', field: 'artist', op: 'anyOf', values: ['Aesop Rock'] },
    { id: 'plays', field: 'plays', op: 'atMost', value: 4 },
  ],
  sort: 'playsAsc',
  excluded: [],
  createdAt: 1,
  updatedAt: 1,
};

const song = (title: string, plays: number, owned = true): PlaylistSong => ({
  songKey: `aesop rock|${title.toLowerCase()}`,
  artist: 'Aesop Rock',
  title,
  album: owned ? 'Skelethon' : 'The Impossible Kid',
  year: owned ? 2012 : 2016,
  plays,
  lastPlayed: plays ? 1_700_000_000 : null,
  owned,
  foundIn: owned ? ['owned'] : ['played'],
  albums: [],
});

const evaluation = (
  overrides: Partial<PlaylistEvaluation> = {}
): PlaylistEvaluation => ({
  playlist: rare,
  songs: [song('Zero Dark Thirty', 0), song('Rings', 2, false)],
  excludedSongs: [],
  coverage: { ownedRecords: 31, ownedWithTracklist: 30, discography: [] },
  ...overrides,
});

describe('PlaylistsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.location.hash = '#playlists';
    mockApi.getPlaylists.mockResolvedValue([{ playlist: rare, songCount: 2 }]);
    mockApi.getPlaylist.mockResolvedValue(evaluation());
    mockApi.previewPlaylist.mockResolvedValue(evaluation());
    mockApi.setPlaylistSongExcluded.mockResolvedValue(rare);
  });

  it('opens the first playlist with its songs and how complete they are', async () => {
    render(<PlaylistsPage />);

    const table = await screen.findByRole('table');
    expect(mockApi.getPlaylist).toHaveBeenCalledWith(rare.id);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map(r => within(r).getAllByRole('cell')[1].textContent)
    ).toEqual(['Zero Dark ThirtyAesop Rock', 'RingsAesop Rock']);
    expect(rows[0]).toHaveTextContent('Never');
    expect(rows[1]).toHaveTextContent('Not owned');
    expect(screen.getByRole('status')).toHaveTextContent(
      '30 of 31 records you own have a tracklist'
    );
    expect(screen.getByLabelText('Name')).toHaveValue(
      'Rarely played Aesop Rock'
    );
    expect(
      screen.getByText('Aesop Rock', { selector: '.playlists-chip' })
    ).toBeInTheDocument();
  });

  it('copies the songs as "Artist - Title" lines', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(window.navigator, { clipboard: { writeText } });
    render(<PlaylistsPage />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: /copy all/i }));

    expect(writeText).toHaveBeenCalledWith(
      'Aesop Rock - Zero Dark Thirty\nAesop Rock - Rings'
    );
  });

  it('previews changes before they are saved, then saves them', async () => {
    mockApi.updatePlaylist.mockResolvedValue({
      ...rare,
      rules: [
        rare.rules[0],
        { id: 'plays', field: 'plays', op: 'atMost', value: 2 },
      ],
    });
    render(<PlaylistsPage />);
    await screen.findByRole('table');

    const plays = screen.getByLabelText('Number of plays');
    await userEvent.clear(plays);
    await userEvent.type(plays, '2');

    await waitFor(() =>
      expect(mockApi.previewPlaylist).toHaveBeenCalledWith(
        expect.objectContaining({
          rules: expect.arrayContaining([
            { id: 'plays', field: 'plays', op: 'atMost', value: 2 },
          ]),
        })
      )
    );
    await userEvent.click(
      screen.getByRole('button', { name: /save changes/i })
    );
    expect(mockApi.updatePlaylist).toHaveBeenCalledWith(
      rare.id,
      expect.objectContaining({ name: 'Rarely played Aesop Rock' })
    );
  });

  it('a new playlist needs an artist for a discography', async () => {
    mockApi.getPlaylists.mockResolvedValue([]);
    render(<PlaylistsPage />);

    await userEvent.selectOptions(
      await screen.findByLabelText('Songs from'),
      'discography'
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose an artist to include their discography'
    );
    expect(
      screen.getByRole('button', { name: /save playlist/i })
    ).toBeDisabled();
  });

  it('shows a discography still arriving', async () => {
    mockApi.getPlaylist.mockResolvedValue(
      evaluation({
        coverage: {
          ownedRecords: 31,
          ownedWithTracklist: 31,
          discography: [
            {
              artist: 'Aesop Rock',
              status: 'fetching',
              albums: 4,
              albumsTotal: 28,
            },
          ],
        },
      })
    );
    render(<PlaylistsPage />);

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Aesop Rock: getting albums from MusicBrainz (4 of 28 so far)'
    );
  });

  it('leaves a song out, and plays one on Spotify', async () => {
    render(<PlaylistsPage />);
    await screen.findByRole('table');

    await userEvent.click(
      screen.getByRole('button', { name: 'Play Rings on Spotify' })
    );
    expect(mockPlay).toHaveBeenCalledWith(
      'Aesop Rock',
      'Rings',
      'The Impossible Kid'
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Leave Rings out' })
    );
    expect(mockApi.setPlaylistSongExcluded).toHaveBeenCalledWith(
      rare.id,
      'aesop rock|rings',
      'Aesop Rock - Rings',
      true
    );
  });

  it("cancelling Delete doesn't save unsaved changes", async () => {
    render(<PlaylistsPage />);
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText('Name'), ' (gym)');

    await userEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: /cancel/i })
    );

    expect(mockApi.updatePlaylist).not.toHaveBeenCalled();
    expect(mockApi.deletePlaylist).not.toHaveBeenCalled();
  });

  it('choosing the open playlist again keeps its songs', async () => {
    render(<PlaylistsPage />);
    await screen.findByRole('table');

    await userEvent.click(
      screen.getByRole('button', { name: /rarely played aesop rock/i })
    );

    expect(screen.getByRole('table')).toBeInTheDocument();
  });
});
