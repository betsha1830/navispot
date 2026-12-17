import { describe, expect, it } from 'vitest'
import {
  buildRequestTargets,
  chunk,
  forEachConcurrently,
  getChosenProfiles,
  isRowSendable,
  isSinglesWarningNeeded,
  monitoredSongKeys,
  requestedSongKeys,
  summariseLookups,
  summariseOutcomes,
} from './request-helpers'
import type { ReviewRow } from '@/lib/lidarr/grouping'
import type { LidarrOptions, ReleaseType } from '@/lib/lidarr/types'

const buildRow = (overrides: Partial<ReviewRow> = {}): ReviewRow => ({
  foreignAlbumId: 'release-1',
  release: {
    foreignAlbumId: 'release-1',
    title: 'Release 1',
    artistName: 'Artist',
    foreignArtistId: 'artist-1',
    releaseType: 'Album',
  },
  songs: [{ key: '1', title: 'Title 1' }],
  mode: 'full-release',
  foundBy: 'isrc',
  fellBackToAlbum: false,
  ...overrides,
})

const optionsWithProfile = (allowsSingles: boolean, allowsEps: boolean): LidarrOptions => ({
  rootFolders: [],
  qualityProfiles: [],
  metadataProfiles: [{ id: 4, name: 'Profile', allowsSingles, allowsEps }],
})

const rowOfType = (releaseType: ReleaseType): ReviewRow =>
  buildRow({
    release: {
      foreignAlbumId: 'release-1',
      title: 'Release 1',
      artistName: 'Artist',
      foreignArtistId: 'artist-1',
      releaseType,
    },
  })

const profiles = { rootFolderPath: '/music', qualityProfileId: 3, metadataProfileId: 4 }

