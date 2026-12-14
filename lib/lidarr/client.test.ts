import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchLidarrOptions, fetchLidarrStatus, requestReleases, resolveSongs } from './client'
import { ACCESS_CODE_HEADER } from './types'

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const stubFetch = (response: Response): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('lidarr browser client', () => {
  it('fetches status from the status path with the access code header', async () => {
    const fetchMock = stubFetch(jsonResponse({ enabled: true, authorised: true }))

    const status = await fetchLidarrStatus('code-1')

    const [path, init] = fetchMock.mock.calls[0]
    expect(path).toBe('/api/lidarr/status')
    expect(init.headers[ACCESS_CODE_HEADER]).toBe('code-1')
    expect(init.cache).toBe('no-store')
    expect(status).toEqual({ enabled: true, authorised: true })
  })

  it('fetches options from the options path', async () => {
    const options = { rootFolders: [], qualityProfiles: [], metadataProfiles: [] }
    const fetchMock = stubFetch(jsonResponse(options))

    const result = await fetchLidarrOptions('code-2')

    expect(fetchMock.mock.calls[0][0]).toBe('/api/lidarr/options')
    expect(fetchMock.mock.calls[0][1].headers[ACCESS_CODE_HEADER]).toBe('code-2')
    expect(result).toEqual(options)
  })

  it('posts songs to resolve with the signal and returns results', async () => {
    const results = [{ key: 'a', release: null, foundBy: null, fellBackToAlbum: false }]
    const fetchMock = stubFetch(jsonResponse({ results }))
    const songs = [{ key: 'a', artist: 'x', album: 'y', title: 'z', mode: 'single' as const }]
    const controller = new AbortController()

    const resolved = await resolveSongs(songs, 'code-3', controller.signal)

    const [path, init] = fetchMock.mock.calls[0]
    expect(path).toBe('/api/lidarr/resolve')
    expect(init.method).toBe('POST')
    expect(init.signal).toBe(controller.signal)
    expect(init.headers[ACCESS_CODE_HEADER]).toBe('code-3')
    expect(JSON.parse(init.body)).toEqual({ songs })
    expect(resolved).toEqual(results)
  })

  it('posts targets to request and returns results', async () => {
    const results = [{ foreignAlbumId: 'f', outcome: 'requested' }]
    const fetchMock = stubFetch(jsonResponse({ results }))
    const targets = [{ foreignAlbumId: 'f', rootFolderPath: '/m', qualityProfileId: 1, metadataProfileId: 2 }]

    const requested = await requestReleases(targets, 'code-4')

    const [path, init] = fetchMock.mock.calls[0]
    expect(path).toBe('/api/lidarr/request')
    expect(JSON.parse(init.body)).toEqual({ targets })
    expect(requested).toEqual(results)
  })

  it('throws the server error message on a 401 response', async () => {
    stubFetch(jsonResponse({ error: { code: 'unauthorised', message: 'Invalid access code' } }, 401))

    await expect(fetchLidarrOptions('bad')).rejects.toThrow('Invalid access code')
  })

  it('throws a generic error when the error body is not JSON', async () => {
    stubFetch(new Response('<html>', { status: 502 }))

    await expect(fetchLidarrStatus('x')).rejects.toThrow('Lidarr request failed (502)')
  })

  it('throws a generic error when the error body lacks a message', async () => {
    stubFetch(jsonResponse({ error: {} }, 500))

    await expect(requestReleases([], 'x')).rejects.toThrow('Lidarr request failed (500)')
  })
})
