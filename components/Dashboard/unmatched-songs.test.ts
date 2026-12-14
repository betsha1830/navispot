import { describe, expect, it } from 'vitest'
import { collectUnmatchedSongs } from './unmatched-songs'
import type { PlaylistGroup, Song } from './SongsPanel'

const buildSong = (id: string, exportStatus: Song['exportStatus']): Song => ({
  spotifyTrackId: id,
  title: `Title ${id}`,
  album: `Album ${id}`,
  artist: `Artist ${id}`,
  duration: '3:00',
  exportStatus,
})

const buildGroup = (playlistName: string, songs: Song[]): PlaylistGroup => ({
  playlistId: playlistName,
  playlistName,
  songs,
})

describe('collectUnmatchedSongs', () => {
  it('collects only failed songs with their playlist name, in playlist order', () => {
    const failedInFirst = buildSong('1', 'failed')
    const failedInSecond = buildSong('3', 'failed')

    const unmatched = collectUnmatchedSongs([
      buildGroup('First', [failedInFirst, buildSong('2', 'exported')]),
      buildGroup('Second', [buildSong('4', 'waiting'), failedInSecond]),
    ])

    expect(unmatched).toEqual([
      { song: failedInFirst, playlistName: 'First' },
      { song: failedInSecond, playlistName: 'Second' },
    ])
  })

  it('keeps a track that failed in two playlists once per playlist', () => {
    const unmatched = collectUnmatchedSongs([
      buildGroup('First', [buildSong('1', 'failed')]),
      buildGroup('Second', [buildSong('1', 'failed')]),
    ])

    expect(unmatched.map(({ playlistName }) => playlistName)).toEqual(['First', 'Second'])
  })

  it('returns nothing when no song failed', () => {
    expect(collectUnmatchedSongs([buildGroup('First', [buildSong('1', 'exported')])])).toEqual([])
  })
})
