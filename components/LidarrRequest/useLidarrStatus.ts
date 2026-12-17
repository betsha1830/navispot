import { useCallback, useEffect, useState } from 'react'
import { fetchLidarrStatus } from '@/lib/lidarr/client'
import type { LidarrStatus } from '@/lib/lidarr/types'
import {
  LIDARR_SETTINGS_CHANGED_EVENT,
  loadLidarrSettings,
  type LidarrSettings,
} from '@/lib/settings/lidarr-settings'

export interface LidarrStatusState {
  status: LidarrStatus | null
  settings: LidarrSettings
  refresh: () => void
}

interface StatusCheck {
  accessCode: string
}

/**
 * Loads the saved Lidarr settings and checks the integration's status with their access code.
 * Saved settings are returned as soon as they change. `refresh` reloads the settings from
 * storage (picking up changes made in another tab) and rechecks the status with that same
 * snapshot's access code; saving settings does the same. `status` is null until a check
 * succeeds; a later failed check keeps the last known status, and a response superseded by a
 * newer check is ignored.
 */
export const useLidarrStatus = (): LidarrStatusState => {
  const [settings, setSettings] = useState<LidarrSettings>(loadLidarrSettings)
  const [status, setStatus] = useState<LidarrStatus | null>(null)
  const [statusCheck, setStatusCheck] = useState<StatusCheck>(() => ({ accessCode: settings.accessCode }))

  const refresh = useCallback((): void => {
    const latestSettings = loadLidarrSettings()
    setSettings(latestSettings)
    setStatusCheck({ accessCode: latestSettings.accessCode })
  }, [])

  useEffect(() => {
    let isCurrent = true

    fetchLidarrStatus(statusCheck.accessCode).then(
      (nextStatus): void => {
        if (isCurrent) setStatus(nextStatus)
      },
      (): void => undefined,
    )

    return (): void => {
      isCurrent = false
    }
  }, [statusCheck])

  useEffect(() => {
    window.addEventListener(LIDARR_SETTINGS_CHANGED_EVENT, refresh)

    return (): void => window.removeEventListener(LIDARR_SETTINGS_CHANGED_EVENT, refresh)
  }, [refresh])

  return { status, settings, refresh }
}
