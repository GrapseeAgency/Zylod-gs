import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { financialAudit, maskAccount } from '@/lib/financial-audit'

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'banks-write', 20, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const { id } = await params
    const userId = auth.user.id

    const existing = await db.paymentMethods.findFirst({
      where: { id, userId, type: 'bank' },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Bank account not found' }, { status: 404 })
    }

    await db.paymentMethods.delete({ where: { id } })

    await financialAudit({
      actorId: userId,
      action: 'financial_method_removed',
      methodId: id,
      summary: { method: 'bank', bankName: existing.label, accountMasked: maskAccount(existing.accountNumber) },
    })

    return NextResponse.json({
      success: true,
      message: 'Bank account removed successfully',
    })
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'banks-write', 20, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const { id } = await params
    const userId = auth.user.id
    const body = await request.json()

    // Ownership check: the row must belong to the caller before it is mutated
    const existing = await db.paymentMethods.findFirst({
      where: { id, userId, type: 'bank' },
    })
    if (!existing) {
      return NextResponse.json({ error: 'Bank account not found' }, { status: 404 })
    }

    if (body?.isDefault !== true) return NextResponse.json({error:'Only a preferred-reference selection is supported.'},{status:400})
    {
      await db.$transaction([
        db.paymentMethods.updateMany({where:{userId,type:'bank',isDefault:true},data:{isDefault:false}}),
        db.paymentMethods.update({where:{id,userId,type:'bank'},data:{isDefault:true}}),
      ])
      await financialAudit({
        actorId: userId,
        action: 'financial_method_updated',
        methodId: id,
        summary: { method: 'bank', change: 'preferred saved bank reference switched', isDefault: true },
      })
    }

    return NextResponse.json({
      success: true,
      message: 'Preferred saved bank reference updated',
    })
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
