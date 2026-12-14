import { NextResponse, type NextRequest } from 'next/server'
import { withLidarr } from '@/lib/lidarr/route-guard'

export const dynamic = 'force-dynamic'

/**
 * Returns the Lidarr root folders, quality profiles and metadata profiles a request can use.
 */
export const GET = (request: NextRequest): Promise<Response> =>
  withLidarr(request, async (lidarr) => NextResponse.json(await lidarr.getOptions()))
