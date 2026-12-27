import { Prisma } from '@prisma/client'

/** Candidate discovery, not a promise of stock or a submitted bid. Filter
 * seller scope and the quoting window before counting and paginating. Old
 * catalog basket targets are persisted in SKU snapshots, not free text. */
export async function rfqOpportunityPage(tx:Prisma.TransactionClient,supplierId:string,search:string,limit:number,skip:number,now:Date){
  const rows=await tx.$queryRaw<{total:bigint;ids:string}[]>(Prisma.sql`
    WITH candidates AS (
      SELECT r.id,r.createdAt,r.requestMode,r.productId,
        CASE WHEN json_valid(r.requestedSkuSnapshot) THEN r.requestedSkuSnapshot ELSE '{}' END AS sku,
        r.requestedSkuSnapshot IS NOT NULL AS hasSku
      FROM rfqRequests r
      WHERE r.status IN ('open','quoted') AND (r.deadline IS NULL OR r.deadline >= ${now})
        ${search?Prisma.sql`AND instr(lower(r.title),lower(${search}))>0`:Prisma.empty}
        AND NOT EXISTS (SELECT 1 FROM rfqQuotes q WHERE q.rfqId=r.id AND q.supplierId=${supplierId}
                        GROUP BY q.rfqId HAVING count(*)>1 OR min(q.status)<>'pending')
    ), eligible AS (
      SELECT c.id,c.createdAt FROM candidates c WHERE
        (c.hasSku=0 OR (json_type(c.sku,'$.productId')='text' AND json_extract(c.sku,'$.supplierId')=${supplierId}))
        AND ((c.productId IS NULL AND c.hasSku=0) OR EXISTS (
          SELECT 1 FROM products p WHERE p.id=coalesce(c.productId,json_extract(c.sku,'$.productId'))
            AND p.supplierId=${supplierId} AND p.isActive=1 AND p.isApproved=1))
        AND (coalesce(c.requestMode,'')<>'basket' OR (
          (SELECT count(*) FROM rfqItems n WHERE n.rfqId=c.id) BETWEEN 2 AND 50
          AND NOT EXISTS (
            SELECT 1 FROM rfqItems i WHERE i.rfqId=c.id AND NOT EXISTS (
              SELECT 1 FROM products p
              WHERE p.id=json_extract(CASE WHEN json_valid(i.requestedSkuSnapshot) THEN i.requestedSkuSnapshot ELSE '{}' END,'$.productId')
                AND p.supplierId=${supplierId} AND p.isActive=1 AND p.isApproved=1
                AND json_extract(CASE WHEN json_valid(i.requestedSkuSnapshot) THEN i.requestedSkuSnapshot ELSE '{}' END,'$.supplierId')=p.supplierId
            ))))
    ), page AS (
      SELECT id FROM eligible ORDER BY createdAt DESC,id DESC LIMIT ${limit} OFFSET ${skip}
    )
    SELECT (SELECT count(*) FROM eligible) AS total,(SELECT json_group_array(id) FROM page) AS ids`)
  return {total:Number(rows[0].total),ids:JSON.parse(rows[0].ids) as string[]}
}
