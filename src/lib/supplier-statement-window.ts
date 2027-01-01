import {Prisma} from '@prisma/client'
import {earningsPeriod} from './supplier-earnings'
const evidenceKinds=['all','held_record','released_record','posted_bdt','no_record'] as const
type Evidence=typeof evidenceKinds[number]
type Position={id:string;at:string}
export function statementFilter(q:URLSearchParams,owner:string){
 const p=earningsPeriod(q),e=(q.get('evidence')??'all') as Evidence
 if(!evidenceKinds.includes(e))throw Error('Choose a recorded settlement source, not a commission fee status.')
 const id=q.get('orderId'),number=q.get('orderNumber'),scoped=p.mode!=='all'||e!=='all'
 if((id!==null&&(!id||id.length>190))||(number!==null&&(!number.trim()||number.length>190))||(number&&id))throw Error('Invalid purchase reference')
 const scope=JSON.stringify([1,owner,e,p.mode,p.from,p.to,id,number])
 const raw=q.get('limit')??'100',encoded=q.get('cursor')
 if(!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>100)throw Error('Invalid page size')
 let cursor:Position|null=null
 if(encoded!==null){
  if(id||number||!/^[A-Za-z0-9_-]{1,1800}$/.test(encoded))throw Error('Invalid continuation')
  const x=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'))
  if(!x||typeof x.id!=='string'||!x.id||x.id.length>190||typeof x.at!=='string'||new Date(x.at).toISOString()!==x.at||((scoped||x.scope!==undefined)&&x.scope!==scope))throw Error('Invalid scoped continuation')
  cursor=x
 }
 return {scope,p,e,id,number,limit:Number(raw),cursor}
}
type Filter=ReturnType<typeof statementFilter>
export async function statementWindow(tx:Prisma.TransactionClient,owner:string,supplier:string,f:Filter){
 const held=Prisma.sql`EXISTS(SELECT 1 FROM escrowAccounts e WHERE e.supplierId=${supplier} AND e.orderId=g.orderId AND e.status='held')`
 const released=Prisma.sql`EXISTS(SELECT 1 FROM escrowAccounts e WHERE e.supplierId=${supplier} AND e.orderId=g.orderId AND e.status='released')`
 const posted=Prisma.sql`EXISTS(SELECT 1 FROM walletTransactions w JOIN wallets v ON v.id=w.walletId WHERE v.userId=${owner} AND w.relatedEntityId=g.orderId AND w.type='payout' AND w.postingCurrency='BDT' AND w.amount>0 AND ROUND(w.amount*100)<=9007199254740991 AND ABS(w.amount-ROUND(w.amount*100)/100.0)<=0.00000001)`
 const none=Prisma.sql`NOT EXISTS(SELECT 1 FROM escrowAccounts e WHERE e.supplierId=${supplier} AND e.orderId=g.orderId) AND NOT EXISTS(SELECT 1 FROM walletTransactions w JOIN wallets v ON v.id=w.walletId WHERE v.userId=${owner} AND w.relatedEntityId=g.orderId AND w.type='payout')`
 const clauses={all:Prisma.sql`1=1`,held_record:held,released_record:released,posted_bdt:posted,no_record:none}
 const cte=Prisma.sql`WITH groups AS (SELECT s.orderId,CAST(MAX(s.createdAt) AS INTEGER) AS latest,COUNT(*) AS shipments,SUM(s.subtotal+COALESCE(s.shippingCost,0)) AS gross FROM subOrders s JOIN orders o ON o.id=s.orderId
 WHERE s.supplierId=${supplier} AND s.status<>'cancelled' ${f.id?Prisma.sql`AND s.orderId=${f.id}`:Prisma.empty} ${f.number?Prisma.sql`AND o.orderNumber=${f.number}`:Prisma.empty} GROUP BY s.orderId),
 selected AS(SELECT * FROM groups g WHERE ${clauses[f.e]} ${f.p.start&&f.p.end?Prisma.sql`AND g.latest>=${f.p.start.getTime()} AND g.latest<${f.p.end.getTime()}`:Prisma.empty})`
 const seek=f.cursor?Prisma.sql`WHERE latest<${Date.parse(f.cursor.at)} OR (latest=${Date.parse(f.cursor.at)} AND orderId<${f.cursor.id})`:Prisma.empty
 const [totals,rows]=await Promise.all([tx.$queryRaw<{orders:bigint;shipments:bigint|null;gross:number}[]>`${cte} SELECT COUNT(*) AS orders,SUM(shipments) AS shipments,TOTAL(gross) AS gross FROM selected`,
 tx.$queryRaw<{orderId:string;latest:bigint}[]>`${cte} SELECT orderId,latest FROM selected ${seek} ORDER BY latest DESC,orderId DESC LIMIT ${f.limit+1}`])
 const page=rows.slice(0,f.limit),end=page.at(-1),hasMore=rows.length>f.limit
 return {ids:page.map(x=>x.orderId),totalOrders:Number(totals[0].orders),totalShipments:Number(totals[0].shipments??0),gross:totals[0].gross,hasMore,
 next:hasMore&&end?Buffer.from(JSON.stringify({id:end.orderId,at:new Date(Number(end.latest)).toISOString(),scope:f.scope})).toString('base64url'):null}
}
