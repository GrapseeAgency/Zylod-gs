import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { requireUserType } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'

// A quote needs identity, purchasing basis and available quantities, not every
// photo, price tier and video from the general listing-management endpoint.
const select = {
  id:true, supplierId:true, name:true, sku:true, unit:true, bundleSize:true, moq:true,
  stockQuantity:true, isActive:true, isApproved:true,
  variants:{ select:{id:true,variantName:true,variantValue:true,sku:true,stockQuantity:true},
    orderBy:[{variantName:'asc'},{id:'asc'}] },
} satisfies Prisma.productsSelect
const PAGE_SIZE=20

export async function GET(request:NextRequest) {
  const auth=await requireUserType(request,['supplier'])
  if(!auth.authenticated||!auth.user) return NextResponse.json({error:auth.error||'Supplier authentication required'},{status:401})
  const rl=checkRateLimit(request,'supplier-rfq-offer-catalog',60,60_000)
  if(!rl.ok) return rateLimitResponse(rl)
  try {
    const owner=await resolveSupplierProfile(auth.user)
    if(!owner) return NextResponse.json(SUPPLIER_PROFILE_REQUIRED,{status:403})
    const params=request.nextUrl.searchParams, q=params.get('q')?.trim(), after=params.get('after')
    const selected=[...new Set(params.getAll('selected'))], onlySelected=params.get('onlySelected')==='1'
    if((q?.length??0)>200||(after?.length??0)>200||selected.length>50||selected.some(id=>!id||id.length>200)){
      return NextResponse.json({error:'Invalid catalog lookup.'},{status:400})
    }
    const scope={supplierId:owner.id,isApproved:true,isActive:true}
    const where:Prisma.productsWhereInput={...scope,...(after?{id:{gt:after}}:{}),...(q?{OR:[
      {name:{contains:q}},{sku:{contains:q}},{variants:{some:{sku:{contains:q}}}},
    ]}:{})}
    // Keyset pagination: the preceding listing need not still exist. A pinned
    // selection is separate from the result page and must satisfy the same scope.
    const [batch,pinned]=await Promise.all([
      onlySelected?[]:db.products.findMany({where,select,orderBy:{id:'asc'},take:PAGE_SIZE+1}),
      selected.length?db.products.findMany({where:{...scope,id:{in:selected}},select}):[],
    ])
    const items=batch.slice(0,PAGE_SIZE)
    return NextResponse.json({success:true,data:{items,pinned,nextCursor:batch.length>PAGE_SIZE?items[items.length-1].id:null}})
  } catch {
    return NextResponse.json({error:'Could not load your approved catalog.'},{status:500})
  }
}
