import { describe, expect, it } from 'vitest'
import type { LidarrAlbum } from './server-client'
import type { MbReleaseGroup } from '@/lib/musicbrainz/server-client'
import type { SongToResolve } from './types'
import {
  buildSearchTerms,
  cleanSearchTitle,
  normaliseTitle,
  pickLidarrAlbum,
  pickReleaseGroup,
} from './release-selection'

const buildSong = (overrides: Partial<SongToResolve> = {}): SongToResolve => ({
  key: 'song-1',
  artist: 'Daft Punk',
  album: 'Discovery',
  title: 'One More Time',
  mode: 'full-release',
  ...overrides,
})

const buildGroup = (overrides: Partial<MbReleaseGroup>): MbReleaseGroup => ({
  id: 'group-id',
  title: 'Discovery',
  primaryType: 'Album',
  firstReleaseDate: '2001-03-12',
  ...overrides,
})

const buildAlbum = (overrides: Partial<LidarrAlbum>): LidarrAlbum => ({
  title: 'Discovery',
  foreignAlbumId: 'album-id',
  albumType: 'Album',
  releaseDate: '2001-03-12T00:00:00Z',
  monitored: false,
  artist: { artistName: 'Daft Punk', foreignArtistId: 'artist-id' } as LidarrAlbum['artist'],
  ...overrides,
})

describe('normaliseTitle', () => {
  it('ignores a remastered year qualifier in brackets', () => {
    expect(normaliseTitle('Abbey Road (Remastered 2019)')).toBe(normaliseTitle('Abbey Road'))
  })

  it('ignores a dash-suffixed deluxe edition qualifier', () => {
    expect(normaliseTitle('OK Computer - Deluxe Edition')).toBe(normaliseTitle('OK Computer'))
  })

  it.each([
    'Without U (VIP Remix)',
    'Without U - VIP Remix',
    'Without U (Extended Mix)',
    'Without U [Bootleg]',
    'Without U (Rework)',
    'Without U - Live',
    'Without U (Acoustic)',
  ])('keeps the version distinction in %s', (title) => {
    expect(normaliseTitle(title)).not.toBe(normaliseTitle('Without U'))
  })

  it.each([
    'Without U - Radio Edit',
    'Without U (Radio Edit)',
    'Without U (Remastered 2011)',
    'Without U - Remastered 2011',
    'Without U (Single Version)',
    'Without U - Album Version',
    'Without U (Original Mix)',
    'Without U - Original Mix',
    'Without U (Explicit)',
    'Without U [Clean]',
  ])('ignores the qualifier in %s', (title) => {
    expect(normaliseTitle(title)).toBe(normaliseTitle('Without U'))
  })

  it.each([
    ['Without U ft. Example (VIP Remix)', 'Without U (VIP Remix)'],
    ['Without U ft. Example - VIP Remix', 'Without U - VIP Remix'],
    ['Without U (feat. Example) (VIP Remix)', 'Without U (VIP Remix)'],
    ['Without U ft. Example - VIP Remix', 'Without U (VIP Remix)'],
  ])('ignores the featured artists in %s while keeping its version', (title, expectedTitle) => {
    expect(normaliseTitle(title)).toBe(normaliseTitle(expectedTitle))
  })

  it('keeps a live qualifier alongside a remastered one', () => {
    expect(normaliseTitle('Without U (Live) [Remastered 2011]')).toBe(normaliseTitle('Without U (Live)'))
  })

  it.each([
    'Without U ft. Example & Other',
    'Without U feat. Example',
    'Without U featuring Example',
    'Without U (feat. Example)',
    'Without U [ft. Example]',
  ])('ignores the featured artists in %s', (title) => {
    expect(normaliseTitle(title)).toBe(normaliseTitle('Without U'))
  })
})

