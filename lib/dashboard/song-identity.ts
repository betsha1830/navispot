import type { SpotifyTrack } from '@/types/spotify'

export interface SongIdentity {
  isrc?: string
  primaryArtist?: string
}

const normaliseIsrc = (isrc?: string): string | undefined =>
  isrc?.replace(/[\s-]/g, '').toUpperCase() || undefined

/**
 * Extracts the identifiers a song needs to be resolved to a release. The ISRC is uppercased
 * with hyphens and spaces removed.
 */
export const songIdentity = (track: SpotifyTrack): SongIdentity => ({
  isrc: normaliseIsrc(track.external_ids?.isrc),
  primaryArtist: track.artists?.[0]?.name,
})
