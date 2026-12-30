import { watchBasis, recordedWatchBasis, compareWatchBases, reviewedWatchBasis, watchBasisConflict } from '@/lib/price-watch-basis'
import { checkoutTransaction } from '@/lib/checkout-write'
import { NextRequest, NextResponse } from 'next/server'
import { priceWatchProjection, priceWatchProductSelect } from '@/lib/price-watch-projection'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const { id } = await params

    const alert = await db.priceAlerts.findFirst({ where: { id, userId: auth.user.id } })
    if (!alert) return NextResponse.json({ error: 'Alert not found' }, { status: 404 })

    const product = await db.products.findFirst({
      where: { id: alert.productId,isActive:true,isApproved:true,currency:'BDT' },
      select: priceWatchProductSelect,
    })

    return NextResponse.json({
      success: true,
      data: {
        ...alert,
        ...priceWatchProjection(alert,product),
      },
    })
  } catch (error) {
    console.error('Price alert GET [id] error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'price-alerts-item-write', 20, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)
    const { id } = await params
    const raw = await readPurchaseInputJson(request).catch(()=>null)
    const targetPrice=exactPurchaseQuantity(raw?.alertTargetPrice)
    if(targetPrice===null)return NextResponse.json({error:'Enter a positive BDT target with up to two decimal places.'},{status:400})

    const supplied=raw?.body?.expectedBasis!==undefined
    const expected=reviewedWatchBasis(raw?.body?.expectedBasis,raw?.watchExpectedBundleSize)
    if(supplied&&!expected)return NextResponse.json({error:'Enter the exact reviewed unit and pack.'},{status:400})
    const userId=auth.user.id
    const result=await checkoutTransaction(false,async tx=>{
      const w=await tx.priceAlerts.findFirst({where:{id,userId}})
      if(!w)return {status:404,value:{error:'Alert not found'}}
      if(w.status!=='active')return {status:409,value:{error:'Only active targets can be edited.'}}
      const p=await tx.products.findFirst({where:{id:w.productId,isActive:true,isApproved:true,currency:'BDT'},select:{unit:true,bundleSize:true}})
      const current=watchBasis(p)
      if(compareWatchBases(recordedWatchBasis(w),current)!=='same_basis'||(expected&&compareWatchBases(expected,current)!=='same_basis'))return {status:409,value:watchBasisConflict}
      const updated=await tx.priceAlerts.update({where:{id},data:{targetPrice}})
      return {status:200,value:{success:true,data:updated}}
    })
    return NextResponse.json(result.value,{status:result.status})
  } catch (error) {
    console.error('Price alert PATCH [id] error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'price-alerts-item-write', 20, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)
    const { id } = await params

    const existing = await db.priceAlerts.findFirst({ where: { id, userId: auth.user.id } })
    if (!existing) return NextResponse.json({ error: 'Alert not found' }, { status: 404 })

    await db.priceAlerts.update({ where: { id }, data: { status: 'cancelled' } })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Price alert DELETE [id] error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
