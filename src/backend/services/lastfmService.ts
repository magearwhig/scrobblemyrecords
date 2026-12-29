import crypto from 'crypto';

import axios, { AxiosInstance } from 'axios';

import {
  LastFmTopTrack,
  ScrobbleTrack,
  ScrobbleSession,
  ScrobbleSessionPage,
} from '../../shared/types';
import { FileStorage } from '../utils/fileStorage';
import { createLogger } from '../utils/logger';

import { AuthService } from './authService';

/**
 * Last.fm API response types
 */
export interface LastFmTopArtist {
  name: string;
  playcount: string;
  url: string;
  mbid?: string;
  image?: Array<{ '#text': string; size: string }>;
}

export interface LastFmUserInfo {
  name: string;
  realname?: string;
  url: string;
  playcount: string;
  registered?: { '#text': number; unixtime: string };
  image?: Array<{ '#text': string; size: string }>;
}

export interface LastFmRecentTrack {
  name: string;
  artist: { '#text': string; mbid?: string };
  album?: { '#text': string; mbid?: string };
  url: string;
  date?: { uts: string; '#text': string };
  image?: Array<{ '#text': string; size: string }>;
  '@attr'?: { nowplaying: string };
}

/** Last.fm's ignoredMessage codes for track.scrobble */
const IGNORED_REASONS: Record<string, string> = {
  '1': 'artist ignored by Last.fm',
  '2': 'track ignored by Last.fm',
  '3': 'timestamp more than 14 days ago',
  '4': 'timestamp in the future',
  '5': 'daily scrobble limit reached',
};

/** Why Last.fm ignored a scrobble, from the response's ignoredMessage */
export function ignoredReason(scrobble: unknown): string {
  const entry = Array.isArray(scrobble) ? scrobble[0] : scrobble;
  const ignored = (
    entry as { ignoredMessage?: { code?: string | number; '#text'?: string } }
  )?.ignoredMessage;
  const code = ignored?.code === undefined ? '' : String(ignored.code);
  return (
    IGNORED_REASONS[code] || ignored?.['#text'] || 'may be duplicate or invalid'
  );
}

export class LastFmService {
  private axios: AxiosInstance;
  private fileStorage: FileStorage;
  private authService: AuthService;
  private baseUrl = 'https://ws.audioscrobbler.com/2.0/';
  private logger = createLogger('LastFmService');

  constructor(fileStorage: FileStorage, authService: AuthService) {
    this.fileStorage = fileStorage;
    this.authService = authService;

    this.axios = axios.create({
      baseURL: this.baseUrl,
      timeout: 10000,
    });

    // Rate limiting interceptor
    this.axios.interceptors.request.use(async config => {
      // Conservative rate limiting: 1 request per second
      await new Promise(resolve => setTimeout(resolve, 1000));
      return config;
    });
  }

  private generateApiSig(
    params: Record<string, string>,
    secret: string
  ): string {
    // Remove format from signature calculation as it's not part of the API signature
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { format: _, ...signatureParams } = params;

    const sortedParams = Object.keys(signatureParams)
      .sort()
      .map(key => `${key}${signatureParams[key]}`)
      .join('');

    return crypto
      .createHash('md5')
      .update(sortedParams + secret)
      .digest('hex');
  }

  async getAuthUrl(): Promise<string> {
    const credentials = await this.authService.getLastFmCredentials();
    if (!credentials.apiKey) {
      throw new Error('Last.fm API key not configured');
    }

    const backendPort = process.env.BACKEND_PORT || process.env.PORT || '3001';
    const baseCallbackUrl =
      process.env.LASTFM_CALLBACK_URL ||
      `http://localhost:${backendPort}/api/v1/auth/lastfm/callback`;

    // Bind the callback to this flow. The callback route is reachable without
    // an API token (Last.fm redirects the browser there), so without a nonce
    // anyone could POST their own Last.fm token and attach their account.
    const nonce = await this.authService.storePendingLastFmNonce();
    const separator = baseCallbackUrl.includes('?') ? '&' : '?';
    const callbackUrl = `${baseCallbackUrl}${separator}nonce=${nonce}`;

    return `http://www.last.fm/api/auth/?api_key=${credentials.apiKey}&cb=${encodeURIComponent(callbackUrl)}`;
  }

