import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';

import ReleaseDataAge from '../../../src/renderer/components/ReleaseDataAge';
import { formatLocalDateOnly } from '../../../src/renderer/utils/dateUtils';
import { DiscogsRelease } from '../../../src/shared/types';

const mockApi = { refreshRelease: jest.fn() };
jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => mockApi,
}));
jest.mock('../../../src/renderer/context/AppContext', () => ({
  useApp: () => ({ state: { serverUrl: 'http://localhost:3001' } }),
}));

const SAVED_AT = Date.UTC(2026, 11, 26, 18);
const NOW_AT = Date.UTC(2027, 0, 1, 18);

const release: DiscogsRelease = {
  id: 7,
  title: 'Madvillainy',
  artist: 'Madvillain',
  format: ['Vinyl'],
  label: ['Stones Throw Records'],
  resource_url: '',
  cover_image: 'https://img/a.jpg?sig=1',
  tracklist: [{ position: 'A1', title: 'One' }],
  fetchedAt: SAVED_AT,
};

const setup = (props: Partial<DiscogsRelease> = {}, disabled = false) => {
  const onRefreshed = jest.fn();
  render(
    <ReleaseDataAge
      release={{ ...release, ...props }}
      onRefreshed={onRefreshed}
      disabled={disabled}
    />
  );
  return { onRefreshed, user: userEvent.setup() };
};
const button = () => screen.getByRole('button', { name: /refresh/i });

describe('ReleaseDataAge', () => {
  beforeEach(() => jest.clearAllMocks());

  it('says when the details are from', () => {
    setup();
    expect(
      screen.getByText(
        `Details from Discogs, saved ${formatLocalDateOnly(SAVED_AT)}`
      )
    ).toBeInTheDocument();
  });

  it('still offers a refresh when the date is unknown', () => {
    setup({ fetchedAt: undefined });
    expect(screen.getByText('Details from Discogs')).toBeInTheDocument();
    expect(button()).toBeEnabled();
  });

  it('hands over the new details and says the tracklist changed', async () => {
    const fresh = {
      ...release,
      tracklist: [
        { position: 'A1', title: 'One' },
        { position: 'B1', title: 'Two' },
      ],
      fetchedAt: NOW_AT,
    };
    mockApi.refreshRelease.mockResolvedValue(fresh);
    const { user, onRefreshed } = setup();

    await user.click(button());

    expect(mockApi.refreshRelease).toHaveBeenCalledWith(7);
    expect(onRefreshed).toHaveBeenCalledWith(fresh, true);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Updated: the tracklist changed'
    );
  });

  it('says so when Discogs has nothing new, whatever the cover link', async () => {
    const fresh = {
      ...release,
      cover_image: 'https://img/a.jpg?sig=2',
      fetchedAt: NOW_AT,
    };
    mockApi.refreshRelease.mockResolvedValue(fresh);
    const { user, onRefreshed } = setup();

    await user.click(button());

    expect(onRefreshed).toHaveBeenCalledWith(fresh, false);
    expect(screen.getByRole('status')).toHaveTextContent(
      'No changes on Discogs'
    );
  });

  it('says so when something else changed', async () => {
    mockApi.refreshRelease.mockResolvedValue({ ...release, year: 2011 });
    const { user } = setup();

    await user.click(button());

    expect(screen.getByRole('status')).toHaveTextContent(/^Updated$/);
  });

  it("shows the server's reason when it fails", async () => {
    mockApi.refreshRelease.mockRejectedValue({
      response: { data: { error: 'Discogs is busy.' } },
    });
    const { user, onRefreshed } = setup();

    await user.click(button());

    expect(screen.getByRole('alert')).toHaveTextContent('Discogs is busy.');
    expect(onRefreshed).not.toHaveBeenCalled();
    expect(button()).toBeEnabled();
  });

  it('ignores the answer once the record is closed', async () => {
    let answer: (r: DiscogsRelease) => void = () => undefined;
    mockApi.refreshRelease.mockReturnValue(new Promise(r => (answer = r)));
    const onRefreshed = jest.fn();
    const onBusyChange = jest.fn();
    const { unmount } = render(
      <ReleaseDataAge
        release={release}
        onRefreshed={onRefreshed}
        onBusyChange={onBusyChange}
      />
    );
    await userEvent.setup().click(button());
    expect(onBusyChange).toHaveBeenLastCalledWith(true);

    unmount();
    await act(async () => answer(release));

    expect(onRefreshed).not.toHaveBeenCalled();
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it('waits while tracks are being scrobbled', () => {
    setup({}, true);
    expect(button()).toBeDisabled();
  });
});
