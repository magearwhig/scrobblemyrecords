import https from 'https';

import axios, { AxiosInstance } from 'axios';

import { MusicBrainzArtistMatch, MusicBrainzRelease } from '../../shared/types';
import { albumMatchName } from '../../shared/utils/labels';
import { createLogger } from '../utils/logger';

// Rate limiting: MusicBrainz requires 1 request/sec max
const MUSICBRAINZ_DELAY_MS = 1100; // 1 req/sec + buffer
// MusicBrainz's largest page for a release browse with recordings
const RELEASES_WITH_RECORDINGS_PAGE = 25;
const RELEASES_WITH_RECORDINGS_MAX = 200;
const COVER_ART_DELAY_MS = 100; // Cover Art Archive is more generous

// Exponential backoff for rate limit errors. MusicBrainz also answers 503
// when busy, sometimes several times in a row. Pages wait on most calls, so
// they get few tries; background fetches (discography) get more.
const MAX_RETRIES = 3;
const BACKGROUND_RETRIES = 5;
// Connecting to MusicBrainz (Germany) often takes 200-300 ms from the US.
// Node gives each address 250 ms by default, then tries IPv6, which fails on
// networks without it.
const CONNECT_ATTEMPT_TIMEOUT_MS = 2000;
const INITIAL_BACKOFF_MS = 2000;
const MAX_BACKOFF_MS = 30000;

// MusicBrainz API response types
interface MBArtistSearchResult {
  id: string;
  name: string;
  'sort-name'?: string;
  type?: string | null;
  disambiguation?: string;
  country?: string;
  'life-span'?: {
    begin?: string;
    end?: string;
    ended?: boolean;
  };
  score: number;
}

interface MBReleaseGroup {
  id: string;
  title: string;
  'primary-type'?: string;
  'secondary-types'?: string[];
  'first-release-date'?: string;
  'artist-credit'?: Array<{
    artist: {
      id: string;
      name: string;
    };
  }>;
}

/** An album or EP of an artist's discography (a release group) */
export interface MusicBrainzAlbumGroup {
  id: string;
  title: string;
  primaryType?: string;
  /** "Compilation", "Live", "Remix", ... */
  secondaryTypes: string[];
  /** yyyy, yyyy-mm or yyyy-mm-dd */
  firstReleaseDate?: string;
}

interface MBReleaseWithMedia {
  id: string;
  date?: string;
  media?: Array<{
    position?: number;
    tracks?: Array<{ number?: string; position?: number; title?: string }>;
  }>;
}

/** The earliest-dated release's tracks; undated releases come last */
export function earliestReleaseTracks(releases: MBReleaseWithMedia[]): {
  releaseId: string;
  tracks: Array<{ position: string; title: string }>;
} | null {
  const withTracks = releases.filter(r =>
    (r.media ?? []).some(m => (m.tracks ?? []).length > 0)
  );
  if (withTracks.length === 0) return null;
  const [release] = [...withTracks].sort((a, b) =>
    (a.date || '9999').localeCompare(b.date || '9999')
  );
  const media = release.media ?? [];
  const tracks = media.flatMap((medium, i) =>
    (medium.tracks ?? [])
      .filter(t => t.title)
      .map(t => {
        const number = t.number || String(t.position ?? '');
        return {
          position:
            media.length > 1 ? `${medium.position ?? i + 1}-${number}` : number,
          title: t.title as string,
        };
      })
  );
  return { releaseId: release.id, tracks };
}

/**
 * Raw MusicBrainz `/release` search result shape (subset).
 * Returned by the search query against `/ws/2/release`.
 */
interface MBReleaseSearchResult {
  id: string;
  title: string;
  status?: string;
  date?: string;
  country?: string;
  packaging?: string;
  'artist-credit'?: Array<{
    artist: {
      id: string;
      name: string;
    };
  }>;
  'release-group'?: {
    id: string;
    title?: string;
    'primary-type'?: string;
    'secondary-types'?: string[];
  };
  'label-info'?: Array<{
    label?: {
      id?: string;
      name?: string;
    };
    'catalog-number'?: string;
  }>;
}

