import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';
import SettingsDataQualitySection from '../../../../src/renderer/components/settings/SettingsDataQualitySection';
import ApiService from '../../../../src/renderer/services/api';
import {
  DataQualityAppliedFix,
  DataQualityIssue,
  DataQualityReport,
} from '../../../../src/shared/types';

const mcd: DataQualityIssue = {
  id: 'mcd',
  kind: 'artist-spelling',
  group: 'artists',
  confidence: 'likely',
  candidates: [
    {
      id: 'the murder city devils',
      name: 'The Murder City Devils',
      plays: 250,
      spellings: [{ name: 'The Murder City Devils', plays: 250 }],
      canKeep: true,
    },
    {
      id: 'murder city devils',
      name: 'Murder City Devils',
      plays: 62,
      spellings: [
        { name: 'Murder City Devils', plays: 60 },
        { name: 'Murder City Devils, The', plays: 2 },
      ],
      canKeep: true,
    },
  ],
  targetId: 'the murder city devils',
  evidence: ['Both have plays of "Empty Bottles, Broken Hearts"'],
  plays: 312,
};

const dilaudid: DataQualityIssue = {
  id: 'dilaudid',
  kind: 'album-suffix',
  group: 'albums',
  confidence: 'likely',
  artist: 'Wavves',
  candidates: [
    {
      id: 'ep',
      name: 'Dilaudid - Ep',
      plays: 3,
      spellings: [{ name: 'Dilaudid - Ep', plays: 3 }],
      ownedTitle: 'Dilaudid EP',
      canKeep: true,
    },
    {
      id: 'plain',
      name: 'Dilaudid',
      plays: 9,
      spellings: [{ name: 'Dilaudid', plays: 9 }],
      canKeep: false,
    },
  ],
  targetId: 'ep',
  evidence: ['1 track in common'],
  plays: 12,
};

const hollow: DataQualityIssue = {
  id: 'hollow',
  kind: 'track-number',
  group: 'tracks',
  confidence: 'likely',
  artist: 'Waxahatchee',
  album: 'Cerulean Salt',
  candidates: [
    {
      id: 'clean',
      name: 'Hollow Bedroom',
      plays: 6,
      spellings: [{ name: 'Hollow Bedroom', plays: 6 }],
      canKeep: true,
    },
    {
      id: 'numbered',
      name: '01 Hollow Bedroom',
      plays: 2,
      spellings: [{ name: '01 Hollow Bedroom', plays: 2 }],
      canKeep: true,
    },
  ],
  targetId: 'clean',
  evidence: ['"01 Hollow Bedroom" has a track number in front'],
  plays: 8,
};

const appliedFix: DataQualityAppliedFix = {
  id: 'fix-1',
  issueId: 'old',
  kind: 'album-suffix',
  group: 'albums',
  summary: 'Counted "Just a Friend - Ep" as "Just a Friend" by Biz Markie',
  appliedAt: new Date('2026-11-30T12:00:00Z').getTime(),
  changes: 2,
};

const httpError = (status: number, error: string) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status, data: { success: false, error } },
  });

function setup(report: Partial<DataQualityReport> = {}) {
  const full: DataQualityReport = {
    open: [mcd, dilaudid, hollow],
    ignored: [],
    applied: [appliedFix],
    ...report,
  };
  const api = {
    getDataQuality: jest.fn().mockResolvedValue(full),
    applyDataQualityFix: jest.fn().mockResolvedValue({
      ...appliedFix,
      id: 'fix-2',
      summary: 'Counted "Murder City Devils" as "The Murder City Devils"',
    }),
    ignoreDataQualityIssue: jest.fn().mockResolvedValue(undefined),
    restoreDataQualityIssue: jest.fn().mockResolvedValue(undefined),
    undoDataQualityFix: jest.fn().mockResolvedValue(undefined),
  };
  const onOpenCount = jest.fn();
  render(
    <SettingsDataQualitySection
      api={api as unknown as ApiService}
      onOpenCount={onOpenCount}
    />
  );
  return { api, onOpenCount };
}

const card = (name: RegExp | string) =>
  screen
    .getAllByRole('listitem')
    .find(item => within(item).queryByRole('heading', { name }))!;

