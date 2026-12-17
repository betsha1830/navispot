import { NavidromeApiClient, parseExportMetadata } from '@/lib/navidrome/client';
import { TrackMatch } from '@/types/matching';
import {
  PlaylistExportData,
  PlaylistExportDataV2,
  TrackExportStatus,
  savePlaylistExportData,
} from './track-export-cache';
import { trackKey as getTrackKey } from '@/lib/spotify/track-identity';

export type ExportMode = 'create' | 'append' | 'overwrite' | 'update';

interface PlaylistExportDataLocal {
  spotifyPlaylistId: string;
  spotifySnapshotId: string;
  playlistName: string;
  navidromePlaylistId?: string;
  exportedAt: string;
  trackCount: number;
  tracks: Record<string, TrackExportStatus>;
  statistics: {
    total: number;
    matched: number;
    unmatched: number;
    ambiguous: number;
  };
}

export interface ExportProgress {
  current: number;
  total: number;
  percent: number;
  currentTrack?: string;
  status: 'preparing' | 'exporting' | 'completed' | 'failed';
}

export type ProgressCallback = (progress: ExportProgress) => void | Promise<void>;

export interface ExportError {
  trackName: string;
  artistName: string;
  reason: string;
}

export interface ExportResult {
  success: boolean;
  playlistId?: string;
  playlistName: string;
  mode: ExportMode;
  statistics: {
    total: number;
    exported: number;
    failed: number;
    skipped: number;
  };
  errors: ExportError[];
  duration: number;
}

export interface PlaylistExporterOptions {
  mode?: ExportMode;
  existingPlaylistId?: string;
  skipUnmatched?: boolean;
  isPublic?: boolean;
  onProgress?: ProgressCallback;
  cachedData?: PlaylistExportDataLocal | PlaylistExportData | PlaylistExportDataV2;
  signal?: AbortSignal;
}

export interface PlaylistExporter {
  exportPlaylist(
    playlistName: string,
    matches: TrackMatch[],
    options?: PlaylistExporterOptions
  ): Promise<ExportResult>;
  createPlaylist(name: string, songIds: string[], isPublic?: boolean): Promise<{ id: string; success: boolean }>;
  appendToPlaylist(playlistId: string, songIds: string[]): Promise<{ success: boolean }>;
  overwritePlaylist(playlistId: string, songIds: string[]): Promise<{ success: boolean }>;
}

export class DefaultPlaylistExporter implements PlaylistExporter {
  private navidromeClient: NavidromeApiClient;

  constructor(navidromeClient: NavidromeApiClient) {
    this.navidromeClient = navidromeClient;
  }

