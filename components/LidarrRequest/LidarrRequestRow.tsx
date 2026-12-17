import type { ReactElement } from 'react'
import type { ReviewRow } from '@/lib/lidarr/grouping'
import type { ReleaseMode, RequestResult } from '@/lib/lidarr/types'

const singlesWarningFor = (releaseType: string): string =>
  `Lidarr's metadata profile for this artist won't fetch ${releaseType === 'EP' ? 'EPs' : 'singles'}`

interface LidarrRequestRowProps {
  row: ReviewRow
  isChecked: boolean
  isSendable: boolean
  isBusy: boolean
  isBeingSent: boolean
  isModeLocked: boolean
  showsSinglesWarning: boolean
  outcome?: RequestResult
  onToggle: () => void
  onModeChange: (mode: ReleaseMode) => void
}

const describeStatus = (
  row: ReviewRow,
  isBusy: boolean,
  isBeingSent: boolean,
  outcome?: RequestResult,
): { text: string; tone: string } => {
  if (isBusy || row.isPending) return { text: 'Looking up…', tone: 'text-zinc-500 dark:text-zinc-400' }
  if (isBeingSent) return { text: 'Sending…', tone: 'text-blue-600 dark:text-blue-400' }
  if (outcome?.outcome === 'requested') return { text: 'Requested', tone: 'text-green-600 dark:text-green-400' }
  if (outcome?.outcome === 'already-requested') return { text: 'Already requested', tone: 'text-zinc-500 dark:text-zinc-400' }
  if (outcome?.outcome === 'failed') {
    return { text: outcome.message ? `Failed: ${outcome.message}` : 'Failed', tone: 'text-red-600 dark:text-red-400' }
  }
  if (row.error) return { text: row.error, tone: 'text-red-600 dark:text-red-400' }
  if (!row.release) return { text: 'No release found', tone: 'text-zinc-500 dark:text-zinc-400' }
  if (row.release.monitored) return { text: 'Already in Lidarr', tone: 'text-zinc-500 dark:text-zinc-400' }
  if (row.release.lidarrAlbumId !== undefined) {
    return { text: 'In Lidarr, not monitored', tone: 'text-zinc-600 dark:text-zinc-300' }
  }

  return { text: 'Ready', tone: 'text-zinc-600 dark:text-zinc-300' }
}

const describeRelease = (row: ReviewRow): string =>
  [
    row.release?.year,
    row.release?.releaseType,
    row.foundBy && `via ${row.foundBy === 'isrc' ? 'ISRC' : 'text'}`,
    row.fellBackToAlbum && 'fell back to album',
  ]
    .filter(Boolean)
    .join(' · ')

export const LidarrRequestRow = ({
  row,
  isChecked,
  isSendable,
  isBusy,
  isBeingSent,
  isModeLocked,
  showsSinglesWarning,
  outcome,
  onToggle,
  onModeChange,
}: LidarrRequestRowProps): ReactElement => {
  const label = row.release?.title ?? row.songs[0]?.title ?? ''
  const status = describeStatus(row, isBusy, isBeingSent, outcome)

  return (
    <tr className="h-[4.5rem] border-b border-zinc-200 dark:border-zinc-800 align-top">
      <td className="px-3 py-2">
        <input
          type="checkbox"
          aria-label={`Request ${label}`}
          checked={isChecked}
          disabled={!isSendable}
          onChange={onToggle}
          className="rounded border-zinc-300 dark:border-zinc-600 text-blue-500 focus:ring-blue-500 dark:bg-zinc-700 disabled:opacity-50"
        />
      </td>
      <td className="px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100">
        <ul className="space-y-0.5">
          {row.songs.map((song) => (
            <li key={song.key} className="truncate max-w-[14rem]" title={song.title}>
              {song.title}
            </li>
          ))}
        </ul>
      </td>
      <td className="px-3 py-2">
        <select
          aria-label={`Mode for ${label}`}
          value={row.mode}
          disabled={isModeLocked || isBusy || row.isPending}
          onChange={(event) => onModeChange(event.target.value as ReleaseMode)}
          className="rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100 disabled:opacity-50"
        >
          <option value="full-release">Full release</option>
          <option value="single">Just this song</option>
        </select>
      </td>
      <td className="px-3 py-2 text-sm">
        {row.release ? (
          <>
            <div className="flex items-center gap-1.5 text-zinc-900 dark:text-zinc-100">
              <span className="truncate max-w-[14rem]" title={row.release.title}>
                {row.release.title}
              </span>
              {showsSinglesWarning && (
                <span
                  role="img"
                  aria-label={singlesWarningFor(row.release.releaseType)}
                  title={singlesWarningFor(row.release.releaseType)}
                  className="text-amber-600 dark:text-amber-400 cursor-help"
                >
                  ⚠
                </span>
              )}
            </div>
            <div className="text-xs text-zinc-600 dark:text-zinc-300 truncate max-w-[14rem]" title={row.release.artistName}>
              {row.release.artistName}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{describeRelease(row)}</div>
          </>
        ) : row.isPending ? (
          <div aria-hidden="true" className="space-y-1.5 pt-1 animate-pulse">
            <div className="h-3 w-40 rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-2.5 w-28 rounded bg-zinc-200 dark:bg-zinc-800" />
          </div>
        ) : (
          <span className="text-zinc-400 dark:text-zinc-500">—</span>
        )}
      </td>
      <td className={`px-3 py-2 text-xs ${status.tone}`}>{status.text}</td>
    </tr>
  )
}
