// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACCESS_CODE_HEADER, getLidarrConfig, isAccessCodeValid } from './config'

const stubLidarrEnv = (url: string, apiKey: string, accessCode: string): void => {
  vi.stubEnv('LIDARR_URL', url)
  vi.stubEnv('LIDARR_API_KEY', apiKey)
  vi.stubEnv('LIDARR_ACCESS_CODE', accessCode)
}

const requestWithCode = (code?: string): Request =>
  new Request('http://localhost/api/lidarr/resolve', {
    headers: code === undefined ? {} : { [ACCESS_CODE_HEADER]: code },
  })

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('getLidarrConfig', () => {
  it.each([
    ['LIDARR_URL missing', '', 'key', 'code'],
    ['LIDARR_API_KEY missing', 'http://lidarr:8686', '', 'code'],
    ['LIDARR_ACCESS_CODE missing', 'http://lidarr:8686', 'key', ''],
    ['LIDARR_URL blank', '   ', 'key', 'code'],
    ['LIDARR_API_KEY blank', 'http://lidarr:8686', ' \n ', 'code'],
    ['LIDARR_ACCESS_CODE blank', 'http://lidarr:8686', 'key', '  '],
  ])('returns null when %s', (_label, url, apiKey, accessCode) => {
    stubLidarrEnv(url, apiKey, accessCode)

    expect(getLidarrConfig()).toBeNull()
  })

  it('strips trailing slashes from the url', () => {
    stubLidarrEnv('http://lidarr:8686/', 'key', 'code')

    expect(getLidarrConfig()).toEqual({ url: 'http://lidarr:8686', apiKey: 'key', accessCode: 'code' })
  })

  it('trims all three values', () => {
    stubLidarrEnv(' http://lidarr:8686 ', ' key\n', '  code ')

    expect(getLidarrConfig()).toEqual({ url: 'http://lidarr:8686', apiKey: 'key', accessCode: 'code' })
  })
})

describe('isAccessCodeValid', () => {
  it('accepts the exact code', () => {
    expect(isAccessCodeValid(requestWithCode('code'), 'code')).toBe(true)
  })

  it('accepts a code surrounded by whitespace', () => {
    expect(isAccessCodeValid(requestWithCode('  code \n'), 'code')).toBe(true)
  })

  it('rejects a request without the header', () => {
    expect(isAccessCodeValid(requestWithCode(), 'code')).toBe(false)
  })

  it('rejects a wrong code of the same length', () => {
    expect(isAccessCodeValid(requestWithCode('cade'), 'code')).toBe(false)
  })

  it('rejects a code of a different length', () => {
    expect(isAccessCodeValid(requestWithCode('code-longer'), 'code')).toBe(false)
  })
})
