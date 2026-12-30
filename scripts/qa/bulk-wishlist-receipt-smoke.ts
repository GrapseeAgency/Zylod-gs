import assert from 'node:assert/strict'
import {readBulkWishlistReceipt} from '../../src/lib/bulk-wishlist-receipt'
const req=[{productId:'p',variantId:null},{productId:'v',variantId:'red'}]
const results=[{...req[0],status:'merged',quantity:4},{...req[1],status:'rejected',quantity:2.25,reason:'insufficient stock'}]
const data={totalAmount:149,suppliers:[{items:[{totalPrice:149,pricingIssue:null}]}]}
assert.deepEqual(readBulkWishlistReceipt({success:true,data,results},req),{results,total:149})
for(const r of [undefined,[],[results[0],results[0]],[results[1],results[0]],[results[0],{...results[1],variantId:'blue'}]]){
  assert.equal(readBulkWishlistReceipt({success:true,data:{...data,results},results:r},req),null)
}
assert.equal(readBulkWishlistReceipt({success:true,data:{...data,suppliers:[{items:[{totalPrice:null,pricingIssue:'unpriced'}]}]},results},req)?.total,null)
console.log('PASS bulk wishlist confirmed per-input receipts, real whole-cart total only when priced, never blind-retry an ambiguous result')
const sku={productId:'p',productName:'Cart pack',productSku:'WH-12',supplierId:'s',variantId:null,variantName:null,variantValue:null,variantSku:null,baseUnit:'pcs',unit:'bundle',bundleSize:12,selection:'listing'}
const entries=[{productId:'p',variantId:null,quantity:2}]
const proof={id:'saved-operation',cartId:'buyer-cart',createdAt:'2026-01-02T01:00:00.000Z'}
const remembered={productId:'p',variantId:null,status:'merged',quantity:4,previousQuantity:2,cartQuoteAtAdd:{currency:'BDT',unitPrice:74.5,lineTotal:298,item:sku}}
const replay={success:true,replayed:true,cartProjection:'not_read_on_replay',filingReceipt:proof,data:null,results:[remembered]}
const recovered=readBulkWishlistReceipt(replay,entries,true)
assert.equal(recovered?.total,null);assert.deepEqual(recovered?.results[0].quoteAtAdd,{unitPrice:74.5,lineTotal:298,unit:'pcs',bundleSize:12})
assert.equal(readBulkWishlistReceipt({...replay,filingReceipt:null},entries,true),null)
assert.equal(readBulkWishlistReceipt({...replay,results:[{...remembered,previousQuantity:3}]},entries,true),null)
assert.equal(readBulkWishlistReceipt({...replay,cartProjection:'current_at_read'},entries,true),null)
console.log('PASS replay uses recorded merged line evidence, never current cart total; mismatched and incomplete receipts refused')
