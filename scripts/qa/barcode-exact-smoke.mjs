// Actual exact barcode/SKU lookup on a fresh disposable loopback catalog.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
const base = new URL(process.env.QA_BASE ?? 'http://127.0.0.1:3168')
if (process.env.ZYLOD_QA_DISPOSABLE_DB !== '1' || base.protocol !== 'http:' ||
    !['127.0.0.1','localhost'].includes(base.hostname) || base.pathname !== '/' ||
    base.username || base.password || base.search || base.hash || !process.env.ADMIN_BOOTSTRAP_SECRET)
  throw Error('Disposable loopback catalog and explicit admin provisioning required')
const file = (process.env.DATABASE_URL ?? '').slice(5)
const root = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_TEMP ? realpathSync(process.env.RUNNER_TEMP) : '/tmp'
if (!file.startsWith(root + '/') || process.env.DATABASE_URL !== 'file:' + realpathSync(file))
  throw Error('Isolated disposable SQLite database required')
const { PrismaClient } = await import('@prisma/client')
const db = new PrismaClient()
const tag = randomUUID(), password = 'Local!Qa9-' + randomUUID()
let count = 0
function check(name, condition, detail = '') {
  assert(condition, name + ' ' + detail)
  console.log('PASS ' + name)
  count++
}
function session() {
  let token = ''
  return async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(base.origin + path, {
      method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined ? {} : {'Content-Type':'application/json'}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(95000),
    })
    const j = await response.json().catch(() => ({}))
    if (j.token) token = j.token
    return { status: response.status, j, data: j.data, cache: response.headers.get('cache-control') }
  }
}
const admin = session(), seller = session(), other = session(), guest = session()
async function register(role, ss, suffix) {
  const email = role + '-' + suffix + '-' + tag + '@example.invalid'
  const r = await ss('/api/auth/register', { email, password, authProvider:'email', userType:role,
    fullName:'Disposable ' + suffix, businessName:'Disposable QA',
    ...(role === 'admin' ? {adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET} : {}) })
  assert.equal(r.status, 201, JSON.stringify(r.j))
  assert.equal((await ss('/api/auth/login',{email,password})).status, 200)
}
const scan = code => guest('/api/search/barcode?' + new URLSearchParams({code}))
try {
  await register('admin', admin, 'admin')
  await register('supplier', seller, 'seller')
  await register('supplier', other, 'other')
  const category = await admin('/api/admin/categories',{name:'Barcode QA ' + tag,isActive:true})
  assert.equal(category.status,201,JSON.stringify(category.j))
  async function listing(ss, label, sku, variants = [], extra = {}, approve = true) {
    const r = await ss('/api/supplier/products', {
      name:'QA ' + label + ' ' + tag,description:'Disposable exact catalog barcode fixture',
      sku,categoryId:category.data.id,unit:'pcs',moq:2,basePrice:100,stockQuantity:20,
      priceTiers:[],images:[],videos:[],variants,...extra,
    })
    assert.equal(r.status,201,JSON.stringify(r.j))
    const id = r.data.id
    if (approve) {
      const ap = await admin('/api/admin/products',{productId:id,action:'approve',reason:'Disposable QA'},'PATCH')
      assert.equal(ap.status,200,JSON.stringify(ap.j))
    }
    return id
  }
  const parentCode = 'PARENT-' + tag, variantCode = 'VARIANT-' + tag
  const productId = await listing(seller,'fractional',parentCode,[
    {variantName:'Grade',variantValue:'Natural',sku:variantCode,stockQuantity:0.3,priceOverride:120},
    {variantName:'Grade',variantValue:'Standard',sku:'OTHER-' + tag,stockQuantity:0.3},
  ],{unit:'kg',moq:0.25,maxOrderQty:0.3,stockQuantity:0.6,priceTiers:[{minQty:0.25,maxQty:0.29,pricePerUnit:90}]})
  const detail = (await guest('/api/products/' + productId)).data
  const exactVariant = detail.variants.find(v => v.sku === variantCode)
  const v = await scan(variantCode.toLowerCase())
  check('exact case-insensitive variant SKU returns one real selected identity and canonical fractional MOQ terms',
    v.status===200 && v.j.state==='found' && v.data.id===productId && v.j.match.matchedBy==='variant_sku' &&
    v.j.match.variantId===exactVariant.id && v.j.match.orderUnit==='kg' && v.j.match.availableStock===0.3 &&
    v.j.match.terms.quantity===0.25 && v.j.match.terms.unitPrice===120 && v.j.match.terms.lineTotal===30)
  check('lookup explicitly prevents stale visibility cache',v.cache==='no-store')
  const parent = await scan(parentCode)
  check('unique parent SKU identifies the product but never invents its required variant or price',
    parent.j.state==='found' && parent.data.id===productId && parent.j.match.variantId===null &&
    parent.j.match.terms.issue==='variant_required' && parent.j.match.terms.unitPrice===null)
  const direct = await scan(productId)
  check('literal exact product ID is a valid real match',direct.data.id===productId && direct.j.match.matchedBy==='product_id')
  for (const link of [
    'https://zylod.com/?page=product-detail&productId='+encodeURIComponent(productId),
    'https://zylod.com/dl/product/'+encodeURIComponent(productId),
    'zylod://product/'+encodeURIComponent(productId),
  ]) {
    const r = await scan(link)
    check('supported first-party product QR link resolves the same exact product: '+new URL(link).protocol,
      r.j.state==='found' && r.data.id===productId && r.j.match.matchedBy==='product_id')
  }
  const literal = 'LOT_%/২৪ ' + tag
  const bundle = await listing(seller,'bundle',literal,[],{unit:'pcs',bundleSize:12,moq:2,priceTiers:[{minQty:2,maxQty:5,pricePerUnit:80}]})
  const b = await scan(literal)
  check('literal punctuation/space SKU preserves genuine bundle quantity and tier',
    b.data.id===bundle && b.j.match.orderUnit==='bundle' && b.data.bundleSize===12 &&
    b.j.match.terms.quantity===2 && b.j.match.terms.unitPrice===80 && b.j.match.terms.lineTotal===160)
  for (const invalid of [variantCode.slice(0,-2),literal.replace('_','A'),'https://example.invalid/?code='+encodeURIComponent(variantCode)]) {
    const r = await scan(invalid)
    check('partial, altered or unrelated code never substitutes a product',r.status===200 && r.j.state==='not_found' && r.data===null && r.j.match===null)
  }
  const collisionCode = 'SHARED-' + tag
  const one = await listing(seller,'first',collisionCode)
  const two = await listing(other,'second',collisionCode.toLowerCase())
  const collision = await scan(collisionCode)
  check('same exact SKU across sellers reports ambiguity instead of picking a listing',
    collision.j.state==='ambiguous' && collision.data===null && collision.j.match===null)
  const duplicateVariant = await listing(other,'other variant','DIFFERENT-' + tag,[
    {variantName:'Grade',variantValue:'Duplicate',sku:variantCode.toLowerCase(),stockQuantity:20},
  ])
  const duplicate = await scan(variantCode)
  check('same exact variant SKU across listings is explicitly ambiguous',duplicate.j.state==='ambiguous' && duplicate.data===null)
  for (const id of [two,duplicateVariant]) {
    const reject = await admin('/api/admin/products',{productId:id,action:'reject',reason:'Disposable removal'},'PATCH')
    assert.equal(reject.status,200,JSON.stringify(reject.j))
  }
  const unique = await scan(collisionCode)
  check('approval change removes a conflicting listing immediately; only remaining exact public SKU is matched',
    unique.j.state==='found' && unique.data.id===one)
  const hidden = await scan(two)
  check('removed product ID and hidden duplicate variant cannot be surfaced as current scan matches',
    hidden.j.state==='not_found' && hidden.data===null && (await scan(variantCode)).j.match.variantId===exactVariant.id)
  const hiddenSku = 'PRIVATE-' + tag, hiddenVariant = 'PRIVATE-V-' + tag
  const unapproved = await listing(seller,'unapproved',hiddenSku,[
    {variantName:'Grade',variantValue:'Private',sku:hiddenVariant,stockQuantity:20},
  ],{},false)
  for (const code of [hiddenSku,hiddenVariant,unapproved]) {
    const r = await scan(code)
    check('unapproved exact SKU, variant or ID remains absent from the public catalog',r.j.state==='not_found' && r.data===null)
  }
  check('blank and oversized barcode inputs are rejected',(await scan(' ')).status===400 && (await scan('x'.repeat(301))).status===400)
  check('lookup does not reserve inventory or place orders/payments/cart items',
    await db.orders.count()===0 && await db.payments.count()===0 && await db.cartItems.count()===0)
  console.log('TALLY',count,'passed')
} catch (error) {
  console.error('BARCODE REGRESSION STOPPED:',error)
  process.exitCode=1
} finally {
  await db.$disconnect()
}
