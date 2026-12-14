import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useLidarrStatus } from './useLidarrStatus'
import { saveLidarrSettings } from '@/lib/settings/lidarr-settings'
import type { LidarrStatus } from '@/lib/lidarr/types'

const stubStatus = (status: LidarrStatus): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(
    async (): Promise<Response> =>
      new Response(JSON.stringify(status), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  )
  vi.stubGlobal('fetch', fetchMock)

  return fetchMock
}

const sentAccessCodes = (fetchMock: ReturnType<typeof vi.fn>): string[] =>
  fetchMock.mock.calls.map(([, init]) => (init as RequestInit & { headers: Record<string, string> }).headers['X-NaviSpot-Lidarr-Code'])

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useLidarrStatus', () => {
  it('reports the status fetched with the saved access code', async () => {
    saveLidarrSettings({ accessCode: 'secret-code', defaultMode: 'full-release' })
    stubStatus({ enabled: true, authorised: true })

    const { result } = renderHook(() => useLidarrStatus())

    await waitFor(() => expect(result.current.status).toEqual({ enabled: true, authorised: true }))
  })

  it('checks the status even without an access code', async () => {
    const fetchMock = stubStatus({ enabled: true, authorised: false })

    renderHook(() => useLidarrStatus())

    await waitFor(() => expect(sentAccessCodes(fetchMock)).toEqual(['']))
  })

  it('returns the saved settings', async () => {
    saveLidarrSettings({ accessCode: 'secret-code', defaultMode: 'single', metadataProfileId: 4 })
    stubStatus({ enabled: true, authorised: true })

    const { result } = renderHook(() => useLidarrStatus())

    await waitFor(() =>
      expect(result.current.settings).toEqual({ accessCode: 'secret-code', defaultMode: 'single', metadataProfileId: 4 }),
    )
  })

  it('refetches with the new access code when the settings change', async () => {
    const fetchMock = stubStatus({ enabled: true, authorised: true })
    renderHook(() => useLidarrStatus())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    act(() => saveLidarrSettings({ accessCode: 'new-code', defaultMode: 'full-release' }))

    await waitFor(() => expect(sentAccessCodes(fetchMock)).toEqual(['', 'new-code']))
  })

  it('stops listening for settings changes after unmount', async () => {
    const fetchMock = stubStatus({ enabled: true, authorised: true })
    const { unmount } = renderHook(() => useLidarrStatus())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    unmount()

    saveLidarrSettings({ accessCode: 'new-code', defaultMode: 'full-release' })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports no status when the status check fails', async () => {
    const fetchMock = vi.fn(async (): Promise<Response> => {
      throw new Error('offline')
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useLidarrStatus())
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())

    expect(result.current.status).toBeNull()
  })
})
