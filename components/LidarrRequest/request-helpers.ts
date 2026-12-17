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

export const RESOLVE_BATCH_SIZE = 10

export const RESOLVE_BATCHES_IN_FLIGHT = 2

export const REQUEST_BATCH_SIZE = 100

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

/**
 * Runs `worker` over the items with at most `concurrency` running at once, starting items in
 * order. No further item starts once the signal is aborted.
 */
export const forEachConcurrently = async <T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> => {
  const queue = [...items]
  const runNext = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined && !signal?.aborted; item = queue.shift()) {
      await worker(item)
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, runNext))
}

export const failedResults = (songs: SongToResolve[], error: string): ResolveResult[] =>
  songs.map((song) => ({ key: song.key, release: null, foundBy: null, fellBackToAlbum: false, error }))

export const failedRequestResults = (targets: RequestTarget[], message: string): RequestResult[] =>
  targets.map((target) => ({ foreignAlbumId: target.foreignAlbumId, outcome: 'failed', message }))

/**
 * Returns the keys of the songs whose resolved release Lidarr already monitors.
 */
export const monitoredSongKeys = (results: ResolveResult[]): string[] =>
  results.filter((result) => result.release?.monitored === true).map((result) => result.key)

export const rowId = (row: ReviewRow): string => row.foreignAlbumId ?? `song:${row.songs[0]?.key ?? ''}`

export const isRowSendable = (row: ReviewRow, outcome?: RequestResult): boolean =>
  row.release !== null && !row.release.monitored && !row.error && outcome?.outcome !== 'requested' && outcome?.outcome !== 'already-requested'

/**
 * True when the row is a single the artist's metadata profile (or, for an artist not yet in
 * Lidarr, the chosen profile) will not fetch singles for, or an EP that profile will not fetch
 * EPs for.
 */
export const isSinglesWarningNeeded = (
  row: ReviewRow,
  options: LidarrOptions | null,
  chosenMetadataProfileId?: number,
): boolean => {
  const releaseType = row.release?.releaseType
  if (!row.release || !options || (releaseType !== 'Single' && releaseType !== 'EP')) return false
  const profileId = row.release.artistMetadataProfileId ?? chosenMetadataProfileId
  const profile = options.metadataProfiles.find(({ id }) => id === profileId)

  return profile !== undefined && !(releaseType === 'Single' ? profile.allowsSingles : profile.allowsEps)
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

/**
 * Returns the keys of every song in the rows whose release Lidarr accepted or already had.
 */
export const requestedSongKeys = (rows: ReviewRow[], results: RequestResult[]): string[] => {
  const acceptedAlbumIds = new Set(
    results
      .filter((result) => result.outcome === 'requested' || result.outcome === 'already-requested')
      .map((result) => result.foreignAlbumId),
  )

  return rows
    .filter((row) => row.foreignAlbumId !== null && acceptedAlbumIds.has(row.foreignAlbumId))
    .flatMap((row) => row.songs.map((song) => song.key))
}

export const summariseOutcomes = (results: RequestResult[]): string => {
  const countOf = (outcome: RequestResult['outcome']): number =>
    results.filter((result) => result.outcome === outcome).length

  const requestedCount = countOf('requested')

  return `Requested ${requestedCount} ${requestedCount === 1 ? 'release' : 'releases'}, ${countOf('already-requested')} already requested, ${countOf('failed')} failed`
}

const pluralise = (count: number, singular: string, plural: string): string =>
  `${count} ${count === 1 ? singular : plural}`

/**
 * Summarises the rows looked up so far, leaving out pending rows and zero counts, for example
 * "2 releases found · 1 release already in Lidarr · 1 song not found · 1 lookup failed".
 */
export const summariseLookups = (rows: ReviewRow[]): string => {
  const settledRows = rows.filter((row) => !row.isPending)
  const failedCount = settledRows.filter((row) => row.error !== undefined).length
  const notFoundCount = settledRows.filter((row) => row.error === undefined && row.release === null).length
  const alreadyInLidarrCount = settledRows.filter((row) => row.release?.monitored === true).length
  const foundCount = settledRows.filter((row) => row.release !== null && row.release.monitored !== true).length

  return [
    foundCount > 0 && `${pluralise(foundCount, 'release', 'releases')} found`,
    alreadyInLidarrCount > 0 && `${pluralise(alreadyInLidarrCount, 'release', 'releases')} already in Lidarr`,
    notFoundCount > 0 && `${pluralise(notFoundCount, 'song', 'songs')} not found`,
    failedCount > 0 && `${pluralise(failedCount, 'lookup', 'lookups')} failed`,
  ]
    .filter(Boolean)
    .join(' · ')
}
