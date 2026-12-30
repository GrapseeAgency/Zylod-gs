import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useAuthStore } from '@/store/auth-store'
import { toast } from 'sonner'

export interface CartItemData {
  id: string
  productId: string
  productName: string
  productSlug: string
  productImage: string | null
  variantId: string | null
  variantName: string | null
  variantValue: string | null
  variantSku?: string | null
  quantity: number
  unitPrice: number
  totalPrice: number
  moq: number
  maxOrderQty: number | null
  supplierId: string
  supplierName: string
  supplierSlug: string
  unit: string
  pricingIssueCode?: string | null
  listingCurrency?: string | null
  pricingIssue?: string | null
  priceTiers: { minQty: number; maxQty: number | null; pricePerUnit: number }[]
  /** products.basePrice — lets qty changes re-resolve BELOW the first tier back to base (canonical rule step 3). Optional: lines added before this field existed fall back to unitPrice. */
  basePrice?: number | null
  /** productVariants.priceOverride for the selected variant — when set, the variant is priced individually and tiers do NOT apply (canonical rule step 1). */
  variantPriceOverride?: number | null
  /** products.bundleSize — Task 55-c bundle display depth ONLY (the price stays per bundle; pricing math is unchanged). Optional: legacy lines predate it. */
  bundleSize?: number | null
  /** Task 95: kg per ONE purchasable unit (a bundle when bundleSize > 1). Null = supplier never filed a weight — the shipment is honestly unquotable. */
  weightKg?: number | null
}

interface CartState {
  items: CartItemData[]
  isOpen: boolean
  isSynced: boolean
  syncing: boolean
  syncError: string | null
  ownerId: string | null
  
  addItem: (item: CartItemData) => Promise<boolean>
  removeItem: (itemId: string) => Promise<boolean>
  updateQuantity: (itemId: string, quantity: number) => Promise<boolean>
  clearCart: () => void
  toggleCart: () => void
  setCartOpen: (open: boolean) => void
  getTotalBySupplier: (supplierId: string) => number
  getTotal: () => number
  getItemCount: () => number
  /** Sync cart with backend API when authenticated */
  syncWithApi: (buyerId: string) => Promise<void>
}

/** Tier/variant shape both the products API and CartItemData carry. */
export interface ClientPriceTier {
  minQty: number
  maxQty: number | null
  pricePerUnit: number
}

export interface ClientPriceInput {
  /** products.basePrice (optional for legacy lines). */
  basePrice?: number | null
  /** productVariants.priceOverride for the selected variant, if any. */
  variantPriceOverride?: number | null
  priceTiers: ClientPriceTier[]
  quantity: number
  /** Price the line was added with — last-resort fallback for legacy lines. */
  fallbackUnitPrice?: number
}

/**
 * ─── Canonical wholesale unit price, client-side mirror ───
 *
 * The single source of truth is `resolveUnitPrice` in src/lib/wholesale-pricing.ts
 * (campaign Task 50-b). GENUINE BLOCKER on importing it directly: it is async and
 * takes a Prisma.TransactionClient — it queries products/priceTiers in the DB —
 * while this helper runs in the browser. wholesale-pricing.ts is read+import-only
 * this round, so its pure decision core cannot be extracted there. The exact rule
 * is therefore replicated 1:1 here and shared by every buyer surface (cart store,
 * search results, bulk order form); if a pure helper ever lands in
 * wholesale-pricing.ts, DELETE this and import it instead.
 *
 * For a line with quantity `q`:
 *  1. variant with priceOverride != null → unitPrice = priceOverride.
 *     Variants are priced individually — price tiers DO NOT apply.
 *  2. else the tier where minQty ≤ q AND (maxQty == null OR q ≤ maxQty)
 *     → unitPrice = tier.pricePerUnit (tiers are ordered by minQty; the FIRST
 *     covering tier is taken, same as resolveUnitPrice's Array.find).
 *  3. else unitPrice = basePrice. Lines that predate the optional basePrice
 *     field fall back to the unitPrice they were added with (the resolved
 *     price at add time) — never a fabricated number.
 *
 * Server truth still wins: GET /api/cart re-prices every line via the real
 * resolveUnitPrice; this mirror only keeps LOCAL surfaces honest between syncs.
 */
export function resolveClientUnitPrice({
  basePrice,
  variantPriceOverride,
  priceTiers,
  quantity,
  fallbackUnitPrice = 0,
}: ClientPriceInput): number {
  // Rule 1 — variant priced individually, tiers do not apply.
  if (variantPriceOverride != null) {
    return variantPriceOverride
  }

  // Rule 2 — the tier where minQty ≤ q AND (maxQty == null OR q ≤ maxQty).
  if (priceTiers && priceTiers.length > 0) {
    for (const tier of priceTiers) {
      if (quantity >= tier.minQty && (tier.maxQty === null || quantity <= tier.maxQty)) {
        return tier.pricePerUnit
      }
    }
  }

  // Rule 3 — no matching tier → base price (fallback: price at add time).
  return basePrice ?? fallbackUnitPrice
}

function calculatePrice(item: CartItemData, quantity: number): number {
  return (
    resolveClientUnitPrice({
      basePrice: item.basePrice,
      variantPriceOverride: item.variantPriceOverride,
      priceTiers: item.priceTiers,
      quantity,
      fallbackUnitPrice: item.unitPrice,
    }) * quantity
  )
}

// All browser reads and mutations are serialized. A successful response is
// followed by a canonical cart read, replacing cached rows with server IDs
// and quantities (deletions/other-device changes cannot resurrect locally).
let queue: Promise<unknown> = Promise.resolve()
let pending = 0

