import type { SelectedPlaylist } from "./SelectedPlaylistsPanel"

export type ExportRunStatistics = Pick<SelectedPlaylist, "matched" | "unmatched" | "exported" | "failed">

/**
 * Overlays the statistics of each playlist's last failed export onto the
 * statistics hydrated from the export cache. A failed export keeps the older
 * cache for the next retry, but the counts shown should stay those of the run
 * that just happened.
 */
export const applyFailedExportStatistics = (
  selectedPlaylists: SelectedPlaylist[],
  failedExportStatistics: ReadonlyMap<string, ExportRunStatistics>,
): SelectedPlaylist[] =>
  selectedPlaylists.map((playlist) => {
    const runStatistics = failedExportStatistics.get(playlist.id)
    return runStatistics ? { ...playlist, ...runStatistics } : playlist
  })
