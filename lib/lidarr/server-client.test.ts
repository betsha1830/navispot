// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createLidarrClient, LidarrError, type LidarrAlbum } from './server-client'
import type { RequestTarget } from './types'

const lidarrUrl = 'http://lidarr:8686'
const apiKey = 'super-secret-api-key'

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const metadataProfile = (id: number, name: string, allowedTypes: string[]): Record<string, unknown> => ({
  id,
  name,
  primaryAlbumTypes: ['Album', 'EP', 'Single', 'Broadcast', 'Other'].map((typeName, index) => ({
    albumType: { id: index, name: typeName },
    allowed: allowedTypes.includes(typeName),
  })),
})

const album: LidarrAlbum = {
  title: 'Discovery',
  foreignAlbumId: 'album-mbid',
  albumType: 'Album',
  releaseDate: '2001-03-12T00:00:00Z',
  monitored: false,
  artist: { artistName: 'Daft Punk', foreignArtistId: 'artist-mbid' },
}

const target: RequestTarget = {
  foreignAlbumId: 'album-mbid',
  rootFolderPath: '/music',
  qualityProfileId: 3,
  metadataProfileId: 7,
}

let fetchMock: Mock<typeof fetch>

const lastRequestInit = (): RequestInit => fetchMock.mock.calls.at(-1)?.[1] ?? {}

const lastRequestBody = (): Record<string, unknown> => JSON.parse(String(lastRequestInit().body))

const captureRejection = async (promise: Promise<unknown>): Promise<LidarrError> =>
  promise.then(
    () => {
      throw new Error('expected rejection')
    },
    (error: LidarrError) => error,
  )

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const client = (): ReturnType<typeof createLidarrClient> => createLidarrClient({ url: lidarrUrl, apiKey })

