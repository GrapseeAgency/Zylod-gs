import type { Prisma } from '@prisma/client'
import type { ProductPayload } from './product-contract'
import { normalizeReviewedPurchaseBasis } from './purchase-basis-precondition'
import { inventorySteps } from './inventory-quantity-grid'
import { parseRequestedSku, parseRfqOffer } from './rfq-offer'
import { parseBasketOffer } from './rfq-basket'

export class SellerProductEditError extends Error {
  constructor(message:string,readonly code:string='PRODUCT_EDIT_CONFLICT'){super(message)}
}
type Variant = {id:string;variantName:string;variantValue:string;sku:string|null;stockQuantity:number;priceOverride:number|null}
type Product = {id:string;unit:string;bundleSize:number|null;sku:string|null;stockQuantity:number;inventoryRevision:number;updatedAt:Date;variants:Variant[]}
type VariantInput = NonNullable<ProductPayload['variants']>[number]
const identity=(v:{variantName:string;variantValue:string;sku?:string|null})=>JSON.stringify([v.variantName,v.variantValue,v.sku?.trim()||null])
const exactStock=(v:number)=>inventorySteps(v)/100

// The RFQ scalar and snapshot identities are intentional historical evidence.
// A live unconverted negotiation cannot silently be retargeted by a catalog
// edit. Archived snapshots survive independently; never parse guessed terms.
async function hasLiveNegotiation(tx:Prisma.TransactionClient,productId:string,variantId?:string){
  const live={status:{in:['open','quoted','awarded']},convertedOrderId:null}
  const direct=await tx.rfqRequests.findFirst({where:{...live,productId,...(variantId?{requestedVariantId:variantId}:{})},select:{id:true}})
  if(direct)return true
  const matches=(s:{productId:string;variantId:string|null}|null)=>s?.productId===productId&&(!variantId||s.variantId===variantId)
  const items=await tx.rfqItems.findMany({where:{requestedSkuSnapshot:{contains:JSON.stringify(productId)},rfqRequest:live},select:{requestedSkuSnapshot:true}})
  if(items.some(i=>matches(parseRequestedSku(i.requestedSkuSnapshot))))return true
  const quotes=await tx.rfqQuotes.findMany({where:{status:{in:['pending','accepted']},rfqRequest:live,OR:[{offeredProductId:productId},{offerSnapshot:{contains:JSON.stringify(productId)}}]},select:{offeredProductId:true,offeredVariantId:true,offerSnapshot:true,offerMode:true}})
  return quotes.some(q=>(q.offeredProductId===productId&&(!variantId||q.offeredVariantId===variantId))||matches(parseRfqOffer(q.offerSnapshot))||(parseBasketOffer(q.offerSnapshot,q.offerMode)??[]).some(matches))
}

async function inUse(tx:Prisma.TransactionClient,productId:string,variantId?:string){
  const where={productId,...(variantId?{variantId}:{})}
  const counts=await Promise.all([
    tx.cartItems.count({where}),tx.orderItems.count({where}),tx.savedForLater.count({where}),
    tx.stockAlerts.count({where}),tx.warehouseSkuStocks.count({where}),
  ])
  return counts.some(Boolean)||hasLiveNegotiation(tx,productId,variantId)
}

