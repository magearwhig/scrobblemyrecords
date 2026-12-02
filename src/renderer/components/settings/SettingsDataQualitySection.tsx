import { ArrowRight, Bot, SearchCheck } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  DataQualityAiVerdict,
  DataQualityAppliedFix,
  DataQualityGroup,
  DataQualityIssue,
  DataQualityReport,
} from '../../../shared/types';
import ApiService from '../../services/api';
import { createLogger } from '../../utils/logger';
import { Button } from '../ui/Button';

import './SettingsDataQualitySection.css';

const logger = createLogger('SettingsDataQualitySection');

type View = 'open' | 'ignored' | 'applied';

const GROUPS: Array<{ group: DataQualityGroup; label: string }> = [
  { group: 'artists', label: 'Artists' },
  { group: 'albums', label: 'Albums' },
  { group: 'tracks', label: 'Tracks' },
  { group: 'ownership', label: 'Your records' },
  { group: 'mappings', label: 'Mappings' },
];

interface Notice {
  kind: 'success' | 'error';
  text: string;
  /** What a bulk action left, one line each */
  details?: string[];
}

const plays = (n: number) => `${n.toLocaleString()} play${n === 1 ? '' : 's'}`;

/** The server's message for a failed request, else the error's own */
function errorMessage(err: unknown, fallback: string): string {
  const response = (err as { response?: { data?: { error?: unknown } } })
    ?.response;
  if (typeof response?.data?.error === 'string') return response.data.error;
  return err instanceof Error ? err.message : fallback;
}

interface IssueCardProps {
  issue: DataQualityIssue;
  view: 'open' | 'ignored';
  busy: boolean;
  /** The name to keep (the proposed one until another is picked) */
  targetId: string;
  onTarget: (targetId: string) => void;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onApply: () => void;
  onIgnore: () => void;
  onRestore: () => void;
}

/** A name with its plays (or another note), muted */
const NameWithPlays: React.FC<{
  name: string;
  count: number;
  note?: string;
}> = ({ name, count, note }) => (
  <span className='dq-name'>
    {name} <span className='dq-name-plays'>{note ?? plays(count)}</span>
  </span>
);

/** Ignore, or Restore in the Ignored view */
const IgnoreOrRestore: React.FC<{
  view: 'open' | 'ignored';
  busy: boolean;
  onIgnore: () => void;
  onRestore: () => void;
}> = ({ view, busy, onIgnore, onRestore }) => (
  <Button
    variant='secondary'
    size='small'
    onClick={view === 'open' ? onIgnore : onRestore}
    disabled={busy}
  >
    {view === 'open' ? 'Ignore' : 'Restore'}
  </Button>
);

/** What an issue is about, in a few words (checkbox labels, bulk results) */
function issueLabel(issue: DataQualityIssue, targetId = issue.targetId) {
  if (issue.mapping) return issue.mapping.from;
  return (
    issue.candidates.find(c => c.id === targetId)?.name ??
    issue.candidates[0]?.name ??
    ''
  );
}

const VERDICT_WORDS: Record<DataQualityAiVerdict['verdict'], string> = {
  same: 'the same',
  different: 'different',
  unsure: 'not sure',
};

/** "Possible match", and what Ollama thought of it */
const PossibleNote: React.FC<{ issue: DataQualityIssue }> = ({ issue }) => {
  if (issue.confidence !== 'possible') return null;
  const ai = issue.aiVerdict;
  return (
    <>
      <span className='dq-tag'>Possible match</span>
      {ai && (
        <div className={`dq-ai dq-ai--${ai.verdict}`}>
          <Bot size={14} aria-hidden='true' className='dq-ai-icon' />
          {`Ollama (${ai.model}): ${VERDICT_WORDS[ai.verdict]}. ${ai.reason}`}
        </div>
      )}
    </>
  );
};

/** The row's checkbox, for bulk actions */
const SelectBox: React.FC<{
  label: string;
  selected: boolean;
  busy: boolean;
  onSelect: (selected: boolean) => void;
}> = ({ label, selected, busy, onSelect }) => (
  <input
    type='checkbox'
    className='dq-select'
    aria-label={`Select ${label}`}
    checked={selected}
    disabled={busy}
    onChange={e => onSelect(e.target.checked)}
  />
);