  async getSession(
    token: string
  ): Promise<{ sessionKey: string; username: string }> {
    try {
      this.logger.info('Getting Last.fm session for token');
      const credentials = await this.authService.getLastFmCredentials();
      this.logger.debug('Last.fm credentials check', {
        apiKey: credentials.apiKey ? 'present' : 'missing',
      });

      if (!credentials.apiKey) {
        throw new Error('Last.fm API key not configured');
      }

      const secret = process.env.LASTFM_SECRET || '';
      this.logger.debug('Last.fm secret check', {
        secret: secret ? 'present' : 'missing',
      });

      // Parameters for signature generation (exclude format)
      const signatureParams = {
        method: 'auth.getSession',
        api_key: credentials.apiKey,
        token,
      };

      // Note: Signature params and API signature contain sensitive data and are not logged
      const apiSig = this.generateApiSig(signatureParams, secret);

      const response = await this.axios.post('', null, {
        params: {
          ...signatureParams,
          api_sig: apiSig,
          format: 'json', // Add format after signature generation
        },
      });

      this.logger.debug('Last.fm API response received');

      if (response.data.error) {
        this.logger.error('Last.fm API error', {
          error: response.data.error,
          message: response.data.message,
        });
        throw new Error(
          `Last.fm API error ${response.data.error}: ${response.data.message || 'Unknown error'}`
        );
      }

      const session = response.data.session;
      return {
        sessionKey: session.key,
        username: session.name,
      };
    } catch (error) {
      this.logger.error('Error getting Last.fm session', error);
      if (axios.isAxiosError(error) && error.response) {
        this.logger.error('Last.fm API response error', {
          status: error.response.status,
          data: error.response.data,
          // Headers omitted as they may contain sensitive data
        });
      }
      throw error;
    }
  }

