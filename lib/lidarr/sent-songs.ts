import type { TrackMatch } from '@/types/matching'

const SENT_SONGS_STORAGE_KEY = 'navispot-lidarr-sent-songs'

export const SENT_SONG_MAX_AGE_DAYS = 90

const MAX_AGE_MS = SENT_SONG_MAX_AGE_DAYS * 24 * 60 * 60 * 1000

type SentSongTimes = Record<string, number>

const isFresh = (sentAt: unknown, now: number): sentAt is number =>
  typeof sentAt === 'number' && Number.isFinite(sentAt) && now - sentAt < MAX_AGE_MS

const readSentSongTimes = (now: number): SentSongTimes => {
  if (typeof window === 'undefined') return {}
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(SENT_SONGS_STORAGE_KEY) ?? 'null')
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}

    return Object.fromEntries(Object.entries(stored).filter(([, sentAt]) => isFresh(sentAt, now)))
  } catch {
    return {}
  }
}

const writeSentSongTimes = (sentSongTimes: SentSongTimes): void => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SENT_SONGS_STORAGE_KEY, JSON.stringify(sentSongTimes))
  } catch {
    // Ignore: losing this only means a downloaded song waits for a full re-export
  }
}

/**
 * Returns the track keys of songs sent to Lidarr within the last 90 days.
 */
export const loadSentSongKeys = (now: number = Date.now()): Set<string> => new Set(Object.keys(readSentSongTimes(now)))

/**
 * Records the given track keys as sent to Lidarr now, dropping entries older than 90 days.
 */
export const addSentSongs = (trackKeys: string[], now: number = Date.now()): void => {
  if (trackKeys.length === 0) return
  writeSentSongTimes({ ...readSentSongTimes(now), ...Object.fromEntries(trackKeys.map((trackKey) => [trackKey, now])) })
}

/**
 * Forgets the given track keys, for songs that have since matched in Navidrome.
 */
export const removeSentSongs = (trackKeys: string[], now: number = Date.now()): void => {
  if (trackKeys.length === 0) return
  const removedKeys = new Set(trackKeys)

  writeSentSongTimes(
    Object.fromEntries(Object.entries(readSentSongTimes(now)).filter(([trackKey]) => !removedKeys.has(trackKey))),
  )
}

/**
 * Returns the keys of sent songs that matched (or matched ambiguously) in Navidrome.
 */
export const foundSentSongKeys = (matches: TrackMatch[], sentSongKeys: ReadonlySet<string>): string[] =>
  matches
    .filter((match) => (match.status === 'matched' || match.status === 'ambiguous') && sentSongKeys.has(match.trackKey))
    .map((match) => match.trackKey)
