import { NextResponse, type NextRequest } from 'next/server'
import { lookupReleaseGroupsByIsrcs } from '@/lib/musicbrainz/server-client'
import { prefetchIsrcLookup, resolveSong } from '@/lib/lidarr/resolve'
import { invalidBodyResponse, withLidarr } from '@/lib/lidarr/route-guard'
import type { ReleaseMode, ResolveResult, SongToResolve } from '@/lib/lidarr/types'

export const dynamic = 'force-dynamic'

const MAX_SONGS = 5

const RELEASE_MODES: readonly unknown[] = ['full-release', 'single'] satisfies ReleaseMode[]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFilledString = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

const toSong = (value: unknown): SongToResolve | null => {
  if (!isRecord(value)) return null

  const { key, isrc, artist, album, title, mode } = value

  if (!isFilledString(key) || !isFilledString(artist) || !isFilledString(title)) return null
  if (typeof album !== 'string' || !RELEASE_MODES.includes(mode)) return null
  if (isrc !== undefined && typeof isrc !== 'string') return null

  return { key, artist, album, title, mode: mode as ReleaseMode, ...(isrc === undefined ? {} : { isrc }) }
}

const parseSongs = (body: unknown): SongToResolve[] | null => {
  if (!isRecord(body) || !Array.isArray(body.songs)) return null
  if (body.songs.length < 1 || body.songs.length > MAX_SONGS) return null

  const songs = body.songs.map(toSong)

  return songs.every((song) => song !== null) ? songs : null
}

/**
 * Resolves up to five songs to the Lidarr release each would be requested as, one after another
 * so the MusicBrainz rate limit is respected.
 */
export const POST = (request: NextRequest): Promise<Response> =>
  withLidarr(request, async (lidarr) => {
    const songs = parseSongs(await request.json().catch(() => undefined))

    if (!songs) {
      return invalidBodyResponse(
        `Send { songs } with 1 to ${MAX_SONGS} songs, each with a key, artist, title, album and a mode of full-release or single`,
      )
    }

    const lookupIsrc = prefetchIsrcLookup(songs, lookupReleaseGroupsByIsrcs)
    const results: ResolveResult[] = []

    for (const song of songs) {
      results.push(await resolveSong(song, { lidarr, lookupIsrc }))
    }

    return NextResponse.json({ results })
  })
