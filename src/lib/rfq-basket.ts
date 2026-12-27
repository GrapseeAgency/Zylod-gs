import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { parseRequestedSku, rfqSku, sameRfqSku, offerSchema } from './rfq-offer'
import { RfqContractError } from './rfq-write'

const decimal = z.number().positive().refine(n => {
  const scaled = Math.round(n * 100)
  return Number.isSafeInteger(scaled) && scaled / 100 === n
}, 'Use a positive value with no more than two decimal places')
const id = z.string().min(1)
const unit = z.string().trim().min(1).max(100)
const requestedLine = z.object({productId:id, variantId:id.nullable().optional(), quantity:decimal, unit}).strict()
export const basketRequestSchema = z.object({
  title:z.string().trim().min(1).max(250), description:z.string().trim().min(1).max(10000),
  categorySlug:z.string().min(1).max(160).nullable().optional(), deliveryCity:z.string().max(160).nullable().optional(),
  deadline:z.string().datetime({offset:true}).nullable().optional(),
  basketLines:z.array(requestedLine).min(2).max(50),
}).strict()
export const basketPrices = z.array(z.object({requestItemId:id, pricePerUnit:decimal}).strict()).min(2).max(50)
const snapshotLines = z.array(offerSchema.extend({requestItemId:id}).strict()).min(2).max(50)
type SnapshotLine = z.infer<typeof snapshotLines>[number]
type Item = {id:string;requestedSkuSnapshot:string|null;quantity:number;unit:string}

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
export async function createBasket(tx:Prisma.TransactionClient,buyerId:string,input:z.infer<typeof basketRequestSchema>){
  const products=await loadProducts(tx,input.basketLines.map(l=>l.productId))
  const seen=new Set<string>(),suppliers=new Set<string>()
  const items=input.basketLines.map(line=>{
    const {sku}=catalogLine(products.find(p=>p.id===line.productId),line.variantId??null)
    if(sku.unit!==line.unit)throw new RfqContractError('Use the exact purchase unit shown on the listing. Bundles cannot be converted into pieces.',400)
    const key=JSON.stringify([sku.productId,sku.variantId])
    if(seen.has(key))throw new RfqContractError('Combine duplicate SKU quantities into one request line.',400)
    seen.add(key);suppliers.add(sku.supplierId)
    return {productName:sku.productName,quantity:line.quantity,unit:sku.unit,requestedSkuSnapshot:JSON.stringify(sku)}
  })
  if(suppliers.size!==1)throw new RfqContractError('A whole-basket award must use one supplier. Create a separate request for each supplier.',400)
  return tx.rfqRequests.create({data:{buyerId,title:input.title,description:input.description,requestMode:'basket',
    quantity:null,unit:'per-line',categorySlug:input.categorySlug,deliveryCity:input.deliveryCity,deadline:input.deadline?new Date(input.deadline):null,
    items:{create:items}},include:{items:true}})
}

/** Only dates/notes and each exact item's negotiated unit price can change.
 * Foreign, missing, duplicate and substituted lines never form an offer. */
export async function priceBasket(tx:Prisma.TransactionClient,items:Item[],supplierId:string,prices:z.infer<typeof basketPrices>){
  const byId=new Map(prices.map(p=>[p.requestItemId,p.pricePerUnit]))
  if(items.length<2||items.length>50||byId.size!==prices.length||items.length!==byId.size||items.some(i=>!byId.has(i.id)))throw new RfqContractError('A whole-basket quote must price every requested item exactly once.')
  const requested=items.map(i=>parseRequestedSku(i.requestedSkuSnapshot))
  if(requested.some(s=>!s||s.supplierId!==supplierId))throw new RfqContractError('Only the supplier who owns all requested SKUs can quote this basket.')
  const products=await loadProducts(tx,requested.map(s=>s!.productId))
  const seen=new Set<string>(),demand=new Map<string,number>()
  let totalCents=0
  const resolved=items.map((item,idx)=>{
    const wanted=requested[idx]!
    const {sku,product,variant}=catalogLine(products.find(p=>p.id===wanted.productId),wanted.variantId)
    const key=JSON.stringify([sku.productId,sku.variantId])
    if(seen.has(key)||!sameRfqSku(sku,wanted)||sku.supplierId!==supplierId||sku.unit!==item.unit)throw new RfqContractError('A requested SKU, owner or packaging changed. Make a new request for the current listing.')
    seen.add(key)
    const qty100=Math.round(item.quantity*100),pricePerUnit=byId.get(item.id)!,unitCents=Math.round(pricePerUnit*100)
    const product100=qty100*unitCents,lineCents=Math.round(product100/100)
    if(!decimal.safeParse(item.quantity).success||!decimal.safeParse(pricePerUnit).success||!Number.isSafeInteger(product100)||lineCents<=0||!Number.isSafeInteger(totalCents+lineCents))throw new RfqContractError('Each quoted line must have a positive representable total in BDT.',400)
    totalCents+=lineCents
    const totalQty=(demand.get(product.id)??0)+qty100
    demand.set(product.id,totalQty)
    if(totalQty>Math.round(product.stockQuantity*100)||(variant&&qty100>Math.round(variant.stockQuantity*100)))throw new RfqContractError('Insufficient stock for the requested basket. No lines were reserved.')
    const offer={requestItemId:item.id,...sku,quantity:item.quantity,pricePerUnit,totalPrice:lineCents/100}
    return {offer,product,variant}
  })
  return {resolved,totalPrice:totalCents/100}
}
export async function resolveAcceptedBasket(tx:Prisma.TransactionClient,rfq:{requestMode:string|null;items:Item[]},q:{offerMode:string|null;offerSnapshot:string|null;supplierId:string;pricePerUnit:number|null;totalPrice:number;offeredProductId:string|null;offeredVariantId:string|null}){
  const lines=parseBasketOffer(q.offerSnapshot,q.offerMode)
  if(rfq.requestMode!=='basket'||!lines||q.pricePerUnit!==null||q.offeredProductId||q.offeredVariantId)throw new RfqContractError('The exact quoted basket could not be verified.')
  const current=await priceBasket(tx,rfq.items,q.supplierId,lines.map(l=>({requestItemId:l.requestItemId,pricePerUnit:l.pricePerUnit})))
  const byId=new Map(lines.map(l=>[l.requestItemId,l]))
  if(q.totalPrice!==current.totalPrice||current.resolved.some(({offer})=>{
    const old=byId.get(offer.requestItemId)
    return !old||!sameRfqSku(old,offer)||old.quantity!==offer.quantity||old.pricePerUnit!==offer.pricePerUnit||old.totalPrice!==offer.totalPrice
  }))throw new RfqContractError('The exact negotiated basket or total changed. Request a revised quote.')
  return current
}
