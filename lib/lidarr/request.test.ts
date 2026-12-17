import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LidarrAlbum, LidarrClient } from './server-client'
import type { RequestTarget } from './types'

let requestReleases: typeof import('./request').requestReleases
let LidarrError: typeof import('./server-client').LidarrError

beforeEach(async () => {
  vi.resetModules()
  ;({ requestReleases } = await import('./request'))
  ;({ LidarrError } = await import('./server-client'))
})

const firstAlbumId = '6f4bbd6d-0b29-4a3a-9b4c-2c1b1f5e0a11'
const secondAlbumId = '7a5ccd7e-1c3a-4b4b-8c5d-3d2c2a6f1b22'
const thirdAlbumId = '8b6dde8f-2d4b-4c5c-9d6e-4e3d3b7a2c33'

const buildTarget = (foreignAlbumId: string = firstAlbumId): RequestTarget => ({
  foreignAlbumId,
  rootFolderPath: '/music',
  qualityProfileId: 1,
  metadataProfileId: 2,
})

const buildAlbum = (overrides: Partial<LidarrAlbum> = {}): LidarrAlbum => ({
  title: 'Discovery',
  foreignAlbumId: firstAlbumId,
  albumType: 'Album',
  monitored: false,
  artist: { artistName: 'Daft Punk', foreignArtistId: 'artist-id' },
  ...overrides,
})

const buildLidarr = (overrides: Partial<LidarrClient> = {}): LidarrClient => ({
  getSystemStatus: vi.fn(),
  getOptions: vi.fn(),
  lookupAlbums: vi.fn().mockResolvedValue([buildAlbum()]),
  addAlbum: vi.fn().mockResolvedValue(undefined),
  setMonitored: vi.fn().mockResolvedValue(undefined),
  searchAlbums: vi.fn().mockResolvedValue(undefined),
  ...overrides,
})

const buildStatefulLidarr = (overrides: Partial<LidarrClient> = {}): { lidarr: LidarrClient; monitoredAlbumIds: Set<number> } => {
  const monitoredAlbumIds = new Set<number>()
  const lidarr = buildLidarr({
    lookupAlbums: vi.fn(async () => [buildAlbum({ id: 42, monitored: monitoredAlbumIds.has(42) })]),
    setMonitored: vi.fn(async (albumIds: number[], monitored: boolean) => {
      albumIds.forEach((albumId) => (monitored ? monitoredAlbumIds.add(albumId) : monitoredAlbumIds.delete(albumId)))
    }),
    ...overrides,
  })

  return { lidarr, monitoredAlbumIds }
}

const unreachable = (): Error => new LidarrError('unreachable', 'Lidarr could not be reached')

const buildLidarrWhoseRollbackFails = (): LidarrClient => {
  const { lidarr } = buildStatefulLidarr({
    searchAlbums: vi.fn().mockRejectedValueOnce(unreachable()).mockResolvedValue(undefined),
  })
  const statefulSetMonitored = vi.mocked(lidarr.setMonitored).getMockImplementation()
  vi.mocked(lidarr.setMonitored).mockImplementation(async (albumIds: number[], monitored: boolean): Promise<void> => {
    if (!monitored) throw unreachable()
    await statefulSetMonitored?.(albumIds, monitored)
  })

  return lidarr
}

const lookupReturningAlbumFor = (overrides: Partial<LidarrAlbum> = {}): LidarrClient['lookupAlbums'] =>
  vi.fn(async (term: string) => [buildAlbum({ foreignAlbumId: term.replace('lidarr:', ''), ...overrides })])

