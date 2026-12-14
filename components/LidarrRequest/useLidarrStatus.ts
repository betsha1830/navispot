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

/**
 * Loads the saved Lidarr settings and checks the integration's status with their access code.
 * Saved settings are returned as soon as they change, and the status is rechecked whenever the
 * settings are saved or `refresh` is called. `status` is null until a check succeeds; a later
 * failed check keeps the last known status.
 */
export const useLidarrStatus = (): LidarrStatusState => {
  const [settings, setSettings] = useState<LidarrSettings>(loadLidarrSettings)
  const [status, setStatus] = useState<LidarrStatus | null>(null)
  const [checkCount, setCheckCount] = useState(0)

  const refresh = useCallback((): void => setCheckCount((count) => count + 1), [])

  useEffect(() => {
    let isCurrent = true

    fetchLidarrStatus(loadLidarrSettings().accessCode).then(
      (nextStatus): void => {
        if (isCurrent) setStatus(nextStatus)
      },
      (): void => undefined,
    )

    return (): void => {
      isCurrent = false
    }
  }, [checkCount])

  useEffect(() => {
    const handleSettingsChanged = (): void => {
      setSettings(loadLidarrSettings())
      refresh()
    }
    window.addEventListener(LIDARR_SETTINGS_CHANGED_EVENT, handleSettingsChanged)

    return (): void => window.removeEventListener(LIDARR_SETTINGS_CHANGED_EVENT, handleSettingsChanged)
  }, [refresh])

  return { status, settings, refresh }
}
