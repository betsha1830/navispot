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
 * Rechecks whenever the settings are saved or `refresh` is called; `status` is null until the
 * check succeeds, and stays null if it fails.
 */
export const useLidarrStatus = (): LidarrStatusState => {
  const [settings, setSettings] = useState<LidarrSettings>(loadLidarrSettings)
  const [status, setStatus] = useState<LidarrStatus | null>(null)
  const [checkCount, setCheckCount] = useState(0)

  const refresh = useCallback((): void => setCheckCount((count) => count + 1), [])

  useEffect(() => {
    let isCurrent = true
    const savedSettings = loadLidarrSettings()

    fetchLidarrStatus(savedSettings.accessCode)
      .then(
        (nextStatus): LidarrStatus | null => nextStatus,
        (): LidarrStatus | null => null,
      )
      .then((nextStatus) => {
        if (!isCurrent) return
        setSettings(savedSettings)
        setStatus(nextStatus)
      })

    return (): void => {
      isCurrent = false
    }
  }, [checkCount])

  useEffect(() => {
    window.addEventListener(LIDARR_SETTINGS_CHANGED_EVENT, refresh)

    return (): void => window.removeEventListener(LIDARR_SETTINGS_CHANGED_EVENT, refresh)
  }, [refresh])

  return { status, settings, refresh }
}
