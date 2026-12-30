import type {newRfqFilingRecord} from './rfq-filing-receipt'
import { stockSteps } from './rfq-stock'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { parseRequestedSku, rfqSku, sameRfqSku, offerSchema } from './rfq-offer'
import {parseRfqReview,assertRfqReview,RfqReviewedItemChanged} from './rfq-reviewed-item'
import {sameSampleItem,sampleItem} from './sample-request-terms'
import { RfqContractError } from './rfq-write'

const decimal = z.number().positive().refine(n => {
  const scaled = Math.round(n * 100)
  return Number.isSafeInteger(scaled) && scaled / 100 === n
}, 'Use a positive value with no more than two decimal places')
const id = z.string().min(1)
const unit = z.string().trim().min(1).max(100)
const requestedLine = z.object({productId:id, variantId:id.nullable().optional(), quantity:decimal, unit,expectedItem:z.unknown().optional()}).strict()
export const basketRequestSchema = z.object({
  title:z.string().trim().min(1).max(250), description:z.string().trim().min(1).max(10000),
  categorySlug:z.string().min(1).max(160).nullable().optional(), deliveryCity:z.string().max(160).nullable().optional(),
  deadline:z.string().datetime({offset:true}).nullable().optional(),
  basketLines:z.array(requestedLine).min(2).max(50),
}).strict()
const sourcingLine=z.object({
  productName:z.string().trim().min(1).max(250),specifications:z.string().trim().min(1).max(2000),
  quantity:decimal,unit,baseUnit:unit.nullable().optional(),bundleSize:decimal.nullable().optional(),
}).strict().superRefine((l,ctx)=>{
  const valid=l.unit==='bundle' ? !!l.baseUnit&&l.baseUnit!=='bundle'&&l.bundleSize!=null&&l.bundleSize>1
    : l.bundleSize==null&&(l.baseUnit==null||l.baseUnit===l.unit)
  if(!valid)ctx.addIssue({code:'custom',message:'Specify the exact bundle size and base unit for a bundle, or the plain purchasing unit without a pack size.'})
})
export const sourcingRequestSchema=basketRequestSchema.omit({basketLines:true}).extend({sourcingLines:z.array(sourcingLine).min(2).max(50)}).strict()
export const isBasketMode=(mode:string|null)=>mode==='basket'||mode==='sourcing-basket'
export const basketPrices = z.array(z.object({requestItemId:id,pricePerUnit:decimal,offeredProductId:id.optional(),offeredVariantId:id.nullable().optional(),expectedItem:z.unknown().optional()}).strict()).min(2).max(50)
const snapshotLines = z.array(offerSchema.extend({requestItemId:id}).strict()).min(2).max(50)
type SnapshotLine = z.infer<typeof snapshotLines>[number]
type Item = {id:string;requestedSkuSnapshot:string|null;quantity:number;unit:string;requestedBaseUnit:string|null;requestedBundleSize:number|null}

export function parseBasketOffer(raw:string|null,mode:string|null): SnapshotLine[]|null {
  if(!raw || mode!=='basket')return null
  try{const result=snapshotLines.safeParse(JSON.parse(raw));return result.success?result.data:null}catch{return null}
}
export function basketItemView<T extends {requestedSkuSnapshot:string|null}>(item:T){
  const {requestedSkuSnapshot,...rest}=item
  return {...rest,requestedSku:parseRequestedSku(requestedSkuSnapshot)}
}

