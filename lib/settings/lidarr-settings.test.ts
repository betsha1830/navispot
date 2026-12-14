import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LIDARR_SETTINGS_CHANGED_EVENT,
  loadLidarrSettings,
  saveLidarrSettings,
} from './lidarr-settings'

const STORAGE_KEY = 'navispot-lidarr-settings'
const defaults = { accessCode: '', defaultMode: 'full-release' }

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('lidarr settings', () => {
  it('returns defaults when nothing is stored', () => {
    expect(loadLidarrSettings()).toEqual(defaults)
  })

  it('round-trips saved settings', () => {
    const settings = {
      accessCode: 'abc',
      defaultMode: 'single' as const,
      rootFolderPath: '/music',
      qualityProfileId: 3,
      metadataProfileId: 4,
    }

    saveLidarrSettings(settings)

    expect(loadLidarrSettings()).toEqual(settings)
  })

  it('returns defaults when the stored JSON is corrupt', () => {
    window.localStorage.setItem(STORAGE_KEY, '{not json')

    expect(loadLidarrSettings()).toEqual(defaults)
  })

  it('trims the access code on save', () => {
    saveLidarrSettings({ accessCode: '  abc ', defaultMode: 'full-release' })

    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}').accessCode).toBe('abc')
  })

  it('falls back to the default mode when the stored mode is invalid', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ accessCode: 'abc', defaultMode: 'bogus' }))

    expect(loadLidarrSettings()).toEqual({ accessCode: 'abc', defaultMode: 'full-release' })
  })

  it('drops stored fields of the wrong type', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ accessCode: 5, rootFolderPath: 7, qualityProfileId: '1', metadataProfileId: 2 }),
    )

    expect(loadLidarrSettings()).toEqual({ ...defaults, metadataProfileId: 2 })
  })

  it('returns defaults when the stored value is not an object', () => {
    window.localStorage.setItem(STORAGE_KEY, '"text"')

    expect(loadLidarrSettings()).toEqual(defaults)
  })

  it('dispatches the settings changed event after saving', () => {
    const listener = vi.fn()
    window.addEventListener(LIDARR_SETTINGS_CHANGED_EVENT, listener)

    saveLidarrSettings({ accessCode: 'abc', defaultMode: 'single' })

    window.removeEventListener(LIDARR_SETTINGS_CHANGED_EVENT, listener)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
