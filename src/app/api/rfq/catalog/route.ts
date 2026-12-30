import {NextRequest,NextResponse} from 'next/server'
import type {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {catalogSearchTerms} from '@/lib/catalog-search-aliases'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'

// Only the public identity and terms displayed while choosing a product for a
// quote. The filing route still verifies the exact listing/option the buyer
// reviewed; a search hit is neither an offer nor a stock reservation.
const select={
 id:true,name:true,sku:true,supplierId:true,unit:true,bundleSize:true,stockQuantity:true,moq:true,
 basePrice:true,currency:true,thumbnailUrl:true,isApproved:true,isActive:true,
 supplier:{select:{companyName:true}},category:{select:{slug:true}},
 variants:{select:{id:true,variantName:true,variantValue:true,sku:true,stockQuantity:true},orderBy:[{variantName:'asc'},{id:'asc'}]},
} satisfies Prisma.productsSelect
export async function GET(request:NextRequest){
 const limit=checkRateLimit(request,'public-rfq-catalog',90,60_000)
 if(!limit.ok)return rateLimitResponse(limit)
 const params=request.nextUrl.searchParams,query=params.get('q')?.trim()||'',supplierId=params.get('supplierId'),after=params.get('after')
 if(query.length>200||(supplierId?.length??0)>200||(after?.length??0)>200)return NextResponse.json({error:'Invalid catalog lookup.'},{status:400})
 const terms=catalogSearchTerms(query)
 const where:Prisma.productsWhereInput={isActive:true,isApproved:true,...(supplierId?{supplierId}:{}),...(after?{id:{gt:after}}:{}),
  ...(terms.length?{OR:terms.flatMap(term=>[{name:{contains:term}},{sku:{contains:term}},{description:{contains:term}},{brand:{contains:term}},{variants:{some:{sku:{contains:term}}}}])}:{})}
 try{
  const page=await db.products.findMany({where,select,orderBy:{id:'asc'},take:21}),items=page.slice(0,20)
  return NextResponse.json({success:true,data:{items,pinned:[],nextCursor:page.length>20?items[items.length-1].id:null}})
 }catch{return NextResponse.json({error:'Could not load the public catalog.'},{status:500})}
}
