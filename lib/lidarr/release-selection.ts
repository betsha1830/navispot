import type { MbReleaseGroup } from '@/lib/musicbrainz/server-client'
import {
  calculateSimilarity,
  normalizeAlbumName,
  normalizeArtistName,
  stripTitleSuffix,
} from '@/lib/matching/fuzzy'
import type { LidarrAlbum } from './server-client'
import type { SongToResolve } from './types'

const MINIMUM_SIMILARITY = 0.6
const BRACKETED_FEATURE_PATTERN = /\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]/gi
const TRAILING_FEATURE_PATTERN = /\s+(?:feat\.?|ft\.?|featuring)\s.*?(?=\s*[([]|\s+[-–—]\s|$)/i
const BRACKETED_VERSION_PATTERN =
  /\s*[([][^)\]]*\b(?:remix|mix|edit|vip|remaster(?:ed)?|version|live|bootleg|rework|extended)\b[^)\]]*[)\]]/gi
const DASHED_VERSION_PATTERN =
  /\s+[-–—]\s+[^-–—]*\b(?:remix|mix|edit|vip|remaster(?:ed)?|version|live|bootleg|rework|extended)\b[^-–—]*$/i
const KEPT_VERSION_PATTERN = /\b(?:remix|vip|bootleg|rework|live|acoustic)\b|(?<!\boriginal\s+)\bmix\b/i
const IGNORED_QUALIFIER_PATTERN =
  /\b(?:remaster(?:ed)?|radio\s+edit|(?:single|album)\s+version|version|explicit|clean|\d{4})\b|\b(?:feat\.?|ft\.?|featuring)\s.*$/gi
const QUALIFIER_SEPARATOR_PATTERN = /[()[\]\-–—~/]+/
const SINGLE_LIKE_TYPES = ['single', 'ep']

interface Candidate<T> {
  source: T
  title: string
  type: string
  date?: string
  inLibrary?: boolean
}

interface Selection<T> {
  source: T
  fellBackToAlbum: boolean
}

const keptVersionQualifiers = (strippedSuffix: string): string[] =>
  strippedSuffix
    .split(QUALIFIER_SEPARATOR_PATTERN)
    .filter((qualifier) => KEPT_VERSION_PATTERN.test(qualifier))
    .map((qualifier) => qualifier.replace(IGNORED_QUALIFIER_PATTERN, ' ').trim())

const normaliseTitleWithoutFeatures = (title: string): string => {
  const baseTitle = stripTitleSuffix(title)

  return normalizeAlbumName([baseTitle, ...keptVersionQualifiers(title.slice(baseTitle.length))].join(' '))
}

/**
 * Normalises a title for comparing releases. Featured-artist credits (bracketed or trailing)
 * are dropped, as are bracketed or dash-separated qualifiers such as remastered, radio edit,
 * single or album version, original mix, explicit or clean, so `Song ft. Someone - Radio Edit`
 * compares equal to `Song`. Remix, mix, VIP, bootleg, rework, live and acoustic qualifiers are
 * kept, so `Song (VIP Remix)` and `Song - VIP Remix` stay distinct from `Song`.
 */
export const normaliseTitle = (title: string): string =>
  normaliseTitleWithoutFeatures(
    title.replace(BRACKETED_FEATURE_PATTERN, '').replace(TRAILING_FEATURE_PATTERN, '').trim(),
  )

/**
 * Cleans a song title for use as a search term only: drops featured artists and remix, edit,
 * VIP or remaster suffixes, but keeps any other bracketed or dashed part of the title.
 */
