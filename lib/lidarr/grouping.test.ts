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

  it('marks a merged row as fallen back to an album when a later song fell back', () => {
    const rows = groupResolvedSongs(
      [buildResult('a', buildRelease('r1')), { ...buildResult('b', buildRelease('r1')), fellBackToAlbum: true }],
      [buildSong('a'), buildSong('b')],
    )

    expect(rows[0].fellBackToAlbum).toBe(true)
  })

  it('keeps a merged row marked as fallen back to an album when a later song did not fall back', () => {
    const rows = groupResolvedSongs(
      [{ ...buildResult('a', buildRelease('r1')), fellBackToAlbum: true }, buildResult('b', buildRelease('r1'))],
      [buildSong('a'), buildSong('b')],
    )

    expect(rows[0].fellBackToAlbum).toBe(true)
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

  it('adds a pending row for a song that has no result yet', () => {
    const rows = groupResolvedSongs([buildResult('a', buildRelease('r1'))], [buildSong('a'), buildSong('b')])

    expect(rows[1]).toEqual({
      foreignAlbumId: null,
      release: null,
      songs: [{ key: 'b', title: 'Title b' }],
      mode: 'full-release',
      foundBy: null,
      fellBackToAlbum: false,
      isPending: true,
    })
  })

  it('orders rows by song order whatever the order of the results', () => {
    const rows = groupResolvedSongs(
      [buildResult('c', buildRelease('r3')), buildResult('a', buildRelease('r1')), buildResult('b', null)],
      [buildSong('a'), buildSong('b'), buildSong('c')],
    )

    expect(rows.map((row) => row.songs[0].key)).toEqual(['a', 'b', 'c'])
  })

  it('places a merged row at the position of its first song', () => {
    const rows = groupResolvedSongs(
      [buildResult('c', buildRelease('r1')), buildResult('b', null), buildResult('a', buildRelease('r1'))],
      [buildSong('a'), buildSong('b'), buildSong('c')],
    )

    expect(rows.map((row) => row.songs.map(({ key }) => key))).toEqual([['a', 'c'], ['b']])
  })
})
