import { describe, expect, it, vi } from 'vitest'
import type { MbReleaseGroup } from '@/lib/musicbrainz/server-client'
import { LidarrError, type LidarrAlbum, type LidarrClient } from './server-client'
import type { SongToResolve } from './types'
import { resolveSong } from './resolve'

const buildSong = (overrides: Partial<SongToResolve> = {}): SongToResolve => ({
  key: 'song-1',
  isrc: 'GBAYE0601498',
  artist: 'Daft Punk',
  album: 'Discovery',
  title: 'One More Time',
  mode: 'full-release',
  ...overrides,
})

const buildGroup = (overrides: Partial<MbReleaseGroup> = {}): MbReleaseGroup => ({
  id: 'group-id',
  title: 'Discovery',
  primaryType: 'Album',
  firstReleaseDate: '2001-03-12',
  ...overrides,
})

const buildAlbum = (overrides: Partial<LidarrAlbum> = {}): LidarrAlbum => ({
  title: 'Discovery',
  foreignAlbumId: 'group-id',
  albumType: 'Album',
  releaseDate: '2001-03-12T00:00:00Z',
  monitored: false,
  artist: { artistName: 'Daft Punk', foreignArtistId: 'artist-id' },
  ...overrides,
})

const buildLidarr = (lookupAlbums: LidarrClient['lookupAlbums']): LidarrClient => ({
  getSystemStatus: vi.fn(),
  getOptions: vi.fn(),
  lookupAlbums,
  addAlbum: vi.fn(),
  setMonitored: vi.fn(),
  searchAlbums: vi.fn(),
})

describe('resolveSong', () => {
  it('resolves by ISRC when Lidarr confirms the release group', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([buildAlbum()])
    const lookupIsrc = vi.fn().mockResolvedValue([buildGroup()])

    const result = await resolveSong(buildSong(), { lidarr: buildLidarr(lookupAlbums), lookupIsrc })

    expect(lookupAlbums).toHaveBeenCalledWith('lidarr:group-id')
    expect(result).toMatchObject({
      key: 'song-1',
      foundBy: 'isrc',
      fellBackToAlbum: false,
      release: {
        foreignAlbumId: 'group-id',
        title: 'Discovery',
        artistName: 'Daft Punk',
        foreignArtistId: 'artist-id',
        releaseType: 'Album',
        year: 2001,
      },
    })
  })

  it('never calls the ISRC lookup or errors for a song without an ISRC', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([buildAlbum()])
    const lookupIsrc = vi.fn()

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc,
    })

    expect(lookupIsrc).not.toHaveBeenCalled()
    expect(lookupAlbums).toHaveBeenCalledWith('Daft Punk Discovery')
    expect(result.foundBy).toBe('text')
    expect(result.error).toBeUndefined()
  })

  it('falls back to text search when the ISRC lookup throws', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([buildAlbum()])
    const lookupIsrc = vi.fn().mockRejectedValue(new Error('MusicBrainz is unavailable'))

    const result = await resolveSong(buildSong(), { lidarr: buildLidarr(lookupAlbums), lookupIsrc })

    expect(result.foundBy).toBe('text')
    expect(result.release?.foreignAlbumId).toBe('group-id')
  })

  it('falls back to text search when Lidarr returns no album for the release group', async () => {
    const lookupAlbums = vi
      .fn()
      .mockResolvedValueOnce([buildAlbum({ foreignAlbumId: 'other-id' })])
      .mockResolvedValueOnce([buildAlbum()])
    const lookupIsrc = vi.fn().mockResolvedValue([buildGroup()])

    const result = await resolveSong(buildSong(), { lidarr: buildLidarr(lookupAlbums), lookupIsrc })

    expect(lookupAlbums).toHaveBeenLastCalledWith('Daft Punk Discovery')
    expect(result.foundBy).toBe('text')
  })

  it('carries Lidarr identifiers for an album already in Lidarr', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([
      buildAlbum({
        id: 42,
        monitored: true,
        artist: {
          id: 7,
          artistName: 'Daft Punk',
          foreignArtistId: 'artist-id',
          metadataProfileId: 3,
        },
      }),
    ])

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.release).toMatchObject({
      lidarrAlbumId: 42,
      monitored: true,
      artistMetadataProfileId: 3,
    })
  })

  it('omits Lidarr identifiers for an album not yet in Lidarr', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([buildAlbum()])

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.release).not.toHaveProperty('lidarrAlbumId')
    expect(result.release).not.toHaveProperty('monitored')
    expect(result.release).not.toHaveProperty('artistMetadataProfileId')
  })

  it('maps unknown album types to Other', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([buildAlbum({ albumType: 'Broadcast' })])

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.release?.releaseType).toBe('Other')
  })

  it('reports fellBackToAlbum when the single mode falls back to an album', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([buildAlbum({ title: 'One More Time Collection' })])

    const result = await resolveSong(buildSong({ isrc: undefined, mode: 'single', album: 'One More Time Collection' }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.fellBackToAlbum).toBe(true)
  })

  it('looks up the full release by artist and album when the title lookup finds no single', async () => {
    const lookupAlbums = vi
      .fn()
      .mockResolvedValueOnce([buildAlbum({ foreignAlbumId: 'live-album', title: 'Alive 2007' })])
      .mockResolvedValueOnce([buildAlbum()])

    const result = await resolveSong(buildSong({ isrc: undefined, mode: 'single' }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(lookupAlbums.mock.calls).toEqual([['Daft Punk One More Time'], ['Daft Punk Discovery']])
    expect(result).toMatchObject({ foundBy: 'text', fellBackToAlbum: true, release: { foreignAlbumId: 'group-id' } })
  })

  it('does not run the album lookup when the title lookup finds a single', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([buildAlbum({ title: 'One More Time', albumType: 'Single' })])

    const result = await resolveSong(buildSong({ isrc: undefined, mode: 'single' }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(lookupAlbums).toHaveBeenCalledTimes(1)
    expect(result.fellBackToAlbum).toBe(false)
  })

  it('returns no release when nothing is found', async () => {
    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(vi.fn().mockResolvedValue([])),
      lookupIsrc: vi.fn(),
    })

    expect(result).toEqual({ key: 'song-1', release: null, foundBy: null, fellBackToAlbum: false })
  })

  it('reports the API key when Lidarr is unauthorised', async () => {
    const lookupAlbums = vi.fn().mockRejectedValue(new LidarrError('unauthorised', 'secret', 401))

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.release).toBeNull()
    expect(result.error).toContain('API key')
  })

  it('reports Lidarr as unreachable', async () => {
    const lookupAlbums = vi.fn().mockRejectedValue(new LidarrError('unreachable', 'http://lidarr.local'))

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.error).toBe('Lidarr could not be reached')
  })

  it('reports a generic error for other Lidarr failures', async () => {
    const lookupAlbums = vi.fn().mockRejectedValue(new LidarrError('bad-response', 'status 500', 500))

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.error).toBe('Lidarr returned an unexpected response')
  })

  it('returns a generic error instead of throwing for a non-Lidarr failure', async () => {
    const lookupAlbums = vi.fn().mockRejectedValue(new TypeError('boom'))

    const result = await resolveSong(buildSong({ isrc: undefined }), {
      lidarr: buildLidarr(lookupAlbums),
      lookupIsrc: vi.fn(),
    })

    expect(result.release).toBeNull()
    expect(result.error).toBe('Lidarr returned an unexpected response')
  })
})
