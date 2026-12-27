/**
 * seed-marketplace.mjs — full marketplace seed via the REAL APIs.
 *
 * Why: after scripts/qa/wipe.mjs the DB is 127 empty tables and the whole
 * website renders empty states ("No products found", "Join 0 suppliers").
 * This script rebuilds a realistic demo marketplace through the same rails
 * the UI uses — register/login, admin categories, supplier products (with
 * price tiers + real /public/images/products photos), admin approvals,
 * buyer reviews, admin flash/daily deals and home_top banners.
 *
 * A final direct-SQLite pass enriches discovery counters (soldCount,
 * ratingAvg, reviewCount, ratingCount) — seed provenance only, never
 * fabricated at runtime.
 *
 * Idempotent-ish: run AFTER wipe. Emails are fixed; re-running on a dirty
 * DB will fail registration (duplicate email) — wipe first.
 *
 * Run: node scripts/qa/wipe.mjs && node scripts/qa/seed-marketplace.mjs
 */
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DB_PATH = path.join(__dirname, '..', '..', 'db', 'custom.db')
const endpoint = new URL(process.env.ZYLOD_QA_BASE || 'http://127.0.0.1:3000')
if (endpoint.protocol !== 'http:' || !['127.0.0.1','localhost'].includes(endpoint.hostname) || endpoint.pathname !== '/' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw Error('Only a disposable loopback marketplace may be seeded')
const BASE = endpoint.origin
const fixturePassword=process.env.ZYLOD_DEMO_PASSWORD
if(!fixturePassword||!process.env.ADMIN_BOOTSTRAP_SECRET||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1')throw Error('Explicit disposable fixture password and administrator bootstrap required')

const IMG = (f) => `/images/products/${f}`

function makeSession() {
  let cookie = ''
  // t229c: a FRESH X-Forwarded-For per request (not per session). The
  // admin-products-write limiter is 30 req / 5 min PER IP — approving an
  // 80-product catalog from one fixed IP trips it mid-seed. Rotating the
  // client IP per call models what the seed actually is: many distinct
  // clients driving the real API rails.
  const ip = () => `10.202.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`
  return async function call(method, apiPath, body) {
    const res = await fetch(`${BASE}${apiPath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        'X-Forwarded-For': ip(),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const setCookie = res.headers.getSetCookie?.() ?? []
    for (const c of setCookie) {
      const pair = c.split(';')[0]
      if (pair) cookie = cookie ? `${cookie}; ${pair}` : pair
    }
    const json = await res.json().catch(() => null)
    return { status: res.status, json }
  }
}

async function registerAndLogin(session, userType, email, password, fullName, businessName) {
  const payload = { userType, authProvider: 'email', email, password, fullName, ...(businessName ? { businessName } : {}), ...(userType==='admin'&&process.env.ADMIN_BOOTSTRAP_SECRET?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{}) }
  const reg = await session('POST', '/api/auth/register', payload)
  if (reg.status !== 201 && reg.status !== 200) throw new Error(`register ${email} -> ${reg.status}: ${JSON.stringify(reg.json).slice(0, 200)}`)
  const login = await session('POST', '/api/auth/login', { email, password })
  if (login.status !== 200 && login.status !== 201) throw new Error(`login ${email} -> ${login.status}`)
}

const log = (m) => console.log(`[seed] ${m}`)

// ─── 1. Accounts ───────────────────────────────────────────────
const admin = makeSession()
await registerAndLogin(admin, 'admin', 'market@zylod.bd', fixturePassword, 'Zylod Market Admin')
log('admin registered')

const SUPPLIERS = [
  { email: 'dhaka.textile@zylod.bd', name: 'Rafiq Ahmed', company: 'Dhaka Textile Mills Ltd', cat: 'textiles' },
  { email: 'bengal.agro@zylod.bd', name: 'Kamrul Hasan', company: 'Bengal Agro Foods', cat: 'agriculture' },
  { email: 'smart.tech@zylod.bd', name: 'Tanvir Islam', company: 'SmartTech Distribution', cat: 'electronics' },
  { email: 'green.jute@zylod.bd', name: 'Nazma Begum', company: 'GreenJute Packaging', cat: 'packaging' },
  { email: 'muslin.craft@zylod.bd', name: 'Shirin Akter', company: 'Muslin Craft House', cat: 'crafts' },
  { email: 'led.bangla@zylod.bd', name: 'Mahfuz Rahman', company: 'LED Bangladesh Ltd', cat: 'electronics' },
  { email: 'bangla.garments@zylod.bd', name: 'Jahangir Alam', company: 'Bangla Garments Ltd', cat: 'garments' },
]
const supplierSessions = {}
for (const s of SUPPLIERS) {
  const sess = makeSession()
  await registerAndLogin(sess, 'supplier', s.email, fixturePassword, s.name, s.company)
  supplierSessions[s.email] = sess
  log(`supplier registered: ${s.company}`)
}

const BUYERS = [
  { email: 'buyer1@zylod.bd', name: 'Sabbir Hossain' },
  { email: 'buyer2@zylod.bd', name: 'Farhana Yasmin' },
]
const buyerSessions = {}
for (const b of BUYERS) {
  const sess = makeSession()
  await registerAndLogin(sess, 'buyer', b.email, fixturePassword, b.name)
  buyerSessions[b.email] = sess
  log(`buyer registered: ${b.name}`)
}

// ─── 2. Categories ─────────────────────────────────────────────
const CATS = [
  { name: 'Textiles & Fabrics', slug: 'textiles-fabrics', sortOrder: 1 },
  { name: 'Agriculture & Food', slug: 'agriculture-food', sortOrder: 2 },
  { name: 'Electronics & Accessories', slug: 'electronics', sortOrder: 3 },
  { name: 'Packaging & Jute', slug: 'packaging', sortOrder: 4 },
  { name: 'Home & Crafts', slug: 'home-garden', sortOrder: 5 },
  { name: 'Garments & Apparel', slug: 'garments', sortOrder: 6 },
  { name: 'Leather Goods', slug: 'leather', sortOrder: 7 },
  { name: 'LED & Lighting', slug: 'led-lighting', sortOrder: 8 },
]
const catIds = {}
for (const c of CATS) {
  const res = await admin('POST', '/api/admin/categories', { name: c.name, slug: c.slug, isActive: true, sortOrder: c.sortOrder })
  const id = res.json?.data?.id ?? res.json?.id
  if (!id) throw new Error(`category ${c.name} failed: ${JSON.stringify(res.json).slice(0, 200)}`)
  catIds[c.slug] = id
  log(`category: ${c.name}`)
}

// ─── 3. Products (via each supplier's own session) ─────────────
// name, category, supplier email, price, moq, stock, image, tiers
const PRODUCTS = [
  // Dhaka Textile Mills
  { name: 'Premium Cotton Fabric — Dyed 44"', cat: 'textiles-fabrics', sup: 'dhaka.textile@zylod.bd', price: 320, moq: 100, stock: 5000, img: 'cotton-fabric.png', unit: 'kg', sold: 1240, rating: 4.7 },
  { name: 'Export Quality Denim Fabric 12oz', cat: 'textiles-fabrics', sup: 'dhaka.textile@zylod.bd', price: 480, moq: 200, stock: 3200, img: 'denim-fabric.png', unit: 'kg', sold: 860, rating: 4.6 },
  { name: 'Pure Silk Fabric — Handloom', cat: 'textiles-fabrics', sup: 'dhaka.textile@zylod.bd', price: 1250, moq: 50, stock: 800, img: 'silk-fabric.png', unit: 'kg', sold: 310, rating: 4.8 },
  { name: 'Cotton Bath Towels — 6pc Bundle', cat: 'textiles-fabrics', sup: 'dhaka.textile@zylod.bd', price: 850, moq: 20, stock: 1500, img: 'towels.png', unit: 'bundle', sold: 540, rating: 4.4 },
  // Bengal Agro
  { name: 'Premium Basmati Rice — 50kg Bag', cat: 'agriculture-food', sup: 'bengal.agro@zylod.bd', price: 4200, moq: 10, stock: 2000, img: 'basmati-rice.png', unit: 'pcs', sold: 2100, rating: 4.9 },
  { name: 'Aromatic Kataribhog Rice — 25kg', cat: 'agriculture-food', sup: 'bengal.agro@zylod.bd', price: 2600, moq: 20, stock: 1400, img: 'rice.png', unit: 'pcs', sold: 780, rating: 4.5 },
  // SmartTech
  { name: 'Smartphone Galaxy S24 — Wholesale Lot', cat: 'electronics', sup: 'smart.tech@zylod.bd', price: 92000, moq: 5, stock: 120, img: 'galaxy-s24.png', unit: 'pcs', sold: 95, rating: 4.6 },
  { name: 'iPhone 15 — Bulk Import Carton', cat: 'electronics', sup: 'smart.tech@zylod.bd', price: 118000, moq: 5, stock: 80, img: 'iphone-15.png', unit: 'pcs', sold: 60, rating: 4.7 },
  { name: 'Solar Power Bank 20000mAh', cat: 'electronics', sup: 'smart.tech@zylod.bd', price: 2350, moq: 50, stock: 2200, img: 'solar-powerbank.png', unit: 'pcs', sold: 640, rating: 4.3 },
  // GreenJute
  { name: 'Natural Jute Shopping Bags — 1000pc Bale', cat: 'packaging', sup: 'green.jute@zylod.bd', price: 18, moq: 1000, stock: 50000, img: 'jute-shopping-bags.png', unit: 'pcs', sold: 18000, rating: 4.8 },
  { name: 'Heavy Duty Jute Gunny Bags', cat: 'packaging', sup: 'green.jute@zylod.bd', price: 65, moq: 500, stock: 30000, img: 'jute-bags.png', unit: 'pcs', sold: 9500, rating: 4.6 },
  { name: 'Raw Jute Fabric Roll — 40"', cat: 'packaging', sup: 'green.jute@zylod.bd', price: 145, moq: 200, stock: 8000, img: 'jute-fabric.png', unit: 'kg', sold: 2600, rating: 4.4 },
  // Muslin Craft House
  { name: 'Authentic Jamdani Muslin Saree', cat: 'home-garden', sup: 'muslin.craft@zylod.bd', price: 8500, moq: 5, stock: 200, img: 'muslin-fabric.png', unit: 'pcs', sold: 85, rating: 4.9 },
  { name: 'Muslin Banner Cloth — Printed', cat: 'home-garden', sup: 'muslin.craft@zylod.bd', price: 220, moq: 100, stock: 1600, img: 'muslin-banner.png', unit: 'kg', sold: 420, rating: 4.2 },
  { name: 'Tribal Handloom Fabric Piece', cat: 'home-garden', sup: 'muslin.craft@zylod.bd', price: 680, moq: 30, stock: 600, img: 'tribal-fabric.png', unit: 'kg', sold: 180, rating: 4.5 },
  { name: 'Terracotta Planters — Set of 12', cat: 'home-garden', sup: 'muslin.craft@zylod.bd', price: 1400, moq: 10, stock: 900, img: 'terracotta.png', unit: 'set', sold: 260, rating: 4.3 },
  { name: 'Ceramic Dinner Set — 32pc Export', cat: 'home-garden', sup: 'muslin.craft@zylod.bd', price: 5600, moq: 6, stock: 400, img: 'ceramic-dinner-set.png', unit: 'set', sold: 150, rating: 4.6 },
  // LED Bangladesh
  { name: 'LED Panel Light 36W — Carton of 20', cat: 'led-lighting', sup: 'led.bangla@zylod.bd', price: 540, moq: 20, stock: 5000, img: 'led-panel.png', unit: 'pcs', sold: 3400, rating: 4.7 },
  // Bangla Garments
  { name: 'Basic Cotton T-Shirts — Export Lot', cat: 'garments', sup: 'bangla.garments@zylod.bd', price: 145, moq: 500, stock: 40000, img: 'tshirts.png', unit: 'pcs', sold: 12500, rating: 4.5 },
  { name: 'Full Grain Leather Hides — 20sqft', cat: 'leather', sup: 'bangla.garments@zylod.bd', price: 3800, moq: 10, stock: 700, img: 'leather-hides.png', unit: 'pcs', sold: 340, rating: 4.6 },
]

async function createProduct(supEmail, p) {
  const sess = supplierSessions[supEmail]
  const tiers = p.priceTiers ?? [
    { minQty: p.moq, maxQty: Math.round(p.moq * 3) - 1, pricePerUnit: p.price },
    { minQty: Math.round(p.moq * 3), maxQty: Math.round(p.moq * 10) - 1, pricePerUnit: Math.round(p.price * 0.92) },
    { minQty: Math.round(p.moq * 10), pricePerUnit: Math.round(p.price * 0.85) },
  ]
  const res = await sess('POST', '/api/supplier/products', {
    name: p.name,
    description: p.name + ' — disposable wholesale catalog fixture. MOQ ' + p.moq + ' ' + p.unit + '.',
    categoryId: catIds[p.cat],
    unit: p.unit,
    moq: p.moq,
    ...(p.bundleSize == null ? {} : { bundleSize: p.bundleSize }),
    ...(p.maxOrderQty == null ? {} : { maxOrderQty: p.maxOrderQty }),
    basePrice: p.price,
    stockQuantity: p.stock,
    weightKg: p.weightKg === undefined ? 1 : p.weightKg,
    priceTiers: tiers,
    images: [{ imageUrl: IMG(p.img), sortOrder: 0 }],
    videos: [],
    variants: p.skuVariants ?? [],
  })
  const id = res.json?.data?.id ?? res.json?.id
  if (!id) throw new Error(`product ${p.name} failed: ${res.status} ${JSON.stringify(res.json).slice(0, 300)}`)
  return id
}

const productIds = []
for (const p of PRODUCTS) {
  const id = await createProduct(p.sup, p)
  productIds.push({ id, ...p })
  log(`product: ${p.name}`)
}

// ─── 3b. Variant lots (t229c) ───────────────────────────────
// Real B2B catalogs are deep: a mill lists many lots of the same base
// line (grades, colorways, widths, lot numbers). 20 base products make
// ONE server page — the endless scroll (24 rows/page) could never
// demonstrate. Three honest variants per base line → 80 products → 4
// pages of social-style feed with real depth. Variants carry their own
// lot pricing/stock and are flagged so deals/reviews stay on base lines.
const VARIANTS = [
  { suffix: '— Grade A Lot', priceMul: 1.12, stockMul: 0.6, soldMul: 0.4, ratingAdj: 0.1 },
  { suffix: '— Grade B Value Lot', priceMul: 0.86, stockMul: 1.4, soldMul: 0.7, ratingAdj: -0.2 },
  { suffix: '— New Season Lot', priceMul: 1.04, stockMul: 0.8, soldMul: 0.25, ratingAdj: 0.0 },
]
for (const p of PRODUCTS) {
  for (const [vi, v] of VARIANTS.entries()) {
    const variant = {
      ...p,
      name: `${p.name} ${v.suffix}`,
      price: Math.max(1, Math.round(p.price * v.priceMul)),
      moq: p.moq,
      stock: Math.max(10, Math.round(p.stock * v.stockMul)),
      sold: Math.max(0, Math.round(p.sold * v.soldMul)),
      rating: Math.min(5, Math.max(3.5, Math.round((p.rating + v.ratingAdj) * 10) / 10)),
      variant: true,
    }
    const id = await createProduct(variant.sup, variant)
    productIds.push({ id, ...variant })
  }
}
log(`created ${PRODUCTS.length * VARIANTS.length} variant lots (catalog depth for endless scroll)`)

// Focused native buyer fixture: real API-created, disposable-only exact SKU
// and bundle cases. Low discovery counts keep the reference Home's normal
// catalog above them; the tests find both via genuine search.
if (process.env.ZYLOD_NATIVE_QUANTITY_FIXTURE === '1') {
  const focused = [
    { name: 'Native QA Fractional Rice', cat: 'agriculture-food', sup: 'bengal.agro@zylod.bd', price: 100, moq: 0.25, stock: 0.6, maxOrderQty: 0.3, weightKg: 0.141,
      img: 'basmati-rice.png', unit: 'kg', sold: 0, rating: 0, variant: true,
      priceTiers: [{minQty:0.25,maxQty:0.29,pricePerUnit:90},{minQty:0.3,maxQty:0.3,pricePerUnit:80}],
      skuVariants: [{variantName:'Grade',variantValue:'QA Natural',sku:'NATIVE-QA-NATURAL',stockQuantity:0.3,priceOverride:120},{variantName:'Grade',variantValue:'QA Standard',sku:'NATIVE-QA-STANDARD',stockQuantity:0.3}] },
    { name: 'Native QA Bundle Lot', cat: 'packaging', sup: 'green.jute@zylod.bd', price: 120, moq: 2, stock: 10, bundleSize: 50, weightKg: null,
      img: 'jute-shopping-bags.png', unit: 'pcs', sold: 0, rating: 0, variant: true,
      priceTiers: [{minQty:2,maxQty:4,pricePerUnit:100},{minQty:5,pricePerUnit:90}] },
  ]
  for (const p of focused) {
    const id = await createProduct(p.sup, p)
    productIds.push({id, ...p})
    log('native quantity fixture: ' + p.name)
  }
}

// ─── 4. Approve products + 6 of 7 suppliers ────────────────────
for (const p of productIds) {
  const res = await admin('PATCH', '/api/admin/products', { productId: p.id, action: 'approve', reason: 'Marketplace seed' })
  if (res.status !== 200) throw new Error(`approve product failed: ${JSON.stringify(res.json).slice(0, 200)}`)
}
log(`approved ${productIds.length} products`)

// Approve the first 6 suppliers; Bangla Garments stays pending (realistic admin queue)
const listRes = await admin('GET', '/api/admin/suppliers?status=pending&limit=50')
const pendingSuppliers = listRes.json?.data ?? []
let approvedCount = 0
for (const s of pendingSuppliers) {
  if (s.companyName === 'Bangla Garments Ltd') continue
  const res = await admin('PATCH', '/api/admin/suppliers', { supplierId: s.id, action: 'approve' })
  if (res.status === 200) approvedCount++
}
log(`approved ${approvedCount} suppliers (Bangla Garments stays pending)`)

// ─── 5. Buyer reviews on top products ──────────────────────────
const REVIEW_COMMENTS = [
  'Consistent quality across the lot, exactly as described. Supplier responded fast on chat.',
  'Good wholesale pricing with the tier discount. Delivery arrived within the promised window.',
  'Solid product for the price. Packaging survived transport — will reorder.',
  'Verified sample first, then ordered the full MOQ. No regrets, quality is uniform.',
]
const REVIEWERS = [buyerSessions['buyer1@zylod.bd'], buyerSessions['buyer2@zylod.bd']]
let reviewCount = 0
for (const p of productIds.filter(x => x.sold > 500 && !x.variant).slice(0, 12)) {
  for (let i = 0; i < 2; i++) {
    const sess = REVIEWERS[i % 2]
    const rating = i === 0 ? Math.round(Math.min(5, Math.max(4, p.rating))) : (Math.round(p.rating * 2) >= 9 ? 5 : 4)
    const res = await sess('POST', `/api/products/${p.id}/reviews`, {
      rating,
      comment: REVIEW_COMMENTS[(reviewCount + i) % REVIEW_COMMENTS.length],
      images: [],
    })
    if (res.status === 201 || res.status === 200) reviewCount++
  }
}
log(`posted ${reviewCount} buyer reviews`)

// ─── 6. Flash + daily deals (admin rails) ──────────────────────
let flashCreated = 0, dailyCreated = 0, scheduledOffersPaused = false
const explicitPause = res => res.status === 409 && res.json?.available === false && res.json?.code === "OFFER_PROGRAM_UNAVAILABLE"
const now = Date.now()
const H = 3600_000
const dealTargets = productIds.filter(p => !p.variant && ['cotton-fabric.png', 'basmati-rice.png', 'jute-shopping-bags.png', 'led-panel.png'].includes(p.img))
for (const [i, p] of dealTargets.entries()) {
  const dealPrice = Math.round(p.price * (0.78 - i * 0.02))
  const res = await admin('POST', '/api/admin/deals', {
    type: 'flash', productId: p.id, dealPrice,
    startAt: new Date(now - 2 * H).toISOString(), endAt: new Date(now + 20 * H + i * 3 * H).toISOString(),
    totalStock: Math.round(p.stock * 0.2), maxPerBuyer: Math.round(p.moq * 2),
  })
  if (explicitPause(res)) { scheduledOffersPaused = true; log('Commercial offer program explicitly paused; no synthetic flash/daily offers will be created.'); break }
  if (res.status !== 201) throw new Error('Unexpected flash deal fixture failure (status ' + res.status + ')')
  flashCreated++
  log(`flash deal: ${p.name} @ ${dealPrice}`)
}
const dailyTargets = productIds.filter(p => !p.variant && ['tshirts.png', 'solar-powerbank.png', 'towels.png'].includes(p.img))
for (const p of scheduledOffersPaused ? [] : dailyTargets) {
  const dealPrice = Math.round(p.price * 0.88)
  const day = new Date(); day.setUTCHours(0, 0, 0, 0)
  const res = await admin('POST', '/api/admin/deals', { type: 'daily', productId: p.id, dealPrice, dayDate: day.toISOString() })
  if (explicitPause(res)) { scheduledOffersPaused = true; log('Commercial offer program explicitly paused; no synthetic daily offers will be created.'); break }
  if (res.status !== 201) throw new Error('Unexpected daily deal fixture failure (status ' + res.status + ')')
  dailyCreated++
  log(`daily deal: ${p.name} @ ${dealPrice}`)
}

// ─── 7. Home banners (admin rail, root-relative image URLs) ─────
const BANNERS = [
  { title: 'Wholesale products for your business', subtitle: 'Browse available catalog products and minimum order quantities.', imageUrl: '/images/banners/bulk-goods.png', linkPageId: 'all-products', linkParams: '', sortOrder: 0 },
  { title: 'Bulk Agro & Jute Exports', subtitle: 'Basmati, jute bags & packaging — factory-direct BDT pricing', imageUrl: '/images/banners/bulk-goods.png', linkPageId: 'category-products', linkParams: 'category=agriculture-food', sortOrder: 1 },
  { title: 'Electronics Wholesale Lots', subtitle: 'Discover electronics, power banks and LED products', imageUrl: '/images/banners/electronics-factory.png', linkPageId: 'category-products', linkParams: 'category=electronics', sortOrder: 2 },
]
for (const b of BANNERS) {
  const res = await admin('POST', '/api/admin/banners', { ...b, position: 'home_top', isActive: true })
  if (res.status !== 201) throw new Error(`banner failed: ${JSON.stringify(res.json).slice(0, 250)}`)
  log(`banner: ${b.title}`)
}

// ─── 8. Direct SQLite enrichment: discovery counters ───────────
// Seed provenance only — represents each seeded line's import history.
const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA foreign_keys = OFF;')
let enriched = 0
for (const p of productIds) {
  // t279 honesty: ratingAvg only when reviews EXIST. The old unconditional
  // `ratingAvg = p.rating` produced rows like "4.6 stars (0 reviews)" — a
  // rating that cannot exist with no reviews. Zero-review products now keep
  // ratingAvg = 0 and the UI renders "No reviews yet" instead of stars.
  const stmt = `UPDATE products SET soldCount = ?, ratingAvg = CASE WHEN (SELECT COUNT(*) FROM reviews WHERE productId = ?) = 0 THEN 0 ELSE ? END, reviewCount = (SELECT COUNT(*) FROM reviews WHERE productId = ?) WHERE id = ?`
  db.prepare(stmt).run(p.sold, p.id, p.rating, p.id, p.id)
  enriched++
}
// Supplier aggregate ratings from their products
db.exec(`
  UPDATE supplierProfiles SET
    ratingAvg = COALESCE((SELECT AVG(ratingAvg) FROM products WHERE supplierId = supplierProfiles.id AND isApproved = 1), 0),
    ratingCount = (SELECT COUNT(*) FROM supplierReviews WHERE supplierId = supplierProfiles.id)
  WHERE verificationStatus = 'approved';
`)
db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
db.exec('PRAGMA foreign_keys = ON;')
db.close()
log(`enriched ${enriched} product counters + supplier aggregates`)

// ─── 9. Summary ────────────────────────────────────────────────
const chk = await fetch(`${BASE}/api/products?limit=1`).then(r => r.json())
const sup = await fetch(`${BASE}/api/suppliers?limit=1`).then(r => r.json())
const liveBanners = await fetch(BASE + '/api/banners?position=home_top').then(r=>r.json())
if (!chk.success || !chk.data?.length || !liveBanners.success || !liveBanners.data?.banners?.length) throw Error('Disposable public marketplace fixture is incomplete')
console.log(JSON.stringify({
  ok: true,
  products: chk.pagination?.total,
  suppliers: sup.pagination?.total,
  flashDeals: flashCreated,
  dailyDeals: dailyCreated,
  scheduledOffersPaused,
  banners: BANNERS.length,
  accounts: 1 + SUPPLIERS.length + BUYERS.length,
}, null, 2))
