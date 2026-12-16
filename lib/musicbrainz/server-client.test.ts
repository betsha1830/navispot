// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type ClientModule = typeof import('./server-client')

const jsonResponse = (body: unknown, init: ResponseInit = {}): Response =>
  new Response(JSON.stringify(body), { status: 200, ...init })

const release = (releaseGroup: Record<string, unknown>, date?: string): Record<string, unknown> => ({
  id: 'release-id',
  title: 'Release',
  ...(date === undefined ? {} : { date }),
  'release-group': releaseGroup,
})

describe('musicbrainz server client', () => {
  let client: ClientModule
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    client = await import('./server-client')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  describe('createRateQueue', () => {
    it('starts queued tasks at least the interval apart', async () => {
      const enqueue = client.createRateQueue(1000)
      const startTimes: number[] = []
      const startedAt = Date.now()

      const results = Promise.all(
        [0, 1, 2].map(() => enqueue(async (): Promise<void> => void startTimes.push(Date.now() - startedAt))),
      )
      await vi.advanceTimersByTimeAsync(2000)
      await results

      expect(startTimes).toEqual([0, 1000, 2000])
    })

    it('keeps running later tasks after an earlier task rejects', async () => {
      const enqueue = client.createRateQueue(1000)

      const failing = enqueue((): Promise<never> => Promise.reject(new Error('boom')))
      const failure = expect(failing).rejects.toThrow('boom')
      const following = enqueue(async (): Promise<string> => 'still running')
      await vi.advanceTimersByTimeAsync(1000)

      await failure
      await expect(following).resolves.toBe('still running')
    })
  })

  describe('lookupReleaseGroupsByIsrcs', () => {
    const firstIsrc = 'GBAYE0601498'
    const secondIsrc = 'USUM71703861'

    const recording = (isrcs: string[], releases: Record<string, unknown>[]): Record<string, unknown> => ({
      id: `rec-${isrcs.join('-')}`,
      title: 'Song',
      isrcs,
      releases,
    })

    const searchResponse = (recordings: Record<string, unknown>[], count = recordings.length): Response =>
      jsonResponse({ count, recordings })

    const requestedQuery = (callIndex: number): URLSearchParams =>
      new URL(String(fetchMock.mock.calls[callIndex][0])).searchParams

    it('searches every ISRC in one request joined with OR', async () => {
      fetchMock.mockResolvedValue(searchResponse([]))

      await client.lookupReleaseGroupsByIsrcs([firstIsrc, secondIsrc])

      expect(fetchMock.mock.calls[0][0]).toBe(
        'https://musicbrainz.org/ws/2/recording?query=isrc%3AGBAYE0601498%20OR%20isrc%3AUSUM71703861&limit=100&offset=0&fmt=json',
      )
    })

    it('searches at most 25 ISRCs per request', async () => {
      fetchMock.mockImplementation(async () => searchResponse([]))
      const isrcs = Array.from({ length: 30 }, (_, index) => `GBAYE06${String(index).padStart(5, '0')}`)

      const lookup = client.lookupReleaseGroupsByIsrcs(isrcs)
      await vi.advanceTimersByTimeAsync(1000)
      await lookup

      expect([0, 1].map((callIndex) => requestedQuery(callIndex).get('query')?.split(' OR ').length)).toEqual([25, 5])
    })

    it('sends the user agent', async () => {
      fetchMock.mockResolvedValue(searchResponse([]))

      await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(fetchMock.mock.calls[0][1].headers).toMatchObject({
        'User-Agent': 'NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )',
        Accept: 'application/json',
      })
    })

    it('exports the user agent constant', () => {
      expect(client.MUSICBRAINZ_USER_AGENT).toBe('NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )')
    })

    it('maps each recording back to the ISRC it carries', async () => {
      fetchMock.mockResolvedValue(
        searchResponse([
          recording([firstIsrc], [release({ id: 'group-1', title: 'First', 'primary-type': 'Album' })]),
          recording([secondIsrc], [release({ id: 'group-2', title: 'Second', 'primary-type': 'Single' })]),
        ]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc, secondIsrc])

      expect(Object.fromEntries([...groups].map(([isrc, found]) => [isrc, found.map(({ id }) => id)]))).toEqual({
        [firstIsrc]: ['group-1'],
        [secondIsrc]: ['group-2'],
      })
    })

    it('keys results by the upper case ISRC', async () => {
      fetchMock.mockResolvedValue(
        searchResponse([recording([firstIsrc.toLowerCase()], [release({ id: 'group-1', title: 'First', 'primary-type': 'Album' })])]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([` ${firstIsrc.toLowerCase()} `])

      expect(groups.get(firstIsrc)?.map(({ id }) => id)).toEqual(['group-1'])
    })

    it('ignores ISRCs on a recording that were not asked for', async () => {
      fetchMock.mockResolvedValue(
        searchResponse([recording([firstIsrc, secondIsrc], [release({ id: 'group-1', title: 'First', 'primary-type': 'Album' })])]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect([...groups.keys()]).toEqual([firstIsrc])
    })

    it('maps an ISRC with no recordings to an empty list', async () => {
      fetchMock.mockResolvedValue(
        searchResponse([recording([firstIsrc], [release({ id: 'group-1', title: 'First', 'primary-type': 'Album' })])]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc, secondIsrc])

      expect(groups.get(secondIsrc)).toEqual([])
    })

    it('returns a release group shared by two recordings of one ISRC once', async () => {
      const sharedGroup = { id: 'group-1', title: 'Shared', 'primary-type': 'Album' }
      fetchMock.mockResolvedValue(
        searchResponse([
          recording([firstIsrc], [release(sharedGroup, '2006-05-01')]),
          recording([firstIsrc], [release(sharedGroup), release({ id: 'group-2', title: 'Other', 'primary-type': 'Single' })]),
        ]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(groups.get(firstIsrc)).toEqual([
        { id: 'group-1', title: 'Shared', primaryType: 'Album', firstReleaseDate: '2006-05-01' },
        { id: 'group-2', title: 'Other', primaryType: 'Single' },
      ])
    })

    it('maps unknown primary types to Other and missing ones to null', async () => {
      fetchMock.mockResolvedValue(
        searchResponse([
          recording(
            [firstIsrc],
            [release({ id: 'group-1', title: 'A', 'primary-type': 'Broadcast' }), release({ id: 'group-2', title: 'B' })],
          ),
        ]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(groups.get(firstIsrc)?.map((group) => group.primaryType)).toEqual(['Other', null])
    })

    it('uses the earliest release date seen for a release group', async () => {
      const group = { id: 'group-1', title: 'Shared', 'primary-type': 'Album' }
      fetchMock.mockResolvedValue(
        searchResponse([
          recording([firstIsrc], [release(group, '2010-02-03'), release(group)]),
          recording([firstIsrc], [release(group, '2006-05-01'), release(group, '2008')]),
        ]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(groups.get(firstIsrc)?.[0].firstReleaseDate).toBe('2006-05-01')
    })

    it('omits an empty first release date', async () => {
      fetchMock.mockResolvedValue(
        searchResponse([recording([firstIsrc], [release({ id: 'g', title: 'A', 'primary-type': 'EP' }, '')])]),
      )

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(groups.get(firstIsrc)?.[0]).not.toHaveProperty('firstReleaseDate')
    })

    it('fetches the next page when MusicBrainz counts more recordings than it returned', async () => {
      fetchMock
        .mockResolvedValueOnce(
          searchResponse([recording([firstIsrc], [release({ id: 'group-1', title: 'First', 'primary-type': 'Album' })])], 2),
        )
        .mockResolvedValueOnce(
          searchResponse([recording([secondIsrc], [release({ id: 'group-2', title: 'Second', 'primary-type': 'Album' })])], 2),
        )

      const lookup = client.lookupReleaseGroupsByIsrcs([firstIsrc, secondIsrc])
      await vi.advanceTimersByTimeAsync(1000)
      const groups = await lookup

      expect(requestedQuery(1).get('offset')).toBe('1')
      expect(groups.get(secondIsrc)?.map(({ id }) => id)).toEqual(['group-2'])
    })

    it('stops paging when a page returns no recordings', async () => {
      fetchMock.mockResolvedValueOnce(searchResponse([], 5))

      await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('answers a repeated ISRC from the cache', async () => {
      fetchMock.mockImplementation(async () =>
        searchResponse([recording([firstIsrc], [release({ id: 'group-1', title: 'First', 'primary-type': 'Album' })])]),
      )
      await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(groups.get(firstIsrc)?.map(({ id }) => id)).toEqual(['group-1'])
    })

    it('searches only the ISRCs that are not cached', async () => {
      fetchMock.mockImplementation(async () => searchResponse([]))
      await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      const lookup = client.lookupReleaseGroupsByIsrcs([firstIsrc, secondIsrc])
      await vi.advanceTimersByTimeAsync(1000)
      await lookup

      expect(requestedQuery(1).get('query')).toBe(`isrc:${secondIsrc}`)
    })

    it('searches an ISRC again once its cached result is a day old', async () => {
      fetchMock.mockImplementation(async () => searchResponse([]))
      await client.lookupReleaseGroupsByIsrcs([firstIsrc])
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)

      await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('does not cache a failed lookup', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 500 })).mockResolvedValueOnce(searchResponse([]))
      await client.lookupReleaseGroupsByIsrcs([firstIsrc]).catch((): void => undefined)

      const lookup = client.lookupReleaseGroupsByIsrcs([firstIsrc])
      await vi.advanceTimersByTimeAsync(1000)
      await lookup

      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('maps every ISRC to an empty list on a 404', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 404 }))

      const groups = await client.lookupReleaseGroupsByIsrcs([firstIsrc])

      expect(groups.get(firstIsrc)).toEqual([])
    })

    it('retries once after the Retry-After delay on a 503', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': '2' } }))
        .mockResolvedValueOnce(
          searchResponse([recording([firstIsrc], [release({ id: 'g', title: 'A', 'primary-type': 'Album' })])]),
        )

      const lookup = client.lookupReleaseGroupsByIsrcs([firstIsrc])
      await vi.advanceTimersByTimeAsync(1999)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)

      expect((await lookup).get(firstIsrc)).toHaveLength(1)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('waits one second when Retry-After is unparseable', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': 'soon' } }))
        .mockResolvedValueOnce(searchResponse([]))

      const lookup = client.lookupReleaseGroupsByIsrcs([firstIsrc])
      await vi.advanceTimersByTimeAsync(999)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)

      await lookup
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('throws when the retry also returns 503', async () => {
      fetchMock.mockImplementation(async () => new Response('', { status: 503, headers: { 'Retry-After': '1' } }))

      const lookup = client.lookupReleaseGroupsByIsrcs([firstIsrc])
      const failure = expect(lookup).rejects.toThrow('MusicBrainz is unavailable')
      await vi.advanceTimersByTimeAsync(2000)

      await failure
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('throws without waiting when Retry-After asks for more than ten seconds', async () => {
      fetchMock.mockResolvedValue(new Response('', { status: 503, headers: { 'Retry-After': '120' } }))

      await expect(client.lookupReleaseGroupsByIsrcs([firstIsrc])).rejects.toThrow('MusicBrainz is unavailable')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('waits the full Retry-After when it is exactly ten seconds', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': '10' } }))
        .mockResolvedValueOnce(searchResponse([]))

      const lookup = client.lookupReleaseGroupsByIsrcs([firstIsrc])
      await vi.advanceTimersByTimeAsync(10_000)

      await lookup
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('rejects when the request times out', async () => {
      fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))

      await expect(client.lookupReleaseGroupsByIsrcs([firstIsrc])).rejects.toThrow('The operation timed out.')
    })

    it('rejects on a network error', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'))

      await expect(client.lookupReleaseGroupsByIsrcs([firstIsrc])).rejects.toThrow('fetch failed')
    })

    it('rejects with the status on a 500', async () => {
      fetchMock.mockResolvedValue(new Response('', { status: 500 }))

      await expect(client.lookupReleaseGroupsByIsrcs([firstIsrc])).rejects.toThrow('MusicBrainz responded with status 500')
    })

    it('maps an invalid ISRC to an empty list without calling fetch', async () => {
      const groups = await client.lookupReleaseGroupsByIsrcs(['nope'])

      expect(groups.get('NOPE')).toEqual([])
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})
