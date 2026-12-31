import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

import {readWalletStatement} from '@/lib/account-wallet-statement-http'
export const GET=readWalletStatement

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'wallet-write', 30, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const userId = auth.user.id
    const wallet = await db.wallets.upsert({where:{userId},update:{},create:{userId,balance:0,currency:'BDT'}})
    return NextResponse.json({ success: true, data: wallet })
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
