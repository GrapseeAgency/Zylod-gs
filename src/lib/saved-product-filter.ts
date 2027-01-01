import {Prisma} from '@prisma/client'
import {createHash} from 'node:crypto'
type Shelf='wishlist'|'products'|'later'
type Tx=Prisma.TransactionClient
export const selectionScope=(kind:string,term:string,cat:string|null)=>term||cat?kind+':'+createHash('sha256').update(JSON.stringify([term,cat])).digest('hex'):kind
function from(owner:string,kind:Shelf,term:string,categoryId:string|null){
 const table=kind==='later'?Prisma.sql`savedForLater`:Prisma.sql`wishlists`,column=kind==='later'?Prisma.sql`s.userId`:Prisma.sql`s.buyerId`
 // Literal SQLite substrings: an underscore or percent sign in a SKU is never a wildcard.
 return Prisma.sql`FROM ${table} s JOIN products p ON p.id=s.productId JOIN categories c ON c.id=p.categoryId WHERE ${column}=${owner} AND p.isActive=1 AND p.isApproved=1
 ${term?Prisma.sql`AND (instr(lower(p.name),lower(${term}))>0 OR instr(lower(p.sku),lower(${term}))>0 OR EXISTS(SELECT 1 FROM productVariants v WHERE v.productId=p.id AND instr(lower(v.sku),lower(${term}))>0))`:Prisma.empty}
 ${categoryId?Prisma.sql`AND c.isActive=1 AND c.id=${categoryId}`:Prisma.empty}`
}
export async function filteredIds(tx:Tx,owner:string,kind:Shelf,term:string,cat:string|null,limit:number,pos:null|{id:string;before:Date}){
 const f=from(owner,kind,term,cat),after=pos?Prisma.sql`AND (s.createdAt<${pos.before} OR(s.createdAt=${pos.before} AND s.id<${pos.id}))`:Prisma.empty
 const [c,rows]=await Promise.all([tx.$queryRaw<{n:bigint}[]>(Prisma.sql`SELECT COUNT(*) AS n ${f}`),tx.$queryRaw<{id:string}[]>(Prisma.sql`SELECT s.id ${f} ${after} ORDER BY s.createdAt DESC,s.id DESC LIMIT ${limit+1}`)])
 return {total:Number(c[0].n),ids:rows.map(x=>x.id)}
}
export async function categoryFacets(tx:Tx,owner:string,kind:Shelf,term:string,limit:number,after:string|null){
 const f=from(owner,kind,term,null),pred=after?Prisma.sql`AND c.id>${after}`:Prisma.empty
 const [c,rs]=await Promise.all([tx.$queryRaw<{n:bigint}[]>(Prisma.sql`SELECT COUNT(DISTINCT c.id) AS n ${f} AND c.isActive=1`),tx.$queryRaw<{id:string;name:string;n:bigint}[]>(Prisma.sql`SELECT c.id,c.name,COUNT(*) AS n ${f} AND c.isActive=1 ${pred} GROUP BY c.id,c.name ORDER BY c.id ASC LIMIT ${limit+1}`)])
 return {total:Number(c[0].n),rows:rs.slice(0,limit).map(r=>({categoryId:r.id,name:r.name,savedCount:Number(r.n)})),more:rs.length>limit}
}
