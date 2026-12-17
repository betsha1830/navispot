import type React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SettingsModal } from './SettingsModal'
import { loadLidarrSettings, saveLidarrSettings } from '@/lib/settings/lidarr-settings'
import type { LidarrOptions, LidarrStatus } from '@/lib/lidarr/types'

vi.mock('@/lib/auth/auth-context', () => ({
  useAuth: () => ({ navidrome: { isConnected: false, credentials: null, token: null, clientId: null } }),
}))

const options: LidarrOptions = {
  rootFolders: [{ path: '/music' }, { path: '/archive' }],
  qualityProfiles: [{ id: 3, name: 'Lossless' }],
  metadataProfiles: [
    { id: 4, name: 'Standard', allowsSingles: true, allowsEps: true },
    { id: 5, name: 'Albums', allowsSingles: false, allowsEps: false },
    { id: 6, name: 'Singles', allowsSingles: true, allowsEps: false },
    { id: 7, name: 'EPs', allowsSingles: false, allowsEps: true },
  ],
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const stubFetch = (status: LidarrStatus, optionsResponse: () => Response = () => jsonResponse(options)): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string): Promise<Response> => {
      if (url === '/api/lidarr/status') return jsonResponse(status)
      if (url === '/api/lidarr/options') return optionsResponse()
      return jsonResponse({ error: { message: 'Not found' } }, 404)
    }),
  )
}

const stubStatusSequence = (firstStatus: LidarrStatus, laterStatus: () => Promise<Response>): void => {
  let statusCallCount = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string): Promise<Response> => {
      if (url === '/api/lidarr/status') {
        statusCallCount += 1
        return statusCallCount === 1 ? jsonResponse(firstStatus) : laterStatus()
      }
      if (url === '/api/lidarr/options') return jsonResponse(options)
      return jsonResponse({ error: { message: 'Not found' } }, 404)
    }),
  )
}

const settingsModal = (isOpen: boolean): React.ReactElement => (
  <SettingsModal
    isOpen={isOpen}
    onClose={vi.fn()}
    layout="default"
    onLayoutChange={vi.fn()}
    forceExportPlaylists={false}
    onForceExportChange={vi.fn()}
    exportPlaylistsAsPublic={false}
    onExportPlaylistsAsPublicChange={vi.fn()}
  />
)

const renderModal = (): ReturnType<typeof render> =>
  render(
    <SettingsModal
      isOpen
      onClose={vi.fn()}
      layout="default"
      onLayoutChange={vi.fn()}
      forceExportPlaylists={false}
      onForceExportChange={vi.fn()}
      exportPlaylistsAsPublic={false}
      onExportPlaylistsAsPublicChange={vi.fn()}
    />,
  )

