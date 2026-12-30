import { NextRequest,NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { rootedPublicCategoryTree } from '@/lib/public-category-directory'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'

const limit=20
type Row={id:string;path:string;slug:string;count:number}
function key(raw:string|null,id:string,q:string){
  if(!raw)return null
  try{
    if(raw.length>16000)return false
    const [v,s,filter,path,anchor]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
    if(v!==1||s!==id||filter!==q||typeof path!=='string'||typeof anchor!=='string'||!anchor)return false
    return {path,id:anchor}
  }catch{return false}
}
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0
export async function GET(r:NextRequest,{params}:{params:Promise<{id:string}>}){
  const gate=checkRateLimit(r,'store-category-facets',120,60_000);if(!gate.ok)return rateLimitResponse(gate)
  const {id}=await params,p=r.nextUrl.searchParams,q=(p.get('q')||'').trim().toLowerCase()
  if(q.length>160)return NextResponse.json({error:'Category query too long.'},{status:400})
  const position=key(p.get('after'),id,q)
  if(position===false)return NextResponse.json({error:'Invalid category position.'},{status:400})
  try{
    const data=await db.$transaction(async tx=>{
      if(!await tx.supplierProfiles.findFirst({where:{id,user:{accountStatus:'active'}},select:{id:true}}))return null
      const edges=await tx.categories.findMany({where:{isActive:true},select:{id:true,name:true,parentId:true,slug:true}})
      const groups=await tx.products.groupBy({by:['categoryId'],where:{supplierId:id,isActive:true,isApproved:true},_count:{_all:true}})
      // Use the ordinary catalog's rooted/category-branch rules. Roll counts up
      // from this supplier's direct assignments, never from all marketplace sellers.
      const graph=rootedPublicCategoryTree(edges),ordered=[...graph.reachable.values()]
      const counts=new Map(groups.map(g=>[g.categoryId,g._count._all])),paths=new Map<string,string>()
      for(let i=ordered.length-1;i>=0;i--){
        const item=ordered[i],n=counts.get(item.id)??0
        if(n&&item.parentId)counts.set(item.parentId,(counts.get(item.parentId)??0)+n)
      }
      const rows:Row[]=[]
      for(const node of ordered){
        if(!counts.get(node.id))continue
        const path=node.parentId?paths.get(node.parentId)+' › '+node.name:node.name
        paths.set(node.id,path)
        if(!q||path.toLowerCase().includes(q)||node.slug.toLowerCase().includes(q))rows.push({id:node.id,path,slug:node.slug,count:counts.get(node.id)!})
      }
      rows.sort((a,b)=>cmp(a.path,b.path)||cmp(a.id,b.id))
      const remaining=position?rows.filter(x=>cmp(x.path,position.path)>0||(x.path===position.path&&cmp(x.id,position.id)>0)):rows
      const items=remaining.slice(0,limit),last=items.at(-1)
      return {total:rows.length,items,nextCursor:last&&remaining.length>limit?Buffer.from(JSON.stringify([1,id,q,last.path,last.id])).toString('base64url'):null}
    })
    return data?NextResponse.json({success:true,data},{headers:{'Cache-Control':'no-store'}}):NextResponse.json({error:'Supplier not found.'},{status:404})
  }catch{return NextResponse.json({error:'Could not read supplier categories.'},{status:503})}
}
