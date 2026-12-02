import { createHash, randomUUID } from 'crypto';

import {
  AlbumMapping,
  ArtistMapping,
  CollectionItem,
  DataQualityAppliedFix,
  DataQualityBulkApplyResult,
  DataQualityBulkUndoResult,
  DataQualityIgnoredStore,
  DataQualityIssue,
  DataQualityJournalEntry,
  DataQualityJournalStore,
  DataQualityJudgeStatus,
  DataQualityVerdictStore,
  DataQualityMappingChange,
  DataQualityReport,
  ScrobbleHistoryIndex,
  TrackMapping,
} from '../../../shared/types';
import { albumNameKey } from '../../../shared/utils/albumMapping';
import { toDisplayName } from '../../../shared/utils/displayName';
import { trackMatchKey } from '../../../shared/utils/trackNormalization';
import { FileStorage } from '../../utils/fileStorage';
import { listeningEntries } from '../../utils/historyPlays';
import { createLogger } from '../../utils/logger';
import { jobStatusService } from '../jobStatusService';
import type { MappingService } from '../mappingService';
import type { PlayIdentityService } from '../playIdentity/service';
import type { ScrobbleHistoryStorage } from '../scrobbleHistoryStorage';
import {
  trackMappingAlbumKey,
  type TrackMappingService,
} from '../trackMappingService';

import { DetectedIssue, detectIssues } from './detectors';
import { FixPlan, FixTargetError, planFix } from './fixes';
import {
  buildJudgePrompt,
  type DataQualityJudge,
  judgeMessages,
  parseJudgeReply,
  PROMPT_VERSION,
} from './judge';

export const DATA_QUALITY_IGNORED_FILE = 'data-quality/ignored.json';
export const DATA_QUALITY_JOURNAL_FILE = 'data-quality/journal.json';
export const DATA_QUALITY_VERDICTS_FILE = 'data-quality/ai-verdicts.json';

/** The issue or fix asked for no longer exists (already fixed, or undone) */
export class DataQualityNotFoundError extends Error {}

/** Undo would overwrite a mapping changed since the fix */
export class DataQualityConflictError extends Error {}

export interface DataQualityDeps {
  fileStorage: Pick<FileStorage, 'readJSON' | 'writeJSON'>;
  historyStorage: Pick<ScrobbleHistoryStorage, 'getIndex'>;
  playIdentity: Pick<PlayIdentityService, 'resolver' | 'rulesKey'>;
  loadCollection: () => Promise<CollectionItem[]>;
  mappingService: Pick<
    MappingService,
    | 'getAllAlbumMappings'
    | 'getAllArtistMappings'
    | 'addArtistMapping'
    | 'addAlbumMappings'
    | 'replaceArtistMappings'
    | 'replaceAlbumMappings'
  >;
  trackMappingService: Pick<
    TrackMappingService,
    'getAllTrackMappings' | 'addTrackMapping' | 'replaceTrackMappings'
  >;
  /**
   * Called after mappings change: rebuild artist aliases (awaited, so the
   * next scan sees them) and refresh cached stats
   */
  afterRulesChange: () => Promise<void>;
  now?: () => number;
  /** Ollama, for an opinion on possible matches; absent when not set up */
  judge?: DataQualityJudge;
}

/** Ollama is off in Settings → AI, or not answering */
export class DataQualityJudgeUnavailableError extends Error {}

interface Snapshot {
  artists: Map<string, ArtistMapping>;
  albums: Map<string, AlbumMapping>;
  tracks: Map<string, TrackMapping>;
}

// The keys the mapping services store each mapping under
const artistKey = (m: Pick<ArtistMapping, 'historyArtist'>) =>
  m.historyArtist.toLowerCase().trim();
const albumKey = (m: Pick<AlbumMapping, 'historyArtist' | 'historyAlbum'>) =>
  albumNameKey(m.historyArtist, m.historyAlbum);
const trackKey = (
  m: Pick<TrackMapping, 'historyArtist' | 'historyAlbum' | 'historyTrack'>
) =>
  `${trackMappingAlbumKey(m.historyArtist, m.historyAlbum)}|${trackMatchKey(m.historyTrack)}`;

