import { timingSafeEqual } from 'node:crypto'

import { ACCESS_CODE_HEADER } from './types'

export { ACCESS_CODE_HEADER } from './types'

export interface LidarrConfig {
  url: string
  apiKey: string
  accessCode: string
}

export const getLidarrConfig = (): LidarrConfig | null => {
  const url = process.env.LIDARR_URL?.trim().replace(/\/+$/, '')
  const apiKey = process.env.LIDARR_API_KEY?.trim()
  const accessCode = process.env.LIDARR_ACCESS_CODE?.trim()

  return url && apiKey && accessCode ? { url, apiKey, accessCode } : null
}

export const isAccessCodeValid = (request: Request, accessCode: string): boolean => {
  const providedBuffer = Buffer.from(request.headers.get(ACCESS_CODE_HEADER)?.trim() ?? '', 'utf8')
  const expectedBuffer = Buffer.from(accessCode, 'utf8')

  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer)
}
