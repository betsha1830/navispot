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
 */
export const requestReleases = async (
  targets: RequestTarget[],
  lidarr: LidarrClient,
): Promise<RequestResult[]> => {
  const results: RequestResult[] = []

  for (const target of targets) {
    results.push(
      await requestRelease(target, lidarr).catch(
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
