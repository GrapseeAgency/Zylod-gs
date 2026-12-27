import { NextRequest, NextResponse } from 'next/server'
import { monetaryRewardsAvailable, REWARD_REASON, unavailableProgram } from '@/lib/merchandising-availability'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

/**
 * GET /api/referrals
 * Retrieve user's referral code, invite statistics, and earned referral points.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    // Upsert user referral code
    const referral = await db.referralCodes.findFirst({
      where: { buyerId: auth.user.id },
      include: {
        uses: {
          include: {
            referredUser: {
              select: { id: true, email: true, createdAt: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    })

    // Do not generate a new reward-bearing invite on read. The historical
    // point credit is a real ledger sum, never a count multiplied by today's rule.
    const ledger = await db.rewardTransactions.aggregate({ where: { buyerId: auth.user.id, type: 'earn', description: { startsWith: 'Referral Reward' } }, _sum: { points: true } })
    const totalEarnedPoints = ledger._sum.points ?? 0

    return NextResponse.json({
      success: true,
      program: unavailableProgram(REWARD_REASON),
      data: {
        code: referral?.code ?? null,
        shareUrl: null,
        rewardPerReferral: null,
        totalInvited: referral?.uses?.length || 0,
        successfulReferrals: referral?.uses?.filter(u => u.rewardGiven).length || 0,
        totalPointsEarned: totalEarnedPoints,
        referralHistory: referral?.uses || [],
      },
    })
  } catch (error) {
    console.error('Referrals GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
