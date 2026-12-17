"use client"

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { useToast } from '@/components/Toast'
import type { Song } from '@/components/Dashboard/SongsPanel'
import { fetchLidarrOptions, requestReleases, resolveSongs } from '@/lib/lidarr/client'
import { groupResolvedSongs, type ReviewRow } from '@/lib/lidarr/grouping'
import type { LidarrOptions, ReleaseMode, RequestResult, ResolveResult } from '@/lib/lidarr/types'
import { addSentSongs } from '@/lib/lidarr/sent-songs'
import { loadLidarrSettings } from '@/lib/settings/lidarr-settings'
import { LidarrRequestRow } from './LidarrRequestRow'
import {
  REQUEST_BATCH_SIZE,
  RESOLVE_BATCHES_IN_FLIGHT,
  RESOLVE_BATCH_SIZE,
  buildRequestTargets,
  buildSongsToResolve,
  chunk,
  failedRequestResults,
  failedResults,
  forEachConcurrently,
  getChosenProfiles,
  isRowSendable,
  isSinglesWarningNeeded,
  monitoredSongKeys,
  requestedSongKeys,
  rowId,
  summariseLookups,
  summariseOutcomes,
} from './request-helpers'

interface LidarrRequestDialogProps {
  songs: Song[]
  open: boolean
  onClose: () => void
}

const withResults = (previous: Map<string, ResolveResult>, results: ResolveResult[]): Map<string, ResolveResult> =>
  new Map([...previous, ...results.map((result) => [result.key, result] as const)])

const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback

/**
 * Looks up the given unmatched songs in Lidarr's catalogue and lets the user choose which
 * releases to request. Nothing is sent to Lidarr until the user clicks Send; closing the dialog
 * aborts any lookup in progress.
 */
export const LidarrRequestDialog = ({ songs, open, onClose }: LidarrRequestDialogProps): ReactElement | null =>
  open ? <LidarrRequestReview songs={songs} onClose={onClose} /> : null

