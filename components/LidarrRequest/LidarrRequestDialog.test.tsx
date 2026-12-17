import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { LidarrRequestDialog } from './LidarrRequestDialog'
import { saveLidarrSettings, type LidarrSettings } from '@/lib/settings/lidarr-settings'
import { loadSentSongKeys } from '@/lib/lidarr/sent-songs'
import type { Song } from '@/components/Dashboard/SongsPanel'
import type {
  LidarrOptions,
  RequestResult,
  RequestTarget,
  ResolvedRelease,
  ResolveResult,
  SongToResolve,
} from '@/lib/lidarr/types'

const toast = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
  showWarning: vi.fn(),
}))

vi.mock('@/components/Toast', () => ({ useToast: () => toast }))

const settings: LidarrSettings = {
  accessCode: 'secret-code',
  defaultMode: 'full-release',
  rootFolderPath: '/music',
  qualityProfileId: 3,
  metadataProfileId: 4,
}

const defaultOptions: LidarrOptions = {
  rootFolders: [{ path: '/music' }],
  qualityProfiles: [{ id: 3, name: 'Lossless' }],
  metadataProfiles: [{ id: 4, name: 'Standard', allowsSingles: true, allowsEps: true }],
}

const buildSong = (id: string, overrides: Partial<Song> = {}): Song => ({
  spotifyTrackId: id,
  title: `Title ${id}`,
  album: `Album ${id}`,
  artist: `Artist ${id}`,
  duration: '3:00',
  exportStatus: 'failed',
  ...overrides,
})

const buildRelease = (key: string, overrides: Partial<ResolvedRelease> = {}): ResolvedRelease => ({
  foreignAlbumId: `release-${key}`,
  title: `Release ${key}`,
  artistName: `Artist ${key}`,
  foreignArtistId: `artist-${key}`,
  releaseType: 'Album',
  year: 2020,
  ...overrides,
})

interface FetchStubOptions {
  release?: (song: SongToResolve) => ResolvedRelease | null
  resolve?: (songs: SongToResolve[]) => Promise<Response>
  options?: LidarrOptions
  request?: (targets: RequestTarget[]) => RequestResult[]
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const resolvedResponse = (songs: SongToResolve[], release: (song: SongToResolve) => ResolvedRelease | null): Response =>
  jsonResponse({
    results: songs.map(
      (song): ResolveResult => ({
        key: song.key,
        release: release(song),
        foundBy: 'isrc',
        fellBackToAlbum: false,
      }),
    ),
  })

const fallbackResponse = (songs: SongToResolve[]): Response =>
  jsonResponse({
    results: songs.map(
      (song): ResolveResult => ({ key: song.key, release: buildRelease(song.key), foundBy: 'text', fellBackToAlbum: true }),
    ),
  })

const stubFetch = (stub: FetchStubOptions = {}): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined

    if (url === '/api/lidarr/options') return jsonResponse(stub.options ?? defaultOptions)
    if (url === '/api/lidarr/resolve') {
      return stub.resolve
        ? stub.resolve(body.songs)
        : resolvedResponse(body.songs, stub.release ?? ((song) => buildRelease(song.key)))
    }
    if (url === '/api/lidarr/request') {
      return jsonResponse({
        results:
          stub.request?.(body.targets) ??
          body.targets.map((target: RequestTarget): RequestResult => ({
            foreignAlbumId: target.foreignAlbumId,
            outcome: 'requested',
          })),
      })
    }

