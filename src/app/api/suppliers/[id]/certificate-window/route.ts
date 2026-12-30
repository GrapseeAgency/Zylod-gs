import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {certStatuses,type CertificationStatus} from '@/lib/certification-date'
import {certificateStoreScope,dateFilter,fileFields,publicStoreFiling} from '@/lib/public-store-certificates'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'

const limit=20
function position(raw:string|null,id:string,q:string,status:string){
  if(!raw)return null
  try{
    if(raw.length>3000)return false
    const [v,s,query,st,iso,anchor]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
    const date=new Date(iso)
    if(v!==1||s!==id||query!==q||st!==status||typeof iso!=='string'||date.toISOString()!==iso||typeof anchor!=='string'||!anchor||anchor.length>200)return false
    return {date,id:anchor}
  }catch{return false}
}
export async function GET(r:NextRequest,{params}:{params:Promise<{id:string}>}){
  const gate=checkRateLimit(r,'store-certificate-window',120,60000);if(!gate.ok)return rateLimitResponse(gate)
  const {id}=await params,p=r.nextUrl.searchParams,q=(p.get('q')||'').trim(),status=p.get('status')||'all'
  const after=position(p.get('after'),id,q,status)
  if(q.length>160||after===false||(status!=='all'&&!certStatuses.some(k=>k===status)))return NextResponse.json({error:'Invalid filing filter or position.'},{status:400})
  const now=new Date()
  const where={AND:[certificateStoreScope(id),status==='all'?{}:dateFilter(status as CertificationStatus,now),
    ...(q?[{OR:[{certName:{contains:q}},{issuedBy:{contains:q}},{product:{name:{contains:q}}}]}]:[])]}
  try{
    const data=await db.$transaction(async tx=>{
      if(!await tx.supplierProfiles.findFirst({where:{id,user:{accountStatus:'active'}},select:{id:true}}))return null
      const total=await tx.productCertifications.count({where})
      const batch=await tx.productCertifications.findMany({where:{AND:[where,after?{OR:[{issuedAt:{lt:after.date}},{issuedAt:after.date,id:{lt:after.id}}]}:{}]},
        orderBy:[{issuedAt:'desc'},{id:'desc'}],take:limit+1,select:fileFields})
      const page=batch.slice(0,limit),last=page.at(-1)
      return {total,items:page.map(row=>publicStoreFiling(row,now)),nextCursor:batch.length>limit&&last?
        Buffer.from(JSON.stringify([1,id,q,status,last.issuedAt.toISOString(),last.id])).toString('base64url'):null}
    })
    return data?NextResponse.json({success:true,data},{headers:{'Cache-Control':'no-store'}}):NextResponse.json({error:'Supplier not found.'},{status:404})
  }catch{return NextResponse.json({error:'Could not load supplier filings.'},{status:503})}
}