describe('pickReleaseGroup', () => {
  it('prefers the Album over a Single with the same name in full-release mode', () => {
    const groups = [
      buildGroup({ id: 'single', primaryType: 'Single' }),
      buildGroup({ id: 'album', primaryType: 'Album' }),
    ]

    const result = pickReleaseGroup(groups, buildSong())

    expect(result?.group.id).toBe('album')
    expect(result?.fellBackToAlbum).toBe(false)
  })

  it('picks the earlier of two matching singles in single mode', () => {
    const groups = [
      buildGroup({ id: 'later', title: 'One More Time', primaryType: 'Single', firstReleaseDate: '2001-01-01' }),
      buildGroup({ id: 'earlier', title: 'One More Time', primaryType: 'Single', firstReleaseDate: '2000-11-13' }),
    ]

    const result = pickReleaseGroup(groups, buildSong({ mode: 'single' }))

    expect(result?.group.id).toBe('earlier')
  })

  it('falls back to the album when single mode has only an Album', () => {
    const result = pickReleaseGroup([buildGroup({ id: 'album' })], buildSong({ mode: 'single' }))

    expect(result?.group.id).toBe('album')
    expect(result?.fellBackToAlbum).toBe(true)
  })

  it('falls back to the album when the only single is unrelated', () => {
    const groups = [
      buildGroup({ id: 'unrelated-single', title: 'Harder Better Faster Stronger Remix Pack', primaryType: 'Single' }),
      buildGroup({ id: 'album', title: 'One More Time', primaryType: 'Album' }),
    ]

    const result = pickReleaseGroup(groups, buildSong({ mode: 'single', album: 'One More Time' }))

    expect(result?.group.id).toBe('album')
    expect(result?.fellBackToAlbum).toBe(true)
  })

  it('returns null when nothing is similar enough', () => {
    const result = pickReleaseGroup([buildGroup({ title: 'Completely Unrelated Zzzz' })], buildSong())

    expect(result).toBeNull()
  })

  it('picks the single named without the featured artists of the song title in single mode', () => {
    const groups = [
      buildGroup({ id: 'album', title: 'Discovery', primaryType: 'Album' }),
      buildGroup({ id: 'single', title: 'Without U', primaryType: 'Single' }),
    ]

    const result = pickReleaseGroup(groups, buildSong({ mode: 'single', title: 'Without U ft. Example & Other' }))

    expect(result).toEqual({ group: groups[1], fellBackToAlbum: false })
  })

  it('does not pick a remix single for a featured-artist song title in single mode', () => {
    const groups = [
      buildGroup({ id: 'remix', title: 'Without U VIP Remix', primaryType: 'Single', firstReleaseDate: '1999-01-01' }),
      buildGroup({ id: 'single', title: 'Without U', primaryType: 'Single' }),
    ]

    const result = pickReleaseGroup(groups, buildSong({ mode: 'single', title: 'Without U ft. Example & Other' }))

    expect(result?.group.id).toBe('single')
  })
})

describe('version distinctions in release selection', () => {
  it('does not pick a VIP remix release group for the original song in single mode', () => {
    const groups = [buildGroup({ id: 'remix', title: 'Without U (VIP Remix)', primaryType: 'Single' })]

    const result = pickReleaseGroup(groups, buildSong({ mode: 'single', title: 'Without U', album: 'Unrelated' }))

    expect(result).toBeNull()
  })

  it('picks a remastered release group for the original song in single mode', () => {
    const groups = [buildGroup({ id: 'remaster', title: 'Without U (Remastered 2011)', primaryType: 'Single' })]

    const result = pickReleaseGroup(groups, buildSong({ mode: 'single', title: 'Without U - Radio Edit', album: 'Unrelated' }))

    expect(result).toEqual({ group: groups[0], fellBackToAlbum: false })
  })

  it('does not pick a VIP remix Lidarr album for the original song in single mode', () => {
    const albums = [buildAlbum({ title: 'Without U - VIP Remix', albumType: 'Single' })]

    const result = pickLidarrAlbum(albums, buildSong({ mode: 'single', title: 'Without U', album: 'Unrelated' }))

    expect(result).toBeNull()
  })

  it('picks a remastered Lidarr album for the original song in single mode', () => {
    const albums = [buildAlbum({ title: 'Without U - Remastered 2011', albumType: 'Single' })]

    const result = pickLidarrAlbum(albums, buildSong({ mode: 'single', title: 'Without U (Radio Edit)', album: 'Unrelated' }))

    expect(result).toEqual({ album: albums[0], fellBackToAlbum: false })
  })
})