export const cleanSearchTitle = (title: string): string =>
  title
    .replace(BRACKETED_FEATURE_PATTERN, '')
    .replace(BRACKETED_VERSION_PATTERN, '')
    .replace(TRAILING_FEATURE_PATTERN, '')
    .replace(DASHED_VERSION_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim()

const scoreCandidates = <T>(
  candidates: Candidate<T>[],
  target: string
): { candidate: Candidate<T>; score: number }[] =>
  candidates.map((candidate) => ({
    candidate,
    score: calculateSimilarity(normaliseTitle(candidate.title), normaliseTitle(target)),
  }))

const isSameArtist = (candidateArtist: string, songArtist: string): boolean =>
  calculateSimilarity(normalizeArtistName(candidateArtist), normalizeArtistName(songArtist)) >= MINIMUM_SIMILARITY

const compareDates = (first?: string, second?: string): number => {
  if (first === second) return 0
  if (!first) return 1
  if (!second) return -1
  return first < second ? -1 : 1
}

const pickBest = <T>(
  candidates: Candidate<T>[],
  target: string
): Candidate<T> | null => {
  const [best] = scoreCandidates(candidates, target)
    .filter(({ score }) => score >= MINIMUM_SIMILARITY)
    .sort(
      (first, second) =>
        Number(second.candidate.inLibrary ?? false) - Number(first.candidate.inLibrary ?? false) ||
        second.score - first.score ||
        compareDates(first.candidate.date, second.candidate.date)
    )

  return best?.candidate ?? null
}

const pickFullRelease = <T>(
  candidates: Candidate<T>[],
  song: SongToResolve
): Candidate<T> | null => {
  const albums = candidates.filter(({ type }) => type.toLowerCase() === 'album')

  return pickBest(albums.length > 0 ? albums : candidates, song.album)
}

const select = <T>(candidates: Candidate<T>[], song: SongToResolve): Selection<T> | null => {
  if (song.mode === 'single') {
    const singles = candidates.filter(({ type }) => SINGLE_LIKE_TYPES.includes(type.toLowerCase()))
    const single = pickBest(singles, song.title)
    if (single) return { source: single.source, fellBackToAlbum: false }

    const fallback = pickFullRelease(candidates, song)
    return fallback ? { source: fallback.source, fellBackToAlbum: true } : null
  }

  const album = pickFullRelease(candidates, song)
  return album ? { source: album.source, fellBackToAlbum: false } : null
}

export const pickReleaseGroup = (
  groups: MbReleaseGroup[],
  song: SongToResolve
): { group: MbReleaseGroup; fellBackToAlbum: boolean } | null => {
  const selection = select(
    groups.map((group) => ({
      source: group,
      title: group.title,
      type: group.primaryType ?? 'Other',
      date: group.firstReleaseDate,
    })),
    song
  )

  return selection && { group: selection.source, fellBackToAlbum: selection.fellBackToAlbum }
}

export const pickLidarrAlbum = (
  albums: LidarrAlbum[],
  song: SongToResolve
): { album: LidarrAlbum; fellBackToAlbum: boolean } | null => {
  const selection = select(
    albums.filter(({ artist }) => isSameArtist(artist.artistName, song.artist)).map((album) => ({
      source: album,
      title: album.title,
      type: album.albumType,
      date: album.releaseDate,
      inLibrary: album.id !== undefined,
    })),
    song
  )

  return selection && { album: selection.source, fellBackToAlbum: selection.fellBackToAlbum }
}

export type SearchStage = 'single' | 'album-fallback' | 'full-release'

/**
 * Lists the Lidarr search terms for a stage of the text lookup, in the order to try them,
 * without duplicates. A term whose title or album part is empty is skipped, so the artist is
 * never searched alone.
 */
export const buildSearchTerms = (song: SongToResolve, stage: SearchStage): string[] => {
  const artist = song.artist.trim()
  const title = song.title.trim()
  const cleanTitle = cleanSearchTitle(title)
  const album = song.album.trim()
  const withArtist = (part: string): [string, string] => [part, `${artist} ${part}`.trim()]
  const alone = (part: string): [string, string] => [part, part]

  const termsByStage: Record<SearchStage, [string, string][]> = {
    single: [withArtist(title), withArtist(cleanTitle), alone(cleanTitle)],
    'album-fallback': [withArtist(album), alone(album)],
    'full-release': [withArtist(album), alone(album), withArtist(cleanTitle)],
  }

  return [...new Set(termsByStage[stage].filter(([part]) => part !== '').map(([, term]) => term))]
}
