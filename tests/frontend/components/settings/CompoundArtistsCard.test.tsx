import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import CompoundArtistsCard from '../../../../src/renderer/components/settings/CompoundArtistsCard';
import ApiService from '../../../../src/renderer/services/api';
import { CompoundArtistCandidate } from '../../../../src/shared/types';

const mockApi = {
  getCompoundArtistMappings: jest.fn(),
  addCompoundArtistMapping: jest.fn(),
  deleteCompoundArtistMapping: jest.fn(),
  getCompoundArtistCandidates: jest.fn(),
  dismissCompoundArtist: jest.fn(),
  removeArtistMapping: jest.fn(),
};

jest.mock('../../../../src/renderer/services/api', () => ({
  __esModule: true,
  default: jest.fn(),
  getApiService: () => mockApi,
}));

const candidate = (
  o: Partial<CompoundArtistCandidate> & { compoundName: string }
): CompoundArtistCandidate => ({
  components: o.compoundName.split(', '),
  records: [],
  scrobblesAs: null,
  oneArtist: false,
  ...o,
});

const renderCard = () =>
  render(<CompoundArtistsCard api={mockApi as unknown as ApiService} />);

describe('CompoundArtistsCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApi.getCompoundArtistMappings.mockResolvedValue({
      mappings: [
        {
          compoundName: 'M Slago, Homeboy Sandman',
          components: ['M Slago', 'Homeboy Sandman'],
          autoDetected: false,
          createdAt: 1,
        },
      ],
      total: 1,
    });
    mockApi.addCompoundArtistMapping.mockResolvedValue({});
    mockApi.deleteCompoundArtistMapping.mockResolvedValue({});
    mockApi.dismissCompoundArtist.mockResolvedValue(undefined);
    mockApi.removeArtistMapping.mockResolvedValue(undefined);
    mockApi.getCompoundArtistCandidates.mockResolvedValue([
      candidate({
        compoundName: 'Aesop Rock, Blockhead',
        records: ['Garbology'],
        scrobblesAs: 'aesop rock',
      }),
      candidate({
        compoundName: 'Billy Woods, Kenny Segal',
        records: ['Maps'],
      }),
      // Scrobbles under the group's own name
      candidate({
        compoundName: 'Aesop Rock, Homeboy Sandman',
        records: ['Lice'],
        scrobblesAs: 'lice',
      }),
      candidate({
        compoundName: 'The Genius, GZA',
        records: ['Liquid Swords'],
        oneArtist: true,
      }),
      // The group is also named in the credit
      candidate({
        compoundName: 'Aesop Rock, Homeboy Sandman, Lice (9)',
        components: ['Aesop Rock', 'Homeboy Sandman', 'Lice'],
        records: ['Ask Anyone'],
        scrobblesAs: 'lice',
      }),
      // Scrobbles as the credit itself, without the Discogs number
      candidate({
        compoundName: 'David Bazan, Sean Lane (3)',
        components: ['David Bazan', 'Sean Lane'],
        records: ['Rare Coins'],
        scrobblesAs: 'David Bazan, Sean Lane',
      }),
    ]);
  });

  it('explains the three settings in one line each', async () => {
    renderCard();

    const help = await screen.findByRole('note');
    expect(help).toHaveTextContent(/artist mapping/i);
    expect(help).toHaveTextContent(/file under/i);
    expect(help).toHaveTextContent(/count for each artist/i);
  });

  it('lists the credits you split', async () => {
    renderCard();

    const row = await screen.findByRole('listitem', {
      name: 'M Slago, Homeboy Sandman',
    });
    expect(row).toHaveTextContent('Counts for M Slago and Homeboy Sandman');
  });

  it("changes a split's artists", async () => {
    renderCard();
    const row = await screen.findByRole('listitem', {
      name: 'M Slago, Homeboy Sandman',
    });

    await userEvent.click(within(row).getByRole('button', { name: /edit/i }));
    const field = within(row).getByLabelText(/artists/i);
    await userEvent.clear(field);
    await userEvent.type(field, 'M. Slago, Homeboy Sandman');
    await userEvent.click(within(row).getByRole('button', { name: /save/i }));

    expect(mockApi.addCompoundArtistMapping).toHaveBeenCalledWith(
      'M Slago, Homeboy Sandman',
      ['M. Slago', 'Homeboy Sandman']
    );
  });

  it('stops splitting a credit once you confirm', async () => {
    renderCard();
    const row = await screen.findByRole('listitem', {
      name: 'M Slago, Homeboy Sandman',
    });

    await userEvent.click(
      within(row).getByRole('button', { name: /stop splitting/i })
    );
    await userEvent.click(
      screen.getByRole('button', { name: /^stop splitting$/i, hidden: false })
    );

    await waitFor(() =>
      expect(mockApi.deleteCompoundArtistMapping).toHaveBeenCalledWith(
        'M Slago, Homeboy Sandman'
      )
    );
  });

  it('adds a split by hand, with the artists filled in from the credit', async () => {
    renderCard();
    await screen.findByRole('listitem', { name: 'M Slago, Homeboy Sandman' });

    await userEvent.type(
      screen.getByLabelText(/^credit$/i),
      'Low (2), Shearwater'
    );
    expect(screen.getByLabelText(/^artists to count/i)).toHaveValue(
      'Low, Shearwater'
    );
    await userEvent.click(screen.getByRole('button', { name: /^add$/i }));

    expect(mockApi.addCompoundArtistMapping).toHaveBeenCalledWith(
      'Low (2), Shearwater',
      ['Low', 'Shearwater']
    );
  });

  it('explains another name of one artist (a pseudonym)', async () => {
    renderCard();

    expect(await screen.findByRole('note')).toHaveTextContent(
      /another name.*viktor vaughn.*mf doom/i
    );
  });

  it('adds another name of one artist by hand', async () => {
    renderCard();
    await screen.findByRole('listitem', { name: 'M Slago, Homeboy Sandman' });

    await userEvent.type(screen.getByLabelText(/^credit$/i), 'Viktor Vaughn');
    await userEvent.clear(screen.getByLabelText(/^artists to count/i));
    await userEvent.type(
      screen.getByLabelText(/^artists to count/i),
      'MF Doom'
    );
    await userEvent.click(screen.getByRole('button', { name: /^add$/i }));

    expect(mockApi.addCompoundArtistMapping).toHaveBeenCalledWith(
      'Viktor Vaughn',
      ['MF Doom']
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Viktor Vaughn now counts for MF Doom.'
    );
  });

  it('lists another name as the artist behind it', async () => {
    mockApi.getCompoundArtistMappings.mockResolvedValue({
      mappings: [
        {
          compoundName: 'Viktor Vaughn',
          components: ['MF Doom'],
          autoDetected: false,
          createdAt: 1,
        },
      ],
      total: 1,
    });
    renderCard();

    const row = await screen.findByRole('listitem', { name: 'Viktor Vaughn' });
    expect(row).toHaveTextContent('Another name of MF Doom');
  });

  it('points to the Record-Store Filing section, in the same tab, for File under', async () => {
    renderCard();

    const help = await screen.findByRole('note');
    expect(help).toHaveTextContent(
      /file under \(record-store filing, below\)/i
    );
    expect(help).not.toHaveTextContent(/settings → filing/i);
  });

  it('shows only the error when the credits fail to load', async () => {
    mockApi.getCompoundArtistMappings.mockRejectedValue(new Error('down'));
    const { container } = renderCard();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not load/i
    );
    expect(screen.queryByText(/no credits split yet/i)).not.toBeInTheDocument();
    expect(
      container.querySelector('.settings-section-badge')
    ).not.toBeInTheDocument();
  });

  it('clears an earlier success message when a new split is invalid', async () => {
    renderCard();
    await screen.findByRole('listitem', { name: 'M Slago, Homeboy Sandman' });

    await userEvent.type(
      screen.getByLabelText(/^credit$/i),
      'Low (2), Shearwater'
    );
    await userEvent.click(screen.getByRole('button', { name: /^add$/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /now counts for/i
    );

    await userEvent.type(screen.getByLabelText(/^credit$/i), 'Solo');
    await userEvent.clear(screen.getByLabelText(/^artists to count/i));
    await userEvent.type(screen.getByLabelText(/^artists to count/i), 'Solo');
    await userEvent.click(screen.getByRole('button', { name: /^add$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/only for itself/i);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('clears an earlier success message when an edit is invalid', async () => {
    renderCard();
    const row = await screen.findByRole('listitem', {
      name: 'M Slago, Homeboy Sandman',
    });
    await userEvent.click(within(row).getByRole('button', { name: /edit/i }));
    await userEvent.click(within(row).getByRole('button', { name: /save/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /now counts for/i
    );

    const again = await screen.findByRole('listitem', {
      name: 'M Slago, Homeboy Sandman',
    });
    await userEvent.click(within(again).getByRole('button', { name: /edit/i }));
    const field = within(again).getByLabelText(/artists/i);
    await userEvent.clear(field);
    await userEvent.click(within(again).getByRole('button', { name: /save/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/at least one artist/i);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  describe('collaborations in your collection', () => {
    const open = async () => {
      renderCard();
      await userEvent.click(
        await screen.findByRole('button', { name: /find collaborations/i })
      );
      return screen.findByRole('list', {
        name: /collaborations you could split/i,
      });
    };
    const rowOf = (list: HTMLElement, name: string) =>
      within(list).getByRole('listitem', { name });

    it('lists them with their records and how they scrobble, splitting nothing yet', async () => {
      const list = await open();

      const garbology = rowOf(list, 'Aesop Rock, Blockhead');
      expect(garbology).toHaveTextContent('Garbology');
      expect(garbology).toHaveTextContent(/scrobbles as aesop rock/i);
      expect(mockApi.addCompoundArtistMapping).not.toHaveBeenCalled();
    });

    it('ticks collaborations scrobbled under their first artist or their own name, not group names or one artist under two names', async () => {
      const list = await open();
      const split = (name: string) =>
        within(rowOf(list, name)).getByRole('checkbox', {
          name: /count for each artist/i,
        });

      expect(split('Aesop Rock, Blockhead')).toBeChecked();
      expect(split('Billy Woods, Kenny Segal')).toBeChecked();
      expect(split('Aesop Rock, Homeboy Sandman')).not.toBeChecked();
      expect(split('Aesop Rock, Homeboy Sandman, Lice (9)')).not.toBeChecked();
      expect(split('David Bazan, Sean Lane (3)')).toBeChecked();
      // It already scrobbles as the full credit, spelled without the number
      expect(
        within(rowOf(list, 'David Bazan, Sean Lane (3)')).queryByRole(
          'checkbox',
          { name: /scrobble as .*full credit/i }
        )
      ).not.toBeInTheDocument();
      expect(split('The Genius, GZA')).not.toBeChecked();
      expect(rowOf(list, 'The Genius, GZA')).toHaveTextContent(
        /one artist under two names/i
      );
    });

    it('splits the ticked ones, keeping how they scrobble unless asked', async () => {
      const list = await open();

      await userEvent.click(
        within(rowOf(list, 'Billy Woods, Kenny Segal')).getByRole('checkbox', {
          name: /count for each artist/i,
        })
      );
      await userEvent.click(
        screen.getByRole('button', { name: /split the ticked ones/i })
      );

      await waitFor(() =>
        expect(mockApi.addCompoundArtistMapping).toHaveBeenCalledTimes(2)
      );
      expect(mockApi.addCompoundArtistMapping.mock.calls).toEqual([
        ['Aesop Rock, Blockhead', ['Aesop Rock', 'Blockhead']],
        ['David Bazan, Sean Lane (3)', ['David Bazan', 'Sean Lane']],
      ]);
      expect(mockApi.removeArtistMapping).not.toHaveBeenCalled();
    });

    it('can also scrobble a split credit under its full name again', async () => {
      const list = await open();
      const row = rowOf(list, 'Aesop Rock, Blockhead');

      await userEvent.click(
        within(row).getByRole('checkbox', {
          name: /scrobble as .*full credit/i,
        })
      );
      await userEvent.click(
        screen.getByRole('button', { name: /split the ticked ones/i })
      );

      await waitFor(() =>
        expect(mockApi.removeArtistMapping).toHaveBeenCalledWith(
          'Aesop Rock, Blockhead'
        )
      );
    });

    it("leaves one artist's name with a comma, and an artist with their band, unticked, saying why", async () => {
      mockApi.getCompoundArtistCandidates.mockResolvedValue([
        candidate({ compoundName: 'Tyler, The Creator' }),
        candidate({ compoundName: 'Earth, Wind & Fire' }),
        candidate({ compoundName: 'Prince, The New Power Generation' }),
        candidate({ compoundName: 'Max Romeo, The Upsetters' }),
        candidate({ compoundName: 'The Album Leaf, Bright Eyes' }),
        candidate({ compoundName: 'The Mountain Goats, John Vanderslice' }),
        candidate({ compoundName: 'Aesop Rock, Blockhead' }),
        candidate({ compoundName: 'Billy Woods, Kenny Segal' }),
      ]);
      const list = await open();
      const split = (name: string) =>
        within(rowOf(list, name)).getByRole('checkbox', {
          name: /count for each artist/i,
        });
      const note = /may be one artist's name or an artist with their band/i;

      for (const name of [
        'Tyler, The Creator',
        'Earth, Wind & Fire',
        'Prince, The New Power Generation',
        'Max Romeo, The Upsetters',
      ]) {
        expect(split(name)).not.toBeChecked();
        expect(rowOf(list, name)).toHaveTextContent(note);
      }
      for (const name of [
        'The Album Leaf, Bright Eyes',
        'The Mountain Goats, John Vanderslice',
        'Aesop Rock, Blockhead',
        'Billy Woods, Kenny Segal',
      ]) {
        expect(split(name)).toBeChecked();
        expect(rowOf(list, name)).not.toHaveTextContent(note);
      }
    });

    it("disables each row's choices while the ticked ones are being split", async () => {
      let finish: () => void = () => undefined;
      mockApi.addCompoundArtistMapping.mockImplementationOnce(
        () => new Promise<void>(resolve => (finish = resolve))
      );
      const list = await open();

      await userEvent.click(
        screen.getByRole('button', { name: /split the ticked ones/i })
      );

      const genius = rowOf(list, 'The Genius, GZA');
      expect(
        within(genius).getByRole('button', { name: /don't split/i })
      ).toBeDisabled();
      expect(
        within(genius).getByRole('checkbox', { name: /count for each artist/i })
      ).toBeDisabled();
      expect(
        within(rowOf(list, 'Aesop Rock, Blockhead')).getByRole('checkbox', {
          name: /scrobble as .*full credit/i,
        })
      ).toBeDisabled();

      finish();
      expect(await screen.findByRole('status')).toHaveTextContent(
        /split 3 credits/i
      );
      expect(
        within(rowOf(list, 'The Genius, GZA')).getByRole('button', {
          name: /don't split/i,
        })
      ).toBeEnabled();
    });

    it('keeps splitting when a scrobble name was already removed, and says so', async () => {
      mockApi.getCompoundArtistCandidates.mockResolvedValue([
        candidate({
          compoundName: 'Aesop Rock, Blockhead',
          scrobblesAs: 'aesop rock',
        }),
        candidate({
          compoundName: 'Billy Woods, Kenny Segal',
          scrobblesAs: 'billy woods',
        }),
      ]);
      mockApi.removeArtistMapping
        .mockRejectedValueOnce(new Error('No mapping'))
        .mockResolvedValueOnce(undefined);
      const list = await open();

      for (const name of [
        'Aesop Rock, Blockhead',
        'Billy Woods, Kenny Segal',
      ]) {
        await userEvent.click(
          within(rowOf(list, name)).getByRole('checkbox', {
            name: /scrobble as .*full credit/i,
          })
        );
      }
      await userEvent.click(
        screen.getByRole('button', { name: /split the ticked ones/i })
      );

      await waitFor(() =>
        expect(mockApi.removeArtistMapping).toHaveBeenCalledTimes(2)
      );
      expect(mockApi.addCompoundArtistMapping).toHaveBeenCalledTimes(2);
      expect(await screen.findByRole('status')).toHaveTextContent(
        /split 2 credits/i
      );
      expect(screen.getByRole('status')).toHaveTextContent(
        /aesop rock, blockhead/i
      );
    });

    it("remembers a credit you don't want split", async () => {
      const list = await open();

      await userEvent.click(
        within(rowOf(list, 'The Genius, GZA')).getByRole('button', {
          name: /don't split/i,
        })
      );

      await waitFor(() =>
        expect(mockApi.dismissCompoundArtist).toHaveBeenCalledWith(
          'The Genius, GZA'
        )
      );
      expect(
        within(list).queryByRole('listitem', { name: 'The Genius, GZA' })
      ).not.toBeInTheDocument();
    });
  });
});