async function loadProducts(tx:Prisma.TransactionClient,productIds:string[]){
  return tx.products.findMany({where:{id:{in:[...new Set(productIds)]},isActive:true,isApproved:true},include:{variants:true}})
}
type LiveProduct=Awaited<ReturnType<typeof loadProducts>>[number]
function catalogLine(product:LiveProduct|undefined,variantId:string|null){
  if(!product)throw new RfqContractError('Each basket item needs a live approved marketplace listing.')
  const variant=variantId?product.variants.find(v=>v.id===variantId):null
  if((variantId && !variant)||(!variantId && product.variants.length))throw new RfqContractError('Choose the exact catalog variant for every basket item.')
  const sku=rfqSku(product,variant)
  if(!sku)throw new RfqContractError('The catalog purchase unit is not available.')
  return {sku,product,variant:variant??null}
}
export async function createBasket(tx:Prisma.TransactionClient,buyerId:string,input:z.infer<typeof basketRequestSchema>,filing:ReturnType<typeof newRfqFilingRecord>={},rawPacks:unknown[]=[]){
  const products=await loadProducts(tx,input.basketLines.map(l=>l.productId))
  const seen=new Set<string>(),suppliers=new Set<string>()
  const items=input.basketLines.map((line,index)=>{
    const review=parseRfqReview(line.expectedItem,rawPacks[index])
    const product=products.find(p=>p.id===line.productId)
    if(review&&(!product||(line.variantId&&!product.variants.some(v=>v.id===line.variantId))||(!line.variantId&&product.variants.length)))throw new RfqReviewedItemChanged()
    if(review&&product)assertRfqReview(review,rfqSku(product,product.variants.find(v=>v.id===line.variantId)),product.variants.length>0)
    const {sku}=catalogLine(product,line.variantId??null)
    if(sku.unit!==line.unit)throw new RfqContractError('Use the exact purchase unit shown on the listing. Bundles cannot be converted into pieces.',400)
    const key=JSON.stringify([sku.productId,sku.variantId])
    if(seen.has(key))throw new RfqContractError('Combine duplicate SKU quantities into one request line.',400)
    seen.add(key);suppliers.add(sku.supplierId)
    return {productName:sku.productName,quantity:line.quantity,unit:sku.unit,requestedSkuSnapshot:JSON.stringify(sku)}
  })
  if(suppliers.size!==1)throw new RfqContractError('A whole-basket award must use one supplier. Create a separate request for each supplier.',400)
  return tx.rfqRequests.create({data:{buyerId,...filing,title:input.title,description:input.description,requestMode:'basket',
    quantity:null,unit:'per-line',categorySlug:input.categorySlug,deliveryCity:input.deliveryCity,deadline:input.deadline?new Date(input.deadline):null,
    items:{create:items}},include:{items:true}})
}

export async function createSourcingBasket(tx:Prisma.TransactionClient,buyerId:string,input:z.infer<typeof sourcingRequestSchema>,filing:ReturnType<typeof newRfqFilingRecord>={}){
  const seen=new Set<string>()
  const items=input.sourcingLines.map(l=>{
    const baseUnit=l.baseUnit??l.unit,bundleSize=l.bundleSize??null
    const key=JSON.stringify([l.productName.toLowerCase(),l.specifications.toLowerCase(),l.unit,baseUnit,bundleSize])
    if(seen.has(key))throw new RfqContractError('Combine duplicate sourcing requirements into one requested quantity.',400)
    seen.add(key)
    return {productName:l.productName,specifications:l.specifications,quantity:l.quantity,unit:l.unit,
      requestedBaseUnit:baseUnit,requestedBundleSize:bundleSize}
  })
  return tx.rfqRequests.create({data:{buyerId,...filing,title:input.title,description:input.description,requestMode:'sourcing-basket',
    quantity:null,unit:'per-line',categorySlug:input.categorySlug,deliveryCity:input.deliveryCity,deadline:input.deadline?new Date(input.deadline):null,
    items:{create:items}},include:{items:true}})
}

/** Only dates/notes and each exact item's negotiated unit price can change.
 * Foreign, missing, duplicate and substituted lines never form an offer. */
