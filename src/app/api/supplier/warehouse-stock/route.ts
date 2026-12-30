import { warehouseSkuPage } from '@/lib/warehouse-sku-page'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactNonNegativePurchaseQuantity } from '@/lib/purchase-quantity'
import { inventorySteps } from '@/lib/inventory-quantity-grid'
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType, type AuthUser } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { WAREHOUSE_CAP } from '@/lib/warehouses'
import { roundQty } from '@/lib/product-contract'

/** Internal seller/operator declarations of sellable stock by location.
 * They are reconciled snapshots, not warehouse reservations and not pickup
 * promises. A stock write changes inventoryRevision and invalidates every
 * location declaration for that product until a human reconciles it again.
 */
class StockConflict extends Error {
  constructor(message: string, public status = 409, public code = 'WAREHOUSE_RECONCILE_REQUIRED') { super(message) }
}
const maxQty = 1_000_000_000
const ticks = (quantity: number) => Math.round(quantity * 100)
const precise = (quantity: number) => {
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > maxQty) return false
  try { inventorySteps(quantity); return true } catch { return false }
}
const quantitySchema = z.number().min(0).max(maxQty).refine(precise, 'Use a nonnegative quantity with at most two decimal places')
const idSchema = z.string().trim().min(1).max(255)
const versionSchema = z.number().int().min(0).max(2_147_483_646)
const readSchema = z.object({
  after: z.string().trim().min(1).max(2400).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})
const updateSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable(),
  inventoryRevision: versionSchema,
  // Null means this SKU has no prior reconciliation. Existing snapshots
  // require their current revision even if the aggregate has not changed.
  allocationRevision: versionSchema.min(1).nullable(),
  // Protect a declaration read before location activation/address changes.
  locationScope: z.string().max(4096),
  unallocatedQuantity: quantitySchema,
  locations: z.array(z.object({ warehouseId: idSchema, quantity: quantitySchema }).strict()).max(WAREHOUSE_CAP),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.locations.map(l => l.warehouseId)).size !== value.locations.length) {
    ctx.addIssue({ code: 'custom', path: ['locations'], message: 'Supply each warehouse exactly once' })
  }
})
const bodySchema = z.object({
  reason: z.string().trim().min(5).max(500),
  updates: z.array(updateSchema).min(1).max(50),
}).strict()
const skuKey = (variantId: string | null) => variantId ? 'variant:' + variantId : 'base'

async function scope(user: AuthUser, request: NextRequest) {
  const requested = request.nextUrl.searchParams.get('supplierId')
  if (user.userType === 'admin') {
    if (!requested || !idSchema.safeParse(requested).success) throw new StockConflict('Choose a supplier explicitly for an operator reconciliation', 400, 'SUPPLIER_REQUIRED')
    const supplier = await db.supplierProfiles.findUnique({ where: { id: requested }, select: { id: true } })
    if (!supplier) throw new StockConflict('Supplier not found', 404)
    return supplier.id
  }
  const supplier = await db.supplierProfiles.findUnique({ where: { userId: user.id }, select: { id: true } })
  if (!supplier) throw new StockConflict('Complete supplier registration before managing stock', 403)
  if (requested && requested !== supplier.id) throw new StockConflict('Supplier not found', 404)
  return supplier.id
}

const productSelect = {
  id: true, supplierId: true, name: true, sku: true, unit: true, bundleSize: true,
  isActive: true, isApproved: true, stockQuantity: true, inventoryRevision: true,
  variants: { orderBy: { id: 'asc' as const }, select: { id: true, sku: true, variantName: true, variantValue: true, stockQuantity: true } },
  warehouseSkuStocks: {
    include: { locations: { include: { warehouse: { select: { id: true, name: true, supplierId: true, isActive: true } } } } },
  },
} satisfies Prisma.productsSelect
type Product = Prisma.productsGetPayload<{ select: typeof productSelect }>
type Variant = Product['variants'][number]
const aggregateIsConsistent = (p: Product) => precise(p.stockQuantity) &&
  p.variants.every(v => precise(v.stockQuantity)) &&
  (!p.variants.length || p.variants.reduce((sum, v) => sum + ticks(v.stockQuantity), 0) === ticks(p.stockQuantity))

