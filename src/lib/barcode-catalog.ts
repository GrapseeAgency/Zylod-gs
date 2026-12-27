import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { catalogQuantityTerms } from '@/lib/catalog-quantity-terms'

/** A QR product link identifies a product; a manually entered/scanned code
 * can be an exact product ID, product SKU or variant SKU. Never fetch a URL,
 * follow an external link, strip internal SKU punctuation, or use contains. */
export function barcodeLookupKey(raw: string, origin: string): { code: string; idOnly: boolean } | null {
  const code = raw.trim()
  if (!code || code.length > 300 || /[\x00-\x1f\x7f]/.test(code)) return null
  const valid = (value: string | null, idOnly: boolean) => {
    const key = value?.trim()
    return key && key.length <= 300 && !/[\x00-\x1f\x7f]/.test(key) ? { code: key, idOnly } : null
  }
  // Ordinary literal SKUs may contain slash, percent, underscore or spaces.
  if (!/^(?:https?:\/\/|zylod:\/\/|\/\?|\/dl\/product\/)/i.test(code)) return { code, idOnly: false }
  try {
    const url = new URL(code, origin)
    if (url.protocol === 'zylod:') {
      if (url.hostname === 'product' && /^\/[^/]+$/.test(url.pathname))
        return valid(decodeURIComponent(url.pathname.slice(1)), true)
      return null
    }
    const firstParty = url.origin === origin ||
      (url.protocol === 'https:' && ['zylod.com', 'www.zylod.com'].includes(url.hostname) && !url.port)
    if (!firstParty || url.username || url.password) return null
    const path = url.pathname.match(/^\/dl\/product\/([^/]+)\/?$/)
    if (path) return valid(decodeURIComponent(path[1]), true)
    const one = (...keys: string[]) => {
      const values = keys.flatMap(k => url.searchParams.getAll(k))
      return values.length === 1 ? values[0] : null
    }
    if (url.searchParams.get('page') === 'product-detail') return valid(one('productId', 'id'), true)
    return valid(one('code', 'sku'), false)
  } catch {
    return null
  }
}

const PRODUCT_SELECT = {
  id: true, name: true, sku: true, brand: true, basePrice: true, currency: true,
  unit: true, bundleSize: true, moq: true, maxOrderQty: true, stockQuantity: true,
  thumbnailUrl: true, isActive: true, isApproved: true,
  supplier: { select: { id: true, companyName: true, verificationStatus: true } },
  category: { select: { id: true, name: true } },
  images: { orderBy: { sortOrder: 'asc' as const }, take: 1, select: { imageUrl: true, sortOrder: true } },
  variants: { select: { id: true, variantName: true, variantValue: true, sku: true, stockQuantity: true, priceOverride: true } },
} as const

type MatchRow = {
  productId: string
  variantId: string | null
  matchedBy: 'product_id' | 'product_sku' | 'variant_sku'
}

/** Same public eligibility and literal ASCII case-insensitive SKU comparison
 * as canonical quick-order-sku. A code collision is not permission to pick a
 * seller or variant. Resolve identity and canonical MOQ terms in one snapshot. */
export async function lookupBarcodeCatalog(raw: string, origin: string) {
  const key = barcodeLookupKey(raw, origin)
  if (!key) return { state: 'not_found' as const, code: raw.trim(), product: null, match: null,
    message: 'Enter a barcode, exact SKU or Zylod product link.' }
  return db.$transaction(async tx => {
    const { code, idOnly } = key
    const rows = await tx.$queryRaw<MatchRow[]>(Prisma.sql`
      SELECT p.id AS productId, NULL AS variantId,
        CASE WHEN p.id = ${code} THEN 'product_id' ELSE 'product_sku' END AS matchedBy
      FROM products p JOIN supplierProfiles s ON s.id=p.supplierId
      WHERE p.isActive=1 AND p.isApproved=1
        AND (${idOnly ? Prisma.sql`p.id = ${code}` : Prisma.sql`p.id = ${code} OR p.sku = ${code} COLLATE NOCASE`})
      ${idOnly ? Prisma.empty : Prisma.sql`
        UNION ALL SELECT p.id, v.id, 'variant_sku'
        FROM productVariants v JOIN products p ON p.id=v.productId
        JOIN supplierProfiles s ON s.id=p.supplierId
        WHERE p.isActive=1 AND p.isApproved=1 AND v.sku = ${code} COLLATE NOCASE`}
      LIMIT 2`)
    if (!rows.length) return { state: 'not_found' as const, code, product: null, match: null,
      message: 'No listed product or variant matches this exact code.' }
    if (rows.length !== 1) return { state: 'ambiguous' as const, code, product: null, match: null,
      message: 'More than one listed product or variant matches this exact code. Search manually and choose the correct seller and variant.' }
    const row = rows[0]
    const product = await tx.products.findUnique({ where: { id: row.productId }, select: PRODUCT_SELECT })
    const variant = row.variantId ? product?.variants.find(v => v.id === row.variantId) : null
    if (!product?.isActive || !product.isApproved || (row.variantId && !variant))
      return { state: 'not_found' as const, code, product: null, match: null,
        message: 'No listed product or variant matches this exact code.' }
    const availableStock = Math.min(product.stockQuantity, variant?.stockQuantity ?? product.stockQuantity)
    const terms = await catalogQuantityTerms(tx, {
      productId: product.id, currency: product.currency, moq: product.moq,
      maxOrderQty: product.maxOrderQty, availableStock,
    }, product.moq, variant ? { id: variant.id, productId: product.id, priceOverride: variant.priceOverride } : null,
    !variant && product.variants.length > 0)
    return {
      state: 'found' as const, code, product,
      match: {
        matchedBy: row.matchedBy, variantId: variant?.id ?? null,
        variantName: variant?.variantName ?? null, variantValue: variant?.variantValue ?? null,
        variantSku: variant?.sku ?? null, availableStock,
        orderUnit: product.bundleSize != null && product.bundleSize > 1 ? 'bundle' : product.unit,
        terms,
      },
      message: null,
    }
  }, { maxWait: 5000, timeout: 10000 })
}
