import { SpotifyClient } from '@/lib/spotify/client';
import { NavidromeApiClient } from '@/lib/navidrome/client';
import { SpotifyPlaylistTrack, SpotifyTrack, SpotifyPlaylistEntry } from '@/types/spotify';
import { TrackMatch, MatchStrategy } from '@/types/matching';
import { matchTracks, getMatchStatistics, MatchingOrchestratorOptions as OrchestratorOptions, defaultMatchingOptions } from './orchestrator';
import { TrackExportStatus } from '@/lib/export/track-export-cache';
import { trackKey as getTrackKey } from '@/lib/spotify/track-identity';

export interface BatchMatcherProgress {
  current: number;
  total: number;
  currentTrack?: SpotifyTrack;
  currentMatch?: TrackMatch;
  percent: number;
  matched?: number;
  unmatched?: number;
}

export type ProgressCallback = (progress: BatchMatcherProgress) => void | Promise<void>;

export interface BatchMatcherOptions {
  enableISRC?: boolean;
  enableFuzzy?: boolean;
  enableStrict?: boolean;
  fuzzyThreshold?: number;
  maxSearchResults?: number;
  concurrency?: number;
  signal?: AbortSignal;
  /**
   * Track keys whose cached `unmatched` status is ignored by differential matching, so those
   * tracks are matched against Navidrome again (for example songs sent to Lidarr since).
   */
  recheckUnmatchedKeys?: ReadonlySet<string>;
}

export interface BatchMatchResult {
  playlistId: string;
  playlistName: string;
  tracks: SpotifyPlaylistTrack[];
  matches: TrackMatch[];
  statistics: {
    total: number;
    matched: number;
    ambiguous: number;
    unmatched: number;
    byStrategy: Record<MatchStrategy, number>;
  };
  duration: number;
}

export interface DifferentialMatchResult {
  matches: TrackMatch[];
  statistics: BatchMatchResult['statistics'];
  newTracks: SpotifyTrack[];
  cachedMatches: TrackMatch[];
  staleCachedTrackCount: number;
}

const isReusableCachedMatch = (cachedStatus: TrackExportStatus): boolean =>
  cachedStatus.status === 'matched' || cachedStatus.status === 'ambiguous';

export interface BatchMatcher {
  matchPlaylist(
    playlistId: string,
    options?: BatchMatcherOptions,
    onProgress?: ProgressCallback
  ): Promise<BatchMatchResult>;
  matchTracks(
    tracks: SpotifyTrack[],
    options?: BatchMatcherOptions,
    onProgress?: ProgressCallback
  ): Promise<{ matches: TrackMatch[]; statistics: BatchMatchResult['statistics'] }>;
  matchTracksDifferential(
    tracks: SpotifyTrack[],
    cachedTracks: Record<string, TrackExportStatus>,
    options?: BatchMatcherOptions,
    onProgress?: ProgressCallback
  ): Promise<DifferentialMatchResult>;
}

export class DefaultBatchMatcher implements BatchMatcher {
  private spotifyClient: SpotifyClient;
  private navidromeClient: NavidromeApiClient;

  constructor(spotifyClient: SpotifyClient, navidromeClient: NavidromeApiClient) {
    this.spotifyClient = spotifyClient;
    this.navidromeClient = navidromeClient;
  }

  async matchPlaylist(
    playlistId: string,
    options: BatchMatcherOptions = {},
    onProgress?: ProgressCallback
  ): Promise<BatchMatchResult> {
    const startTime = Date.now();
    const { signal, ...matcherOptions } = options;
    
    const tracks = await this.spotifyClient.getAllPlaylistTracks(playlistId, signal);
    const playlistName = 'Playlist';

    const result = await this.matchTracks(
      tracks.map((t: SpotifyPlaylistTrack) => t.track).filter((t): t is SpotifyTrack => t != null),
      { ...matcherOptions, signal },
      onProgress
    );

    const duration = Date.now() - startTime;

    return {
      playlistId,
      playlistName,
      tracks,
      matches: result.matches,
      statistics: result.statistics,
      duration,
    };
  }

