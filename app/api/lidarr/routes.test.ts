// @vitest-environment node
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { ACCESS_CODE_HEADER } from '@/lib/lidarr/config'
import { clearAlbumLookupCache } from '@/lib/lidarr/lookup-cache'
import { lookupReleaseGroupsByIsrcs } from '@/lib/musicbrainz/server-client'
import type { SongToResolve, RequestTarget } from '@/lib/lidarr/types'
import { GET as getStatus } from './status/route'
import { GET as getOptions } from './options/route'
import { POST as postResolve } from './resolve/route'
import { POST as postRequest } from './request/route'

vi.mock('@/lib/musicbrainz/server-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/musicbrainz/server-client')>()),
  lookupReleaseGroupsByIsrcs: vi.fn(),
}))

const lidarrUrl = 'http://lidarr.internal:8686'
const apiKey = 'stubbed-lidarr-api-key-123'
const accessCode = 'let-me-in'
const albumId = '6f4bbd6d-0b29-4a3a-9b4c-2c1b1f5e0a11'

type Handler = (request: NextRequest) => Promise<Response>

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const lidarrAlbum = {
  title: 'Discovery',
  foreignAlbumId: albumId,
  albumType: 'Album',
  releaseDate: '2001-03-12T00:00:00Z',
  monitored: false,
  artist: { artistName: 'Daft Punk', foreignArtistId: 'artist-id' },
}

const lidarrResponses: Record<string, unknown> = {
  '/api/v1/system/status': { version: '2.9.6' },
  '/api/v1/rootfolder': [{ path: '/music' }],
  '/api/v1/qualityprofile': [{ id: 1, name: 'Lossless' }],
  '/api/v1/metadataprofile': [{ id: 2, name: 'Standard', primaryAlbumTypes: [] }],
  '/api/v1/album/lookup': [lidarrAlbum],
  '/api/v1/album': {},
}

const healthyLidarr = async (input: string | URL | Request): Promise<Response> =>
  jsonResponse(lidarrResponses[new URL(String(input)).pathname] ?? {})

const leakyUnexpectedFailure = async (): Promise<Response> =>
  ({
    ok: true,
    status: 200,
    json: async (): Promise<unknown> => ({
      get map(): never {
        throw new Error(`exploded calling ${lidarrUrl}/api/v1/rootfolder?apikey=${apiKey}`)
      },
    }),
  }) as unknown as Response

const buildSong = (overrides: Partial<SongToResolve> = {}): SongToResolve => ({
  key: 'song-1',
  artist: 'Daft Punk',
  album: 'Discovery',
  title: 'Discovery',
  mode: 'full-release',
  ...overrides,
})

const buildTarget = (overrides: Partial<RequestTarget> = {}): RequestTarget => ({
  foreignAlbumId: albumId,
  rootFolderPath: '/music',
  qualityProfileId: 1,
  metadataProfileId: 2,
  ...overrides,
})

