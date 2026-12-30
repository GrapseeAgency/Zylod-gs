import {parseReviewedSampleItem} from './sample-request-terms'
export type BulkCartResult = {productId:string;variantId:string|null;status:'added'|'merged'|'rejected';quantity:number;reason?:string;reviewChanged?:boolean;previousQuantity?:number;quoteAtAdd?:{unitPrice:number;lineTotal:number;unit:string;bundleSize:number|null}}
type Requested = {productId:string;variantId:string|null;quantity?:number}
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==='object'?x as Record<string,unknown>:null

/** The per-input receipt is top level; data contains the *whole cart*. A
 * missing, duplicate or reordered outcome must never invite a blind retry. */
export function readBulkWishlistReceipt(payload:unknown,request:Requested[],requireFiling=false) {
  const o=record(payload),cart=record(o?.data)
  const header=record(o?.filingReceipt),isReplay=o?.replayed===true&&o.data===null&&o.cartProjection==='not_read_on_replay'
  if(requireFiling&&(!header||typeof header.id!=='string'||!header.id||typeof header.cartId!=='string'||!header.cartId||typeof header.createdAt!=='string'||!Number.isFinite(Date.parse(header.createdAt))||
    (o?.replayed!==false&&!isReplay)))return null
  if(o?.success!==true||(!cart&&!(requireFiling&&isReplay))||!Array.isArray(o.results)||o.results.length!==request.length)return null
  const results:BulkCartResult[]=[]
  for(let i=0;i<request.length;i++){
    const x=record(o.results[i])
    if(!x||x.productId!==request[i].productId||x.variantId!==request[i].variantId||
      (x.status!=='added'&&x.status!=='merged'&&x.status!=='rejected')||typeof x.quantity!=='number'||!Number.isFinite(x.quantity))return null
    const asked=request[i].quantity,previous=x.previousQuantity
    if(requireFiling&&typeof asked==='number'){
      if(x.status==='merged'){
        if(typeof previous!=='number'||!Number.isFinite(previous)||previous<0||Math.round(previous*100)+Math.round(asked*100)!==Math.round(x.quantity*100))return null
      }else if(x.quantity!==asked)return null
    }
    const rawQuote=record(x.cartQuoteAtAdd),sku=rawQuote?parseReviewedSampleItem(rawQuote.item):null
    const quoteAtAdd=x.status!=='rejected'&&rawQuote&&sku&&sku.productId===x.productId&&sku.variantId===x.variantId&&rawQuote.currency==='BDT'&&
      typeof rawQuote.unitPrice==='number'&&Number.isFinite(rawQuote.unitPrice)&&rawQuote.unitPrice>=0&&typeof rawQuote.lineTotal==='number'&&Number.isFinite(rawQuote.lineTotal)&&rawQuote.lineTotal>=0?
      {unitPrice:rawQuote.unitPrice,lineTotal:rawQuote.lineTotal,unit:sku.baseUnit,bundleSize:sku.bundleSize}:null
    results.push({...(quoteAtAdd?{quoteAtAdd}:{}),...(typeof previous==='number'&&x.status==='merged'?{previousQuantity:previous}:{}),productId:request[i].productId,variantId:request[i].variantId,status:x.status,quantity:x.quantity,...(x.status==='rejected'&&record(x.details)?.code==='cart_review_changed'?{reviewChanged:true}:{}),...(typeof x.reason==='string'?{reason:x.reason}:{})})
  }
  const priced=Array.isArray(cart?.suppliers)&&cart.suppliers.every(group=>{
    const g=record(group)
    return Array.isArray(g?.items)&&g.items.every(item=>{const x=record(item);return !!x&&x.pricingIssue==null&&typeof x.totalPrice==='number'&&Number.isFinite(x.totalPrice)})
  })
  return {results,total:priced&&typeof cart?.totalAmount==='number'&&Number.isFinite(cart.totalAmount)?cart.totalAmount:null}
}
