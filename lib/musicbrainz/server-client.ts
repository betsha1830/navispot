import { createTtlCache } from '@/lib/support/ttl-cache'

export interface MbReleaseGroup {
  id: string
  title: string
  primaryType: 'Album' | 'Single' | 'EP' | 'Other' | null
  firstReleaseDate?: string
}

interface MbRecordingSearchResponse {
  count?: number
  recordings?: {
    isrcs?: string[]
    releases?: {
      date?: string | null
      'release-group'?: {
        id: string
        title: string
        'primary-type'?: string | null
      }
    }[]
  }[]
}

type MbRecording = NonNullable<MbRecordingSearchResponse['recordings']>[number]

export const MUSICBRAINZ_USER_AGENT = 'NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )'

const MUSICBRAINZ_BASE_URL = 'https://musicbrainz.org/ws/2'
const REQUEST_TIMEOUT_MS = 10_000
const RATE_INTERVAL_MS = 1_000
const DEFAULT_RETRY_AFTER_SECONDS = 1
const MAXIMUM_RETRY_AFTER_MS = 10_000
const PAGE_SIZE = 100
const MAXIMUM_PAGES = 5
const ISRCS_PER_REQUEST = 25
const ISRC_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const ISRC_CACHE_MAX_ENTRIES = 2_000
const UNAVAILABLE_MESSAGE = 'MusicBrainz is unavailable'
const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i
const KNOWN_PRIMARY_TYPES = new Set(['Album', 'Single', 'EP', 'Other'])

export const normaliseIsrc = (isrc: string): string => isrc.trim().toUpperCase()

const sleep = (durationMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, durationMs))

export const createRateQueue = (intervalMs: number): (<T>(task: () => Promise<T>) => Promise<T>) => {
  let tail: Promise<unknown> = Promise.resolve()
  let nextStartAt = 0

  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(async (): Promise<T> => {
      const waitMs = nextStartAt - Date.now()
      if (waitMs > 0) {
        await sleep(waitMs)
      }
      nextStartAt = Date.now() + intervalMs

      return task()
    })
    tail = result.catch((): void => undefined)

    return result
  }
}

const enqueueRequest = createRateQueue(RATE_INTERVAL_MS)

const releaseGroupsByIsrcCache = createTtlCache<string, MbReleaseGroup[]>({
  ttlMs: ISRC_CACHE_TTL_MS,
  maxEntries: ISRC_CACHE_MAX_ENTRIES,
})

const buildSearchUrl = (isrcs: string[], offset: number): string =>
  `${MUSICBRAINZ_BASE_URL}/recording?query=${encodeURIComponent(isrcs.map((isrc) => `isrc:${isrc}`).join(' OR '))}&limit=${PAGE_SIZE}&offset=${offset}&fmt=json`

const fetchSearch = (url: string): Promise<Response> =>
  enqueueRequest(() =>
    fetch(url, {
      headers: { 'User-Agent': MUSICBRAINZ_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    }),
  )

const retryAfterMs = (response: Response): number => {
  const seconds = Number.parseInt(response.headers.get('Retry-After') ?? '', 10)

  return (Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_RETRY_AFTER_SECONDS) * 1000
}

const requestWithRetry = async (url: string): Promise<Response> => {
  const response = await fetchSearch(url)
  if (response.status !== 503) {
    return response
  }

  const waitMs = retryAfterMs(response)
  if (waitMs > MAXIMUM_RETRY_AFTER_MS) {
    throw new Error(UNAVAILABLE_MESSAGE)
  }

  await sleep(waitMs)

  return fetchSearch(url)
}

const toPrimaryType = (value: string | null | undefined): MbReleaseGroup['primaryType'] =>
  value ? (KNOWN_PRIMARY_TYPES.has(value) ? (value as MbReleaseGroup['primaryType']) : 'Other') : null

const searchPage = async (isrcs: string[], offset: number): Promise<MbRecordingSearchResponse> => {
  const response = await requestWithRetry(buildSearchUrl(isrcs, offset))

  if (response.status === 404) {
    return { count: 0, recordings: [] }
  }
  if (!response.ok) {
    throw new Error(response.status === 503 ? UNAVAILABLE_MESSAGE : `MusicBrainz responded with status ${response.status}`)
  }

  return (await response.json().catch((): never => {
    throw new Error('MusicBrainz returned an unreadable response')
  })) as MbRecordingSearchResponse
}

const searchRecordings = async (isrcs: string[]): Promise<MbRecording[]> => {
  const recordings: MbRecording[] = []

  for (let page = 0; page < MAXIMUM_PAGES; page += 1) {
    const { count = 0, recordings: pageRecordings = [] } = await searchPage(isrcs, recordings.length)
    recordings.push(...pageRecordings)
    if (pageRecordings.length === 0 || recordings.length >= count) break
  }

  return recordings
}

const mergeReleaseGroups = (groups: Map<string, MbReleaseGroup>, recording: MbRecording): void => {
  for (const { date, 'release-group': group } of recording.releases ?? []) {
    if (!group) {
      continue
    }
    const existing = groups.get(group.id) ?? {
      id: group.id,
      title: group.title,
      primaryType: toPrimaryType(group['primary-type']),
    }
    groups.set(
      group.id,
      date && (!existing.firstReleaseDate || date < existing.firstReleaseDate)
        ? { ...existing, firstReleaseDate: date }
        : existing,
    )
  }
}

const lookUpChunk = async (isrcs: string[]): Promise<Map<string, MbReleaseGroup[]>> => {
  const groupsByIsrc = new Map(isrcs.map((isrc) => [isrc, new Map<string, MbReleaseGroup>()]))

  for (const recording of await searchRecordings(isrcs)) {
    for (const isrc of new Set((recording.isrcs ?? []).map(normaliseIsrc))) {
      const groups = groupsByIsrc.get(isrc)
      if (groups) mergeReleaseGroups(groups, recording)
    }
  }

  return new Map([...groupsByIsrc].map(([isrc, groups]) => [isrc, [...groups.values()]]))
}

/**
 * Looks up the release groups of every given ISRC, searching MusicBrainz for up to 25 ISRCs
 * per request. The result is keyed by the normalised (trimmed, upper case) ISRC and holds an
 * entry for every ISRC given: an empty list when it is malformed or MusicBrainz has no
 * recording for it. Results are cached for 24 hours; failures are not cached and reject.
 */
export const lookupReleaseGroupsByIsrcs = async (isrcs: string[]): Promise<Map<string, MbReleaseGroup[]>> => {
  const requested = [...new Set(isrcs.map(normaliseIsrc))]
  const results = new Map<string, MbReleaseGroup[]>()
  const uncached: string[] = []

  for (const isrc of requested) {
    const cached = ISRC_PATTERN.test(isrc) ? releaseGroupsByIsrcCache.get(isrc) : []
    if (cached) {
      results.set(isrc, cached)
    } else {
      uncached.push(isrc)
    }
  }

  for (let start = 0; start < uncached.length; start += ISRCS_PER_REQUEST) {
    for (const [isrc, groups] of await lookUpChunk(uncached.slice(start, start + ISRCS_PER_REQUEST))) {
      releaseGroupsByIsrcCache.set(isrc, groups)
      results.set(isrc, groups)
    }
  }

  return new Map(requested.map((isrc) => [isrc, results.get(isrc) ?? []]))
}
