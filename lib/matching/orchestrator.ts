import { SpotifyTrack } from '@/types/spotify';
import { NavidromeSong, NavidromeNativeSong } from '@/types/navidrome';
import { TrackMatch, MatchStrategy, MatchStatus } from '@/types/matching';
import { NavidromeApiClient } from '@/lib/navidrome/client';
import { matchByStrict } from './strict-matcher';
import { findBestMatch, normalizeTitle, normalizeArtistName } from './fuzzy';
import { trackKey as getTrackKey } from '@/lib/spotify/track-identity';

export interface MatchingOrchestratorOptions {
  enableISRC: boolean;
  enableFuzzy: boolean;
  enableStrict: boolean;
  fuzzyThreshold: number;
  maxSearchResults: number;
}

export const defaultMatchingOptions: MatchingOrchestratorOptions = {
  enableISRC: true,
  enableFuzzy: true,
  enableStrict: true,
  fuzzyThreshold: 0.8,
  maxSearchResults: 500,
};

export interface MatchingStrategyResult {
  strategy: MatchStrategy;
  matched: boolean;
  ambiguous: boolean;
  navidromeSong?: NavidromeSong;
  candidates?: NavidromeSong[];
  score: number;
}

export interface OrchestratedMatchResult {
  spotifyTrack: SpotifyTrack;
  strategyResults: MatchingStrategyResult[];
  finalMatch: MatchingStrategyResult;
  overallStatus: MatchStatus;
}

export function convertNativeSongToNavidromeSong(nativeSong: NavidromeNativeSong): NavidromeSong {
  return {
    id: nativeSong.id,
    title: nativeSong.title,
    artist: nativeSong.artist,
    album: nativeSong.album,
    duration: nativeSong.duration,
    isrc: nativeSong.tags?.isrc || nativeSong.isrc,
  };
}

export async function matchTrack(
  client: NavidromeApiClient,
  spotifyTrack: SpotifyTrack,
  options: Partial<MatchingOrchestratorOptions> = {},
  signal?: AbortSignal
): Promise<TrackMatch> {
  if (!spotifyTrack || !spotifyTrack.name) {
    const tk = spotifyTrack ? getTrackKey(spotifyTrack) : 'unknown';
    console.warn("Invalid Spotify track encountered:", {
      track: spotifyTrack,
      hasName: spotifyTrack?.name ? true : false,
      id: spotifyTrack?.id,
      artists: spotifyTrack?.artists,
    });
    return {
      spotifyTrack: spotifyTrack || ({} as SpotifyTrack),
      navidromeSong: undefined,
      matchStrategy: "none",
      matchScore: 0,
      status: "unmatched",
      trackKey: tk,
    };
  }

  const trackTk = getTrackKey(spotifyTrack);

  const opts: MatchingOrchestratorOptions = { ...defaultMatchingOptions, ...options };
  const strategyResults: MatchingStrategyResult[] = [];

  const trackTitle = spotifyTrack.name;

  let candidates: NavidromeSong[] = [];
  let nativeCandidates: NavidromeNativeSong[] = [];

  nativeCandidates = await client.searchByTitle(trackTitle, opts.maxSearchResults, signal);

  if (nativeCandidates.length > 50 && spotifyTrack.artists?.length > 0) {
    const narrowed = await client.searchByTitleAndArtist(
      trackTitle,
      spotifyTrack.artists[0].name,
      opts.maxSearchResults,
      signal,
    );
    if (narrowed.length > 0) {
      nativeCandidates = narrowed;
    }
  }

  candidates = nativeCandidates.map(convertNativeSongToNavidromeSong);

  const spotifyDurationSec = spotifyTrack.duration_ms / 1000;

  if (opts.enableISRC && spotifyTrack.external_ids?.isrc) {
    const isrc = spotifyTrack.external_ids.isrc;
    const isrcMatch = candidates.find((song) => song.isrc?.includes(isrc));

    if (isrcMatch) {
      return {
        spotifyTrack,
        navidromeSong: isrcMatch,
        matchStrategy: 'isrc',
        matchScore: 1,
        status: 'matched',
        trackKey: trackTk,
      };
    }

    const normalizedSpotifyTitle = normalizeTitle(spotifyTrack.name);
    const normalizedSpotifyArtists = spotifyTrack.artists.map((a) =>
      normalizeArtistName(a.name)
    );

    const variantMatches = candidates.filter((song) => {
      if (normalizeTitle(song.title) !== normalizedSpotifyTitle) return false;

      const songArtist = normalizeArtistName(song.artist);
      const artistOverlaps = normalizedSpotifyArtists.some(
        (a) => a === songArtist || songArtist.includes(a) || a.includes(songArtist)
      );
      if (!artistOverlaps) return false;

      return Math.abs(song.duration - spotifyDurationSec) < 2;
    });

    if (variantMatches.length >= 1) {
      const allSameSong = variantMatches.every(
        (m) => m.title === variantMatches[0].title && m.artist === variantMatches[0].artist
      );

      if (variantMatches.length === 1 || allSameSong) {
        return {
          spotifyTrack,
          navidromeSong: variantMatches[0],
          matchStrategy: 'isrc',
          matchScore: 1,
          status: 'matched',
          trackKey: trackTk,
        };
      }
    }
  }

  if (opts.enableFuzzy) {
    const fuzzyResult = findBestMatch(spotifyTrack, candidates, opts.fuzzyThreshold);
    const matchResult: MatchingStrategyResult = {
      strategy: 'fuzzy',
      matched: fuzzyResult.bestMatch !== undefined,
      ambiguous: fuzzyResult.hasAmbiguous,
      navidromeSong: fuzzyResult.bestMatch?.song,
      candidates: fuzzyResult.matches.map((m) => m.song),
      score: fuzzyResult.bestMatch?.score ?? 0,
    };
    strategyResults.push(matchResult);

    if (fuzzyResult.bestMatch && !fuzzyResult.hasAmbiguous) {
      return {
        spotifyTrack,
        navidromeSong: fuzzyResult.bestMatch.song,
        matchStrategy: 'fuzzy',
        matchScore: fuzzyResult.bestMatch.score,
        status: 'matched',
        candidates: fuzzyResult.matches.map((m) => m.song),
        trackKey: trackTk,
      };
    }
  }

  let strictMatchError: string | undefined;

  if (opts.enableStrict) {
    const strictResult = await matchByStrict(client, spotifyTrack, undefined, signal);
    strictMatchError = strictResult.matchError;
    strategyResults.push({
      strategy: 'strict',
      matched: strictResult.status === 'matched',
      ambiguous: false,
      navidromeSong: strictResult.navidromeSong,
      score: strictResult.matchScore,
    });

    if (strictResult.status === 'matched') {
      return {
        spotifyTrack,
        navidromeSong: strictResult.navidromeSong,
        matchStrategy: 'strict',
        matchScore: 1,
        status: 'matched',
        trackKey: trackTk,
      };
    }
  }

  const hasAmbiguous = strategyResults.some((r) => r.ambiguous);
  const bestResult = strategyResults.reduce(
    (best, current) => (current.score > best.score ? current : best),
    { score: -1 } as MatchingStrategyResult
  );

  return {
    spotifyTrack,
    navidromeSong: bestResult.navidromeSong,
    matchStrategy: bestResult.strategy,
    matchScore: bestResult.score > 0 ? bestResult.score : 0,
    status: hasAmbiguous ? 'ambiguous' : 'unmatched',
    candidates: bestResult.candidates,
    trackKey: trackTk,
    ...(strictMatchError && { matchError: strictMatchError }),
  };
}