export async function priceBasket(tx:Prisma.TransactionClient,items:Item[],supplierId:string,prices:z.infer<typeof basketPrices>,mode:string|null,rawReviewPacks:unknown[]=[]){
  const rawById=new Map(prices.map((p,i)=>[p.requestItemId,rawReviewPacks[i]]))
  const byId=new Map(prices.map(p=>[p.requestItemId,p]))
  if(items.length<2||items.length>50||byId.size!==prices.length||items.length!==byId.size||items.some(i=>!byId.has(i.id)))throw new RfqContractError('A whole-basket quote must price every requested item exactly once.')
  const requested=items.map(i=>parseRequestedSku(i.requestedSkuSnapshot))
  const sourcing=mode==='sourcing-basket'
  if(!isBasketMode(mode))throw new RfqContractError('This RFQ does not have an explicit basket contract.')
  if(sourcing ? prices.some(p=>!p.offeredProductId) : prices.some(p=>p.offeredProductId!==undefined||p.offeredVariantId!==undefined))throw new RfqContractError(sourcing?'Select your exact catalog listing and variant for every sourcing line.':'A catalog basket is already bound to the exact buyer-selected product and variant.',400)
  if(!sourcing&&requested.some(s=>!s||s.supplierId!==supplierId))throw new RfqContractError('Only the supplier who owns all requested SKUs can quote this basket.')
  const products=await loadProducts(tx,sourcing?prices.map(p=>p.offeredProductId!):requested.map(s=>s!.productId))
  const seen=new Set<string>(),demand=new Map<string,number>()
  let totalCents=0
  const resolved=items.map((item,idx)=>{
    const wanted=requested[idx],input=byId.get(item.id)!
    const review=parseRfqReview(input.expectedItem,rawById.get(item.id))
    if(review&&(!sourcing||review.supplierId!==supplierId||review.productId!==input.offeredProductId||review.variantId!==(input.offeredVariantId??null)))throw new RfqContractError('Review the exact offered listing and option on each sourcing line.',400)
    const live=products.find(p=>p.id===(sourcing?input.offeredProductId:wanted!.productId)),variantId=sourcing?(input.offeredVariantId??null):wanted!.variantId
    if(review){
      const selected=live&&variantId?live.variants.find(v=>v.id===variantId):null
      const current=live&&(!variantId||selected)&&(!live.variants.length||selected)?rfqSku(live,selected):null
      if(!live||!current||!sameSampleItem(review,sampleItem(current,live.variants.length>0)))throw new RfqContractError('One or more offered SKUs or options changed. Review current selections before sending the whole basket.',409,undefined,'supplier_offer_item_changed')
    }
    const {sku,product,variant}=catalogLine(live,variantId)
    const key=JSON.stringify([sku.productId,sku.variantId])
    if(seen.has(key))throw new RfqContractError('Each distinct request line needs a different explicit catalog SKU or variant.')
    if(sku.supplierId!==supplierId)throw new RfqContractError('Only the owner of every offered listing can quote it.')
    if(sourcing){
      if(item.requestedSkuSnapshot||sku.unit!==item.unit||sku.baseUnit!==item.requestedBaseUnit||sku.bundleSize!==item.requestedBundleSize)throw new RfqContractError('The offered purchase unit and packaging must match this request line exactly.')
    }else if(!sameRfqSku(sku,wanted!)||sku.unit!==item.unit)throw new RfqContractError('A requested SKU, owner or packaging changed. Make a new request for the current listing.')
    seen.add(key)
    const qty100=Math.round(item.quantity*100),pricePerUnit=input.pricePerUnit,unitCents=Math.round(pricePerUnit*100)
    const product100=qty100*unitCents,lineCents=Math.round(product100/100)
    if(!decimal.safeParse(item.quantity).success||!decimal.safeParse(pricePerUnit).success||!Number.isSafeInteger(product100)||lineCents<=0||!Number.isSafeInteger(totalCents+lineCents))throw new RfqContractError('Each quoted line must have a positive representable total in BDT.',400)
    totalCents+=lineCents
    const totalQty=(demand.get(product.id)??0)+qty100
    demand.set(product.id,totalQty)
    if(totalQty>stockSteps(product.stockQuantity)||(variant&&qty100>stockSteps(variant.stockQuantity)))throw new RfqContractError('Insufficient stock for the requested basket. No lines were reserved.')
    const offer={requestItemId:item.id,...sku,quantity:item.quantity,pricePerUnit,totalPrice:lineCents/100}
    return {offer,product,variant}
  })
  return {resolved,totalPrice:totalCents/100}
}
export async function resolveAcceptedBasket(tx:Prisma.TransactionClient,rfq:{requestMode:string|null;items:Item[]},q:{offerMode:string|null;offerSnapshot:string|null;supplierId:string;pricePerUnit:number|null;totalPrice:number;offeredProductId:string|null;offeredVariantId:string|null}){
  const lines=parseBasketOffer(q.offerSnapshot,q.offerMode)
  if(!isBasketMode(rfq.requestMode)||!lines||q.pricePerUnit!==null||q.offeredProductId||q.offeredVariantId)throw new RfqContractError('The exact quoted basket could not be verified.')
  const current=await priceBasket(tx,rfq.items,q.supplierId,lines.map(l=>({requestItemId:l.requestItemId,pricePerUnit:l.pricePerUnit,
    ...(rfq.requestMode==='sourcing-basket'?{offeredProductId:l.productId,offeredVariantId:l.variantId}:{})})),rfq.requestMode)
  const byId=new Map(lines.map(l=>[l.requestItemId,l]))
  if(q.totalPrice!==current.totalPrice||current.resolved.some(({offer})=>{
    const old=byId.get(offer.requestItemId)
    return !old||!sameRfqSku(old,offer)||old.quantity!==offer.quantity||old.pricePerUnit!==offer.pricePerUnit||old.totalPrice!==offer.totalPrice
  }))throw new RfqContractError('The exact negotiated basket or total changed. Request a revised quote.')
  return current
}
