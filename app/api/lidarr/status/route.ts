import { NextResponse, type NextRequest } from 'next/server'
import { getLidarrConfig, isAccessCodeValid } from '@/lib/lidarr/config'
import { createLidarrClient } from '@/lib/lidarr/server-client'
import type { LidarrStatus } from '@/lib/lidarr/types'

export const dynamic = 'force-dynamic'

/**
 * Reports whether the Lidarr integration is enabled, whether the caller's access code is
 * accepted and, only for an authorised caller, whether Lidarr is reachable and its version.
 */
export const GET = async (request: NextRequest): Promise<NextResponse<LidarrStatus>> => {
  const config = getLidarrConfig()

  if (!config) return NextResponse.json({ enabled: false, authorised: false })

  if (!isAccessCodeValid(request, config.accessCode)) return NextResponse.json({ enabled: true, authorised: false })

  return NextResponse.json(
    await createLidarrClient(config)
      .getSystemStatus()
      .then(
        ({ version }): LidarrStatus => ({ enabled: true, authorised: true, reachable: true, version }),
        (): LidarrStatus => ({ enabled: true, authorised: true, reachable: false }),
      ),
  )
}