  async matchTracks(
    tracks: SpotifyTrack[],
    options: BatchMatcherOptions = {},
    onProgress?: ProgressCallback
  ): Promise<{ matches: TrackMatch[]; statistics: BatchMatchResult['statistics'] }> {
    const { signal, ...matcherOptions } = options;
    
    const orchestratorOptions: Partial<OrchestratorOptions> = {
      enableISRC: matcherOptions.enableISRC ?? defaultMatchingOptions.enableISRC,
      enableFuzzy: matcherOptions.enableFuzzy ?? defaultMatchingOptions.enableFuzzy,
      enableStrict: matcherOptions.enableStrict ?? defaultMatchingOptions.enableStrict,
      fuzzyThreshold: matcherOptions.fuzzyThreshold ?? defaultMatchingOptions.fuzzyThreshold,
      maxSearchResults: matcherOptions.maxSearchResults ?? defaultMatchingOptions.maxSearchResults,
    };

    const matches: TrackMatch[] = [];
    const total = tracks.length;
    const concurrency = matcherOptions.concurrency ?? 1;

    const checkAbort = () => {
      if (signal?.aborted) {
        throw new DOMException('Export was cancelled', 'AbortError');
      }
    };

    if (concurrency <= 1) {
      for (let i = 0; i < tracks.length; i++) {
        checkAbort();
        const track = tracks[i];
        const match = await matchTracks(this.navidromeClient, [track], orchestratorOptions, signal);
        matches.push(match[0]);

        // Calculate partial statistics
        let matched = 0;
        let unmatched = 0;
        for (const m of matches) {
          if (m.status === 'matched' || m.status === 'ambiguous') {
            matched++;
          } else {
            unmatched++;
          }
        }

        if (onProgress) {
          await onProgress({
            current: i + 1,
            total,
            currentTrack: track,
            currentMatch: match[0],
            percent: Math.round(((i + 1) / total) * 100),
            matched,
            unmatched,
          });
        }
      }
    } else {
      const chunks: SpotifyTrack[][] = [];
      for (let i = 0; i < tracks.length; i += concurrency) {
        chunks.push(tracks.slice(i, i + concurrency));
      }

      let processed = 0;
      for (const chunk of chunks) {
        checkAbort();
        const chunkResults = await Promise.all(
          chunk.map(async (track) => {
            const result = await matchTracks(this.navidromeClient, [track], orchestratorOptions, signal);
            return result[0];
          })
        );
        matches.push(...chunkResults);
        processed += chunk.length;

        // Calculate partial statistics
        let matched = 0;
        let unmatched = 0;
        for (const m of matches) {
          if (m.status === 'matched' || m.status === 'ambiguous') {
            matched++;
          } else {
            unmatched++;
          }
        }

        if (onProgress) {
          await onProgress({
            current: processed,
            total,
            currentMatch: chunkResults[chunkResults.length - 1],
            percent: Math.round((processed / total) * 100),
            matched,
            unmatched,
          });
        }
      }
    }

    const statistics = getMatchStatistics(matches) as BatchMatchResult['statistics'];
    
    return { matches, statistics };
  }