    return jsonResponse({ error: { message: 'Not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)

  return fetchMock
}

const callsTo = (fetchMock: ReturnType<typeof vi.fn>, url: string): unknown[][] =>
  fetchMock.mock.calls.filter(([calledUrl]) => calledUrl === url)

const resolveBodies = (fetchMock: ReturnType<typeof vi.fn>): SongToResolve[][] =>
  callsTo(fetchMock, '/api/lidarr/resolve').map(([, init]) => JSON.parse(String((init as RequestInit).body)).songs)

const songIds = (count: number): string[] => Array.from({ length: count }, (_, index) => String(index + 1))

const flushTimers = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

const renderDialog = (songs: Song[]): ReturnType<typeof render> =>
  render(<LidarrRequestDialog songs={songs} open onClose={vi.fn()} />)

const ClosableDialog = ({ songs }: { songs: Song[] }): ReactElement => {
  const [isOpen, setIsOpen] = useState(true)

  return <LidarrRequestDialog songs={songs} open={isOpen} onClose={() => setIsOpen(false)} />
}

const failingFirstLookup = (failingKeys: string[]): ((songs: SongToResolve[]) => Promise<Response>) => {
  const attempted = new Set<string>()

  return async (songs) => {
    const results = songs.map((song): ResolveResult => {
      const isFirstFailingAttempt = failingKeys.includes(song.key) && !attempted.has(song.key)
      attempted.add(song.key)

      return isFirstFailingAttempt
        ? { key: song.key, release: null, foundBy: null, fellBackToAlbum: false, error: 'Lidarr returned an unexpected response' }
        : { key: song.key, release: buildRelease(song.key), foundBy: 'isrc', fellBackToAlbum: false }
    })

    return jsonResponse({ results })
  }
}

const failingSecondRequest = (fetchMock: ReturnType<typeof vi.fn>): void => {
  const defaultImplementation = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>
  let requestCount = 0
  fetchMock.mockImplementation(async (url: string, init?: RequestInit): Promise<Response> => {
    if (url === '/api/lidarr/request') requestCount += 1

    return url === '/api/lidarr/request' && requestCount === 2
      ? jsonResponse({ error: { message: 'Lidarr is unreachable' } }, 502)
      : defaultImplementation(url, init)
  })
}

const requestBodies = (fetchMock: ReturnType<typeof vi.fn>): RequestTarget[][] =>
  callsTo(fetchMock, '/api/lidarr/request').map(([, init]) => JSON.parse(String((init as RequestInit).body)).targets)

const renderManySongs = (count: number): ReturnType<typeof render> =>
  renderDialog(songIds(count).map((id) => buildSong(id)))

const checkboxLabels = (): (string | null)[] =>
  screen.getAllByRole('checkbox').map((checkbox) => checkbox.getAttribute('aria-label'))

const waitForLookupToFinish = async (): Promise<void> => {
  await waitFor(() => expect(screen.queryByText(/Looking up/)).toBeNull())
}

beforeEach(() => {
  window.localStorage.clear()
  saveLidarrSettings(settings)
  Object.values(toast).forEach((spy) => spy.mockReset())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('LidarrRequestDialog', () => {
  it('resolves 25 songs in batches of ten', async () => {
    const fetchMock = stubFetch()

    renderDialog(songIds(25).map((id) => buildSong(id)))
    await waitForLookupToFinish()

    expect(resolveBodies(fetchMock).map((batch) => batch.length)).toEqual([10, 10, 5])
  })

  it('keeps two batches in flight at once', async () => {
    const fetchMock = stubFetch({ resolve: () => new Promise<Response>(() => undefined) })

    renderDialog(songIds(45).map((id) => buildSong(id)))
    await waitFor(() => expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(2))
    await flushTimers()

    expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(2)
  })

  it('starts the next batch as soon as one of the two in flight returns', async () => {
    const finishers: (() => void)[] = []
    const fetchMock = stubFetch({
      resolve: (songs) =>
        new Promise<Response>((resolve) => {
          finishers.push((): void => resolve(resolvedResponse(songs, (song) => buildRelease(song.key))))
        }),
    })
    renderDialog(songIds(45).map((id) => buildSong(id)))
    await waitFor(() => expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(2))

    finishers[1]()

    await waitFor(() => expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(3))
  })

  it('starts no further batch after the dialog is closed during the first batches', async () => {
    let finishFirstBatch: (response: Response) => void = () => undefined
    const fetchMock = stubFetch({
      resolve: (songs) =>
        new Promise<Response>((resolve) => {
          finishFirstBatch = (): void => resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
        }),
    })
    render(<ClosableDialog songs={songIds(25).map((id) => buildSong(id))} />)
    await waitFor(() => expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(2))

    fireEvent.click(screen.getByRole('button', { name: 'Close Lidarr request' }))
    finishFirstBatch(jsonResponse({ results: [] }))
    await flushTimers()

    expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(2)
  })

  it('counts both batches in flight in the lookup progress', async () => {
    stubFetch({ resolve: () => new Promise<Response>(() => undefined) })

    renderDialog(songIds(25).map((id) => buildSong(id)))

    expect(await screen.findByText('Looking up 20 of 25 songs…')).not.toBeNull()
  })

  it('counts the next batch in the lookup progress once a batch returns', async () => {
    let resolveCallCount = 0
    stubFetch({
      resolve: (songs) => {
        resolveCallCount += 1

        return resolveCallCount === 1
          ? Promise.resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
          : new Promise<Response>(() => undefined)
      },
    })

    renderDialog(songIds(25).map((id) => buildSong(id)))

    expect(await screen.findByText('Looking up 25 of 25 songs…')).not.toBeNull()
  })

  it('advances the progress bar by the songs looked up', async () => {
    let resolveCallCount = 0
    stubFetch({
      resolve: (songs) => {
        resolveCallCount += 1

        return resolveCallCount === 1
          ? Promise.resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
          : new Promise<Response>(() => undefined)
      },
    })

    renderDialog(songIds(25).map((id) => buildSong(id)))

    await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('10'))
  })

  it('shows a looking-up row for every song before any lookup returns', async () => {
    stubFetch({ resolve: () => new Promise<Response>(() => undefined) })

    renderDialog(['1', '2', '3'].map((id) => buildSong(id)))

    expect(await screen.findAllByText('Looking up…')).toHaveLength(3)
  })

  it('disables the checkbox of a row that is still being looked up', async () => {
    stubFetch({ resolve: () => new Promise<Response>(() => undefined) })

    renderDialog([buildSong('1')])

    expect(((await screen.findByRole('checkbox', { name: 'Request Title 1' })) as HTMLInputElement).disabled).toBe(true)
  })

  it('fills rows in place in song order as batches return', async () => {
    let resolveCallCount = 0
    stubFetch({
      resolve: (songs) => {
        resolveCallCount += 1

        return resolveCallCount === 1
          ? Promise.resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
          : new Promise<Response>(() => undefined)
      },
    })

    renderDialog(songIds(12).map((id) => buildSong(id)))
    await screen.findByRole('checkbox', { name: 'Request Release 10' })

    expect(checkboxLabels()).toEqual([
      ...songIds(10).map((id) => `Request Release ${id}`),
      'Request Title 11',
      'Request Title 12',
    ])
  })

  it('shows songs sharing a release as one row at the first song position', async () => {
    stubFetch({ release: (song) => buildRelease(song.key === '3' ? '1' : song.key) })

    renderDialog(['1', '2', '3'].map((id) => buildSong(id)))
    await waitForLookupToFinish()

    expect(checkboxLabels()).toEqual(['Request Release 1', 'Request Release 2'])
  })

  it('summarises the lookup results above the table', async () => {
    stubFetch({ release: (song) => (song.key === '3' ? null : buildRelease(song.key)) })

    renderDialog(['1', '2', '3'].map((id) => buildSong(id)))

    expect(await screen.findByText('2 releases found · 1 song not found')).not.toBeNull()
  })

  it('updates the lookup summary as each batch returns', async () => {
    let resolveCallCount = 0
    stubFetch({
      resolve: (songs) => {
        resolveCallCount += 1

        return resolveCallCount === 1
          ? Promise.resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
          : new Promise<Response>(() => undefined)
      },
    })

    renderDialog(songIds(12).map((id) => buildSong(id)))

    expect(await screen.findByText('10 releases found')).not.toBeNull()
  })

  it('looks up a track that appears in two playlists only once', async () => {
    const fetchMock = stubFetch()

    renderDialog([buildSong('1'), buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    expect(resolveBodies(fetchMock)[0].map((song) => song.key)).toEqual(['1', '2'])
  })

  it('uses the first credited artist when a song has no primary artist', async () => {
    const fetchMock = stubFetch()

    renderDialog([buildSong('1', { artist: 'Daft Punk, Pharrell Williams' })])
    await waitForLookupToFinish()

    expect(resolveBodies(fetchMock)[0][0].artist).toBe('Daft Punk')
  })

  it('sends the primary artist, ISRC and default mode for each song', async () => {
    const fetchMock = stubFetch()

    renderDialog([buildSong('1', { artist: 'A, B', primaryArtist: 'B', isrc: 'GBAYE0000001' })])
    await waitForLookupToFinish()

    expect(resolveBodies(fetchMock)[0][0]).toEqual({
      key: '1',
      isrc: 'GBAYE0000001',
      artist: 'B',
      album: 'Album 1',
      title: 'Title 1',
      mode: 'full-release',
    })
  })

  it('disables the checkbox of a release that is already monitored', async () => {
    stubFetch({ release: (song) => buildRelease(song.key, { lidarrAlbumId: 9, monitored: true }) })

    renderDialog([buildSong('1')])

    expect(((await screen.findByRole('checkbox', { name: 'Request Release 1' })) as HTMLInputElement).disabled).toBe(true)
  })

  it('shows a monitored release as already in Lidarr', async () => {
    stubFetch({ release: (song) => buildRelease(song.key, { lidarrAlbumId: 9, monitored: true }) })

    renderDialog([buildSong('1')])

    expect(await screen.findByText('Already in Lidarr')).not.toBeNull()
  })

  it('shows an unmonitored release in the library as in Lidarr but not monitored', async () => {
    stubFetch({ release: (song) => buildRelease(song.key, { lidarrAlbumId: 9, monitored: false }) })

    renderDialog([buildSong('1')])

    expect(await screen.findByText('In Lidarr, not monitored')).not.toBeNull()
  })

  it('ticks an unmonitored release in the library so that Send monitors it', async () => {
    stubFetch({ release: (song) => buildRelease(song.key, { lidarrAlbumId: 9, monitored: false }) })

    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    expect((screen.getByRole('checkbox', { name: 'Request Release 1' }) as HTMLInputElement).checked).toBe(true)
  })

  it('disables the checkbox of a song with no release', async () => {
    stubFetch({ release: () => null })

    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    expect(((await screen.findByRole('checkbox', { name: 'Request Title 1' })) as HTMLInputElement).disabled).toBe(true)
  })

  it('checks every sendable row by default', async () => {
    stubFetch()

    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    expect(screen.getAllByRole('checkbox').every((checkbox) => (checkbox as HTMLInputElement).checked)).toBe(true)
  })

  it('shows the release artist in the Release cell', async () => {
    stubFetch({ release: (song) => buildRelease(song.key, { artistName: 'Daft Punk' }) })

    renderDialog([buildSong('1')])

    expect(await screen.findByText('Daft Punk')).not.toBeNull()
  })

  it('labels the single mode option "Just this song"', async () => {
    stubFetch()

    renderDialog([buildSong('1')])

    const modeSelect = await screen.findByRole('combobox', { name: 'Mode for Release 1' })
    expect([...(modeSelect as HTMLSelectElement).options].map((option) => option.text)).toEqual(['Full release', 'Just this song'])
  })

  it('ticks a row that fell back to an album by default', async () => {
    stubFetch({ resolve: async (songs) => fallbackResponse(songs) })

    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    expect((screen.getByRole('checkbox', { name: 'Request Release 1' }) as HTMLInputElement).checked).toBe(true)
  })

  it('lets the user untick a row that fell back to an album', async () => {
    stubFetch({ resolve: async (songs) => fallbackResponse(songs) })
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Request Release 1' }))

    expect((screen.getByRole('checkbox', { name: 'Request Release 1' }) as HTMLInputElement).checked).toBe(false)
  })

  it('keeps a row unticked after a mode change that resolves to the same release', async () => {
    stubFetch({
      resolve: async (songs) =>
        songs[0].mode === 'single' ? fallbackResponse(songs) : resolvedResponse(songs, (song) => buildRelease(song.key)),
    })
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Request Release 1' }))

    fireEvent.change(screen.getByRole('combobox', { name: 'Mode for Release 1' }), { target: { value: 'single' } })
    await screen.findByText(/fell back to album/)

    expect((screen.getByRole('checkbox', { name: 'Request Release 1' }) as HTMLInputElement).checked).toBe(false)
  })

  it('requests nothing until Send is clicked', async () => {
    const fetchMock = stubFetch()

    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    expect(callsTo(fetchMock, '/api/lidarr/request')).toHaveLength(0)
  })

  it('posts only the checked rows with the chosen profiles when Send is clicked', async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Request Release 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/lidarr/request')).toHaveLength(1))

    const [, init] = callsTo(fetchMock, '/api/lidarr/request')[0]
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      targets: [{ foreignAlbumId: 'release-2', rootFolderPath: '/music', qualityProfileId: 3, metadataProfileId: 4 }],
    })
  })

  it('disables Send when no row is checked', async () => {
    stubFetch()
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Request Release 1' }))

    expect((screen.getByRole('button', { name: 'Send to Lidarr' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows each row outcome after sending', async () => {
    stubFetch({
      request: () => [
        { foreignAlbumId: 'release-1', outcome: 'requested' },
        { foreignAlbumId: 'release-2', outcome: 'failed', message: 'Lidarr refused' },
      ],
    })
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    expect(await screen.findByText('Requested')).not.toBeNull()
    expect(screen.getByText('Failed: Lidarr refused')).not.toBeNull()
  })

  it('shows one summary toast after sending', async () => {
    stubFetch({
      request: () => [
        { foreignAlbumId: 'release-1', outcome: 'requested' },
        { foreignAlbumId: 'release-2', outcome: 'already-requested' },
        { foreignAlbumId: 'release-3', outcome: 'failed' },
      ],
    })
    renderDialog([buildSong('1'), buildSong('2'), buildSong('3')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    await waitFor(() =>
      expect(toast.showWarning).toHaveBeenCalledWith('Requested 1 release, 1 already requested, 1 failed'),
    )
  })

  it('remembers requested and already-requested songs as sent to Lidarr', async () => {
    stubFetch({
      request: () => [
        { foreignAlbumId: 'release-1', outcome: 'requested' },
        { foreignAlbumId: 'release-2', outcome: 'already-requested' },
        { foreignAlbumId: 'release-3', outcome: 'failed' },
      ],
    })
    renderDialog([buildSong('1'), buildSong('2'), buildSong('3')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await screen.findByText('Requested')

    expect(loadSentSongKeys()).toEqual(new Set(['1', '2']))
  })

  it('remembers every song of a release that groups several songs', async () => {
    stubFetch({ release: () => buildRelease('shared') })
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await screen.findByText('Requested')

    expect(loadSentSongKeys()).toEqual(new Set(['1', '2']))
  })

  it('remembers no songs when the request fails', async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()
    fetchMock.mockImplementation(async () => jsonResponse({ error: { message: 'Lidarr is unreachable' } }, 502))

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await waitFor(() => expect(toast.showError).toHaveBeenCalled())

    expect(loadSentSongKeys()).toEqual(new Set())
  })

  it('shows an error toast when the request fails', async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()
    fetchMock.mockImplementation(async () => jsonResponse({ error: { message: 'Lidarr is unreachable' } }, 502))

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('Lidarr is unreachable'))
  })

  it('sends more than 100 releases in batches of at most 100', async () => {
    const fetchMock = stubFetch()
    renderManySongs(150)
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await waitFor(() => expect(toast.showSuccess).toHaveBeenCalled())

    expect(requestBodies(fetchMock).map((targets) => targets.length)).toEqual([100, 50])
  })

  it('remembers the songs of a completed batch as sent when a later batch fails', async () => {
    const fetchMock = stubFetch()
    renderManySongs(150)
    await waitForLookupToFinish()
    failingSecondRequest(fetchMock)

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await waitFor(() => expect(toast.showWarning).toHaveBeenCalled())

    expect(loadSentSongKeys()).toEqual(new Set(songIds(100)))
  })

  it('marks the rows of a failed batch as failed', async () => {
    const fetchMock = stubFetch()
    renderManySongs(150)
    await waitForLookupToFinish()
    failingSecondRequest(fetchMock)

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    await waitFor(() => expect(screen.getAllByText('Failed: Lidarr is unreachable')).toHaveLength(50))
  })

  it('summarises every batch in one warning toast when a later batch fails', async () => {
    const fetchMock = stubFetch()
    renderManySongs(150)
    await waitForLookupToFinish()
    failingSecondRequest(fetchMock)

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    await waitFor(() =>
      expect(toast.showWarning).toHaveBeenCalledWith('Requested 100 releases, 0 already requested, 50 failed'),
    )
  })

  it('remembers songs whose release is already monitored in Lidarr as sent', async () => {
    stubFetch({
      release: (song) => buildRelease(song.key, song.key === '1' ? { lidarrAlbumId: 9, monitored: true } : {}),
    })

    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    expect(loadSentSongKeys()).toEqual(new Set(['1']))
  })

  it('warns on an EP but not a single when the metadata profile allows only singles', async () => {
    stubFetch({
      release: (song) => buildRelease(song.key, { releaseType: song.key === '1' ? 'Single' : 'EP' }),
      options: { ...defaultOptions, metadataProfiles: [{ id: 4, name: 'Singles', allowsSingles: true, allowsEps: false }] },
    })
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    expect(screen.getAllByLabelText(/won't fetch (singles|EPs)/).map((warning) => warning.getAttribute('aria-label'))).toEqual([
      "Lidarr's metadata profile for this artist won't fetch EPs",
    ])
  })

  it('warns on a single but not an EP when the metadata profile allows only EPs', async () => {
    stubFetch({
      release: (song) => buildRelease(song.key, { releaseType: song.key === '1' ? 'Single' : 'EP' }),
      options: { ...defaultOptions, metadataProfiles: [{ id: 4, name: 'EPs', allowsSingles: false, allowsEps: true }] },
    })
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    expect(screen.getAllByLabelText(/won't fetch (singles|EPs)/).map((warning) => warning.getAttribute('aria-label'))).toEqual([
      "Lidarr's metadata profile for this artist won't fetch singles",
    ])
  })

  it('shows the lookup error on the affected rows', async () => {
    stubFetch({ resolve: async () => jsonResponse({ error: { message: 'MusicBrainz is down' } }, 502) })

    renderDialog([buildSong('1')])

    expect(await screen.findByText('MusicBrainz is down')).not.toBeNull()
  })

  it('warns on a single whose metadata profile excludes singles', async () => {
    stubFetch({
      release: (song) => buildRelease(song.key, { releaseType: 'Single' }),
      options: { ...defaultOptions, metadataProfiles: [{ id: 4, name: 'Albums only', allowsSingles: false, allowsEps: false }] },
    })

    renderDialog([buildSong('1')])

    expect(
      await screen.findByLabelText("Lidarr's metadata profile for this artist won't fetch singles"),
    ).not.toBeNull()
  })

  it("uses the artist's own metadata profile for the singles warning", async () => {
    stubFetch({
      release: (song) =>
        buildRelease(song.key, song.key === '1' ? { releaseType: 'Single' } : { releaseType: 'EP', artistMetadataProfileId: 7 }),
      options: {
        ...defaultOptions,
        metadataProfiles: [
          { id: 4, name: 'Albums only', allowsSingles: false, allowsEps: false },
          { id: 7, name: 'Everything', allowsSingles: true, allowsEps: true },
        ],
      },
    })
    renderDialog([buildSong('1'), buildSong('2')])
    await screen.findByLabelText(/won't fetch (singles|EPs)/)
    await waitForLookupToFinish()

    expect(screen.getAllByLabelText(/won't fetch (singles|EPs)/)).toHaveLength(1)
  })

  it('does not warn on an album row', async () => {
    stubFetch({
      release: (song) => buildRelease(song.key, { releaseType: song.key === '1' ? 'Single' : 'Album' }),
      options: { ...defaultOptions, metadataProfiles: [{ id: 4, name: 'Albums only', allowsSingles: false, allowsEps: false }] },
    })
    renderDialog([buildSong('1'), buildSong('2')])
    await screen.findByLabelText(/won't fetch (singles|EPs)/)
    await waitForLookupToFinish()

    expect(screen.getAllByLabelText(/won't fetch (singles|EPs)/)).toHaveLength(1)
  })

  it("re-resolves only the changed row's songs with the new mode", async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()

    fireEvent.change(screen.getByRole('combobox', { name: 'Mode for Release 2' }), { target: { value: 'single' } })
    await waitFor(() => expect(resolveBodies(fetchMock)).toHaveLength(2))

    expect(resolveBodies(fetchMock)[1]).toEqual([expect.objectContaining({ key: '2', mode: 'single' })])
  })

  it('excludes a row from Send while its new mode is still being looked up', async () => {
    let resolveCallCount = 0
    const fetchMock = stubFetch({
      resolve: (songs) => {
        resolveCallCount += 1

        return resolveCallCount === 1
          ? Promise.resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
          : new Promise<Response>(() => undefined)
      },
    })
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode for Release 2' }), { target: { value: 'single' } })
    await waitFor(() => expect(resolveBodies(fetchMock)).toHaveLength(2))

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/lidarr/request')).toHaveLength(1))

    const [, init] = callsTo(fetchMock, '/api/lidarr/request')[0]
    expect(JSON.parse(String((init as RequestInit).body)).targets.map((target: RequestTarget) => target.foreignAlbumId)).toEqual([
      'release-1',
    ])
  })

  it('disables the checkbox of a row while its new mode is being looked up', async () => {
    let resolveCallCount = 0
    stubFetch({
      resolve: (songs) => {
        resolveCallCount += 1

        return resolveCallCount === 1
          ? Promise.resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
          : new Promise<Response>(() => undefined)
      },
    })
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    fireEvent.change(screen.getByRole('combobox', { name: 'Mode for Release 1' }), { target: { value: 'single' } })

    await waitFor(() =>
      expect((screen.getByRole('checkbox', { name: 'Request Release 1' }) as HTMLInputElement).disabled).toBe(true),
    )
  })

  it("replaces the changed row's release with the re-resolved one", async () => {
    stubFetch({
      release: (song) =>
        song.mode === 'single' ? buildRelease(song.key, { title: 'The Single', foreignAlbumId: 'single-1' }) : buildRelease(song.key),
    })
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    fireEvent.change(screen.getByRole('combobox', { name: 'Mode for Release 1' }), { target: { value: 'single' } })

    expect(await screen.findByRole('checkbox', { name: 'Request The Single' })).not.toBeNull()
  })

  it('offers to retry the failed lookups once lookups finish', async () => {
    stubFetch({ resolve: failingFirstLookup(['2', '3']) })

    renderDialog(['1', '2', '3'].map((id) => buildSong(id)))
    await waitForLookupToFinish()

    expect(screen.getByRole('button', { name: 'Retry failed (2)' })).not.toBeNull()
  })

  it('does not offer a retry when no lookup failed', async () => {
    stubFetch()

    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    expect(screen.queryByRole('button', { name: /Retry failed/ })).toBeNull()
  })

  it('re-resolves only the failed songs when Retry failed is clicked', async () => {
    const fetchMock = stubFetch({ resolve: failingFirstLookup(['2']) })
    renderDialog(['1', '2', '3'].map((id) => buildSong(id)))
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Retry failed (1)' }))
    await waitFor(() => expect(resolveBodies(fetchMock)).toHaveLength(2))

    expect(resolveBodies(fetchMock)[1].map((song) => song.key)).toEqual(['2'])
  })

  it('retries failed songs in batches of at most ten', async () => {
    const failingKeys = songIds(12)
    const fetchMock = stubFetch({ resolve: failingFirstLookup(failingKeys) })
    renderDialog(failingKeys.map((id) => buildSong(id)))
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Retry failed (12)' }))
    await waitFor(() => expect(resolveBodies(fetchMock)).toHaveLength(4))

    expect(resolveBodies(fetchMock).slice(2).map((batch) => batch.length)).toEqual([10, 2])
  })

  it('fills a retried row in place', async () => {
    stubFetch({ resolve: failingFirstLookup(['2']) })
    renderDialog(['1', '2', '3'].map((id) => buildSong(id)))
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Retry failed (1)' }))
    await screen.findByRole('checkbox', { name: 'Request Release 2' })

    expect(checkboxLabels()).toEqual(['Request Release 1', 'Request Release 2', 'Request Release 3'])
  })

  it('starts no further retry batch after the dialog is closed', async () => {
    const failingKeys = songIds(25)
    const failFirst = failingFirstLookup(failingKeys)
    let resolveCallCount = 0
    let finishRetryBatch: () => void = () => undefined
    const fetchMock = stubFetch({
      resolve: (songs) => {
        resolveCallCount += 1
        if (resolveCallCount <= 3) return failFirst(songs)

        return new Promise<Response>((resolve) => {
          finishRetryBatch = (): void => resolve(resolvedResponse(songs, (song) => buildRelease(song.key)))
        })
      },
    })
    render(<ClosableDialog songs={failingKeys.map((id) => buildSong(id))} />)
    await waitForLookupToFinish()
    fireEvent.click(screen.getByRole('button', { name: 'Retry failed (25)' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(5))

    fireEvent.click(screen.getByRole('button', { name: 'Close Lidarr request' }))
    finishRetryBatch()
    await flushTimers()

    expect(callsTo(fetchMock, '/api/lidarr/resolve')).toHaveLength(5)
  })

  it('shows how many releases are being sent on a disabled Send button', async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1'), buildSong('2')])
    await waitForLookupToFinish()
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined))

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    expect(((await screen.findByRole('button', { name: 'Sending 2 releases…' })) as HTMLButtonElement).disabled).toBe(true)
  })

  it('marks the Send button busy while sending', async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined))

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    expect((await screen.findByRole('button', { name: 'Sending 1 release…' })).getAttribute('aria-busy')).toBe('true')
  })

  it('shows Sending on each checked row while sending', async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1'), buildSong('2'), buildSong('3')])
    await waitForLookupToFinish()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Request Release 2' }))
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined))

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))

    expect(await screen.findAllByText('Sending…')).toHaveLength(2)
  })

  it('disables Cancel while sending', async () => {
    const fetchMock = stubFetch()
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined))

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await screen.findByRole('button', { name: 'Sending 1 release…' })

    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('restores the Send button after sending finishes', async () => {
    stubFetch({ request: () => [{ foreignAlbumId: 'release-1', outcome: 'failed' }] })
    renderDialog([buildSong('1')])
    await waitForLookupToFinish()

    fireEvent.click(screen.getByRole('button', { name: 'Send to Lidarr' }))
    await screen.findByText('Failed')

    expect((screen.getByRole('button', { name: 'Send to Lidarr' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