  async exportPlaylist(
    playlistName: string,
    matches: TrackMatch[],
    options: PlaylistExporterOptions = {}
  ): Promise<ExportResult> {
    const startTime = Date.now();
    const mode = options.mode ?? 'create';
    const skipUnmatched = options.skipUnmatched ?? false;
    const isPublic = options.isPublic ?? false;
    const onProgress = options.onProgress;
    const { signal } = options;

    const errors: ExportError[] = [];
    let exported = 0;
    const failed = 0;
    let skipped = 0;
    let playlistId: string | undefined;
    let synchronised = false;

    const checkAbort = () => {
      if (signal?.aborted) {
        throw new DOMException('Export was cancelled', 'AbortError');
      }
    };

    const matchedTracks = matches.filter((m) => m.status === 'matched' && m.navidromeSong);
    const unmatchedCount = matches.filter((m) => m.status !== 'matched' || !m.navidromeSong).length;
    const failedMatchCount = matches.filter((m) => m.matchError !== undefined).length;

    skipped = skipUnmatched ? unmatchedCount : 0;

    if (onProgress) {
      checkAbort();
      await onProgress({
        current: 0,
        total: matchedTracks.length,
        percent: 0,
        status: 'preparing',
      });
    }

    const songIds = matchedTracks
      .map((m) => m.navidromeSong!.id)
      .filter((id): id is string => Boolean(id));

    // Update mode still runs with no songs, so entries whose songs have gone
    // missing are removed from the existing playlist.
    if (songIds.length === 0 && mode !== 'update') {
      return {
        success: true,
        playlistName,
        mode,
        statistics: {
          total: matches.length,
          exported: 0,
          failed: 0,
          skipped: matches.length,
        },
        errors: [],
        duration: Date.now() - startTime,
      };
    }

    try {
      checkAbort();

      switch (mode) {
        case 'create': {
          checkAbort();
          const createResult = await this.createPlaylist(playlistName, songIds, isPublic, signal);
          if (!createResult.success || !createResult.id) {
            errors.push({
              trackName: 'N/A',
              artistName: 'N/A',
              reason: `Failed to create playlist`,
            });
            break;
          }
          playlistId = createResult.id;
          exported = songIds.length;
          break;
        }
        case 'append': {
          if (!options.existingPlaylistId) {
            throw new Error('existingPlaylistId is required for append mode');
          }
          checkAbort();
          const result = await this.navidromeClient.updatePlaylist(options.existingPlaylistId, songIds, undefined, signal);
          if (!result.success) {
            errors.push({
              trackName: 'N/A',
              artistName: 'N/A',
              reason: `Failed to append: ${result.error || 'Unknown error'}`,
            });
            break;
          }
          exported = songIds.length;
          playlistId = options.existingPlaylistId;
          break;
        }
        case 'overwrite': {
          if (!options.existingPlaylistId) {
            throw new Error('existingPlaylistId is required for overwrite mode');
          }
          checkAbort();
          const result = await this.navidromeClient.replacePlaylistSongs(options.existingPlaylistId, songIds, signal);
          if (!result.success) {
            errors.push({
              trackName: 'N/A',
              artistName: 'N/A',
              reason: `Failed to overwrite: ${result.error || 'Unknown error'}`,
            });
            break;
          }
          exported = songIds.length;
          playlistId = options.existingPlaylistId;
          break;
        }
        case 'update': {
          if (!options.existingPlaylistId) {
            throw new Error('existingPlaylistId is required for update mode');
          }
          checkAbort();

          const existingTracks = await this.navidromeClient.getPlaylist(options.existingPlaylistId, signal);
          const existingSongIds = existingTracks.tracks.map(t => t.mediaFileId || t.id);
          const existingIdSet = new Set(existingSongIds);

          if (failedMatchCount === 0 && arraysEqual(existingSongIds, songIds)) {
            exported = songIds.length;
            playlistId = options.existingPlaylistId;
            synchronised = true;
            break;
          }

          // Only add songs that aren't already in the playlist
          playlistId = options.existingPlaylistId;
          const newSongIds = songIds.filter(id => !existingIdSet.has(id));
          const songIdSet = new Set(songIds);
          // A track whose match failed may still be in the playlist, so
          // nothing is removed until every track has been matched.
          const removedEntryIndices = failedMatchCount > 0
            ? []
            : existingTracks.tracks
              .map((t, i) => ({ mediaFileId: t.mediaFileId || t.id, index: i }))
              .filter(({ mediaFileId }) => !songIdSet.has(mediaFileId))
              .map(({ index }) => index);

          if (newSongIds.length > 0) {
            const addResult = await this.navidromeClient.updatePlaylist(
              options.existingPlaylistId, newSongIds, undefined, signal
            );
            if (!addResult.success) {
              errors.push({
                trackName: 'N/A',
                artistName: 'N/A',
                reason: `Failed to add new tracks: ${addResult.error || 'Unknown error'}`,
              });
              break;
            }
          }

          if (removedEntryIndices.length > 0) {
            const removeResult = await this.navidromeClient.updatePlaylist(
              options.existingPlaylistId, [], removedEntryIndices, signal
            );
            if (!removeResult.success) {
              errors.push({
                trackName: 'N/A',
                artistName: 'N/A',
                reason: `Failed to remove stale tracks: ${removeResult.error || 'Unknown error'}`,
              });
              break;
            }
          }

          exported = songIds.length;

          if (failedMatchCount > 0) {
            errors.push({
              trackName: 'N/A',
              artistName: 'N/A',
              reason: describeFailedMatches(failedMatchCount),
            });
            break;
          }

          synchronised = true;
          break;
        }
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      errors.push({
        trackName: 'N/A',
        artistName: 'N/A',
        reason: `Failed to ${mode} playlist: ${errorMessage}`,
      });
    }

    // Apply the user's visibility preference. For 'create' this was already set
    // on the new playlist; for 'append'/'overwrite'/'update' we PATCH it onto
    // the existing playlist. Errors here are non-fatal — tracks are exported
    // either way, only the visibility may be left unchanged.
    const hasTrackErrors = errors.length > 0;

    if (playlistId) {
      checkAbort();
      const visibilityResult = await this.navidromeClient.updatePlaylistVisibility(playlistId, isPublic, signal);
      if (!visibilityResult.success) {
        errors.push({
          trackName: 'N/A',
          artistName: 'N/A',
          reason: `Failed to set playlist visibility: ${visibilityResult.error || 'Unknown error'}`,
        });
      }
    }

    if (onProgress) {
      checkAbort();
      await onProgress({
        current: matchedTracks.length,
        total: matchedTracks.length,
        percent: 100,
        status: exported > 0 || skipped > 0 || synchronised ? 'completed' : 'failed',
      });
    }

    const success = !hasTrackErrors && (exported > 0 || synchronised);

    return {
      success,
      playlistId,
      playlistName,
      mode,
      statistics: {
        total: matches.length,
        exported,
        failed,
        skipped,
      },
      errors,
      duration: Date.now() - startTime,
    };
  }

  async createPlaylist(name: string, songIds: string[], isPublic: boolean = false, signal?: AbortSignal): Promise<{ id: string; success: boolean }> {
    const result = await this.navidromeClient.createPlaylist(name, songIds, isPublic, signal);
    return {
      id: result.id,
      success: result.success,
    };
  }

  async appendToPlaylist(playlistId: string, songIds: string[], signal?: AbortSignal): Promise<{ success: boolean }> {
    const result = await this.navidromeClient.updatePlaylist(playlistId, songIds, undefined, signal);
    return {
      success: result.success,
    };
  }

  async overwritePlaylist(playlistId: string, songIds: string[], signal?: AbortSignal): Promise<{ success: boolean }> {
    const result = await this.navidromeClient.replacePlaylistSongs(playlistId, songIds, signal);
    return {
      success: result.success,
    };
  }
}

export function createPlaylistExporter(navidromeClient: NavidromeApiClient): PlaylistExporter {
  return new DefaultPlaylistExporter(navidromeClient);
}

export default createPlaylistExporter;

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const describeFailedMatches = (failedMatchCount: number): string =>
  `Could not match ${failedMatchCount} ${failedMatchCount === 1 ? 'track' : 'tracks'} against Navidrome, so no existing playlist entries were removed`;

/**
 * The Navidrome playlist ID to record in the export cache, or undefined when
 * the export must not be cached. A failed export keeps the previous cache so
 * the next export retries it.
 */
export const getCacheablePlaylistId = (result: ExportResult): string | undefined =>
  result.success ? result.playlistId : undefined;

/**
 * A user-facing message describing why a playlist export failed.
 */
export const describeExportFailure = (result: ExportResult): string => {
  const reasons = result.errors.map((error) => error.reason).join('; ');
  return reasons
    ? `Failed to export "${result.playlistName}": ${reasons}`
    : `Failed to export "${result.playlistName}"`;
};
