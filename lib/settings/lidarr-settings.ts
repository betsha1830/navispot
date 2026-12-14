import type { ReleaseMode } from '@/lib/lidarr/types'

const LIDARR_SETTINGS_STORAGE_KEY = 'navispot-lidarr-settings'

export const LIDARR_SETTINGS_CHANGED_EVENT = 'navispot:lidarr-settings-changed'

export interface LidarrSettings {
  accessCode: string
  defaultMode: ReleaseMode
  rootFolderPath?: string
  qualityProfileId?: number
  metadataProfileId?: number
}

const DEFAULT_SETTINGS: LidarrSettings = { accessCode: '', defaultMode: 'full-release' }

const isReleaseMode = (value: unknown): value is ReleaseMode =>
  value === 'full-release' || value === 'single'

export const loadLidarrSettings = (): LidarrSettings => {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS }
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(LIDARR_SETTINGS_STORAGE_KEY) ?? 'null')
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return { ...DEFAULT_SETTINGS }
    const { accessCode, defaultMode, rootFolderPath, qualityProfileId, metadataProfileId } =
      stored as Record<string, unknown>

    return {
      accessCode: typeof accessCode === 'string' ? accessCode : DEFAULT_SETTINGS.accessCode,
      defaultMode: isReleaseMode(defaultMode) ? defaultMode : DEFAULT_SETTINGS.defaultMode,
      ...(typeof rootFolderPath === 'string' ? { rootFolderPath } : {}),
      ...(typeof qualityProfileId === 'number' ? { qualityProfileId } : {}),
      ...(typeof metadataProfileId === 'number' ? { metadataProfileId } : {}),
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export const saveLidarrSettings = (settings: LidarrSettings): void => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      LIDARR_SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...settings, accessCode: settings.accessCode.trim() }),
    )
    window.dispatchEvent(new Event(LIDARR_SETTINGS_CHANGED_EVENT))
  } catch {
    // Ignore
  }
}
