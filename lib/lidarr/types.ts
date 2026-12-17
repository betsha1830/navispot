export const ACCESS_CODE_HEADER = 'X-NaviSpot-Lidarr-Code'

export type ReleaseMode = 'full-release' | 'single'

export type ReleaseType = 'Album' | 'Single' | 'EP' | 'Other'

export interface SongToResolve {
  key: string
  isrc?: string
  artist: string
  album: string
  title: string
  mode: ReleaseMode
}

export interface ResolvedRelease {
  foreignAlbumId: string
  title: string
  artistName: string
  foreignArtistId: string
  releaseType: ReleaseType
  year?: number
  lidarrAlbumId?: number
  monitored?: boolean
  artistMetadataProfileId?: number
}

export interface ResolveResult {
  key: string
  release: ResolvedRelease | null
  foundBy: 'isrc' | 'text' | null
  fellBackToAlbum: boolean
  error?: string
}

export interface LidarrOptions {
  rootFolders: { path: string }[]
  qualityProfiles: { id: number; name: string }[]
  metadataProfiles: { id: number; name: string; allowsSingles: boolean; allowsEps: boolean }[]
}

export interface RequestTarget {
  foreignAlbumId: string
  rootFolderPath: string
  qualityProfileId: number
  metadataProfileId: number
}

export interface RequestResult {
  foreignAlbumId: string
  outcome: 'requested' | 'already-requested' | 'failed'
  message?: string
}

export interface LidarrStatus {
  enabled: boolean
  authorised: boolean
  reachable?: boolean
  version?: string
}