function byKey<T>(items: T[], key: (item: T) => string): Map<string, T> {
  return new Map(items.map(item => [key(item), item]));
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Every key whose mapping differs between two snapshots of one store */
function diff<T>(
  before: Map<string, T>,
  after: Map<string, T>
): Array<DataQualityMappingChange<T>> {
  const keys = new Set([...before.keys(), ...after.keys()]);
  const changes: Array<DataQualityMappingChange<T>> = [];
  for (const key of keys) {
    const b = before.get(key) ?? null;
    const a = after.get(key) ?? null;
    if (!same(a, b)) changes.push({ key, before: b, after: a });
  }
  return changes;
}

/**
 * The changes a fix made: the mappings it saved, and for albums the ones
 * saving them re-pointed or removed (one-hop flattening, a reversed merge)
 */
function relatedChanges(
  plan: FixPlan,
  before: Snapshot,
  after: Snapshot
): DataQualityJournalEntry['changes'] {
  const artistKeys = new Set(plan.artistMappings.map(artistKey));
  const trackKeys = new Set(plan.trackMappings.map(trackKey));
  const albumKeys = new Set([
    ...plan.albumMappings.map(albumKey),
    ...(plan.removeAlbumMappings ?? []).map(albumKey),
    ...plan.albumMappings.map(m =>
      albumNameKey(m.collectionArtist, m.collectionAlbum)
    ),
  ]);
  const targetOf = (m: AlbumMapping | null) =>
    m ? albumNameKey(m.collectionArtist, m.collectionAlbum) : null;
  return {
    artists: diff(before.artists, after.artists).filter(c =>
      artistKeys.has(c.key)
    ),
    albums: diff(before.albums, after.albums).filter(
      c =>
        albumKeys.has(c.key) ||
        albumKeys.has(targetOf(c.before) ?? '') ||
        albumKeys.has(targetOf(c.after) ?? '')
    ),
    tracks: diff(before.tracks, after.tracks).filter(c => trackKeys.has(c.key)),
  };
}

/**
 * Albums and plays per section of the history index. Unresolved-history
 * rules re-file plays without a sync, so the sync time and total alone
 * don't show it; this does, in one pass over the keys.
 */
function indexShape(index: ScrobbleHistoryIndex): string {
  const shape = (section: Record<string, { playCount: number }> = {}) => {
    let entries = 0;
    let plays = 0;
    for (const key in section) {
      entries++;
      plays += section[key].playCount;
    }
    return `${entries}:${plays}`;
  };
  return `${shape(index.albums)}/${shape(index.unresolved)}`;
}

/**
 * The names an issue's fix maps: its candidates and every scrobbled name
 * behind them. Two fixes sharing one were planned on the same mappings.
 */
function issueKeys(issue: DetectedIssue): string[] {
  return [
    ...issue.candidates.map(c => `candidate:${c.id}`),
    ...issue.candidates.flatMap(c =>
      c.sources.map(s =>
        ['source', s.artist, s.album ?? s.scrobbledAlbum ?? '', s.track ?? '']
          .join('|')
          .toLowerCase()
      )
    ),
    ...[
      ...(issue.repair?.albumMappings ?? []),
      ...(issue.repair?.removeAlbumMappings ?? []),
    ].map(m => `album-mapping:${albumKey(m)}`),
  ];
}

/** sha1 of the judge's prompt for an issue (PROMPT_VERSION is in it) */
function promptHash(issue: DetectedIssue): string {
  const { system, user } = buildJudgePrompt(issue);
  return createHash('sha1')
    .update(`${PROMPT_VERSION}\n${system}\n${user}`)
    .digest('hex');
}

const modelId = (model: { name: string; digest: string }) =>
  `${model.name}@${model.digest}`;

/** A short hash of everything an issue shows */
function revisionOf(issue: DetectedIssue): string {
  // The revision itself is left out (undefined isn't written)
  return createHash('sha1')
    .update(JSON.stringify({ ...publicIssue(issue), revision: undefined }))
    .digest('hex')
    .slice(0, 12);
}

/** Every artist name an issue's fix touches, lowercased */
function artistsOf(issue: DetectedIssue): string[] {
  return [
    ...(issue.artist ? [issue.artist] : []),
    ...issue.candidates.flatMap(c => c.sources.map(s => s.artist)),
    ...(issue.repair?.albumMappings ?? []).map(m => m.historyArtist),
  ].map(name => name.toLowerCase().trim());
}

const STALE = 'Changed since it was shown: reload to see it now';

/** An issue as the API sends it: what the fix maps stays on the server */
function publicIssue({
  repair: _repair,
  ...issue
}: DetectedIssue): DataQualityIssue {
  return {
    ...issue,
    revision: issue.revision ?? '',
    candidates: issue.candidates.map(c => ({
      id: c.id,
      name: c.name,
      plays: c.plays,
      spellings: c.spellings,
      ...(c.ownedTitle && { ownedTitle: c.ownedTitle }),
      canKeep: c.canKeep,
    })),
  };
}

function appliedFix(entry: DataQualityJournalEntry): DataQualityAppliedFix {
  const { changes } = entry;
  return {
    id: entry.id,
    issueId: entry.issueId,
    kind: entry.kind,
    group: entry.group,
    summary: entry.summary,
    appliedAt: entry.appliedAt,
    changes:
      changes.artists.length + changes.albums.length + changes.tracks.length,
  };
}

/**
 * Settings → Data Quality: finds names counted separately that rules say are
 * one artist, album or track, and fixes them with the mappings the app
 * already has. Every fix is journaled with the before and after state of
 * each mapping it touched, so Undo puts them back exactly, and refuses if
 * one was changed since. Changes run one at a time, each on a fresh scan.
 * See .plan/done/data-quality-plan.md.
 */
export class DataQualityService {
  private logger = createLogger('DataQualityService');
  private scanCache: { key: string; issues: DetectedIssue[] } | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private deps: DataQualityDeps) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /** Run changes one at a time */
  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Every issue the rules find now; cached until the history or rules change */
  async scan(): Promise<DetectedIssue[]> {
    const collection = await this.deps.loadCollection();
    const index = await this.deps.historyStorage.getIndex();
    const key = [
      index?.lastSyncTimestamp,
      index?.totalScrobbles,
      index ? indexShape(index) : '',
      await this.deps.playIdentity.rulesKey(collection),
    ].join('|');
    if (this.scanCache?.key === key) return this.scanCache.issues;

    const started = Date.now();
    const identity = await this.deps.playIdentity.resolver(collection);
    const albumMappings = await this.deps.mappingService.getAllAlbumMappings();
    const issues = index
      ? detectIssues(listeningEntries(index), identity, {
          albumMappings,
          collection,
          display: toDisplayName,
        })
      : [];
    for (const issue of issues) issue.revision = revisionOf(issue);
    this.logger.info(
      `Found ${issues.length} data quality issues in ${Date.now() - started}ms`
    );
    this.scanCache = { key, issues };
    return issues;
  }

  async getReport(): Promise<DataQualityReport> {
    // First: a scan blocks for seconds, which would time the lookup out
    const model = await this.judgeModel();
    const [issues, ignored, journal, verdicts] = await Promise.all([
      this.scan(),
      this.loadIgnored(),
      this.loadJournal(),
      this.loadVerdicts(),
    ]);
    const ignoredIds = new Set(ignored.items.map(i => i.issueId));
    const shown = (issue: DetectedIssue): DataQualityIssue => {
      const saved = verdicts.verdicts[issue.id];
      const issueView = publicIssue(issue);
      if (!saved || saved.promptHash !== promptHash(issue)) return issueView;
      return {
        ...issueView,
        aiVerdict: {
          verdict: saved.verdict,
          ...(saved.keep && { keep: saved.keep }),
          reason: saved.reason,
          evidence: saved.evidence,
          model: saved.model.split('@')[0],
        },
      };
    };
    const open = issues.filter(i => !ignoredIds.has(i.id));
    return {
      ...(this.deps.judge && {
        judge: {
          available: model !== null,
          ...this.judgeState,
          pending: model
            ? open.filter(i => this.needsVerdict(i, verdicts, model)).length
            : 0,
          ...(model && !this.judgeState.model && { model: model.name }),
        },
      }),
      open: open.map(shown),
      ignored: issues.filter(i => ignoredIds.has(i.id)).map(shown),
      applied: journal.entries
        .filter(e => e.undoneAt === undefined)
        .sort((a, b) => b.appliedAt - a.appliedAt)
        .map(appliedFix),
    };
  }

  // --- Asking Ollama about possible matches ---------------------------------

  private judgeState: Omit<DataQualityJudgeStatus, 'available' | 'pending'> = {
    running: false,
    done: 0,
    total: 0,
    failed: 0,
  };
  private judgeRun: Promise<void> = Promise.resolve();
  private judgeCancelled = false;
  private modelCache: {
    at: number;
    model: { name: string; digest: string } | null;
  } | null = null;

  /**
   * The judge's model, looked up at most once a minute (every 15 seconds
   * while Ollama isn't answering, so starting it shows up soon)
   */
  private async judgeModel(): Promise<{ name: string; digest: string } | null> {
    if (!this.deps.judge) return null;
    const now = Date.now();
    const ttl = this.modelCache?.model ? 60_000 : 15_000;
    if (this.modelCache && now - this.modelCache.at < ttl) {
      return this.modelCache.model;
    }
    let model: { name: string; digest: string } | null = null;
    try {
      model = await this.deps.judge.model();
    } catch (error) {
      this.logger.warn('Ollama is not answering', error);
    }
    this.modelCache = { at: now, model };
    return model;
  }

  private needsVerdict(
    issue: DetectedIssue,
    store: DataQualityVerdictStore,
    model: { name: string; digest: string }
  ): boolean {
    if (issue.confidence !== 'possible') return false;
    const saved = store.verdicts[issue.id];
    return (
      !saved ||
      saved.promptHash !== promptHash(issue) ||
      saved.model !== modelId(model)
    );
  }

  /**
   * Ask Ollama about every open possible match with no verdict for this
   * evidence and model, one at a time, in the background (outside the queue
   * changes run in). Unusable replies are counted and asked again next run.
   */
  async startJudging(): Promise<DataQualityJudgeStatus> {
    const { judge } = this.deps;
    if (!judge) {
      throw new DataQualityJudgeUnavailableError(
        'Ollama is off or not answering: check Settings → AI'
      );
    }
    if (!this.judgeState.running) {
      // Claimed before anything is awaited, so a second click joins this run
      this.judgeState = { running: true, done: 0, total: 0, failed: 0 };
      try {
        this.modelCache = null;
        const model = await this.judgeModel();
        if (!model) {
          throw new DataQualityJudgeUnavailableError(
            'Ollama is off or not answering: check Settings → AI'
          );
        }
        const [issues, ignored, store] = await Promise.all([
          this.scan(),
          this.loadIgnored(),
          this.loadVerdicts(),
        ]);
        const ignoredIds = new Set(ignored.items.map(i => i.issueId));
        const queue = issues.filter(
          i => !ignoredIds.has(i.id) && this.needsVerdict(i, store, model)
        );
        this.judgeCancelled = false;
        this.judgeState = {
          running: true,
          done: 0,
          total: queue.length,
          failed: 0,
          model: model.name,
        };
        const job = jobStatusService.startJob(
          'data-quality-judge',
          `Asking ${model.name} about ${queue.length} possible matches`
        );
        this.judgeRun = this.judgeAll(queue, store, model, judge).then(
          () => jobStatusService.completeJob(job),
          error => {
            this.logger.error('Asking Ollama failed', error);
            this.judgeState.error =
              error instanceof Error ? error.message : 'Failed';
            jobStatusService.failJob(job, this.judgeState.error);
          }
        );
      } catch (error) {
        this.judgeState.running = false;
        throw error;
      }
    }
    return (await this.getReport()).judge!;
  }

  private async judgeAll(
    queue: DetectedIssue[],
    store: DataQualityVerdictStore,
    model: { name: string; digest: string },
    judge: DataQualityJudge
  ): Promise<void> {
    try {
      for (const issue of queue) {
        if (this.judgeCancelled) break;
        let reply: ReturnType<typeof parseJudgeReply> = null;
        try {
          // The model this run started with, even if Settings → AI changes,
          // so each verdict is saved under the model that gave it
          reply = parseJudgeReply(
            await judge.ask(judgeMessages(issue), model.name),
            issue
          );
        } catch (error) {
          this.logger.warn('Ollama did not answer', error);
          this.judgeState.error =
            error instanceof Error ? error.message : 'No answer';
        }
        if (reply) {
          store.verdicts[issue.id] = {
            ...reply,
            promptHash: promptHash(issue),
            model: modelId(model),
            at: this.now(),
          };
          await this.deps.fileStorage.writeJSON(
            DATA_QUALITY_VERDICTS_FILE,
            store
          );
        } else {
          this.judgeState.failed++;
        }
        this.judgeState.done++;
      }
    } finally {
      this.judgeState.running = false;
    }
  }

  /** Stop after the question being asked now */
  cancelJudging(): void {
    this.judgeCancelled = true;
  }

  /** The current run, for tests */
  whenJudged(): Promise<void> {
    return this.judgeRun;
  }

  private async loadVerdicts(): Promise<DataQualityVerdictStore> {
    const store = await this.deps.fileStorage.readJSON<DataQualityVerdictStore>(
      DATA_QUALITY_VERDICTS_FILE
    );
    return { schemaVersion: 1, verdicts: store?.verdicts ?? {} };
  }

  /**
   * Fix an issue, keeping `targetId`'s name (the proposed one by default).
   * The fix is rebuilt from a fresh scan, so an issue that changed or was
   * fixed meanwhile is not found.
   */
  apply(
    issueId: string,
    targetId?: string,
    revision?: string
  ): Promise<DataQualityAppliedFix> {
    return this.serialize(async () => {
      const issue = (await this.scan()).find(i => i.id === issueId);
      if (!issue) {
        throw new DataQualityNotFoundError(
          'That issue is no longer found: it may already be fixed'
        );
      }
      if (revision !== undefined && revision !== issue.revision) {
        throw new DataQualityNotFoundError(STALE);
      }
      try {
        return appliedFix(await this.applyIssue(issue, targetId));
      } finally {
        await this.afterChange();
      }
    });
  }

  /**
   * Fix several issues from one scan, each keeping its proposed name unless
   * a target is given. Each gets its own journal entry, so each can be
   * undone alone. Skipped, with why: an issue no longer found or changed
   * since it was shown; a possible (near) match, fixed one at a time; one
   * sharing a name with a fix earlier in the batch, or touching an artist
   * one fixed (an alias changes how that artist's albums and records
   * match, and this fix was planned before it). Run again for those. A save
   * that fails stops the batch; what was saved is journaled.
   */
  applyMany(
    items: Array<{ issueId: string; targetId?: string; revision?: string }>
  ): Promise<DataQualityBulkApplyResult> {
    return this.serialize(async () => {
      const issues = new Map((await this.scan()).map(i => [i.id, i]));
      const applied: DataQualityAppliedFix[] = [];
      const skipped: DataQualityBulkApplyResult['skipped'] = [];
      const seen = new Set<string>();
      const used = new Set<string>();
      const artists = new Set<string>();
      let attempted = false;
      try {
        for (const { issueId, targetId, revision } of items) {
          const issue = issues.get(issueId);
          if (seen.has(issueId)) {
            skipped.push({ issueId, reason: 'Already in this batch' });
            continue;
          }
          seen.add(issueId);
          if (!issue) {
            skipped.push({
              issueId,
              reason: 'No longer found: it may already be fixed',
            });
            continue;
          }
          if (revision !== undefined && revision !== issue.revision) {
            skipped.push({ issueId, reason: STALE });
            continue;
          }
          if (issue.confidence !== 'likely') {
            skipped.push({
              issueId,
              reason: 'Possible matches are fixed one at a time',
            });
            continue;
          }
          const keys = issueKeys(issue);
          if (keys.some(key => used.has(key))) {
            skipped.push({
              issueId,
              reason: 'Shares a name with another fix in this batch',
            });
            continue;
          }
          const names = artistsOf(issue);
          if (names.some(name => artists.has(name))) {
            skipped.push({
              issueId,
              reason:
                'Depends on another fix in this batch: run it again to fix it',
            });
            continue;
          }
          let entry: DataQualityJournalEntry;
          attempted = true;
          try {
            entry = await this.applyIssue(issue, targetId);
          } catch (error) {
            // A target it can't take skips it; a failed save stops the batch
            if (!(error instanceof FixTargetError)) throw error;
            skipped.push({ issueId, reason: error.message });
            continue;
          }
          applied.push(appliedFix(entry));
          for (const key of keys) used.add(key);
          for (const name of names) artists.add(name);
        }
      } finally {
        // A fix that failed part way may have saved mappings too
        if (attempted) await this.afterChange();
      }
      return { applied, skipped };
    });
  }

  /** Save one issue's fix and journal it; the caller refreshes */
  private async applyIssue(
    issue: DetectedIssue,
    targetId?: string
  ): Promise<DataQualityJournalEntry> {
    const plan = planFix(issue, targetId ?? issue.targetId, {
      artistMappingKeys: new Set(
        (await this.deps.mappingService.getAllArtistMappings()).map(artistKey)
      ),
    });

    const before = await this.snapshot();
    const { mappingService, trackMappingService } = this.deps;
    let entry: DataQualityJournalEntry;
    try {
      for (const m of plan.artistMappings) {
        await mappingService.addArtistMapping(m);
      }
      // Removals first: a mapping still linked would pull an unlinked one
      // merged into it back to its record
      if (plan.removeAlbumMappings?.length) {
        await mappingService.replaceAlbumMappings(plan.removeAlbumMappings, []);
      }
      if (plan.albumMappings.length > 0) {
        await mappingService.addAlbumMappings(plan.albumMappings);
      }
      for (const m of plan.trackMappings) {
        await trackMappingService.addTrackMapping(m);
      }
    } finally {
      // Record what changed even if a save failed part way, so it can be
      // undone
      const after = await this.snapshot();
      entry = {
        id: randomUUID(),
        issueId: issue.id,
        kind: issue.kind,
        group: issue.group,
        summary: plan.summary,
        appliedAt: this.now(),
        // Only mappings this fix touched: another edit saved meanwhile
        // isn't undone with it
        changes: relatedChanges(plan, before, after),
      };
      const journal = await this.loadJournal();
      journal.entries.push(entry);
      await this.deps.fileStorage.writeJSON(DATA_QUALITY_JOURNAL_FILE, journal);
    }
    return entry;
  }

  /** Put back every mapping a fix changed, unless one was changed since */
  undo(fixId: string): Promise<void> {
    return this.serialize(async () => {
      try {
        await this.undoFix(fixId);
      } finally {
        await this.afterChange();
      }
    });
  }

  /**
   * Undo several fixes, newest first (a later fix may have built on an
   * earlier one), each with its own check. Ones that can't be undone are
   * listed with the reason; the rest are undone.
   */
  undoMany(ids: string[]): Promise<DataQualityBulkUndoResult> {
    return this.serialize(async () => {
      const journal = await this.loadJournal();
      // Newest first, by place in the journal (times can tie)
      const place = new Map(journal.entries.map((e, i) => [e.id, i]));
      const ordered = [...new Set(ids)].sort(
        (a, b) => (place.get(b) ?? -1) - (place.get(a) ?? -1)
      );
      const undone: string[] = [];
      const failed: DataQualityBulkUndoResult['failed'] = [];
      let attempted = false;
      try {
        for (const id of ordered) {
          attempted = true;
          try {
            await this.undoFix(id);
            undone.push(id);
          } catch (error) {
            failed.push({
              id,
              reason: error instanceof Error ? error.message : 'Failed',
            });
          }
        }
      } finally {
        // An undo that failed part way may have saved mappings too
        if (attempted) await this.afterChange();
      }
      return { undone, failed };
    });
  }

  private async undoFix(fixId: string): Promise<void> {
    const journal = await this.loadJournal();
    const entry = journal.entries.find(
      e => e.id === fixId && e.undoneAt === undefined
    );
    if (!entry) {
      throw new DataQualityNotFoundError(
        'That fix is not in the list of applied fixes'
      );
    }

    const current = await this.snapshot();
    const changed = [
      ...entry.changes.artists.filter(
        c => !same(current.artists.get(c.key), c.after)
      ),
      ...entry.changes.albums.filter(
        c => !same(current.albums.get(c.key), c.after)
      ),
      ...entry.changes.tracks.filter(
        c => !same(current.tracks.get(c.key), c.after)
      ),
    ];
    if (changed.length > 0) {
      throw new DataQualityConflictError(
        `Can't undo: ${changed.length === 1 ? 'a mapping it made was' : `${changed.length} mappings it made were`} changed since. Edit them in Settings → Mappings instead.`
      );
    }

    const { artists, albums, tracks } = entry.changes;
    const restored = <T>(changes: Array<DataQualityMappingChange<T>>) =>
      changes.flatMap(c => (c.before ? [c.before] : []));
    const touched = <T>(changes: Array<DataQualityMappingChange<T>>) =>
      changes.map(c => (c.after ?? c.before)!);
    if (artists.length > 0) {
      await this.deps.mappingService.replaceArtistMappings(
        touched(artists).map(m => m.historyArtist),
        restored(artists)
      );
    }
    if (albums.length > 0) {
      await this.deps.mappingService.replaceAlbumMappings(
        touched(albums),
        restored(albums)
      );
    }
    if (tracks.length > 0) {
      await this.deps.trackMappingService.replaceTrackMappings(
        touched(tracks),
        restored(tracks)
      );
    }

    entry.undoneAt = this.now();
    await this.deps.fileStorage.writeJSON(DATA_QUALITY_JOURNAL_FILE, journal);
    // Nothing changes unless the undo did: refreshing is the caller's
    this.scanCache = null;
  }

  /** Leave an issue as it is; it moves to Ignored */
  ignore(issueId: string): Promise<void> {
    return this.serialize(async () => {
      const issue = (await this.scan()).find(i => i.id === issueId);
      if (!issue) {
        throw new DataQualityNotFoundError('That issue is no longer found');
      }
      await this.saveIgnored([issue]);
    });
  }

  /** Ignore several issues with one save; ones no longer found are skipped */
  ignoreMany(issueIds: string[]): Promise<void> {
    return this.serialize(async () => {
      const wanted = new Set(issueIds);
      await this.saveIgnored((await this.scan()).filter(i => wanted.has(i.id)));
    });
  }

  private async saveIgnored(issues: DetectedIssue[]): Promise<void> {
    const store = await this.loadIgnored();
    const ignored = new Set(store.items.map(i => i.issueId));
    let added = 0;
    for (const issue of issues) {
      if (ignored.has(issue.id)) continue;
      ignored.add(issue.id);
      store.items.push({
        issueId: issue.id,
        kind: issue.kind,
        group: issue.group,
        label: issue.mapping
          ? `${issue.mapping.from} → ${issue.mapping.to}`
          : issue.candidates.map(c => c.name).join(' / '),
        ignoredAt: this.now(),
      });
      added++;
    }
    if (added > 0) {
      await this.deps.fileStorage.writeJSON(DATA_QUALITY_IGNORED_FILE, store);
    }
  }

  /** Bring an ignored issue back to the open list */
  restore(issueId: string): Promise<void> {
    return this.restoreMany([issueId]);
  }

  /** Bring several ignored issues back, with one save */
  restoreMany(issueIds: string[]): Promise<void> {
    return this.serialize(async () => {
      const store = await this.loadIgnored();
      const ids = new Set(issueIds);
      const items = store.items.filter(i => !ids.has(i.issueId));
      if (items.length === store.items.length) return;
      await this.deps.fileStorage.writeJSON(DATA_QUALITY_IGNORED_FILE, {
        ...store,
        items,
      });
    });
  }

  private async afterChange(): Promise<void> {
    this.scanCache = null;
    try {
      await this.deps.afterRulesChange();
    } catch (error) {
      this.logger.error('Failed to refresh after a data quality change', error);
    }
  }

  private async snapshot(): Promise<Snapshot> {
    const [artists, albums, tracks] = await Promise.all([
      this.deps.mappingService.getAllArtistMappings(),
      this.deps.mappingService.getAllAlbumMappings(),
      this.deps.trackMappingService.getAllTrackMappings(),
    ]);
    return {
      artists: byKey(artists, artistKey),
      albums: byKey(albums, albumKey),
      tracks: byKey(tracks, trackKey),
    };
  }

  private async loadIgnored(): Promise<DataQualityIgnoredStore> {
    const store = await this.deps.fileStorage.readJSON<DataQualityIgnoredStore>(
      DATA_QUALITY_IGNORED_FILE
    );
    return { schemaVersion: 1, items: store?.items ?? [] };
  }

  private async loadJournal(): Promise<DataQualityJournalStore> {
    const store = await this.deps.fileStorage.readJSON<DataQualityJournalStore>(
      DATA_QUALITY_JOURNAL_FILE
    );
    return { schemaVersion: 1, entries: store?.entries ?? [] };
  }
}