describe('SettingsDataQualitySection', () => {
  it('lists the open issues by kind, with counts, and reports the open count', async () => {
    const { onOpenCount } = setup();

    expect(
      await screen.findByRole('heading', { name: 'Artists (1)' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Albums (1)' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Tracks (1)' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open (3)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      screen.getByRole('button', { name: 'Applied (1)' })
    ).toBeInTheDocument();
    expect(onOpenCount).toHaveBeenLastCalledWith(3);
  });

  it('leads with the change, each name with its plays, then the reasons', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Artists (1)' });
    const issue = within(card(/Murder City Devils/));

    expect(
      issue.getByRole('heading', {
        name: /^Murder City Devils\s*62 plays\s*counts as\s*The Murder City Devils\s*250 plays$/,
      })
    ).toBeInTheDocument();
    expect(
      issue.getByText('Also scrobbled as "Murder City Devils, The" (2)')
    ).toBeInTheDocument();
    expect(
      issue.getByText('Both have plays of "Empty Bottles, Broken Hearts"')
    ).toBeInTheDocument();
    // No form until you want another name
    expect(issue.queryByRole('radio')).toBeNull();
    expect(issue.queryByText('Likely the same')).toBeNull();
  });

  it('says where an album or track is, and which album you own', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Albums (1)' });

    expect(within(card(/Dilaudid/)).getByText('by Wavves')).toBeInTheDocument();
    expect(
      within(card(/Dilaudid/)).getByText('On your shelf: Dilaudid EP')
    ).toBeInTheDocument();
    expect(
      within(card(/Hollow Bedroom/)).getByText(
        'on Cerulean Salt by Waxahatchee'
      )
    ).toBeInTheDocument();
  });

  it('a name linked to your record is kept, and says why', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Albums (1)' });
    const issue = within(card(/Dilaudid/));

    expect(
      issue.getByText(
        '"Dilaudid - Ep" is linked to your record, so its name is kept'
      )
    ).toBeInTheDocument();
    expect(issue.queryByRole('button', { name: 'Change name' })).toBeNull();
  });

  it('Count as one keeps the name you pick, then reloads and says what it did', async () => {
    const { api } = setup();
    await screen.findByRole('heading', { name: 'Artists (1)' });
    const issue = within(card(/Murder City Devils/));
    api.getDataQuality.mockResolvedValue({
      open: [dilaudid, hollow],
      ignored: [],
      applied: [appliedFix],
    });

    await userEvent.click(issue.getByRole('button', { name: 'Change name' }));
    expect(
      issue.getByRole('radio', { name: /^The Murder City Devils · 250 plays/ })
    ).toBeChecked();
    await userEvent.click(
      issue.getByRole('radio', { name: /^Murder City Devils · 62 plays/ })
    );
    expect(
      issue.getByRole('heading', {
        name: /^The Murder City Devils\s*250 plays\s*counts as\s*Murder City Devils\s*62 plays$/,
      })
    ).toBeInTheDocument();
    await userEvent.click(issue.getByRole('button', { name: 'Count as one' }));

    expect(api.applyDataQualityFix).toHaveBeenCalledWith(
      'mcd',
      'murder city devils'
    );
    expect(
      await screen.findByText(
        'Counted "Murder City Devils" as "The Murder City Devils"'
      )
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Artists (1)' })
      ).not.toBeInTheDocument()
    );
  });

  it('an issue fixed meanwhile says so and reloads', async () => {
    const { api } = setup();
    await screen.findByRole('heading', { name: 'Artists (1)' });
    api.applyDataQualityFix.mockRejectedValueOnce(
      httpError(404, 'That issue is no longer found: it may already be fixed')
    );

    await userEvent.click(
      within(card(/Murder City Devils/)).getByRole('button', {
        name: 'Count as one',
      })
    );

    expect(
      await screen.findByText(
        'That issue is no longer found: it may already be fixed'
      )
    ).toBeInTheDocument();
    expect(api.getDataQuality).toHaveBeenCalledTimes(2);
  });

  it('Ignore moves it to Ignored, where Restore brings it back', async () => {
    const { api } = setup();
    await screen.findByRole('heading', { name: 'Artists (1)' });
    api.getDataQuality.mockResolvedValue({
      open: [dilaudid, hollow],
      ignored: [mcd],
      applied: [],
    });

    await userEvent.click(
      within(card(/Murder City Devils/)).getByRole('button', { name: 'Ignore' })
    );
    expect(api.ignoreDataQualityIssue).toHaveBeenCalledWith('mcd');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Ignored (1)' })
    );
    const ignored = within(card(/Murder City Devils/));
    expect(ignored.queryByRole('button', { name: 'Count as one' })).toBeNull();
    await userEvent.click(ignored.getByRole('button', { name: 'Restore' }));

    expect(api.restoreDataQualityIssue).toHaveBeenCalledWith('mcd');
  });

  it('Applied lists fixes with Undo, and says why an Undo was refused', async () => {
    const { api } = setup();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Applied (1)' })
    );

    const fix = within(screen.getByRole('listitem'));
    expect(fix.getByText(appliedFix.summary)).toBeInTheDocument();
    expect(fix.getByText(/2 mappings/)).toBeInTheDocument();

    api.undoDataQualityFix.mockRejectedValueOnce(
      httpError(409, "Can't undo: a mapping it made was changed since.")
    );
    await userEvent.click(fix.getByRole('button', { name: 'Undo' }));
    expect(api.undoDataQualityFix).toHaveBeenCalledWith('fix-1');
    expect(
      await screen.findByText(
        "Can't undo: a mapping it made was changed since."
      )
    ).toBeInTheDocument();

    await userEvent.click(fix.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Undone')).toBeInTheDocument();
  });

  it('says when there is nothing to fix', async () => {
    const { onOpenCount } = setup({ open: [], applied: [] });

    expect(await screen.findByText(/No names to fix/)).toBeInTheDocument();
    expect(onOpenCount).toHaveBeenLastCalledWith(0);
  });

  it('shows a load error with Retry', async () => {
    const getDataQuality = jest
      .fn()
      .mockRejectedValueOnce(new Error('Server down'))
      .mockResolvedValue({ open: [mcd], ignored: [], applied: [] });
    render(
      <SettingsDataQualitySection
        api={{ getDataQuality } as unknown as ApiService}
      />
    );

    expect(await screen.findByText('Server down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByRole('heading', { name: 'Artists (1)' })
    ).toBeInTheDocument();
  });
});