describe('pickLidarrAlbum', () => {
  it('prefers the Album over a Single with the same name in full-release mode', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'single', albumType: 'Single' }),
      buildAlbum({ foreignAlbumId: 'album', albumType: 'Album' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong())

    expect(result?.album.foreignAlbumId).toBe('album')
  })

  it('picks the earlier of a Single and an EP in single mode', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'ep', title: 'One More Time', albumType: 'EP', releaseDate: '2002-01-01T00:00:00Z' }),
      buildAlbum({ foreignAlbumId: 'single', title: 'One More Time', albumType: 'Single', releaseDate: '2000-11-13T00:00:00Z' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong({ mode: 'single' }))

    expect(result?.album.foreignAlbumId).toBe('single')
  })

  it('sorts undated singles after dated ones on ties', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'undated', title: 'One More Time', albumType: 'Single', releaseDate: undefined }),
      buildAlbum({ foreignAlbumId: 'dated', title: 'One More Time', albumType: 'Single' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong({ mode: 'single' }))

    expect(result?.album.foreignAlbumId).toBe('dated')
  })

  it('falls back to the album when single mode has only an Album', () => {
    const result = pickLidarrAlbum([buildAlbum({})], buildSong({ mode: 'single' }))

    expect(result?.fellBackToAlbum).toBe(true)
  })

  it('returns null when nothing is similar enough', () => {
    expect(pickLidarrAlbum([buildAlbum({ title: 'Completely Unrelated Zzzz' })], buildSong())).toBeNull()
  })

  it('picks the release by the song artist when another artist has a same-titled release', () => {
    const albums = [
      buildAlbum({
        foreignAlbumId: 'other-artist',
        title: 'Home',
        releaseDate: '1990-01-01T00:00:00Z',
        artist: { artistName: 'Someone Else Entirely', foreignArtistId: 'other-artist-id' },
      }),
      buildAlbum({ foreignAlbumId: 'right-artist', title: 'Home', releaseDate: '2010-01-01T00:00:00Z' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong({ album: 'Home' }))

    expect(result?.album.foreignAlbumId).toBe('right-artist')
  })

  it('returns null when only another artist has a matching release', () => {
    const albums = [
      buildAlbum({
        title: 'Home',
        artist: { artistName: 'Someone Else Entirely', foreignArtistId: 'other-artist-id' },
      }),
    ]

    expect(pickLidarrAlbum(albums, buildSong({ album: 'Home' }))).toBeNull()
  })

  it('prefers an album already in Lidarr over an earlier one that is not in full-release mode', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'earlier', releaseDate: '2001-03-12T00:00:00Z' }),
      buildAlbum({ id: 12, foreignAlbumId: 'in-library', releaseDate: '2005-01-01T00:00:00Z' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong())

    expect(result?.album.foreignAlbumId).toBe('in-library')
  })

  it('prefers a single already in Lidarr over an earlier one that is not in single mode', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'earlier', title: 'One More Time', albumType: 'Single', releaseDate: '2000-11-13T00:00:00Z' }),
      buildAlbum({ id: 4, foreignAlbumId: 'in-library', title: 'One More Time', albumType: 'EP', releaseDate: '2002-01-01T00:00:00Z' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong({ mode: 'single' }))

    expect(result?.album.foreignAlbumId).toBe('in-library')
  })

  it('prefers a closely matching album already in Lidarr over an exact match that is not', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'exact' }),
      buildAlbum({ id: 7, foreignAlbumId: 'in-library', title: 'Discoveries' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong())

    expect(result?.album.foreignAlbumId).toBe('in-library')
  })

  it('ignores an album already in Lidarr that is not similar enough', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'exact' }),
      buildAlbum({ id: 7, foreignAlbumId: 'in-library', title: 'Homework' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong())

    expect(result?.album.foreignAlbumId).toBe('exact')
  })

  it('matches the artist ignoring a featured artist suffix', () => {
    const albums = [
      buildAlbum({ title: 'Home', artist: { artistName: 'Daft Punk feat. Pharrell', foreignArtistId: 'artist-id' } }),
    ]

    expect(pickLidarrAlbum(albums, buildSong({ album: 'Home' }))?.album.foreignAlbumId).toBe('album-id')
  })

  it('picks the single named without the featured artists of the song title in single mode', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'album', title: 'Discovery', albumType: 'Album' }),
      buildAlbum({ foreignAlbumId: 'single', title: 'Without U', albumType: 'Single' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong({ mode: 'single', title: 'Without U ft. Example & Other' }))

    expect(result).toEqual({ album: albums[1], fellBackToAlbum: false })
  })

  it('does not pick a remix single for a featured-artist song title in single mode', () => {
    const albums = [
      buildAlbum({ foreignAlbumId: 'remix', title: 'Without U VIP Remix', albumType: 'Single', releaseDate: '1999-01-01T00:00:00Z' }),
      buildAlbum({ foreignAlbumId: 'single', title: 'Without U', albumType: 'Single' }),
    ]

    const result = pickLidarrAlbum(albums, buildSong({ mode: 'single', title: 'Without U ft. Example & Other' }))

    expect(result?.album.foreignAlbumId).toBe('single')
  })
})