/** A mapping that needs repair: the mapping, why, and its fix */
const MappingCard: React.FC<
  IssueCardProps & { mapping: NonNullable<DataQualityIssue['mapping']> }
> = ({
  issue,
  mapping,
  view,
  busy,
  selected,
  onSelect,
  onApply,
  onIgnore,
  onRestore,
}) => (
  <li className='dq-row'>
    <SelectBox
      label={mapping.from}
      selected={selected}
      busy={busy}
      onSelect={onSelect}
    />
    <div className='dq-row-change'>
      <h5 className='dq-change'>
        <span className='dq-name'>{mapping.from}</span>{' '}
        <ArrowRight size={16} aria-hidden='true' className='dq-arrow' />
        <span className='sr-only'> links to </span>{' '}
        <span className='dq-kept'>
          <span className='dq-name'>{mapping.to}</span>
        </span>
      </h5>
      <div className='dq-where'>{plays(issue.plays)}</div>
    </div>

    <ul className='dq-reasons'>
      {issue.evidence.map(line => (
        <li key={line}>{line}</li>
      ))}
    </ul>

    <div className='dq-actions'>
      {view === 'open' && (
        <Button size='small' onClick={onApply} disabled={busy}>
          {issue.fixLabel ?? 'Repair'}
        </Button>
      )}
      <IgnoreOrRestore
        view={view}
        busy={busy}
        onIgnore={onIgnore}
        onRestore={onRestore}
      />
    </div>
  </li>
);

/**
 * One issue as a row: the change it proposes ("The Ramones → Ramones"), why
 * the names look the same, and Count as one / Ignore. Another name to keep
 * is one click away (Change name).
 */
const IssueCard: React.FC<IssueCardProps> = props => {
  if (props.issue.mapping) {
    return <MappingCard {...props} mapping={props.issue.mapping} />;
  }
  return <NamesCard {...props} />;
};

