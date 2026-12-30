// Run with Bun. Public synthetic catalog terms only; no network or database.
import assert from 'node:assert/strict'
import {parseServiceListing,reviewedServiceItem,serviceUnitText} from '../../src/components/product/use-reviewed-service-item.ts'
const raw={id:'paper',name:'Packing paper',supplierId:'mill',supplier:{companyName:'Fixture mill'},sku:'PAPER',unit:'pcs',bundleSize:12.125,moq:3.25,variants:[{id:'matte',variantName:'Finish',variantValue:'Matte',sku:'M-1'}]}
const row=parseServiceListing(raw,'paper');assert(row)
const matte=reviewedServiceItem(row,'matte');assert(matte)
assert.deepEqual([matte.productSku,matte.variantSku,matte.selection,matte.supplierId,matte.bundleSize],['PAPER','M-1','variant','mill',12.125])
assert.equal(serviceUnitText(matte,false),'bundle (12.125 pcs)');assert.equal(serviceUnitText(matte,true),'বান্ডিল (১২.১২৫ pcs)')
assert.equal(reviewedServiceItem(row,'retired'),null)
assert.equal(reviewedServiceItem(row,'')?.selection,'listing_with_options')
assert.equal(reviewedServiceItem(parseServiceListing({...raw,variants:[],bundleSize:1},'paper'),'')?.selection,'listing')
assert.equal(reviewedServiceItem(parseServiceListing({...raw,variants:[],bundleSize:1},'paper'),'')?.bundleSize,null)
for(const patch of [{id:'other'},{supplierId:''},{unit:' '},{bundleSize:0.5},{bundleSize:undefined},{sku:undefined},{variants:[{}]},{variants:[raw.variants[0],raw.variants[0]]}])assert.equal(parseServiceListing({...raw,...patch},'paper'),null)
assert.equal(reviewedServiceItem(null,''),null)
console.log('PASS reviewed public sample listing: exact seller/SKU/choice, preserved pack digits, compatible plain unit, unavailable option, malformed or unverified inputs')
