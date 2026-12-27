import { stockBalance } from './rfq-stock'
import type { Prisma } from '@prisma/client'
import { legacyLinkedOffer, matchesRequestedSku, orderableRequestQuantity, parseRequestedSku, parseRfqOffer, rfqSku, sameRfqSku } from './rfq-offer'
import { RfqContractError } from './rfq-write'
import { roundQty } from './product-contract'

type QuoteRow = {supplierId:string;pricePerUnit:number|null;totalPrice:number;offeredProductId:string|null;offeredVariantId:string|null;offerSnapshot:string|null;offerMode:string|null}
type RequestRow = {productId:string|null;requestedVariantId:string|null;requestedSkuSnapshot:string|null;quantity:number|null;unit:string;items:{quantity:number;unit:string}[]}

/** Read the accepted/reviewed identity inside the request transaction. Never
 * relink a quote to a client-chosen or newly substituted listing. */
export async function resolveLiveRfqOffer(tx:Prisma.TransactionClient,rfq:RequestRow,quote:QuoteRow){
  if(quote.offerMode==='inquiry')throw new RfqContractError('This accepted quote is inquiry only — the supplier did not offer an orderable marketplace SKU.')
  const explicit=parseRfqOffer(quote.offerSnapshot)
  const hasExplicit=!!(quote.offerMode==='sku'||quote.offerSnapshot||quote.offeredProductId||quote.offeredVariantId)
  if(hasExplicit&&(!explicit||explicit.productId!==quote.offeredProductId||explicit.variantId!==quote.offeredVariantId||explicit.supplierId!==quote.supplierId||explicit.pricePerUnit!==quote.pricePerUnit||explicit.totalPrice!==roundQty(quote.totalPrice)||explicit.totalPrice!==roundQty(explicit.pricePerUnit*explicit.quantity)))throw new RfqContractError('The offered SKU or quote terms could not be verified. Request a revised quote.')
  const productId=explicit?.productId ?? rfq.productId
  if(!productId)throw new RfqContractError('This accepted quote is inquiry only — it has no explicit orderable marketplace SKU.')
  const product=await tx.products.findUnique({where:{id:productId},include:{variants:true}})
  if(!product||!product.isActive||!product.isApproved||product.supplierId!==quote.supplierId)throw new RfqContractError('The exact quoted listing is no longer a live approved listing of the accepted supplier. Request a revised quote.')
  const offer=explicit ?? legacyLinkedOffer(rfq,quote,product)
  if(!offer)throw new RfqContractError('This accepted quote is inquiry only — it does not include an agreed specific orderable SKU/variant and purchase unit.')
  const quantity=orderableRequestQuantity({...rfq,quantity:rfq.quantity??(!explicit&&!rfq.requestedSkuSnapshot&&rfq.items.length===1?rfq.items[0].quantity:null)})
  if(quantity===null||quantity!==offer.quantity||offer.unit!==rfq.unit||roundQty(quote.totalPrice)!==offer.totalPrice)throw new RfqContractError('The quoted quantity, unit or total no longer matches the request. Request a revised quote.')
  const variant=offer.variantId?product.variants.find(v=>v.id===offer.variantId):null
  if((offer.variantId&&!variant)||(!offer.variantId&&product.variants.length))throw new RfqContractError('The exact quoted stock variant is no longer available. Request a revised quote.')
  const live=rfqSku(product,variant)
  if(!live||!sameRfqSku(offer,live))throw new RfqContractError('The quoted product, variant or packaging changed. Request a revised quote.')
  const requested=parseRequestedSku(rfq.requestedSkuSnapshot)
  if((rfq.productId&&rfq.productId!==product.id)||(rfq.requestedVariantId&&rfq.requestedVariantId!==offer.variantId)||(rfq.requestedSkuSnapshot&&(!requested||!matchesRequestedSku(requested,offer))))throw new RfqContractError('The offered SKU no longer matches the buyer’s request. Request a revised quote.')
  const available=Math.min(stockBalance(product.stockQuantity),stockBalance(variant?.stockQuantity??product.stockQuantity))
  if(offer.quantity>available)throw new RfqContractError('Insufficient stock of the exact quoted SKU.',409,available)
  return {offer,product,variant:variant??null}
}