const NamesCard: React.FC<IssueCardProps> = ({
  issue,
  view,
  busy,
  targetId,
  onTarget,
  selected,
  onSelect,
  onApply,
  onIgnore,
  onRestore,
}) => {
  const [choosing, setChoosing] = useState(false);
  const kept =
    issue.candidates.find(c => c.id === targetId) ?? issue.candidates[0];
  const others = issue.candidates.filter(c => c.id !== kept.id);
  const keepable = issue.candidates.filter(c => c.canKeep);
  const locked = issue.candidates.some(c => !c.canKeep);
  const where =
    issue.group === 'tracks'
      ? `on ${issue.album}${issue.artist ? ` by ${issue.artist}` : ''}`
      : issue.group === 'albums' && issue.artist
        ? `by ${issue.artist}`
        : null;
  const otherSpellings = issue.candidates.flatMap(c =>
    c.spellings.filter(s => s.name !== c.name)
  );
  // A record no play counts for: the record is what's kept, and the
  // reasons already say so
  const forRecord = issue.group === 'ownership';
  const owned = forRecord
    ? undefined
    : issue.candidates.find(c => c.ownedTitle);
  const reasons = [
    ...(locked && !forRecord
      ? [`"${kept.name}" is linked to your record, so its name is kept`]
      : []),
    ...(owned ? [`On your shelf: ${owned.ownedTitle}`] : []),
    ...issue.evidence,
  ];

  return (
    <li className='dq-row'>
      <SelectBox
        label={issue.candidates.map(c => c.name).join(' / ')}
        selected={selected}
        busy={busy}
        onSelect={onSelect}
      />
      <div className='dq-row-change'>
        <h5 className='dq-change'>
          {others.map((c, i) => (
            <React.Fragment key={c.id}>
              {i > 0 && ', '}
              <NameWithPlays name={c.name} count={c.plays} />
            </React.Fragment>
          ))}{' '}
          <ArrowRight size={16} aria-hidden='true' className='dq-arrow' />
          <span className='sr-only'> counts as </span>{' '}
          <span className='dq-kept'>
            <NameWithPlays
              name={kept.name}
              count={kept.plays}
              note={forRecord ? 'your record' : undefined}
            />
          </span>
        </h5>
        {where && <div className='dq-where'>{where}</div>}
        {otherSpellings.map(s => (
          <div key={s.name} className='dq-note'>
            Also scrobbled as &quot;{s.name}&quot; ({s.plays})
          </div>
        ))}
        <PossibleNote issue={issue} />
        {choosing && (
          <fieldset className='dq-candidates' disabled={busy}>
            <legend className='dq-candidates-legend'>Name to keep</legend>
            {keepable.map(c => (
              <label key={c.id} className='dq-candidate-label'>
                <input
                  type='radio'
                  name={`dq-keep-${issue.id}`}
                  value={c.id}
                  checked={c.id === kept.id}
                  onChange={() => onTarget(c.id)}
                />
                <span>
                  {c.name} · {plays(c.plays)}
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </div>

      <ul className='dq-reasons'>
        {reasons.map(line => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <div className='dq-actions'>
        {view === 'open' ? (
          <>
            <Button size='small' onClick={onApply} disabled={busy}>
              {issue.fixLabel ?? 'Count as one'}
            </Button>
            <IgnoreOrRestore
              view={view}
              busy={busy}
              onIgnore={onIgnore}
              onRestore={onRestore}
            />
            {keepable.length > 1 && (
              <button
                type='button'
                className='dq-link-button'
                aria-expanded={choosing}
                onClick={() => setChoosing(open => !open)}
                disabled={busy}
              >
                Change name
              </button>
            )}
          </>
        ) : (
          <IgnoreOrRestore
            view={view}
            busy={busy}
            onIgnore={onIgnore}
            onRestore={onRestore}
          />
        )}
      </div>
    </li>
  );
};

/** A checkbox that selects every item in a list, showing "some" as mixed */
const SelectAll: React.FC<{
  label: string;
  ids: string[];
  selected: Set<string>;
  busy: boolean;
  onChange: (ids: string[], selected: boolean) => void;
}> = ({ label, ids, selected, busy, onChange }) => {
  const ref = useRef<HTMLInputElement>(null);
  const count = ids.filter(id => selected.has(id)).length;
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = count > 0 && count < ids.length;
    }
  }, [count, ids.length]);
  return (
    <input
      ref={ref}
      type='checkbox'
      className='dq-select'
      aria-label={label}
      checked={ids.length > 0 && count === ids.length}
      disabled={busy || ids.length === 0}
      onChange={e => onChange(ids, e.target.checked)}
    />
  );
};

interface SettingsDataQualitySectionProps {
  api: ApiService;
  /** Told the number of open issues after each load (the tab badge) */
  onOpenCount?: (count: number) => void;
}

/**
 * Settings → Data Quality: artists, albums and tracks counted separately
 * that look like one thing ("The Murder City Devils" / "Murder City
 * Devils"), with Apply, Ignore and Undo. Fixes are mappings; see
 * .plan/done/data-quality-plan.md.
 */
const SettingsDataQualitySection: React.FC<SettingsDataQualitySectionProps> = ({
  api,
  onOpenCount,
}) => {
  const [report, setReport] = useState<DataQualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState<View>('open');
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The issue or fix being changed, or 'bulk' */
  const [busyId, setBusyId] = useState<string | null>(null);
  /** Names picked with Change name, by issue */
  const [targets, setTargets] = useState<Record<string, string>>({});
  /** Issues (or fixes, in Applied) ticked for a bulk action */
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      setLoadError('');
      const next = await api.getDataQuality();
      setReport(next);
      onOpenCount?.(next.open.length);
    } catch (err) {
      logger.error('Failed to load data quality issues', err);
      setLoadError(errorMessage(err, 'Failed to check your data'));
    } finally {
      setLoading(false);
    }
  }, [api, onOpenCount]);

  useEffect(() => {
    load();
  }, [load]);

  // Follow Ollama while it's asking
  const judging = report?.judge?.running ?? false;
  useEffect(() => {
    if (!judging) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [judging, load]);

  const showView = (next: View) => {
    setView(next);
    setSelected(new Set());
  };

  /** Run a change, say how it went, and reload either way */
  const change = async (
    id: string,
    run: () => Promise<Notice | string | null>,
    failure: string
  ) => {
    setBusyId(id);
    setNotice(null);
    try {
      const result = await run();
      if (result) {
        setNotice(
          typeof result === 'string'
            ? { kind: 'success', text: result }
            : result
        );
      }
    } catch (err) {
      logger.warn(failure, err);
      setNotice({ kind: 'error', text: errorMessage(err, failure) });
    } finally {
      setBusyId(null);
      setSelected(new Set());
      await load();
    }
  };

  const targetOf = (issue: DataQualityIssue) => {
    const picked = targets[issue.id];
    return picked && issue.candidates.some(c => c.id === picked)
      ? picked
      : issue.targetId;
  };

  const apply = (issue: DataQualityIssue) =>
    change(
      issue.id,
      async () =>
        (
          await api.applyDataQualityFix(
            issue.id,
            issue.mapping ? undefined : targetOf(issue),
            issue.revision
          )
        ).summary,
      'Failed to apply the fix'
    );
  const ignore = (issue: DataQualityIssue) =>
    change(
      issue.id,
      async () => {
        await api.ignoreDataQualityIssue(issue.id);
        return null;
      },
      'Failed to ignore'
    );
  const restore = (issue: DataQualityIssue) =>
    change(
      issue.id,
      async () => {
        await api.restoreDataQualityIssue(issue.id);
        return null;
      },
      'Failed to restore'
    );
  const undo = (fix: DataQualityAppliedFix) =>
    change(
      fix.id,
      async () => {
        await api.undoDataQualityFix(fix.id);
        return 'Undone';
      },
      'Failed to undo'
    );

  const issues =
    view === 'ignored' ? (report?.ignored ?? []) : (report?.open ?? []);
  const chosen = issues.filter(i => selected.has(i.id));
  const fixable = chosen.filter(i => i.confidence === 'likely');

  const applySelected = () =>
    change(
      'bulk',
      async () => {
        const result = await api.applyDataQualityFixes(
          fixable.map(issue => ({
            issueId: issue.id,
            ...(!issue.mapping && { targetId: targetOf(issue) }),
            revision: issue.revision,
          }))
        );
        const byId = new Map(issues.map(i => [i.id, i]));
        const left = result.skipped.map(s => {
          const issue = byId.get(s.issueId);
          return `${issue ? issueLabel(issue, targetOf(issue)) : s.issueId}: ${s.reason}`;
        });
        return {
          kind: 'success',
          text: `Counted ${result.applied.length} as one${
            left.length > 0 ? `. ${left.length} left as it is:` : ''
          }`,
          details: left,
        };
      },
      'Failed to apply the fixes'
    );
  const ignoreSelected = () =>
    change(
      'bulk',
      async () => {
        await api.ignoreDataQualityIssues(chosen.map(i => i.id));
        return `Ignored ${chosen.length}`;
      },
      'Failed to ignore'
    );
  const restoreSelected = () =>
    change(
      'bulk',
      async () => {
        await api.restoreDataQualityIssues(chosen.map(i => i.id));
        return `Restored ${chosen.length}`;
      },
      'Failed to restore'
    );
  const undoSelected = () => {
    const fixes = (report?.applied ?? []).filter(f => selected.has(f.id));
    return change(
      'bulk',
      async () => {
        const result = await api.undoDataQualityFixes(fixes.map(f => f.id));
        const byId = new Map(fixes.map(f => [f.id, f]));
        const failed = result.failed.map(
          f => `${byId.get(f.id)?.summary ?? f.id}: ${f.reason}`
        );
        return {
          kind:
            failed.length > 0 && result.undone.length === 0
              ? 'error'
              : 'success',
          text: `Undid ${result.undone.length}${
            failed.length > 0 ? `. ${failed.length} left as it is:` : ''
          }`,
          details: failed,
        };
      },
      'Failed to undo'
    );
  };

  const toggle = (ids: string[], on: boolean) =>
    setSelected(previous => {
      const next = new Set(previous);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const busy = busyId !== null;

  const askOllama = async () => {
    setNotice(null);
    try {
      await api.startDataQualityJudge();
    } catch (err) {
      logger.warn('Failed to ask Ollama', err);
      setNotice({
        kind: 'error',
        text: errorMessage(err, 'Failed to ask Ollama'),
      });
    }
    await load();
  };
  const stopOllama = async () => {
    try {
      await api.cancelDataQualityJudge();
    } finally {
      await load();
    }
  };

  const renderJudge = () => {
    const judge = report?.judge;
    const possible = (report?.open ?? []).some(
      i => i.confidence === 'possible'
    );
    if (!judge || !possible) return null;
    if (!judge.available) {
      return (
        <div className='dq-judge'>
          <Bot size={16} aria-hidden='true' />
          <span>
            Turn on Ollama in Settings → AI to get its opinion on possible
            matches.
          </span>
        </div>
      );
    }
    if (judge.running) {
      return (
        <div className='dq-judge' role='status'>
          <Bot size={16} aria-hidden='true' />
          <span>{`Asking ${judge.model ?? 'Ollama'}… ${judge.done} of ${judge.total}`}</span>
          <Button variant='secondary' size='small' onClick={stopOllama}>
            Cancel
          </Button>
        </div>
      );
    }
    if (judge.pending === 0 && judge.failed === 0) return null;
    return (
      <div className='dq-judge'>
        <Bot size={16} aria-hidden='true' />
        {judge.pending > 0 && (
          <Button
            variant='secondary'
            size='small'
            onClick={askOllama}
            disabled={busy}
          >
            {`Ask Ollama about ${judge.pending} possible match${judge.pending === 1 ? '' : 'es'}`}
          </Button>
        )}
        {judge.failed > 0 && (
          <span className='dq-judge-note'>
            {`${judge.failed} answer${judge.failed === 1 ? '' : 's'} couldn't be read; asking again tries them again.`}
          </span>
        )}
      </div>
    );
  };

  const renderToolbar = () => {
    if (selected.size === 0) return null;
    const count = view === 'applied' ? selected.size : chosen.length;
    return (
      <div
        className='dq-toolbar'
        role='toolbar'
        aria-label={view === 'applied' ? 'Selected fixes' : 'Selected issues'}
      >
        <span className='dq-toolbar-count'>{count} selected</span>
        {view === 'open' && (
          <>
            <Button
              size='small'
              onClick={applySelected}
              disabled={busy || fixable.length === 0}
            >
              {`Count as one (${fixable.length})`}
            </Button>
            <Button
              variant='secondary'
              size='small'
              onClick={ignoreSelected}
              disabled={busy}
            >
              {`Ignore (${chosen.length})`}
            </Button>
            {fixable.length < chosen.length && (
              <span className='dq-toolbar-note'>
                Possible matches are counted as one one at a time
              </span>
            )}
          </>
        )}
        {view === 'ignored' && (
          <Button
            variant='secondary'
            size='small'
            onClick={restoreSelected}
            disabled={busy}
          >
            {`Restore (${chosen.length})`}
          </Button>
        )}
        {view === 'applied' && (
          <Button
            variant='secondary'
            size='small'
            onClick={undoSelected}
            disabled={busy}
          >
            {`Undo (${count})`}
          </Button>
        )}
        <button
          type='button'
          className='dq-link-button'
          onClick={() => setSelected(new Set())}
          disabled={busy}
        >
          Clear
        </button>
      </div>
    );
  };

  const renderIssues = (cardView: 'open' | 'ignored') => {
    if (issues.length === 0) {
      return (
        <div className='settings-empty-text'>
          {cardView === 'open'
            ? 'No names to fix. Artists, albums and tracks scrobbled under two names that look like one show up here.'
            : 'Nothing ignored.'}
        </div>
      );
    }
    return GROUPS.map(({ group, label }) => {
      const inGroup = issues.filter(i => i.group === group);
      if (inGroup.length === 0) return null;
      return (
        <section key={group} className='dq-group'>
          <div className='dq-group-header'>
            <SelectAll
              label={`Select all ${label}`}
              ids={inGroup.map(i => i.id)}
              selected={selected}
              busy={busy}
              onChange={toggle}
            />
            <h4 className='dq-group-title'>
              {label} ({inGroup.length})
            </h4>
          </div>
          <ul className='dq-list'>
            {inGroup.map(issue => (
              <IssueCard
                key={issue.id}
                issue={issue}
                view={cardView}
                busy={busy}
                targetId={targetOf(issue)}
                onTarget={targetId =>
                  setTargets(previous => ({
                    ...previous,
                    [issue.id]: targetId,
                  }))
                }
                selected={selected.has(issue.id)}
                onSelect={on => toggle([issue.id], on)}
                onApply={() => apply(issue)}
                onIgnore={() => ignore(issue)}
                onRestore={() => restore(issue)}
              />
            ))}
          </ul>
        </section>
      );
    });
  };

  const renderApplied = () => {
    const applied = report?.applied ?? [];
    if (applied.length === 0) {
      return <div className='settings-empty-text'>No fixes applied yet.</div>;
    }
    return (
      <>
        <div className='dq-group-header'>
          <SelectAll
            label='Select all applied fixes'
            ids={applied.map(f => f.id)}
            selected={selected}
            busy={busy}
            onChange={toggle}
          />
          <span className='dq-group-title'>Select all</span>
        </div>
        <ul className='dq-list'>
          {applied.map(fix => (
            <li key={fix.id} className='dq-row dq-applied'>
              <SelectBox
                label={fix.summary}
                selected={selected.has(fix.id)}
                busy={busy}
                onSelect={on => toggle([fix.id], on)}
              />
              <div className='dq-applied-main'>
                <div className='dq-applied-summary'>{fix.summary}</div>
                <div className='dq-applied-meta'>
                  Applied {new Date(fix.appliedAt).toLocaleDateString()} ·{' '}
                  {fix.changes} mapping{fix.changes === 1 ? '' : 's'}
                </div>
              </div>
              <Button
                variant='secondary'
                size='small'
                onClick={() => undo(fix)}
                disabled={busy}
                loading={busyId === fix.id}
              >
                Undo
              </Button>
            </li>
          ))}
        </ul>
      </>
    );
  };

  const counts: Record<View, number> = {
    open: report?.open.length ?? 0,
    ignored: report?.ignored.length ?? 0,
    applied: report?.applied.length ?? 0,
  };
  const viewLabels: Record<View, string> = {
    open: 'Open',
    ignored: 'Ignored',
    applied: 'Applied',
  };

  return (
    <div className='settings-section-card dq-card'>
      <div className='settings-section-header'>
        <span className='settings-section-icon'>
          <SearchCheck size={18} aria-hidden='true' />
        </span>
        <div>
          <h3>Data Quality</h3>
          <p className='settings-section-description'>
            Artists, albums and tracks counted separately that look like one
          </p>
        </div>
      </div>

      <div className='settings-section-content'>
        <div className='settings-info-box'>
          Count alternate names as one in all your stats. Your scrobbles stay as
          they are, and you can undo any change from Applied.
        </div>

        {loading ? (
          <div className='loading'>
            <div className='spinner'></div>
            Checking your listening history...
          </div>
        ) : loadError && !report ? (
          <div className='dq-load-error'>
            <span>{loadError}</span>
            <Button variant='secondary' size='small' onClick={load}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <div className='dq-views' role='group' aria-label='Show'>
              {(Object.keys(viewLabels) as View[]).map(v => (
                <button
                  key={v}
                  type='button'
                  className={`dq-view-button${view === v ? ' active' : ''}`}
                  aria-pressed={view === v}
                  onClick={() => showView(v)}
                >
                  {viewLabels[v]} ({counts[v]})
                </button>
              ))}
            </div>

            {notice && (
              <div
                className={`dq-notice dq-notice--${notice.kind}`}
                role={notice.kind === 'error' ? 'alert' : 'status'}
              >
                {notice.text}
                {notice.details && notice.details.length > 0 && (
                  <ul className='dq-notice-details'>
                    {notice.details.map(line => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {view === 'open' && renderJudge()}
            {renderToolbar()}

            {view === 'applied'
              ? renderApplied()
              : renderIssues(view === 'ignored' ? 'ignored' : 'open')}
          </>
        )}
      </div>
    </div>
  );
};

export default SettingsDataQualitySection;