type Location = { id: string; name: string; isActive: boolean; locationRevision: number }
const locationScope = (warehouses: Location[]) => JSON.stringify(warehouses.filter(w => w.isActive).map(w => [w.id, w.locationRevision]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))
function recordedLocationIds(value: string | undefined): Set<string> {
  try {
    const rows = JSON.parse(value ?? '[]')
    return new Set(Array.isArray(rows) ? rows.filter(x => Array.isArray(x) && typeof x[0] === 'string').map(x => x[0]) : [])
  } catch { return new Set() }
}
function shapeSku(p: Product, variant: Variant | null, warehouses: Location[]) {
  const record = p.warehouseSkuStocks.find(r => r.skuKey === skuKey(variant?.id ?? null))
  const currentStock = variant?.stockQuantity ?? p.stockQuantity
  const validAggregate = aggregateIsConsistent(p)
  const recordedLocations = record?.locations ?? []
  const recordedSum = recordedLocations.reduce((sum, l) => sum + ticks(l.quantity), 0) + ticks(record?.unallocatedQuantity ?? 0)
  const recordMatches = record && record.variantId === (variant?.id ?? null) &&
    record.inventoryRevision === p.inventoryRevision && record.locationScope === locationScope(warehouses) && ticks(currentStock) === ticks(record.aggregateQuantity) &&
    recordedSum === ticks(record.aggregateQuantity) &&
    precise(record.aggregateQuantity) && precise(record.unallocatedQuantity) &&
    recordedLocations.every(l => precise(l.quantity) && l.warehouse.supplierId === p.supplierId && l.warehouse.isActive)
  const status = !validAggregate ? 'aggregate_mismatch' : !record ? 'unrecorded' : recordMatches ? 'current' : 'needs_reconciliation'
  const priorIds = recordedLocationIds(record?.locationScope)
  const knownLocations = warehouses.filter(w => w.isActive || priorIds.has(w.id) || recordedLocations.some(l => l.warehouseId === w.id))
  // For stale/unknown counts never present historical numbers as current.
  return {
    productId: p.id, variantId: variant?.id ?? null, productName: p.name,
    variantLabel: variant ? [variant.variantName, variant.variantValue].filter(Boolean).join(' · ') : null,
    sku: variant ? variant.sku : p.sku, unit: p.unit, bundleSize: p.bundleSize,
    listingActive: p.isActive, listingApproved: p.isApproved,
    aggregateQuantity: roundQty(currentStock), productAggregateQuantity: roundQty(p.stockQuantity),
    inventoryRevision: p.inventoryRevision, allocationRevision: record?.allocationRevision ?? null,
    status,
    lastReconciledAt: record?.reconciledAt ?? null, lastReconciledQuantity: record?.aggregateQuantity ?? null,
    lastRecordedUnallocated: record?.unallocatedQuantity ?? null,
    currentUnallocatedQuantity: status === 'current' ? record!.unallocatedQuantity : null,
    varianceFromLastCount: record ? roundQty(currentStock - recordedSum / 100) : null,
    locations: knownLocations.map(w => {
      const count = recordedLocations.find(l => l.warehouseId === w.id)?.quantity ?? (priorIds.has(w.id) ? 0 : null)
      return { warehouseId: w.id, name: w.name, active: w.isActive, lastRecordedQuantity: count,
        currentQuantity: status === 'current' && w.isActive ? count : null }
    }),
  }
}

