import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useLidarrStatus } from './useLidarrStatus'
import { LIDARR_SETTINGS_CHANGED_EVENT, saveLidarrSettings } from '@/lib/settings/lidarr-settings'
import type { LidarrStatus } from '@/lib/lidarr/types'

const stubStatus = (status: LidarrStatus): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(
    async (): Promise<Response> =>
      new Response(JSON.stringify(status), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  )
  vi.stubGlobal('fetch', fetchMock)

  return fetchMock
}

const statusResponse = (status: LidarrStatus): Response =>
  new Response(JSON.stringify(status), { status: 200, headers: { 'Content-Type': 'application/json' } })

const deferred = (): { promise: Promise<Response>; resolve: (response: Response) => void } => {
  let resolve: (response: Response) => void = () => undefined
  const promise = new Promise<Response>((settle) => {
    resolve = settle
  })

  return { promise, resolve }
}

const sentAccessCodes = (fetchMock: ReturnType<typeof vi.fn>): string[] =>
  fetchMock.mock.calls.map(([, init]) => (init as RequestInit & { headers: Record<string, string> }).headers['X-NaviSpot-Lidarr-Code'])

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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

  it('reloads settings changed in another tab when refreshed', async () => {
    stubStatus({ enabled: true, authorised: true })
    const { result } = renderHook(() => useLidarrStatus())
    window.localStorage.setItem('navispot-lidarr-settings', JSON.stringify({ accessCode: 'other-tab-code', defaultMode: 'single' }))

    act(() => result.current.refresh())

    expect(result.current.settings).toEqual({ accessCode: 'other-tab-code', defaultMode: 'single' })
  })

  it('rechecks the status with the access code reloaded on refresh', async () => {
    const fetchMock = stubStatus({ enabled: true, authorised: true })
    const { result } = renderHook(() => useLidarrStatus())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    window.localStorage.setItem('navispot-lidarr-settings', JSON.stringify({ accessCode: 'other-tab-code', defaultMode: 'single' }))

    act(() => result.current.refresh())

    await waitFor(() => expect(sentAccessCodes(fetchMock)).toEqual(['', 'other-tab-code']))
  })

  it('removes its settings listener on unmount', async () => {
    stubStatus({ enabled: true, authorised: true })
    const addListener = vi.spyOn(window, 'addEventListener')
    const removeListener = vi.spyOn(window, 'removeEventListener')
    const { unmount } = renderHook(() => useLidarrStatus())
    const [, addedHandler] = addListener.mock.calls.find(([type]) => type === LIDARR_SETTINGS_CHANGED_EVENT) ?? []

    unmount()

    expect(removeListener).toHaveBeenCalledWith(LIDARR_SETTINGS_CHANGED_EVENT, addedHandler)
  })

  it('returns new settings as soon as they are saved, before the status check finishes', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(statusResponse({ enabled: true, authorised: true }))
      .mockReturnValue(new Promise<Response>(() => undefined))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useLidarrStatus())
    await waitFor(() => expect(result.current.status).not.toBeNull())

    act(() => saveLidarrSettings({ accessCode: '', defaultMode: 'single', qualityProfileId: 3 }))

    expect(result.current.settings).toEqual({ accessCode: '', defaultMode: 'single', qualityProfileId: 3 })
  })

  it('keeps the last known status when a later status check fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(statusResponse({ enabled: true, authorised: true }))
      .mockRejectedValue(new Error('offline'))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useLidarrStatus())
    await waitFor(() => expect(result.current.status).not.toBeNull())

    act(() => saveLidarrSettings({ accessCode: 'new-code', defaultMode: 'full-release' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

    expect(result.current.status).toEqual({ enabled: true, authorised: true })
  })

  it('ignores a status response that arrives after a newer check', async () => {
    const firstCheck = deferred()
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(firstCheck.promise)
      .mockResolvedValueOnce(statusResponse({ enabled: true, authorised: true }))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useLidarrStatus())
    act(() => saveLidarrSettings({ accessCode: 'new-code', defaultMode: 'full-release' }))
    await waitFor(() => expect(result.current.status).toEqual({ enabled: true, authorised: true }))

    await act(async () => firstCheck.resolve(statusResponse({ enabled: true, authorised: false })))

    expect(result.current.status).toEqual({ enabled: true, authorised: true })
  })

  it('ignores a status response that arrives after unmount', async () => {
    const check = deferred()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(check.promise))
    const { result, unmount } = renderHook(() => useLidarrStatus())
    unmount()

    await act(async () => check.resolve(statusResponse({ enabled: true, authorised: true })))

    expect(result.current.status).toBeNull()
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
