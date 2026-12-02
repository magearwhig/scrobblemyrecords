import { ArrowRight, SearchCheck } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';

import {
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
  /** Undefined for an issue with no names to choose from (a mapping) */
  onApply: (targetId?: string) => void;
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

/** A mapping that needs repair: the mapping, why, and its fix */
const MappingCard: React.FC<
  IssueCardProps & { mapping: NonNullable<DataQualityIssue['mapping']> }
> = ({ issue, mapping, view, busy, onApply, onIgnore, onRestore }) => (
  <li className='dq-row'>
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
        <Button size='small' onClick={() => onApply()} disabled={busy}>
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
  onApply,
  onIgnore,
  onRestore,
}) => {
  const [targetId, setTargetId] = useState(issue.targetId);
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
                  onChange={() => setTargetId(c.id)}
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
            <Button
              size='small'
              onClick={() => onApply(kept.id)}
              disabled={busy}
            >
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

interface SettingsDataQualitySectionProps {
  api: ApiService;
  /** Told the number of open issues after each load (the tab badge) */
  onOpenCount?: (count: number) => void;
}

/**
 * Settings → Data Quality: artists, albums and tracks counted separately
 * that look like one thing ("The Murder City Devils" / "Murder City
 * Devils"), with Apply, Ignore and Undo. Fixes are mappings; see
 * .plan/data-quality-plan.md.
 */
const SettingsDataQualitySection: React.FC<SettingsDataQualitySectionProps> = ({
  api,
  onOpenCount,
}) => {
  const [report, setReport] = useState<DataQualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState<View>('open');
  const [notice, setNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  /** The issue or fix being changed */
  const [busyId, setBusyId] = useState<string | null>(null);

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

  /** Run a change, say how it went, and reload either way */
  const change = async (
    id: string,
    run: () => Promise<string | null>,
    failure: string
  ) => {
    setBusyId(id);
    setNotice(null);
    try {
      const text = await run();
      if (text) setNotice({ kind: 'success', text });
    } catch (err) {
      logger.warn(failure, err);
      setNotice({ kind: 'error', text: errorMessage(err, failure) });
    } finally {
      setBusyId(null);
      await load();
    }
  };

  const apply = (issue: DataQualityIssue, targetId?: string) =>
    change(
      issue.id,
      async () => (await api.applyDataQualityFix(issue.id, targetId)).summary,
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
          <h4 className='dq-group-title'>
            {label} ({inGroup.length})
          </h4>
          <ul className='dq-list'>
            {inGroup.map(issue => (
              <IssueCard
                key={issue.id}
                issue={issue}
                view={cardView}
                busy={busyId !== null}
                onApply={targetId => apply(issue, targetId)}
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
      <ul className='dq-list'>
        {applied.map(fix => (
          <li key={fix.id} className='dq-row dq-applied'>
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
              disabled={busyId !== null}
              loading={busyId === fix.id}
            >
              Undo
            </Button>
          </li>
        ))}
      </ul>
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
    <div className='settings-section-card'>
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
                  onClick={() => setView(v)}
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
              </div>
            )}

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
