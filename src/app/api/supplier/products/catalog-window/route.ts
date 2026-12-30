import {NextRequest,NextResponse} from 'next/server'
import type {Prisma} from '@prisma/client'
import {requireUserType} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {resolveSupplierProfile,SUPPLIER_PROFILE_REQUIRED} from '@/lib/supplier-scope'

const LIMIT=20
const statuses=['all','approved','pending','inactive','out_of_stock'] as const
// Position includes the immutable sort key so an anchor can be removed or
// cease matching between reads without dropping the next eligible listing.
function afterPosition(raw:string|null,owner:string,q:string,state:string){
  if(!raw)return null
  try{
    if(raw.length>3000||!/^[A-Za-z0-9_-]+$/.test(raw))throw Error()
    const [v,o,s,filter,date,id]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
    if(v!==1||o!==owner||s!==q||filter!==state||typeof id!=='string'||!id||id.length>200||typeof date!=='string')throw Error()
    const time=new Date(date)
    if(!Number.isFinite(time.getTime())||time.toISOString()!==date)throw Error()
    return {createdAt:time,id}
  }catch{return false as const}
}

export async function GET(request:NextRequest){
  const auth=await requireUserType(request,['supplier','admin'])
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:auth.error||'Supplier account required'},{status:401})
  const gate=checkRateLimit(request,'owned-catalog-window',90,60_000)
  if(!gate.ok)return rateLimitResponse(gate)
  try{
    const owner=await resolveSupplierProfile(auth.user)
    if(!owner)return NextResponse.json(SUPPLIER_PROFILE_REQUIRED,{status:403})
    const p=request.nextUrl.searchParams,q=(p.get('q')||'').trim(),state=p.get('status')||'all'
    if(q.length>200||!statuses.some(s=>s===state))return NextResponse.json({error:'Invalid catalog filter.'},{status:400})
    const cursor=afterPosition(p.get('after'),owner.id,q,state)
    if(cursor===false)return NextResponse.json({error:'This catalog position does not match the current search.'},{status:400})
    const scope:Prisma.productsWhereInput={supplierId:owner.id,
      ...(state==='approved'?{isApproved:true,isActive:true}:state==='pending'?{isApproved:false,isActive:true}:state==='inactive'?{isActive:false}:state==='out_of_stock'?{stockQuantity:{lte:0}}:{}),
      ...(q?{OR:[{name:{contains:q}},{sku:{contains:q}},{variants:{some:{sku:{contains:q}}}}]}:{})}
    const position:Prisma.productsWhereInput=cursor?{OR:[{createdAt:{lt:cursor.createdAt}},{createdAt:cursor.createdAt,id:{lt:cursor.id}}]}:{}
    const [total,batch]=await db.$transaction([db.products.count({where:scope}),db.products.findMany({
      where:{AND:[scope,position]},orderBy:[{createdAt:'desc'},{id:'desc'}],take:LIMIT+1,
      select:{id:true,createdAt:true,supplierId:true,name:true,sku:true,basePrice:true,currency:true,unit:true,bundleSize:true,stockQuantity:true,
        isActive:true,isApproved:true,thumbnailUrl:true,category:{select:{id:true,name:true,slug:true}},
        // Return only matching codes (bounded), not every sibling option or media file.
        ...(q?{variants:{where:{sku:{contains:q}},select:{sku:true},orderBy:{id:'asc' as const},take:4}}:{})}
    })])
    const page=batch.slice(0,LIMIT),last=page.at(-1)
    const nextCursor=last&&batch.length>LIMIT?Buffer.from(JSON.stringify([1,owner.id,q,state,last.createdAt.toISOString(),last.id])).toString('base64url'):null
    return NextResponse.json({success:true,data:{total,nextCursor,items:page}})
  }catch{return NextResponse.json({error:'Could not load your catalog.'},{status:500})}
}
