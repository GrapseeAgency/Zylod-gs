import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { buildFinancialStatement, financialInclude } from '@/lib/order-financials'
import type { Prisma } from '@prisma/client'

const bad = () => NextResponse.json({ error: 'Invalid statement archive position' }, { status: 400 })

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  try {
    const user = auth.user
    const params = request.nextUrl.searchParams
    const sellerOnly = params.get('scope') === 'supplier'
    if (sellerOnly && user.userType !== 'supplier') return NextResponse.json({error:'Supplier account required'}, {status:403})
    const seller = user.userType === 'supplier' ? await db.supplierProfiles.findUnique({where:{userId:user.id},select:{id:true}}) : null
    if (sellerOnly && !seller) return NextResponse.json({error:'Supplier profile required'}, {status:403})
    const where: Prisma.ordersWhereInput = seller ? {subOrders:{some:{supplierId:seller.id}}} : user.userType === 'admin' ? {} : {buyerId:user.id}
    const status = params.get('status')
    // Keep legacy exact status filters. The UI's Unpaid filter covers restored
    // pending records as well as the actual checkout default, unpaid.
    if (status && status !== 'all') where.paymentStatus = status === 'awaiting_payment' ? {in:['unpaid','pending']} : status
    const id = params.get('cursor')
    const before = params.get('before')
    if (id !== null || before !== null) {
      const date = new Date(before || '')
      if (!id || !Number.isFinite(date.getTime()) || date.toISOString() !== before) return bad()
      where.OR = [{createdAt:{lt:date}},{createdAt:date,id:{lt:id}}]
    }
    const requested = Number(params.get('limit') ?? 40)
    if (!Number.isSafeInteger(requested) || requested < 1) return bad()
    const limit = Math.min(requested, 40)
    // The seek key remains valid if the anchor is removed between reads.
    const ids = await db.orders.findMany({where, orderBy:[{createdAt:'desc'},{id:'desc'}], take:limit+1, select:{id:true,createdAt:true}})
    const more = ids.length > limit
    const page = ids.slice(0,limit)
    const rows = page.length ? await db.orders.findMany({where:{AND:[where,{id:{in:page.map(x=>x.id)}}]}, orderBy:[{createdAt:'desc'},{id:'desc'}], include:financialInclude}) : []
    const data: Array<Awaited<ReturnType<typeof buildFinancialStatement>>> = []
    for (const row of rows) {
      const scope = seller && (sellerOnly || user.id !== row.buyerId) ? seller.id : null
      data.push(await buildFinancialStatement(row,scope))
    }
    const anchor = more ? page.at(-1) : null
    return NextResponse.json({success:true,data,meta:{nextCursor:anchor?.id ?? null,nextBefore:anchor?.createdAt.toISOString() ?? null,hasMore:more}})
  } catch (error) {
    console.error('Order statements error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
