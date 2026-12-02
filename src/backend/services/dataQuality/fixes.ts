import {
  AlbumMapping,
  ArtistMapping,
  TrackMapping,
} from '../../../shared/types';

import { DetectedCandidate, DetectedIssue } from './detectors';

/** The mappings that make an issue's names count as one */
export interface FixPlan {
  /** What the fix does, in plain words */
  summary: string;
  artistMappings: Array<Omit<ArtistMapping, 'createdAt'>>;
  albumMappings: Array<Omit<AlbumMapping, 'createdAt'>>;
  trackMappings: Array<Omit<TrackMapping, 'createdAt'>>;
  /** Album mappings to delete (a repair) */
  removeAlbumMappings?: Array<
    Pick<AlbumMapping, 'historyArtist' | 'historyAlbum'>
  >;
}

/** A target the issue can't take */
export class FixTargetError extends Error {}

/** "A", "A" and "B", "A", "B" and "C" */
function quotedList(names: string[]): string {
  const quoted = names.map(n => `"${n}"`);
  return quoted.length <= 1
    ? (quoted[0] ?? '')
    : `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

/**
 * The fix for an issue, keeping `targetId`'s name: every other candidate's
 * names are mapped to it with the mapping kind that already merges that
 * kind of name (artist alias, album mapping, track mapping). Built on the
 * server from a fresh scan, never from what the browser sends.
 */
export interface FixContext {
  /** Lowercased history artists that already have an artist mapping */
  artistMappingKeys?: Set<string>;
}

export function planFix(
  issue: DetectedIssue,
  targetId: string,
  context: FixContext = {}
): FixPlan {
  if (issue.repair) {
    return {
      summary: issue.repair.summary,
      artistMappings: [],
      albumMappings: issue.repair.albumMappings,
      trackMappings: [],
      ...(issue.repair.removeAlbumMappings && {
        removeAlbumMappings: issue.repair.removeAlbumMappings,
      }),
    };
  }
  const target = issue.candidates.find(c => c.id === targetId);
  if (!target) {
    throw new FixTargetError('That name is not one of this issue’s names');
  }
  if (!target.canKeep) {
    throw new FixTargetError(
      `"${target.name}" can't be kept: another name is linked to a record`
    );
  }
  const others: DetectedCandidate[] = issue.candidates.filter(
    c => c.id !== targetId
  );

  const plan: FixPlan = {
    summary: '',
    artistMappings: [],
    albumMappings: [],
    trackMappings: [],
  };
  const counted = `Counted ${quotedList(others.map(c => c.name))} as "${target.name}"`;

  switch (issue.group) {
    case 'artists': {
      plan.summary = counted;
      // One alias per other name joins it (its spellings are already one
      // artist), from a spelling with no alias yet: replacing an alias could
      // cut an artist off from its records
      const mapped = context.artistMappingKeys ?? new Set<string>();
      const free = (c: DetectedCandidate) =>
        c.sources
          .map(s => s.artist)
          .filter(name => !mapped.has(name.toLowerCase().trim()));
      const fromKept = free(target);
      for (const c of others) {
        const [spelling] = free(c);
        if (spelling) {
          plan.artistMappings.push({
            historyArtist: spelling,
            collectionArtist: target.name,
          });
          continue;
        }
        const from = fromKept.shift();
        if (!from) {
          throw new FixTargetError(
            `"${c.name}" and "${target.name}" already have artist mappings; join them in Settings → Mappings`
          );
        }
        plan.artistMappings.push({
          historyArtist: from,
          collectionArtist: c.name,
        });
      }
      break;
    }

    case 'albums':
    case 'ownership': {
      const by = issue.artist ? ` by ${issue.artist}` : '';
      plan.summary =
        issue.group === 'ownership'
          ? `Counted ${quotedList(others.map(c => c.name))} as your record "${target.name}"${by}`
          : `${counted}${by}`;
      // A record link is kept; otherwise merge into the kept album's most
      // played name (album mappings follow it if that name is mapped too)
      const into = target.link
        ? {
            collectionId: target.link.collectionId,
            collectionArtist: target.link.collectionArtist,
            collectionAlbum: target.link.collectionAlbum,
          }
        : {
            collectionId: 0,
            collectionArtist: target.sources[0]?.artist ?? '',
            collectionAlbum: target.sources[0]?.album ?? target.rawName,
          };
      for (const c of others) {
        for (const s of c.sources) {
          plan.albumMappings.push({
            historyArtist: s.artist,
            historyAlbum: s.album ?? '',
            ...into,
          });
        }
      }
      break;
    }

    case 'tracks': {
      plan.summary = `${counted}${issue.album ? ` on ${issue.album}` : ''}`;
      const seen = new Set<string>();
      const add = (m: Omit<TrackMapping, 'createdAt'>) => {
        const key = [m.historyArtist, m.historyAlbum, m.historyTrack]
          .join('\u0000')
          .toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        plan.trackMappings.push(m);
      };
      for (const c of others) {
        for (const s of c.sources) {
          if (s.mapping) {
            // Already renamed or moved by a mapping: rename it there, so the
            // play stays where that mapping puts it
            add({
              historyArtist: s.mapping.historyArtist,
              historyAlbum: s.mapping.historyAlbum,
              historyTrack: s.mapping.historyTrack,
              cacheArtist: s.mapping.cacheArtist,
              cacheAlbum: s.mapping.cacheAlbum,
              cacheTrack: target.rawName,
            });
          } else {
            // A rename on its own album (history and cache album the same)
            const album = s.scrobbledAlbum ?? '';
            add({
              historyArtist: s.artist,
              historyAlbum: album,
              historyTrack: s.track ?? '',
              cacheArtist: s.artist,
              cacheAlbum: album,
              cacheTrack: target.rawName,
            });
          }
        }
      }
      break;
    }
  }
  return plan;
}
