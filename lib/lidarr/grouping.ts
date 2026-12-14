import type { ReleaseMode, ResolvedRelease, ResolveResult, SongToResolve } from './types'

export interface ReviewRow {
  foreignAlbumId: string | null
  release: ResolvedRelease | null
  songs: { key: string; title: string }[]
  mode: ReleaseMode
  foundBy: 'isrc' | 'text' | null
  fellBackToAlbum: boolean
  error?: string
}

/**
 * Groups resolved songs by release, preserving order of first appearance.
 * Songs without a release are never merged.
 */
export const groupResolvedSongs = (results: ResolveResult[], songs: SongToResolve[]): ReviewRow[] => {
  const songsByKey = new Map(songs.map((song) => [song.key, song]))
  const rows: ReviewRow[] = []
  const rowsByAlbumId = new Map<string, ReviewRow>()

  for (const result of results) {
    const song = songsByKey.get(result.key)
    const entry = { key: result.key, title: song?.title ?? '' }
    const existing = result.release ? rowsByAlbumId.get(result.release.foreignAlbumId) : undefined

    if (existing) {
      existing.songs.push(entry)
      continue
    }

    const row: ReviewRow = {
      foreignAlbumId: result.release?.foreignAlbumId ?? null,
      release: result.release,
      songs: [entry],
      mode: song?.mode ?? 'full-release',
      foundBy: result.foundBy,
      fellBackToAlbum: result.fellBackToAlbum,
      ...(result.error !== undefined && { error: result.error }),
    }
    rows.push(row)
    if (result.release) rowsByAlbumId.set(result.release.foreignAlbumId, row)
  }

  return rows
}