async function readCart(buyerId: string): Promise<boolean> {
  const res = await fetch('/api/cart', { credentials: 'include', cache: 'no-store' })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not load your cart.')
  if (useAuthStore.getState().user?.id !== buyerId) return false
  const apiItems = data.data.suppliers?.flatMap(
    (s: any) => s.items?.map((item: any) => ({
      id: item.id,
      productId: item.productId,
      productName: item.product?.name || '',
      productSlug: item.product?.slug || '',
      // products API image rows carry `imageUrl` (not `url`) —
      // reading `.url` here silently broke merged-item thumbnails.
      productImage: item.product?.images?.[0]?.imageUrl || item.product?.thumbnailUrl || null,
      variantId: item.variantId,
      variantName: item.variant?.variantName || null,
      variantValue: item.variant?.variantValue || null,
      variantSku: typeof item.variant?.sku==='string' ? item.variant.sku : item.variant?.sku===null ? null : undefined,
      quantity: item.quantity,
      // Server truth: the cart API resolves each line's price via
      // the canonical pricing rule — never trust a client-side
      // recomputation from basePrice.
      pricingIssue: item.pricingIssue ?? null,
      pricingIssueCode: item.pricingIssueCode ?? null,
      listingCurrency: item.product?.currency ?? null,
      unitPrice: typeof item.unitPrice === 'number' ? item.unitPrice : 0,
      totalPrice: typeof item.totalPrice === 'number' ? item.totalPrice : 0,
      moq: item.product?.moq || 1,
      maxOrderQty: item.product?.maxOrderQty ?? null,
      // Canonical-rule inputs for honest local re-pricing on qty change.
      basePrice: typeof item.product?.basePrice === 'number' ? item.product.basePrice : null,
      variantPriceOverride: typeof item.variant?.priceOverride === 'number' ? item.variant.priceOverride : null,
      // Task 55-c: bundle display depth (null = plain single units).
      bundleSize: typeof item.product?.bundleSize === 'number' ? item.product.bundleSize : item.product?.bundleSize===null ? null : undefined,
      // Task 95: per-unit weight for the checkout quote rail.
      weightKg: typeof item.product?.weightKg === 'number' ? item.product.weightKg : null,
      supplierId: item.supplierId || s.supplierId,
      supplierName: s.supplierName || '',
      supplierSlug: '',
      unit: typeof item.product?.unit==='string' ? item.product.unit : '',
      priceTiers: item.product?.priceTiers?.map((t: any) => ({
        minQty: t.minQty,
        maxQty: t.maxQty,
        pricePerUnit: t.pricePerUnit,
      })) || [],
    })) || []
  ) as CartItemData[]
  useCartStore.setState({ items: apiItems || [], ownerId: buyerId, isSynced: true, syncError: null })
  return true
}

function enqueue(buyerId: string, work: () => Promise<boolean>, announce = false): Promise<boolean> {
  pending++
  useCartStore.setState({ syncing: true, syncError: null })
  const result = queue.then(async () => {
    if (useAuthStore.getState().user?.id !== buyerId) return false
    try { return await work() }
    catch (error) {
      if (useAuthStore.getState().user?.id === buyerId) {
        const message = error instanceof Error ? error.message : 'Could not update your cart.'
        useCartStore.setState({ isSynced: false, syncError: message })
        if (announce) toast.error(message)
      }
      return false
    }
  })
  queue = result.finally(() => {
    pending--
    useCartStore.setState({ syncing: pending > 0 })
  })
  return result
}

function mutate(url: string, method: string, body?: object): Promise<boolean> {
  const user = useAuthStore.getState().user
  if (user?.userType !== 'buyer' || !useAuthStore.getState().isAuthenticated) {
    toast.error('Sign in as a buyer to update your cart.')
    return Promise.resolve(false)
  }
  return enqueue(user.id, async () => {
    const res = await fetch(url, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}) })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.success) throw new Error(data?.error || 'Your cart could not be updated.')
    return readCart(user.id)
  }, true)
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      ownerId: null,
      isOpen: false,
      isSynced: false,
      syncing: false,
      syncError: null,
      addItem: (item) => mutate('/api/cart', 'POST', { productId: item.productId, variantId: item.variantId ?? null, quantity: item.quantity }),
      removeItem: (id) => mutate('/api/cart/' + encodeURIComponent(id), 'DELETE'),
      updateQuantity: (id, quantity) => mutate('/api/cart/' + encodeURIComponent(id), 'PUT', { quantity }),
      clearCart: () => { set({ items: [], isSynced: false }) },
      toggleCart: () => set({ isOpen: !get().isOpen }),
      setCartOpen: (isOpen) => set({ isOpen }),
      getTotalBySupplier: (supplierId) => get().items.filter(i => i.supplierId === supplierId).reduce((sum, i) => sum + i.totalPrice, 0),
      getTotal: () => get().items.reduce((sum, i) => sum + i.totalPrice, 0),
      getItemCount: () => get().items.length,
      syncWithApi: async (buyerId) => {
        if (useAuthStore.getState().user?.userType !== 'buyer' || useAuthStore.getState().user?.id !== buyerId) return
        if (get().ownerId !== buyerId) set({ items: [], ownerId: buyerId, isSynced: false })
        await enqueue(buyerId, () => readCart(buyerId))
      }
    }),
    { name: 'b2b-cart-storage', partialize: state => ({items: state.items, ownerId: state.ownerId}) }
  )
)

// Never carry a previous account's cart across a session switch.
useAuthStore.subscribe((state, previous) => {
  if (state.user?.id === previous.user?.id) return
  const id = state.user?.userType === 'buyer' ? state.user.id : null
  useCartStore.setState({ items: [], ownerId: id, isSynced: false, syncError: null })
  if (id) void useCartStore.getState().syncWithApi(id)
})
