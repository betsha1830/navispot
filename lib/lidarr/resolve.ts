import type { lookupReleaseGroupsByIsrc } from '@/lib/musicbrainz/server-client'
import { buildTextTerm, pickLidarrAlbum, pickReleaseGroup } from './release-selection'
import { LidarrError, type LidarrAlbum, type LidarrClient } from './server-client'
import type { ReleaseType, ResolvedRelease, ResolveResult, SongToResolve } from './types'

interface ResolverDependencies {
  lidarr: LidarrClient
  lookupIsrc: typeof lookupReleaseGroupsByIsrc
}

interface Found {
  album: LidarrAlbum
  fellBackToAlbum: boolean
}

const UNEXPECTED_RESPONSE_MESSAGE = 'Lidarr returned an unexpected response'

const RELEASE_TYPES: Record<string, ReleaseType> = {
  album: 'Album',
  single: 'Single',
  ep: 'EP',
}

const toReleaseType = (albumType: string): ReleaseType =>
  RELEASE_TYPES[albumType.toLowerCase()] ?? 'Other'

const toYear = (releaseDate?: string): number | undefined => {
  const year = /^\d{4}/.exec(releaseDate ?? '')?.[0]

  return year === undefined ? undefined : Number(year)
}

const toResolvedRelease = ({ album }: Found): ResolvedRelease => {
  const year = toYear(album.releaseDate)

  return {
    foreignAlbumId: album.foreignAlbumId,
    title: album.title,
    artistName: album.artist.artistName,
    foreignArtistId: album.artist.foreignArtistId,
    releaseType: toReleaseType(album.albumType),
    ...(year === undefined ? {} : { year }),
    ...(album.id === undefined
      ? {}
      : { lidarrAlbumId: album.id, monitored: album.monitored }),
    ...(album.artist.id === undefined || album.artist.metadataProfileId === undefined
      ? {}
      : { artistMetadataProfileId: album.artist.metadataProfileId }),
  }
}

const errorMessageFor = (error: unknown): string => {
  if (error instanceof LidarrError) {
    if (error.kind === 'unauthorised') return "Lidarr rejected NaviSpot's API key"
    if (error.kind === 'unreachable') return 'Lidarr could not be reached'
  }

  return UNEXPECTED_RESPONSE_MESSAGE
}

const findByIsrc = async (
  song: SongToResolve,
  { lidarr, lookupIsrc }: ResolverDependencies,
): Promise<Found | null> => {
  if (!song.isrc) return null

  try {
    const selection = pickReleaseGroup(await lookupIsrc(song.isrc), song)
    if (!selection) return null

    const album = (await lidarr.lookupAlbums(`lidarr:${selection.group.id}`)).find(
      ({ foreignAlbumId }) => foreignAlbumId === selection.group.id,
    )

    return album ? { album, fellBackToAlbum: selection.fellBackToAlbum } : null
  } catch {
    return null
  }
}

const findByText = async (song: SongToResolve, { lidarr }: ResolverDependencies): Promise<Found | null> => {
  const match = pickLidarrAlbum(await lidarr.lookupAlbums(buildTextTerm(song, song.mode)), song)
  if (song.mode !== 'single' || (match && !match.fellBackToAlbum)) return match

  const fullRelease = pickLidarrAlbum(await lidarr.lookupAlbums(buildTextTerm(song, 'full-release')), {
    ...song,
    mode: 'full-release',
  })

  return fullRelease ? { album: fullRelease.album, fellBackToAlbum: true } : match
}

export const resolveSong = async (
  song: SongToResolve,
  dependencies: ResolverDependencies,
): Promise<ResolveResult> => {
  try {
    const isrcMatch = await findByIsrc(song, dependencies)
    const found = isrcMatch ?? (await findByText(song, dependencies))

    return found
      ? {
          key: song.key,
          release: toResolvedRelease(found),
          foundBy: isrcMatch ? 'isrc' : 'text',
          fellBackToAlbum: found.fellBackToAlbum,
        }
      : { key: song.key, release: null, foundBy: null, fellBackToAlbum: false }
  } catch (error) {
    return {
      key: song.key,
      release: null,
      foundBy: null,
      fellBackToAlbum: false,
      error: errorMessageFor(error),
    }
  }
}
