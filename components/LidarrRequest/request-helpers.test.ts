import { describe, expect, it } from 'vitest'
import {
  buildRequestTargets,
  chunk,
  getChosenProfiles,
  isRowSendable,
  replaceResults,
  summariseOutcomes,
} from './request-helpers'
import type { ReviewRow } from '@/lib/lidarr/grouping'
import type { ResolveResult } from '@/lib/lidarr/types'

const buildResult = (key: string): ResolveResult => ({ key, release: null, foundBy: null, fellBackToAlbum: false })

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

const profiles = { rootFolderPath: '/music', qualityProfileId: 3, metadataProfileId: 4 }

describe('request helpers', () => {
  it('splits items into batches of the given size', () => {
    expect(chunk([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([[1, 2, 3, 4, 5], [6, 7]])
  })

  it('puts replacement results where the first replaced result was', () => {
    const replaced = replaceResults(
      [buildResult('a'), buildResult('b'), buildResult('c'), buildResult('d')],
      new Set(['b', 'd']),
      [buildResult('x')],
    )

    expect(replaced.map(({ key }) => key)).toEqual(['a', 'x', 'c'])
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
})
