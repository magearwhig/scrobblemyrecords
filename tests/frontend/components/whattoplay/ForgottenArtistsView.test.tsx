import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';
import ForgottenArtistsView from '../../../../src/renderer/components/whattoplay/ForgottenArtistsView';
import ApiService from '../../../../src/renderer/services/api';
import { imagesApi } from '../../../../src/renderer/services/statsApi';
import { playArtistOnSpotify } from '../../../../src/renderer/utils/spotifyUtils';
import { CollectionItem, ForgottenArtist } from '../../../../src/shared/types';

jest.mock('../../../../src/renderer/services/statsApi', () => ({
  imagesApi: { batchGetArtistImages: jest.fn() },
}));

jest.mock('../../../../src/renderer/utils/spotifyUtils', () => ({
  playArtistOnSpotify: jest.fn(),
}));

jest.mock('../../../../src/renderer/components/crates/AddToCrateMenu', () => ({
  __esModule: true,
  default: ({
    releaseIds,
    albumTitle,
  }: {
    releaseIds: number[];
    albumTitle: string;
  }) => (
    <button>{`Add ${albumTitle} (${releaseIds.join(',')}) to a crate`}</button>
  ),
}));

const mockBatchImages = imagesApi.batchGetArtistImages as jest.Mock;

const daysToBed = {
  id: 111,
  date_added: '2020-01-01T00:00:00Z',
  release: {
    id: 111,
    title: 'Putting the Days to Bed',
    artist: 'The Long Winters',
    format: ['Vinyl'],
    label: ['Barsuk'],
    resource_url: '',
  },
} as CollectionItem;

const longWinters: ForgottenArtist = {
  artist: 'The Long Winters',
  allTimePlayCount: 248,
  lastPlayed: 1600000000,
  firstPlayed: 1136073600,
  daysSincePlay: 1100,
  listeningDays: 90,
  yearsPlayed: 6,
  peak: { year: 2007, from: 2006, to: 2008, plays: 120, rank: 4 },
  topAlbum: { artist: 'The Long Winters', album: 'Ultimatum', plays: 80 },
  topTrack: {
    artist: 'The Long Winters',
    album: 'Ultimatum',
    track: 'Cinnamon',
    plays: 30,
  },
  ownedAlbum: {
    artist: 'The Long Winters',
    album: 'Putting the Days to Bed',
    plays: 60,
    collectionItem: daysToBed,
  },
  ownedCount: 4,
  ownedCoverUrl: 'https://img/days.jpg',
};

const clinic: ForgottenArtist = {
  artist: 'Clinic',
  allTimePlayCount: 194,
  lastPlayed: 1500000000,
  firstPlayed: 1100000000,
  daysSincePlay: 2000,
  listeningDays: 150,
  yearsPlayed: 3,
  peak: { year: 2005, from: 2005, to: 2005, plays: 90, rank: 1 },
  topAlbum: { artist: 'Clinic', album: 'Walking with Thee', plays: 70 },
  ownedCount: 0,
};

const viewSwitch = <span data-testid='view-switch' />;

function setup(
  artists: ForgottenArtist[] = [longWinters, clinic],
  hiddenCount = 2
) {
  const api = {
    getForgottenArtists: jest.fn().mockResolvedValue({
      artists,
      meta: {
        dormantDays: 365,
        minPlays: 50,
        totalMatching: artists.length,
        hiddenCount,
      },
    }),
    hideArtist: jest.fn().mockResolvedValue(undefined),
  };
  render(
    <ForgottenArtistsView
      api={api as unknown as ApiService}
      viewSwitch={viewSwitch}
    />
  );
  return api;
}

const rows = () => screen.getAllByRole('listitem');
const rowNames = () =>
  rows().map(row => within(row).getByRole('heading').textContent);

