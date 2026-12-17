import { describe, it, expect, vi, afterEach } from 'vitest';
import { matchTracks } from '@/lib/matching/orchestrator';
import type { NavidromeApiClient } from '@/lib/navidrome/client';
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

const makeClient = (searchByTitle: () => Promise<unknown[]>): NavidromeApiClient => ({
  searchByTitle: vi.fn(searchByTitle),
  searchByTitleAndArtist: vi.fn().mockResolvedValue([]),
}) as unknown as NavidromeApiClient;

describe('matchTracks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('flags a track as a failed match when the Navidrome search throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const client = makeClient(() => Promise.reject(new Error('HTTP error: 503 Service Unavailable')));

    const [match] = await matchTracks(client, [makeTrack('a')]);

    expect(match).toMatchObject({ status: 'unmatched', matchError: 'HTTP error: 503 Service Unavailable' });
  });

  it('flags a track as a failed match when only the strict search throws', async () => {
    const searchByTitle = vi.fn<() => Promise<unknown[]>>()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('HTTP error: 503 Service Unavailable'));
    const client = makeClient(searchByTitle);

    const [match] = await matchTracks(client, [makeTrack('a')]);

    expect(match).toMatchObject({ status: 'unmatched', matchError: 'HTTP error: 503 Service Unavailable' });
  });

  it('leaves a confirmed no-match without a match error', async () => {
    const client = makeClient(() => Promise.resolve([]));

    const [match] = await matchTracks(client, [makeTrack('a')]);

    expect(match.status).toBe('unmatched');
    expect(match.matchError).toBeUndefined();
  });

  it('rethrows a cancellation instead of recording a failed match', async () => {
    const client = makeClient(() => Promise.reject(new DOMException('Export was cancelled', 'AbortError')));

    await expect(matchTracks(client, [makeTrack('a')])).rejects.toThrow('Export was cancelled');
  });
});
