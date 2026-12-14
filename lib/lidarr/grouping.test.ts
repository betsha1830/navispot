import { describe, it, expect } from 'vitest'
import { groupResolvedSongs } from './grouping'
import type { ResolveResult, ResolvedRelease, SongToResolve } from './types'

const buildRelease = (foreignAlbumId: string): ResolvedRelease => ({
  foreignAlbumId,
  title: `Album ${foreignAlbumId}`,
  artistName: 'Artist',
  foreignArtistId: 'artist-1',
  releaseType: 'Album',
})

const buildSong = (key: string): SongToResolve => ({
  key,
  artist: 'Artist',
  album: 'Album',
  title: `Title ${key}`,
  mode: 'full-release',
})

const buildResult = (key: string, release: ResolvedRelease | null): ResolveResult => ({
  key,
  release,
  foundBy: release ? 'isrc' : null,
  fellBackToAlbum: false,
})

describe('groupResolvedSongs', () => {
  it('merges songs sharing a release into one row', () => {
    const rows = groupResolvedSongs(
      [buildResult('a', buildRelease('r1')), buildResult('b', buildRelease('r2')), buildResult('c', buildRelease('r1'))],
      [buildSong('a'), buildSong('b'), buildSong('c')],
    )

    expect(rows).toHaveLength(2)
    expect(rows[0].songs).toEqual([
      { key: 'a', title: 'Title a' },
      { key: 'c', title: 'Title c' },
    ])
  })

  it('keeps unresolved songs as separate rows', () => {
    const rows = groupResolvedSongs(
      [buildResult('a', null), buildResult('b', null)],
      [buildSong('a'), buildSong('b')],
    )

    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.foreignAlbumId === null)).toBe(true)
  })

  it('uses the mode of the first song in the row', () => {
    const rows = groupResolvedSongs(
      [buildResult('a', buildRelease('r1')), buildResult('b', buildRelease('r1'))],
      [{ ...buildSong('a'), mode: 'single' }, buildSong('b')],
    )

    expect(rows[0].mode).toBe('single')
  })
})
