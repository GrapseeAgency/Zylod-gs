import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { db } from '@/lib/db'
import { checkoutTransaction } from '@/lib/checkout-write'
import { authenticateRequest } from '@/lib/auth'

/**
 * PATCH /api/search/price-alerts/[id]
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'search-price-alerts-write', 20, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const raw=await readPurchaseInputJson(request).catch(()=>null)
    const body=raw?.body
    if(!body || typeof body!=='object' || Array.isArray(body) || (body.isActive===undefined && body.targetPrice===undefined) || (body.isActive!==undefined&&typeof body.isActive!=='boolean'))
      return NextResponse.json({error:'Supply a target or a boolean active state.'},{status:400})
    const targetPrice=exactPurchaseQuantity(raw?.alertTargetPrice)
    if(body.targetPrice!==undefined && targetPrice===null)
      return NextResponse.json({error:'Enter a positive BDT target with up to two decimal places.'},{status:400})
    const userId=auth.user.id
    // Two disjoint edits (e.g. pause + target) must not replace each other's
    // JSON fields. Apply both to the current saved configuration at write time.
    const updated=await checkoutTransaction(true,async tx=>{
      const alert=await tx.searchFilters.findFirst({where:{id,userId,name:{startsWith:'[ALERT]'}}})
      if(!alert)return null
      let config:Record<string,unknown>={}
      try { const old=JSON.parse(alert.filterConfig);if(old&&typeof old==='object'&&!Array.isArray(old))config=old } catch {}
      if(body.isActive!==undefined)config.isActive=body.isActive
      if(body.targetPrice!==undefined)config.targetPrice=targetPrice
      return tx.searchFilters.update({where:{id},data:{filterConfig:JSON.stringify(config)}})
    })
    if(!updated)return NextResponse.json({error:'Alert not found'},{status:404})
    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('Price alert PATCH error:', error)
    return NextResponse.json({ error: 'Failed to update alert' }, { status: 500 })
  }
}

/**
 * DELETE /api/search/price-alerts/[id]
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'search-price-alerts-write', 20, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const deleted=await db.searchFilters.deleteMany({
      where: { id, userId: auth.user.id, name:{startsWith:'[ALERT]'} }
    })

    if(!deleted.count)return NextResponse.json({error:'Alert not found'},{status:404})
    return NextResponse.json({ success: true, message: 'Alert deleted' })
  } catch (error) {
    console.error('Price alert DELETE error:', error)
    return NextResponse.json({ error: 'Failed to delete alert' }, { status: 500 })
  }
}
