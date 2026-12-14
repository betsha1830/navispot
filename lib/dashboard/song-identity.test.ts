import { describe, it, expect } from 'vitest'
import { songIdentity } from './song-identity'
import type { SpotifyTrack } from '@/types/spotify'

const buildTrack = (overrides: Partial<SpotifyTrack> = {}): SpotifyTrack =>
  ({
    id: 'track-id',
    name: 'Track',
    artists: [{ id: 'a1', name: 'First Artist' }, { id: 'a2', name: 'Second Artist' }],
    ...overrides,
  }) as SpotifyTrack

describe('songIdentity', () => {
  it('uses the first artist as the primary artist', () => {
    expect(songIdentity(buildTrack()).primaryArtist).toBe('First Artist')
  })

  it('returns the ISRC from external ids', () => {
    expect(songIdentity(buildTrack({ external_ids: { isrc: 'GBAYE0000001' } })).isrc).toBe('GBAYE0000001')
  })

  it('uppercases the ISRC and strips hyphens and spaces', () => {
    expect(songIdentity(buildTrack({ external_ids: { isrc: ' gb-aye 06-01498 ' } })).isrc).toBe('GBAYE0601498')
  })

  it('leaves a blank ISRC undefined', () => {
    expect(songIdentity(buildTrack({ external_ids: { isrc: ' - ' } })).isrc).toBeUndefined()
  })

  it('leaves the ISRC undefined without external ids', () => {
    expect(songIdentity(buildTrack()).isrc).toBeUndefined()
  })
})
