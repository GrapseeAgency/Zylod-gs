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
