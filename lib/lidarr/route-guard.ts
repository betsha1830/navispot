import { NextResponse } from 'next/server'
import { getLidarrConfig, isAccessCodeValid, type LidarrConfig } from './config'
import { createLidarrClient, LidarrError, type LidarrClient } from './server-client'

export interface LidarrRouteError {
  code: string
  message: string
}

export const errorResponse = (code: string, message: string, status: number): NextResponse<{ error: LidarrRouteError }> =>
  NextResponse.json({ error: { code, message } }, { status })

export const invalidBodyResponse = (message: string): NextResponse<{ error: LidarrRouteError }> =>
  errorResponse('invalid_body', message, 400)

const redact = (text: string, { url, apiKey, accessCode }: LidarrConfig): string =>
  text
    .replaceAll(apiKey, '[redacted]')
    .replaceAll(accessCode, '[redacted]')
    .replaceAll(url, '[lidarr]')
    .replaceAll(URL.canParse(url) ? new URL(url).hostname : url, '[lidarr]')

const describeUnexpectedError = (error: unknown, config: LidarrConfig): string =>
  redact(error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error), config)

const lidarrErrorResponse = (error: LidarrError): NextResponse<{ error: LidarrRouteError }> =>
  error.kind === 'unauthorised'
    ? errorResponse('lidarr_unauthorised', "Lidarr rejected NaviSpot's API key", 502)
    : errorResponse('lidarr_unavailable', 'Lidarr could not be reached or returned an unexpected response', 502)

/**
 * Runs a Lidarr route handler behind the shared guards: 404 when the integration is off,
 * 401 when the access code is missing or wrong, then maps Lidarr failures to fixed-message
 * 502 responses and anything else to a 500. The Lidarr URL and API key never reach the
 * response, and are redacted from the server log.
 */
export const withLidarr = async (
  request: Request,
  handler: (lidarr: LidarrClient) => Promise<Response>,
): Promise<Response> => {
  const config = getLidarrConfig()

  if (!config) return errorResponse('not_found', 'Not found', 404)

  if (!isAccessCodeValid(request, config.accessCode)) {
    return errorResponse('unauthorised', 'The Lidarr access code is missing or incorrect', 401)
  }

  try {
    return await handler(createLidarrClient(config))
  } catch (error) {
    if (error instanceof LidarrError) return lidarrErrorResponse(error)

    console.error('[lidarr] unexpected error:', describeUnexpectedError(error, config))

    return errorResponse('internal_error', 'Something went wrong while talking to Lidarr', 500)
  }
}
