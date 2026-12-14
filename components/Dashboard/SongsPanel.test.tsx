import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SongsPanel, type PlaylistGroup, type Song } from './SongsPanel'
import type { LidarrStatusState } from '@/components/LidarrRequest/useLidarrStatus'

const lidarr = vi.hoisted(() => ({ state: null as unknown as LidarrStatusState }))

vi.mock('@/components/LidarrRequest/useLidarrStatus', () => ({ useLidarrStatus: () => lidarr.state }))
vi.mock('@/components/Toast', () => ({
  useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }),
}))

const fullSettings = {
  accessCode: 'secret-code',
  defaultMode: 'full-release' as const,
  rootFolderPath: '/music',
  qualityProfileId: 3,
  metadataProfileId: 4,
}

const buildSong = (id: string, exportStatus: Song['exportStatus']): Song => ({
  spotifyTrackId: id,
  title: `Title ${id}`,
  album: `Album ${id}`,
  artist: `Artist ${id}`,
  duration: '3:00',
  exportStatus,
})

const groupsWithFailure: PlaylistGroup[] = [
  { playlistId: 'p1', playlistName: 'First', songs: [buildSong('1', 'failed'), buildSong('2', 'exported')] },
  { playlistId: 'p2', playlistName: 'Second', songs: [buildSong('3', 'failed')] },
]

const queryLidarrButton = (): HTMLButtonElement | null =>
  screen.queryByRole('button', { name: 'Send to Lidarr' }) as HTMLButtonElement | null

beforeEach(() => {
  lidarr.state = { status: { enabled: true, authorised: true }, settings: fullSettings, refresh: vi.fn() }
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('SongsPanel', () => {
  it('shows an enabled Send to Lidarr button when Lidarr is ready and songs failed', () => {
    render(<SongsPanel playlistGroups={groupsWithFailure} />)

    expect(queryLidarrButton()?.disabled).toBe(false)
  })

  it('hides the Send to Lidarr button when the integration is disabled', () => {
    lidarr.state = { ...lidarr.state, status: { enabled: false, authorised: false } }

    render(<SongsPanel playlistGroups={groupsWithFailure} />)

    expect(queryLidarrButton()).toBeNull()
  })

  it('hides the Send to Lidarr button when the access code is not accepted', () => {
    lidarr.state = { ...lidarr.state, status: { enabled: true, authorised: false } }

    render(<SongsPanel playlistGroups={groupsWithFailure} />)

    expect(queryLidarrButton()).toBeNull()
  })

  it('hides the Send to Lidarr button when no song failed', () => {
    render(<SongsPanel playlistGroups={[{ playlistId: 'p1', playlistName: 'First', songs: [buildSong('1', 'exported')] }]} />)

    expect(queryLidarrButton()).toBeNull()
  })

  it('disables the Send to Lidarr button with a hint until all profiles are chosen', () => {
    lidarr.state = { ...lidarr.state, settings: { accessCode: 'secret-code', defaultMode: 'full-release', rootFolderPath: '/music' } }

    render(<SongsPanel playlistGroups={groupsWithFailure} />)

    expect([queryLidarrButton()?.disabled, queryLidarrButton()?.title]).toEqual([
      true,
      'Choose Lidarr profiles in Settings first',
    ])
  })

  it('opens the review dialog when Send to Lidarr is clicked', () => {
    render(<SongsPanel playlistGroups={groupsWithFailure} />)

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    expect(screen.getByRole('dialog', { name: 'Send to Lidarr' })).not.toBeNull()
  })

  it('downloads the unmatched songs in the existing JSON format', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T10:00:00.000Z'))
    const downloads: Blob[] = []
    vi.stubGlobal('URL', { ...URL, createObjectURL: (blob: Blob): string => (downloads.push(blob), 'blob:x'), revokeObjectURL: vi.fn() })
    render(<SongsPanel playlistGroups={groupsWithFailure} />)

    fireEvent.click(screen.getByRole('button', { name: /Download/ }))

    expect(await downloads[0].text()).toBe(
      JSON.stringify(
        {
          metadata: { unmatchedCount: 2, totalTracks: 3, matchRate: 33, exportedAt: '2026-12-14T10:00:00.000Z' },
          songs: [
            { title: 'Title 1', artist: 'Artist 1', album: 'Album 1', duration: '3:00', playlistName: 'First' },
            { title: 'Title 3', artist: 'Artist 3', album: 'Album 3', duration: '3:00', playlistName: 'Second' },
          ],
        },
        null,
        2,
      ),
    )
  })
})
