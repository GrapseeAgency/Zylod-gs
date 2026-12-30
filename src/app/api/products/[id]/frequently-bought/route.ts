import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { catalogCardTerms } from '@/lib/search-listing-terms'

const productSelect = {
  id:true,name:true,slug:true,sku:true,supplierId:true,categoryId:true,currency:true,
  unit:true,bundleSize:true,basePrice:true,moq:true,maxOrderQty:true,stockQuantity:true,thumbnailUrl:true,
  supplier:{select:{id:true,companyName:true,verificationStatus:true}},
  images:{where:{sortOrder:0},take:1,select:{imageUrl:true}},
  priceTiers:{orderBy:{minQty:'desc'},select:{minQty:true,maxQty:true,pricePerUnit:true}},
  variants:{orderBy:{id:'asc'},select:{id:true,variantName:true,variantValue:true,sku:true,stockQuantity:true,priceOverride:true}},
} satisfies Prisma.productsSelect
type Product = Prisma.productsGetPayload<{select:typeof productSelect}>

function card(p:Product, reason:string, worksheet:boolean) {
  const {id,name,slug,sku,supplierId,currency,unit,bundleSize,basePrice,moq,maxOrderQty,stockQuantity,thumbnailUrl,supplier,priceTiers,variants}=p
  const image=p.images[0]?.imageUrl??thumbnailUrl??null
  return {id,name,slug,sku,supplierId,currency,unit,bundleSize,basePrice,moq,maxOrderQty,stock:stockQuantity,stockQuantity,
    supplier,image,thumbnailUrl:image,reason,requiresVariant:variants.length>0,purchaseTerms:catalogCardTerms(p),
    // Consumers needing just related cards do not download the option matrix.
    ...(worksheet?{variants,priceTiers}:{})}
}

/** This is supplier/category discovery, not co-purchase analytics or a promotional bundle.
 * Base price stays as listing metadata for older readers; purchaseTerms prices the real MOQ. */
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  try {
    const {id}=await params
    const worksheet=request.nextUrl.searchParams.get('view')==='worksheet'
    const limit=Math.min(Math.max(parseInt(request.nextUrl.searchParams.get('limit')||'4',10)||4,1),worksheet?4:10)
    const current=await db.products.findFirst({where:{id,isActive:true,isApproved:true},select:productSelect})
    if(!current)return NextResponse.json({error:'Product not found'},{status:404})
    const visible={isActive:true,isApproved:true,id:{not:id}}
    const byNewest=[{createdAt:'desc'},{id:'desc'}] satisfies Prisma.productsOrderByWithRelationInput[]
    const [seller,category]=await Promise.all([
      db.products.findMany({where:{...visible,supplierId:current.supplierId},select:productSelect,take:limit,orderBy:byNewest}),
      db.products.findMany({where:{...visible,supplierId:{not:current.supplierId},categoryId:current.categoryId},select:productSelect,take:limit,orderBy:byNewest}),
    ])
    const related=[...seller.map(p=>card(p,'From this supplier',worksheet)),...category.map(p=>card(p,'Same category',worksheet))].slice(0,limit)
    return NextResponse.json({success:true,data:{anchor:card(current,'Current listing',worksheet),related,
      ...(related.length?{}:{note:'No other live products from this supplier or in this category yet.'})}})
  }catch(error){
    console.error('Related products GET error:',error)
    return NextResponse.json({error:'Internal server error'},{status:500})
  }
}
