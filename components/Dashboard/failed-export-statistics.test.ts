import { describe, it, expect } from "vitest"
import { applyFailedExportStatistics, type ExportRunStatistics } from "./failed-export-statistics"
import type { SelectedPlaylist } from "./SelectedPlaylistsPanel"

const makeSelectedPlaylist = (id: string, overrides: Partial<SelectedPlaylist> = {}): SelectedPlaylist => ({
  id,
  name: `Playlist ${id}`,
  matched: 8,
  unmatched: 2,
  exported: 8,
  failed: 2,
  total: 10,
  status: "exported",
  progress: 100,
  ...overrides,
})

const failedRunStatistics: ExportRunStatistics = { matched: 5, unmatched: 5, exported: 5, failed: 0 }

describe("applyFailedExportStatistics", () => {
  it("shows the failed run's statistics instead of the cached ones", () => {
    const [playlist] = applyFailedExportStatistics(
      [makeSelectedPlaylist("a")],
      new Map([["a", failedRunStatistics]]),
    )

    expect(playlist).toEqual(makeSelectedPlaylist("a", failedRunStatistics))
  })

  it("keeps the cached statistics of a playlist whose last export did not fail", () => {
    const cachedPlaylist = makeSelectedPlaylist("b")

    const [playlist] = applyFailedExportStatistics([cachedPlaylist], new Map([["a", failedRunStatistics]]))

    expect(playlist).toBe(cachedPlaylist)
  })
})
