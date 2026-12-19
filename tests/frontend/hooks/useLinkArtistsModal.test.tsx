import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import '@testing-library/jest-dom';

import {
  LinkChoice,
  useLinkArtistsModal,
} from '../../../src/renderer/hooks/useLinkArtistsModal';

/** Asks about one link and shows what came back */
const Asker: React.FC<{ historyArtist: string; collectionArtist: string }> = ({
  historyArtist,
  collectionArtist,
}) => {
  const [ask, LinkModal] = useLinkArtistsModal();
  const [answer, setAnswer] = useState<LinkChoice | null | 'pending'>(
    'pending'
  );
  return (
    <>
      <button
        onClick={async () =>
          setAnswer(await ask(historyArtist, collectionArtist))
        }
      >
        Link
      </button>
      <output>{JSON.stringify(answer)}</output>
      {LinkModal}
    </>
  );
};

const answer = () => JSON.parse(screen.getByRole('status').textContent ?? '');

describe('useLinkArtistsModal', () => {
  it('asks nothing when the names are one artist spelled the same way', async () => {
    render(
      <Asker historyArtist='the arcade fire' collectionArtist='Arcade Fire' />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() => expect(answer()).toEqual({}));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks when the names differ: same artist ticked, scrobble name unticked', async () => {
    render(
      <Asker
        historyArtist='John Williams/Boston Pops'
        collectionArtist='Gustav Holst, London Symphony Orchestra'
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await screen.findByRole('checkbox', { name: /same artist/i })
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', {
        name: /also scrobble records by gustav holst, london symphony orchestra as john williams\/boston pops/i,
      })
    ).not.toBeChecked();
  });

  it('gives back what you chose', async () => {
    render(
      <Asker
        historyArtist='John Williams/Boston Pops'
        collectionArtist='Gustav Holst, London Symphony Orchestra'
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Link' }));

    await userEvent.click(
      await screen.findByRole('checkbox', { name: /same artist/i })
    );
    await userEvent.click(
      screen.getByRole('button', { name: /^link plays$/i })
    );

    await waitFor(() =>
      expect(answer()).toEqual({ sameArtist: false, scrobbleAs: false })
    );
  });

  it('never scrobbles as another artist: unticking same artist turns that off', async () => {
    render(
      <Asker
        historyArtist='John Williams/Boston Pops'
        collectionArtist='Gustav Holst, London Symphony Orchestra'
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Link' }));
    const scrobbleAs = await screen.findByRole('checkbox', {
      name: /also scrobble/i,
    });
    await userEvent.click(scrobbleAs);

    await userEvent.click(
      screen.getByRole('checkbox', { name: /same artist/i })
    );

    expect(scrobbleAs).not.toBeChecked();
    expect(scrobbleAs).toBeDisabled();
    await userEvent.click(
      screen.getByRole('button', { name: /^link plays$/i })
    );
    await waitFor(() =>
      expect(answer()).toEqual({ sameArtist: false, scrobbleAs: false })
    );
  });

  it('gives back nothing when you cancel', async () => {
    render(
      <Asker
        historyArtist='Aesop Rock'
        collectionArtist='Aesop Rock, Blockhead'
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Link' }));

    await userEvent.click(
      await screen.findByRole('button', { name: /cancel/i })
    );

    await waitFor(() => expect(answer()).toBeNull());
  });
});
