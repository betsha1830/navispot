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

  describe('lookupReleaseGroupsByIsrc', () => {
    it('searches recordings by ISRC', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ recordings: [] }))

      await client.lookupReleaseGroupsByIsrc('GBAYE0601498')

      expect(fetchMock.mock.calls[0][0]).toBe('https://musicbrainz.org/ws/2/recording?query=isrc%3AGBAYE0601498&fmt=json')
    })

    it('sends the user agent', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ recordings: [] }))

      await client.lookupReleaseGroupsByIsrc('GBAYE0601498')

      expect(fetchMock.mock.calls[0][1].headers).toMatchObject({
        'User-Agent': 'NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )',
        Accept: 'application/json',
      })
    })

    it('exports the user agent constant', () => {
      expect(client.MUSICBRAINZ_USER_AGENT).toBe('NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )')
    })

    it('returns a release group shared by two recordings once', async () => {
      const sharedGroup = { id: 'group-1', title: 'Shared', 'primary-type': 'Album' }
      fetchMock.mockResolvedValue(
        jsonResponse({
          recordings: [
            { id: 'rec-1', title: 'Song', releases: [release(sharedGroup, '2006-05-01')] },
            { id: 'rec-2', title: 'Song', releases: [release(sharedGroup), release({ id: 'group-2', title: 'Other', 'primary-type': 'Single' })] },
          ],
        }),
      )

      const groups = await client.lookupReleaseGroupsByIsrc('GBAYE0601498')

      expect(groups).toEqual([
        { id: 'group-1', title: 'Shared', primaryType: 'Album', firstReleaseDate: '2006-05-01' },
        { id: 'group-2', title: 'Other', primaryType: 'Single' },
      ])
    })

    it('maps unknown primary types to Other and missing ones to null', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          recordings: [
            {
              id: 'rec-1',
              title: 'Song',
              releases: [
                release({ id: 'group-1', title: 'A', 'primary-type': 'Broadcast' }),
                release({ id: 'group-2', title: 'B' }),
              ],
            },
          ],
        }),
      )

      const groups = await client.lookupReleaseGroupsByIsrc('GBAYE0601498')

      expect(groups.map((group) => group.primaryType)).toEqual(['Other', null])
    })

    it('uses the earliest release date seen for a release group', async () => {
      const group = { id: 'group-1', title: 'Shared', 'primary-type': 'Album' }
      fetchMock.mockResolvedValue(
        jsonResponse({
          recordings: [
            { id: 'rec-1', title: 'Song', releases: [release(group, '2010-02-03'), release(group)] },
            { id: 'rec-2', title: 'Song', releases: [release(group, '2006-05-01'), release(group, '2008')] },
          ],
        }),
      )

      const [found] = await client.lookupReleaseGroupsByIsrc('GBAYE0601498')

      expect(found.firstReleaseDate).toBe('2006-05-01')
    })

    it('omits an empty first release date', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          recordings: [{ id: 'rec-1', title: 'Song', releases: [release({ id: 'g', title: 'A', 'primary-type': 'EP' }, '')] }],
        }),
      )

      const [group] = await client.lookupReleaseGroupsByIsrc('GBAYE0601498')

      expect(group).not.toHaveProperty('firstReleaseDate')
    })

    it('returns an empty list on a 404', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 404 }))

      await expect(client.lookupReleaseGroupsByIsrc('GBAYE0601498')).resolves.toEqual([])
    })

    it('retries once after the Retry-After delay on a 503', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': '2' } }))
        .mockResolvedValueOnce(
          jsonResponse({ recordings: [{ id: 'r', title: 'S', releases: [release({ id: 'g', title: 'A', 'primary-type': 'Album' })] }] }),
        )

      const lookup = client.lookupReleaseGroupsByIsrc('GBAYE0601498')
      await vi.advanceTimersByTimeAsync(1999)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)

      await expect(lookup).resolves.toHaveLength(1)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('waits one second when Retry-After is unparseable', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': 'soon' } }))
        .mockResolvedValueOnce(jsonResponse({ recordings: [] }))

      const lookup = client.lookupReleaseGroupsByIsrc('GBAYE0601498')
      await vi.advanceTimersByTimeAsync(999)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)

      await expect(lookup).resolves.toEqual([])
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('throws when the retry also returns 503', async () => {
      fetchMock.mockImplementation(async () => new Response('', { status: 503, headers: { 'Retry-After': '1' } }))

      const lookup = client.lookupReleaseGroupsByIsrc('GBAYE0601498')
      const failure = expect(lookup).rejects.toThrow('MusicBrainz is unavailable')
      await vi.advanceTimersByTimeAsync(2000)

      await failure
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('throws without waiting when Retry-After asks for more than ten seconds', async () => {
      fetchMock.mockResolvedValue(new Response('', { status: 503, headers: { 'Retry-After': '120' } }))

      await expect(client.lookupReleaseGroupsByIsrc('GBAYE0601498')).rejects.toThrow('MusicBrainz is unavailable')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('waits the full Retry-After when it is exactly ten seconds', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': '10' } }))
        .mockResolvedValueOnce(jsonResponse({ recordings: [] }))

      const lookup = client.lookupReleaseGroupsByIsrc('GBAYE0601498')
      await vi.advanceTimersByTimeAsync(10_000)

      await expect(lookup).resolves.toEqual([])
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('rejects when the request times out', async () => {
      fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))

      await expect(client.lookupReleaseGroupsByIsrc('GBAYE0601498')).rejects.toThrow('The operation timed out.')
    })

    it('rejects on a network error', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'))

      await expect(client.lookupReleaseGroupsByIsrc('GBAYE0601498')).rejects.toThrow('fetch failed')
    })

    it('rejects with the status on a 500', async () => {
      fetchMock.mockResolvedValue(new Response('', { status: 500 }))

      await expect(client.lookupReleaseGroupsByIsrc('GBAYE0601498')).rejects.toThrow('MusicBrainz responded with status 500')
    })

    it('does not call fetch for an invalid ISRC', async () => {
      const groups = await client.lookupReleaseGroupsByIsrc('nope')

      expect(groups).toEqual([])
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})