  async matchTracksDifferential(
    tracks: SpotifyTrack[],
    cachedTracks: Record<string, TrackExportStatus>,
    options: BatchMatcherOptions = {},
    onProgress?: ProgressCallback
  ): Promise<DifferentialMatchResult> {
    const { signal, recheckUnmatchedKeys, ...matcherOptions } = options;
    
    const orchestratorOptions: Partial<OrchestratorOptions> = {
      enableISRC: matcherOptions.enableISRC ?? defaultMatchingOptions.enableISRC,
      enableFuzzy: matcherOptions.enableFuzzy ?? defaultMatchingOptions.enableFuzzy,
      enableStrict: matcherOptions.enableStrict ?? defaultMatchingOptions.enableStrict,
      fuzzyThreshold: matcherOptions.fuzzyThreshold ?? defaultMatchingOptions.fuzzyThreshold,
      maxSearchResults: matcherOptions.maxSearchResults ?? defaultMatchingOptions.maxSearchResults,
    };

    const usableCachedStatus = (trackKey: string): TrackExportStatus | undefined => {
      const cachedStatus = cachedTracks[trackKey];
      return cachedStatus?.status === 'unmatched' && recheckUnmatchedKeys?.has(trackKey) ? undefined : cachedStatus;
    };

    const tracksToMatch: SpotifyTrack[] = [];
    const tracksFromCache: Array<{ track: SpotifyTrack; cachedStatus: TrackExportStatus }> = [];

    const unavailableSongIds = await this.findUnavailableSongIds(
      tracks.flatMap((track) => {
        const cachedStatus = cachedTracks[getTrackKey(track)];
        return cachedStatus?.navidromeSongId && isReusableCachedMatch(cachedStatus) ? [cachedStatus.navidromeSongId] : [];
      }),
      signal,
    );
    let staleCachedTrackCount = 0;

    tracks.forEach(track => {
      const tk = getTrackKey(track);
      const cachedStatus = usableCachedStatus(tk);
      const isStale = !!cachedStatus?.navidromeSongId
        && isReusableCachedMatch(cachedStatus)
        && unavailableSongIds.has(cachedStatus.navidromeSongId);
      if (isStale) {
        staleCachedTrackCount++;
      }
      if (cachedStatus && !isStale) {
        tracksFromCache.push({ track, cachedStatus });
      } else {
        tracksToMatch.push(track);
      }
    });

    const concurrency = matcherOptions.concurrency ?? 1;
    const newMatches: TrackMatch[] = [];

    const checkAbort = () => {
      if (signal?.aborted) {
        throw new DOMException('Export was cancelled', 'AbortError');
      }
    };

    if (tracksToMatch.length > 0) {
      if (concurrency <= 1) {
        for (let i = 0; i < tracksToMatch.length; i++) {
          checkAbort();
          const track = tracksToMatch[i];
          const match = await matchTracks(this.navidromeClient, [track], orchestratorOptions, signal);
          newMatches.push(match[0]);
        }
      } else {
        const chunks: SpotifyTrack[][] = [];
        for (let i = 0; i < tracksToMatch.length; i += concurrency) {
          chunks.push(tracksToMatch.slice(i, i + concurrency));
        }

        for (const chunk of chunks) {
          checkAbort();
          const chunkResults = await Promise.all(
            chunk.map(async (track) => {
              const result = await matchTracks(this.navidromeClient, [track], orchestratorOptions, signal);
              return result[0];
            })
          );
          newMatches.push(...chunkResults);
        }
      }
    }

    const cachedMatches: TrackMatch[] = tracksFromCache.map(({ track, cachedStatus }) => {
      const tk = getTrackKey(track);
      if (cachedStatus.status === 'matched' || cachedStatus.status === 'ambiguous') {
        const navidromeSong = cachedStatus.navidromeSongId ? {
          id: cachedStatus.navidromeSongId,
          title: track.name,
          artist: track.artists?.[0]?.name || 'Unknown',
          album: track.album?.name || 'Unknown',
          duration: track.duration_ms,
          isrc: track.external_ids?.isrc ? [track.external_ids.isrc] : undefined,
        } : undefined;

        return {
          spotifyTrack: track,
          navidromeSong,
          matchScore: cachedStatus.matchScore,
          matchStrategy: cachedStatus.matchStrategy as MatchStrategy,
          status: cachedStatus.status,
          candidates: undefined,
          trackKey: tk,
        };
      } else {
        return {
          spotifyTrack: track,
          navidromeSong: undefined,
          matchScore: 0,
          matchStrategy: 'none' as MatchStrategy,
          status: cachedStatus.status,
          candidates: undefined,
          trackKey: tk,
        };
      }
    });

    const allMatches: TrackMatch[] = [];
    const trackMap = new Map<string, TrackMatch>();

    tracks.forEach(track => {
      const tk = getTrackKey(track);
      const cachedStatus = usableCachedStatus(tk);
      if (cachedStatus) {
        const cachedMatch = cachedMatches.find(m => m.trackKey === tk);
        if (cachedMatch) {
          trackMap.set(tk, cachedMatch);
        }
      }
    });

    newMatches.forEach(match => {
      trackMap.set(match.trackKey, match);
    });

    tracks.forEach(track => {
      const tk = getTrackKey(track);
      const match = trackMap.get(tk);
      if (match) {
        allMatches.push(match);
      }
    });

    const statistics = getMatchStatistics(allMatches) as BatchMatchResult['statistics'];

    if (onProgress) {
      await onProgress({
        current: tracks.length,
        total: tracks.length,
        percent: 100,
        matched: statistics.matched,
        unmatched: statistics.unmatched + statistics.ambiguous,
      });
    }

    return {
      matches: allMatches,
      statistics,
      newTracks: tracksToMatch,
      cachedMatches,
      staleCachedTrackCount,
    };
  }

  /**
   * Finds which of the given cached Navidrome song IDs no longer exist or are
   * flagged as missing. If the check itself fails, every ID is assumed to be
   * available so the export carries on with the cached matches.
   */
  private async findUnavailableSongIds(songIds: string[], signal?: AbortSignal): Promise<Set<string>> {
    if (songIds.length === 0) {
      return new Set();
    }

    try {
      const availableSongIds = await this.navidromeClient.getAvailableSongIds(songIds, signal);
      return new Set(songIds.filter((songId) => !availableSongIds.has(songId)));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      console.warn('Could not verify cached Navidrome song IDs; reusing cached matches.', error);
      return new Set();
    }
  }
}

export function createBatchMatcher(
  spotifyClient: SpotifyClient,
  navidromeClient: NavidromeApiClient
): BatchMatcher {
  return new DefaultBatchMatcher(spotifyClient, navidromeClient);
}
