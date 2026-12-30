import { Prisma } from '@prisma/client'
import { db } from './db'
import { watchBasis } from './price-watch-basis'

/** One real lowest nominal listing per exact purchase basis. Preserve the
 * same approved BDT title/description/brand contains search as before. There
 * is no implied conversion between base units or pack sizes, and MOQ, tiers,
 * variants and freight are not priced by this read projection. */
export async function searchWatchListingBases(query:string) {
  const pattern='%'+query+'%'
  const rows=query?await db.$queryRaw<Array<{id:string;name:string;unit:string;bundleSize:number|null;moq:number;basePrice:number;n:bigint}>>(Prisma.sql`
    WITH candidates AS (
      SELECT id,name,unit,bundleSize,moq,basePrice,
        CASE WHEN trim(unit)<>'' AND (bundleSize IS NULL OR bundleSize>=1) THEN unit END AS base,
        CASE WHEN trim(unit)<>'' AND bundleSize>1 THEN bundleSize END AS pack
      FROM products WHERE isActive=1 AND isApproved=1 AND currency='BDT'
        AND (name LIKE ${pattern} OR description LIKE ${pattern} OR brand LIKE ${pattern})
    ), ranked AS (
      SELECT *,COUNT(*) OVER(PARTITION BY base,pack) AS n,
        ROW_NUMBER() OVER(PARTITION BY base,pack ORDER BY basePrice ASC,id ASC) AS rankInBasis
      FROM candidates
    )
    SELECT id,name,unit,bundleSize,moq,basePrice,n FROM ranked WHERE rankInBasis=1
      ORDER BY basePrice ASC,id ASC`):[]
  const list=rows.map(row=>{
    const basis=watchBasis(row)
    return {basis,matchCount:Number(row.n),lowestListingPriceBDT:row.basePrice,
      bestListing:{id:row.id,name:row.name,unit:basis?.unit??null,baseUnit:basis?.baseUnit??null,bundleSize:basis?.bundleSize??null,moq:row.moq}}
  })
  const first=list[0],known=list.filter(g=>g.basis!==null),unknownCount=list.reduce((n,g)=>n+(g.basis===null?g.matchCount:0),0)
  return {currentBestPrice:first?.lowestListingPriceBDT??null,bestListing:first?.bestListing??null,
    matchCount:list.reduce((n,g)=>n+g.matchCount,0),
    comparisonScope:'nominal_listing_price' as const,
    basisCoverage:!list.length?'no_matches':!known.length?'unknown_basis_only':known.length===1&&!unknownCount?'one_basis':'mixed_or_unknown',
    basisGroups:known,unknownBasisMatchCount:unknownCount}
}
