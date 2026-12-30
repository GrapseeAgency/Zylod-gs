import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { buildFinancialStatement, financialInclude } from '@/lib/order-financials'
import { statementArchiveSummary } from '@/lib/statement-archive-summary'
import type { Prisma } from '@prisma/client'

const bad = () => NextResponse.json({ error: 'Invalid statement archive position' }, { status: 400 })

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  try {
    const user = auth.user
    const params = request.nextUrl.searchParams
    const scope = params.get('scope')
    const sellerOnly = scope === 'supplier'
    // The general management page is the user's procurement book. A
    // wholesaler can buy as well as sell; do not substitute its sales there.
    // Keep the established operator view and the unscoped legacy API.
    const management = scope === 'management'
    if (sellerOnly && user.userType !== 'supplier') return NextResponse.json({error:'Supplier account required'}, {status:403})
    const seller = !management && user.userType === 'supplier' ? await db.supplierProfiles.findUnique({where:{userId:user.id},select:{id:true}}) : null
    if (sellerOnly && !seller) return NextResponse.json({error:'Supplier profile required'}, {status:403})
    const where: Prisma.ordersWhereInput = seller ? {subOrders:{some:{supplierId:seller.id}}} : user.userType === 'admin' ? {} : {buyerId:user.id}
    const sort=params.get('sort')
    if (sort && !['created','order_date'].includes(sort)) return NextResponse.json({error:'Unsupported statement sort order'},{status:400})
    const orderDate=sort==='order_date'
    const by:Prisma.ordersOrderByWithRelationInput[]=orderDate?[{placedAt:'desc'},{id:'desc'}]:[{createdAt:'desc'},{id:'desc'}]
    const period = params.get('period')
    if (period && period!=='all' && period!=='last30') return NextResponse.json({error:'Invalid statement archive period'},{status:400})
    // Last 30 Dhaka calendar days, including today. Freeze the cutoff at
    // local midnight; a buyer reviewing at 23:59 doesn't lose the first day.
    if (period==='last30') {
      const day=86_400_000, offset=6*3_600_000
      const now=Date.now()
      const start=(Math.floor((now+offset)/day)-29)*day-offset
      where.placedAt={gte:new Date(start),lte:new Date(now)}
    }
    const status = params.get('status')
    // Keep legacy exact status filters. The UI's Unpaid filter covers restored
    // pending records as well as the actual checkout default, unpaid.
    if (status && status !== 'all') where.paymentStatus = status === 'awaiting_payment' ? {in:['unpaid','pending']} : status
    const id = params.get('cursor')
    const before = params.get('before')
    if (id !== null || before !== null) {
      const date = new Date(before || '')
      if (!id || !Number.isFinite(date.getTime()) || date.toISOString() !== before) return bad()
      where.OR = orderDate ? [{placedAt:{lt:date}},{placedAt:date,id:{lt:id}}] : [{createdAt:{lt:date}},{createdAt:date,id:{lt:id}}]
    }
    const requested = Number(params.get('limit') ?? 40)
    if (!Number.isSafeInteger(requested) || requested < 1) return bad()
    const limit = Math.min(requested, 40)
    // The seek key remains valid if the anchor is removed between reads.
    const ids = await db.orders.findMany({where, orderBy:by, take:limit+1, select:{id:true,createdAt:true,placedAt:true}})
    const more = ids.length > limit
    const page = ids.slice(0,limit)
    const rows = page.length ? await db.orders.findMany({where:{AND:[where,{id:{in:page.map(x=>x.id)}}]}, orderBy:by, include:financialInclude}) : []
    const summaryOnly=params.get('view')==='summary'
    const data: Array<Awaited<ReturnType<typeof buildFinancialStatement>> | ReturnType<typeof statementArchiveSummary>> = []
    for (const row of rows) {
      const scope = seller && (sellerOnly || user.id !== row.buyerId) ? seller.id : null
      const statement=await buildFinancialStatement(row,scope)
      data.push(summaryOnly?statementArchiveSummary(statement):statement)
    }
    const anchor = more ? page.at(-1) : null
    return NextResponse.json({success:true,data,meta:{nextCursor:anchor?.id ?? null,nextBefore:anchor?(orderDate?anchor.placedAt:anchor.createdAt).toISOString():null,hasMore:more}})
  } catch (error) {
    console.error('Order statements error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