  async scrobbleTrack(track: ScrobbleTrack): Promise<{
    success: boolean;
    accepted: number;
    ignored: number;
    message: string;
  }> {
    try {
      this.logger.info('Starting scrobble for track', {
        artist: track.artist,
        track: track.track,
        album: track.album,
      });

      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.sessionKey) {
        throw new Error('Last.fm credentials not configured');
      }

      this.logger.debug('Last.fm credentials found', {
        apiKey: credentials.apiKey ? 'present' : 'missing',
        sessionKey: credentials.sessionKey ? 'present' : 'missing',
      });

      const secret = process.env.LASTFM_SECRET || '';
      if (!secret) {
        this.logger.error('LASTFM_SECRET environment variable is not set');
        throw new Error('Last.fm API secret not configured');
      }

      // Use provided timestamp or current time if not provided
      const timestamp = track.timestamp || Math.floor(Date.now() / 1000);
      this.logger.debug('Using timestamp for track', {
        timestamp,
        artist: track.artist,
        track: track.track,
      });

      // Clean and validate track data
      const cleanArtist = track.artist.trim();
      const cleanTrack = track.track.trim();
      const cleanAlbum = track.album ? track.album.trim() : '';

      if (!cleanArtist || !cleanTrack) {
        throw new Error('Artist and track names are required');
      }

      // Build parameters for signature generation (without format)
      const signatureParams: Record<string, string> = {
        method: 'track.scrobble',
        api_key: credentials.apiKey,
        sk: credentials.sessionKey,
        'artist[0]': cleanArtist,
        'track[0]': cleanTrack,
        'timestamp[0]': timestamp.toString(),
      };

      if (cleanAlbum) {
        signatureParams['album[0]'] = cleanAlbum;
      }

      if (track.duration && track.duration > 0) {
        signatureParams['duration[0]'] = track.duration.toString();
      }

      // Note: Signature parameters and API signature contain sensitive data and are not logged
      // Generate signature
      const apiSig = this.generateApiSig(signatureParams, secret);

      // Add format for the actual request
      const requestParams = {
        ...signatureParams,
        api_sig: apiSig,
        format: 'json',
      };

      this.logger.debug('Sending scrobble request to Last.fm');

      const response = await this.axios.post('', null, {
        params: requestParams,
      });

      this.logger.debug('Last.fm scrobble response received');

      if (response.data.error) {
        this.logger.error('Last.fm scrobble error', {
          error: response.data.error,
          message: response.data.message,
        });
        throw new Error(response.data.message || 'Scrobbling failed');
      }

      // Check scrobble status
      const scrobble = response.data.scrobbles?.['@attr'];
      const accepted = scrobble?.accepted || 0;
      const ignored = scrobble?.ignored || 0;

      if (scrobble) {
        this.logger.debug('Scrobble status', { accepted, ignored });
        if (ignored > 0) {
          this.logger.warn(
            `Scrobble ignored: ${ignored} tracks ignored, ${accepted} accepted`
          );
        }
      }

      const message =
        accepted > 0
          ? `Successfully scrobbled ${cleanArtist} - ${cleanTrack}`
          : `Scrobble ignored: ${cleanArtist} - ${cleanTrack} (${ignoredReason(response.data.scrobbles?.scrobble)})`;

      this.logger.info('Scrobble result', {
        accepted,
        ignored,
        success: accepted > 0,
      });

      return {
        success: accepted > 0,
        accepted,
        ignored,
        message,
      };
    } catch (error) {
      this.logger.error('Error scrobbling track', error);
      if (axios.isAxiosError(error) && error.response) {
        this.logger.error('Last.fm API response error', {
          status: error.response.status,
          data: error.response.data,
          // Headers omitted as they may contain sensitive data
        });
      }
      throw error;
    }
  }

  async scrobbleBatch(tracks: ScrobbleTrack[]): Promise<{
    success: number;
    failed: number;
    ignored: number;
    errors: string[];
    failedTracks: ScrobbleTrack[];
    sessionId: string;
  }> {
    const results = {
      success: 0,
      failed: 0,
      ignored: 0,
      errors: [] as string[],
      failedTracks: [] as ScrobbleTrack[],
    };

    // Create scrobble session
    const session: ScrobbleSession = {
      id: this.authService.generateNonce(),
      tracks,
      timestamp: Date.now(),
      status: 'pending',
    };

    await this.fileStorage.writeJSON(
      `scrobbles/session-${session.id}.json`,
      session
    );

    try {
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        try {
          const scrobbleResult = await this.scrobbleTrack(track);
          if (scrobbleResult.success) {
            results.success++;
            track.scrobbleStatus = 'success';
          } else if (scrobbleResult.ignored > 0) {
            results.ignored++;
            track.scrobbleStatus = 'ignored';
            results.failedTracks.push(track);
            results.errors.push(
              `${track.artist} - ${track.track}: ${scrobbleResult.message}`
            );
          } else {
            results.failed++;
            track.scrobbleStatus = 'failed';
            results.failedTracks.push(track);
            results.errors.push(
              `${track.artist} - ${track.track}: ${scrobbleResult.message}`
            );
          }

          // Update session with progress
          session.status = 'in-progress';
          session.progress = {
            current: i + 1,
            total: tracks.length,
            success: results.success,
            failed: results.failed,
            ignored: results.ignored,
          };
          await this.fileStorage.writeJSON(
            `scrobbles/session-${session.id}.json`,
            session
          );
        } catch (error) {
          results.failed++;
          track.scrobbleStatus = 'failed';
          results.failedTracks.push(track);
          results.errors.push(
            `${track.artist} - ${track.track}: ${error instanceof Error ? error.message : 'Unknown error'}`
          );

          // Update session with error progress
          session.status = 'in-progress';
          session.progress = {
            current: i + 1,
            total: tracks.length,
            success: results.success,
            failed: results.failed,
            ignored: results.ignored,
          };
          await this.fileStorage.writeJSON(
            `scrobbles/session-${session.id}.json`,
            session
          );
        }
      }

      // Ignored tracks aren't on Last.fm either, so the session stays
      // retryable (same rule as the resubmit routes)
      session.status =
        results.failed === 0 && results.ignored === 0 ? 'completed' : 'failed';
      session.error =
        results.errors.length > 0 ? results.errors.join('; ') : undefined;
      session.progress = {
        current: tracks.length,
        total: tracks.length,
        success: results.success,
        failed: results.failed,
        ignored: results.ignored,
      };
      await this.fileStorage.writeJSON(
        `scrobbles/session-${session.id}.json`,
        session
      );

      return {
        success: results.success,
        failed: results.failed,
        ignored: results.ignored,
        errors: results.errors,
        failedTracks: results.failedTracks,
        sessionId: session.id,
      };
    } catch (error) {
      session.status = 'failed';
      session.error = error instanceof Error ? error.message : 'Unknown error';
      await this.fileStorage.writeJSON(
        `scrobbles/session-${session.id}.json`,
        session
      );
      throw error;
    }
  }

  async resubmitTracks(tracks: ScrobbleTrack[]): Promise<{
    success: number;
    failed: number;
    ignored: number;
    errors: string[];
  }> {
    const results = {
      success: 0,
      failed: 0,
      ignored: 0,
      errors: [] as string[],
    };

    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      // Skip already-successful tracks
      if (track.scrobbleStatus === 'success') continue;
      try {
        const scrobbleResult = await this.scrobbleTrack(track);
        if (scrobbleResult.success) {
          results.success++;
          track.scrobbleStatus = 'success';
        } else if (scrobbleResult.ignored > 0) {
          results.ignored++;
          track.scrobbleStatus = 'ignored';
          results.errors.push(
            `${track.artist} - ${track.track}: ${scrobbleResult.message}`
          );
        } else {
          results.failed++;
          track.scrobbleStatus = 'failed';
          results.errors.push(
            `${track.artist} - ${track.track}: ${scrobbleResult.message}`
          );
        }
      } catch (error) {
        results.failed++;
        track.scrobbleStatus = 'failed';
        results.errors.push(
          `${track.artist} - ${track.track}: ${error instanceof Error ? error.message : 'Unknown error'}`
        );
      }
    }

    return {
      success: results.success,
      failed: results.failed,
      ignored: results.ignored,
      errors: results.errors,
    };
  }

  async getScrobbleHistory(): Promise<ScrobbleSession[]> {
    try {
      const files = await this.fileStorage.listFiles('scrobbles');
      const sessions: ScrobbleSession[] = [];

      for (const file of files) {
        if (file.startsWith('session-')) {
          const session = await this.fileStorage.readJSON<ScrobbleSession>(
            `scrobbles/${file}`
          );
          if (session) {
            sessions.push(session);
          }
        }
      }

      return sessions.sort((a, b) => b.timestamp - a.timestamp);
    } catch (error) {
      this.logger.error('Error getting scrobble history', error);
      return [];
    }
  }

  /**
   * One page of sessions, newest first. `q` keeps sessions with a track
   * whose artist, title or album contains it (case ignored).
   */
  async getScrobbleHistoryPage(opts: {
    offset: number;
    limit: number;
    q?: string;
  }): Promise<ScrobbleSessionPage> {
    const all = await this.getScrobbleHistory();
    const q = opts.q?.trim().toLowerCase();
    const matching = q
      ? all.filter(session =>
          session.tracks.some(
            track =>
              track.artist.toLowerCase().includes(q) ||
              track.track.toLowerCase().includes(q) ||
              (track.album?.toLowerCase().includes(q) ?? false)
          )
        )
      : all;
    return {
      sessions: matching.slice(opts.offset, opts.offset + opts.limit),
      total: matching.length,
      unfilteredTotal: all.length,
    };
  }

  async testConnection(): Promise<{
    success: boolean;
    message: string;
    userInfo?: LastFmUserInfo;
  }> {
    try {
      this.logger.info('Testing Last.fm connection...');

      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.sessionKey) {
        return {
          success: false,
          message:
            'Last.fm credentials not configured. Please authenticate first.',
        };
      }

      const secret = process.env.LASTFM_SECRET || '';
      if (!secret) {
        return {
          success: false,
          message:
            'Last.fm API secret not configured. Please check your environment variables.',
        };
      }

      // Test by getting user info
      const userInfo = await this.getUserInfo();

      return {
        success: true,
        message: `Connected successfully to Last.fm as ${userInfo.name}`,
        userInfo,
      };
    } catch (error) {
      this.logger.error('Last.fm connection test failed', error);
      return {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : 'Failed to connect to Last.fm',
      };
    }
  }

  async getUserInfo(): Promise<LastFmUserInfo> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.sessionKey) {
        throw new Error('Last.fm credentials not configured');
      }

      const response = await this.axios.get('', {
        params: {
          method: 'user.getInfo',
          api_key: credentials.apiKey,
          sk: credentials.sessionKey,
          format: 'json',
        },
      });

      if (response.data.error) {
        throw new Error(response.data.message || 'Failed to get user info');
      }

      return response.data.user;
    } catch (error) {
      this.logger.error('Error getting user info', error);
      throw error;
    }
  }

  async getRecentScrobbles(limit: number = 10): Promise<LastFmRecentTrack[]> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.username) {
        throw new Error('Last.fm credentials not configured');
      }

      const response = await this.axios.get('', {
        params: {
          method: 'user.getRecentTracks',
          api_key: credentials.apiKey,
          user: credentials.username,
          limit: limit.toString(),
          format: 'json',
        },
      });

      if (response.data.error) {
        throw new Error(
          response.data.message || 'Failed to get recent scrobbles'
        );
      }

      return response.data.recenttracks.track || [];
    } catch (error) {
      this.logger.error('Error getting recent scrobbles', error);
      throw error;
    }
  }

  async getTopTracks(
    period: '7day' | '1month' | '3month' | '6month' | '12month' = '7day',
    limit: number = 10
  ): Promise<LastFmTopTrack[]> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.username) {
        throw new Error('Last.fm credentials not configured');
      }

      const response = await this.axios.get('', {
        params: {
          method: 'user.getTopTracks',
          api_key: credentials.apiKey,
          user: credentials.username,
          period,
          limit: limit.toString(),
          format: 'json',
        },
      });

      if (response.data.error) {
        throw new Error(response.data.message || 'Failed to get top tracks');
      }

      return response.data.toptracks.track || [];
    } catch (error) {
      this.logger.error('Error getting top tracks', error);
      throw error;
    }
  }

  async getTopArtists(
    period: '7day' | '1month' | '3month' | '6month' | '12month' = '7day',
    limit: number = 10
  ): Promise<LastFmTopArtist[]> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.username) {
        throw new Error('Last.fm credentials not configured');
      }

      const response = await this.axios.get('', {
        params: {
          method: 'user.getTopArtists',
          api_key: credentials.apiKey,
          user: credentials.username,
          period,
          limit: limit.toString(),
          format: 'json',
        },
      });

      if (response.data.error) {
        throw new Error(response.data.message || 'Failed to get top artists');
      }

      return response.data.topartists.artist || [];
    } catch (error) {
      this.logger.error('Error getting top artists', error);
      throw error;
    }
  }

  async getLibraryArtists(
    limit: number = 50,
    page: number = 1
  ): Promise<{
    artists: Array<{ name: string; playcount: string; url: string }>;
    total: number;
    page: number;
    perPage: number;
    totalPages: number;
  }> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.username) {
        throw new Error('Last.fm credentials not configured');
      }

      const response = await this.axios.get('', {
        params: {
          method: 'library.getArtists',
          api_key: credentials.apiKey,
          user: credentials.username,
          limit: limit.toString(),
          page: page.toString(),
          format: 'json',
        },
      });

      if (response.data.error) {
        throw new Error(
          response.data.message || 'Failed to get library artists'
        );
      }

      const attr = response.data.artists?.['@attr'] || {};
      return {
        artists: response.data.artists?.artist || [],
        total: parseInt(attr.total || '0', 10),
        page: parseInt(attr.page || '1', 10),
        perPage: parseInt(attr.perPage || '50', 10),
        totalPages: parseInt(attr.totalPages || '1', 10),
      };
    } catch (error) {
      this.logger.error('Error getting library artists', error);
      throw error;
    }
  }

  async getAlbumInfo(
    artist: string,
    album: string
  ): Promise<{
    name: string;
    artist: string;
    image: Array<{ size: string; '#text': string }>;
    playcount?: number;
  } | null> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey) {
        return null;
      }

      const response = await this.axios.get('', {
        params: {
          method: 'album.getInfo',
          api_key: credentials.apiKey,
          artist,
          album,
          format: 'json',
        },
      });

      if (response.data.error) {
        this.logger.debug('Last.fm album.getInfo error', {
          error: response.data.error,
          message: response.data.message,
          artist,
          album,
        });
        return null;
      }

      return response.data.album || null;
    } catch {
      this.logger.debug('Error getting album info', { artist, album });
      return null;
    }
  }

  async getArtistInfo(artist: string): Promise<{
    name: string;
    image: Array<{ size: string; '#text': string }>;
    stats?: { listeners: string; playcount: string };
  } | null> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey) {
        return null;
      }

      const response = await this.axios.get('', {
        params: {
          method: 'artist.getInfo',
          api_key: credentials.apiKey,
          artist,
          format: 'json',
        },
      });

      if (response.data.error) {
        this.logger.debug('Last.fm artist.getInfo error', {
          error: response.data.error,
          message: response.data.message,
          artist,
        });
        return null;
      }

      return response.data.artist || null;
    } catch {
      this.logger.debug('Error getting artist info', { artist });
      return null;
    }
  }

  async getArtistPlaycount(artistName: string): Promise<number | null> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey || !credentials.username) {
        return null;
      }

      // Search through library artists to find the specific one
      // This is a workaround since there's no direct "get playcount for artist X" API
      let page = 1;
      const limit = 100;
      const searchName = artistName.toLowerCase();

      while (page <= 10) {
        // Limit search to first 1000 artists
        const result = await this.getLibraryArtists(limit, page);

        for (const artist of result.artists) {
          if (artist.name.toLowerCase() === searchName) {
            return parseInt(artist.playcount, 10);
          }
        }

        if (page >= result.totalPages) {
          break;
        }
        page++;
      }

      return null; // Artist not found in library
    } catch (error) {
      this.logger.error('Error getting artist playcount', error);
      return null;
    }
  }

  /**
   * Get top tags for an artist from Last.fm.
   *
   * API endpoint: artist.getTopTags (https://www.last.fm/api/show/artist.getTopTags)
   * Each tag has a name and a count (0-100 relevance score assigned by Last.fm).
   *
   * Rate limiting: Inherits the 1 req/sec interceptor from the axios instance.
   * Callers doing batch fetches should add their own inter-call delay.
   *
   * Error handling: Returns an empty array on any error (missing API key,
   * network failure, unknown artist). This graceful failure allows the
   * genre analysis to skip unavailable artists without aborting.
   *
   * @param artist - Artist name (matched by Last.fm's fuzzy lookup)
   * @returns Array of { name, count } tags sorted by relevance, or empty array on error
   */
  async getArtistTopTags(
    artist: string
  ): Promise<Array<{ name: string; count: number }>> {
    try {
      return (await this.lookUpArtistTags(artist)) ?? [];
    } catch {
      this.logger.debug('Error getting artist top tags', { artist });
      return [];
    }
  }

  /**
   * getArtistTopTags for lookups that are remembered: throws when Last.fm
   * couldn't answer (network, rate limit), so a failure isn't kept as "no
   * tags". Empty for an artist without tags or one Last.fm doesn't know;
   * null when there is no API key.
   */
  async lookUpArtistTags(
    artist: string
  ): Promise<Array<{ name: string; count: number }> | null> {
    const credentials = await this.authService.getLastFmCredentials();
    if (!credentials.apiKey) return null;

    const response = await this.axios
      .get('', {
        params: {
          method: 'artist.getTopTags',
          api_key: credentials.apiKey,
          artist,
          format: 'json',
        },
      })
      .catch((error: { response?: { data?: { error?: unknown } } }) => {
        // Last.fm can send its own errors with an HTTP error status
        if (error.response?.data?.error) return { data: error.response.data };
        throw error;
      });

    if (response.data.error) {
      // 6: no such artist
      if (response.data.error === 6) return [];
      throw new Error(
        `Last.fm artist.getTopTags: ${response.data.message ?? response.data.error}`
      );
    }

    const toptags = response.data.toptags?.tag;
    if (!Array.isArray(toptags)) return [];
    return toptags.map((tag: { name: string; count: string | number }) => ({
      name: tag.name,
      count:
        typeof tag.count === 'string' ? parseInt(tag.count, 10) : tag.count,
    }));
  }

  /**
   * Get top tags for an album from Last.fm.
   *
   * API endpoint: album.getTopTags
   * Returns empty array on any error for graceful degradation.
   */
  async getAlbumTopTags(
    artist: string,
    album: string
  ): Promise<Array<{ name: string; count: number }>> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey) {
        return [];
      }

      const response = await this.axios.get('', {
        params: {
          method: 'album.getTopTags',
          api_key: credentials.apiKey,
          artist,
          album,
          format: 'json',
        },
      });

      if (response.data.error) {
        this.logger.debug('Last.fm album.getTopTags error', {
          error: response.data.error,
          message: response.data.message,
          artist,
          album,
        });
        return [];
      }

      const toptags = response.data.toptags?.tag;
      if (!Array.isArray(toptags)) {
        return [];
      }

      return toptags.map((tag: { name: string; count: string | number }) => ({
        name: tag.name,
        count:
          typeof tag.count === 'string' ? parseInt(tag.count, 10) : tag.count,
      }));
    } catch {
      this.logger.debug('Error getting album top tags', { artist, album });
      return [];
    }
  }

  /**
   * Get top tags for a track from Last.fm.
   *
   * API endpoint: track.getTopTags
   * Returns empty array on any error for graceful degradation.
   */
  async getTrackTopTags(
    artist: string,
    track: string
  ): Promise<Array<{ name: string; count: number }>> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey) {
        return [];
      }

      const response = await this.axios.get('', {
        params: {
          method: 'track.getTopTags',
          api_key: credentials.apiKey,
          artist,
          track,
          format: 'json',
        },
      });

      if (response.data.error) {
        this.logger.debug('Last.fm track.getTopTags error', {
          error: response.data.error,
          message: response.data.message,
          artist,
          track,
        });
        return [];
      }

      const toptags = response.data.toptags?.tag;
      if (!Array.isArray(toptags)) {
        return [];
      }

      return toptags.map((tag: { name: string; count: string | number }) => ({
        name: tag.name,
        count:
          typeof tag.count === 'string' ? parseInt(tag.count, 10) : tag.count,
      }));
    } catch {
      this.logger.debug('Error getting track top tags', { artist, track });
      return [];
    }
  }

  /**
   * Get track info from Last.fm.
   *
   * API endpoint: track.getInfo (read-only, API key only — no session/signature needed)
   * Returns duration in ms (as provided by Last.fm), plus track name, artist, and album.
   * Returns null on error for graceful degradation.
   *
   * @param artist - Artist name
   * @param track - Track name
   */
  async getTrackInfo(
    artist: string,
    track: string
  ): Promise<{
    name: string;
    artist: string;
    duration: number; // ms from Last.fm API
    album?: string;
  } | null> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey) {
        return null;
      }

      const response = await this.axios.get('', {
        params: {
          method: 'track.getInfo',
          api_key: credentials.apiKey,
          artist,
          track,
          format: 'json',
        },
      });

      if (response.data.error) {
        this.logger.debug('Last.fm track.getInfo error', {
          error: response.data.error,
          message: response.data.message,
          artist,
          track,
        });
        return null;
      }

      const trackData = response.data.track;
      if (!trackData) {
        return null;
      }

      return {
        name: trackData.name,
        artist: trackData.artist?.name || artist,
        duration: parseInt(trackData.duration || '0', 10),
        album: trackData.album?.title,
      };
    } catch {
      this.logger.debug('Error getting track info', { artist, track });
      return null;
    }
  }

  /**
   * Get similar artists for a given artist from Last.fm.
   *
   * API endpoint: artist.getSimilar
   * match is returned as a string (0-1 float) by Last.fm and converted to number.
   * Returns empty array on any error for graceful degradation.
   *
   * @param artist - Artist name
   * @param limit - Maximum number of similar artists to return (default 50)
   */
  async getSimilarArtists(
    artist: string,
    limit: number = 50
  ): Promise<Array<{ name: string; match: number }>> {
    try {
      const credentials = await this.authService.getLastFmCredentials();
      if (!credentials.apiKey) {
        return [];
      }

      const response = await this.axios.get('', {
        params: {
          method: 'artist.getSimilar',
          api_key: credentials.apiKey,
          artist,
          limit: limit.toString(),
          format: 'json',
        },
      });

      if (response.data.error) {
        this.logger.debug('Last.fm artist.getSimilar error', {
          error: response.data.error,
          message: response.data.message,
          artist,
        });
        return [];
      }

      const similarArtists = response.data.similarartists?.artist;
      if (!Array.isArray(similarArtists)) {
        return [];
      }

      return similarArtists.map(
        (a: { name: string; match: string | number }) => ({
          name: a.name,
          match: typeof a.match === 'string' ? parseFloat(a.match) : a.match,
        })
      );
    } catch {
      this.logger.debug('Error getting similar artists', { artist });
      return [];
    }
  }
}