/**
 * Lightweight projection of a MusicBrainz `/release` (individual pressing) entry.
 * Distinct from MusicBrainzRelease which models a release-group.
 */
export interface MBReleaseLite {
  /** Release MBID (NOT the release-group MBID) */
  mbid: string;
  title: string;
  /** ISO date string (YYYY, YYYY-MM, or YYYY-MM-DD) or null */
  date: string | null;
  /** ISO country code (e.g. "US") */
  country?: string;
  /** "Official" / "Promotion" / etc. */
  status?: string;
  /** Parent release-group MBID — used for reissue detection */
  releaseGroupMbid: string;
  releaseGroupTitle?: string;
  releaseGroupPrimaryType?: string;
  releaseGroupSecondaryTypes?: string[];
  /** Mapped release type derived from the release-group's primary/secondary types */
  releaseType: MusicBrainzRelease['releaseType'];
  artistName: string;
  artistMbid: string;
  /** First non-empty label name from `label-info[]` */
  labelName?: string;
  /**
   * Parent release-group's `first-release-date` (the album's original release year).
   * Populated by a follow-up `/release-group/{mbid}` lookup after the search call;
   * may be `null` if the lookup failed or the field was not present on MB.
   */
  originalReleaseDate?: string | null;
}

/** MusicBrainz's placeholder for a release without a label */
const MB_NO_LABEL = '[no label]';
/** A search hit this close counts as "unsure" when names don't match exactly */
const UNSURE_SCORE = 95;

interface MBLabelRelease {
  id: string;
  title: string;
  score?: number;
  status?: string;
  date?: string;
  'artist-credit'?: Array<{ name?: string; artist?: { name?: string } }>;
  'release-group'?: { id: string; title?: string };
  'label-info'?: Array<{ label?: { name?: string } }>;
}

function creditName(release: {
  'artist-credit'?: Array<{ name?: string; artist?: { name?: string } }>;
}): string {
  return (release['artist-credit'] ?? [])
    .map(credit => credit.name ?? credit.artist?.name ?? '')
    .join(', ');
}

/**
 * Labels of the earliest official release among `releases`, or null if none
 * has a label. Releases without a date sort last.
 */
function earliestLabels(
  releases: MBLabelRelease[]
): { labels: string[]; year?: number; release: MBLabelRelease } | null {
  const official = releases.filter(
    r => !r.status || r.status.toLowerCase() === 'official'
  );
  // A year-only or month-only date sorts after full dates in that period:
  // record-club and other secondary editions are often dated by year only
  const sortDate = (date?: string) =>
    date ? `${date}-99-99`.slice(0, 10) : '9999-99-99';
  const sorted = [...official].sort((a, b) =>
    sortDate(a.date).localeCompare(sortDate(b.date))
  );
  for (const release of sorted) {
    const labels = Array.from(
      new Set(
        (release['label-info'] ?? [])
          .map(info => info.label?.name?.trim() ?? '')
          .filter(name => name && name.toLowerCase() !== MB_NO_LABEL)
      )
    );
    if (labels.length === 0) continue;
    const year = release.date ? parseInt(release.date.slice(0, 4), 10) : NaN;
    return { labels, year: Number.isFinite(year) ? year : undefined, release };
  }
  return null;
}

const PROJECT_URL = 'https://github.com/magearwhig/scrobblemyrecords';

/**
 * The User-Agent sent to MusicBrainz and the Cover Art Archive. MusicBrainz
 * asks apps to include a way to contact whoever runs them; this repo is
 * public, so the contact comes from MUSICBRAINZ_CONTACT in .env, never from
 * the code. Without it, the public project page is sent instead.
 */
export function musicBrainzUserAgent(contact: string | undefined): string {
  return `Listenography/1.0 ( ${contact?.trim() || PROJECT_URL} )`;
}

export class MusicBrainzService {
  private axios: AxiosInstance;
  private coverArtAxios: AxiosInstance;
  private logger = createLogger('MusicBrainzService');
  private lastRequestTime = 0;
  private lastCoverArtRequestTime = 0;