const buildRequest = (
  path: string,
  { body, code = accessCode }: { body?: unknown; code?: string | null } = {},
): NextRequest =>
  new NextRequest(`http://localhost/api/lidarr/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: code === null ? {} : { [ACCESS_CODE_HEADER]: code },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })

const resolveRequest = (body: unknown): NextRequest => buildRequest('resolve', { body })

const requestRequest = (body: unknown): NextRequest => buildRequest('request', { body })

const guardedRoutes: [string, Handler, (code?: string | null) => NextRequest][] = [
  ['options', getOptions, (code?: string | null): NextRequest => buildRequest('options', { code })],
  [
    'resolve',
    postResolve,
    (code?: string | null): NextRequest => buildRequest('resolve', { body: { songs: [buildSong()] }, code }),
  ],
  [
    'request',
    postRequest,
    (code?: string | null): NextRequest => buildRequest('request', { body: { targets: [buildTarget()] }, code }),
  ],
]

let fetchMock: Mock<typeof fetch>

beforeEach(() => {
  vi.stubEnv('LIDARR_URL', lidarrUrl)
  vi.stubEnv('LIDARR_API_KEY', apiKey)
  vi.stubEnv('LIDARR_ACCESS_CODE', accessCode)
  fetchMock = vi.fn<typeof fetch>(healthyLidarr)
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(lookupReleaseGroupsByIsrcs).mockReset().mockResolvedValue(new Map())
  clearAlbumLookupCache()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const lookupCalls = (): unknown[] =>
  fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname === '/api/v1/album/lookup')

const stubLidarrDisabled = (): void => {
  vi.stubEnv('LIDARR_URL', '')
  vi.stubEnv('LIDARR_API_KEY', '')
  vi.stubEnv('LIDARR_ACCESS_CODE', '')
}

describe('GET /api/lidarr/status', () => {
  it('reports the integration as disabled when Lidarr is not configured', async () => {
    stubLidarrDisabled()

    const response = await getStatus(buildRequest('status'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ enabled: false, authorised: false })
  })

  it('reports an enabled but unauthorised status when the access code is wrong', async () => {
    const response = await getStatus(buildRequest('status', { code: 'wrong-code' }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ enabled: true, authorised: false })
  })

  it('does not call Lidarr when the access code is wrong', async () => {
    await getStatus(buildRequest('status', { code: 'wrong-code' }))

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports Lidarr as reachable with its version when authorised', async () => {
    const response = await getStatus(buildRequest('status'))

    expect(await response.json()).toEqual({ enabled: true, authorised: true, reachable: true, version: '2.9.6' })
  })

  it('reports Lidarr as unreachable when the status call fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))

    const response = await getStatus(buildRequest('status'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ enabled: true, authorised: true, reachable: false })
  })
})

describe('guarded routes', () => {
  it.each(guardedRoutes)('%s returns 404 when Lidarr is not configured', async (_name, handler, request) => {
    stubLidarrDisabled()

    const response = await handler(request())

    expect(response.status).toBe(404)
  })

  it.each(guardedRoutes)('%s returns 401 without the access code', async (_name, handler, request) => {
    const response = await handler(request(null))

    expect(response.status).toBe(401)
  })

  it.each(guardedRoutes)('%s returns 401 with a wrong access code', async (_name, handler, request) => {
    const response = await handler(request('wrong-code'))

    expect(response.status).toBe(401)
  })

  it.each(guardedRoutes)('%s does not call Lidarr without the access code', async (_name, handler, request) => {
    await handler(request(null))

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('checks the access code before validating the body', async () => {
    const response = await postResolve(buildRequest('resolve', { body: { songs: [] }, code: null }))

    expect(response.status).toBe(401)
  })
})

describe('GET /api/lidarr/options', () => {
  it('returns the Lidarr options', async () => {
    const response = await getOptions(buildRequest('options'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      rootFolders: [{ path: '/music' }],
      qualityProfiles: [{ id: 1, name: 'Lossless' }],
      metadataProfiles: [{ id: 2, name: 'Standard', allowsSingles: false, allowsEps: false }],
    })
  })

  it('returns 502 lidarr_unauthorised when Lidarr rejects the API key', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 401))

    const response = await getOptions(buildRequest('options'))

    expect(response.status).toBe(502)
    expect((await response.json()).error.code).toBe('lidarr_unauthorised')
  })

  it('returns 502 lidarr_unavailable when Lidarr cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))

    const response = await getOptions(buildRequest('options'))

    expect(response.status).toBe(502)
    expect((await response.json()).error.code).toBe('lidarr_unavailable')
  })

  it('returns 502 lidarr_unavailable when Lidarr responds with a server error', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 500))

    const response = await getOptions(buildRequest('options'))

    expect(response.status).toBe(502)
    expect((await response.json()).error.code).toBe('lidarr_unavailable')
  })

  it('returns 500 internal_error for an unexpected failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    fetchMock.mockImplementation(async () => jsonResponse(null))

    const response = await getOptions(buildRequest('options'))

    expect(response.status).toBe(500)
    expect((await response.json()).error.code).toBe('internal_error')
  })

  it('logs an unexpected failure without the API key or URL', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    fetchMock.mockImplementation(leakyUnexpectedFailure)

    await getOptions(buildRequest('options'))

    const logged = JSON.stringify(consoleError.mock.calls.map((call) => call.map(String)))
    expect(consoleError).toHaveBeenCalled()
    expect(logged).not.toContain(apiKey)
    expect(logged).not.toContain('lidarr.internal')
  })
})

describe('POST /api/lidarr/resolve', () => {
  it('resolves valid songs', async () => {
    const response = await postResolve(resolveRequest({ songs: [buildSong()] }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      results: [{ key: 'song-1', foundBy: 'text', release: { foreignAlbumId: albumId } }],
    })
  })

  it('returns results in request order', async () => {
    const response = await postResolve(
      resolveRequest({ songs: [buildSong({ key: 'first' }), buildSong({ key: 'second' })] }),
    )

    expect((await response.json()).results.map(({ key }: { key: string }) => key)).toEqual(['first', 'second'])
  })

  it('accepts 25 songs', async () => {
    const songs = Array.from({ length: 25 }, (_, index) => buildSong({ key: `song-${index}` }))

    const response = await postResolve(resolveRequest({ songs }))

    expect(response.status).toBe(200)
  })

  it('returns 400 for 26 songs', async () => {
    const songs = Array.from({ length: 26 }, (_, index) => buildSong({ key: `song-${index}` }))

    const response = await postResolve(resolveRequest({ songs }))

    expect(response.status).toBe(400)
  })

  it('looks songs up in Lidarr concurrently', async () => {
    const pendingLookups: (() => void)[] = []
    fetchMock.mockImplementation(
      (input) => new Promise<Response>((resolve) => void pendingLookups.push(() => void healthyLidarr(input).then(resolve))),
    )
    const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
    const songs = ['first', 'second', 'third'].map((key) => buildSong({ key, album: `Album ${key}` }))

    const response = postResolve(resolveRequest({ songs }))
    await flush()
    const lookupsInFlight = pendingLookups.length
    while (pendingLookups.length > 0) {
      pendingLookups.shift()?.()
      await flush()
    }
    await response

    expect(lookupsInFlight).toBe(3)
  })

  it('looks up every ISRC of the request in one MusicBrainz batch', async () => {
    const songs = [
      buildSong({ key: 'first', isrc: 'GBAYE0601498' }),
      buildSong({ key: 'second' }),
      buildSong({ key: 'third', isrc: 'USUM71703861' }),
    ]

    await postResolve(resolveRequest({ songs }))

    expect(vi.mocked(lookupReleaseGroupsByIsrcs).mock.calls).toEqual([[['GBAYE0601498', 'USUM71703861']]])
  })

  it('resolves by ISRC from the batch result', async () => {
    vi.mocked(lookupReleaseGroupsByIsrcs).mockResolvedValue(
      new Map([['GBAYE0601498', [{ id: albumId, title: 'Discovery', primaryType: 'Album' as const }]]]),
    )

    const response = await postResolve(resolveRequest({ songs: [buildSong({ isrc: 'GBAYE0601498' })] }))

    expect((await response.json()).results[0]).toMatchObject({ foundBy: 'isrc', release: { foreignAlbumId: albumId } })
  })

  it('falls back to text search for every song when the ISRC batch fails', async () => {
    vi.mocked(lookupReleaseGroupsByIsrcs).mockRejectedValue(new Error('MusicBrainz is unavailable'))
    const songs = [buildSong({ key: 'first', isrc: 'GBAYE0601498' }), buildSong({ key: 'second', isrc: 'USUM71703861' })]

    const response = await postResolve(resolveRequest({ songs }))

    expect((await response.json()).results.map(({ foundBy }: { foundBy: string }) => foundBy)).toEqual(['text', 'text'])
  })

  it('answers a repeated lookup from the cache', async () => {
    await postResolve(resolveRequest({ songs: [buildSong()] }))
    const lookupsAfterFirstResolve = lookupCalls().length

    await postResolve(resolveRequest({ songs: [buildSong()] }))

    expect(lookupCalls()).toHaveLength(lookupsAfterFirstResolve)
  })

  it('asks Lidarr again after a release is requested', async () => {
    await postResolve(resolveRequest({ songs: [buildSong()] }))
    await postRequest(requestRequest({ targets: [buildTarget()] }))
    const lookupsBeforeResolvingAgain = lookupCalls().length

    await postResolve(resolveRequest({ songs: [buildSong()] }))

    expect(lookupCalls().length).toBeGreaterThan(lookupsBeforeResolvingAgain)
  })

  it.each<[string, unknown]>([
    ['no songs', { songs: [] }],
    ['songs not an array', { songs: 'all of them' }],
    ['a missing songs field', {}],
    ['an array body', [buildSong()]],
    ['a null body', null],
    ['a string body', '"songs"'],
    ['an empty key', { songs: [buildSong({ key: '' })] }],
    ['a blank artist', { songs: [buildSong({ artist: '   ' })] }],
    ['an empty title', { songs: [buildSong({ title: '' })] }],
    ['a missing album', { songs: [{ ...buildSong(), album: undefined }] }],
    ['a numeric album', { songs: [{ ...buildSong(), album: 1 }] }],
    ['a numeric isrc', { songs: [{ ...buildSong(), isrc: 123 }] }],
    ['an unknown mode', { songs: [{ ...buildSong(), mode: 'everything' }] }],
    ['a song that is not an object', { songs: ['One More Time'] }],
  ])('returns 400 for %s', async (_label, body) => {
    const response = await postResolve(resolveRequest(body))

    expect(response.status).toBe(400)
  })

  it('returns 400 for invalid JSON', async () => {
    const response = await postResolve(resolveRequest('{not json'))

    expect(response.status).toBe(400)
  })

  it('accepts an empty album', async () => {
    const response = await postResolve(resolveRequest({ songs: [buildSong({ album: '' })] }))

    expect(response.status).toBe(200)
  })

  it('does not call Lidarr for an invalid body', async () => {
    await postResolve(resolveRequest({ songs: [] }))

    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('POST /api/lidarr/request', () => {
  it('requests valid targets', async () => {
    const response = await postRequest(requestRequest({ targets: [buildTarget()] }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ results: [{ foreignAlbumId: albumId, outcome: 'requested' }] })
  })

  it('accepts 100 targets', async () => {
    const response = await postRequest(requestRequest({ targets: Array.from({ length: 100 }, () => buildTarget()) }))

    expect(response.status).toBe(200)
  })

  it.each<[string, unknown]>([
    ['no targets', { targets: [] }],
    ['101 targets', { targets: Array.from({ length: 101 }, () => buildTarget()) }],
    ['targets not an array', { targets: buildTarget() }],
    ['an array body', [buildTarget()]],
    ['a foreign album id that is not a UUID', { targets: [buildTarget({ foreignAlbumId: 'album-mbid' })] }],
    ['a foreign album id with a search prefix', { targets: [buildTarget({ foreignAlbumId: `lidarr:${albumId}` })] }],
    ['an empty root folder', { targets: [buildTarget({ rootFolderPath: '' })] }],
    ['a fractional quality profile id', { targets: [buildTarget({ qualityProfileId: 1.5 })] }],
    ['a string metadata profile id', { targets: [{ ...buildTarget(), metadataProfileId: '2' }] }],
    ['a target that is not an object', { targets: [albumId] }],
  ])('returns 400 for %s', async (_label, body) => {
    const response = await postRequest(requestRequest(body))

    expect(response.status).toBe(400)
  })

  it('returns 400 for invalid JSON', async () => {
    const response = await postRequest(requestRequest('{not json'))

    expect(response.status).toBe(400)
  })

  it.each<[string, Partial<RequestTarget>]>([
    ['root folder', { rootFolderPath: '/elsewhere' }],
    ['quality profile', { qualityProfileId: 99 }],
    ['metadata profile', { metadataProfileId: 99 }],
  ])('returns 400 when the %s is not one of the Lidarr options', async (_label, overrides) => {
    const response = await postRequest(requestRequest({ targets: [buildTarget(overrides)] }))

    expect(response.status).toBe(400)
  })

  it('does not add anything to Lidarr when a target does not match the Lidarr options', async () => {
    await postRequest(requestRequest({ targets: [buildTarget({ qualityProfileId: 99 })] }))

    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('returns 502 lidarr_unauthorised when Lidarr rejects the API key', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 401))

    const response = await postRequest(requestRequest({ targets: [buildTarget()] }))

    expect(response.status).toBe(502)
    expect((await response.json()).error.code).toBe('lidarr_unauthorised')
  })
})

describe('secrets', () => {
  it('no response body contains the API key or URL', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failingWith = (status: number) => async (): Promise<Response> => jsonResponse({}, status)
    const responses: Response[] = []
    const run = async (handler: Handler, request: NextRequest, upstream?: () => Promise<Response>): Promise<void> => {
      fetchMock.mockImplementation(upstream ?? healthyLidarr)
      responses.push(await handler(request))
    }

    await run(getStatus, buildRequest('status'))
    await run(getStatus, buildRequest('status'), failingWith(401))
    await run(getOptions, buildRequest('options'))
    await run(getOptions, buildRequest('options'), failingWith(401))
    await run(getOptions, buildRequest('options'), failingWith(500))
    await run(getOptions, buildRequest('options'), async () => {
      throw new TypeError(`fetch failed for ${lidarrUrl}`)
    })
    await run(getOptions, buildRequest('options'), async () => jsonResponse(null))
    await run(getOptions, buildRequest('options'), leakyUnexpectedFailure)
    await run(getOptions, buildRequest('options', { code: 'wrong-code' }))
    await run(postResolve, resolveRequest({ songs: [buildSong()] }))
    await run(postResolve, resolveRequest({ songs: [buildSong()] }), failingWith(401))
    await run(postResolve, resolveRequest({ songs: [] }))
    await run(postRequest, requestRequest({ targets: [buildTarget()] }))
    await run(postRequest, requestRequest({ targets: [buildTarget()] }), failingWith(401))
    await run(postRequest, requestRequest({ targets: [buildTarget({ rootFolderPath: '/elsewhere' })] }))
    await run(postRequest, requestRequest('{not json'))

    const bodies = (await Promise.all(responses.map((response) => response.text()))).join('\n')
    expect(bodies).not.toContain(apiKey)
    expect(bodies).not.toContain('lidarr.internal')
  })
})
