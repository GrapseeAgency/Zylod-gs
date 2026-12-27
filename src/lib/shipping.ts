import { isExactBdtAmount } from './shipping-admin-input'
import { exactCatalogWeight } from './catalog-precision'
import { exactPurchaseQuantity, exactNonNegativePurchaseQuantity } from './purchase-quantity'

/**
 * THE SHIPPING CONFIG RAIL (Task 94) — shared server helpers for the
 * shippingZones / shippingMethods / shippingRates trio.
 *
 * The trio models the wholesale reality — a rate is the price of moving
 * a WEIGHT BAND to a DISTRICT by a METHOD, with an optional free-above
 * subtotal threshold. These helpers keep the matching vocabulary in ONE
 * place so the admin CRUD, the public quote rail and the future checkout
 * wiring all compute shipping the same way:
 *
 *   - Districts live in the schema as a CSV string (shippingZones.districts);
 *     matching is case-insensitive on trimmed entries, never substring
 *     ('Dhaka' must not match 'Dhaka Division' by accident).
 *   - A weight band matches when weightMin <= w AND (weightMax is null
 *     [open-ended] OR w < weightMax) — the standard half-open interval,
 *     so [0,10] and [10,50] TILE cleanly: 9.9kg prices into the first
 *     band, 10kg into the second, and no weight is ever priced twice.
 *   - freeAbove is compared against the ORDER SUBTOTAL (goods value only,
 *     pre-shipping) — crossing it makes the option free and carries the
 *     original price for honest display.
 */

export interface ZoneLike {
  id: string
  name: string
  districts: string
  isActive: boolean
}

export interface RateLike {
  id: string
  zoneId: string
  methodId: string
  weightMin: number
  weightMax: number | null
  price: number
  freeAbove: number | null
}

export interface MethodLike {
  id: string
  name: string
  description: string | null
  estimatedDays: string | null
  isActive: boolean
}

/** Parse the CSV districts column into trimmed unique entries. */
export function parseDistricts(csv: string): string[] {
  return Array.from(
    new Set(
      csv
        .split(',')
        .map((d) => d.trim())
        .filter((d) => d.length > 0)
    )
  )
}

/** Case-insensitive, whole-entry district match (never substring). */
export function zoneCoversDistrict(zone: ZoneLike, district: string): boolean {
  const needle = district.trim().toLowerCase()
  if (!needle) return false
  return parseDistricts(zone.districts).some((d) => d.toLowerCase() === needle)
}

/** A weight band matches when min <= w < max (null max = open-ended). */
export function rateCoversWeight(rate: RateLike, weightKg: number): boolean {
  if (weightKg < rate.weightMin) return false
  if (rate.weightMax !== null && weightKg >= rate.weightMax) return false
  return true
}

export interface QuoteOption {
  rateId: string
  zoneId: string
  zoneName: string
  methodId: string
  methodName: string
  methodDescription: string | null
  estimatedDays: string | null
  /** The rate's own price — what freeAbove crossing waived. */
  basePrice: number
  /** What the buyer actually pays for shipping on this option. */
  price: number
  freeShipping: boolean
  freeAbove: number | null
}

/** Historical or manually imported rows may predate the atomic operator
 * writer. Do not choose a price from an ambiguous or invalid legacy book.
 * Checkout uses the identical guard, and the public quote API can explain
 * that operator review is needed instead of returning a fabricated price. */
export function hasShippingQuoteConflict(
  zones:ZoneLike[], methods:MethodLike[], rates:RateLike[], district:string, weightKg:number
):boolean {
  const active=zones.filter(z=>z.isActive&&zoneCoversDistrict(z,district))
  if(active.length>1)return true
  const zone=active[0]
  if(!zone)return false
  const enabled=new Map(methods.filter(m=>m.isActive).map(m=>[m.id,m.name.toLowerCase()]))
  const seen=new Set<string>(),seenNames=new Set<string>()
  for(const rate of rates){
    if(rate.zoneId!==zone.id||!enabled.has(rate.methodId)||!rateCoversWeight(rate,weightKg))continue
    const name=enabled.get(rate.methodId)!
    if(seen.has(rate.methodId)||seenNames.has(name)||!isExactBdtAmount(rate.price)||rate.price>1_000_000||
      (rate.freeAbove!==null&&(!isExactBdtAmount(rate.freeAbove)||rate.freeAbove>10_000_000)))return true
    seen.add(rate.methodId);seenNames.add(name)
  }
  return false
}

/**
 * Compute the honest quote: active zones covering the district × active
 * methods × weight-matching rates, sorted by what the buyer pays. When
 * subtotal >= freeAbove the option is free (basePrice preserved for
 * display), never silently dropped.
 */
