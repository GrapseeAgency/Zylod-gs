import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'

export type FollowSort='recent'|'rating'|'listings'
type Position={rank:number;time:number;id:string}
type RecordRow={rid:string;id:string;name:string;city:string;district:string;available:number|bigint;verified:number|bigint;
  followed:number|bigint;rank:number|bigint;published:number|bigint;reviewCount:number|bigint;average:number|null;orders:number|bigint}
export function followPosition(raw:string|null,buyer:string,q:string,sort:FollowSort){
  if(!raw)return null
  try{
    if(raw.length>3200)return false
    const [v,u,search,mode,rank,time,id]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
    if(v!==1||u!==buyer||search!==q||mode!==sort||!Number.isSafeInteger(rank)||!Number.isSafeInteger(time)||typeof id!=='string'||!id||id.length>200)return false
    return {rank,time,id} as Position
  }catch{return false}
}

export async function followedSupplierWindow(buyer:string,q:string,sort:FollowSort,after:Position|null,limit=20){
  // Keep the actual follow graph separate from historic order-item frequency.
  // All predicates use bound data; only these three fixed ranking fragments vary.
  const from=Prisma.sql`FROM favoriteSuppliers f JOIN supplierProfiles s ON s.id=f.supplierId JOIN users u ON u.id=s.userId
    LEFT JOIN addresses a ON a.id=s.warehouseAddressId WHERE f.buyerId=${buyer}
    AND (${q}='' OR instr(lower(s.companyName),lower(${q}))>0 OR
      (u.accountStatus='active' AND (instr(lower(COALESCE(a.city,'')),lower(${q}))>0 OR instr(lower(COALESCE(a.district,'')),lower(${q}))>0)))`
  const order=sort==='recent'?Prisma.sql`followed`:sort==='listings'?Prisma.sql`CASE WHEN available=1 THEN published ELSE -1 END`:
    Prisma.sql`CASE WHEN available=1 AND reviewCount>0 THEN CAST(ROUND(average*10) AS INTEGER) ELSE -1 END`
  const pos=after?Prisma.sql`WHERE (rank<${after.rank} OR (rank=${after.rank} AND (followed<${after.time} OR (followed=${after.time} AND rid<${after.id}))))`:Prisma.empty
  const [counts,rows]=await db.$transaction([
    db.$queryRaw<{n:bigint}[]>(Prisma.sql`SELECT COUNT(*) AS n ${from}`),
    db.$queryRaw<RecordRow[]>(Prisma.sql`WITH members AS (
      SELECT f.id AS rid,s.id,s.companyName AS name,COALESCE(a.city,'') AS city,COALESCE(a.district,'') AS district,
        CASE WHEN u.accountStatus='active' THEN 1 ELSE 0 END AS available,
        CASE WHEN s.verificationStatus='approved' THEN 1 ELSE 0 END AS verified,
        CASE WHEN typeof(f.createdAt) IN ('integer','real') THEN CAST(f.createdAt AS INTEGER)
          ELSE CAST(ROUND((julianday(f.createdAt)-2440587.5)*86400000) AS INTEGER) END AS followed,
        (SELECT COUNT(*) FROM products p WHERE p.supplierId=s.id AND p.isActive=1 AND p.isApproved=1) AS published,
        (SELECT COUNT(*) FROM supplierReviews r WHERE r.supplierId=s.id) AS reviewCount,
        (SELECT AVG(r.rating) FROM supplierReviews r WHERE r.supplierId=s.id) AS average,
        (SELECT COUNT(DISTINCT so.orderId) FROM subOrders so JOIN orders o ON o.id=so.orderId
          WHERE so.supplierId=s.id AND o.buyerId=f.buyerId) AS orders
      ${from}), ranked AS (SELECT members.*,${order} AS rank FROM members)
      SELECT * FROM ranked ${pos} ORDER BY rank DESC,followed DESC,rid DESC LIMIT ${limit+1}`),
  ])
  const page=rows.slice(0,limit),last=page.at(-1)
  return {total:Number(counts[0]?.n??0),nextCursor:last&&rows.length>limit?Buffer.from(JSON.stringify([1,buyer,q,sort,Number(last.rank),Number(last.followed),last.rid])).toString('base64url'):null,
    items:page.map(r=>{const available=Number(r.available)===1;return {relationshipId:r.rid,id:r.id,name:r.name,available,verified:available&&Number(r.verified)===1,
      city:available?r.city:'',district:available?r.district:'',followedAt:new Date(Number(r.followed)).toISOString(),published:available?Number(r.published):null,
      rating:available&&r.average!==null?Math.round(r.average*10)/10:null,reviews:available?Number(r.reviewCount):null,orderCount:Number(r.orders)}})}
}