/**
 * A readable reason for a matching failure, recorded on the track's match.
 */
export const describeMatchError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export async function matchTracks(
  client: NavidromeApiClient,
  spotifyTracks: SpotifyTrack[],
  options: Partial<MatchingOrchestratorOptions> = {},
  signal?: AbortSignal
): Promise<TrackMatch[]> {
  const results: TrackMatch[] = [];

  for (const track of spotifyTracks) {
    if (signal?.aborted) {
      throw new DOMException('Export was cancelled', 'AbortError');
    }

    try {
      const match = await matchTrack(client, track, options, signal);
      results.push(match);
    } catch (error) {
      console.error("Error matching track:", {
        track,
        error: error instanceof Error ? error.message : String(error),
      });
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      results.push({
        spotifyTrack: track,
        navidromeSong: undefined,
        matchStrategy: "none",
        matchScore: 0,
        status: "unmatched",
        trackKey: getTrackKey(track),
        matchError: describeMatchError(error),
      });
    }
  }

  return results;
}

export function getMatchStatistics(matches: TrackMatch[]): {
  total: number;
  matched: number;
  ambiguous: number;
  unmatched: number;
  byStrategy: Record<MatchStrategy, number>;
} {
  const stats = {
    total: matches.length,
    matched: 0,
    ambiguous: 0,
    unmatched: 0,
    byStrategy: {
      isrc: 0,
      fuzzy: 0,
      strict: 0,
      none: 0,
    } as Record<MatchStrategy, number>,
  };

  for (const match of matches) {
    if (match.status === 'matched') {
      stats.matched++;
      stats.byStrategy[match.matchStrategy]++;
    } else if (match.status === 'ambiguous') {
      stats.ambiguous++;
    } else {
      stats.unmatched++;
    }
  }

  return stats;
}

export function getAmbiguousMatches(matches: TrackMatch[]): TrackMatch[] {
  return matches.filter((m) => m.status === 'ambiguous');
}

export function getUnmatchedTracks(matches: TrackMatch[]): SpotifyTrack[] {
  return matches
    .filter((m) => m.status === 'unmatched' || m.status === 'ambiguous')
    .map((m) => m.spotifyTrack);
}

export function getMatchedTracks(matches: TrackMatch[]): Array<{
  spotifyTrack: SpotifyTrack;
  navidromeSong: NavidromeSong;
  strategy: MatchStrategy;
}> {
  return matches
    .filter((m) => m.status === 'matched' && m.navidromeSong)
    .map((m) => ({
      spotifyTrack: m.spotifyTrack,
      navidromeSong: m.navidromeSong!,
      strategy: m.matchStrategy,
    }));
}