  constructor() {
    const contact = process.env.MUSICBRAINZ_CONTACT?.trim();
    const userAgent = musicBrainzUserAgent(contact);
    if (contact && process.env.NODE_ENV !== 'test') {
      this.logger.info(
        `MusicBrainz requests include your contact "${contact}" (MUSICBRAINZ_CONTACT in .env)`
      );
    }

    // MusicBrainz API client
    this.axios = axios.create({
      baseURL: 'https://musicbrainz.org/ws/2',
      timeout: 10000,
      httpsAgent: new https.Agent({
        keepAlive: true,
        autoSelectFamilyAttemptTimeout: CONNECT_ATTEMPT_TIMEOUT_MS,
      } as https.AgentOptions),
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
      },
    });

    // Cover Art Archive client
    this.coverArtAxios = axios.create({
      baseURL: 'https://coverartarchive.org',
      timeout: 5000,
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
      },
    });
  }

  /**
   * Ensure we respect MusicBrainz rate limits (1 req/sec). Each caller
   * reserves the next free slot before waiting, so concurrent callers (release
   * tracking and record-store filing) queue up instead of firing together.
   */
  private async enforceRateLimit(): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.lastRequestTime + MUSICBRAINZ_DELAY_MS);
    this.lastRequestTime = slot;

    if (slot > now) {
      await new Promise(resolve => setTimeout(resolve, slot - now));
    }
  }

  /**
   * Enforce rate limit for Cover Art Archive requests
   */
  private async enforceCoverArtRateLimit(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastCoverArtRequestTime;

    if (elapsed < COVER_ART_DELAY_MS) {
      await new Promise(resolve =>
        setTimeout(resolve, COVER_ART_DELAY_MS - elapsed)
      );
    }

    this.lastCoverArtRequestTime = Date.now();
  }

  /**
   * Execute an operation with exponential backoff for rate limit errors
   */
  private async executeWithBackoff<T>(
    operation: () => Promise<T>,
    context: string,
    maxRetries: number = MAX_RETRIES
  ): Promise<T> {
    let delay = INITIAL_BACKOFF_MS;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        // Rate limited, busy (503) or a passing server error (MusicBrainz
        // answers 500 to the same request that works a moment later)
        const status = axios.isAxiosError(error)
          ? error.response?.status
          : undefined;
        const isTransient =
          status !== undefined && (status === 429 || status >= 500);

        if (!isTransient || attempt === maxRetries) {
          throw error;
        }

        this.logger.warn(
          `MusicBrainz answered ${status} (${context}), retry ${attempt}/${maxRetries} in ${delay}ms`
        );
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, MAX_BACKOFF_MS);
        // A retry is another request: it takes its own rate-limit slot
        await this.enforceRateLimit();
      }
    }

    throw new Error('Max retries exceeded');
  }

  /**
   * Search for artists by name
   * Returns candidates for disambiguation
   */
  async searchArtist(
    name: string,
    limit: number = 10
  ): Promise<MusicBrainzArtistMatch[]> {
    return (await this.searchArtistWithCount(name, limit)).artists;
  }

  /**
   * Search for artists by name, with the total hit count so callers can tell
   * when results were cut off at `limit`
   */
  async searchArtistWithCount(
    name: string,
    limit: number = 10
  ): Promise<{ artists: MusicBrainzArtistMatch[]; count: number }> {
    await this.enforceRateLimit();

    return this.executeWithBackoff(async () => {
      this.logger.debug(`Searching for artist: ${name}`);

      // Inside a quoted Lucene phrase only \ and " need escaping
      const phrase = name.replace(/[\\"]/g, '\\$&');
      const response = await this.axios.get('/artist', {
        params: {
          query: `artist:"${phrase}"`,
          limit,
          fmt: 'json',
        },
      });

      const artists: MBArtistSearchResult[] = response.data.artists || [];
      const count =
        typeof response.data.count === 'number'
          ? response.data.count
          : artists.length;

      return {
        artists: artists.map(artist => this.mapArtistResult(artist)),
        count,
      };
    }, `searchArtist(${name})`);
  }

  /**
   * Map MusicBrainz artist search result to our type
   */
  private mapArtistResult(
    artist: MBArtistSearchResult
  ): MusicBrainzArtistMatch {
    const lifeSpan = artist['life-span'];
    let beginYear: number | undefined;
    let endYear: number | undefined;

    if (lifeSpan?.begin) {
      beginYear = parseInt(lifeSpan.begin.split('-')[0], 10) || undefined;
    }
    if (lifeSpan?.end) {
      endYear = parseInt(lifeSpan.end.split('-')[0], 10) || undefined;
    }

    return {
      mbid: artist.id,
      name: artist.name,
      sortName: artist['sort-name'],
      type: artist.type,
      disambiguation: artist.disambiguation,
      country: artist.country,
      beginYear,
      endYear,
      score: artist.score,
    };
  }

  /**
   * Get all release groups for an artist
   * Optionally filter by type (album, ep, single, compilation)
   */
  async getArtistReleases(
    artistMbid: string,
    types?: Array<'album' | 'ep' | 'single' | 'compilation'>
  ): Promise<MusicBrainzRelease[]> {
    const releases: MusicBrainzRelease[] = [];
    let offset = 0;
    const limit = 100;
    let totalReleases = 0;

    // Build type filter query
    let typeQuery = '';
    if (types && types.length > 0) {
      typeQuery = types.map(t => `type:${t}`).join(' OR ');
      typeQuery = ` AND (${typeQuery})`;
    }

    do {
      await this.enforceRateLimit();

      const response = await this.executeWithBackoff(async () => {
        return this.axios.get('/release-group', {
          params: {
            query: `arid:${artistMbid}${typeQuery}`,
            limit,
            offset,
            fmt: 'json',
          },
        });
      }, `getArtistReleases(${artistMbid})`);

      const releaseGroups: MBReleaseGroup[] =
        response.data['release-groups'] || [];
      totalReleases = response.data.count || releaseGroups.length;

      for (const rg of releaseGroups) {
        releases.push(this.mapReleaseGroup(rg, artistMbid));
      }

      offset += limit;
    } while (offset < totalReleases && offset < 500); // Cap at 500 releases per artist

    this.logger.debug(
      `Found ${releases.length} releases for artist ${artistMbid}`
    );

    return releases;
  }

  /**
   * Get release groups for an artist filtered by date range
   * More efficient than fetching all and filtering in memory
   */
  async getRecentAndUpcomingReleases(
    artistMbid: string,
    monthsBack: number = 3
  ): Promise<MusicBrainzRelease[]> {
    await this.enforceRateLimit();

    // Calculate date range
    const pastDate = new Date();
    pastDate.setMonth(pastDate.getMonth() - monthsBack);
    const pastDateStr = pastDate.toISOString().split('T')[0];

    return this.executeWithBackoff(async () => {
      const response = await this.axios.get('/release-group', {
        params: {
          query: `arid:${artistMbid} AND firstreleasedate:[${pastDateStr} TO *]`,
          limit: 100,
          fmt: 'json',
        },
      });

      const releaseGroups: MBReleaseGroup[] =
        response.data['release-groups'] || [];

      const releases = releaseGroups.map(rg =>
        this.mapReleaseGroup(rg, artistMbid)
      );

      // Return releases - isUpcoming will be set properly in ReleaseTrackingService
      return releases.map(r => ({
        ...r,
        // Will be set properly in ReleaseTrackingService with isUpcoming
      }));
    }, `getRecentAndUpcomingReleases(${artistMbid})`);
  }

  /**
   * Get individual releases (pressings) for an artist filtered by `date`.
   *
   * Unlike `getRecentAndUpcomingReleases` (which queries `/release-group` by
   * `firstreleasedate`), this queries `/release` by `date` — the date stamped
   * on the individual pressing. A 2026 reissue of a 2003 album will appear
   * here with `date: 2026` even though its release-group's first-release-date
   * is still 2003. This is how reissues are surfaced.
   *
   * Returns a flat list of `MBReleaseLite`. The caller is responsible for
   * deduping against already-tracked release-groups and for marking entries
   * as reissues.
   */
  async getRecentReleases(
    artistMbid: string,
    monthsBack: number = 12
  ): Promise<MBReleaseLite[]> {
    // Calculate date range as YYYY-MM (per plan; MB accepts partial dates)
    const pastDate = new Date();
    pastDate.setMonth(pastDate.getMonth() - monthsBack);
    const yyyy = pastDate.getUTCFullYear();
    const mm = String(pastDate.getUTCMonth() + 1).padStart(2, '0');
    const pastDateStr = `${yyyy}-${mm}`;

    const results: MBReleaseLite[] = [];
    const limit = 100;
    /** Hard cap on releases per artist to bound rate-limit cost. */
    const MAX_RELEASES = 500;
    let offset = 0;
    let total = 0;

    do {
      await this.enforceRateLimit();

      const response = await this.executeWithBackoff(async () => {
        return this.axios.get('/release', {
          params: {
            query: `arid:${artistMbid} AND date:[${pastDateStr} TO *] AND status:official`,
            limit,
            offset,
            fmt: 'json',
          },
        });
      }, `getRecentReleases(${artistMbid})`);

      const rawReleases: MBReleaseSearchResult[] = response.data.releases || [];
      total = response.data.count ?? rawReleases.length;

      // Defensive: empty page with non-zero offset means MB has nothing more
      // to give us regardless of `total`. Stop instead of looping forever.
      if (rawReleases.length === 0) {
        break;
      }

      for (const r of rawReleases) {
        const rg = r['release-group'];
        // Skip releases without a release-group reference
        if (!rg?.id) {
          continue;
        }

        const artistCredit = r['artist-credit']?.[0];
        const artistName = artistCredit?.artist?.name || 'Unknown Artist';
        const actualArtistMbid = artistCredit?.artist?.id || artistMbid;

        // First label entry with a non-empty name (some entries have empty
        // label-info or no label at all)
        const labelEntry = r['label-info']?.find(li => li.label?.name);
        const labelName = labelEntry?.label?.name;

        results.push({
          mbid: r.id,
          title: r.title,
          date: r.date || null,
          country: r.country,
          status: r.status,
          releaseGroupMbid: rg.id,
          releaseGroupTitle: rg.title,
          releaseGroupPrimaryType: rg['primary-type'],
          releaseGroupSecondaryTypes: rg['secondary-types'],
          releaseType: this.mapReleaseType(
            rg['primary-type'],
            rg['secondary-types']
          ),
          artistName,
          artistMbid: actualArtistMbid,
          labelName,
        });
      }

      offset += limit;
    } while (offset < total && offset < MAX_RELEASES);

    if (total > MAX_RELEASES) {
      this.logger.warn(
        `getRecentReleases: artist ${artistMbid} has ${total} releases since ${pastDateStr}; capped at ${MAX_RELEASES}`
      );
    }

    await this.enrichWithReleaseGroupDates(results);

    this.logger.debug(
      `Found ${results.length} recent releases for artist ${artistMbid} (since ${pastDateStr})`
    );

    return results;
  }

  /**
   * Populate `originalReleaseDate` on each entry by looking up its parent
   * release-group's `first-release-date`. Dedupes by `releaseGroupMbid` so each
   * unique release-group is fetched at most once per call. A lookup failure for
   * a single release-group leaves `originalReleaseDate` undefined for entries
   * sharing that MBID and does not abort the rest of the enrichment.
   */
  private async enrichWithReleaseGroupDates(
    releases: MBReleaseLite[]
  ): Promise<void> {
    const uniqueRgMbids = Array.from(
      new Set(releases.map(r => r.releaseGroupMbid).filter(Boolean))
    );
    if (uniqueRgMbids.length === 0) {
      return;
    }

    const dateByRgMbid = new Map<string, string | null>();

    for (const rgMbid of uniqueRgMbids) {
      try {
        await this.enforceRateLimit();
        const response = await this.executeWithBackoff(async () => {
          return this.axios.get(`/release-group/${rgMbid}`, {
            params: { fmt: 'json' },
          });
        }, `enrichReleaseGroup(${rgMbid})`);
        const firstReleaseDate: string | undefined =
          response.data?.['first-release-date'];
        dateByRgMbid.set(rgMbid, firstReleaseDate || null);
      } catch (error) {
        this.logger.warn(
          `Failed to fetch release-group ${rgMbid} for original-date enrichment: ${(error as Error).message}`
        );
        // Leave undefined for entries sharing this RG so the UI can fall back.
      }
    }

    for (const r of releases) {
      if (dateByRgMbid.has(r.releaseGroupMbid)) {
        r.originalReleaseDate = dateByRgMbid.get(r.releaseGroupMbid) ?? null;
      }
    }
  }

  /**
   * Map MusicBrainz release group to our type
   */
  private mapReleaseGroup(
    rg: MBReleaseGroup,
    artistMbid: string
  ): MusicBrainzRelease {
    const artistCredit = rg['artist-credit']?.[0];
    const artistName = artistCredit?.artist?.name || 'Unknown Artist';
    const actualArtistMbid = artistCredit?.artist?.id || artistMbid;

    return {
      mbid: rg.id,
      title: rg.title,
      artistName,
      artistMbid: actualArtistMbid,
      releaseDate: rg['first-release-date'] || null,
      releaseType: this.mapReleaseType(
        rg['primary-type'],
        rg['secondary-types']
      ),
      primaryType: rg['primary-type'],
      secondaryTypes: rg['secondary-types'],
    };
  }

  /**
   * Map MusicBrainz release type to our simplified types
   */
  private mapReleaseType(
    primaryType?: string,
    secondaryTypes?: string[]
  ): MusicBrainzRelease['releaseType'] {
    const primary = primaryType?.toLowerCase();
    const secondary = secondaryTypes?.map(s => s.toLowerCase()) || [];

    // Check for compilation first (it's a secondary type)
    if (secondary.includes('compilation')) {
      return 'compilation';
    }

    switch (primary) {
      case 'album':
        return 'album';
      case 'ep':
        return 'ep';
      case 'single':
        return 'single';
      default:
        return 'other';
    }
  }

  /**
   * The label an album first came out on: the label of the earliest official
   * release in its release group. With a release MBID (from Last.fm) the
   * album is known exactly; otherwise a release search by title and artist
   * finds it, and a close-but-not-exact hit comes back as "unsure".
   */
  async findAlbumLabels(query: {
    artist: string;
    album: string;
    mbid?: string;
  }): Promise<{
    labels: string[];
    status: 'found' | 'unsure';
    matchedArtist?: string;
    matchedTitle?: string;
    year?: number;
  } | null> {
    if (query.mbid) {
      const exact = await this.findLabelsByReleaseMbid(query.mbid);
      if (exact) return exact;
    }

    const title = query.album.replace(/\s*[([][^)\]]*[)\]]/g, '').trim();
    const phrase = (text: string) => text.replace(/[\\"]/g, '\\$&');
    await this.enforceRateLimit();
    const response = await this.executeWithBackoff(
      () =>
        this.axios.get('/release', {
          params: {
            query: `release:"${phrase(title || query.album)}" AND artist:"${phrase(query.artist)}"`,
            fmt: 'json',
            limit: 25,
          },
        }),
      `label search ${query.artist} - ${query.album}`
    );
    const releases: MBLabelRelease[] = response.data?.releases ?? [];
    if (releases.length === 0) return null;

    const wantedTitle = albumMatchName(query.album);
    const wantedArtist = albumMatchName(query.artist);
    const exact = releases
      .filter(
        r =>
          albumMatchName(r.title) === wantedTitle &&
          albumMatchName(creditName(r)) === wantedArtist
      )
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    const best =
      exact ?? [...releases].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    if (!exact && (best.score ?? 0) < UNSURE_SCORE) return null;

    // The search shows only some of the album's releases; the first pressing
    // may not be among them, so read the whole release group
    const groupId = best['release-group']?.id;
    const inGroup = groupId ? await this.releaseGroupReleases(groupId) : [best];
    const earliest = earliestLabels(inGroup);
    if (!earliest) return null;
    return {
      labels: earliest.labels,
      status: exact ? 'found' : 'unsure',
      matchedArtist: creditName(best) || undefined,
      matchedTitle: best.title,
      year: earliest.year,
    };
  }

  /** Every release in a release group, with labels (first 100) */
  private async releaseGroupReleases(
    groupId: string
  ): Promise<MBLabelRelease[]> {
    await this.enforceRateLimit();
    const browse = await this.executeWithBackoff(
      () =>
        this.axios.get('/release', {
          params: { 'release-group': groupId, inc: 'labels', limit: 100 },
        }),
      `release group ${groupId}`
    );
    const releases: MBLabelRelease[] = browse.data?.releases ?? [];
    // A browse lists only this group; keep that true if the shape changes
    return releases.filter(
      r => !r['release-group'] || r['release-group'].id === groupId
    );
  }

  /** Earliest official label of the release group a release MBID belongs to */
  private async findLabelsByReleaseMbid(mbid: string): Promise<{
    labels: string[];
    status: 'found';
    matchedArtist?: string;
    matchedTitle?: string;
    year?: number;
  } | null> {
    await this.enforceRateLimit();
    let releaseData: MBLabelRelease;
    try {
      const response = await this.executeWithBackoff(
        () =>
          this.axios.get(`/release/${mbid}`, {
            params: { inc: 'release-groups artist-credits' },
          }),
        `release ${mbid}`
      );
      releaseData = response.data;
    } catch (error) {
      // A stale or wrong MBID from Last.fm: fall back to searching
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      throw error;
    }
    const groupId = releaseData?.['release-group']?.id;
    if (!groupId) return null;

    const earliest = earliestLabels(await this.releaseGroupReleases(groupId));
    if (!earliest) return null;
    return {
      labels: earliest.labels,
      status: 'found',
      matchedArtist: creditName(releaseData) || undefined,
      matchedTitle: releaseData.title,
      year: earliest.year,
    };
  }

  /**
   * Get cover art URL from Cover Art Archive
   * Returns the URL of the front cover image, or null if not available.
   * `entity` says what the MBID identifies: an album (release group, the
   * default) or a single pressing (release).
   */
  async getCoverArtUrl(
    mbid: string,
    entity: 'release-group' | 'release' = 'release-group'
  ): Promise<string | null> {
    await this.enforceCoverArtRateLimit();

    try {
      const response = await this.coverArtAxios.get(`/${entity}/${mbid}`);

      const images = response.data.images || [];

      // Find front cover image
      const frontImage = images.find((img: { front?: boolean }) => img.front);

      // Prefer small thumbnail for list views (250px), fall back to full image
      const thumbnails = frontImage?.thumbnails || {};
      return thumbnails.small || thumbnails['250'] || frontImage?.image || null;
    } catch (error) {
      // 404 is common (no cover art) - not an error
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      this.logger.debug(
        `CAA lookup failed for ${entity} ${mbid}`,
        error instanceof Error ? error.message : 'Unknown error'
      );
      return null;
    }
  }

  /**
   * Batch fetch cover art URLs for multiple release groups
   * Returns a map of MBID -> cover art URL
   */
  async batchGetCoverArtUrls(
    releaseGroupMbids: string[]
  ): Promise<Map<string, string>> {
    const results = new Map<string, string>();

    for (const mbid of releaseGroupMbids) {
      const url = await this.getCoverArtUrl(mbid);
      if (url) {
        results.set(mbid, url);
      }
    }

    return results;
  }

  /**
   * Get genres for an artist by MBID.
   * Uses the inc=genres parameter to fetch genre tags from MusicBrainz.
   * Returns sorted genre names.
   */
  async getArtistGenres(artistMbid: string): Promise<string[]> {
    await this.enforceRateLimit();

    return this.executeWithBackoff(async () => {
      try {
        const response = await this.axios.get(`/artist/${artistMbid}`, {
          params: {
            inc: 'genres',
            fmt: 'json',
          },
        });

        const genres: Array<{ name: string; count: number }> =
          response.data.genres || [];

        return genres.sort((a, b) => b.count - a.count).map(g => g.name);
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 404) {
          return [];
        }
        throw error;
      }
    }, `getArtistGenres(${artistMbid})`);
  }

  /**
   * An artist's albums and EPs: every release group they're credited on
   * (collaborations too), browsed rather than searched so none is missed.
   * Capped at 500.
   */
  async getArtistAlbumGroups(
    artistMbid: string
  ): Promise<MusicBrainzAlbumGroup[]> {
    const groups: MusicBrainzAlbumGroup[] = [];
    let offset = 0;
    let total = 0;
    do {
      await this.enforceRateLimit();
      const response = await this.executeWithBackoff(
        () =>
          this.axios.get('/release-group', {
            params: {
              artist: artistMbid,
              type: 'album|ep',
              limit: 100,
              offset,
              fmt: 'json',
            },
          }),
        `getArtistAlbumGroups(${artistMbid})`,
        BACKGROUND_RETRIES
      );
      const page: MBReleaseGroup[] = response.data['release-groups'] ?? [];
      total = response.data['release-group-count'] ?? page.length;
      for (const rg of page) {
        groups.push({
          id: rg.id,
          title: rg.title,
          primaryType: rg['primary-type'],
          secondaryTypes: rg['secondary-types'] ?? [],
          firstReleaseDate: rg['first-release-date'] || undefined,
        });
      }
      if (page.length === 0) break;
      offset += page.length;
    } while (offset < total && offset < 500);
    return groups;
  }

  /**
   * The tracks of a release group's earliest official release (the
   * original edition), or null when it has none. Positions are track
   * numbers, prefixed by disc on releases of more than one ("2-3").
   */
  async getReleaseGroupTracks(releaseGroupMbid: string): Promise<{
    releaseId: string;
    tracks: Array<{ position: string; title: string }>;
  } | null> {
    // Every edition, so the earliest isn't missed. MusicBrainz answers 500
    // to a browse with recordings asking for more than 25 at once.
    const releases: unknown[] = [];
    let offset = 0;
    let total = 0;
    do {
      await this.enforceRateLimit();
      const response = await this.executeWithBackoff(
        () =>
          this.axios.get('/release', {
            params: {
              'release-group': releaseGroupMbid,
              status: 'official',
              inc: 'recordings',
              limit: Math.min(
                RELEASES_WITH_RECORDINGS_PAGE,
                RELEASES_WITH_RECORDINGS_MAX - offset
              ),
              offset,
              fmt: 'json',
            },
          }),
        `getReleaseGroupTracks(${releaseGroupMbid})`,
        BACKGROUND_RETRIES
      );
      const page: unknown[] = response.data.releases ?? [];
      total = response.data['release-count'] ?? page.length;
      releases.push(...page);
      if (page.length === 0) break;
      offset += page.length;
    } while (offset < total && offset < RELEASES_WITH_RECORDINGS_MAX);
    return earliestReleaseTracks(
      releases as Parameters<typeof earliestReleaseTracks>[0]
    );
  }

  /**
   * Get artist details by MBID
   */
  async getArtistById(
    artistMbid: string
  ): Promise<MusicBrainzArtistMatch | null> {
    await this.enforceRateLimit();

    return this.executeWithBackoff(async () => {
      try {
        const response = await this.axios.get(`/artist/${artistMbid}`, {
          params: {
            fmt: 'json',
          },
        });

        const artist = response.data;
        const lifeSpan = artist['life-span'];
        let beginYear: number | undefined;
        let endYear: number | undefined;

        if (lifeSpan?.begin) {
          beginYear = parseInt(lifeSpan.begin.split('-')[0], 10) || undefined;
        }
        if (lifeSpan?.end) {
          endYear = parseInt(lifeSpan.end.split('-')[0], 10) || undefined;
        }

        return {
          mbid: artist.id,
          name: artist.name,
          sortName: artist['sort-name'],
          type: artist.type,
          disambiguation: artist.disambiguation,
          country: artist.country,
          beginYear,
          endYear,
          score: 100, // Direct lookup is perfect match
        };
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 404) {
          return null;
        }
        throw error;
      }
    }, `getArtistById(${artistMbid})`);
  }
}