function handleError(error: unknown) {
  if (error instanceof StockConflict) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  if (error instanceof Prisma.PrismaClientKnownRequestError && ['P1008', 'P2028', 'P2034', 'P2002'].includes(error.code)) {
    return NextResponse.json({ error: 'Inventory is changing. Reload the current counts before reconciling again.', code: 'WAREHOUSE_CONFLICT' }, { status: 409 })
  }
  console.error('Warehouse stock reconciliation failed', error)
  return NextResponse.json({ error: 'Unable to reconcile warehouse stock' }, { status: 500 })
}

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Supplier or admin authentication required' }, { status: 401 })
  const rl = checkRateLimit(request, 'warehouse-sku-read', 120, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const supplierId = await scope(auth.user, request)
    const params = request.nextUrl.searchParams
    const parsed = readSchema.safeParse({ after: params.get('after') ?? undefined, q: params.get('q') ?? undefined, limit: params.get('limit') ?? undefined })
    if (!parsed.success) return NextResponse.json({ error: 'Invalid warehouse inventory query' }, { status: 400 })
    const { after, q, limit } = parsed.data
    return await db.$transaction(async tx=>{
      const page=await warehouseSkuPage(tx,supplierId,q??'',limit,after)
      if(!page)return NextResponse.json({error:'This SKU page does not match the current inventory search. Start the search again.'},{status:400})
      const [products,warehouses]=await Promise.all([
        tx.products.findMany({where:{supplierId,id:{in:[...new Set(page.rows.map(r=>r.productId))]}},select:productSelect}),
        tx.warehouseLocations.findMany({where:{supplierId},orderBy:[{name:'asc'},{id:'asc'}],select:{id:true,name:true,isActive:true,locationRevision:true}}),
      ])
      const parents=new Map(products.map(p=>[p.id,p]))
      const items=page.rows.flatMap(row=>{
        const product=parents.get(row.productId)
        if(!product)return []
        const variant=row.variantId?product.variants.find(v=>v.id===row.variantId):null
        if(row.variantId&&!variant)return []
        return [shapeSku(product,variant??null,warehouses)]
      })
      return NextResponse.json({success:true,data:{items,warehouses,nextCursor:page.nextCursor,
        mode:'reconciled_snapshot',locationScope:locationScope(warehouses),locationReservationsEnabled:false}},
        {headers:{'Cache-Control':'private, no-store'}})
    })
  } catch (error) { return handleError(error) }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Supplier or admin authentication required' }, { status: 401 })
  const rl = checkRateLimit(request, 'warehouse-sku-write', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  const actor = auth.user
  try {
    const supplierId = await scope(actor, request)
    const raw=await readPurchaseInputJson(request).catch(()=>null)
    const body=raw?.body
    // Normalize only new measurements, from their original decimal digits.
    // Count scope, revisions, keys and historical declarations are unchanged.
    if(Array.isArray(body?.updates)&&raw) for(const [i,u] of body.updates.entries()){
      if(!u||typeof u!=='object'||!Array.isArray(u.locations))continue
      const input=raw.warehouseCounts[i],unallocated=exactNonNegativePurchaseQuantity(input?.unallocated)
      if(unallocated===null)return NextResponse.json({error:'Enter an exact nonnegative unallocated quantity with at most two decimal places.'},{status:400})
      u.unallocatedQuantity=unallocated
      for(const [j,l] of u.locations.entries()){
        if(!l||typeof l!=='object')continue
        const quantity=exactNonNegativePurchaseQuantity(input?.locations[j])
        if(quantity===null)return NextResponse.json({error:'Enter each location quantity exactly, with at most two decimal places.'},{status:400})
        l.quantity=quantity
      }
    }
    const parsed = bodySchema.safeParse(body)
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid reconciliation request' }, { status: 400 })
    const { reason, updates } = parsed.data
    const seen = new Set<string>()
    const productVersions = new Map<string, number>()
    for (const u of updates) {
      const key = u.productId + ':' + skuKey(u.variantId)
      if (seen.has(key)) return NextResponse.json({ error: 'A SKU may appear only once in a reconciliation batch' }, { status: 400 })
      seen.add(key)
      if (productVersions.has(u.productId) && productVersions.get(u.productId) !== u.inventoryRevision) {
        return NextResponse.json({ error: 'Use the same current inventory revision for all variants of a product' }, { status: 400 })
      }
      productVersions.set(u.productId, u.inventoryRevision)
    }
    const results = await db.$transaction(async tx => {
      // First write is a parameterized no-op compare-and-lock on the exact
      // product epoch. SQLite serializes writers; concurrent checkout, SKU
      // edits or other reconciliation cannot slip past this guard. It does not
      // mutate stock, sale count, or inventoryRevision.
      for (const [id, revision] of [...productVersions.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        const changed = await tx.$executeRaw`UPDATE "products" SET "inventoryRevision"="inventoryRevision"
          WHERE "id"=${id} AND "supplierId"=${supplierId} AND "inventoryRevision"=${revision}`
        if (changed !== 1) {
          const owned = await tx.products.findFirst({ where: { id, supplierId }, select: { id: true } })
          if (!owned) throw new StockConflict('SKU not found in this supplier inventory', 404)
          throw new StockConflict('The marketplace stock changed. Reload before reconciling the actual location counts.', 409, 'STOCK_REVISION_CHANGED')
        }
      }
      const warehouses = await tx.warehouseLocations.findMany({ where: { supplierId, isActive: true }, select: { id: true, name: true, isActive: true, locationRevision: true } })
      const activeIds = new Set(warehouses.map(w => w.id))
      if (activeIds.size > WAREHOUSE_CAP) throw new StockConflict('Resolve the legacy warehouse location limit before reconciling stock')
      const products = await tx.products.findMany({ where: { id: { in: [...productVersions.keys()] }, supplierId }, select: productSelect })
      const byId = new Map(products.map(p => [p.id, p]))
      const saved: Array<{ productId: string; variantId: string | null; allocationRevision: number; inventoryRevision: number; aggregateQuantity: number }> = []
      for (const u of updates) {
        const p = byId.get(u.productId)
        if (!p) throw new StockConflict('SKU not found in this supplier inventory', 404)
        if (!aggregateIsConsistent(p)) throw new StockConflict('Product/variant stock totals are inconsistent. Reconcile aggregate marketplace stock first.', 409, 'AGGREGATE_MISMATCH')
        const variant = u.variantId ? p.variants.find(v => v.id === u.variantId) : null
        if ((p.variants.length && !variant) || (!p.variants.length && u.variantId)) {
          throw new StockConflict('Choose the actual current SKU rather than its product total', 409, 'SKU_CHANGED')
        }
        if (u.locationScope !== locationScope(warehouses) || u.locations.length !== activeIds.size || u.locations.some(l => !activeIds.has(l.warehouseId))) {
          throw new StockConflict('Supply an explicit count (including zero) for each currently active location owned by this supplier. Reload if locations changed.', 409, 'LOCATIONS_CHANGED')
        }
        const aggregate = variant?.stockQuantity ?? p.stockQuantity
        const totalTicks = u.locations.reduce((sum, l) => sum + ticks(l.quantity), ticks(u.unallocatedQuantity))
        if (totalTicks !== ticks(aggregate)) {
          throw new StockConflict('Location counts plus the explicitly unallocated quantity must exactly equal the current SKU stock.', 409, 'COUNT_MISMATCH')
        }
        const key = skuKey(u.variantId)
        const prior = p.warehouseSkuStocks.find(r => r.skuKey === key)
        if ((prior?.allocationRevision ?? null) !== u.allocationRevision) {
          throw new StockConflict('Another operator reconciled these counts. Reload before replacing their declaration.', 409, 'ALLOCATION_REVISION_CHANGED')
        }
        const data = {
          inventoryRevision: p.inventoryRevision, locationScope: locationScope(warehouses), aggregateQuantity: roundQty(aggregate),
          unallocatedQuantity: roundQty(u.unallocatedQuantity), reconciledById: actor.id, reconciledAt: new Date(),
        }
        const record = prior
          ? await tx.warehouseSkuStocks.update({ where: { id: prior.id }, data: { ...data, allocationRevision: { increment: 1 } } })
          : await tx.warehouseSkuStocks.create({ data: { ...data, productId: p.id, variantId: u.variantId, skuKey: key } })
        await tx.warehouseSkuLocationStocks.deleteMany({ where: { skuStockId: record.id } })
        const positive = u.locations.filter(l => ticks(l.quantity) > 0)
        if (positive.length) await tx.warehouseSkuLocationStocks.createMany({ data: positive.map(l => ({
          skuStockId: record.id, warehouseId: l.warehouseId, quantity: roundQty(l.quantity),
        })) })
        // Record exactly what the owner/operator declared, with before/after
        // counts and reason. Never create physical stock or dispatch an order.
        await tx.auditLogs.create({ data: {
          actorId: actor.id, action: 'warehouse_sku_reconciled', entityType: 'warehouseSkuStocks', entityId: record.id,
          metadata: JSON.stringify({ supplierId, productId: p.id, variantId: u.variantId, reason, inventoryRevision: p.inventoryRevision,
            before: prior ? { allocationRevision: prior.allocationRevision, inventoryRevision: prior.inventoryRevision, locationScope: prior.locationScope,
              aggregateQuantity: prior.aggregateQuantity, unallocatedQuantity: prior.unallocatedQuantity,
              locations: prior.locations.map(l => ({ warehouseId: l.warehouseId, quantity: l.quantity })) } : null,
            after: { allocationRevision: record.allocationRevision, locationScope: record.locationScope, aggregateQuantity: record.aggregateQuantity,
              unallocatedQuantity: record.unallocatedQuantity, locations: u.locations } }),
        } })
        saved.push({ productId: p.id, variantId: u.variantId, allocationRevision: record.allocationRevision,
          inventoryRevision: record.inventoryRevision, aggregateQuantity: record.aggregateQuantity })
      }
      return saved
    }, { timeout: 20_000, maxWait: 10_000 })
    return NextResponse.json({ success: true, data: { results, locationReservationsEnabled: false },
      message: 'Location counts reconciled to existing marketplace stock; no warehouse shipment has been booked.' }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return handleError(error) }
}
