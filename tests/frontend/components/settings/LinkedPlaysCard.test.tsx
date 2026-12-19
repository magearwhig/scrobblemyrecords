import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import LinkedPlaysCard from '../../../../src/renderer/components/settings/LinkedPlaysCard';
import ApiService from '../../../../src/renderer/services/api';
import { AlbumMapping } from '../../../../src/shared/types';

const mockApi = {
  getDiscoveryAlbumMappings: jest.fn(),
  setAlbumMappingSameArtist: jest.fn(),
  getArtistMappings: jest.fn(),
  removeArtistMapping: jest.fn(),
};

jest.mock('../../../../src/renderer/services/api', () => ({
  __esModule: true,
  default: jest.fn(),
  getApiService: () => mockApi,
}));

const link = (o: Partial<AlbumMapping>): AlbumMapping => ({
  historyArtist: 'a',
  historyAlbum: 'b',
  collectionId: 1,
  collectionArtist: 'A',
  collectionAlbum: 'B',
  createdAt: 1,
  ...o,
});

const HOLST = 'Gustav Holst, London Symphony Orchestra';

const renderCard = () =>
  render(<LinkedPlaysCard api={mockApi as unknown as ApiService} />);

describe('LinkedPlaysCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApi.getDiscoveryAlbumMappings.mockResolvedValue([
      link({
        historyArtist: 'john williams/boston pops',
        historyAlbum: 'the planets',
        collectionArtist: HOLST,
        collectionAlbum: 'The Planets, Opus 32',
      }),
      link({
        historyArtist: 'aesop rock',
        historyAlbum: 'garbology',
        collectionArtist: 'Aesop Rock, Blockhead',
        collectionAlbum: 'Garbology',
        sameArtist: false,
      }),
      // Only the spelling differs: not worth asking about
      link({
        historyArtist: 'the arcade fire',
        historyAlbum: 'funeral',
        collectionArtist: 'Arcade Fire',
        collectionAlbum: 'Funeral',
      }),
      // A compilation: its tracks are by other artists
      link({
        historyArtist: 'tha dogg pound',
        historyAlbum: 'death row greatest hits',
        collectionArtist: 'Various',
        collectionAlbum: 'Death Row Greatest Hits',
      }),
      // Only a Discogs number differs
      link({
        historyArtist: 'atmosphere',
        historyAlbum: 'god loves ugly',
        collectionArtist: 'Atmosphere (2)',
        collectionAlbum: 'God Loves Ugly',
      }),
      // An album merge, not a link to a record
      link({
        historyArtist: 'someone',
        historyAlbum: 'x',
        collectionId: 0,
        collectionArtist: 'someone else',
        collectionAlbum: 'y',
      }),
    ]);
    mockApi.getArtistMappings.mockResolvedValue({
      mappings: [
        // Made when the plays were linked
        {
          discogsName: HOLST,
          lastfmName: 'john williams/boston pops',
          dateAdded: 1,
        },
        {
          discogsName: 'Aesop Rock, Blockhead',
          lastfmName: 'aesop rock',
          dateAdded: 1,
        },
        // Made for the compilation link: every Various record scrobbled
        // as one of its artists
        { discogsName: 'Various', lastfmName: 'tha dogg pound', dateAdded: 1 },
        // A spelling fix: only the Discogs number differs
        {
          discogsName: 'Atmosphere (2)',
          lastfmName: 'atmosphere',
          dateAdded: 1,
        },
        // Made by hand, nothing to do with a link
        { discogsName: 'Lice (9)', lastfmName: 'lice', dateAdded: 1 },
        // A link's record whose scrobble name was changed by hand
        {
          discogsName: 'Arcade Fire',
          lastfmName: 'Arcade Fire (band)',
          dateAdded: 1,
        },
      ],
      stats: { totalMappings: 3 },
    });
    mockApi.setAlbumMappingSameArtist.mockResolvedValue(undefined);
    mockApi.removeArtistMapping.mockResolvedValue({});
  });

  const linksList = () => {
    renderCard();
    return screen.findByRole('list', {
      name: /plays linked to a record by another name/i,
    });
  };

  it('shows only the error when the links fail to load', async () => {
    mockApi.getDiscoveryAlbumMappings.mockRejectedValue(new Error('down'));
    const { container } = renderCard();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not load/i
    );
    expect(screen.queryByText(/no plays are linked/i)).not.toBeInTheDocument();
    expect(
      container.querySelector('.settings-section-badge')
    ).not.toBeInTheDocument();
  });

  it('lists plays linked to a record under a different artist name', async () => {
    const list = await linksList();
    const rows = within(list).getAllByRole('listitem');

    expect(rows.map(r => r.getAttribute('aria-label'))).toEqual([
      'john williams/boston pops – the planets',
      'aesop rock – garbology',
    ]);
    expect(rows[0]).toHaveTextContent('The Planets, Opus 32');
  });

  it('shows which links count as the same artist', async () => {
    const list = await linksList();
    const same = (name: string) =>
      within(within(list).getByRole('listitem', { name })).getByRole(
        'checkbox',
        { name: /same artist/i }
      );

    expect(same('john williams/boston pops – the planets')).toBeChecked();
    expect(same('aesop rock – garbology')).not.toBeChecked();
  });

  it('marks a link as between different artists', async () => {
    const list = await linksList();

    await userEvent.click(
      within(
        within(list).getByRole('listitem', {
          name: 'john williams/boston pops – the planets',
        })
      ).getByRole('checkbox', { name: /same artist/i })
    );

    expect(mockApi.setAlbumMappingSameArtist).toHaveBeenCalledWith(
      'john williams/boston pops',
      'the planets',
      false
    );
    expect(
      within(
        within(list).getByRole('listitem', {
          name: 'john williams/boston pops – the planets',
        })
      ).getByRole('checkbox', { name: /same artist/i })
    ).not.toBeChecked();
  });

  it('lists the scrobble names that came with a link', async () => {
    renderCard();
    const names = await screen.findByRole('list', {
      name: /scrobble names made when plays were linked/i,
    });
    const rows = within(names).getAllByRole('listitem');

    // Spelling fixes aren't listed: undoing one would scrobble "Atmosphere (2)"
    expect(rows.map(r => r.getAttribute('aria-label'))).toEqual([
      HOLST,
      'Aesop Rock, Blockhead',
      'Various',
    ]);
    expect(rows[0]).toHaveTextContent('Scrobbles as john williams/boston pops');
  });

  it('can scrobble a record under its own name again', async () => {
    renderCard();
    const names = await screen.findByRole('list', {
      name: /scrobble names made when plays were linked/i,
    });

    await userEvent.click(
      within(
        within(names).getByRole('listitem', { name: 'Aesop Rock, Blockhead' })
      ).getByRole('button', { name: /scrobble as aesop rock, blockhead/i })
    );

    await waitFor(() =>
      expect(mockApi.removeArtistMapping).toHaveBeenCalledWith(
        'Aesop Rock, Blockhead'
      )
    );
    expect(
      within(names).queryByRole('listitem', { name: 'Aesop Rock, Blockhead' })
    ).not.toBeInTheDocument();
  });
});
