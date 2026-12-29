import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';
import GenreLine from '../../../src/renderer/components/GenreLine';
import { GenreAnswer } from '../../../src/shared/types';

const api = {
  getGenres: jest.fn(),
  setGenres: jest.fn(),
  clearGenres: jest.fn(),
};
jest.mock('../../../src/renderer/context/AppContext', () => ({
  useApp: () => ({ state: { serverUrl: 'http://localhost:3001' } }),
}));
jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => api,
}));

const found: GenreAnswer = {
  info: { genres: ['Hip Hop', 'Rock'], source: 'record' },
  overridden: false,
  editable: true,
};

describe('GenreLine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.getGenres.mockResolvedValue(found);
    api.setGenres.mockResolvedValue(undefined);
    api.clearGenres.mockResolvedValue(undefined);
  });

  it("links an album's genres to their top tracks, and says where they're from", async () => {
    render(<GenreLine artist='WHY?' album='Alopecia' />);

    expect(
      await screen.findByRole('link', { name: 'Hip Hop' })
    ).toHaveAttribute('href', '#rankings?type=tracks&period=all&genre=Hip+Hop');
    expect(screen.getByText(/from your record on Discogs/)).toBeInTheDocument();
    expect(api.getGenres).toHaveBeenCalledWith('WHY?', 'Alopecia');
  });

  it('changes them', async () => {
    const user = userEvent.setup();
    render(<GenreLine artist='WHY?' album='Alopecia' />);
    await user.click(
      await screen.findByRole('button', { name: 'Change genre' })
    );
    const box = (name: string) => screen.getByRole('checkbox', { name });
    expect(box('Hip Hop')).toBeChecked();
    expect(box('Jazz')).not.toBeChecked();
    api.getGenres.mockResolvedValue({
      info: { genres: ['Hip Hop'], source: 'album-override' },
      overridden: true,
      editable: true,
    });

    await user.click(box('Rock'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(api.setGenres).toHaveBeenCalledWith('WHY?', 'Alopecia', ['Hip Hop']);
    expect(await screen.findByText(/set by you/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo your change' }));
    await waitFor(() =>
      expect(api.clearGenres).toHaveBeenCalledWith('WHY?', 'Alopecia')
    );
  });

  it("can't save none, and says when saving fails", async () => {
    const user = userEvent.setup();
    api.getGenres.mockResolvedValue({ ...found, info: null });
    render(<GenreLine artist='Nobody' />);
    expect(await screen.findByText('Genre not known yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Set genre' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    // An artist's genre covers all their music
    expect(
      screen.getByText(/everything by Nobody, except albums/)
    ).toBeInTheDocument();
    api.setGenres.mockRejectedValue(new Error('no'));
    await user.click(screen.getByRole('checkbox', { name: 'Rock' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save'
    );
    expect(screen.getByRole('checkbox', { name: 'Rock' })).toBeChecked();
  });

  it("an album showing the artist's genre you set isn't its own to undo", async () => {
    api.getGenres.mockResolvedValue({
      info: { genres: ['Rock'], source: 'artist-override' },
      overridden: false,
      editable: true,
    });
    render(<GenreLine artist='WHY?' album='Aokohio' />);

    expect(
      await screen.findByText(/set by you for the artist/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Undo your change' })
    ).not.toBeInTheDocument();
  });

  it("a split credit's genres can't be changed there", async () => {
    api.getGenres.mockResolvedValue({ ...found, editable: false });
    render(<GenreLine artist='Aesop Rock, Blockhead' />);

    await screen.findByRole('link', { name: 'Hip Hop' });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows nothing when the genres could not be loaded', async () => {
    api.getGenres.mockRejectedValue(new Error('offline'));
    const { container } = render(<GenreLine artist='X' />);

    await waitFor(() => expect(api.getGenres).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
