import type { ReleaseMode, ResolvedRelease, ResolveResult, SongToResolve } from './types'

export interface ReviewRow {
  foreignAlbumId: string | null
  release: ResolvedRelease | null
  songs: { key: string; title: string }[]
  mode: ReleaseMode
  foundBy: 'isrc' | 'text' | null
  fellBackToAlbum: boolean
  error?: string
  isPending?: boolean
}

/**
 * Builds one row per song in song order, merging songs that share a release into the row of
 * the first of them. A merged row is marked as fallen back to an album when any of its songs
 * fell back. A song without a result yet gets a pending row; songs without a release are never
 * merged.
 */
export const groupResolvedSongs = (results: ResolveResult[], songs: SongToResolve[]): ReviewRow[] => {
  const resultsByKey = new Map(results.map((result) => [result.key, result]))
  const rows: ReviewRow[] = []
  const rowsByAlbumId = new Map<string, ReviewRow>()

  for (const song of songs) {
    const entry = { key: song.key, title: song.title }
    const result = resultsByKey.get(song.key)

    if (!result) {
      rows.push({
        foreignAlbumId: null,
        release: null,
        songs: [entry],
        mode: song.mode,
        foundBy: null,
        fellBackToAlbum: false,
        isPending: true,
      })
      continue
    }

    const existing = result.release ? rowsByAlbumId.get(result.release.foreignAlbumId) : undefined
    if (existing) {
      existing.songs.push(entry)
      existing.fellBackToAlbum ||= result.fellBackToAlbum
      continue
    }

    const row: ReviewRow = {
      foreignAlbumId: result.release?.foreignAlbumId ?? null,
      release: result.release,
      songs: [entry],
      mode: song.mode,
      foundBy: result.foundBy,
      fellBackToAlbum: result.fellBackToAlbum,
      ...(result.error !== undefined && { error: result.error }),
    }
    rows.push(row)
    if (result.release) rowsByAlbumId.set(result.release.foreignAlbumId, row)
  }

  return rows
}
