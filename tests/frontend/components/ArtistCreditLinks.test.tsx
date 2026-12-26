import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import ArtistCreditLinks from '../../../src/renderer/components/ArtistCreditLinks';
import { forgetSplitCredits } from '../../../src/renderer/utils/artistCredits';
import { compoundMappingsChanged } from '../../../src/renderer/utils/compoundMappingEvents';

const getCompoundArtistMappings = jest.fn();

jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => ({ getCompoundArtistMappings }),
}));

const mapping = (compoundName: string, components: string[]) => ({
  compoundName,
  components,
  autoDetected: false,
  createdAt: 1,
});

const splits = (...mappings: ReturnType<typeof mapping>[]) =>
  getCompoundArtistMappings.mockResolvedValue({
    mappings,
    total: mappings.length,
  });

const link = (name: string) =>
  screen.findByRole('link', { name: `View artist details for ${name}` });

describe('ArtistCreditLinks', () => {
  beforeEach(() => {
    forgetSplitCredits();
    getCompoundArtistMappings.mockReset();
    splits(mapping('Aesop Rock, Blockhead', ['Aesop Rock', 'Blockhead']));
  });

  it('links each artist of a split credit', async () => {
    render(<ArtistCreditLinks credit='Aesop Rock, Blockhead' />);

    expect(await link('Aesop Rock')).toBeInTheDocument();
    expect(await link('Blockhead')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', {
        name: 'View artist details for Aesop Rock, Blockhead',
      })
    ).not.toBeInTheDocument();
  });

  it('shows another name as credited, opening the page of the artist behind it', async () => {
    splits(mapping('Viktor Vaughn', ['MF Doom']));

    render(<ArtistCreditLinks credit='Viktor Vaughn' />);
    // The link reads the same before the splits load
    await act(async () => {});
    await userEvent.click(await link('Viktor Vaughn'));

    expect(screen.getByText('Viktor Vaughn')).toBeInTheDocument();
    expect(screen.queryByText('MF Doom')).not.toBeInTheDocument();
    expect(localStorage.setItem).toHaveBeenLastCalledWith(
      'selectedArtist',
      'MF Doom'
    );
  });

  it('opens the artist behind another name within a split credit', async () => {
    splits(
      mapping('Viktor Vaughn', ['MF Doom']),
      mapping('Madvillain, Viktor Vaughn', ['Madvillain', 'Viktor Vaughn'])
    );

    render(<ArtistCreditLinks credit='Madvillain, Viktor Vaughn' />);
    await userEvent.click(await link('Viktor Vaughn'));
    expect(localStorage.setItem).toHaveBeenLastCalledWith(
      'selectedArtist',
      'MF Doom'
    );

    await userEvent.click(await link('Madvillain'));
    expect(localStorage.setItem).toHaveBeenLastCalledWith(
      'selectedArtist',
      'Madvillain'
    );
  });

  it('links a credit nobody split as one artist, commas or not', async () => {
    render(
      <>
        <ArtistCreditLinks credit='Tyler, The Creator' />
        <ArtistCreditLinks credit='Arcade Fire' />
      </>
    );

    expect(await link('Tyler, The Creator')).toBeInTheDocument();
    expect(await link('Arcade Fire')).toBeInTheDocument();
    expect(getCompoundArtistMappings).toHaveBeenCalled();
  });

  it('finds the split without Discogs numbers, spelled as the credit spells it', async () => {
    splits(mapping('billy woods, kenny segal', ['billy woods', 'kenny segal']));

    render(<ArtistCreditLinks credit='Billy Woods, Kenny Segal (2)' />);

    expect(await link('Billy Woods')).toBeInTheDocument();
    expect(await link('Kenny Segal')).toBeInTheDocument();
  });

  it('shows the label for a credit that is not split', async () => {
    render(<ArtistCreditLinks credit='aesop rock' label='Aesop Rock' />);

    expect(await screen.findByText('Aesop Rock')).toBeInTheDocument();
  });

  it('asks the server once for many credits', async () => {
    render(
      <>
        {Array.from({ length: 30 }, (_, i) => (
          <ArtistCreditLinks key={i} credit='Aesop Rock, Blockhead' />
        ))}
      </>
    );

    expect(
      await screen.findAllByRole('link', {
        name: 'View artist details for Blockhead',
      })
    ).toHaveLength(30);
    expect(getCompoundArtistMappings).toHaveBeenCalledTimes(1);
  });

  it('links the whole credit when the splits cannot be loaded', async () => {
    getCompoundArtistMappings.mockRejectedValue(new Error('offline'));

    render(<ArtistCreditLinks credit='Aesop Rock, Blockhead' />);

    expect(await link('Aesop Rock, Blockhead')).toBeInTheDocument();
  });

  it('follows a split made or undone elsewhere', async () => {
    render(<ArtistCreditLinks credit='Aesop Rock, Blockhead' />);
    expect(await link('Blockhead')).toBeInTheDocument();

    splits();
    await act(async () => compoundMappingsChanged());

    expect(await link('Aesop Rock, Blockhead')).toBeInTheDocument();
  });
});
