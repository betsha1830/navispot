export interface MbReleaseGroup {
  id: string
  title: string
  primaryType: 'Album' | 'Single' | 'EP' | 'Other' | null
  firstReleaseDate?: string
}

interface MbRecordingSearchResponse {
  recordings?: {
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

export const MUSICBRAINZ_USER_AGENT = 'NaviSpot/0.1.0 ( https://github.com/betsha1830/navispot )'

const MUSICBRAINZ_BASE_URL = 'https://musicbrainz.org/ws/2'
const REQUEST_TIMEOUT_MS = 10_000
const RATE_INTERVAL_MS = 1_000
const DEFAULT_RETRY_AFTER_SECONDS = 1
const MAXIMUM_RETRY_AFTER_MS = 10_000
const UNAVAILABLE_MESSAGE = 'MusicBrainz is unavailable'
const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i
const KNOWN_PRIMARY_TYPES = new Set(['Album', 'Single', 'EP', 'Other'])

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

const fetchIsrc = (isrc: string): Promise<Response> =>
  enqueueRequest(() =>
    fetch(`${MUSICBRAINZ_BASE_URL}/recording?query=${encodeURIComponent(`isrc:${isrc}`)}&fmt=json`, {
      headers: { 'User-Agent': MUSICBRAINZ_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    }),
  )

const retryAfterMs = (response: Response): number => {
  const seconds = Number.parseInt(response.headers.get('Retry-After') ?? '', 10)

  return (Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_RETRY_AFTER_SECONDS) * 1000
}

const requestWithRetry = async (isrc: string): Promise<Response> => {
  const response = await fetchIsrc(isrc)
  if (response.status !== 503) {
    return response
  }

  const waitMs = retryAfterMs(response)
  if (waitMs > MAXIMUM_RETRY_AFTER_MS) {
    throw new Error(UNAVAILABLE_MESSAGE)
  }

  await sleep(waitMs)

  return fetchIsrc(isrc)
}

const toPrimaryType = (value: string | null | undefined): MbReleaseGroup['primaryType'] =>
  value ? (KNOWN_PRIMARY_TYPES.has(value) ? (value as MbReleaseGroup['primaryType']) : 'Other') : null

export const lookupReleaseGroupsByIsrc = async (isrc: string): Promise<MbReleaseGroup[]> => {
  if (!ISRC_PATTERN.test(isrc)) {
    return []
  }

  const response = await requestWithRetry(isrc)

  if (response.status === 404) {
    return []
  }
  if (!response.ok) {
    throw new Error(response.status === 503 ? UNAVAILABLE_MESSAGE : `MusicBrainz responded with status ${response.status}`)
  }

  const body = (await response.json().catch((): never => {
    throw new Error('MusicBrainz returned an unreadable response')
  })) as MbRecordingSearchResponse

  const groups = new Map<string, MbReleaseGroup>()
  for (const recording of body.recordings ?? []) {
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

  return [...groups.values()]
}
