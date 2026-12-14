import type { Song } from '@/components/Dashboard/SongsPanel'
import type { ReviewRow } from '@/lib/lidarr/grouping'
import type {
  LidarrOptions,
  ReleaseMode,
  RequestResult,
  RequestTarget,
  ResolveResult,
  SongToResolve,
} from '@/lib/lidarr/types'
import type { LidarrSettings } from '@/lib/settings/lidarr-settings'

export const RESOLVE_BATCH_SIZE = 5

export type ChosenProfiles = Required<Pick<LidarrSettings, 'rootFolderPath' | 'qualityProfileId' | 'metadataProfileId'>>

/**
 * Builds one lookup per distinct Spotify track, keyed by its track id. Songs without a primary
 * artist fall back to the first artist of the joined display string.
 */
export const buildSongsToResolve = (songs: Song[], mode: ReleaseMode): SongToResolve[] =>
  [...new Map(songs.map((song) => [song.spotifyTrackId, song])).values()].map((song) => ({
    key: song.spotifyTrackId,
    ...(song.isrc ? { isrc: song.isrc } : {}),
    artist: song.primaryArtist ?? song.artist.split(', ')[0],
    album: song.album,
    title: song.title,
    mode,
  }))

export const chunk = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))

export const failedResults = (songs: SongToResolve[], error: string): ResolveResult[] =>
  songs.map((song) => ({ key: song.key, release: null, foundBy: null, fellBackToAlbum: false, error }))

/**
 * Replaces the results for the given song keys, placing the new results where the first
 * replaced result was so the row keeps its place in the list.
 */
export const replaceResults = (
  results: ResolveResult[],
  replacedKeys: Set<string>,
  replacements: ResolveResult[],
): ResolveResult[] => {
  const insertAt = results.findIndex((result) => replacedKeys.has(result.key))
  if (insertAt === -1) return [...results, ...replacements]

  return [
    ...results.slice(0, insertAt),
    ...replacements,
    ...results.slice(insertAt).filter((result) => !replacedKeys.has(result.key)),
  ]
}

export const rowId = (row: ReviewRow): string => row.foreignAlbumId ?? `song:${row.songs[0]?.key ?? ''}`

export const isRowSendable = (row: ReviewRow, outcome?: RequestResult): boolean =>
  row.release !== null && !row.release.monitored && !row.error && outcome?.outcome !== 'requested' && outcome?.outcome !== 'already-requested'

/**
 * True when the row is a single or EP whose artist's metadata profile (or, for an artist not yet
 * in Lidarr, the chosen profile) will not fetch singles and EPs.
 */
export const isSinglesWarningNeeded = (
  row: ReviewRow,
  options: LidarrOptions | null,
  chosenMetadataProfileId?: number,
): boolean => {
  if (!row.release || !options || (row.release.releaseType !== 'Single' && row.release.releaseType !== 'EP')) return false
  const profileId = row.release.artistMetadataProfileId ?? chosenMetadataProfileId

  return options.metadataProfiles.some((profile) => profile.id === profileId && !profile.allowsSinglesAndEps)
}

export const getChosenProfiles = (settings: LidarrSettings): ChosenProfiles | null =>
  settings.rootFolderPath && settings.qualityProfileId !== undefined && settings.metadataProfileId !== undefined
    ? {
        rootFolderPath: settings.rootFolderPath,
        qualityProfileId: settings.qualityProfileId,
        metadataProfileId: settings.metadataProfileId,
      }
    : null

export const buildRequestTargets = (foreignAlbumIds: string[], profiles: ChosenProfiles): RequestTarget[] =>
  [...new Set(foreignAlbumIds)].map((foreignAlbumId) => ({ foreignAlbumId, ...profiles }))

export const summariseOutcomes = (results: RequestResult[]): string => {
  const countOf = (outcome: RequestResult['outcome']): number =>
    results.filter((result) => result.outcome === outcome).length

  const requestedCount = countOf('requested')

  return `Requested ${requestedCount} ${requestedCount === 1 ? 'release' : 'releases'}, ${countOf('already-requested')} already requested, ${countOf('failed')} failed`
}
