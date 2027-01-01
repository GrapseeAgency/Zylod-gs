import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

import {publicShopAccount} from '@/lib/public-shop-account'

const limit=20
const fields={id:true,buyerId:true,rating:true,comment:true,createdAt:true} as const
function position(raw:string|null,supplier:string){
  if (!raw) return null
  try {
    if (raw.length>2000||!/^[A-Za-z0-9_-]+$/.test(raw)) return false
    const [v,s,iso,id]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
    const date=new Date(iso)
    if(v!==1||s!==supplier||typeof iso!=='string'||date.toISOString()!==iso||typeof id!=='string'||!id||id.length>200)return false
    return {date,id}
  }catch{return false}
}
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const gate=checkRateLimit(request,'public-store-review-window',120,60000)
  if(!gate.ok)return rateLimitResponse(gate)
  const {id}=await params
  const cursor=position(request.nextUrl.searchParams.get('after'),id)
  if(cursor===false)return NextResponse.json({error:'Invalid review position.'},{status:400})
  try {
    const auth=await authenticateRequest(request)
    const buyer=auth.authenticated&&auth.user?.userType==='buyer'?auth.user.id:null
    const result=await db.$transaction(async tx=>{
      if(!await tx.supplierProfiles.findFirst({where:{id,...publicShopAccount},select:{id:true}}))return null
      const aggregate=await tx.supplierReviews.aggregate({where:{supplierId:id},_avg:{rating:true},_count:{_all:true}})
      const batch=await tx.supplierReviews.findMany({where:{supplierId:id,...(cursor?{OR:[{createdAt:{lt:cursor.date}},{createdAt:cursor.date,id:{lt:cursor.id}}]}:{})},
        take:limit+1,orderBy:[{createdAt:'desc'},{id:'desc'}],select:fields})
      const mine=buyer?await tx.supplierReviews.findUnique({where:{supplierId_buyerId:{supplierId:id,buyerId:buyer}},select:fields}):null
      const eligible=buyer&&!mine?!!await tx.subOrders.findFirst({where:{supplierId:id,order:{buyerId:buyer}},select:{id:true}}):false
      const project=(r:typeof batch[number])=>({id:r.id,rating:r.rating,comment:r.comment,createdAt:r.createdAt,
        buyerName:null,mine:buyer!==null&&r.buyerId===buyer})
      const page=batch.slice(0,limit),last=page.at(-1)
      return {total:aggregate._count._all,average:aggregate._avg.rating,items:page.map(project),mine:mine?project(mine):null,canWrite:eligible,
        nextCursor:batch.length>limit&&last?Buffer.from(JSON.stringify([1,id,last.createdAt.toISOString(),last.id])).toString('base64url'):null}
    })
    if(!result)return NextResponse.json({error:'Supplier not found.'},{status:404})
    return NextResponse.json({success:true,data:result},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}})
  }catch{return NextResponse.json({error:'Could not read store reviews.'},{status:503})}
}
