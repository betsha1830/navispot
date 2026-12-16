import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LidarrRequestDialog } from './LidarrRequestDialog'
import { songIdentity } from '@/lib/dashboard/song-identity'
import { loadSentSongKeys } from '@/lib/lidarr/sent-songs'
import { saveLidarrSettings } from '@/lib/settings/lidarr-settings'
import { createBatchMatcher } from '@/lib/matching/batch-matcher'
import { trackKey } from '@/lib/spotify/track-identity'
import type { Song } from '@/components/Dashboard/SongsPanel'
import type { TrackExportStatus } from '@/lib/export/track-export-cache'
import type { SpotifyClient } from '@/lib/spotify/client'
import type { NavidromeApiClient } from '@/lib/navidrome/client'
import type { RequestTarget, SongToResolve } from '@/lib/lidarr/types'
import type { SpotifyTrack } from '@/types/spotify'
import type { TrackMatch } from '@/types/matching'

const orchestrator = vi.hoisted(() => ({ matchTracks: vi.fn() }))

const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }))

vi.mock('@/lib/matching/orchestrator', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/matching/orchestrator')>()),
  matchTracks: orchestrator.matchTracks,
}))

vi.mock('@/components/Toast', () => ({ useToast: () => toast }))

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

const track: SpotifyTrack = {
  id: '4uLU6hMCjMI75M1A2tKUQC',
  name: 'Never Gonna Give You Up',
  uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC',
  artists: [{ id: 'artist-1', name: 'Rick Astley' }],
  album: { id: 'album-1', name: 'Whenever You Need Somebody' },
  duration_ms: 213573,
  external_ids: { isrc: 'gb-aye-87-00010' },
}

const songFromDashboard: Song = {
  ...songIdentity(track),
  title: track.name,
  album: track.album.name,
  artist: 'Rick Astley',
  duration: '3:33',
}

const unmatchedCache: Record<string, TrackExportStatus> = {
  [trackKey(track)]: {
    spotifyTrackId: track.id ?? '',
    status: 'unmatched',
    matchStrategy: 'none',
    matchScore: 0,
    matchedAt: '2026-12-01T00:00:00.000Z',
  },
}

beforeEach(() => {
  window.localStorage.clear()
  saveLidarrSettings({
    accessCode: 'secret-code',
    defaultMode: 'full-release',
    rootFolderPath: '/music',
    qualityProfileId: 3,
    metadataProfileId: 4,
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (url === '/api/lidarr/resolve') {
        return jsonResponse({
          results: body.songs.map((song: SongToResolve) => ({
            key: song.key,
            release: {
              foreignAlbumId: 'release-1',
              title: 'Whenever You Need Somebody',
              artistName: 'Rick Astley',
              foreignArtistId: 'artist-1',
              releaseType: 'Album',
            },
            foundBy: 'isrc',
            fellBackToAlbum: false,
          })),
        })
      }
      if (url === '/api/lidarr/request') {
        return jsonResponse({
          results: body.targets.map((target: RequestTarget) => ({ foreignAlbumId: target.foreignAlbumId, outcome: 'requested' })),
        })
      }

      return jsonResponse({ rootFolders: [], qualityProfiles: [], metadataProfiles: [] })
    }),
  )
  orchestrator.matchTracks.mockReset()
  orchestrator.matchTracks.mockImplementation(async (_client: unknown, tracks: SpotifyTrack[]): Promise<TrackMatch[]> =>
    tracks.map((matchedTrack) => ({
      spotifyTrack: matchedTrack,
      navidromeSong: { id: 'navidrome-1', title: matchedTrack.name, artist: 'Rick Astley', album: '', duration: 213 },
      matchScore: 1,
      matchStrategy: 'isrc',
      status: 'matched',
      trackKey: trackKey(matchedTrack),
    })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('songs sent to Lidarr', () => {
  it('are matched again by the next differential export', async () => {
    render(<LidarrRequestDialog songs={[songFromDashboard]} open onClose={vi.fn()} />)
    await waitFor(() => expect(screen.queryByText(/Looking up/)).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await screen.findByText('Requested')

    const result = await createBatchMatcher({} as SpotifyClient, {} as NavidromeApiClient).matchTracksDifferential(
      [track],
      unmatchedCache,
      { recheckUnmatchedKeys: loadSentSongKeys() },
    )

    expect(result.matches.map((match) => match.status)).toEqual(['matched'])
  })
})
