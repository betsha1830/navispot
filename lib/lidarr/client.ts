import {
  ACCESS_CODE_HEADER,
  type LidarrOptions,
  type LidarrStatus,
  type RequestResult,
  type RequestTarget,
  type ResolveResult,
  type SongToResolve,
} from './types'

const extractErrorMessage = async (response: Response): Promise<string> => {
  const body: unknown = await response.json().catch(() => null)
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message

  return typeof message === 'string' && message ? message : `Lidarr request failed (${response.status})`
}

const lidarrFetch = async <T>(
  path: string,
  accessCode: string,
  init: { body?: unknown; signal?: AbortSignal } = {},
): Promise<T> => {
  const hasBody = init.body !== undefined
  const response = await fetch(path, {
    method: hasBody ? 'POST' : 'GET',
    cache: 'no-store',
    signal: init.signal,
    headers: {
      [ACCESS_CODE_HEADER]: accessCode,
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    },
    body: hasBody ? JSON.stringify(init.body) : undefined,
  })

  if (!response.ok) throw new Error(await extractErrorMessage(response))

  return (await response.json()) as T
}

export const fetchLidarrStatus = (accessCode: string): Promise<LidarrStatus> =>
  lidarrFetch<LidarrStatus>('/api/lidarr/status', accessCode)

export const fetchLidarrOptions = (accessCode: string): Promise<LidarrOptions> =>
  lidarrFetch<LidarrOptions>('/api/lidarr/options', accessCode)

export const resolveSongs = async (
  songs: SongToResolve[],
  accessCode: string,
  signal?: AbortSignal,
): Promise<ResolveResult[]> =>
  (await lidarrFetch<{ results: ResolveResult[] }>('/api/lidarr/resolve', accessCode, { body: { songs }, signal })).results

export const requestReleases = async (
  targets: RequestTarget[],
  accessCode: string,
): Promise<RequestResult[]> =>
  (await lidarrFetch<{ results: RequestResult[] }>('/api/lidarr/request', accessCode, { body: { targets } })).results
