import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import {isUsableReviewedPurchaseBasis} from '@/lib/purchase-basis-precondition'
import { catalogQuantityTerms } from '@/lib/catalog-quantity-terms'

const pageSize=25

type Params={sku:string;quantity:number|null;productId:string|null;variantId:string|null;supplierId:string|null;page:number}
type Row={
  productId:string;variantId:string|null;supplierId:string;supplierName:string;
  productName:string;slug:string;thumbnailUrl:string|null;productSku:string|null;variantSku:string|null;
  variantName:string|null;variantValue:string|null;matchedBy:'variant_sku'|'product_sku';
  baseUnit:string;bundleSize:number|null;currency:string;moq:number;maxOrderQty:number|null;
  stockQuantity:number;variantStock:number|null;priceOverride:number|null;
}
function option(r:Row){
  const bundleSize=r.bundleSize!=null&&r.bundleSize>1?r.bundleSize:null
  return {productId:r.productId,variantId:r.variantId,supplierId:r.supplierId,supplierName:r.supplierName,
    productName:r.productName,slug:r.slug,thumbnailUrl:r.thumbnailUrl,productSku:r.productSku,variantSku:r.variantSku,
    variantName:r.variantName,variantValue:r.variantValue,matchedBy:r.matchedBy,unit:bundleSize?'bundle':r.baseUnit,baseUnit:r.baseUnit,
    bundleSize,purchaseBasisKnown:isUsableReviewedPurchaseBasis({unit:r.baseUnit,bundleSize:r.bundleSize}),currency:r.currency,moq:r.moq,maxOrderQty:r.maxOrderQty,availableStock:Math.min(r.stockQuantity,r.variantStock??r.stockQuantity)}
}

/** Public catalog lookup, not another order or a stock reservation. One read
 * transaction keeps identity, pack, availability and price from different
 * catalog revisions from being combined into one purported current offer. */
export async function lookupQuickOrderSku(params:Params){
  const {sku,quantity,productId,variantId,supplierId,page}=params
  return db.$transaction(async tx=>{
    // This is an exact SKU comparison; %, _, punctuation and digits are
    // literal. SQLite NOCASE folds ASCII letters, not arbitrary Unicode. A
    // parent SKU matches all its offered variants; never invent a bare line.
    const rows=await tx.$queryRaw<Row[]>(Prisma.sql`
      SELECT p.id AS productId, v.id AS variantId, p.supplierId, s.companyName AS supplierName,
        p.name AS productName,p.slug,p.thumbnailUrl,p.sku AS productSku,v.sku AS variantSku,
        v.variantName,v.variantValue,
        CASE WHEN v.sku = ${sku} COLLATE NOCASE THEN 'variant_sku' ELSE 'product_sku' END AS matchedBy,
        p.unit AS baseUnit,p.bundleSize,p.currency,p.moq,p.maxOrderQty,p.stockQuantity,
        v.stockQuantity AS variantStock,v.priceOverride
      FROM products p JOIN supplierProfiles s ON s.id=p.supplierId
      LEFT JOIN productVariants v ON v.productId=p.id
      WHERE p.isActive=1 AND p.isApproved=1
        AND (p.sku = ${sku} COLLATE NOCASE OR v.sku = ${sku} COLLATE NOCASE)
        ${productId?Prisma.sql`AND p.id=${productId}`:Prisma.empty}
        ${variantId?Prisma.sql`AND v.id=${variantId}`:Prisma.empty}
        ${supplierId?Prisma.sql`AND p.supplierId=${supplierId}`:Prisma.empty}
      ORDER BY p.id, v.id LIMIT ${pageSize+1} OFFSET ${(page-1)*pageSize}`)
    if(!rows.length)return null
    const options=rows.slice(0,pageSize).map(option)
    const first=rows[0]
    const needsChoice=page!==1||rows.length!==1||(!variantId&&first.variantId!==null&&first.matchedBy==='product_sku')
    const common={querySku:sku,page,pageSize,hasMore:rows.length>pageSize,pricingBasis:'catalog_quantity_before_cart_merges_discounts_or_shipping' as const}
    if(needsChoice)return {...common,state:'choose' as const,options,line:null}
    const current=options[0],qty=quantity??current.moq
    if(!current.purchaseBasisKnown)return {...common,state:'resolved' as const,options:[],line:{...current,quantity:qty,unitPrice:null,priceSource:null,appliedTierId:null,lineTotal:null,issue:'unverified_purchase_basis'}}
    const terms=await catalogQuantityTerms(tx,current,qty,first.variantId?{id:first.variantId,productId:first.productId,priceOverride:first.priceOverride}:null)
    return {...common,state:'resolved' as const,options:[],line:{...current,...terms}}
  },{maxWait:5000,timeout:10000})
}
