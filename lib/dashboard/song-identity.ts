import type { SpotifyTrack } from '@/types/spotify'

export interface SongIdentity {
  isrc?: string
  primaryArtist?: string
}

/**
 * Extracts the identifiers a song needs to be resolved to a release.
 */
export const songIdentity = (track: SpotifyTrack): SongIdentity => ({
  isrc: track.external_ids?.isrc,
  primaryArtist: track.artists?.[0]?.name,
})
