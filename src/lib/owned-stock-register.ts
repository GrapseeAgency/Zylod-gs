import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {effectiveInventoryAlertThreshold,inventoryAlertState,LOW_STOCK_FALLBACK} from './inventory-alert-policy'
import {aggregateIsConsistent,productSelect,shapeSku} from './warehouse-stock-snapshot'
import {inventorySteps} from './inventory-quantity-grid'
import {isUsableReviewedPurchaseBasis} from './purchase-basis-precondition'

type Tx=Prisma.TransactionClient
export class StockIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export const stockHash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
export const stockId=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=255&&s===s.trim()
export const stockKey=(s:string|null):s is string=>!!s&&/^[\w-]{16,100}$/.test(s)
export async function stockOwner(tx:Tx,id:string){
 const p=await tx.supplierProfiles.findFirst({where:{userId:id,verificationStatus:'approved',user:{accountStatus:'active',userType:'supplier'}},select:{id:true,userId:true,companyName:true}})
 if(!p)throw new StockIssue(403,'APPROVED_SUPPLIER_REQUIRED')
 return p
}
type Scope={id:string,userId:string}
async function exact(tx:Tx,shop:Scope,productId:string,variantId:string|null){
 const p=await tx.products.findFirst({where:{id:productId,supplierId:shop.id},select:productSelect})
 if(!p)throw new StockIssue(404,'STOCK_ITEM_NOT_FOUND')
 if(!variantId&&p.variants.length)throw new StockIssue(409,'CHOOSE_EXACT_STOCK_OPTION')
 const v=variantId?p.variants.find(v=>v.id===variantId):null
 if(variantId&&!v)throw new StockIssue(404,'STOCK_ITEM_NOT_FOUND')
 return {p,v:v??null}
}
function stockFields(p:Awaited<ReturnType<typeof exact>>['p'],v:Awaited<ReturnType<typeof exact>>['v']){
 const raw=v?.stockQuantity??p.stockQuantity,consistent=aggregateIsConsistent(p)
 const threshold=effectiveInventoryAlertThreshold(p.stockAlertThreshold),thresholdValid=Number.isFinite(threshold)&&threshold>=0
 const valid=consistent&&thresholdValid&&isUsableReviewedPurchaseBasis({unit:p.unit,bundleSize:p.bundleSize})
 return {productId:p.id,variantId:v?.id??null,productName:p.name,productSku:p.sku,variantName:v?.variantName??null,variantValue:v?.variantValue??null,variantSku:v?.sku??null,unit:p.unit,bundleSize:p.bundleSize,
  listingActive:p.isActive,listingApproved:p.isApproved,catalogQuantity:valid?raw:null,productTotal:valid?p.stockQuantity:null,inventoryRevision:p.inventoryRevision,quantityBasis:valid?'marketplace_catalog':'unconfirmed',
  threshold:thresholdValid?threshold:null,thresholdSource:p.stockAlertThreshold===null?'platform_default':'seller_setting',alert:valid?(inventoryAlertState(raw,p.stockAlertThreshold)??'in_stock'):'unconfirmed',
  reservedQuantity:null,reservationSource:'not_recorded',physicalOnHand:null,locationReservationEnabled:false}
}
const filters=['all','public','unpublished','low','out']
const baseScope=(shop:Scope,q:string,state:string)=>Prisma.sql`FROM products p LEFT JOIN productVariants v ON v.productId=p.id WHERE p.supplierId=${shop.id}
 ${state==='public'?Prisma.sql`AND p.isActive=1 AND p.isApproved=1`:state==='unpublished'?Prisma.sql`AND (p.isActive=0 OR p.isApproved=0)`:Prisma.empty}
 ${['low','out'].includes(state)?Prisma.sql`AND trim(p.unit)<>'' AND (p.bundleSize IS NULL OR p.bundleSize>=1) AND p.stockQuantity>=0 AND ABS(p.stockQuantity*100-ROUND(p.stockQuantity*100))<0.0000001
 AND NOT EXISTS(SELECT 1 FROM productVariants vv WHERE vv.productId=p.id AND (vv.stockQuantity<0 OR ABS(vv.stockQuantity*100-ROUND(vv.stockQuantity*100))>=0.0000001))
 AND (v.id IS NULL OR ROUND(p.stockQuantity*100)=(SELECT SUM(ROUND(vv.stockQuantity*100)) FROM productVariants vv WHERE vv.productId=p.id))
 AND COALESCE(p.stockAlertThreshold,${LOW_STOCK_FALLBACK})>=0
 ${state==='low'?Prisma.sql`AND COALESCE(v.stockQuantity,p.stockQuantity)>0 AND COALESCE(v.stockQuantity,p.stockQuantity)<=COALESCE(p.stockAlertThreshold,${LOW_STOCK_FALLBACK})`:Prisma.sql`AND COALESCE(v.stockQuantity,p.stockQuantity)=0`}`:Prisma.empty}
 ${q?Prisma.sql`AND (instr(lower(p.name),lower(${q}))>0 OR instr(lower(p.sku),lower(${q}))>0 OR instr(lower(v.sku),lower(${q}))>0 OR instr(lower(v.variantValue),lower(${q}))>0)`:Prisma.empty}`
