import {Prisma} from '@prisma/client'

type Filter={status:'all'|'answered'|'unanswered'; search:string}
export function questionFilter(query:URLSearchParams):Filter|null{
  const status=query.get('status')??'all',search=(query.get('search')??'').trim()
  return (status==='all'||status==='answered'||status==='unanswered')&&search.length<=160?{status,search}:null
}
/** Select matching IDs before hydrating profile text or answers. Literal
 * substring matching intentionally treats % or _ in a pack code as text. */
export async function questionMatches(tx:Prisma.TransactionClient,productId:string,f:Filter,limit:number,after:{id:string;createdAt:Date}|null){
  const needle=f.search
  const joins=needle?Prisma.sql`LEFT JOIN buyerProfiles bp ON bp.userId=q.userId LEFT JOIN supplierProfiles sp ON sp.userId=q.userId`:Prisma.empty
  const text=needle?Prisma.sql`AND (instr(lower(q.question),lower(${needle}))>0 OR instr(lower(COALESCE(q.answer,'')),lower(${needle}))>0
    OR instr(lower(COALESCE(NULLIF(bp.fullName,''),NULLIF(bp.businessName,''),NULLIF(sp.companyName,''),'Anonymous')),lower(${needle}))>0)`:Prisma.empty
  const answered=Prisma.sql`(q.answer IS NOT NULL AND q.answer!='')`
  const status=f.status==='all'?Prisma.empty:f.status==='answered'?Prisma.sql`AND ${answered}`:Prisma.sql`AND NOT ${answered}`
  const summary=await tx.$queryRaw<Array<{allCount:bigint;answeredCount:bigint}>>(Prisma.sql`
    SELECT count(*) AS allCount,COALESCE(SUM(CASE WHEN ${answered} THEN 1 ELSE 0 END),0) AS answeredCount
    FROM productQas q ${joins} WHERE q.productId=${productId} ${text}`)
  const ids=await tx.$queryRaw<Array<{id:string}>>(Prisma.sql`
    SELECT q.id FROM productQas q ${joins} WHERE q.productId=${productId} ${text} ${status}
    ${after?Prisma.sql`AND (q.createdAt<${after.createdAt} OR (q.createdAt=${after.createdAt} AND q.id<${after.id}))`:Prisma.empty}
    ORDER BY q.createdAt DESC,q.id DESC LIMIT ${limit+1}`)
  const all=Number(summary[0].allCount),countAnswered=Number(summary[0].answeredCount),counts={all,answered:countAnswered,unanswered:all-countAnswered}
  return {ids:ids.map(r=>r.id),matching:counts[f.status],counts}
}

type Role='supplier'|'admin'
export async function recordedAnswerRoles(tx:Prisma.TransactionClient,productId:string,rows:{id:string;answer:string|null;answeredBy:string|null}[]){
  const answered=rows.filter(row=>row.answer && row.answeredBy),authors=new Map(answered.map(row=>[row.id,row.answeredBy]))
  const result=new Map<string,Role|null>()
  if(!answered.length)return result
  const events=await tx.auditLogs.findMany({where:{action:'qa_answered',entityType:'productQas',entityId:{in:answered.map(q=>q.id)}},select:{actorId:true,entityId:true,metadata:true}})
  for(const e of events){
    if(!e.entityId || e.actorId!==authors.get(e.entityId))continue
    let role:Role|null=null
    try{const m=JSON.parse(e.metadata??'');if(m?.productId===productId&&typeof m.byAdmin==='boolean')role=m.byAdmin?'admin':'supplier'}catch{}
    if(role)result.set(e.entityId,result.has(e.entityId)?null:role)
  }
  return result
}
