import { NextRequest, NextResponse } from 'next/server'
import {catalogCardTerms} from '@/lib/search-listing-terms'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id

    const q=request.nextUrl.searchParams,privateHeaders={'Cache-Control':'private, no-store'}
    if(q.get('mode')==='membership'){
      const ids=q.getAll('productId')
      if(!ids.length||ids.length>50||ids.some(id=>!id||id.length>190)||[...q.keys()].some(k=>k!=='mode'&&k!=='productId'))return NextResponse.json({error:'Select 1–50 product identities'},{status:400})
      const saved=await db.wishlists.findMany({where:{buyerId:userId,productId:{in:ids}},select:{id:true,productId:true}})
      return NextResponse.json({success:true,data:{ownerId:userId,productIds:saved.map(x=>x.productId),records:saved}},{headers:privateHeaders})
    }
    const raw=q.get('limit'),limit=raw===null?50:Number(raw),after=q.get('after')
    if(!Number.isSafeInteger(limit)||limit<1||limit>50)return NextResponse.json({error:'Invalid window'},{status:400})
    let pos:{rating:number;time:Date;id:string}|null=null
    if(after!==null){try{if(after.length>1200)throw Error();const [v,owner,rating,time,id]=JSON.parse(Buffer.from(after,'base64url').toString('utf8'));if(v!==1||owner!==userId||typeof rating!=='number'||!Number.isFinite(rating)||new Date(time).toISOString()!==time||typeof id!=='string'||!id.length||id.length>190)throw Error();pos={rating,time:new Date(time),id}}catch{return NextResponse.json({error:'Invalid saved position'},{status:400})}}
    const [count,rows]=await db.$transaction([db.wishlists.count({where:{buyerId:userId}}),db.wishlists.findMany({where:{buyerId:userId,...(pos?{OR:[{product:{ratingAvg:{lt:pos.rating}}},{product:{ratingAvg:pos.rating},createdAt:{lt:pos.time}},{product:{ratingAvg:pos.rating},createdAt:pos.time,id:{lt:pos.id}}]}:{})},include:{product:{select:{id:true,name:true,slug:true,sku:true,basePrice:true,currency:true,unit:true,bundleSize:true,moq:true,maxOrderQty:true,stockQuantity:true,ratingAvg:true,reviewCount:true,thumbnailUrl:true,soldCount:true,isActive:true,isApproved:true,
      supplier:{select:{id:true,companyName:true,verificationStatus:true,ratingAvg:true}},priceTiers:{orderBy:{minQty:'asc'}},variants:{select:{stockQuantity:true,priceOverride:true}}}}},orderBy:[{product:{ratingAvg:'desc'}},{createdAt:'desc'},{id:'desc'}],take:limit+1})])
    const page=rows.slice(0,limit),last=page.at(-1)
    return NextResponse.json({success:true,data:page.map(r=>{const p=r.product,published=p.isActive&&p.isApproved
      return {id:r.id,productId:r.productId,createdAt:r.createdAt,product:published?{...p,purchaseTerms:catalogCardTerms(p)}:{id:p.id,isActive:p.isActive,isApproved:p.isApproved,name:null,basePrice:null,currency:null,purchaseTerms:null}}}),
      meta:{count:page.length,totalMatching:count,hasMore:rows.length>limit,next:rows.length>limit&&last?Buffer.from(JSON.stringify([1,userId,last.product.ratingAvg,last.createdAt.toISOString(),last.id])).toString('base64url'):null}},{headers:privateHeaders})
  } catch (error) {
    console.error('Favorites GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
