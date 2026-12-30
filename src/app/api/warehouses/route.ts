import { NextRequest, NextResponse } from 'next/server'
import { positivePageParam } from '@/lib/procurement-history-page'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/warehouses — PUBLIC ship-from directory (audit unit 21). The
 * warehouse-locator page used to render three hard-coded fictional
 * facilities ("85% Utilized", invented distances) while the REAL
 * warehouseLocations rows — which suppliers manage through the Task 98 rail
 * and GET /api/suppliers/[id] already exposes per-store — had no public
 * directory read at all. This endpoint serves the real rows of ACTIVE
 * suppliers only, joined with the company name. Read-only, rate-limited,
 * no auth by design (a warehouse directory is pre-order public information).
 */
export async function GET(request: NextRequest) {
  const rl = checkRateLimit(request, 'warehouses-public', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = new URL(request.url)
    const q = (searchParams.get('q') || '').trim().toLowerCase().slice(0,120)
    const district=(searchParams.get('district')||'').trim().slice(0,60)

    const limit=positivePageParam(searchParams.get('limit'),100,100)
    const page=positivePageParam(searchParams.get('page'),1,10_000_000)
    const cursor=searchParams.get('cursor')
    const eligible={isActive:true,supplier:{verificationStatus:'approved',user:{accountStatus:'active'}}}
    const matchingSearch={...eligible,...(q?{OR:[
      {name:{contains:q}},{city:{contains:q}},{district:{contains:q}},{addressLine1:{contains:q}},{supplier:{companyName:{contains:q}}}
    ]}:{})}
    const where={...matchingSearch,...(district?{district}:{})}
    const result=await db.$transaction(async tx=>{
      // Resolve the continuation against current public filters; an unpublished
      // or deleted cursor is not a reason to silently repeat the first page.
      const anchor=cursor?await tx.warehouseLocations.findFirst({
        where:{AND:[where,{id:cursor}]},select:{id:true,district:true,createdAt:true},
      }):null
      if(cursor&&!anchor)return null
      const after=anchor?{OR:[
        {district:{gt:anchor.district}},
        {district:anchor.district,createdAt:{gt:anchor.createdAt}},
        {district:anchor.district,createdAt:anchor.createdAt,id:{gt:anchor.id}},
      ]}:null
      const remaining=after?{AND:[where,after]}:where
      const rows=await tx.warehouseLocations.findMany({
        where:remaining,skip:cursor?0:(page-1)*limit,take:limit+1,
        select:{id:true,name:true,addressLine1:true,addressLine2:true,city:true,district:true,
          supplier:{select:{id:true,companyName:true,ratingAvg:true,ratingCount:true,verificationStatus:true}}},
        orderBy:[{district:'asc'},{createdAt:'asc'},{id:'asc'}],
      })
      const matched=await tx.warehouseLocations.count({where})
      const groups=await tx.warehouseLocations.groupBy({by:['district'],where:matchingSearch,
        _count:{_all:true},orderBy:{district:'asc'}})
      const currentPage=anchor?Math.floor((matched-await tx.warehouseLocations.count({where:remaining}))/limit)+1:page
      return {rows:rows.slice(0,limit),matched,districts:groups.map(r=>r.district),
        allDistrictTotal:groups.reduce((n,r)=>n+r._count._all,0),pagination:{
          page:currentPage,limit,hasMore:rows.length>limit,nextCursor:rows.length>limit?rows[limit-1].id:null,
        }}
    })
    if(!result)return NextResponse.json({error:'The directory changed. Restart from the first page.'},{status:400})
    const {rows,matched,districts,allDistrictTotal,pagination}=result
    const shaped = rows.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      district: r.district,
      addressLine1: r.addressLine1,
      addressLine2: r.addressLine2,
      supplierId: r.supplier.id,
      companyName: r.supplier.companyName,
      ratingAvg: r.supplier.ratingAvg,
      ratingCount: r.supplier.ratingCount,
      verificationStatus: r.supplier.verificationStatus,
    }))

    return NextResponse.json({
      success: true,
      data: shaped,
      districts,allDistrictTotal,pagination,
      count: shaped.length,
      total: matched,
      // Historical public flag: still no live location-specific sellable
      // stock or pickup reservation is offered. Supplier counts are private.
      locationInventoryTracked: false,
      locationInventoryMode: 'private_reconciled_snapshot',
      locationReservationsEnabled: false,
    })
  } catch (error) {
    console.error('Public warehouses GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