const LidarrRequestReview = ({ songs, onClose }: Omit<LidarrRequestDialogProps, 'open'>): ReactElement => {
  const { showError, showSuccess, showWarning } = useToast()
  const [settings] = useState(loadLidarrSettings)
  const [initialSongs] = useState(() => buildSongsToResolve(songs, settings.defaultMode))
  const [modeOverrides, setModeOverrides] = useState<Map<string, ReleaseMode>>(new Map())
  const [results, setResults] = useState<Map<string, ResolveResult>>(new Map())
  const [progress, setProgress] = useState(() => ({
    started: Math.min(RESOLVE_BATCH_SIZE * RESOLVE_BATCHES_IN_FLIGHT, initialSongs.length),
    completed: 0,
  }))
  const [isResolving, setIsResolving] = useState(initialSongs.length > 0)
  const [busyKeys, setBusyKeys] = useState<Set<string>>(new Set())
  const [tickOverrides, setTickOverrides] = useState<Map<string, boolean>>(new Map())
  const [outcomes, setOutcomes] = useState<Map<string, RequestResult>>(new Map())
  const [sendingAlbumIds, setSendingAlbumIds] = useState<Set<string> | null>(null)
  const [options, setOptions] = useState<LidarrOptions | null>(null)
  const signalRef = useRef<AbortSignal | undefined>(undefined)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    signalRef.current = signal

    fetchLidarrOptions(settings.accessCode).then(
      (nextOptions) => {
        if (!signal.aborted) setOptions(nextOptions)
      },
      (error: unknown) => {
        if (!signal.aborted) showError(errorMessage(error, 'Could not load Lidarr profiles'))
      },
    )

    const lookUpAll = async (): Promise<void> => {
      await forEachConcurrently(
        chunk(initialSongs, RESOLVE_BATCH_SIZE),
        RESOLVE_BATCHES_IN_FLIGHT,
        async (batch) => {
          const batchResults = await resolveSongs(batch, settings.accessCode, signal).catch((error: unknown) =>
            failedResults(batch, errorMessage(error, 'Lookup failed')),
          )
          addSentSongs(monitoredSongKeys(batchResults))
          if (signal.aborted) return
          setResults((previous) => withResults(previous, batchResults))
          setProgress(({ started, completed }) => ({
            completed: completed + batch.length,
            started: Math.min(started + RESOLVE_BATCH_SIZE, initialSongs.length),
          }))
        },
        signal,
      )
      if (!signal.aborted) setIsResolving(false)
    }
    void lookUpAll()

    return (): void => controller.abort()
  }, [initialSongs, settings.accessCode, showError])

  const currentSongs = useMemo(
    () => initialSongs.map((song) => ({ ...song, mode: modeOverrides.get(song.key) ?? song.mode })),
    [initialSongs, modeOverrides],
  )
  const rows = useMemo(() => groupResolvedSongs([...results.values()], currentSongs), [results, currentSongs])

  const outcomeFor = (row: ReviewRow): RequestResult | undefined =>
    row.foreignAlbumId ? outcomes.get(row.foreignAlbumId) : undefined
  const isRowBusy = (row: ReviewRow): boolean => row.songs.some((song) => busyKeys.has(song.key))
  const canSendRow = (row: ReviewRow): boolean => isRowSendable(row, outcomeFor(row)) && !isRowBusy(row)
  const isRowChecked = (row: ReviewRow): boolean => canSendRow(row) && (tickOverrides.get(rowId(row)) ?? true)
  const checkedAlbumIds = rows.filter(isRowChecked).flatMap((row) => (row.foreignAlbumId ? [row.foreignAlbumId] : []))

  const toggleRow = (row: ReviewRow): void =>
    setTickOverrides((previous) => new Map(previous).set(rowId(row), !isRowChecked(row)))

  const changeRowMode = async (row: ReviewRow, mode: ReleaseMode): Promise<void> => {
    const signal = signalRef.current
    const rowKeys = new Set(row.songs.map((song) => song.key))
    const rowSongs = initialSongs.filter((song) => rowKeys.has(song.key)).map((song) => ({ ...song, mode }))

    setModeOverrides((previous) => new Map([...previous, ...rowSongs.map((song) => [song.key, mode] as const)]))
    setBusyKeys((previous) => new Set([...previous, ...rowKeys]))

    const replacements: ResolveResult[] = []
    await forEachConcurrently(
      chunk(rowSongs, RESOLVE_BATCH_SIZE),
      RESOLVE_BATCHES_IN_FLIGHT,
      async (batch) => {
        replacements.push(
          ...(await resolveSongs(batch, settings.accessCode, signal).catch((error: unknown) =>
            failedResults(batch, errorMessage(error, 'Lookup failed')),
          )),
        )
      },
      signal,
    )
    addSentSongs(monitoredSongKeys(replacements))
    if (signal?.aborted) return

    setResults((previous) => withResults(previous, replacements))
    setBusyKeys((previous) => new Set([...previous].filter((key) => !rowKeys.has(key))))
  }

  const failedSongKeys = new Set(
    rows.filter((row) => row.error !== undefined && !isRowBusy(row)).flatMap((row) => row.songs.map((song) => song.key)),
  )

  const retryFailed = async (): Promise<void> => {
    const signal = signalRef.current
    const retriedSongs = currentSongs.filter((song) => failedSongKeys.has(song.key))

    setBusyKeys((previous) => new Set([...previous, ...failedSongKeys]))

    await forEachConcurrently(
      chunk(retriedSongs, RESOLVE_BATCH_SIZE),
      RESOLVE_BATCHES_IN_FLIGHT,
      async (batch) => {
        const batchResults = await resolveSongs(batch, settings.accessCode, signal).catch((error: unknown) =>
          failedResults(batch, errorMessage(error, 'Lookup failed')),
        )
        addSentSongs(monitoredSongKeys(batchResults))
        if (signal?.aborted) return

        const batchKeys = new Set(batch.map((song) => song.key))
        setResults((previous) => withResults(previous, batchResults))
        setBusyKeys((previous) => new Set([...previous].filter((key) => !batchKeys.has(key))))
      },
      signal,
    )
  }

  const send = async (): Promise<void> => {
    const profiles = getChosenProfiles(settings)
    if (!profiles) {
      showError('Choose Lidarr profiles in Settings first')
      return
    }

    const signal = signalRef.current
    const targets = buildRequestTargets(checkedAlbumIds, profiles)
    setSendingAlbumIds(new Set(targets.map((target) => target.foreignAlbumId)))

    const batches = chunk(targets, REQUEST_BATCH_SIZE)
    const allResults: RequestResult[] = []
    const batchErrors: string[] = []
    try {
      for (const batch of batches) {
        const batchResults = await requestReleases(batch, settings.accessCode).catch((error: unknown) => {
          const message = errorMessage(error, 'Could not send to Lidarr')
          batchErrors.push(message)

          return failedRequestResults(batch, message)
        })
        addSentSongs(requestedSongKeys(rows, batchResults))
        allResults.push(...batchResults)
        if (!signal?.aborted) {
          setOutcomes(
            (previous) => new Map([...previous, ...batchResults.map((result) => [result.foreignAlbumId, result] as const)]),
          )
        }
      }

      if (batchErrors.length === batches.length) {
        showError(batchErrors[0])
      } else {
        const hasFailures = allResults.some((result) => result.outcome === 'failed')
        ;(hasFailures ? showWarning : showSuccess)(summariseOutcomes(allResults))
      }
    } finally {
      if (!signal?.aborted) setSendingAlbumIds(null)
    }
  }

  const isSending = sendingAlbumIds !== null
  const total = initialSongs.length
  const progressPercent = total > 0 ? Math.round((progress.completed / total) * 100) : 100

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lidarr-request-title"
    >
      <div className="absolute inset-0 bg-black/50 dark:bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-4xl mx-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-6 py-4">
          <h2 id="lidarr-request-title" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Send to Lidarr
          </h2>
          <button
            onClick={onClose}
            aria-label="Close Lidarr request"
            className="rounded-md p-1.5 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {isResolving && (
          <div className="px-6 pt-4">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {`Looking up ${progress.started} of ${total} songs…`}
            </p>
            <div
              role="progressbar"
              aria-label="Lookup progress"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={progress.completed}
              className="mt-2 h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
            >
              <div className="h-full bg-blue-500 transition-all" style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
        )}

        <div className="flex min-h-9 items-center justify-between gap-4 px-6 pt-3">
          <p aria-live="polite" className="text-sm text-zinc-600 dark:text-zinc-400">
            {summariseLookups(rows.filter((row) => !isRowBusy(row)))}
          </p>
          {!isResolving && failedSongKeys.size > 0 && (
            <button
              onClick={() => void retryFailed()}
              disabled={isSending}
              className="shrink-0 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              {`Retry failed (${failedSongKeys.size})`}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-auto px-6 py-4">
          <table className="w-full">
            <thead className="bg-zinc-50 dark:bg-zinc-800/95">
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <th className="px-3 py-2 w-8">
                  <span className="sr-only">Request</span>
                </th>
                <th className="px-3 py-2">Songs</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2">Release</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <LidarrRequestRow
                  key={rowId(row)}
                  row={row}
                  isChecked={isRowChecked(row)}
                  isSendable={canSendRow(row) && !isSending}
                  isBusy={isRowBusy(row)}
                  isBeingSent={row.foreignAlbumId !== null && (sendingAlbumIds?.has(row.foreignAlbumId) ?? false)}
                  isModeLocked={isResolving || isSending}
                  showsSinglesWarning={isSinglesWarningNeeded(row, options, settings.metadataProfileId)}
                  outcome={outcomeFor(row)}
                  onToggle={() => toggleRow(row)}
                  onModeChange={(mode) => void changeRowMode(row, mode)}
                />
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-zinc-200 dark:border-zinc-800 px-6 py-4">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{`${checkedAlbumIds.length} selected`}</p>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={isSending}
              className="rounded-lg px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={() => void send()}
              disabled={isResolving || isSending || checkedAlbumIds.length === 0}
              aria-busy={isSending}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium bg-blue-500 hover:bg-blue-600 text-white transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sendingAlbumIds ? (
                <>
                  <svg aria-hidden="true" className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={4} />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                  </svg>
                  {`Sending ${sendingAlbumIds.size} ${sendingAlbumIds.size === 1 ? 'release' : 'releases'}…`}
                </>
              ) : (
                'Send to Lidarr'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
