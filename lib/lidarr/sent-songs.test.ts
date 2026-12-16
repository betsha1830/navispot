import { beforeEach, describe, expect, it } from 'vitest'
import type { SpotifyTrack } from '@/types/spotify'
import type { MatchStatus, TrackMatch } from '@/types/matching'
import {
  SENT_SONG_MAX_AGE_DAYS,
  addSentSongs,
  foundSentSongKeys,
  loadSentSongKeys,
  removeSentSongs,
} from './sent-songs'

const STORAGE_KEY = 'navispot-lidarr-sent-songs'
const DAY_MS = 24 * 60 * 60 * 1000
const now = Date.UTC(2026, 11, 16)

const buildMatch = (trackKey: string, status: MatchStatus): TrackMatch => ({
  spotifyTrack: { id: trackKey } as SpotifyTrack,
  matchScore: status === 'unmatched' ? 0 : 1,
  matchStrategy: status === 'unmatched' ? 'none' : 'isrc',
  status,
  trackKey,
})

beforeEach(() => {
  window.localStorage.clear()
})

describe('sent songs', () => {
  it('returns an empty set when nothing is stored', () => {
    expect(loadSentSongKeys(now)).toEqual(new Set())
  })

  it('returns the keys that were added', () => {
    addSentSongs(['spotify:track:a', 'spotify:track:b'], now)

    expect(loadSentSongKeys(now)).toEqual(new Set(['spotify:track:a', 'spotify:track:b']))
  })

  it('keeps earlier keys when more are added', () => {
    addSentSongs(['spotify:track:a'], now)
    addSentSongs(['spotify:track:b'], now + DAY_MS)

    expect(loadSentSongKeys(now + DAY_MS)).toEqual(new Set(['spotify:track:a', 'spotify:track:b']))
  })

  it('removes only the given keys', () => {
    addSentSongs(['spotify:track:a', 'spotify:track:b'], now)

    removeSentSongs(['spotify:track:a'], now)

    expect(loadSentSongKeys(now)).toEqual(new Set(['spotify:track:b']))
  })

  it(`ignores keys sent more than ${SENT_SONG_MAX_AGE_DAYS} days ago`, () => {
    addSentSongs(['spotify:track:old'], now)
    addSentSongs(['spotify:track:new'], now + 60 * DAY_MS)

    expect(loadSentSongKeys(now + SENT_SONG_MAX_AGE_DAYS * DAY_MS)).toEqual(new Set(['spotify:track:new']))
  })

  it('drops expired keys from storage when adding', () => {
    addSentSongs(['spotify:track:old'], now)

    addSentSongs(['spotify:track:new'], now + SENT_SONG_MAX_AGE_DAYS * DAY_MS)

    expect(Object.keys(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}'))).toEqual(['spotify:track:new'])
  })

  it('returns an empty set when the stored JSON is corrupt', () => {
    window.localStorage.setItem(STORAGE_KEY, '{not json')

    expect(loadSentSongKeys(now)).toEqual(new Set())
  })

  it('returns an empty set when the stored value is not an object', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['spotify:track:a']))

    expect(loadSentSongKeys(now)).toEqual(new Set())
  })

  it('ignores entries without a numeric timestamp', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ 'spotify:track:a': 'yesterday', 'spotify:track:b': now }))

    expect(loadSentSongKeys(now)).toEqual(new Set(['spotify:track:b']))
  })

  it('replaces corrupt storage when adding', () => {
    window.localStorage.setItem(STORAGE_KEY, '{not json')

    addSentSongs(['spotify:track:a'], now)

    expect(loadSentSongKeys(now)).toEqual(new Set(['spotify:track:a']))
  })

  it('finds the sent songs that matched or matched ambiguously', () => {
    const matches = [
      buildMatch('spotify:track:matched', 'matched'),
      buildMatch('spotify:track:ambiguous', 'ambiguous'),
      buildMatch('spotify:track:missing', 'unmatched'),
      buildMatch('spotify:track:not-sent', 'matched'),
    ]
    const sentSongKeys = new Set(['spotify:track:matched', 'spotify:track:ambiguous', 'spotify:track:missing'])

    expect(foundSentSongKeys(matches, sentSongKeys)).toEqual(['spotify:track:matched', 'spotify:track:ambiguous'])
  })
})
