import { describe, it, expect, vi } from 'vitest';
import {
  DefaultPlaylistExporter,
  describeExportFailure,
  getCacheablePlaylistId,
  type ExportResult,
} from '@/lib/export/playlist-exporter';
import type { NavidromeApiClient } from '@/lib/navidrome/client';
import type { TrackMatch } from '@/types/matching';
import type { SpotifyTrack } from '@/types/spotify';

const makeTrack = (id: string): SpotifyTrack => ({
  id,
  name: `Song ${id}`,
  uri: `spotify:track:${id}`,
  artists: [{ id: 'artist-1', name: 'Artist' }],
  album: { id: 'album-1', name: 'Album' },
  duration_ms: 200000,
  external_ids: {},
});

const makeUnmatched = (id: string): TrackMatch => ({
  spotifyTrack: makeTrack(id),
  matchScore: 0,
  matchStrategy: 'none',
  status: 'unmatched',
  trackKey: id,
});

const makeClient = (existingSongIds: string[]) => ({
  getPlaylist: vi.fn().mockResolvedValue({
    playlist: { id: 'playlist-1' },
    tracks: existingSongIds.map((id) => ({ id, mediaFileId: id })),
  }),
  updatePlaylist: vi.fn().mockResolvedValue({ success: true }),
  updatePlaylistVisibility: vi.fn().mockResolvedValue({ success: true }),
  createPlaylist: vi.fn().mockResolvedValue({ id: 'new-playlist', success: true }),
});

const makeExporter = (client: ReturnType<typeof makeClient>): DefaultPlaylistExporter =>
  new DefaultPlaylistExporter(client as unknown as NavidromeApiClient);

const makeResult = (overrides: Partial<ExportResult>): ExportResult => ({
  success: true,
  playlistId: 'playlist-1',
  playlistName: 'Road Trip',
  mode: 'update',
  statistics: { total: 1, exported: 1, failed: 0, skipped: 0 },
  errors: [],
  duration: 0,
  ...overrides,
});

describe('DefaultPlaylistExporter with no matched tracks', () => {
  it('removes every existing entry in update mode', async () => {
    const client = makeClient(['gone-1', 'gone-2']);

    await makeExporter(client).exportPlaylist('Road Trip', [makeUnmatched('a')], {
      mode: 'update',
      existingPlaylistId: 'playlist-1',
    });

    expect(client.updatePlaylist).toHaveBeenCalledWith('playlist-1', [], [0, 1], undefined);
  });

  it('returns a successful result with the existing playlist id in update mode', async () => {
    const client = makeClient(['gone-1']);

    const result = await makeExporter(client).exportPlaylist('Road Trip', [makeUnmatched('a')], {
      mode: 'update',
      existingPlaylistId: 'playlist-1',
    });

    expect(result).toMatchObject({ success: true, playlistId: 'playlist-1' });
  });

  it('reports a failure without a cacheable id when removing entries fails in update mode', async () => {
    const client = makeClient(['gone-1']);
    client.updatePlaylist.mockResolvedValue({ success: false, error: 'Server error' });

    const result = await makeExporter(client).exportPlaylist('Road Trip', [makeUnmatched('a')], {
      mode: 'update',
      existingPlaylistId: 'playlist-1',
    });

    expect({ success: result.success, cacheableId: getCacheablePlaylistId(result) }).toEqual({
      success: false,
      cacheableId: undefined,
    });
  });

  it('returns early in create mode without creating a playlist', async () => {
    const client = makeClient([]);

    const result = await makeExporter(client).exportPlaylist('Road Trip', [makeUnmatched('a')], {
      mode: 'create',
    });

    expect(client.createPlaylist).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.playlistId).toBeUndefined();
  });
});

describe('DefaultPlaylistExporter visibility failures', () => {
  it('keeps an otherwise successful update cacheable when only the visibility change fails', async () => {
    const client = makeClient(['gone-1']);
    client.updatePlaylistVisibility.mockResolvedValue({ success: false, error: 'Forbidden' });

    const result = await makeExporter(client).exportPlaylist('Road Trip', [makeUnmatched('a')], {
      mode: 'update',
      existingPlaylistId: 'playlist-1',
    });

    expect({ cacheableId: getCacheablePlaylistId(result), reasons: result.errors.map(({ reason }) => reason) }).toEqual({
      cacheableId: 'playlist-1',
      reasons: ['Failed to set playlist visibility: Forbidden'],
    });
  });
});

describe('getCacheablePlaylistId', () => {
  it('returns the playlist id for a successful export', () => {
    expect(getCacheablePlaylistId(makeResult({ success: true }))).toBe('playlist-1');
  });

  it('withholds the playlist id for a failed export that still has one', () => {
    expect(getCacheablePlaylistId(makeResult({ success: false }))).toBeUndefined();
  });
});

describe('describeExportFailure', () => {
  it('names the playlist and every failure reason', () => {
    const result = makeResult({
      success: false,
      errors: [
        { trackName: 'N/A', artistName: 'N/A', reason: 'Failed to add new tracks: Server error' },
        { trackName: 'N/A', artistName: 'N/A', reason: 'Failed to remove stale tracks: Timeout' },
      ],
    });

    expect(describeExportFailure(result)).toBe(
      'Failed to export "Road Trip": Failed to add new tracks: Server error; Failed to remove stale tracks: Timeout',
    );
  });

  it('names the playlist when no reason was recorded', () => {
    expect(describeExportFailure(makeResult({ success: false }))).toBe('Failed to export "Road Trip"');
  });
});