describe('createLidarrClient', () => {
  it('requests the encoded album lookup URL', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]))

    await client().lookupAlbums('a b')

    expect(fetchMock.mock.calls[0][0]).toBe('http://lidarr:8686/api/v1/album/lookup?term=a%20b')
  })

  it('sends the API key header', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]))

    await client().lookupAlbums('a b')

    expect(new Headers(lastRequestInit().headers).get('X-Api-Key')).toBe(apiKey)
  })

  it('sends a timeout abort signal', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    fetchMock.mockResolvedValue(jsonResponse({ version: '2.9.6' }))

    await client().getSystemStatus()

    expect(timeoutSpy).toHaveBeenCalledWith(10_000)
    expect(lastRequestInit().signal).toBe(timeoutSpy.mock.results[0].value)
    timeoutSpy.mockRestore()
  })

  it('returns the version from the system status', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ version: '2.9.6', appName: 'Lidarr' }))

    const status = await client().getSystemStatus()

    expect(status).toEqual({ version: '2.9.6' })
  })

  it('returns the albums from the lookup', async () => {
    fetchMock.mockResolvedValue(jsonResponse([album]))

    const albums = await client().lookupAlbums('discovery')

    expect(albums).toEqual([album])
  })

  it.each([401, 403])('rejects a %i as unauthorised without leaking the key or URL', async (status) => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'Unauthorized' }, status))

    const error = await captureRejection(client().getSystemStatus())

    expect(error).toBeInstanceOf(LidarrError)
    expect(error).toMatchObject({ kind: 'unauthorised', status })
    expect(error.message).not.toContain(apiKey)
    expect(error.message).not.toContain('lidarr:8686')
  })

  it('rejects a 404 as not-found', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 404))

    const error = await captureRejection(client().getSystemStatus())

    expect(error).toMatchObject({ kind: 'not-found', status: 404 })
  })

  it('rejects other non-2xx responses as bad-response', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 500))

    const error = await captureRejection(client().getSystemStatus())

    expect(error).toMatchObject({ kind: 'bad-response', status: 500 })
  })

  it('rejects an unparseable body as bad-response', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }))

    const error = await captureRejection(client().getSystemStatus())

    expect(error).toMatchObject({ kind: 'bad-response' })
  })

  it('rejects a fetch TypeError as unreachable without leaking the URL', async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed for ${lidarrUrl}/api/v1/system/status?apikey=${apiKey}`))

    const error = await captureRejection(client().getSystemStatus())

    expect(error).toMatchObject({ kind: 'unreachable' })
    expect(error.message).not.toContain(apiKey)
    expect(error.message).not.toContain('lidarr:8686')
  })

  it('rejects a timeout as unreachable', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))

    const error = await captureRejection(client().getSystemStatus())

    expect(error).toMatchObject({ kind: 'unreachable' })
  })

  describe('transient lookup errors', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('does not retry a 503 lookup', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 503))

      const error = await captureRejection(client().lookupAlbums('Skrillex'))

      expect(error).toMatchObject({ kind: 'bad-response', status: 503 })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('retries a 502 lookup once after one second and returns the albums', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({}, 502)).mockResolvedValueOnce(jsonResponse([album]))

      const lookup = client().lookupAlbums('lidarr:album-mbid')
      await vi.advanceTimersByTimeAsync(999)
      const callsBeforeDelay = fetchMock.mock.calls.length
      await vi.advanceTimersByTimeAsync(1)

      await expect(lookup).resolves.toEqual([album])
      expect([callsBeforeDelay, fetchMock.mock.calls.length]).toEqual([1, 2])
    })

    it('retries a 504 lookup', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({}, 504)).mockResolvedValueOnce(jsonResponse([]))

      const lookup = client().lookupAlbums('lidarr:album-mbid')
      await vi.advanceTimersByTimeAsync(1000)

      await expect(lookup).resolves.toEqual([])
    })

    it('rejects as bad-response after two 504 lookups', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 504))

      const lookup = captureRejection(client().lookupAlbums('lidarr:album-mbid'))
      await vi.advanceTimersByTimeAsync(5000)
      const error = await lookup

      expect(error).toMatchObject({ kind: 'bad-response', status: 504 })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('does not retry a 404 lookup', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 404))

      const error = await captureRejection(client().lookupAlbums('lidarr:album-mbid'))

      expect(error).toMatchObject({ kind: 'not-found' })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('does not retry adding an album after a 502', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 502))

      const adding = captureRejection(client().addAlbum(album, target))
      await vi.advanceTimersByTimeAsync(3000)
      await adding

      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('gives each lookup attempt its own timeout signal', async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
      fetchMock.mockResolvedValueOnce(jsonResponse({}, 502)).mockResolvedValueOnce(jsonResponse([]))

      const lookup = client().lookupAlbums('lidarr:album-mbid')
      await vi.advanceTimersByTimeAsync(1000)
      await lookup

      expect(fetchMock.mock.calls.map(([, init]) => init?.signal)).toEqual(timeoutSpy.mock.results.slice(-2).map(({ value }) => value))
    })
  })

  it('never has more than six album lookups in flight across clients', async () => {
    const pendingResponses: ((response: Response) => void)[] = []
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => void pendingResponses.push(resolve)))
    const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

    const lookups = Array.from({ length: 10 }, (_, index) => client().lookupAlbums(`term ${index}`))
    await flush()
    const inFlightWhileSaturated = fetchMock.mock.calls.length
    pendingResponses.shift()?.(jsonResponse([]))
    await flush()
    const inFlightAfterOneFinished = fetchMock.mock.calls.length - 1
    while (pendingResponses.length > 0) {
      pendingResponses.shift()?.(jsonResponse([]))
      await flush()
    }
    await Promise.all(lookups)

    expect([inFlightWhileSaturated, inFlightAfterOneFinished, fetchMock.mock.calls.length]).toEqual([6, 6, 10])
  })

  it('maps metadata profiles to whether they allow singles and whether they allow EPs', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.endsWith('/rootfolder')) return jsonResponse([{ id: 1, path: '/music', name: 'Music' }])
      if (path.endsWith('/qualityprofile')) return jsonResponse([{ id: 3, name: 'Lossless' }])
      return jsonResponse([
        metadataProfile(1, 'Albums only', ['Album']),
        metadataProfile(2, 'Singles', ['Album', 'Single']),
        metadataProfile(3, 'EPs', ['EP']),
      ])
    })

    const options = await client().getOptions()

    expect(options).toEqual({
      rootFolders: [{ path: '/music' }],
      qualityProfiles: [{ id: 3, name: 'Lossless' }],
      metadataProfiles: [
        { id: 1, name: 'Albums only', allowsSingles: false, allowsEps: false },
        { id: 2, name: 'Singles', allowsSingles: true, allowsEps: false },
        { id: 3, name: 'EPs', allowsSingles: false, allowsEps: true },
      ],
    })
  })

  it('posts the album monitored with a search on add', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: 10 }, 201))

    await client().addAlbum(album, target)

    expect(fetchMock.mock.calls[0][0]).toBe('http://lidarr:8686/api/v1/album')
    expect(lastRequestInit().method).toBe('POST')
    expect(lastRequestBody()).toMatchObject({
      foreignAlbumId: 'album-mbid',
      monitored: true,
      anyReleaseOk: true,
      addOptions: { searchForNewAlbum: true },
    })
  })

  it('carries the target profiles and an unmonitored artist on the added album', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: 10 }, 201))

    await client().addAlbum(album, target)

    expect(lastRequestBody().artist).toEqual({
      artistName: 'Daft Punk',
      foreignArtistId: 'artist-mbid',
      qualityProfileId: 3,
      metadataProfileId: 7,
      rootFolderPath: '/music',
      monitored: true,
      monitorNewItems: 'none',
      addOptions: { monitor: 'none', searchForMissingAlbums: false },
    })
  })

  it('puts the album ids to the monitor endpoint to monitor them', async () => {
    fetchMock.mockResolvedValue(jsonResponse([], 202))

    await client().setMonitored([4, 5], true)

    expect(fetchMock.mock.calls[0][0]).toBe('http://lidarr:8686/api/v1/album/monitor')
    expect(lastRequestInit().method).toBe('PUT')
    expect(lastRequestBody()).toEqual({ albumIds: [4, 5], monitored: true })
  })

  it('puts the album ids to the monitor endpoint to unmonitor them', async () => {
    fetchMock.mockResolvedValue(jsonResponse([], 202))

    await client().setMonitored([4, 5], false)

    expect(lastRequestBody()).toEqual({ albumIds: [4, 5], monitored: false })
  })

  it('posts an AlbumSearch command', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: 99 }, 201))

    await client().searchAlbums([4, 5])

    expect(fetchMock.mock.calls[0][0]).toBe('http://lidarr:8686/api/v1/command')
    expect(lastRequestInit().method).toBe('POST')
    expect(lastRequestBody()).toEqual({ name: 'AlbumSearch', albumIds: [4, 5] })
  })
})
