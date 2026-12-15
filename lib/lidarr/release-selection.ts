import type { MbReleaseGroup } from '@/lib/musicbrainz/server-client'
import {
  calculateSimilarity,
  normalizeAlbumName,
  normalizeArtistName,
  stripTitleSuffix,
} from '@/lib/matching/fuzzy'
import type { LidarrAlbum } from './server-client'
import type { ReleaseMode, SongToResolve } from './types'

const MINIMUM_SIMILARITY = 0.6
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

export const normaliseTitle = (title: string): string =>
  normalizeAlbumName(stripTitleSuffix(title))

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

export const buildTextTerm = (song: SongToResolve, mode: ReleaseMode): string =>
  `${song.artist} ${mode === 'single' ? song.title : song.album}`
