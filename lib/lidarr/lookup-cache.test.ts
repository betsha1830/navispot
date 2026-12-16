import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAlbumLookupCache, withCachedAlbumLookups } from './lookup-cache'
import type { LidarrAlbum, LidarrClient } from './server-client'

const album: LidarrAlbum = {
  title: 'Discovery',
  foreignAlbumId: 'album-mbid',
  albumType: 'Album',
  monitored: false,
  artist: { artistName: 'Daft Punk', foreignArtistId: 'artist-mbid' },
}

const buildLidarr = (lookupAlbums: LidarrClient['lookupAlbums']): LidarrClient => ({
  getSystemStatus: vi.fn(),
  getOptions: vi.fn(),
  lookupAlbums,
  addAlbum: vi.fn(),
  setMonitored: vi.fn(),
  searchAlbums: vi.fn(),
})

describe('withCachedAlbumLookups', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearAlbumLookupCache()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('answers a repeated term from the cache', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([album])
    const lidarr = withCachedAlbumLookups(buildLidarr(lookupAlbums))
    await lidarr.lookupAlbums('Daft Punk Discovery')

    const albums = await lidarr.lookupAlbums('Daft Punk Discovery')

    expect(lookupAlbums).toHaveBeenCalledTimes(1)
    expect(albums).toEqual([album])
  })

  it('shares the cache between clients', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([album])
    await withCachedAlbumLookups(buildLidarr(lookupAlbums)).lookupAlbums('Daft Punk Discovery')

    await withCachedAlbumLookups(buildLidarr(lookupAlbums)).lookupAlbums('Daft Punk Discovery')

    expect(lookupAlbums).toHaveBeenCalledTimes(1)
  })

  it('shares a lookup that is still in flight', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([album])
    const lidarr = withCachedAlbumLookups(buildLidarr(lookupAlbums))

    await Promise.all([lidarr.lookupAlbums('Daft Punk Discovery'), lidarr.lookupAlbums('Daft Punk Discovery')])

    expect(lookupAlbums).toHaveBeenCalledTimes(1)
  })

  it('asks Lidarr again once the cached lookup is five minutes old', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([album])
    const lidarr = withCachedAlbumLookups(buildLidarr(lookupAlbums))
    await lidarr.lookupAlbums('Daft Punk Discovery')
    vi.advanceTimersByTime(5 * 60 * 1000)

    await lidarr.lookupAlbums('Daft Punk Discovery')

    expect(lookupAlbums).toHaveBeenCalledTimes(2)
  })

  it('does not cache a failed lookup', async () => {
    const lookupAlbums = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce([album])
    const lidarr = withCachedAlbumLookups(buildLidarr(lookupAlbums))
    await lidarr.lookupAlbums('Daft Punk Discovery').catch((): void => undefined)

    const albums = await lidarr.lookupAlbums('Daft Punk Discovery')

    expect(albums).toEqual([album])
  })

  it('asks Lidarr again after the cache is cleared', async () => {
    const lookupAlbums = vi.fn().mockResolvedValue([album])
    const lidarr = withCachedAlbumLookups(buildLidarr(lookupAlbums))
    await lidarr.lookupAlbums('Daft Punk Discovery')

    clearAlbumLookupCache()
    await lidarr.lookupAlbums('Daft Punk Discovery')

    expect(lookupAlbums).toHaveBeenCalledTimes(2)
  })
})