describe('buildSearchTerms', () => {
  it('searches artist and title, artist and cleaned title, then cleaned title for a single', () => {
    expect(buildSearchTerms(buildSong({ title: 'One More Time (feat. Romanthony)' }), 'single')).toEqual([
      'Daft Punk One More Time (feat. Romanthony)',
      'Daft Punk One More Time',
      'One More Time',
    ])
  })

  it('searches a cleaned title that matches the title only once', () => {
    expect(buildSearchTerms(buildSong(), 'single')).toEqual(['Daft Punk One More Time', 'One More Time'])
  })

  it('searches artist and album, then album, for the album fallback', () => {
    expect(buildSearchTerms(buildSong(), 'album-fallback')).toEqual(['Daft Punk Discovery', 'Discovery'])
  })

  it('searches artist and album, album, then artist and cleaned title for a full release', () => {
    expect(buildSearchTerms(buildSong({ title: 'One More Time - Radio Edit' }), 'full-release')).toEqual([
      'Daft Punk Discovery',
      'Discovery',
      'Daft Punk One More Time',
    ])
  })

  it('never searches the artist alone when the album is empty', () => {
    expect(buildSearchTerms(buildSong({ album: ' ' }), 'album-fallback')).toEqual([])
  })

  it('skips album terms in full-release mode when the album is empty', () => {
    expect(buildSearchTerms(buildSong({ album: '' }), 'full-release')).toEqual(['Daft Punk One More Time'])
  })
})

describe('cleanSearchTitle', () => {
  it('drops a bracketed featured artist', () => {
    expect(cleanSearchTitle('Centipede (feat. Example)')).toBe('Centipede')
  })

  it('drops a square-bracketed featured artist', () => {
    expect(cleanSearchTitle('Centipede [ft. Example]')).toBe('Centipede')
  })

  it('drops a trailing unbracketed featured artist', () => {
    expect(cleanSearchTitle('Without U ft. Example & Other')).toBe('Without U')
  })

  it('drops a dash-suffixed remix', () => {
    expect(cleanSearchTitle('Flex - Example VIP Remix')).toBe('Flex')
  })

  it('drops a dash-suffixed remaster', () => {
    expect(cleanSearchTitle('Help! - Remastered 2009')).toBe('Help!')
  })

  it('drops a bracketed edit', () => {
    expect(cleanSearchTitle('Bangarang [Radio Edit]')).toBe('Bangarang')
  })

  it('keeps a bracketed subtitle that is not a version', () => {
    expect(cleanSearchTitle('First of the Year (Equinox)')).toBe('First of the Year (Equinox)')
  })

  it('keeps a dash that is part of the title', () => {
    expect(cleanSearchTitle('Ruffneck - Flex')).toBe('Ruffneck - Flex')
  })
})