export async function planSellerProductEdit(tx:Prisma.TransactionClient,current:Product,payload:ProductPayload){
  const version=payload.expectedInventoryRevision
  if((version!==undefined&&version!==current.inventoryRevision)||(payload.expectedUpdatedAt!==undefined&&new Date(payload.expectedUpdatedAt).getTime()!==current.updatedAt.getTime())){
    throw new SellerProductEditError('This listing or its stock changed since you opened it. Reload the listing and review the latest quantities before saving.','PRODUCT_EDIT_STALE')
  }
  const entries:Array<{previous:Variant|null;input:VariantInput;stockQuantity:number}>=[]
  const chosen=new Set<string>()
  for(const input of payload.variants??[]){
    let previous:Variant|null=null
    if(input.id){
      previous=current.variants.find(v=>v.id===input.id)??null
      if(!previous)throw new SellerProductEditError('A selected variant no longer belongs to this listing. Reload the listing before editing.','PRODUCT_VARIANT_CHANGED')
    }else{
      // The old payload did not carry IDs. Preserve only an unambiguous exact
      // existing identity, not a similar name, position, changed SKU or label.
      const matches=current.variants.filter(v=>identity(v)===identity(input))
      if(matches.length>1)throw new SellerProductEditError('More than one recorded variant matches this row. Reload using the variant editor to select exact identities.','PRODUCT_VARIANT_AMBIGUOUS')
      previous=matches[0]??null
    }
    if(previous&&chosen.has(previous.id))throw new SellerProductEditError('Each existing variant may be edited only once.','PRODUCT_VARIANT_DUPLICATE')
    if(previous)chosen.add(previous.id)
    entries.push({previous,input,stockQuantity:exactStock(input.stockQuantity)})
  }
  for(const entry of entries){
    if((!entry.previous||identity(entry.previous)!==identity(entry.input))&&entries.filter(e=>identity(e.input)===identity(entry.input)).length>1)throw new SellerProductEditError('New or renamed variants must have a distinct option and SKU identity.','PRODUCT_VARIANT_DUPLICATE')
  }
  const removed=current.variants.filter(v=>!chosen.has(v.id))
  // The warehouse epoch tracks actual purchasing-unit changes. A stored one
  // and an omitted/null pack both mean one base unit at checkout.
  const previousBasis=normalizeReviewedPurchaseBasis(current)
  const nextBasis=normalizeReviewedPurchaseBasis({unit:payload.unit,bundleSize:payload.bundleSize??null})
  const repacked=previousBasis.unit!==nextBasis.unit||previousBasis.bundleSize!==nextBasis.bundleSize
  const changedIdentity=entries.filter(e=>e.previous&&identity(e.previous)!==identity(e.input))
  const structureChanged=removed.length>0||entries.some(e=>!e.previous)||changedIdentity.length>0
  const steps=entries.length?entries.reduce((n,e)=>n+inventorySteps(e.stockQuantity),0):inventorySteps(payload.stockQuantity)
  if(!Number.isSafeInteger(steps))throw new SellerProductEditError('Variant stock total is outside the supported inventory range.')
  const total=steps/100
  const stockChanged=inventorySteps(current.stockQuantity)!==steps||entries.some(e=>e.previous&&inventorySteps(e.previous.stockQuantity)!==inventorySteps(e.stockQuantity))
  if(version===undefined&&(structureChanged||repacked||stockChanged)){
    throw new SellerProductEditError('This edit changes stock, packaging or variant identities. Reload with the current listing editor or use the inventory manager before making those changes.','PRODUCT_EDIT_REVISION_REQUIRED')
  }
  if(repacked&&(current.stockQuantity!==0||await inUse(tx,current.id))){
    throw new SellerProductEditError('This purchasable unit or bundle still has stock or recorded buyer/inventory activity. Use a separate listing for the repacked item.','PRODUCT_PACK_IN_USE')
  }
  // A base SKU cannot turn into variant SKUs when existing buyer or location
  // records still refer to that base purchase identity, or vice versa.
  if((current.variants.length===0)!==(entries.length===0)&&await inUse(tx,current.id)){
    throw new SellerProductEditError('This listing has recorded purchase, watch, negotiation or warehouse activity. Keep its purchase identities or create a separate listing.','PRODUCT_SKU_IN_USE')
  }
  for(const old of removed){
    if(old.stockQuantity!==0||await inUse(tx,current.id,old.id))throw new SellerProductEditError('A removed variant still has stock or recorded purchase, watch, negotiation or warehouse activity. Keep the original variant, reconcile its count, or create a separate listing.','PRODUCT_VARIANT_IN_USE')
  }
  for(const item of changedIdentity){
    if(await inUse(tx,current.id,item.previous!.id))throw new SellerProductEditError('This exact variant has recorded buyer, negotiation or warehouse activity. Keep its SKU and option identity and create a separate variant for a different item.','PRODUCT_VARIANT_IN_USE')
  }
  return {entries,removed,total,revisionChanged:stockChanged||structureChanged||repacked||current.sku!==(payload.sku||null)}
}

export async function applySellerVariantEdit(tx:Prisma.TransactionClient,productId:string,plan:Awaited<ReturnType<typeof planSellerProductEdit>>){
  for(const item of plan.entries){
    const data={variantName:item.input.variantName,variantValue:item.input.variantValue,sku:item.input.sku||null,stockQuantity:item.stockQuantity,priceOverride:item.input.priceOverride??null}
    if(item.previous)await tx.productVariants.update({where:{id:item.previous.id,productId},data})
    else await tx.productVariants.create({data:{...data,productId}})
  }
  if(plan.removed.length)await tx.productVariants.deleteMany({where:{productId,id:{in:plan.removed.map(v=>v.id)}}})
}
