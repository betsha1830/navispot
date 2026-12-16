import type { SpotifyTrack } from '@/types/spotify'
import { trackKey } from '@/lib/spotify/track-identity'

export interface SongIdentity {
  spotifyTrackId: string
  isrc?: string
  primaryArtist?: string
}

const normaliseIsrc = (isrc?: string): string | undefined =>
  isrc?.replace(/[\s-]/g, '').toUpperCase() || undefined

/**
 * Extracts the identifiers of a song: its track key (the same key the matcher and the export
 * cache use, which also identifies the song when it is sent to Lidarr) and the identifiers it
 * needs to be resolved to a release. The ISRC is uppercased with hyphens and spaces removed.
 */
export const songIdentity = (track: SpotifyTrack): SongIdentity => ({
  spotifyTrackId: trackKey(track),
  isrc: normaliseIsrc(track.external_ids?.isrc),
  primaryArtist: track.artists?.[0]?.name,
})
