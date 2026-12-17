import { LidarrError, type LidarrClient } from './server-client'
import type { RequestResult, RequestTarget } from './types'

const NOT_FOUND_MESSAGE = 'Lidarr could not find this release'

const UNEXPECTED_RESPONSE_MESSAGE = 'Lidarr returned an unexpected response'

const failureMessageFor = (error: unknown): string => {
  if (error instanceof LidarrError) {
    if (error.kind === 'unauthorised') return "Lidarr rejected NaviSpot's API key"
    if (error.kind === 'unreachable') return 'Lidarr could not be reached'
  }

  return UNEXPECTED_RESPONSE_MESSAGE
}

const albumLocks = new Map<string, Promise<void>>()

/**
 * Runs the task once every earlier task for the same album has settled, so that work on one
 * album never interleaves within this server process. Tasks for different albums run
 * independently. The lock is removed once the last queued task for the album settles.
 */
const withAlbumLock = async <T>(foreignAlbumId: string, task: () => Promise<T>): Promise<T> => {
  const queuedTask = (albumLocks.get(foreignAlbumId) ?? Promise.resolve()).then(task)
  const settled = queuedTask.then(
    (): void => undefined,
    (): void => undefined,
  )
  albumLocks.set(foreignAlbumId, settled)

  try {
    return await queuedTask
  } finally {
    if (albumLocks.get(foreignAlbumId) === settled) albumLocks.delete(foreignAlbumId)
  }
}

const requestRelease = async (target: RequestTarget, lidarr: LidarrClient): Promise<RequestResult> => {
  const { foreignAlbumId } = target
  const album = (await lidarr.lookupAlbums(`lidarr:${foreignAlbumId}`)).find(
    (candidate) => candidate.foreignAlbumId === foreignAlbumId,
  )

  if (!album) return { foreignAlbumId, outcome: 'failed', message: NOT_FOUND_MESSAGE }

  if (album.id === undefined) {
    await lidarr.addAlbum(album, target)

    return { foreignAlbumId, outcome: 'requested' }
  }

  if (album.monitored) return { foreignAlbumId, outcome: 'already-requested' }

  const albumIds = [album.id]
  await lidarr.setMonitored(albumIds, true)
  await lidarr.searchAlbums(albumIds).catch(async (error: unknown): Promise<never> => {
    await lidarr.setMonitored(albumIds, false).catch((): void => undefined)
    throw error
  })

  return { foreignAlbumId, outcome: 'requested' }
}

/**
 * Requests each target from Lidarr, one after another. Lidarr is asked again for every
 * target so that a release added or monitored since it was resolved is not requested twice.
 * A failing target is reported as `failed` with a fixed message and does not stop the rest.
 * When the search for an album this request just monitored fails, the album is unmonitored
 * again (best effort) so that a retry searches for it instead of reporting it as requested.
 * Requests for the same album are serialised within this server process, so one request's
 * rollback cannot undo another's successful request; different albums are not serialised.
 */
export const requestReleases = async (
  targets: RequestTarget[],
  lidarr: LidarrClient,
): Promise<RequestResult[]> => {
  const results: RequestResult[] = []

  for (const target of targets) {
    results.push(
      await withAlbumLock(target.foreignAlbumId, () => requestRelease(target, lidarr)).catch(
        (error: unknown): RequestResult => ({
          foreignAlbumId: target.foreignAlbumId,
          outcome: 'failed',
          message: failureMessageFor(error),
        }),
      ),
    )
  }

  return results
}
