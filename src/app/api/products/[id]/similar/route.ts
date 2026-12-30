import {NextRequest,NextResponse} from 'next/server'
import type {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {catalogCardTerms} from '@/lib/search-listing-terms'
import {isUsableReviewedPurchaseBasis,normalizeReviewedPurchaseBasis} from '@/lib/purchase-basis-precondition'
import {positivePageParam} from '@/lib/procurement-history-page'

type Anchor={id:string;categoryId:string;currency:string;unit:string;bundleSize:number|null}
function signature(p:Anchor,scope:string){return [p.id,p.categoryId,p.currency,p.unit,normalizeReviewedPurchaseBasis(p).bundleSize,scope]}
function cursorFor(p:Anchor,scope:string,row:{id:string;createdAt:Date}){return Buffer.from(JSON.stringify([1,signature(p,scope),row.createdAt.toISOString(),row.id])).toString('base64url')}
function parse(token:string){
  if(!/^[\w-]{1,4096}$/.test(token))return null
  try{const value=JSON.parse(Buffer.from(token,'base64url').toString());if(!Array.isArray(value)||value.length!==4||value[0]!==1||!Array.isArray(value[1])||typeof value[2]!=='string'||typeof value[3]!=='string'||!value[3]||value[3].length>200)return null
    const date=new Date(value[2]);return Number.isFinite(date.getTime())&&date.toISOString()===value[2]?{sig:value[1],date,id:value[3]}:null
  }catch{return null}
}
const selection={id:true,name:true,slug:true,basePrice:true,unit:true,bundleSize:true,currency:true,moq:true,maxOrderQty:true,
  stockQuantity:true,createdAt:true,ratingAvg:true,reviewCount:true,thumbnailUrl:true,
  supplier:{select:{id:true,companyName:true}},category:{select:{id:true,name:true,slug:true}},
  images:{orderBy:[{sortOrder:'asc'},{id:'asc'}],take:1,select:{imageUrl:true}},
  priceTiers:{orderBy:{minQty:'desc'},select:{minQty:true,maxQty:true,pricePerUnit:true}},
  variants:{select:{stockQuantity:true,priceOverride:true}}} satisfies Prisma.productsSelect

/** Same category is a discoverable fact; shared or different pack and currency
 * are explicit. Neither establishes technical equivalence or a match score. */
export async function GET(req:NextRequest,{params}:{params:Promise<{id:string}>}){
  const {id}=await params,q=req.nextUrl.searchParams,scope=q.get('basis')||'all',limit=positivePageParam(q.get('limit'),8,32)
  const token=q.get('cursor'),after=token?parse(token):null
  if(!['all','same'].includes(scope)||token&&!after)return NextResponse.json({error:'Invalid alternative filter or cursor.'},{status:400})
  try{return await db.$transaction(async tx=>{
    const source=await tx.products.findFirst({where:{id,isActive:true,isApproved:true},select:{id:true,name:true,categoryId:true,currency:true,unit:true,bundleSize:true,moq:true,category:{select:{name:true,slug:true}}}})
    if(!source)return NextResponse.json({error:'Published source listing not found.'},{status:404})
    if(after&&JSON.stringify(after.sig)!==JSON.stringify(signature(source,scope)))return NextResponse.json({error:'The source or purchase comparison changed. Restart the list.',code:'comparison_changed'},{status:409})
    const known=isUsableReviewedPurchaseBasis(source)
    if(scope==='same'&&!known)return NextResponse.json({error:'The source purchase basis is unknown.',code:'unknown_purchase_basis'},{status:422})
    const category:Prisma.productsWhereInput={isActive:true,isApproved:true,id:{not:id},categoryId:source.categoryId}
    const size=normalizeReviewedPurchaseBasis(source).bundleSize
    const basis:Prisma.productsWhereInput={unit:source.unit,currency:source.currency,...(size===null?{OR:[{bundleSize:null},{bundleSize:1}]}:{bundleSize:size})}
    const where:Prisma.productsWhereInput=scope==='same'?{AND:[category,basis]}:category
    const continuation:Prisma.productsWhereInput=after?{OR:[{createdAt:{lt:after.date}},{createdAt:after.date,id:{gt:after.id}}]}:{}
    const rows=await tx.products.findMany({where:{AND:[where,continuation]},select:selection,orderBy:[{createdAt:'desc'},{id:'asc'}],take:limit+1})
    const [categoryTotal,sameBasisTotal]=await Promise.all([tx.products.count({where:category}),known?tx.products.count({where:{AND:[category,basis]}}):Promise.resolve(null)])
    const page=rows.slice(0,limit),hasMore=rows.length>limit
    const similarProducts=page.map(p=>{
      const valid=known&&isUsableReviewedPurchaseBasis(p),same=valid&&p.currency===source.currency&&p.unit===source.unit&&normalizeReviewedPurchaseBasis(p).bundleSize===size
      return {id:p.id,name:p.name,slug:p.slug,basePrice:p.basePrice,currency:p.currency,unit:p.unit,bundleSize:p.bundleSize,moq:p.moq,
        stock:p.stockQuantity,requiresVariant:p.variants.length>0,purchaseTerms:catalogCardTerms(p),supplier:p.supplier,
        thumbnailUrl:p.thumbnailUrl,image:p.images[0]?.imageUrl??p.thumbnailUrl,category:p.category,categorySlug:p.category.slug,
        basisMatch:!valid?'unknown':same?'same_unit_pack_currency':'different_unit_pack_currency',
        matchPercentage:null,similarityScore:null,bulkPrice:null,avgRating:p.reviewCount>0?p.ratingAvg:null,totalReviews:p.reviewCount}
    })
    return NextResponse.json({success:true,data:{currentProduct:{...source,basisKnown:known},similarProducts,categoryTotal,sameBasisTotal,total:scope==='same'?sameBasisTotal:categoryTotal,
      hasMore,nextCursor:hasMore?cursorFor(source,scope,page[page.length-1]):null}},{headers:{'Cache-Control':'no-store'}})
  })}catch(error){console.error('Related category alternatives error:',error);return NextResponse.json({error:'Product alternatives unavailable.'},{status:503})}
}