export function computeQuote(
  zones: ZoneLike[],
  methods: MethodLike[],
  rates: RateLike[],
  district: string,
  weightKg: number,
  subtotal: number
): QuoteOption[] {
  if (hasShippingQuoteConflict(zones, methods, rates, district, weightKg)) return []
  const options: QuoteOption[] = []
  const methodById = new Map(methods.map((m) => [m.id, m]))

  for (const zone of zones) {
    if (!zone.isActive || !zoneCoversDistrict(zone, district)) continue
    for (const rate of rates) {
      if (rate.zoneId !== zone.id) continue
      const method = methodById.get(rate.methodId)
      if (!method || !method.isActive) continue
      if (!rateCoversWeight(rate, weightKg)) continue
      const free = rate.freeAbove !== null && subtotal >= rate.freeAbove
      options.push({
        rateId: rate.id,
        zoneId: zone.id,
        zoneName: zone.name,
        methodId: method.id,
        methodName: method.name,
        methodDescription: method.description,
        estimatedDays: method.estimatedDays,
        basePrice: rate.price,
        price: free ? 0 : rate.price,
        freeShipping: free,
        freeAbove: rate.freeAbove,
      })
    }
  }

  return options.sort((a, b) => a.price - b.price || a.basePrice - b.basePrice)
}

/**
 * Measured kg per whole purchased unit × actual purchase quantities.
 * Quantities use hundredths and stored positive weights use grams, so the
 * exact shipment can be represented in 1/100,000 kg ticks (1/100 gram).
 * Sum integer ticks rather than floating products: a mathematically exact
 * adjacent rate boundary must be selected identically by UI and server.
 * No rounding to grams, pack multiplication, or invented weight. Historical
 * zero, negative, missing or off-grid weights are unquotable. The public
 * quoting rail already limits shipments to 100,000kg.
 */
export function shipmentWeightKg(
  lines: ReadonlyArray<{ quantity: number; weightKg?: number | null }>
): number | null {
  if (!lines.length) return null
  const maxTicks = 100_000 * 100_000
  let ticks = 0
  for (const line of lines) {
    const qty = exactPurchaseQuantity(line.quantity)
    const kg = exactCatalogWeight(line.weightKg)
    if (qty === null || kg === null || kg > 100_000) return null
    const qtyTicks = Number(qty.toFixed(2).replace('.', ''))
    const gramTicks = Number(kg.toFixed(3).replace('.', ''))
    const lineTicks = qtyTicks * gramTicks
    if (!Number.isSafeInteger(lineTicks) || lineTicks <= 0 || lineTicks > maxTicks - ticks) return null
    ticks += lineTicks
  }
  return ticks / 100_000
}

/**
 * Exact goods basis for the configured free-above shipping threshold.
 * Existing two-place purchase counts × two-place unit BDT prices produce
 * four-place BDT amounts before settlement display. Previously recorded
 * historical pool savings are already minor-unit amounts under the existing
 * order policy; subtract them exactly once. Do not round goods to cents for
 * this comparison, change order/suborder prices, or infer an unrecorded
 * discount. For legacy off-grid/unrepresentable amounts return null so the
 * caller preserves the old calculation rather than inventing a price.
 */
export type ShippingGoodsBasis = { unitPrice: number; quantity: number; recordedSavings?: number }
export function exactShippingGoodsSubtotal(lines:ReadonlyArray<ShippingGoodsBasis>):number|null {
  if(!lines.length)return null
  let ticks=0
  for(const line of lines){
    const qty=exactPurchaseQuantity(line.quantity)
    const price=exactNonNegativePurchaseQuantity(line.unitPrice)
    const savings=exactNonNegativePurchaseQuantity(line.recordedSavings??0)
    if(qty===null||price===null||savings===null)return null
    const q=Number(qty.toFixed(2).replace('.',''))
    const p=Number(price.toFixed(2).replace('.',''))
    const saved=Number(savings.toFixed(2).replace('.',''))*100
    const gross=q*p
    if(!Number.isSafeInteger(gross)||!Number.isSafeInteger(saved)||saved>gross)return null
    const net=gross-saved
    if(!Number.isSafeInteger(ticks+net))return null
    ticks+=net
  }
  const total=ticks/10_000
  return Number(total.toFixed(4).replace('.',''))===ticks?total:null
}

/**
 * True when [minA, maxA) overlaps [minB, maxB) (null max = open-ended).
 * Half-open, so adjacent bands [0,10] and [10,50] are a legal TILING, not
 * a conflict — 10kg belongs to the second band alone. Used to refuse two
 * rates of the same zone+method genuinely fighting over the same weight
 * — a buyer must never see two prices for one weight.
 */
export function weightWindowsOverlap(
  a: { weightMin: number; weightMax: number | null },
  b: { weightMin: number; weightMax: number | null }
): boolean {
  const aMax = a.weightMax ?? Number.POSITIVE_INFINITY
  const bMax = b.weightMax ?? Number.POSITIVE_INFINITY
  return a.weightMin < bMax && b.weightMin < aMax
}
