import { createConcurrencyLimiter } from '@/lib/support/concurrency-limit'
import type { LidarrOptions, RequestTarget } from './types'

export type LidarrErrorKind = 'unreachable' | 'unauthorised' | 'not-found' | 'bad-response'

export class LidarrError extends Error {
  readonly kind: LidarrErrorKind
  readonly status?: number

  constructor(kind: LidarrErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'LidarrError'
    this.kind = kind
    this.status = status
  }
}

export interface LidarrArtist {
  id?: number
  artistName: string
  foreignArtistId: string
  metadataProfileId?: number
}

export interface LidarrAlbum {
  id?: number
  title: string
  foreignAlbumId: string
  albumType: string
  releaseDate?: string
  monitored: boolean
  artist: LidarrArtist
}

export interface LidarrClient {
  getSystemStatus(): Promise<{ version: string }>
  getOptions(): Promise<LidarrOptions>
  lookupAlbums(term: string): Promise<LidarrAlbum[]>
  addAlbum(album: LidarrAlbum, target: RequestTarget): Promise<void>
  setMonitored(albumIds: number[], monitored: boolean): Promise<void>
  searchAlbums(albumIds: number[]): Promise<void>
}

interface LidarrRootFolder {
  path: string
}

interface LidarrQualityProfile {
  id: number
  name: string
}

interface LidarrMetadataProfile {
  id: number
  name: string
  primaryAlbumTypes?: { albumType?: { name?: string }; allowed: boolean }[]
}

const REQUEST_TIMEOUT_MS = 10_000
const TRANSIENT_RETRY_DELAYS_MS = [1_000]
const TRANSIENT_STATUSES = new Set([502, 504])
const MAX_CONCURRENT_ALBUM_LOOKUPS = 6

const limitAlbumLookups = createConcurrencyLimiter(MAX_CONCURRENT_ALBUM_LOOKUPS)

const sleep = (durationMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, durationMs))

const SINGLE_AND_EP_TYPES = new Set(['Single', 'EP'])

const errorForStatus = (status: number): LidarrError => {
  if (status === 401 || status === 403) {
    return new LidarrError('unauthorised', 'Lidarr rejected the API key', status)
  }

  return status === 404
    ? new LidarrError('not-found', 'Lidarr could not find the requested resource', status)
    : new LidarrError('bad-response', `Lidarr responded with status ${status}`, status)
}

const allowsSinglesAndEps = (profile: LidarrMetadataProfile): boolean =>
  (profile.primaryAlbumTypes ?? []).some(
    (item) => item.allowed && SINGLE_AND_EP_TYPES.has(item.albumType?.name ?? ''),
  )

const isTransient = (error: unknown): boolean =>
  error instanceof LidarrError && error.status !== undefined && TRANSIENT_STATUSES.has(error.status)

const withTransientRetries = async <T>(attempt: () => Promise<T>, delay: (durationMs: number) => Promise<void>): Promise<T> => {
  for (const delayMs of TRANSIENT_RETRY_DELAYS_MS) {
    try {
      return await attempt()
    } catch (error) {
      if (!isTransient(error)) {
        throw error
      }
      await delay(delayMs)
    }
  }

  return attempt()
}

export const createLidarrClient = (
  config: { url: string; apiKey: string },
  { delay = sleep }: { delay?: (durationMs: number) => Promise<void> } = {},
): LidarrClient => {
  const send = async (path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> => {
    const response = await fetch(`${config.url}/api/v1${path}`, {
      method: init.method ?? 'GET',
      headers: {
        'X-Api-Key': config.apiKey,
        Accept: 'application/json',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    }).catch((): never => {
      throw new LidarrError('unreachable', 'Lidarr could not be reached')
    })

    if (!response.ok) {
      throw errorForStatus(response.status)
    }

    return response
  }

  const getJson = async <T>(path: string): Promise<T> => {
    const response = await send(path)

    return (await response.json().catch((): never => {
      throw new LidarrError('bad-response', 'Lidarr returned an unreadable response', response.status)
    })) as T
  }

  return {
    getSystemStatus: async (): Promise<{ version: string }> => {
      const { version } = await getJson<{ version: string }>('/system/status')

      return { version }
    },

    getOptions: async (): Promise<LidarrOptions> => {
      const [rootFolders, qualityProfiles, metadataProfiles] = await Promise.all([
        getJson<LidarrRootFolder[]>('/rootfolder'),
        getJson<LidarrQualityProfile[]>('/qualityprofile'),
        getJson<LidarrMetadataProfile[]>('/metadataprofile'),
      ])

      return {
        rootFolders: rootFolders.map(({ path }) => ({ path })),
        qualityProfiles: qualityProfiles.map(({ id, name }) => ({ id, name })),
        metadataProfiles: metadataProfiles.map((profile) => ({
          id: profile.id,
          name: profile.name,
          allowsSinglesAndEps: allowsSinglesAndEps(profile),
        })),
      }
    },

    lookupAlbums: (term: string): Promise<LidarrAlbum[]> =>
      withTransientRetries(
        () => limitAlbumLookups(() => getJson<LidarrAlbum[]>(`/album/lookup?term=${encodeURIComponent(term)}`)),
        delay,
      ),

    addAlbum: async (album: LidarrAlbum, target: RequestTarget): Promise<void> => {
      await send('/album', {
        method: 'POST',
        body: {
          ...album,
          monitored: true,
          anyReleaseOk: true,
          addOptions: { searchForNewAlbum: true },
          artist: {
            ...album.artist,
            qualityProfileId: target.qualityProfileId,
            metadataProfileId: target.metadataProfileId,
            rootFolderPath: target.rootFolderPath,
            monitored: true,
            monitorNewItems: 'none',
            addOptions: { monitor: 'none', searchForMissingAlbums: false },
          },
        },
      })
    },

    setMonitored: async (albumIds: number[], monitored: boolean): Promise<void> => {
      await send('/album/monitor', { method: 'PUT', body: { albumIds, monitored } })
    },

    searchAlbums: async (albumIds: number[]): Promise<void> => {
      await send('/command', { method: 'POST', body: { name: 'AlbumSearch', albumIds } })
    },
  }
}
