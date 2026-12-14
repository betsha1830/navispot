import type { PlaylistGroup, Song } from './SongsPanel'

export interface UnmatchedSong {
  song: Song
  playlistName: string
}

/**
 * Collects the songs that failed to match, in playlist order, with the playlist each came from.
 * A track that failed in several playlists appears once per playlist.
 */
export const collectUnmatchedSongs = (playlistGroups: PlaylistGroup[]): UnmatchedSong[] =>
  playlistGroups.flatMap(({ playlistName, songs }) =>
    songs.filter((song) => song.exportStatus === 'failed').map((song) => ({ song, playlistName })),
  )