function position(raw:string|null,binding:string){
 if(!raw)return null
 try{if(raw.length>2000)throw Error();const [v,s,p,o]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(v!==1||s!==binding||!stockId(p)||(o!==null&&!stockId(o)))throw Error();return {p:String(p),o:o as string|null}}catch{throw new StockIssue(400,'STOCK_POSITION_MISMATCH')}
}
export async function ownedStock(owner:string,params:URLSearchParams){
 if([...params.keys()].some(k=>!['q','state','limit','after','productId','variantId'].includes(k)||params.getAll(k).length!==1))throw new StockIssue(400,'INVALID_STOCK_QUERY')
 const productId=params.get('productId'),variantId=params.get('variantId'),q=(params.get('q')??'').trim(),state=params.get('state')??'all',limit=Number(params.get('limit')??20)
 if((productId!==null&&(!stockId(productId)||params.size!==(variantId===null?1:2)))||(variantId!==null&&(!productId||!stockId(variantId)))||!filters.includes(state)||q.length>120||!Number.isSafeInteger(limit)||limit<1||limit>50)throw new StockIssue(400,'INVALID_STOCK_QUERY')
 return db.$transaction(async tx=>{
  const shop=await stockOwner(tx,owner)
  if(productId){
   const {p,v}=await exact(tx,shop,productId,variantId),warehouses=await tx.warehouseLocations.findMany({where:{supplierId:shop.id},orderBy:[{name:'asc'},{id:'asc'}],select:{id:true,name:true,isActive:true,locationRevision:true}})
   const projection=shapeSku(p,v,warehouses)
   return {ownerId:owner,supplierProfileId:shop.id,row:stockFields(p,v),warehouse:{status:projection.status,locations:projection.locations,currentUnallocatedQuantity:projection.currentUnallocatedQuantity,lastReconciledAt:projection.lastReconciledAt,reservationsEnabled:false}}
  }
  const binding=stockHash([shop.id,owner,q,state]),after=position(params.get('after'),binding),where=baseScope(shop,q,state)
  type Line={p:string,o:string|null}
  const hits=await tx.$queryRaw<Line[]>(Prisma.sql`SELECT p.id AS p,v.id AS o ${where} ${after?Prisma.sql`AND (p.id>${after.p} OR (p.id=${after.p} AND COALESCE(v.id,'')>${after.o??''}))`:Prisma.empty} ORDER BY p.id ASC,v.id ASC LIMIT ${limit+1}`)
  const [{n}]=await tx.$queryRaw<{n:bigint}[]>(Prisma.sql`SELECT COUNT(*) AS n ${where}`)
  const page=hits.slice(0,limit),last=page.at(-1),parents=await tx.products.findMany({where:{supplierId:shop.id,id:{in:[...new Set(page.map(h=>h.p))]}},select:productSelect})
  return {ownerId:owner,supplierProfileId:shop.id,state,q,totalMatching:Number(n),rows:page.map(h=>{const p=parents.find(p=>p.id===h.p)!;return stockFields(p,h.o?p.variants.find(v=>v.id===h.o)!:null)}),next:hits.length>limit&&last?Buffer.from(JSON.stringify([1,binding,last.p,last.o])).toString('base64url'):null}
 })
}
export function restockInput(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new StockIssue(400,'INVALID_RESTOCK')
 const b=raw as Record<string,unknown>,q=typeof b.quantity==='string'?b.quantity.trim().replace(/[০-৯]/g,x=>String(x.charCodeAt(0)-0x9e6)):''
 if(!stockId(b.productId)||!(b.variantId===null||stockId(b.variantId))||!/^\d{1,10}(?:\.\d{1,2}0*)?$/.test(q)||q.length>48||Number(q)<=0||Number(q)>1e9||typeof b.reason!=='string'||b.reason.trim().length<3||b.reason.trim().length>300)throw new StockIssue(400,'INVALID_RESTOCK')
 return {productId:b.productId,variantId:b.variantId,quantity:Number(q),reason:b.reason.trim()}
}
async function prepare(tx:Tx,owner:string,input:ReturnType<typeof restockInput>){
 const shop=await stockOwner(tx,owner),{p,v}=await exact(tx,shop,input.productId,input.variantId),row=stockFields(p,v)
 if(row.catalogQuantity===null||row.productTotal===null)throw new StockIssue(409,'STOCK_BASIS_UNCONFIRMED')
 const add=inventorySteps(input.quantity),next=(inventorySteps(row.catalogQuantity)+add)/100,productAfter=(inventorySteps(row.productTotal)+add)/100
 if(next>1e9||productAfter>1e9)throw new StockIssue(422,'STOCK_OUT_OF_RANGE')
 const review={ownerId:owner,supplierProfileId:shop.id,row,quantity:input.quantity,reason:input.reason,before:row.catalogQuantity,after:next,productBefore:row.productTotal,productAfter,warehouseAllocationChanged:false,orderCreated:false}
 return {...review,reviewRevision:stockHash(review)}
}
export const reviewRestock=(owner:string,raw:unknown)=>db.$transaction(tx=>prepare(tx,owner,restockInput(raw)))
export async function originalRestock(owner:string,key:string,tx:Pick<Tx,'supplierInventoryEditReceipts'>=db){
 const old=await tx.supplierInventoryEditReceipts.findUnique({where:{actorId_requestKey:{actorId:owner,requestKey:key}},select:{actorId:true,supplierId:true,responseJson:true}})
 if(!old)return null
 const r=JSON.parse(old.responseJson)?.data
 // Other inventory workflows may use the same namespace; they are not a
 // reviewed restock. Never substitute a count adjustment from another rail.
 if(r?.source!=='reviewed_seller_restock')throw new StockIssue(409,'OTHER_STOCK_OPERATION')
 if(r.ownerId!==owner||r.supplierProfileId!==old.supplierId||!stockId(r.productId)||typeof r.recordedAt!=='string'||new Date(r.recordedAt).toISOString()!==r.recordedAt)throw new StockIssue(503,'RESTOCK_ORIGINAL_UNAVAILABLE')
 return r
}
export async function fileRestock(owner:string,key:string,raw:unknown){
 const input=restockInput(raw),b=raw as Record<string,unknown>
 if(b.confirmRestock!==true||typeof b.reviewRevision!=='string')throw new StockIssue(428,'REVIEW_EXACT_RESTOCK')
 if(Object.keys(b).some(k=>!['productId','variantId','reason','quantity','confirmRestock','reviewRevision'].includes(k)))throw new StockIssue(400,'INVALID_RESTOCK')
 const result=await db.$transaction(async tx=>{
  if(await originalRestock(owner,key,tx))throw new StockIssue(409,'READ_RESTOCK_ORIGINAL')
  const v=await prepare(tx,owner,input)
  if(v.reviewRevision!==b.reviewRevision)throw new StockIssue(409,'RESTOCK_REVIEW_CHANGED')
  if(input.variantId){
   const mod=await tx.productVariants.updateMany({where:{id:input.variantId,productId:input.productId,stockQuantity:v.before},data:{stockQuantity:v.after}})
   if(mod.count!==1)throw new StockIssue(409,'RESTOCK_REVIEW_CHANGED')
  }
  const parent=await tx.products.updateMany({where:{id:input.productId,supplierId:v.supplierProfileId,inventoryRevision:v.row.inventoryRevision,stockQuantity:v.productBefore},data:{inventoryRevision:{increment:1},stockQuantity:v.productAfter}})
  if(parent.count!==1)throw new StockIssue(409,'RESTOCK_REVIEW_CHANGED')
  const recordedAt=new Date(),data={source:'reviewed_seller_restock',ownerId:owner,supplierProfileId:v.supplierProfileId,productId:input.productId,variantId:input.variantId,productName:v.row.productName,productSku:v.row.productSku,variantName:v.row.variantName,variantValue:v.row.variantValue,variantSku:v.row.variantSku,unit:v.row.unit,bundleSize:v.row.bundleSize,reason:input.reason,quantity:input.quantity,before:v.before,after:v.after,productBefore:v.productBefore,productAfter:v.productAfter,inventoryRevisionBefore:v.row.inventoryRevision,inventoryRevisionAfter:v.row.inventoryRevision+1,recordedAt:recordedAt.toISOString(),warehouseCountFiled:false,reservationCreated:false}
  await tx.supplierInventoryEditReceipts.create({data:{actorId:owner,supplierId:v.supplierProfileId,requestKey:key,requestHash:stockHash([v.reviewRevision,input]),responseJson:JSON.stringify({data}),createdAt:recordedAt}})
  await tx.auditLogs.create({data:{actorId:owner,action:'stock_restock_recorded',entityType:'products',entityId:input.productId,createdAt:recordedAt,metadata:JSON.stringify(data)}})
  return data
 }).catch(async e=>{if(await originalRestock(owner,key))throw new StockIssue(409,'READ_RESTOCK_ORIGINAL');throw e})
 return result
}
/** Exact option history; bulk historical events are projected one matched line at
 * a time. Never expose private neighboring adjustments from the same transaction. */
