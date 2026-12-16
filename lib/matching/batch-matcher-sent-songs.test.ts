import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpotifyClient } from '@/lib/spotify/client'
import type { NavidromeApiClient } from '@/lib/navidrome/client'
import type { TrackExportStatus } from '@/lib/export/track-export-cache'
import type { SpotifyTrack } from '@/types/spotify'
import type { MatchStatus, TrackMatch } from '@/types/matching'
import { trackKey } from '@/lib/spotify/track-identity'
import { createBatchMatcher } from './batch-matcher'

const orchestrator = vi.hoisted(() => ({ matchTracks: vi.fn() }))

vi.mock('./orchestrator', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./orchestrator')>()),
  matchTracks: orchestrator.matchTracks,
}))

const buildTrack = (id: string): SpotifyTrack => ({
  id,
  name: `Title ${id}`,
  uri: `spotify:track:${id}`,
  artists: [{ id: `artist-${id}`, name: `Artist ${id}` }],
  album: { id: `album-${id}`, name: `Album ${id}` },
  duration_ms: 180000,
  external_ids: {},
})

const cachedStatus = (track: SpotifyTrack, status: MatchStatus): TrackExportStatus => ({
  spotifyTrackId: track.id ?? '',
  ...(status === 'unmatched' ? {} : { navidromeSongId: `navidrome-${track.id}` }),
  status,
  matchStrategy: status === 'unmatched' ? 'none' : 'isrc',
  matchScore: status === 'unmatched' ? 0 : 1,
  matchedAt: '2026-12-01T00:00:00.000Z',
})

const freshMatch = (track: SpotifyTrack, status: MatchStatus): TrackMatch => ({
  spotifyTrack: track,
  ...(status === 'unmatched' ? {} : { navidromeSong: { id: `navidrome-${track.id}`, title: track.name, artist: '', album: '', duration: 180 } }),
  matchScore: status === 'unmatched' ? 0 : 1,
  matchStrategy: status === 'unmatched' ? 'none' : 'isrc',
  status,
  trackKey: trackKey(track),
})

const matchedTrackIds = (): (string | null)[] =>
  orchestrator.matchTracks.mock.calls.flatMap((call) => (call[1] as SpotifyTrack[]).map((track) => track.id))

const navidromeClient = {
  getAvailableSongIds: (songIds: string[]): Promise<Set<string>> => Promise.resolve(new Set(songIds)),
} as unknown as NavidromeApiClient

const matcher = createBatchMatcher({} as SpotifyClient, navidromeClient)

const sent = buildTrack('sent')
const notSent = buildTrack('not-sent')
const matchedBefore = buildTrack('matched-before')

const cache: Record<string, TrackExportStatus> = {
  [trackKey(sent)]: cachedStatus(sent, 'unmatched'),
  [trackKey(notSent)]: cachedStatus(notSent, 'unmatched'),
  [trackKey(matchedBefore)]: cachedStatus(matchedBefore, 'matched'),
}

const matchAll = (status: MatchStatus): void => {
  orchestrator.matchTracks.mockImplementation(async (_client: unknown, tracks: SpotifyTrack[]) =>
    tracks.map((track) => freshMatch(track, status)),
  )
}

beforeEach(() => {
  orchestrator.matchTracks.mockReset()
  matchAll('matched')
})

describe('DefaultBatchMatcher.matchTracksDifferential', () => {
  it('matches a cached unmatched track again when its key is to be rechecked', async () => {
    await matcher.matchTracksDifferential([sent, notSent, matchedBefore], cache, {
      recheckUnmatchedKeys: new Set([trackKey(sent)]),
    })

    expect(matchedTrackIds()).toEqual(['sent'])
  })

  it('returns the rechecked track as a new track', async () => {
    const result = await matcher.matchTracksDifferential([sent, notSent], cache, {
      recheckUnmatchedKeys: new Set([trackKey(sent)]),
    })

    expect(result.newTracks).toEqual([sent])
  })

  it('reports the fresh match of a rechecked track', async () => {
    const result = await matcher.matchTracksDifferential([sent, notSent], cache, {
      recheckUnmatchedKeys: new Set([trackKey(sent)]),
    })

    expect(result.matches.map((match) => [match.spotifyTrack.id, match.status])).toEqual([
      ['sent', 'matched'],
      ['not-sent', 'unmatched'],
    ])
  })

  it('keeps reporting a rechecked track as unmatched when Navidrome still lacks it', async () => {
    matchAll('unmatched')

    const result = await matcher.matchTracksDifferential([sent], cache, {
      recheckUnmatchedKeys: new Set([trackKey(sent)]),
    })

    expect(result.matches.map((match) => match.status)).toEqual(['unmatched'])
  })

  it('uses the cache for a matched track even when its key is to be rechecked', async () => {
    await matcher.matchTracksDifferential([matchedBefore], cache, {
      recheckUnmatchedKeys: new Set([trackKey(matchedBefore)]),
    })

    expect(orchestrator.matchTracks).not.toHaveBeenCalled()
  })

  it('uses the cache for every cached track when nothing is to be rechecked', async () => {
    await matcher.matchTracksDifferential([sent, notSent, matchedBefore], cache)

    expect(orchestrator.matchTracks).not.toHaveBeenCalled()
  })
})
