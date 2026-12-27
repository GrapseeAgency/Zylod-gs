// Run only with a disposable, seeded local Zylod instance. Creates one
// unpaid synthetic order; intentionally does not send payment or contact a supplier.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
if (process.env.ZYLOD_DISPOSABLE_FIXTURE !== '1') {
  throw new Error('Set ZYLOD_DISPOSABLE_FIXTURE=1 only for a fresh local fixture')
}
const BASE = 'http://127.0.0.1:3000'
const cookies = new Map()
async function call(method, path, body, key) {
  const response = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json',
      Cookie: [...cookies.values()].join('; '), ...(key ? {'Idempotency-Key':key} : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  for (const c of response.headers.getSetCookie()) {
    const pair = c.split(';')[0]
    cookies.set(pair.split('=')[0], pair)
  }
  return { status: response.status, body: await response.json() }
}
async function valid(...args) {
  const result = await call(...args)
  assert.ok([200,201].includes(result.status), JSON.stringify(result))
  return result.body.data
}
const goods = await valid('GET','/api/products?limit=50')
const eligible = goods.filter(p => p.moq > 0 && p.moq + 1 <= p.stockQuantity &&
  p.moq + 1 <= (p.maxOrderQty ?? 10000) && p.moq + 1 <= 10000 && !p.variants?.length)
const a = eligible[0], b = eligible.find(p => p.supplierId !== a?.supplierId)
assert.ok(a && b, 'Fixture needs simple listings from two different suppliers')
const email = 'checkout-fixture-' + randomUUID() + '@example.invalid'
const password = 'Qa!'+randomUUID()
await valid('POST','/api/auth/register',{userType:'buyer',authProvider:'email',email,password,fullName:'Selected Checkout Fixture'})
await valid('POST','/api/auth/login',{email,password})
const address = await valid('POST','/api/addresses',{label:'Fixture receiving',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1000'})
const first = await valid('POST','/api/cart',{productId:a.id,quantity:a.moq})
const second = await valid('POST','/api/cart',{productId:b.id,quantity:b.moq})
const key = randomUUID()
const intent = {shippingAddressId:address.id,paymentMethod:'bank_transfer',acceptSeparateShipping:false,
  cartItemIds:[first.id],items:[{productId:a.id,variantId:null,quantity:a.moq}]}
assert.equal((await call('POST','/api/orders',intent,key)).status,400,'open shipping must be accepted explicitly')
intent.acceptSeparateShipping = true
const receipt = await call('POST','/api/orders',intent,key)
assert.equal(receipt.status,201,JSON.stringify(receipt))
const retry = await call('POST','/api/orders',intent,key)
assert.equal(retry.status,200)
assert.deepEqual(retry.body,receipt.body)
assert.equal((await call('POST','/api/orders',{...intent,items:[{...intent.items[0],quantity:a.moq+1}]},key)).status,409)
const remaining = await valid('GET','/api/cart')
assert.equal(remaining.totalItems,1)
assert.equal(remaining.suppliers[0].items[0].id,second.id)
const orders = await valid('GET','/api/orders')
assert.equal(orders.length,1)
assert.equal(orders[0].subOrders.length,1)
assert.equal((await valid('GET','/api/products/'+a.id)).stockQuantity,a.stockQuantity-a.moq)
assert.equal((await valid('GET','/api/products/'+b.id)).stockQuantity,b.stockQuantity)
assert.equal((await call('PUT','/api/cart/'+second.id,{quantity:b.moq/2})).status,422)
await valid('PUT','/api/cart/'+second.id,{quantity:b.moq+1})
assert.equal((await valid('GET','/api/cart')).suppliers[0].items[0].quantity,b.moq+1)
await valid('DELETE','/api/cart/'+second.id)
assert.equal((await valid('GET','/api/cart')).totalItems,0)
console.log('PASS selected-line checkout, open-shipping consent, idempotent receipt, changed intent refusal, supplier stock isolation, persisted cart edits and deletion')
