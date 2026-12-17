import { describe, it, expect } from 'vitest';
import {
  buildTrackExportCache,
  isPlaylistStillUpToDate,
  type TrackExportStatus,
} from '@/lib/export/track-export-cache';
import type { TrackMatch } from '@/types/matching';
import type { SpotifyTrack } from '@/types/spotify';
import { trackKey } from '@/lib/spotify/track-identity';

const matchedAt = '2026-12-17T10:00:00.000Z';

const makeTrack = (id: string): SpotifyTrack => ({
  id,
  name: `Song ${id}`,
  uri: `spotify:track:${id}`,
  artists: [{ id: 'artist-1', name: 'Artist' }],
  album: { id: 'album-1', name: 'Album' },
  duration_ms: 200000,
  external_ids: {},
});

const makeMatch = (id: string, overrides: Partial<TrackMatch> = {}): TrackMatch => ({
  spotifyTrack: makeTrack(id),
  navidromeSong: { id: `song-${id}`, title: `Song ${id}`, artist: 'Artist', album: 'Album', duration: 200 },
  matchScore: 1,
  matchStrategy: 'isrc',
  status: 'matched',
  trackKey: trackKey(makeTrack(id)),
  ...overrides,
});

const makeFailedMatch = (id: string): TrackMatch => makeMatch(id, {
  navidromeSong: undefined,
  matchScore: 0,
  matchStrategy: 'none',
  status: 'unmatched',
  matchError: 'HTTP error: 503 Service Unavailable',
});

const makeCachedStatus = (id: string): TrackExportStatus => ({
  spotifyTrackId: id,
  navidromeSongId: `cached-${id}`,
  status: 'matched',
  matchStrategy: 'fuzzy',
  matchScore: 0.9,
  matchedAt: '2026-01-01T00:00:00.000Z',
});

describe('buildTrackExportCache', () => {
  it('leaves tracks whose matching failed out of the cached tracks', () => {
    const contents = buildTrackExportCache([makeMatch('a'), makeFailedMatch('b')], undefined, [], matchedAt);

    expect(Object.keys(contents.tracks)).toEqual([trackKey(makeTrack('a'))]);
  });

  it('counts tracks whose matching failed as unmatched', () => {
    const contents = buildTrackExportCache([makeMatch('a'), makeFailedMatch('b')], undefined, [], matchedAt);

    expect(contents.statistics).toEqual({ total: 2, matched: 1, unmatched: 1, ambiguous: 0 });
  });

  it('reports failed matches so the export is retried', () => {
    const contents = buildTrackExportCache([makeFailedMatch('a')], undefined, [], matchedAt);

    expect(contents.hasFailedMatches).toBe(true);
  });

  it('caches a confirmed no-match as unmatched', () => {
    const contents = buildTrackExportCache(
      [makeMatch('a', { navidromeSong: undefined, status: 'unmatched', matchStrategy: 'none', matchScore: 0 })],
      undefined,
      [],
      matchedAt,
    );

    expect({ status: contents.tracks[trackKey(makeTrack('a'))]?.status, hasFailedMatches: contents.hasFailedMatches }).toEqual({
      status: 'unmatched',
      hasFailedMatches: false,
    });
  });

  it('keeps the cached status of a track that was not re-matched', () => {
    const cachedStatus = makeCachedStatus('a');

    const contents = buildTrackExportCache(
      [makeMatch('a')],
      { [trackKey(makeTrack('a'))]: cachedStatus },
      [],
      matchedAt,
    );

    expect(contents.tracks[trackKey(makeTrack('a'))]).toBe(cachedStatus);
  });

  it('records the fresh match of a track that was re-matched', () => {
    const contents = buildTrackExportCache(
      [makeMatch('a')],
      { [trackKey(makeTrack('a'))]: makeCachedStatus('a') },
      [makeTrack('a')],
      matchedAt,
    );

    expect(contents.tracks[trackKey(makeTrack('a'))]).toEqual({
      spotifyTrackId: 'a',
      navidromeSongId: 'song-a',
      status: 'matched',
      matchStrategy: 'isrc',
      matchScore: 1,
      matchedAt,
    });
  });
});

describe('isPlaylistStillUpToDate', () => {
  it('keeps an unchanged playlist up to date when no cached songs are stale', () => {
    expect(isPlaylistStillUpToDate(true, 0)).toBe(true);
  });

  it('marks an unchanged playlist as needing an update when cached songs are stale', () => {
    expect(isPlaylistStillUpToDate(true, 2)).toBe(false);
  });

  it('keeps a changed playlist as needing an update when no cached songs are stale', () => {
    expect(isPlaylistStillUpToDate(false, 0)).toBe(false);
  });
});