export async function stockHistory(owner:string,params:URLSearchParams){
 const productId=params.get('productId'),variantId=params.get('variantId'),limit=Number(params.get('limit')??20)
 if(!stockId(productId)||variantId!==null&&!stockId(variantId)||!Number.isSafeInteger(limit)||limit<1||limit>50||[...params.keys()].some(k=>!['productId','variantId','limit','after'].includes(k)||params.getAll(k).length!==1))throw new StockIssue(400,'INVALID_STOCK_HISTORY')
 return db.$transaction(async tx=>{
  const shop=await stockOwner(tx,owner);await exact(tx,shop,productId,variantId)
  const bind=stockHash(['history',owner,shop.id,productId,variantId]),raw=params.get('after')
  let boundary:Prisma.Sql=Prisma.empty
  if(raw){try{if(raw.length>2000)throw Error();const [v,b,ms,id,i]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(v!==1||b!==bind||!Number.isSafeInteger(ms)||!stockId(id)||!Number.isSafeInteger(i)||i<0)throw Error();boundary=Prisma.sql`WHERE (time<${ms} OR (time=${ms} AND (id<${id} OR (id=${id} AND seq<${i}))))`}catch{throw new StockIssue(400,'STOCK_POSITION_MISMATCH')}}
  const recordedTime=Prisma.sql`CASE WHEN typeof(a.createdAt) IN ('integer','real') THEN CAST(a.createdAt AS INTEGER)
    WHEN a.createdAt NOT GLOB '*[^0-9]*' AND length(a.createdAt)>0 THEN CAST(a.createdAt AS INTEGER)
    ELSE COALESCE(CAST(strftime('%s',a.createdAt) AS INTEGER)*1000+CAST(substr(strftime('%f',a.createdAt),4,3) AS INTEGER),-1) END`
  const rowsSQL=Prisma.sql`WITH events AS (
   SELECT a.id,${recordedTime} AS time,0 AS seq,a.actorId AS actor,'supplier' AS role,'reviewed_restock' AS source,
   json_extract(a.metadata,'$.before') AS before,json_extract(a.metadata,'$.after') AS after,json_extract(a.metadata,'$.reason') AS reason
   FROM auditLogs a WHERE a.action='stock_restock_recorded' AND a.entityType='products' AND a.entityId=${productId}
   AND json_valid(a.metadata) AND json_extract(a.metadata,'$.supplierProfileId')=${shop.id} AND json_extract(a.metadata,'$.variantId') IS ${variantId}
   UNION ALL
   SELECT a.id,${recordedTime},CAST(e.key AS INTEGER),a.actorId,json_extract(a.metadata,'$.actorType'),'recorded_inventory_change',
   json_extract(e.value,'$.before'),json_extract(e.value,'$.after'),NULL
   FROM auditLogs a JOIN json_each(CASE WHEN json_valid(a.metadata) THEN a.metadata ELSE '{}' END,'$.updates') e
   WHERE a.action='inventory_updated' AND a.entityType='products' AND e.type='object'
   AND (json_extract(a.metadata,'$.supplierId')=${shop.id} OR (json_extract(a.metadata,'$.actorType')='admin' AND json_extract(a.metadata,'$.supplierId') IS NULL))
   AND ${variantId?Prisma.sql`json_extract(e.value,'$.variantId')=${variantId}`:Prisma.sql`json_extract(e.value,'$.productId')=${productId} AND json_extract(e.value,'$.variantId') IS NULL`}
  )`
  const measure=(v:unknown)=>typeof v==='number'||typeof v==='bigint'?Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=Number.MAX_SAFE_INTEGER?Number(v):null:null
  type E={id:string,time:bigint|number,seq:bigint|number,actor:string|null,role:string|null,source:string,before:number|null,after:number|null,reason:string|null}
  const [{n}]=await tx.$queryRaw<{n:bigint}[]>(Prisma.sql`${rowsSQL} SELECT COUNT(*) AS n FROM events`)
  const hit=await tx.$queryRaw<E[]>(Prisma.sql`${rowsSQL} SELECT * FROM events ${boundary} ORDER BY time DESC,id DESC,seq DESC LIMIT ${limit+1}`),page=hit.slice(0,limit),last=page.at(-1)
  return {ownerId:owner,supplierProfileId:shop.id,productId,variantId,scope:'retained_adjustments_only',totalMatching:Number(n),rows:page.map(x=>({id:x.id,line:Number(x.seq),at:Number(x.time)===-1?null:new Date(Number(x.time)).toISOString(),actorId:x.actor===owner?owner:null,actorRole:x.role,source:x.source,before:measure(x.before),after:measure(x.after),reason:typeof x.reason==='string'?x.reason:null})),next:hit.length>limit&&last?Buffer.from(JSON.stringify([1,bind,Number(last.time),last.id,Number(last.seq)])).toString('base64url'):null}
 })
}
