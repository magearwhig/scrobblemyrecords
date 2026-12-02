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
  revision: 'r-mcd',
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
  revision: 'r-dilaudid',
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
  revision: 'r-hollow',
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

const afraid: DataQualityIssue = {
  id: 'afraid',
  revision: 'r-afraid',
  kind: 'ownership',
  group: 'ownership',
  confidence: 'likely',
  artist: 'Wavves',
  candidates: [
    {
      id: 'record:7',
      name: 'Afraid of Heights',
      plays: 0,
      spellings: [],
      ownedTitle: 'Afraid of Heights',
      canKeep: true,
    },
    {
      id: 'wavves|afraid of heights - ep',
      name: 'Afraid of Heights - Ep',
      plays: 4,
      spellings: [{ name: 'Afraid of Heights - Ep', plays: 4 }],
      canKeep: false,
    },
  ],
  targetId: 'record:7',
  evidence: [
    'No plays count for your record "Afraid of Heights"',
    'Same title with and without "EP" or "Single"',
  ],
  plays: 4,
};

const gone: DataQualityIssue = {
  id: 'gone',
  revision: 'r-gone',
  kind: 'mapping-record-gone',
  group: 'mappings',
  confidence: 'likely',
  candidates: [],
  targetId: '',
  evidence: ['The record it links to is no longer in your collection'],
  plays: 5,
  mapping: {
    type: 'album',
    from: 'The Arcade Fire — Open Your Heart Or Die Trying',
    to: 'Arcade Fire — Open Your Heart Or Die Trying',
  },
  fixLabel: 'Unlink',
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
    applyDataQualityFixes: jest.fn().mockResolvedValue({
      applied: [appliedFix, appliedFix],
      skipped: [],
    }),
    ignoreDataQualityIssues: jest.fn().mockResolvedValue(undefined),
    restoreDataQualityIssues: jest.fn().mockResolvedValue(undefined),
    undoDataQualityFixes: jest
      .fn()
      .mockResolvedValue({ undone: ['fix-1'], failed: [] }),
    startDataQualityJudge: jest.fn().mockResolvedValue({}),
    cancelDataQualityJudge: jest.fn().mockResolvedValue(undefined),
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
      'murder city devils',
      'r-mcd'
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

  it('a record no play counts for: the album with plays counts as your record', async () => {
    const { api } = setup({ open: [afraid] });
    expect(
      await screen.findByRole('heading', { name: 'Your records (1)' })
    ).toBeInTheDocument();
    const issue = within(card(/Afraid of Heights/));

    expect(
      issue.getByRole('heading', {
        name: /^Afraid of Heights - Ep\s*4 plays\s*counts as\s*Afraid of Heights\s*your record$/,
      })
    ).toBeInTheDocument();
    expect(
      issue.getByText('No plays count for your record "Afraid of Heights"')
    ).toBeInTheDocument();
    // The record's name is the one kept; nothing to choose, nothing repeated
    expect(issue.queryByText(/is linked to your record/)).toBeNull();
    expect(issue.queryByText(/On your shelf/)).toBeNull();
    expect(issue.queryByRole('button', { name: 'Change name' })).toBeNull();

    await userEvent.click(issue.getByRole('button', { name: 'Count as one' }));
    expect(api.applyDataQualityFix).toHaveBeenCalledWith(
      'afraid',
      'record:7',
      'r-afraid'
    );
  });

  it('a mapping issue shows the mapping, and its fix by name', async () => {
    const { api } = setup({ open: [gone] });
    expect(
      await screen.findByRole('heading', { name: 'Mappings (1)' })
    ).toBeInTheDocument();
    const issue = within(card(/Open Your Heart/));

    expect(
      issue.getByRole('heading', {
        name: /^The Arcade Fire — Open Your Heart Or Die Trying\s*links to\s*Arcade Fire — Open Your Heart Or Die Trying$/,
      })
    ).toBeInTheDocument();
    expect(issue.getByText('5 plays')).toBeInTheDocument();
    expect(
      issue.getByText('The record it links to is no longer in your collection')
    ).toBeInTheDocument();
    expect(issue.queryByRole('button', { name: 'Count as one' })).toBeNull();

    await userEvent.click(issue.getByRole('button', { name: 'Unlink' }));
    expect(api.applyDataQualityFix).toHaveBeenCalledWith(
      'gone',
      undefined,
      'r-gone'
    );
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

  describe('possible matches', () => {
    const near: DataQualityIssue = {
      ...hollow,
      id: 'near',
      revision: 'r-near',
      kind: 'track-near',
      confidence: 'possible',
      candidates: [
        { ...hollow.candidates[0], id: 'a', name: 'Carparts', plays: 9 },
        { ...hollow.candidates[1], id: 'b', name: 'Carports', plays: 1 },
      ],
      targetId: 'a',
      evidence: ['Names one letter apart'],
      aiVerdict: {
        verdict: 'same',
        keep: 'a',
        reason: '"Carports" is a typo.',
        evidence: ['Names one letter apart'],
        model: 'qwen3.5:9b',
      },
    };

    it('are labelled, with what Ollama thought', async () => {
      setup({ open: [near] });
      await screen.findByRole('heading', { name: 'Tracks (1)' });
      const issue = within(card(/Carports/));

      expect(issue.getByText('Possible match')).toBeInTheDocument();
      expect(
        issue.getByText('Ollama (qwen3.5:9b): the same. "Carports" is a typo.')
      ).toBeInTheDocument();
    });

    it('Ask Ollama asks about the open possible matches', async () => {
      const { api } = setup({
        open: [near],
        judge: {
          available: true,
          running: false,
          done: 0,
          total: 0,
          failed: 0,
          pending: 1,
          model: 'qwen3.5:9b',
        },
      });
      await userEvent.click(
        await screen.findByRole('button', {
          name: 'Ask Ollama about 1 possible match',
        })
      );
      expect(api.startDataQualityJudge).toHaveBeenCalled();
    });

    it('shows progress while asking, and Cancel stops it', async () => {
      const { api } = setup({
        open: [near],
        judge: {
          available: true,
          running: true,
          done: 2,
          total: 5,
          failed: 0,
          pending: 3,
          model: 'qwen3.5:9b',
        },
      });
      expect(
        await screen.findByText('Asking qwen3.5:9b… 2 of 5')
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(api.cancelDataQualityJudge).toHaveBeenCalled();
    });

    it('says how to turn Ollama on when it is off', async () => {
      setup({
        open: [near],
        judge: {
          available: false,
          running: false,
          done: 0,
          total: 0,
          failed: 0,
          pending: 0,
        },
      });
      expect(
        await screen.findByText(
          'Turn on Ollama in Settings → AI to get its opinion on possible matches.'
        )
      ).toBeInTheDocument();
    });
  });

  describe('bulk', () => {
    const select = (name: RegExp) =>
      userEvent.click(within(card(name)).getByRole('checkbox'));

    it('selects issues and counts them as one in one go, with the name each row shows', async () => {
      const { api } = setup();
      await screen.findByRole('heading', { name: 'Artists (1)' });
      // Keep the other name on one row first
      const issue = within(card(/Murder City Devils/));
      await userEvent.click(issue.getByRole('button', { name: 'Change name' }));
      await userEvent.click(
        issue.getByRole('radio', { name: /^Murder City Devils/ })
      );
      await select(/Murder City Devils/);
      await select(/Hollow Bedroom/);

      const toolbar = screen.getByRole('toolbar', { name: 'Selected issues' });
      expect(within(toolbar).getByText('2 selected')).toBeInTheDocument();
      await userEvent.click(
        within(toolbar).getByRole('button', { name: 'Count as one (2)' })
      );

      expect(api.applyDataQualityFixes).toHaveBeenCalledWith([
        {
          issueId: 'mcd',
          targetId: 'murder city devils',
          revision: 'r-mcd',
        },
        { issueId: 'hollow', targetId: 'clean', revision: 'r-hollow' },
      ]);
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Counted 2 as one'
      );
      expect(screen.queryByRole('toolbar')).toBeNull();
    });

    it('lists the ones it left, with why', async () => {
      const { api } = setup();
      api.applyDataQualityFixes.mockResolvedValue({
        applied: [appliedFix],
        skipped: [
          {
            issueId: 'hollow',
            reason:
              'Depends on another fix in this batch: run it again to fix it',
          },
        ],
      });
      await screen.findByRole('heading', { name: 'Artists (1)' });
      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Select all Artists' })
      );
      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Select all Tracks' })
      );
      await userEvent.click(
        screen.getByRole('button', { name: 'Count as one (2)' })
      );

      const status = await screen.findByRole('status');
      expect(status).toHaveTextContent('Counted 1 as one. 1 left as it is:');
      expect(status).toHaveTextContent(
        'Hollow Bedroom: Depends on another fix in this batch: run it again to fix it'
      );
    });

    it('leaves possible matches out of Count as one, but ignores them', async () => {
      const near: DataQualityIssue = {
        ...hollow,
        id: 'near',
        revision: 'r-near',
        kind: 'track-near',
        confidence: 'possible',
      };
      const { api } = setup({ open: [near] });
      await screen.findByRole('heading', { name: 'Tracks (1)' });
      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Select all Tracks' })
      );

      expect(
        screen.getByRole('button', { name: 'Count as one (0)' })
      ).toBeDisabled();
      expect(
        screen.getByText('Possible matches are counted as one one at a time')
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Ignore (1)' }));
      expect(api.ignoreDataQualityIssues).toHaveBeenCalledWith(['near']);
    });

    it('restores and undoes several', async () => {
      const { api } = setup({ ignored: [mcd, dilaudid] });
      await userEvent.click(
        await screen.findByRole('button', { name: 'Ignored (2)' })
      );
      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Select all Artists' })
      );
      await userEvent.click(
        screen.getByRole('button', { name: 'Restore (1)' })
      );
      expect(api.restoreDataQualityIssues).toHaveBeenCalledWith(['mcd']);

      await userEvent.click(
        screen.getByRole('button', { name: 'Applied (1)' })
      );
      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Select all applied fixes' })
      );
      await userEvent.click(screen.getByRole('button', { name: 'Undo (1)' }));
      expect(api.undoDataQualityFixes).toHaveBeenCalledWith(['fix-1']);
      expect(await screen.findByRole('status')).toHaveTextContent('Undid 1');
    });
  });
});
