import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {catalogCardTerms} from '@/lib/search-listing-terms'
import {positivePageParam} from '@/lib/procurement-history-page'

type BrandGroup={name:string;products:bigint;suppliers:bigint;reviewCount:bigint;rating:number|null;representativeId:string}
function encode(search:string,brand:string){return Buffer.from(JSON.stringify([1,search,brand])).toString('base64url')}
function decode(token:string,search:string){
  if(!/^[\w-]{1,8192}$/.test(token))return null
  try{const v=JSON.parse(Buffer.from(token,'base64url').toString());return Array.isArray(v)&&v.length===3&&v[0]===1&&v[1]===search&&typeof v[2]==='string'&&v[2].length>0?v[2]:null}catch{return null}
}

/** Supplier-entered brand labels, not verified manufacturer accounts or cross-unit quotes. */
export async function GET(request:NextRequest){
  const params=request.nextUrl.searchParams,search=(params.get('search')??'').trim().slice(0,120),directory=params.get('view')==='directory'
  const limit=positivePageParam(params.get('limit'),directory?24:60,100),page=positivePageParam(params.get('page'),1,1000000)
  const token=params.get('cursor'),anchor=token?decode(token,search):null
  if(token&&(!directory||anchor===null))return NextResponse.json({error:'Invalid continuation for this brand search.'},{status:400})
  try{
    const result=await db.$transaction(async tx=>{
      const eligible=Prisma.sql`p.isActive=1 AND p.isApproved=1 AND p.brand IS NOT NULL AND length(trim(p.brand))>0
        ${search?Prisma.sql`AND instr(lower(p.brand),lower(${search}))>0`:Prisma.empty}`
      const [totals]=await tx.$queryRaw<{brands:bigint;listings:bigint}[]>`SELECT COUNT(DISTINCT p.brand) AS brands,COUNT(*) AS listings FROM products p WHERE ${eligible}`
      // Directory order is independent of stock, sales and changing listing counts.
      // A scalar cursor remains usable even if the former last brand is withdrawn.
      const after=anchor?Prisma.sql`AND (p.brand>${anchor} COLLATE NOCASE OR (p.brand=${anchor} COLLATE NOCASE AND p.brand>${anchor} COLLATE BINARY))`:Prisma.empty
      const order=directory?Prisma.sql`p.brand COLLATE NOCASE,p.brand COLLATE BINARY`:Prisma.sql`products DESC,p.brand COLLATE NOCASE,p.brand COLLATE BINARY`
      const groups=await tx.$queryRaw<BrandGroup[]>`
        SELECT p.brand AS name,COUNT(*) AS products,COUNT(DISTINCT p.supplierId) AS suppliers,
          SUM(CASE WHEN p.reviewCount>0 THEN p.reviewCount ELSE 0 END) AS reviewCount,
          SUM(CASE WHEN p.reviewCount>0 THEN p.ratingAvg*p.reviewCount ELSE 0 END)*1.0/
          NULLIF(SUM(CASE WHEN p.reviewCount>0 THEN p.reviewCount ELSE 0 END),0) AS rating,
          (SELECT r.id FROM products r WHERE r.isActive=1 AND r.isApproved=1 AND r.brand=p.brand
             ORDER BY r.soldCount DESC,r.id ASC LIMIT 1) AS representativeId
        FROM products p WHERE ${eligible} ${after} GROUP BY p.brand ORDER BY ${order}
        LIMIT ${limit+1} OFFSET ${token?0:(page-1)*limit}`
      const pageRows=groups.slice(0,limit),hasMore=groups.length>limit
      const reps=await tx.products.findMany({where:{id:{in:pageRows.map(r=>r.representativeId)}},select:{
        id:true,name:true,slug:true,thumbnailUrl:true,category:{select:{name:true}},
        images:{orderBy:[{sortOrder:'asc'},{id:'asc'}],select:{imageUrl:true},take:1},
        unit:true,bundleSize:true,currency:true,moq:true,basePrice:true,maxOrderQty:true,stockQuantity:true,
        priceTiers:{orderBy:{minQty:'desc'},select:{minQty:true,maxQty:true,pricePerUnit:true}},
        variants:{select:{priceOverride:true,stockQuantity:true}},
      }})
      const byId=new Map(reps.map(r=>[r.id,r])),total=Number(totals.brands)
      const data=pageRows.map(group=>{
        const p=byId.get(group.representativeId)!
        return {name:group.name,productCount:Number(group.products),supplierCount:Number(group.suppliers),
          avgRating:group.rating==null?null:Math.round(group.rating*10)/10,listingReviewCount:Number(group.reviewCount),
          // Kept nullable for older apps; a brand has no common order quantity, unit or seller.
          startingPrice:null,representativeProduct:{id:p.id,name:p.name,slug:p.slug,image:p.images[0]?.imageUrl??p.thumbnailUrl,
            categoryName:p.category.name,currency:p.currency,unit:p.unit,bundleSize:p.bundleSize,moq:p.moq,
            requiresVariant:p.variants.length>0,purchaseTerms:catalogCardTerms(p)}}
      })
      return {data,pagination:{page,limit,total,listingTotal:Number(totals.listings),totalPages:Math.ceil(total/limit),hasMore,
        nextCursor:directory&&hasMore?encode(search,pageRows.at(-1)!.name):null}}
    })
    return NextResponse.json({success:true,...result},{headers:{'Cache-Control':'no-store'}})
  }catch(error){console.error('Brands list error:',error);return NextResponse.json({error:'Brand directory unavailable.'},{status:503})}
}
