import { describe, it, expect, afterEach, vi } from 'vitest';
import { DefaultBatchMatcher } from '@/lib/matching/batch-matcher';
import type { NavidromeApiClient } from '@/lib/navidrome/client';
import type { SpotifyClient } from '@/lib/spotify/client';
import type { SpotifyTrack } from '@/types/spotify';
import type { NavidromeNativeSong } from '@/types/navidrome';
import type { TrackExportStatus } from '@/lib/export/track-export-cache';
import { trackKey } from '@/lib/spotify/track-identity';

const makeTrack = (id: string): SpotifyTrack => ({
  id,
  name: `Song ${id}`,
  uri: `spotify:track:${id}`,
  artists: [{ id: 'artist-1', name: 'Artist' }],
  album: { id: 'album-1', name: 'Album' },
  duration_ms: 200000,
  external_ids: { isrc: `ISRC${id}` },
});

const makeCachedStatus = (
  navidromeSongId: string | undefined,
  status: TrackExportStatus['status'] = 'matched',
): TrackExportStatus => ({
  spotifyTrackId: 'unused',
  navidromeSongId,
  status,
  matchStrategy: status === 'unmatched' ? 'none' : 'isrc',
  matchScore: status === 'unmatched' ? 0 : 1,
  matchedAt: '2026-01-01T00:00:00.000Z',
});

const liveSongFor = (track: SpotifyTrack): NavidromeNativeSong => ({
  id: `live-${track.id}`,
  title: track.name,
  artist: 'Artist',
  artistId: 'artist-1',
  album: 'Album',
  albumId: 'album-1',
  duration: 200,
  isrc: [track.external_ids.isrc ?? ''],
});

interface FakeNavidromeClient {
  getAvailableSongIds: ReturnType<typeof vi.fn>;
  searchByTitle: ReturnType<typeof vi.fn>;
  searchByTitleAndArtist: ReturnType<typeof vi.fn>;
}

const makeNavidromeClient = (
  tracks: SpotifyTrack[],
  getAvailableSongIds: (songIds: string[]) => Promise<Set<string>>,
): FakeNavidromeClient => ({
  getAvailableSongIds: vi.fn(getAvailableSongIds),
  searchByTitle: vi.fn((title: string) =>
    Promise.resolve(tracks.filter((track) => track.name === title).map(liveSongFor))),
  searchByTitleAndArtist: vi.fn(() => Promise.resolve([])),
});

const makeMatcher = (navidromeClient: FakeNavidromeClient): DefaultBatchMatcher =>
  new DefaultBatchMatcher({} as SpotifyClient, navidromeClient as unknown as NavidromeApiClient);

describe('DefaultBatchMatcher.matchTracksDifferential cached id verification', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reuses a cached match whose navidrome song is still available', async () => {
    const track = makeTrack('a');
    const navidromeClient = makeNavidromeClient([track], () => Promise.resolve(new Set(['cached-a'])));

    const result = await makeMatcher(navidromeClient).matchTracksDifferential(
      [track],
      { [trackKey(track)]: makeCachedStatus('cached-a') },
    );

    expect({ songId: result.matches[0].navidromeSong?.id, newTracks: result.newTracks }).toEqual({
      songId: 'cached-a',
      newTracks: [],
    });
  });

  it('re-matches a cached track whose navidrome song is no longer available', async () => {
    const track = makeTrack('a');
    const navidromeClient = makeNavidromeClient([track], () => Promise.resolve(new Set()));

    const result = await makeMatcher(navidromeClient).matchTracksDifferential(
      [track],
      { [trackKey(track)]: makeCachedStatus('dead-a') },
    );

    expect({ songId: result.matches[0].navidromeSong?.id, newTracks: result.newTracks }).toEqual({
      songId: 'live-a',
      newTracks: [track],
    });
  });

  it('counts the cached tracks whose navidrome songs are no longer available', async () => {
    const tracks = [makeTrack('a'), makeTrack('b'), makeTrack('c')];
    const navidromeClient = makeNavidromeClient(tracks, () => Promise.resolve(new Set(['cached-b'])));

    const result = await makeMatcher(navidromeClient).matchTracksDifferential(
      tracks,
      Object.fromEntries(tracks.map((track) => [trackKey(track), makeCachedStatus(`cached-${track.id}`)])),
    );

    expect(result.staleCachedTrackCount).toBe(2);
  });

  it('verifies only the song ids of cached matched and ambiguous tracks', async () => {
    const tracks = [makeTrack('a'), makeTrack('b'), makeTrack('c')];
    const navidromeClient = makeNavidromeClient(tracks, (songIds) => Promise.resolve(new Set(songIds)));

    await makeMatcher(navidromeClient).matchTracksDifferential(tracks, {
      [trackKey(tracks[0])]: makeCachedStatus('cached-a'),
      [trackKey(tracks[1])]: makeCachedStatus('cached-b', 'ambiguous'),
      [trackKey(tracks[2])]: makeCachedStatus(undefined, 'unmatched'),
    });

    expect(navidromeClient.getAvailableSongIds).toHaveBeenCalledWith(['cached-a', 'cached-b'], undefined);
  });

  it('skips verification when no cached track has a song id', async () => {
    const track = makeTrack('a');
    const navidromeClient = makeNavidromeClient([track], () => Promise.resolve(new Set()));

    await makeMatcher(navidromeClient).matchTracksDifferential(
      [track],
      { [trackKey(track)]: makeCachedStatus(undefined, 'unmatched') },
    );

    expect(navidromeClient.getAvailableSongIds).not.toHaveBeenCalled();
  });

  it('falls back to the cached matches when verification fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const track = makeTrack('a');
    const navidromeClient = makeNavidromeClient([track], () => Promise.reject(new Error('HTTP error: 500')));

    const result = await makeMatcher(navidromeClient).matchTracksDifferential(
      [track],
      { [trackKey(track)]: makeCachedStatus('cached-a') },
    );

    expect({ songId: result.matches[0].navidromeSong?.id, staleCachedTrackCount: result.staleCachedTrackCount }).toEqual({
      songId: 'cached-a',
      staleCachedTrackCount: 0,
    });
  });

  it('logs a warning when verification fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const track = makeTrack('a');
    const navidromeClient = makeNavidromeClient([track], () => Promise.reject(new Error('HTTP error: 500')));

    await makeMatcher(navidromeClient).matchTracksDifferential(
      [track],
      { [trackKey(track)]: makeCachedStatus('cached-a') },
    );

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Could not verify cached Navidrome song IDs'), expect.any(Error));
  });

  it('propagates an abort during verification', async () => {
    const track = makeTrack('a');
    const navidromeClient = makeNavidromeClient(
      [track],
      () => Promise.reject(new DOMException('Export was cancelled', 'AbortError')),
    );

    await expect(makeMatcher(navidromeClient).matchTracksDifferential(
      [track],
      { [trackKey(track)]: makeCachedStatus('cached-a') },
    )).rejects.toThrow('Export was cancelled');
  });
});