describe('request helpers', () => {
  it('splits items into batches of the given size', () => {
    expect(chunk([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([[1, 2, 3, 4, 5], [6, 7]])
  })

  it('runs at most the given number of items at once', async () => {
    let running = 0
    let highestRunning = 0

    await forEachConcurrently([1, 2, 3, 4, 5], 2, async () => {
      running += 1
      highestRunning = Math.max(highestRunning, running)
      await new Promise((resolve) => setTimeout(resolve, 1))
      running -= 1
    })

    expect(highestRunning).toBe(2)
  })

  it('starts items in order and runs every one', async () => {
    const started: number[] = []

    await forEachConcurrently([1, 2, 3, 4, 5], 2, async (item) => void started.push(item))

    expect(started).toEqual([1, 2, 3, 4, 5])
  })

  it('starts no further item once the signal is aborted', async () => {
    const controller = new AbortController()
    const started: number[] = []

    await forEachConcurrently(
      [1, 2, 3, 4, 5],
      2,
      async (item) => {
        started.push(item)
        if (item === 2) controller.abort()
      },
      controller.signal,
    )

    expect(started).toEqual([1, 2])
  })

  it('does not treat a row already requested as sendable', () => {
    expect(isRowSendable(buildRow(), { foreignAlbumId: 'release-1', outcome: 'already-requested' })).toBe(false)
  })

  it('treats a row whose request failed as sendable again', () => {
    expect(isRowSendable(buildRow(), { foreignAlbumId: 'release-1', outcome: 'failed' })).toBe(true)
  })

  it('does not treat a row with a lookup error as sendable', () => {
    expect(isRowSendable(buildRow({ error: 'Lookup failed' }))).toBe(false)
  })

  it('has no chosen profiles until all three are set', () => {
    expect(getChosenProfiles({ accessCode: 'code', defaultMode: 'full-release', rootFolderPath: '/music', qualityProfileId: 3 })).toBeNull()
  })

  it('builds one target per release', () => {
    expect(buildRequestTargets(['release-1', 'release-1', 'release-2'], profiles)).toEqual([
      { foreignAlbumId: 'release-1', ...profiles },
      { foreignAlbumId: 'release-2', ...profiles },
    ])
  })

  it('returns the song keys of requested and already-requested rows', () => {
    const rows = [
      buildRow({ foreignAlbumId: 'release-1', songs: [{ key: '1', title: 'Title 1' }, { key: '2', title: 'Title 2' }] }),
      buildRow({ foreignAlbumId: 'release-3', songs: [{ key: '3', title: 'Title 3' }] }),
      buildRow({ foreignAlbumId: 'release-4', songs: [{ key: '4', title: 'Title 4' }] }),
    ]

    const keys = requestedSongKeys(rows, [
      { foreignAlbumId: 'release-1', outcome: 'requested' },
      { foreignAlbumId: 'release-3', outcome: 'already-requested' },
      { foreignAlbumId: 'release-4', outcome: 'failed' },
    ])

    expect(keys).toEqual(['1', '2', '3'])
  })

  it('returns no song keys for rows without a release', () => {
    const rows = [buildRow({ foreignAlbumId: null, release: null })]

    expect(requestedSongKeys(rows, [{ foreignAlbumId: 'release-1', outcome: 'requested' }])).toEqual([])
  })

  it('summarises request outcomes', () => {
    expect(
      summariseOutcomes([
        { foreignAlbumId: 'a', outcome: 'requested' },
        { foreignAlbumId: 'b', outcome: 'requested' },
        { foreignAlbumId: 'c', outcome: 'failed' },
      ]),
    ).toBe('Requested 2 releases, 0 already requested, 1 failed')
  })

  it('uses the singular for one requested release', () => {
    expect(
      summariseOutcomes([
        { foreignAlbumId: 'a', outcome: 'requested' },
        { foreignAlbumId: 'b', outcome: 'already-requested' },
      ]),
    ).toBe('Requested 1 release, 1 already requested, 0 failed')
  })

  it('summarises lookups in found, already in Lidarr, not found and failed order', () => {
    expect(
      summariseLookups([
        buildRow({ error: 'Lookup failed', release: null }),
        buildRow({ release: null }),
        buildRow({ release: { ...buildRow().release!, lidarrAlbumId: 2, monitored: true } }),
        buildRow(),
        buildRow(),
      ]),
    ).toBe('2 releases found · 1 release already in Lidarr · 1 song not found · 1 lookup failed')
  })

  it('uses the singular and plural for each lookup count', () => {
    expect(
      summariseLookups([
        buildRow(),
        buildRow({ release: { ...buildRow().release!, lidarrAlbumId: 2, monitored: true } }),
        buildRow({ release: { ...buildRow().release!, lidarrAlbumId: 3, monitored: true } }),
        buildRow({ release: null }),
        buildRow({ release: null }),
        buildRow({ error: 'Lookup failed', release: null }),
        buildRow({ error: 'Lookup failed', release: null }),
      ]),
    ).toBe('1 release found · 2 releases already in Lidarr · 2 songs not found · 2 lookups failed')
  })

  it('leaves zero counts and pending rows out of the lookup summary', () => {
    expect(summariseLookups([buildRow({ release: null }), buildRow({ release: null, isPending: true })])).toBe('1 song not found')
  })

  it.each([
    ['Single', false, true, true],
    ['Single', true, false, false],
    ['EP', true, false, true],
    ['EP', false, true, false],
    ['Album', false, false, false],
  ] as const)(
    'warns on a %s row when singles allowed is %s and EPs allowed is %s: %s',
    (releaseType, allowsSingles, allowsEps, expected) => {
      expect(isSinglesWarningNeeded(rowOfType(releaseType), optionsWithProfile(allowsSingles, allowsEps), 4)).toBe(expected)
    },
  )

  it('returns the keys of songs whose release is already monitored', () => {
    const release = { foreignAlbumId: 'r', title: 'R', artistName: 'A', foreignArtistId: 'a', releaseType: 'Album' as const }

    expect(
      monitoredSongKeys([
        { key: '1', release: { ...release, monitored: true }, foundBy: 'isrc', fellBackToAlbum: false },
        { key: '2', release: { ...release, monitored: false }, foundBy: 'isrc', fellBackToAlbum: false },
        { key: '3', release: null, foundBy: null, fellBackToAlbum: false },
      ]),
    ).toEqual(['1'])
  })
})
