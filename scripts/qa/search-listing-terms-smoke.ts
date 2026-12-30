import assert from 'node:assert/strict'
import {searchListingTerms,catalogCardTerms} from '../../src/lib/search-listing-terms'
import {useCurrencyStore} from '../../src/store/currency-store'

const base={currency:'BDT',unit:'pcs',bundleSize:12,moq:2,maxOrderQty:null,basePrice:74.5,stockQuantity:12,variants:[],priceTiers:[]}
const store=useCurrencyStore.getState()
assert.equal(store.formatPrice(74.5),'৳74.50');assert.equal(store.formatPrice(0.01),'৳0.01');assert.equal(store.formatPrice(149),'৳149')
const terms=searchListingTerms(base,74.5);assert.equal(terms.min,74.5);assert.equal(terms.goods,149)
const tier={minQty:2.25,maxQty:4,pricePerUnit:8.73}
const finite={...base,moq:1.25,maxOrderQty:6.75,unit:'kg',bundleSize:null,basePrice:10.61,priceTiers:[tier,{minQty:100,maxQty:null,pricePerUnit:5.19}]}
assert.equal(searchListingTerms(finite,10.61).goods,13.26)
assert.deepEqual(searchListingTerms(finite,10.61).savings,{price:8.73,from:2.25,through:4,percent:17})
assert.equal(searchListingTerms({...finite,stockQuantity:3.75},10.61).savings?.through,3.75)
assert.equal(searchListingTerms({...finite,maxOrderQty:3.5},10.61).savings?.through,3.5)
const optionList={...base,variants:[{stockQuantity:1,priceOverride:1.11},{stockQuantity:3,priceOverride:9.88},{stockQuantity:2,priceOverride:4.55}]}
const opts=searchListingTerms(optionList,74.5)
assert.deepEqual([opts.min,opts.max,opts.goods,opts.savings],[4.55,9.88,null,undefined])
assert.equal(searchListingTerms({...optionList,moq:4},74.5).available,false)
assert.equal(searchListingTerms({...base,bundleSize:.5},74.5).available,false)
assert.equal(searchListingTerms({...base,currency:'USD'},74.5).available,false)
assert.equal(searchListingTerms({...base,maxOrderQty:1},74.5).available,false)
assert.equal(searchListingTerms({...base,moq:10001,stockQuantity:10002},74.5).available,false)
console.log('PASS search listing fractional BDT, exact MOQ goods, reachable tier intervals, option-specific prices and availability')

assert.equal(catalogCardTerms({...base,variants:undefined}),null)
assert.equal(catalogCardTerms({...base,priceTiers:[null]}),null)
assert.equal(catalogCardTerms({...base,variants:[{}]}),null)
assert.deepEqual(catalogCardTerms(optionList),opts)
const four={...finite,moq:8.25,maxOrderQty:null,stockQuantity:18.5,priceTiers:[[1,2,9],[3,4,8],[5,6,7],[8,9,4.5]].map(([minQty,maxQty,pricePerUnit])=>({minQty,maxQty,pricePerUnit}))}
assert.equal(catalogCardTerms(four)?.goods,37.13)
