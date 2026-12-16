import { createTtlCache } from '@/lib/support/ttl-cache'
import type { LidarrAlbum, LidarrClient } from './server-client'

const ALBUM_LOOKUP_TTL_MS = 5 * 60 * 1000
const ALBUM_LOOKUP_MAX_ENTRIES = 2_000

const albumLookupCache = createTtlCache<string, Promise<LidarrAlbum[]>>({
  ttlMs: ALBUM_LOOKUP_TTL_MS,
  maxEntries: ALBUM_LOOKUP_MAX_ENTRIES,
})

/**
 * Wraps a Lidarr client so album lookups are shared server-wide for five minutes, including
 * lookups still in flight. A lookup that fails is dropped from the cache so the next caller
 * asks Lidarr again. Only use it for resolving: requesting must see Lidarr's current state.
 */
export const withCachedAlbumLookups = (lidarr: LidarrClient): LidarrClient => ({
  ...lidarr,
  lookupAlbums: (term: string): Promise<LidarrAlbum[]> => {
    const cached = albumLookupCache.get(term)
    if (cached) return cached

    const pendingAlbums = lidarr.lookupAlbums(term)
    albumLookupCache.set(term, pendingAlbums)
    pendingAlbums.catch((): void => {
      if (albumLookupCache.get(term) === pendingAlbums) albumLookupCache.delete(term)
    })

    return pendingAlbums
  },
})

/**
 * Forgets every cached album lookup. Lookups carry each album's library state, so call this
 * after anything is requested from Lidarr.
 */
export const clearAlbumLookupCache = (): void => albumLookupCache.clear()