describe('ForgottenArtistsView', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.location.hash = '#what-to-play?tab=forgotten&view=artists';
    mockBatchImages.mockResolvedValue({
      success: true,
      data: { clinic: 'https://img/clinic.jpg' },
    });
  });

  afterEach(() => {
    window.location.hash = '';
  });

  it('loads artists not scrobbled in a year with 50+ plays, most played first', async () => {
    const api = setup();

    await screen.findByText('The Long Winters');
    expect(api.getForgottenArtists).toHaveBeenCalledWith(365, 50);
    expect(rowNames()).toEqual(['The Long Winters', 'Clinic']);
    expect(screen.getByTestId('view-switch')).toBeInTheDocument();
  });

  it('describes who the artist was to you', async () => {
    setup();
    const row = within((await screen.findAllByRole('listitem'))[0]);

    expect(row.getByText(/248 scrobbles/)).toBeInTheDocument();
    expect(row.getByText(/last scrobbled 3 years ago/)).toBeInTheDocument();
    expect(
      row.getByText('Listened on 90 days across 6 years')
    ).toBeInTheDocument();
    expect(
      row.getByText('Peak 2006–2008 · top 10 in 2007')
    ).toBeInTheDocument();
  });

  it('a one-year peak as your most played artist reads naturally', async () => {
    setup();
    const row = within((await screen.findAllByRole('listitem'))[1]);

    expect(
      row.getByText('Peak 2005 · your most played artist that year')
    ).toBeInTheDocument();
  });

  it('suggests where to start, linking the album and the track', async () => {
    setup();
    const row = within((await screen.findAllByRole('listitem'))[0]);

    expect(row.getByText('Start with')).toBeInTheDocument();
    expect(row.getByText('Ultimatum')).toBeInTheDocument();
    expect(row.getByText('Cinnamon')).toBeInTheDocument();
  });

  it('names the record to pull from your shelf, opens it and adds it to a crate', async () => {
    setup();
    const row = within((await screen.findAllByRole('listitem'))[0]);

    expect(row.getByText('On your shelf')).toBeInTheDocument();
    expect(row.getByText('Putting the Days to Bed')).toBeInTheDocument();
    expect(row.getByText('4 records')).toBeInTheDocument();
    expect(
      row.getByRole('button', {
        name: 'Add Putting the Days to Bed (111) to a crate',
      })
    ).toBeInTheDocument();

    await userEvent.click(
      row.getByRole('button', { name: 'Open Putting the Days to Bed' })
    );
    expect(window.location.hash).toMatch(/^#release-details\?id=111&/);
  });

  it("an artist you don't own has no shelf line", async () => {
    setup();
    const row = within((await screen.findAllByRole('listitem'))[1]);

    expect(row.queryByText('On your shelf')).not.toBeInTheDocument();
  });

  it("shows the artist's picture, or a cover of a record you own", async () => {
    setup();
    await screen.findByText('The Long Winters');

    await waitFor(() =>
      expect(
        document.querySelector('img[src="https://img/clinic.jpg"]')
      ).toBeInTheDocument()
    );
    expect(
      document.querySelector('img[src="https://img/days.jpg"]')
    ).toBeInTheDocument();
    expect(mockBatchImages).toHaveBeenCalledWith([
      'The Long Winters',
      'Clinic',
    ]);
  });

  it('plays the artist on Spotify', async () => {
    setup();
    const row = within((await screen.findAllByRole('listitem'))[1]);

    await userEvent.click(
      row.getByRole('button', { name: 'Play Clinic on Spotify' })
    );
    expect(playArtistOnSpotify).toHaveBeenCalledWith('Clinic');
  });

  it('changing the dormant period or minimum plays loads again', async () => {
    const api = setup();
    await screen.findByText('The Long Winters');

    await userEvent.selectOptions(
      screen.getByLabelText('Not scrobbled in:'),
      '730'
    );
    await userEvent.selectOptions(screen.getByLabelText('Min plays:'), '100');

    await waitFor(() =>
      expect(api.getForgottenArtists).toHaveBeenLastCalledWith(730, 100)
    );
  });

  it('Only artists I own leaves out artists with no records', async () => {
    setup();
    await screen.findByText('The Long Winters');

    await userEvent.click(screen.getByLabelText('Only artists I own'));

    expect(rowNames()).toEqual(['The Long Winters']);
    expect(screen.getByText('1 of 2 artists')).toBeInTheDocument();
  });

  it('sorts by longest forgotten, listening days, records owned and name', async () => {
    setup();
    await screen.findByText('The Long Winters');
    const sort = screen.getByLabelText('Sort by:');

    await userEvent.selectOptions(sort, 'dormant');
    expect(rowNames()).toEqual(['Clinic', 'The Long Winters']);

    await userEvent.selectOptions(sort, 'days');
    expect(rowNames()).toEqual(['Clinic', 'The Long Winters']);

    await userEvent.selectOptions(sort, 'owned');
    expect(rowNames()).toEqual(['The Long Winters', 'Clinic']);

    await userEvent.selectOptions(sort, 'name');
    expect(rowNames()).toEqual(['Clinic', 'The Long Winters']);
  });

  it('Hide removes the artist here and adds it to the hidden list', async () => {
    const api = setup();
    await screen.findByText('2 hidden');
    const row = within(rows()[1]);
    // The server leaves the artist out from now on
    api.getForgottenArtists.mockResolvedValue({
      artists: [longWinters],
      meta: {
        dormantDays: 365,
        minPlays: 50,
        totalMatching: 1,
        hiddenCount: 3,
      },
    });

    await userEvent.click(row.getByRole('button', { name: 'Hide Clinic' }));

    expect(api.hideArtist).toHaveBeenCalledWith('Clinic');
    await waitFor(() =>
      expect(api.getForgottenArtists).toHaveBeenCalledTimes(2)
    );
    await waitFor(() => expect(rowNames()).toEqual(['The Long Winters']));
    expect(screen.getByText('3 hidden')).toBeInTheDocument();
  });

  it('a list that was loading while you hid an artist does not bring it back', async () => {
    const api = setup();
    await screen.findByText('2 hidden');

    let finishHide = () => {};
    api.hideArtist.mockReturnValueOnce(
      new Promise<void>(resolve => {
        finishHide = resolve;
      })
    );
    let finishStale = (_: unknown) => {};
    api.getForgottenArtists
      .mockReturnValueOnce(
        new Promise(resolve => {
          finishStale = resolve;
        })
      )
      .mockResolvedValue({
        artists: [longWinters],
        meta: {
          dormantDays: 365,
          minPlays: 100,
          totalMatching: 1,
          hiddenCount: 3,
        },
      });

    // Hide, then change a filter before the hide is saved
    await userEvent.click(
      within(rows()[1]).getByRole('button', { name: 'Hide Clinic' })
    );
    await userEvent.selectOptions(screen.getByLabelText('Min plays:'), '100');
    finishHide();
    // The filter's answer was worked out before the hide, so it has Clinic
    finishStale({
      artists: [longWinters, clinic],
      meta: {
        dormantDays: 365,
        minPlays: 100,
        totalMatching: 2,
        hiddenCount: 2,
      },
    });

    await waitFor(() =>
      expect(screen.getByText('3 hidden')).toBeInTheDocument()
    );
    expect(rowNames()).toEqual(['The Long Winters']);
  });

  it('the hidden count opens the hidden list in Settings', async () => {
    setup();

    await userEvent.click(await screen.findByText('2 hidden'));

    expect(window.location.hash).toBe('#settings?tab=filters');
  });

  it('says what to change when no artist qualifies', async () => {
    setup([], 0);

    expect(await screen.findByText(/No forgotten artists/)).toBeInTheDocument();
  });

  it('shows the error with Retry', async () => {
    const api = setup();
    api.getForgottenArtists.mockRejectedValueOnce(new Error('Server down'));
    await screen.findByText('The Long Winters');

    await userEvent.selectOptions(screen.getByLabelText('Min plays:'), '100');
    expect(await screen.findByText('Server down')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('The Long Winters')).toBeInTheDocument();
  });
});