const openLidarrTab = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('tab', { name: 'Lidarr' }))
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SettingsModal Lidarr section', () => {
  it('hides the Lidarr tab when the integration is disabled', async () => {
    stubFetch({ enabled: false, authorised: false })

    renderModal()

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/lidarr/status', expect.anything()))
    expect(screen.queryByRole('tab', { name: 'Lidarr' })).toBeNull()
  })

  it('rechecks the status when Settings opens after the first check failed', async () => {
    let statusCallCount = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string): Promise<Response> => {
        if (url !== '/api/lidarr/status') return jsonResponse(options)
        statusCallCount += 1
        if (statusCallCount === 1) throw new TypeError('Failed to fetch')
        return jsonResponse({ enabled: true, authorised: false })
      }),
    )
    const { rerender } = render(settingsModal(false))
    await waitFor(() => expect(statusCallCount).toBe(1))

    rerender(settingsModal(true))

    expect(await screen.findByRole('tab', { name: 'Lidarr' })).toBeTruthy()
  })

  it('requests options with an access code saved in another tab when Settings opens', async () => {
    saveLidarrSettings({ accessCode: 'old-code', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: true })
    const { rerender } = render(settingsModal(false))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/lidarr/status', expect.anything()))
    window.localStorage.setItem('navispot-lidarr-settings', JSON.stringify({ accessCode: 'new-code', defaultMode: 'full-release' }))

    rerender(settingsModal(true))
    await openLidarrTab()

    await waitFor(() =>
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        '/api/lidarr/options',
        expect.objectContaining({ headers: expect.objectContaining({ 'X-NaviSpot-Lidarr-Code': 'new-code' }) }),
      ),
    )
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith(
      '/api/lidarr/options',
      expect.objectContaining({ headers: expect.objectContaining({ 'X-NaviSpot-Lidarr-Code': 'old-code' }) }),
    )
  })

  it('shows the Lidarr tab when the integration is enabled', async () => {
    stubFetch({ enabled: true, authorised: false })

    renderModal()

    expect(await screen.findByRole('tab', { name: 'Lidarr' })).toBeTruthy()
  })

  it('shows the self-hosting help text', async () => {
    stubFetch({ enabled: true, authorised: false })
    renderModal()

    await openLidarrTab()

    expect(
      screen.getByText(
        /Requires self-hosting NaviSpot with LIDARR_URL, LIDARR_API_KEY and LIDARR_ACCESS_CODE set; NaviSpot's server must be able to reach Lidarr\./,
      ),
    ).toBeTruthy()
  })

  it('saves the access code trimmed', async () => {
    stubFetch({ enabled: true, authorised: false })
    renderModal()
    await openLidarrTab()

    fireEvent.change(screen.getByLabelText('Access code'), { target: { value: '  my-code  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(loadLidarrSettings().accessCode).toBe('my-code')
  })

  it('masks the access code input', async () => {
    stubFetch({ enabled: true, authorised: false })
    renderModal()

    await openLidarrTab()

    expect(screen.getByLabelText('Access code').getAttribute('type')).toBe('password')
  })

  it('reports a saved access code that is not accepted', async () => {
    saveLidarrSettings({ accessCode: 'wrong', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: false })
    renderModal()

    await openLidarrTab()

    expect(screen.getByText('Access code not accepted')).toBeTruthy()
  })

  it('populates the dropdowns from the options response', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: true })
    renderModal()

    await openLidarrTab()

    expect(await screen.findByRole('option', { name: '/archive' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Lossless' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Standard' })).toBeTruthy()
  })

  it('marks metadata profiles that allow neither singles nor EPs as albums only', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: true })
    renderModal()

    await openLidarrTab()

    expect(await screen.findByRole('option', { name: 'Albums (albums only)' })).toBeTruthy()
  })

  it('marks metadata profiles that allow singles but not EPs', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: true })
    renderModal()

    await openLidarrTab()

    expect(await screen.findByRole('option', { name: 'Singles (no EPs)' })).toBeTruthy()
  })

  it('marks metadata profiles that allow EPs but not singles', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: true })
    renderModal()

    await openLidarrTab()

    expect(await screen.findByRole('option', { name: 'EPs (no singles)' })).toBeTruthy()
  })

  it('saves a dropdown choice immediately while keeping other settings', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'single' })
    stubFetch({ enabled: true, authorised: true })
    renderModal()
    await openLidarrTab()
    await screen.findByRole('option', { name: 'Lossless' })

    fireEvent.change(screen.getByLabelText('Quality profile'), { target: { value: '3' } })

    expect(loadLidarrSettings()).toEqual({ accessCode: 'good', defaultMode: 'single', qualityProfileId: 3 })
  })

  it('saves the default mode immediately', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: true })
    renderModal()
    await openLidarrTab()

    fireEvent.click(await screen.findByLabelText('Just this song'))

    expect(loadLidarrSettings().defaultMode).toBe('single')
  })

  it('keeps two dropdown choices made while the status check is pending', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubStatusSequence({ enabled: true, authorised: true }, () => new Promise<Response>(() => undefined))
    renderModal()
    await openLidarrTab()
    await screen.findByRole('option', { name: 'Lossless' })

    fireEvent.change(screen.getByLabelText('Quality profile'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Metadata profile'), { target: { value: '5' } })

    expect(loadLidarrSettings()).toEqual({
      accessCode: 'good',
      defaultMode: 'full-release',
      qualityProfileId: 3,
      metadataProfileId: 5,
    })
    expect((screen.getByLabelText('Quality profile') as HTMLSelectElement).value).toBe('3')
    expect((screen.getByLabelText('Metadata profile') as HTMLSelectElement).value).toBe('5')
  })

  it('keeps the Lidarr tab open when a later status check fails', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubStatusSequence({ enabled: true, authorised: true }, async () => {
      throw new Error('offline')
    })
    renderModal()
    await openLidarrTab()
    await screen.findByRole('option', { name: 'Lossless' })

    fireEvent.change(screen.getByLabelText('Quality profile'), { target: { value: '3' } })
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/lidarr/status')).toHaveLength(2))

    expect(screen.getByRole('tab', { name: 'Lidarr' }).getAttribute('aria-selected')).toBe('true')
  })

  it('falls back to the Data section when the integration becomes disabled on the Lidarr tab', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubStatusSequence({ enabled: true, authorised: true }, async () => jsonResponse({ enabled: false, authorised: false }))
    renderModal()
    await openLidarrTab()

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Lidarr' })).toBeNull())
    expect(screen.getByRole('tab', { name: 'Data' }).getAttribute('aria-selected')).toBe('true')
  })

  it('shows the error inline when options fail to load', async () => {
    saveLidarrSettings({ accessCode: 'good', defaultMode: 'full-release' })
    stubFetch({ enabled: true, authorised: true }, () =>
      jsonResponse({ error: { message: 'Lidarr is unreachable' } }, 502),
    )
    renderModal()

    await openLidarrTab()

    expect(await screen.findByText('Lidarr is unreachable')).toBeTruthy()
    expect(screen.queryByLabelText('Root folder')).toBeNull()
  })
})