describe('requestReleases', () => {
  it('looks each release up by its Lidarr foreign album id', async () => {
    const lidarr = buildLidarr()

    await requestReleases([buildTarget()], lidarr)

    expect(lidarr.lookupAlbums).toHaveBeenCalledWith(`lidarr:${firstAlbumId}`)
  })

  it('adds a release Lidarr does not have yet and reports it as requested', async () => {
    const lidarr = buildLidarr()

    const results = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.addAlbum).toHaveBeenCalledWith(buildAlbum(), buildTarget())
    expect(results).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'requested' }])
  })

  it('monitors and searches an unmonitored release Lidarr already has and reports it as requested', async () => {
    const lidarr = buildLidarr({ lookupAlbums: vi.fn().mockResolvedValue([buildAlbum({ id: 42 })]) })

    const results = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.setMonitored).toHaveBeenCalledWith([42], true)
    expect(lidarr.searchAlbums).toHaveBeenCalledWith([42])
    expect(lidarr.addAlbum).not.toHaveBeenCalled()
    expect(results).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'requested' }])
  })

  it('reports an already monitored release as already requested without changing it', async () => {
    const lidarr = buildLidarr({
      lookupAlbums: vi.fn().mockResolvedValue([buildAlbum({ id: 42, monitored: true })]),
    })

    const results = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.addAlbum).not.toHaveBeenCalled()
    expect(lidarr.setMonitored).not.toHaveBeenCalled()
    expect(lidarr.searchAlbums).not.toHaveBeenCalled()
    expect(results).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'already-requested' }])
  })

  it('acts on the album whose foreign album id matches exactly', async () => {
    const lidarr = buildLidarr({
      lookupAlbums: vi
        .fn()
        .mockResolvedValue([
          buildAlbum({ foreignAlbumId: secondAlbumId, id: 7, monitored: true }),
          buildAlbum({ id: 42 }),
        ]),
    })

    await requestReleases([buildTarget()], lidarr)

    expect(lidarr.setMonitored).toHaveBeenCalledWith([42], true)
  })

  it('fails a target when no looked-up album matches its foreign album id', async () => {
    const lidarr = buildLidarr({
      lookupAlbums: vi.fn().mockResolvedValue([buildAlbum({ foreignAlbumId: secondAlbumId })]),
    })

    const results = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.addAlbum).not.toHaveBeenCalled()
    expect(results).toEqual([
      { foreignAlbumId: firstAlbumId, outcome: 'failed', message: 'Lidarr could not find this release' },
    ])
  })

  it('unmonitors an album it just monitored when the search fails and reports it as failed', async () => {
    const lidarr = buildLidarr({
      lookupAlbums: vi.fn().mockResolvedValue([buildAlbum({ id: 42 })]),
      searchAlbums: vi.fn().mockRejectedValue(new LidarrError('unreachable', 'Lidarr could not be reached')),
    })

    const results = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.setMonitored).toHaveBeenLastCalledWith([42], false)
    expect(results).toEqual([
      { foreignAlbumId: firstAlbumId, outcome: 'failed', message: 'Lidarr could not be reached' },
    ])
  })

  it('still reports a failed search as failed when unmonitoring the album also fails', async () => {
    const lidarr = buildLidarr({
      lookupAlbums: vi.fn().mockResolvedValue([buildAlbum({ id: 42 })]),
      setMonitored: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new LidarrError('bad-response', 'Lidarr responded with status 500')),
      searchAlbums: vi.fn().mockRejectedValue(new LidarrError('unreachable', 'Lidarr could not be reached')),
    })

    const results = await requestReleases([buildTarget()], lidarr)

    expect(results).toEqual([
      { foreignAlbumId: firstAlbumId, outcome: 'failed', message: 'Lidarr could not be reached' },
    ])
  })

  it('searches again when a release whose search failed is retried', async () => {
    const monitoredAlbumIds = new Set<number>()
    const lidarr = buildLidarr({
      lookupAlbums: vi.fn(async () => [buildAlbum({ id: 42, monitored: monitoredAlbumIds.has(42) })]),
      setMonitored: vi.fn(async (albumIds: number[], monitored: boolean) => {
        albumIds.forEach((albumId) => (monitored ? monitoredAlbumIds.add(albumId) : monitoredAlbumIds.delete(albumId)))
      }),
      searchAlbums: vi
        .fn()
        .mockRejectedValueOnce(new LidarrError('unreachable', 'Lidarr could not be reached'))
        .mockResolvedValueOnce(undefined),
    })
    await requestReleases([buildTarget()], lidarr)

    const retryResults = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.searchAlbums).toHaveBeenCalledTimes(2)
    expect(retryResults).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'requested' }])
  })

  it('keeps an album monitored when a concurrent request for it succeeds after another request failed its search', async () => {
    const { lidarr, monitoredAlbumIds } = buildStatefulLidarr({
      searchAlbums: vi
        .fn()
        .mockImplementationOnce(async (): Promise<void> => {
          await new Promise((resolve) => setTimeout(resolve, 0))
          throw unreachable()
        })
        .mockResolvedValue(undefined),
    })

    const [failedResults, succeededResults] = await Promise.all([
      requestReleases([buildTarget()], lidarr),
      requestReleases([buildTarget()], lidarr),
    ])

    expect(failedResults).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'failed', message: 'Lidarr could not be reached' }])
    expect(succeededResults).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'requested' }])
    expect(monitoredAlbumIds.has(42)).toBe(true)
  })

  it('does not wait for a pending request for a different album', async () => {
    let releaseFirstAlbum: () => void = () => undefined
    const lidarr = buildLidarr({
      lookupAlbums: lookupReturningAlbumFor(),
      addAlbum: vi
        .fn()
        .mockImplementationOnce(() => new Promise<void>((resolve) => (releaseFirstAlbum = resolve)))
        .mockResolvedValue(undefined),
    })
    const firstRequest = requestReleases([buildTarget(firstAlbumId)], lidarr)

    const secondResults = await Promise.race([
      requestReleases([buildTarget(secondAlbumId)], lidarr),
      new Promise<string>((resolve) => setTimeout(() => resolve('blocked'), 50)),
    ])

    expect(secondResults).toEqual([{ foreignAlbumId: secondAlbumId, outcome: 'requested' }])
    releaseFirstAlbum()
    await firstRequest
  })

  it('searches a retried album that stayed monitored because unmonitoring it failed', async () => {
    const lidarr = buildLidarrWhoseRollbackFails()
    await requestReleases([buildTarget()], lidarr)

    const retryResults = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.searchAlbums).toHaveBeenCalledTimes(2)
    expect(retryResults).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'requested' }])
  })

  it('reports an album as already requested once a retried search after a failed rollback succeeds', async () => {
    const lidarr = buildLidarrWhoseRollbackFails()
    await requestReleases([buildTarget()], lidarr)
    await requestReleases([buildTarget()], lidarr)

    const laterResults = await requestReleases([buildTarget()], lidarr)

    expect(lidarr.searchAlbums).toHaveBeenCalledTimes(2)
    expect(laterResults).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'already-requested' }])
  })

  it('fails only the target that throws and still requests the rest', async () => {
    const lidarr = buildLidarr({
      lookupAlbums: lookupReturningAlbumFor(),
      addAlbum: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new LidarrError('unreachable', 'Lidarr could not be reached'))
        .mockResolvedValueOnce(undefined),
    })

    const results = await requestReleases(
      [buildTarget(firstAlbumId), buildTarget(secondAlbumId), buildTarget(thirdAlbumId)],
      lidarr,
    )

    expect(results).toEqual([
      { foreignAlbumId: firstAlbumId, outcome: 'requested' },
      { foreignAlbumId: secondAlbumId, outcome: 'failed', message: 'Lidarr could not be reached' },
      { foreignAlbumId: thirdAlbumId, outcome: 'requested' },
    ])
  })

  it.each([
    ['unauthorised', "Lidarr rejected NaviSpot's API key"],
    ['unreachable', 'Lidarr could not be reached'],
    ['not-found', 'Lidarr returned an unexpected response'],
    ['bad-response', 'Lidarr returned an unexpected response'],
  ] as const)('uses a fixed failure message for a %s Lidarr error', async (kind, message) => {
    const lidarr = buildLidarr({
      lookupAlbums: vi.fn().mockRejectedValue(new LidarrError(kind, 'http://lidarr.internal:8686 secret-key')),
    })

    const results = await requestReleases([buildTarget()], lidarr)

    expect(results).toEqual([{ foreignAlbumId: firstAlbumId, outcome: 'failed', message }])
  })

  it('does not expose the message of an unexpected error', async () => {
    const lidarr = buildLidarr({
      addAlbum: vi.fn().mockRejectedValue(new Error('fetch http://lidarr.internal:8686?apikey=secret-key')),
    })

    const results = await requestReleases([buildTarget()], lidarr)

    expect(results).toEqual([
      { foreignAlbumId: firstAlbumId, outcome: 'failed', message: 'Lidarr returned an unexpected response' },
    ])
  })

  it('requests targets one after another', async () => {
    const order: string[] = []
    const lidarr = buildLidarr({
      lookupAlbums: lookupReturningAlbumFor(),
      addAlbum: vi.fn(async (album: LidarrAlbum) => {
        order.push(`start:${album.foreignAlbumId}`)
        await Promise.resolve()
        order.push(`end:${album.foreignAlbumId}`)
      }),
    })

    await requestReleases([buildTarget(firstAlbumId), buildTarget(secondAlbumId)], lidarr)

    expect(order).toEqual([
      `start:${firstAlbumId}`,
      `end:${firstAlbumId}`,
      `start:${secondAlbumId}`,
      `end:${secondAlbumId}`,
    ])
  })
})
