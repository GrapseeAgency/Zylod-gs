export type BulkCartResult = {productId:string;variantId:string|null;status:'added'|'merged'|'rejected';quantity:number;reason?:string;reviewChanged?:boolean}
type Requested = {productId:string;variantId:string|null}
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==='object'?x as Record<string,unknown>:null

/** The per-input receipt is top level; data contains the *whole cart*. A
 * missing, duplicate or reordered outcome must never invite a blind retry. */
export function readBulkWishlistReceipt(payload:unknown,request:Requested[]) {
  const o=record(payload),cart=record(o?.data)
  if(o?.success!==true||!cart||!Array.isArray(o.results)||o.results.length!==request.length)return null
  const results:BulkCartResult[]=[]
  for(let i=0;i<request.length;i++){
    const x=record(o.results[i])
    if(!x||x.productId!==request[i].productId||x.variantId!==request[i].variantId||
      (x.status!=='added'&&x.status!=='merged'&&x.status!=='rejected')||typeof x.quantity!=='number'||!Number.isFinite(x.quantity))return null
    results.push({productId:request[i].productId,variantId:request[i].variantId,status:x.status,quantity:x.quantity,...(x.status==='rejected'&&record(x.details)?.code==='cart_review_changed'?{reviewChanged:true}:{}),...(typeof x.reason==='string'?{reason:x.reason}:{})})
  }
  const priced=Array.isArray(cart.suppliers)&&cart.suppliers.every(group=>{
    const g=record(group)
    return Array.isArray(g?.items)&&g.items.every(item=>{const x=record(item);return !!x&&x.pricingIssue==null&&typeof x.totalPrice==='number'&&Number.isFinite(x.totalPrice)})
  })
  return {results,total:priced&&typeof cart.totalAmount==='number'&&Number.isFinite(cart.totalAmount)?cart.totalAmount:null}
}
