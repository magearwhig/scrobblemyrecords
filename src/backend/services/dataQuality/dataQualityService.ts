import { randomUUID } from 'crypto';

import {
  AlbumMapping,
  ArtistMapping,
  CollectionItem,
  DataQualityAppliedFix,
  DataQualityIgnoredStore,
  DataQualityIssue,
  DataQualityJournalEntry,
  DataQualityJournalStore,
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
import type { MappingService } from '../mappingService';
import type { PlayIdentityService } from '../playIdentity/service';
import type { ScrobbleHistoryStorage } from '../scrobbleHistoryStorage';
import {
  trackMappingAlbumKey,
  type TrackMappingService,
} from '../trackMappingService';

import { DetectedIssue, detectIssues } from './detectors';
import { FixPlan, planFix } from './fixes';

export const DATA_QUALITY_IGNORED_FILE = 'data-quality/ignored.json';
export const DATA_QUALITY_JOURNAL_FILE = 'data-quality/journal.json';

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
}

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

/** An issue as the API sends it: what the fix maps stays on the server */
function publicIssue({
  repair: _repair,
  ...issue
}: DetectedIssue): DataQualityIssue {
  return {
    ...issue,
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
 * See .plan/data-quality-plan.md.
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
    this.logger.info(
      `Found ${issues.length} data quality issues in ${Date.now() - started}ms`
    );
    this.scanCache = { key, issues };
    return issues;
  }

  async getReport(): Promise<DataQualityReport> {
    const [issues, ignored, journal] = await Promise.all([
      this.scan(),
      this.loadIgnored(),
      this.loadJournal(),
    ]);
    const ignoredIds = new Set(ignored.items.map(i => i.issueId));
    return {
      open: issues.filter(i => !ignoredIds.has(i.id)).map(publicIssue),
      ignored: issues.filter(i => ignoredIds.has(i.id)).map(publicIssue),
      applied: journal.entries
        .filter(e => e.undoneAt === undefined)
        .sort((a, b) => b.appliedAt - a.appliedAt)
        .map(appliedFix),
    };
  }

  /**
   * Fix an issue, keeping `targetId`'s name (the proposed one by default).
   * The fix is rebuilt from a fresh scan, so an issue that changed or was
   * fixed meanwhile is not found.
   */
  apply(issueId: string, targetId?: string): Promise<DataQualityAppliedFix> {
    return this.serialize(async () => {
      const issue = (await this.scan()).find(i => i.id === issueId);
      if (!issue) {
        throw new DataQualityNotFoundError(
          'That issue is no longer found: it may already be fixed'
        );
      }
      const plan = planFix(issue, targetId ?? issue.targetId, {
        artistMappingKeys: new Set(
          (await this.deps.mappingService.getAllArtistMappings()).map(artistKey)
        ),
      });

      const before = await this.snapshot();
      const { mappingService, trackMappingService } = this.deps;
      let entry: DataQualityJournalEntry | undefined;
      try {
        for (const m of plan.artistMappings) {
          await mappingService.addArtistMapping(m);
        }
        // Removals first: a mapping still linked would pull an unlinked
        // one merged into it back to its record
        if (plan.removeAlbumMappings?.length) {
          await mappingService.replaceAlbumMappings(
            plan.removeAlbumMappings,
            []
          );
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
        await this.deps.fileStorage.writeJSON(
          DATA_QUALITY_JOURNAL_FILE,
          journal
        );
        await this.afterChange();
      }
      return appliedFix(entry);
    });
  }

  /** Put back every mapping a fix changed, unless one was changed since */
  undo(fixId: string): Promise<void> {
    return this.serialize(async () => {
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
      await this.afterChange();
    });
  }

  /** Leave an issue as it is; it moves to Ignored */
  ignore(issueId: string): Promise<void> {
    return this.serialize(async () => {
      const issue = (await this.scan()).find(i => i.id === issueId);
      if (!issue) {
        throw new DataQualityNotFoundError('That issue is no longer found');
      }
      const store = await this.loadIgnored();
      if (!store.items.some(i => i.issueId === issueId)) {
        store.items.push({
          issueId,
          kind: issue.kind,
          group: issue.group,
          label: issue.mapping
            ? `${issue.mapping.from} → ${issue.mapping.to}`
            : issue.candidates.map(c => c.name).join(' / '),
          ignoredAt: this.now(),
        });
        await this.deps.fileStorage.writeJSON(DATA_QUALITY_IGNORED_FILE, store);
      }
    });
  }

  /** Bring an ignored issue back to the open list */
  restore(issueId: string): Promise<void> {
    return this.serialize(async () => {
      const store = await this.loadIgnored();
      const items = store.items.filter(i => i.issueId !== issueId);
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
