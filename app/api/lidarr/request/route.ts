import { NextResponse, type NextRequest } from 'next/server'
import { clearAlbumLookupCache } from '@/lib/lidarr/lookup-cache'
import { requestReleases } from '@/lib/lidarr/request'
import { invalidBodyResponse, withLidarr } from '@/lib/lidarr/route-guard'
import type { LidarrOptions, RequestTarget } from '@/lib/lidarr/types'

export const dynamic = 'force-dynamic'

const MAX_TARGETS = 100

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isProfileId = (value: unknown): value is number => Number.isInteger(value)

const toTarget = (value: unknown): RequestTarget | null => {
  if (!isRecord(value)) return null

  const { foreignAlbumId, rootFolderPath, qualityProfileId, metadataProfileId } = value

  if (typeof foreignAlbumId !== 'string' || !UUID_PATTERN.test(foreignAlbumId)) return null
  if (typeof rootFolderPath !== 'string' || rootFolderPath === '') return null
  if (!isProfileId(qualityProfileId) || !isProfileId(metadataProfileId)) return null

  return { foreignAlbumId, rootFolderPath, qualityProfileId, metadataProfileId }
}

const parseTargets = (body: unknown): RequestTarget[] | null => {
  if (!isRecord(body) || !Array.isArray(body.targets)) return null
  if (body.targets.length < 1 || body.targets.length > MAX_TARGETS) return null

  const targets = body.targets.map(toTarget)

  return targets.every((target) => target !== null) ? targets : null
}

const matchesOptions = (target: RequestTarget, options: LidarrOptions): boolean =>
  options.rootFolders.some(({ path }) => path === target.rootFolderPath) &&
  options.qualityProfiles.some(({ id }) => id === target.qualityProfileId) &&
  options.metadataProfiles.some(({ id }) => id === target.metadataProfileId)

/**
 * Asks Lidarr to download each confirmed release. Every target must name a MusicBrainz
 * release group id and a root folder, quality profile and metadata profile Lidarr offers.
 * Cached album lookups are cleared afterwards, as their library state may have changed.
 */
export const POST = (request: NextRequest): Promise<Response> =>
  withLidarr(request, async (lidarr) => {
    const targets = parseTargets(await request.json().catch(() => undefined))

    if (!targets) {
      return invalidBodyResponse(
        `Send { targets } with 1 to ${MAX_TARGETS} targets, each with a release group id, root folder, quality profile and metadata profile`,
      )
    }

    const options = await lidarr.getOptions()

    if (!targets.every((target) => matchesOptions(target, options))) {
      return invalidBodyResponse('Every target must use a root folder, quality profile and metadata profile Lidarr offers')
    }

    const results = await requestReleases(targets, lidarr)
    clearAlbumLookupCache()

    return NextResponse.json({ results })
  })
