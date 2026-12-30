import { Prisma } from '@prisma/client'

type Position={productId:string;variantId:string|null}
const prefix='sku1.'
function readCursor(after:string|undefined,supplier:string,query:string) {
  if(!after)return {legacy:null,position:null}
  if(!after.startsWith(prefix))return after.length<=255?{legacy:after,position:null}:null
  try {
    const parsed:unknown=JSON.parse(Buffer.from(after.slice(prefix.length),'base64url').toString())
    if(!Array.isArray(parsed)||parsed.length!==4||parsed[0]!==supplier||parsed[1]!==query||
      typeof parsed[2]!=='string'||!parsed[2]||parsed[2].length>255||
      !(parsed[3]===null||typeof parsed[3]==='string'&&parsed[3].length>0&&parsed[3].length<=255))return null
    return {legacy:null,position:{productId:parsed[2],variantId:parsed[3] as string|null}}
  }catch{return null}
}

/** Select concrete sellable base/variant identities, not a page of products
 * later expanded without a limit. The complete parent aggregate is loaded
 * separately for consistency checks; a narrow search never hides a mismatch. */
export async function warehouseSkuPage(tx:Prisma.TransactionClient,supplier:string,query:string,limit:number,after:string|undefined){
  const cursor=readCursor(after,supplier,query)
  if(!cursor)return null
  const {legacy,position}=cursor
  const rows=await tx.$queryRaw<Position[]>(Prisma.sql`
    SELECT p.id AS productId, v.id AS variantId
    FROM products p LEFT JOIN productVariants v ON v.productId=p.id
    WHERE p.supplierId=${supplier}
      ${legacy?Prisma.sql`AND p.id>${legacy}`:position?Prisma.sql`
        AND (p.id>${position.productId} OR (p.id=${position.productId} AND COALESCE(v.id,'')>${position.variantId??''}))`:Prisma.empty}
      ${query?Prisma.sql`AND (instr(lower(p.name),lower(${query}))>0 OR instr(lower(p.sku),lower(${query}))>0
        OR instr(lower(v.sku),lower(${query}))>0 OR instr(lower(v.variantName),lower(${query}))>0
        OR instr(lower(v.variantValue),lower(${query}))>0)`:Prisma.empty}
    ORDER BY p.id ASC,v.id ASC LIMIT ${limit+1}`)
  const page=rows.slice(0,limit),last=page[page.length-1]
  return {rows:page,nextCursor:rows.length>limit&&last?prefix+Buffer.from(JSON.stringify([supplier,query,last.productId,last.variantId])).toString('base64url'):null}
}
