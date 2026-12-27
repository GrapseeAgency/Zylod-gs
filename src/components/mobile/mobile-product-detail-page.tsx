'use client'

import { useWebLocale } from '@/lib/web-locale'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {purchaseDraftIssue,formatPurchaseDisplay,stepPurchaseQuantity} from '@/lib/purchase-display'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {isUsableReviewedPurchaseBasis,reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import {PdpDeliveryInformation} from '@/components/product/pdp-delivery-information'
import {ReviewMediaPreview} from '@/components/reviews/review-media-preview'
import {RecordedReviewReply,recordedAuthorName,type PublicReviewAuthor,type RecordedReply} from '@/components/reviews/recorded-review-reply'
import {reviewMediaKind} from '@/components/reviews/review-draft'
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import Image from 'next/image'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { PageLoader } from '@/components/ui/page-loader'
import { useNavigationStore } from '@/store/navigation-store'
import { useCartStore, type CartItemData } from '@/store/cart-store'
import { useAuthStore } from '@/store/auth-store'
import { useCurrencyStore } from '@/store/currency-store'
import { useWishlistStore } from '@/store/wishlist-store'
import { toast } from 'sonner'
import { useRealtimeRoom, type RealtimeRoomMessage } from '@/hooks/use-realtime-room'
import { BackInStockButton } from '@/components/shared/back-in-stock-button'
import { RelatedProductsRail } from '@/components/shared/related-products-rail'
import { recordProductView } from '@/hooks/use-recently-viewed'
import { RecentlyViewedRail } from '@/components/home/recently-viewed-rail'
import { SizeGuideButton } from '@/components/shared/size-guide-dialog'
import { SampleRequestDialog } from '@/components/product/sample-request-dialog'
import {useServiceRequestAttempt} from '@/components/shared/service-request-attempt'
import {InquiryRequestDialog} from '@/components/inquiry/inquiry-request-dialog'
import { ProductCertifications } from '@/components/product/product-certifications'
import { ProductQas } from '@/components/product/product-qas'
import {
  ChevronLeft, Share2, ShoppingCart, Heart, Star, Truck, Store, MapPin,
  Circle, Clock, Package, Navigation, Minus, Plus, ChevronRight, QrCode,
  MessageCircle, CheckCircle2, AlertCircle, PackageOpen, BadgePercent,
} from 'lucide-react'

/* ─── Material Symbols Helper ─── */
function MaterialIcon({ name, className = '', size = 18, fill = false }: { name: string; className?: string; size?: number; fill?: boolean }) {
  return (
    <span
      className={`material-symbols-outlined ${className}`}
      style={{ fontSize: size, fontVariationSettings: `'FILL' ${fill ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24` }}
    >
      {name}
    </span>
  )
}

/* ─── Task 55-c bundle display helpers (decimal-safe, never parseInt) ─── */
function formatQty(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}


/* ─── Types matching GET /api/products/[id] ─── */
interface ApiProduct {
  id: string; name: string; slug: string; description: string | null; brand: string | null
  unit: string; bundleSize: number | null; weightKg: number | null; basePrice: number; moq: number; maxOrderQty: number | null
  stockQuantity: number; stockAlertThreshold: number | null; thumbnailUrl: string | null; ratingAvg: number; reviewCount: number
  soldCount: number; isCustomizable: boolean; createdAt: string
  /** Task 100: the live platform campaign pinned to this product (window filtered server-side). */
  activePromotion?: {
    id: string; name: string; description: string | null; type: string; value: number
    minOrderAmount: number | null; maxDiscount: number | null; validUntil: string
  } | null
  category: { id: string; name: string; slug: string; parentId: string | null }
  supplier: { id: string; userId: string; companyName: string; slug: string; city: string; ratingAvg: number; ratingCount: number; verificationStatus: string }
  images: { id: string; imageUrl: string; sortOrder: number }[]
  priceTiers: { id: string; minQty: number; maxQty: number | null; pricePerUnit: number }[]
  variants: { id: string; variantName: string; variantValue: string; sku?:string|null; stockQuantity: number; priceOverride: number | null }[]
  videos: { id: string; videoUrl: string; thumbnailUrl: string | null; title: string | null; sortOrder: number }[]
  reviews: {
    id: string; author?:PublicReviewAuthor|null; rating: number; comment: string | null; images: string[]; verifiedPurchase: boolean; createdAt: string
    buyer: { id: string; buyerProfile: { fullName: string | null } | null }
    replies: RecordedReply[]
  }[]
}

/* ─── Tab Types ─── */
type TabId = 'details' | 'specifications' | 'certifications' | 'qa' | 'shipping' | 'reviews'

/* Task 57-b: the urgent 'Only X left' threshold is the SELLER-tuned
   products.stockAlertThreshold (schema column); null falls back to this
   platform default (same value the desktop PDP uses). */
const LOW_STOCK_THRESHOLD_DEFAULT = 5

/* Task 68-b: with more variants than this, the chips become a horizontal
   snap strip (the wrap layout would stack 3+ rows and push the buy actions
   below the fold on a phone). */
const VARIANT_SCROLL_THRESHOLD = 6

/* ─── Component ─── */

export function MobileProductDetailPage() {
  const { t } = useWebLocale()
  const { pageParams, goBack, navigate } = useNavigationStore()
  const { addItem, getItemCount } = useCartStore()
  const { getCurrencyInfo } = useCurrencyStore()
  const currency=getCurrencyInfo()
  const formatPrice=(amount:number)=>formatPurchaseDisplay(amount,currency)
  const { toggleItem, isInWishlist } = useWishlistStore()

  const [activeTab, setActiveTab] = useState<TabId>('details')
  const [justAdded, setJustAdded] = useState(false)
  const [sampleOpen, setSampleOpen] = useState(false)
  const [inquiryOpen,setInquiryOpen]=useState(false)
  const [currentImageIndex, setCurrentImageIndex] = useState(0)
  const [heroImageLoaded, setHeroImageLoaded] = useState(false)
  const [quantityText,setQuantityText]=useState("")
  const parsedQuantity=exactPurchaseQuantity(quantityText)
  const quantity=parsedQuantity??0
  const [loading, setLoading] = useState(true)
  const [product, setProduct] = useState<ApiProduct | null>(null)
  const sampleOwner=useAuthStore(s=>s.user?.userType==='buyer'?s.user.id:null)
  const sampleRecovery=useServiceRequestAttempt(sampleOwner,'sample',product?.id??'')
  const [specifications, setSpecifications] = useState<Record<string, string>>({})
  // Task 92: real certification count for the trust tab (null = not loaded yet)
  const [certCount, setCertCount] = useState<number | null>(null)
  // Task 93: real Q&A count (null = not loaded yet)
  const [qaCount, setQaCount] = useState<number | null>(null)
  // Task 67-a: the selected variant — the mobile PDP previously had NO variant
  // selector at all (variant stock pushes were ignored, the restock CTA stayed
  // product-level, cart lines carried null variants). Now at full parity with
  // the desktop PDP's semantics.
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)

  const productId = pageParams?.productId || pageParams?.id || pageParams?.slug || ''

  // ─── Recently Viewed (t291): record the product into the visitor's
  // device-local browsing history once the real product row resolves
  // (ref-guarded so live-stock re-renders don't bump the timestamp).
  const recordedViewIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (!product || recordedViewIdRef.current === product.id) return
    recordedViewIdRef.current = product.id
    recordProductView({
      id: product.id,
      name: product.name,
      price: product.basePrice,
      moq: product.moq,
      unit: product.unit,
      ratingAvg: product.ratingAvg,
      reviewCount: product.reviewCount,
      thumbnailUrl: product.thumbnailUrl,
      supplierName: product.supplier?.companyName ?? null,
      supplierVerified:
        product.supplier?.verificationStatus === 'approved' ||
        product.supplier?.verificationStatus === 'verified',
    })
  }, [product])

  useEffect(() => {
    if (!productId) {
      // No id in the URL → nothing to fetch. Clear the loader so the honest
      // "Product not found" state renders instead of a PageLoader forever
      // (t187 full-site sweep flagged this page as stuck-on-loader).
      setLoading(false)
      return
    }
    setLoading(true)
    setProduct(null)
    ;(async () => {
      try {
        const res = await fetch(`/api/products/${productId}`)
        const json = await res.json()
        if (json.success && json.data) {
          setProduct(json.data as ApiProduct)
          setQuantityText(String(json.data.moq || 1))
          setSelectedVariantId(json.data.variants?.some((v:ApiProduct["variants"][number])=>v.id===pageParams?.variantId)?pageParams.variantId:null)
          // Task 104 parity (t291): record the view server-side too — the
          // desktop PDP already does this fire-and-forget; the mobile PDP
          // silently skipped it, so buyers who only shop on their phone had
          // an EMPTY Recently Viewed page. Guest POSTs 401 and leave no
          // server history by design; failures never disturb the page.
          fetch('/api/products/recently-viewed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ productId }),
          }).catch(() => { /* buyer-scoped history is optional context, never a blocker */ })
          // Fetch specifications
          try {
            const specRes = await fetch(`/api/products/${productId}/specifications`)
            const specJson = await specRes.json()
            if (specJson.success && specJson.data?.groupedSpecifications) {
              const flat: Record<string, string> = {}
              for (const [, items] of Object.entries(specJson.data.groupedSpecifications)) {
                for (const spec of items as { specName: string; specValue: string }[]) {
                  flat[spec.specName] = spec.specValue
                }
              }
              setSpecifications(flat)
            }
          } catch { /* specs optional */ }
          // Task 92: real certification count for the trust tab label
          try {
            const certRes = await fetch(`/api/products/${productId}/certifications`)
            const certJson = await certRes.json()
            setCertCount(typeof certJson?.count === 'number' ? certJson.count : 0)
          } catch { setCertCount(0) }
          // Task 93: real Q&A count for the tab label
          try {
            const qaRes = await fetch(`/api/products/${productId}/qa`, { credentials: 'include' })
            const qaJson = await qaRes.json()
            setQaCount(typeof qaJson?.count === 'number' ? qaJson.count : 0)
          } catch { setQaCount(0) }
        }
      } catch { /* silent */ } finally {
        setLoading(false)
      }
    })()
  }, [productId])

  // ─── Real-time live stock (Task 56-c): PUBLIC product room — no token,
  // joined only while this page is mounted (the hook connects on mount,
  // disconnects on unmount). The canonical 'product:stock' event carries the
  // server's persisted after-values; only validated payloads are applied and
  // malformed ones are ignored silently. A down socket degrades gracefully:
  // the Live badge hides and the HTTP-fetched stock simply stays on screen —
  // no console errors, no crash.
  const [liveStockAt, setLiveStockAt] = useState<number | null>(null)
  const liveHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleRealtimeEvent = useCallback(
    (msg: RealtimeRoomMessage) => {
      if (msg.event !== 'product:stock' && msg.event !== 'inventory:updated') return
      const d = msg.data as Record<string, unknown> | null
      if (!d || typeof d !== 'object' || Array.isArray(d)) return
      if (typeof d.productId !== 'string' || d.productId !== productId) return
      const stock = d.stockQuantity
      if (typeof stock !== 'number' || !Number.isFinite(stock) || stock < 0) return
      // Task 67-a: a variant-scoped push updates THAT variant's row only
      // (mirrors the desktop handler) — it never lies about product-level stock.
      const variantId =
        typeof d.variantId === 'string' && d.variantId.length > 0 ? d.variantId : null
      const soldCount =
        typeof d.soldCount === 'number' && Number.isFinite(d.soldCount) && d.soldCount >= 0
          ? d.soldCount
          : null
      setProduct((prev) => {
        if (!prev) return prev
        if (variantId) {
          return {
            ...prev,
            variants: prev.variants.map((v) =>
              v.id === variantId ? { ...v, stockQuantity: stock } : v
            ),
          }
        }
        return { ...prev, stockQuantity: stock, ...(soldCount != null ? { soldCount } : {}) }
      })
      setLiveStockAt(Date.now())
      if (liveHideTimerRef.current) clearTimeout(liveHideTimerRef.current)
      liveHideTimerRef.current = setTimeout(() => setLiveStockAt(null), 4_000)
    },
    [productId]
  )

  // `connected` drives the subtle Live pulse badge; false (socket down /
  // connecting) simply hides it — static stock remains, nothing breaks.
  const { connected: liveConnected } = useRealtimeRoom(
    productId ? `product:${productId}` : '',
    { onEvent: handleRealtimeEvent }
  )

  useEffect(
    () => () => {
      if (liveHideTimerRef.current) clearTimeout(liveHideTimerRef.current)
    },
    []
  )

  // Record view in browsing history (mirror desktop PDP — mobile users were generating zero history)
  useEffect(() => {
    if (!product?.id) return
    fetch('/api/products/recently-viewed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: product.id }),
    }).catch(() => { /* fire-and-forget */ })
  }, [product?.id])

  // Determine the active price tier
  const activeTier = useMemo(() => {
    if (!product || !product.priceTiers?.length) return null
    return product.priceTiers.find(tier=>quantity>=tier.minQty&&(tier.maxQty===null||quantity<=tier.maxQty))??null
  }, [quantity, product])

  const isWishlisted = product ? isInWishlist(product.id) : false
  const cartItemCount = getItemCount()

  // ─── Task 67-a: selected variant derivations (mirrors the desktop PDP) ───
  const selectedVariant = useMemo(() => (
    selectedVariantId && product?.variants
      ? product.variants.find(v => v.id === selectedVariantId) ?? null
      : null
  ), [product, selectedVariantId])
  const selectedVariantLabel = selectedVariant
    ? `${selectedVariant.variantName}: ${selectedVariant.variantValue}`.replace(/\s+/g, ' ').trim()
    : null
  const currentVariantStock = useMemo(() => {
    if (selectedVariantId && product?.variants) {
      const variant = product.variants.find(v => v.id === selectedVariantId)
      if (variant) return Math.min(variant.stockQuantity,product.stockQuantity)
    }
    return product?.stockQuantity || 0
  }, [product, selectedVariantId])

  // Task 55-c bundle semantics (display depth only — price stays per bundle).
  const bundleSize = product?.bundleSize
  const purchaseBasis={unit:product?.unit,bundleSize}
  const basisUsable=isUsableReviewedPurchaseBasis(purchaseBasis)
  const isBundle = basisUsable&&bundleSize != null && bundleSize > 1
  const purchasingUnit=t(reviewedPurchaseUnitLabel(purchaseBasis))
  const priceUnitLabel = basisUsable?(isBundle?'bundle':product?.unit):purchasingUnit
  const moq=product?.moq||1
  const qtyStep=product?.unit==='kg'?0.5:1
  const quantityIssue=basisUsable?purchaseDraftIssue(quantityText,moq,product?.maxOrderQty,currentVariantStock):'Recorded purchase basis is unavailable. Ask the supplier to clarify the unit or pack before purchasing.'
  const variantRequired=!!product?.variants?.length&&!selectedVariant
  const canPurchase=!quantityIssue&&!variantRequired
  const canRequestQuote=basisUsable&&parsedQuantity!==null&&!variantRequired
  // CANONICAL WHOLESALE PRICING RULE (same as desktop): a variant with
  // priceOverride is priced individually (tiers do NOT apply); otherwise the
  // tier matching the current quantity applies; otherwise base price.
  const currentPrice = selectedVariant?.priceOverride != null
    ? selectedVariant.priceOverride
    : (activeTier?.pricePerUnit ?? product?.basePrice ?? 0)
  const effectivePerUnit = isBundle && bundleSize ? currentPrice / bundleSize : currentPrice
  // The strip's urgency thresholds ride the product's own setting.
  const stockAlertThreshold = product?.stockAlertThreshold ?? LOW_STOCK_THRESHOLD_DEFAULT

  const handleAddToCart = useCallback(async () => {
    if (!product || !canPurchase) return
    // t195 ACCOUNT WALL: guests cannot build a cart. Sign-in nudge, no item
    // stored — the cart is account-scoped (server sync, MOQ, checkout).
    if (!useAuthStore.getState().isAuthenticated) {
      toast.error('Sign in required', { description: 'Create a Zylod account or sign in to add products to your cart.' })
      navigate('login')
      return
    }
    if (product.variants?.length && !selectedVariant) { toast.error('Choose a product option first');return }
    if (quantity > currentVariantStock || quantity < product.moq || (product.maxOrderQty != null && quantity > product.maxOrderQty)) { toast.error('Choose an available wholesale quantity');return }
    // Task 67-a: ordering a selected variant with zero stock stays impossible.
    if (currentVariantStock === 0) {
      toast.error(selectedVariantLabel ? `${selectedVariantLabel} is out of stock` : 'Out of stock', {
        description: selectedVariantLabel
          ? `Pick another option or set a restock watch for ${selectedVariantLabel}.`
          : 'Set a restock watch to be notified when it returns.',
      })
      return
    }
    // Variant-aware cart dedupe check (the store itself merges per
    // productId::variantId — this toast mirrors that same key).
    const keyOf = (i: Pick<CartItemData, 'productId' | 'variantId'>) => `${i.productId}::${i.variantId ?? null}`
    const alreadyInCart = useCartStore.getState().items.some((i) => keyOf(i) === keyOf({ productId: product.id, variantId: selectedVariantId }))
    const item: CartItemData = {
      id: `cart-${product.id}-${selectedVariantId || 'default'}-${Date.now()}`,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      productImage: product.thumbnailUrl,
      variantId: selectedVariantId,
      variantName: selectedVariant?.variantName || null,
      variantValue: selectedVariant?.variantValue || null,
      quantity,
      unitPrice: currentPrice,
      totalPrice: currentPrice * quantity,
      moq: product.moq,
      // Honest cap: the selected variant's own stock (equals product stock
      // when no variant is chosen) — not the whole product row.
      maxOrderQty: currentVariantStock,
      supplierId: product.supplier.id,
      supplierName: product.supplier.companyName,
      supplierSlug: product.supplier.companyName.toLowerCase().replace(/\s+/g, '-'),
      unit: product.unit,
      bundleSize: product.bundleSize ?? null,
      weightKg: product.weightKg ?? null,
      priceTiers: product.priceTiers?.map(t => ({ minQty: t.minQty, maxQty: t.maxQty, pricePerUnit: t.pricePerUnit })) || [],
    }
    if (!await addItem(item)) return
    setJustAdded(true)
    setTimeout(() => setJustAdded(false), 2000)
    if (alreadyInCart) {
      toast.info('Already in your cart', { description: `${selectedVariantLabel ? `${selectedVariantLabel} — ` : ''}${product.name} — quantity updated to ${item.quantity}` })
    } else {
      toast.success('Added to cart', { description: selectedVariantLabel ? `${product.name} — ${selectedVariantLabel}` : product.name })
    }
  }, [product, quantity, selectedVariantId, selectedVariant, selectedVariantLabel, currentPrice, currentVariantStock, activeTier, addItem,canPurchase])

  const handleBuyNow=useCallback(()=>{
    if(!product||!canPurchase)return
    navigate('buy-now',{productId:product.id,quantity:String(quantity),...(selectedVariantId?{variantId:selectedVariantId}:{})})
  },[navigate,canPurchase,quantity,product,selectedVariantId])

  const handleToggleWishlist = useCallback(async () => {
    if (!product) return
    // Mirror desktop PDP: real API POST/DELETE so the action persists server-side.
    // The local store toggle still fires so the heart flips immediately.
    toggleItem({
      id: product.id,
      name: product.name,
      price: product.basePrice,
      originalPrice: product.basePrice,
      moq: product.moq,
      unit: product.unit,
      supplier: product.supplier.companyName,
      location: product.supplier.city || '—',
      category: product.category?.name || '',
      customizable: product.isCustomizable,
    })
    const isFav = isInWishlist(product.id)
    try {
      if (isFav) {
        // already favorited → user is removing
        await fetch(`/api/wishlist?productId=${encodeURIComponent(product.id)}`, { method: 'DELETE' })
      } else {
        await fetch('/api/wishlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: product.id }),
        })
      }
    } catch {
      // best-effort persistence — local state already updated
    }
  }, [product, toggleItem, isInWishlist])

  if (loading) {
    return <PageLoader />
  }

  if (!product) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-gray-900">
        <div className="text-center space-y-2">
          <Package className="h-12 w-12 mx-auto text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t("Product not found")}</p>
          <Button size="sm" variant="outline" onClick={() => navigate('home')}>Go Home</Button>
        </div>
      </div>
    )
  }

  const hasImage = product.images?.[0]?.imageUrl && !product.images[0].imageUrl.startsWith('/placeholder')
  const productImages = product.images?.map(i => i.imageUrl) || (product.thumbnailUrl ? [product.thumbnailUrl] : [])
  const specEntries = Object.entries(specifications)

  const tabs: { id: TabId; label: string }[] = [
    { id: 'details', label: 'Product Details' },
    { id: 'specifications', label: specEntries.length > 0 ? 'Specifications' : 'Details' },
    { id: 'certifications', label: `Certifications${certCount !== null ? ` (${certCount})` : ''}` },
    { id: 'qa', label: `Q&A${qaCount !== null ? ` (${qaCount})` : ''}` },
    { id: 'shipping', label: 'Shipping' },
    { id: 'reviews', label: `Reviews (${product.reviewCount || product.reviews?.length || 0})` },
  ]

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-4">
      {/* ─── 1. Fixed Header ─── */}
      <header className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-3 h-12 bg-white dark:bg-gray-900 shadow-[0_1px_4px_rgba(0,0,0,0.08)]">
        <button onClick={goBack} className="flex items-center justify-center w-11 h-11 rounded-full active:bg-gray-100 dark:bg-gray-900 transition-colors" aria-label={t("Go back")}>
          <ChevronLeft className="w-5 h-5 text-foreground" />
        </button>
        <span className="text-sm font-semibold text-foreground">{t("Product Details")}</span>
        <div className="flex items-center gap-0.5">
          <button
            onClick={async () => {
              const url = `${window.location.origin}/?page=product-detail&productId=${productId}`
              const text = `Check out ${product?.name || 'this product'} on Zylod — ${formatPrice(product?.basePrice || 0)}`
              if (navigator.share) {
                try { await navigator.share({ title: product?.name || 'Zylod Product', text, url }) } catch {}
              } else {
                try { await navigator.clipboard.writeText(url); toast.success('Link copied to clipboard!') } catch { toast.error('Could not copy the link.') }
              }
            }}
            className="flex items-center justify-center w-8 h-8 rounded-full active:bg-gray-100 dark:bg-gray-900 transition-colors"
            aria-label="Share"
          >
            <Share2 className="w-[17px] h-[17px] text-foreground" />
          </button>
          <button
            onClick={() => navigate('qr-deeplink')}
            className="flex items-center justify-center w-8 h-8 rounded-full active:bg-gray-100 dark:bg-gray-900 transition-colors"
            aria-label="QR Code"
          >
            <QrCode className="w-[17px] h-[17px] text-foreground" />
          </button>
          <button onClick={() => navigate('cart')} className="relative flex items-center justify-center w-8 h-8 rounded-full active:bg-gray-100 dark:bg-gray-900 transition-colors" aria-label={t("Cart")}>
            <ShoppingCart className="w-[17px] h-[17px] text-foreground" />
            {cartItemCount > 0 && (
              <span className="absolute top-0.5 right-0.5 min-w-[14px] h-3.5 bg-primary text-white text-[8px] font-bold rounded-full flex items-center justify-center px-0.5">
                {cartItemCount > 99 ? '99+' : cartItemCount}
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="h-12" />

      {/* ─── 2. Hero Image ─── */}
      <div className="relative bg-white dark:bg-gray-900">
        <div className="relative w-full" style={{ aspectRatio: '1/1' }}>
          {hasImage ? (
            <>
              {/* t223: shimmer behind the image — during dev-optimizer cold
                  starts (or slow networks) the box shows a loading shimmer
                  instead of an empty white void that reads as "broken". */}
              {!heroImageLoaded && (
                <div className="absolute inset-0 animate-pulse bg-gray-100 dark:bg-gray-800" aria-hidden />
              )}
              <Image
                src={productImages[currentImageIndex] || productImages[0]}
                alt={product.name}
                fill
                className="object-contain p-4"
                sizes="100vw"
                priority
                onLoad={() => setHeroImageLoaded(true)}
              />
            </>
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gray-50 dark:bg-gray-950">
              <Package className="w-16 h-16 text-gray-300" />
            </div>
          )}
        </div>
        <div className="absolute top-3 left-3 flex flex-col gap-1.5">
          {product.isCustomizable && (
            <Badge className="bg-white dark:bg-gray-900 text-foreground text-[10px] px-2 py-0.5 rounded-md border border-gray-200 dark:border-gray-800 shadow-sm">
              Customizable
            </Badge>
          )}
        </div>
        {productImages.length > 1 && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
            {productImages.map((_, i) => (
              <button key={i} onClick={() => setCurrentImageIndex(i)}
                className={`w-2 h-2 rounded-full transition-all ${i === currentImageIndex ? 'bg-primary w-4' : 'bg-gray-300'}`}
                aria-label={`Image ${i + 1}`}
              />
            ))}
          </div>
        )}
      </div>

      {/* ─── 3. Product Info ─── */}
      <div className="bg-white dark:bg-gray-900 mt-2 px-4 pt-4 pb-4">
        <div className="flex items-start gap-2">
          <h1 className="flex-1 text-lg font-bold text-foreground leading-snug break-words">{product.name}</h1>
          <button onClick={handleToggleWishlist} className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-full active:scale-95 transition-transform" aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}>
            <Heart className={`w-5 h-5 transition-colors ${isWishlisted ? 'fill-[#E53935] text-primary' : 'text-gray-400'}`} />
          </button>
        </div>

        <div className="flex items-center gap-2 mt-1.5">
          <div className="flex items-center gap-0.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Star key={i} className={`w-3.5 h-3.5 ${i < Math.floor(product.ratingAvg) ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}`} />
            ))}
          </div>
          <span className="text-xs text-muted-foreground">{product.ratingAvg} ({product.reviewCount} reviews)</span>
          <span className="text-xs text-muted-foreground">•</span>
          <span className="text-xs text-muted-foreground">{product.soldCount >= 1000 ? `${(product.soldCount / 1000).toFixed(1)}k` : product.soldCount}{" "}{t("sold")}</span>
        </div>

        {/* Task 55-c: main price + bundle semantics (the mobile page previously had no main price row) */}
        <div className="mt-3">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl font-bold text-primary" data-testid="pdp-unit-price">{!basisUsable||variantRequired?"—":formatPrice(currentPrice)}</span>
            <span className="text-xs text-muted-foreground">/ {priceUnitLabel}</span>
            {isBundle && (
              <span className="text-[10px] font-medium text-primary bg-primary/5 border border-primary/30 rounded px-1.5 py-0.5">
                1 bundle = {String(bundleSize)} {product.unit}
              </span>
            )}
          </div>
          {isBundle && !variantRequired && (
            <p className="text-[11px] text-muted-foreground mt-0.5">
              ≈ {formatPrice(effectivePerUnit)} / {product.unit} — you pay per bundle of {String(bundleSize)} {product.unit}
            </p>
          )}
        </div>

        {/* Task 56-c: live stock status strip — always visible, non-intrusive.
            Live pulse while the socket is connected, an 'Updated live' flash
            right after a push, an urgent amber 'Only X left' at/below the
            low-stock threshold and a red 'Out of stock' chip at zero.
            Task 67-a: with a variant selected, the strip reports THAT
            variant's stock (its own OOS/urgency state), never the product
            row's number — the same honesty rule as the desktop page. */}
        <div className="mt-3 flex items-center gap-2 flex-wrap" aria-live="polite">
          {liveConnected && liveStockAt === null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              {t("Live")}
            </span>
          )}
          {liveStockAt !== null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              Stock updated live
            </span>
          )}
          {!basisUsable?<span className="rounded-full border border-border bg-muted px-2 py-1 text-xs font-semibold">{t('Unavailable purchase basis')}</span>:currentVariantStock <= 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700">
              <Package className="w-3 h-3" />
              {selectedVariant ? `${selectedVariantLabel} — Out of stock` : 'Out of stock'}
            </span>
          ) : currentVariantStock <= stockAlertThreshold ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 animate-pulse">
              <AlertCircle className="w-3 h-3" />
              Only {formatQty(currentVariantStock)} {purchasingUnit} left{selectedVariant ? ` (${selectedVariantLabel})` : ''}
            </span>
          ) : selectedVariant ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-950 px-2 py-0.5 text-[10px] font-medium text-foreground">
              <Package className="w-3 h-3" />
              {selectedVariantLabel}: {formatQty(currentVariantStock)} {purchasingUnit} available
            </span>
          ) : null}
        </div>

        {/* ─── Task 67-a: variant selector (mobile parity with the desktop PDP).
            Mirrors the desktop semantics exactly: OOS variants stay SELECTABLE
            (picking one is how the buyer reaches the per-variant restock
            watch), ordering stays impossible via the button guards below. */}
        {product.variants && product.variants.length > 0 && (
          <div className="mt-4">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
              {t("Select Variant")}
              {product.variants.length > VARIANT_SCROLL_THRESHOLD && (
                <span className="ml-2 normal-case font-normal text-[10px] text-muted-foreground">swipe for more →</span>
              )}
            </h2>
            {product.variants.length > VARIANT_SCROLL_THRESHOLD ? (
              /* Task 68-b: many variants — a horizontal snap strip keeps the
                 buy actions above the fold; the half-cut next chip is the
                 scroll affordance. Few variants keep the wrap layout. */
              <div
                className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 snap-x [&::-webkit-scrollbar]:hidden [scrollbar-width:none] [-ms-overflow-style:none]"
                role="group"
                aria-label={t("Select Variant")}
              >
                {product.variants.map((variant) => {
                  const isSelected = selectedVariantId === variant.id
                  const label = `${variant.variantName}: ${variant.variantValue}`.replace(/\s+/g, ' ').trim()
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      aria-pressed={isSelected}
                      className={`shrink-0 snap-start whitespace-nowrap min-h-11 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] ${
                        isSelected
                          ? 'border-primary bg-primary text-white'
                          : 'border-gray-300 bg-white dark:bg-gray-900 text-foreground active:bg-gray-50 dark:bg-gray-950'
                      } ${variant.stockQuantity === 0 && !isSelected ? 'opacity-80' : ''}`}
                    >
                      {label}
                      {variant.priceOverride != null && (
                        <span className="ml-1">({formatPrice(variant.priceOverride)})</span>
                      )}
                      {variant.stockQuantity === 0 && (
                        <span className={`ml-1 text-[10px] ${isSelected ? 'text-white/90' : 'text-red-600'}`}>{t("(Out of stock)")}</span>
                      )}
                      {variant.stockQuantity > 0 && variant.stockQuantity <= stockAlertThreshold && (
                        <span className={`ml-1 text-[10px] ${isSelected ? 'text-white/90' : 'text-amber-600'}`}>(Only {formatQty(variant.stockQuantity)} left)</span>
                      )}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2" role="group" aria-label={t("Select Variant")}>
                {product.variants.map((variant) => {
                  const isSelected = selectedVariantId === variant.id
                  const label = `${variant.variantName}: ${variant.variantValue}`.replace(/\s+/g, ' ').trim()
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      aria-pressed={isSelected}
                      className={`max-w-full min-h-11 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] ${
                        isSelected
                          ? 'border-primary bg-primary text-white'
                          : 'border-gray-300 bg-white dark:bg-gray-900 text-foreground active:bg-gray-50 dark:bg-gray-950'
                      } ${variant.stockQuantity === 0 && !isSelected ? 'opacity-80' : ''}`}
                    >
                      <span className="truncate">{label}</span>
                      {variant.priceOverride != null && (
                        <span className="ml-1">({formatPrice(variant.priceOverride)})</span>
                      )}
                      {variant.stockQuantity === 0 && (
                        <span className={`ml-1 text-[10px] ${isSelected ? 'text-white/90' : 'text-red-600'}`}>{t("(Out of stock)")}</span>
                      )}
                      {variant.stockQuantity > 0 && variant.stockQuantity <= stockAlertThreshold && (
                        <span className={`ml-1 text-[10px] ${isSelected ? 'text-white/90' : 'text-amber-600'}`}>(Only {formatQty(variant.stockQuantity)} left)</span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Task 61 + 65 + 67-a: out-of-stock restock watch — now variant-aware
            on mobile too: the product row at zero watches the WHOLE product;
            the product in stock with the SELECTED variant at zero watches that
            exact variant. Renders only when something watchable is out. */}
        <BackInStockButton
          productId={product.id}
          productName={product.name}
          stockQuantity={product.stockQuantity}
          variantId={selectedVariant?.id ?? null}
          variantLabel={selectedVariantLabel}
          variantStock={selectedVariant ? currentVariantStock : null}
          className="w-full h-11 mt-3"
          onRequireLogin={() => {
            toast('Sign in to get a restock alert for this product')
            navigate('login')
          }}
          onSubscribed={() =>
            toast(selectedVariant && product.stockQuantity > 0
              ? `Restock watch set — we'll notify you when ${selectedVariantLabel} of ${product.name} is back`
              : `Restock watch set — we'll notify you when ${product.name} is back`)
          }
        />

        {/* Task 90: the sample rail on mobile — try one before the bulk carton */}
        <Button
          variant="outline"
          className="w-full h-11 mt-3 text-sm"
          disabled={!basisUsable&&!sampleRecovery.attempt}
          onClick={() => setSampleOpen(true)}
        >
          <PackageOpen className="w-4 h-4 mr-1.5 text-primary" />
          {t(sampleRecovery.attempt?"Recover earlier sample request":"Request a sample first")}
        </Button>

        <Button variant="outline" className="w-full min-h-11 mt-2 text-sm" disabled={!canRequestQuote} onClick={()=>navigate('quote-request',{productId:product.id,quantity:String(quantity),...(selectedVariantId?{variantId:selectedVariantId}:{})})}>
          <MessageCircle className="w-4 h-4 mr-1.5 text-primary" />{t("Request Quote")}
        </Button>

        <Button variant="outline" className="w-full min-h-11 mt-2 text-sm" onClick={()=>setInquiryOpen(true)}>{t('Ask privately about this product')}</Button>

        {/* Tiered Pricing */}
        {basisUsable&&product.priceTiers && product.priceTiers.length > 0 && (
          <div className="mt-4">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Tiered Pricing</h2>
            <div className="border border-gray-200 dark:border-gray-800 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-950 text-muted-foreground">
                    <th className="text-left px-3 py-2 font-medium">{t("Quantity")}</th>
                    <th className="text-right px-3 py-2 font-medium">Price / {priceUnitLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {product.priceTiers.map((tier, i) => {
                    const isActive=parsedQuantity!==null&&!variantRequired&&selectedVariant?.priceOverride==null&&quantity>=tier.minQty&&(tier.maxQty===null||quantity<=tier.maxQty)
                    const discountPercent = product.basePrice > 0
                      ? Math.round((1 - tier.pricePerUnit / product.basePrice) * 100)
                      : 0
                    return (
                      <tr key={i} className={`border-t border-gray-100 ${isActive ? 'bg-primary/5' : 'bg-white dark:bg-gray-900'}`}>
                        <td className="px-3 py-2.5 text-foreground">
                          {formatQty(tier.minQty)}{tier.maxQty === null ? '+' : `-${formatQty(tier.maxQty)}`} {isBundle ? 'bundles' : product.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="font-semibold text-foreground">{formatPrice(tier.pricePerUnit)}</span>
                          {discountPercent > 0 && (
                            <span className="ml-1.5 text-[10px] font-medium text-green-800 bg-green-50 dark:text-green-300 dark:bg-green-950 px-1.5 py-0.5 rounded">
                              {discountPercent}% OFF
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ─── Task 100: platform promotion banner (automatic at checkout) ─── */}
        {product.activePromotion && (
          <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5">
            <BadgePercent className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-emerald-800">
                {product.activePromotion.name} — {product.activePromotion.type === 'percentage'
                  ? `${product.activePromotion.value}% off`
                  : `৳${product.activePromotion.value.toLocaleString()} off`}
              </p>
              <p className="text-emerald-700/80 mt-0.5 leading-relaxed">
                Applied automatically at checkout — before any coupon code. The receipt shows the exact ৳ saved.
                {product.activePromotion.minOrderAmount != null
                  ? ` Applies from ৳${product.activePromotion.minOrderAmount.toLocaleString()} of this item.`
                  : ''}
                {' '}Ends {new Date(product.activePromotion.validUntil).toLocaleDateString('en-GB')}.
              </p>
            </div>
          </div>
        )}

        {/* ─── Product Videos (only when the supplier uploaded real ones) ─── */}
        {product.videos && product.videos.length > 0 && (
          <div className="mt-4">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{t("Product Videos")}</h2>
            <div className="space-y-3">
              {product.videos.map((video) => (
                <div key={video.id}>
                  <video
                    controls
                    preload="metadata"
                    playsInline
                    poster={video.thumbnailUrl || undefined}
                    src={video.videoUrl}
                    className="w-full aspect-video bg-gray-100 dark:bg-gray-900 rounded-lg"
                    aria-label={video.title || `Product video for ${product.name}`}
                  />
                  {video.title && <p className="text-[11px] text-muted-foreground mt-1">{video.title}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Exact amount in the actual purchasing unit, with a raw Bengali or Latin input. */}
        <div className="mt-4 space-y-2">
          <label htmlFor="pdp-mobile-purchase-qty" className="text-sm font-semibold block">{t("Quantity")} ({purchasingUnit}) · {t("MOQ:")} {formatQty(moq)}</label>
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="flex items-center border border-border rounded-lg overflow-hidden">
              <button type="button" disabled={!basisUsable||parsedQuantity===null||!!purchaseDraftIssue(stepPurchaseQuantity(quantity,-qtyStep),moq,product.maxOrderQty,currentVariantStock)}
                onClick={()=>setQuantityText(String(stepPurchaseQuantity(quantity,-qtyStep)))} className="w-11 h-11 grid place-items-center text-foreground disabled:opacity-40" aria-label={t("Decrease quantity")}>
                <Minus className="w-4 h-4" />
              </button>
              <input id="pdp-mobile-purchase-qty" inputMode="decimal" value={quantityText} disabled={!basisUsable} onChange={e=>setQuantityText(e.target.value)}
                className="w-20 h-11 text-center font-semibold text-foreground border-x border-border bg-background focus-visible:ring-2 focus-visible:ring-primary"
                aria-invalid={!!quantityIssue} aria-describedby={quantityIssue?"pdp-mobile-qty-error":undefined}/>
              <button type="button" disabled={!basisUsable||parsedQuantity===null||!!purchaseDraftIssue(stepPurchaseQuantity(quantity,qtyStep),moq,product.maxOrderQty,currentVariantStock)}
                onClick={()=>setQuantityText(String(stepPurchaseQuantity(quantity,qtyStep)))} className="w-11 h-11 grid place-items-center text-foreground disabled:opacity-40" aria-label={t("Increase quantity")}>
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">{t("Goods subtotal")}</p>
              <p data-testid="pdp-goods-total" className="font-bold text-base">{canPurchase?formatPrice(currentPrice*quantity):"—"}</p>
            </div>
          </div>
          {canPurchase&&currency.code!=="BDT"&&<p className="text-xs text-muted-foreground">{t("Actual goods amount (BDT)")}: {formatSettlementBdt(currentPrice*quantity)}</p>}
          {quantityIssue&&<p id="pdp-mobile-qty-error" role="alert" className="text-sm text-destructive">{t(quantityIssue)}</p>}
          {variantRequired&&<p className="text-sm text-muted-foreground">{t("Choose a specific product option before purchasing.")}</p>}
        </div>

        {/* Task 129: real size reference — lazy dialog from the live endpoint */}
        <div className="mt-2 flex justify-end">
          <SizeGuideButton productId={productId} className="min-h-11 px-2.5" />
        </div>

        {/* Action Buttons */}
        <div className="mt-4 space-y-2">
          {/* Task 134 REAL FIX: the old button navigated to 'chat-detail' with
              conversationId = product.supplier.id — a supplierProfile id where
              the thread expects a CONVERSATION id, so the thread 403'd forever.
              The platform convention (supplier profile pages, line-1248 flows)
              passes supplierId + productId and the chat page auto-creates (or
              reuses) the real conversation. */}
          {product?.supplier?.id && (
            <button
              onClick={() => navigate('chat-detail', {
                supplierId: product.supplier.id,
                productId: product.id,
                supplierName: product.supplier.companyName,
              })}
              className="w-full min-h-11 flex items-center justify-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 text-xs font-semibold text-primary active:bg-primary/10 transition-colors"
              data-testid="mobile-message-supplier"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Message Supplier
            </button>
          )}
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              className="flex-1 min-h-11 border-primary text-primary hover:bg-primary/5 text-sm font-semibold disabled:opacity-50"
              onClick={handleAddToCart}
              disabled={!canPurchase}
            >
              {justAdded ? (
                <><CheckCircle2 className="w-4 h-4 mr-1.5" />In Cart ✓</>
              ) : (
                <><ShoppingCart className="w-4 h-4 mr-1.5" />{t("Add to Cart")}</>
              )}
            </Button>
            <Button
              className="flex-[1.5] min-h-11 bg-primary hover:bg-primary/90 text-white text-sm font-semibold disabled:opacity-50"
              onClick={handleBuyNow}
              disabled={!canPurchase}
            >
              {t("Buy Now")}
            </Button>
          </div>
        </div>
      </div>

      {/* ─── 4. Tabs ─── */}
      <div className="bg-white dark:bg-gray-900 mt-2">
        <div className="flex border-b border-gray-200 dark:border-gray-800 overflow-x-auto scrollbar-hide">
          {tabs.map(tab => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className={`relative flex-shrink-0 px-3 py-3 text-xs font-medium whitespace-nowrap transition-colors ${activeTab === tab.id ? 'text-primary' : 'text-muted-foreground'}`}
            >
              {tab.label}
              {activeTab === tab.id && (
                <motion.div layoutId="tab-underline" className="absolute bottom-0 left-3 right-3 h-0.5 bg-primary rounded-full" />
              )}
            </button>
          ))}
        </div>

        <div className="px-4 py-4">
          <AnimatePresence mode="wait">
            {activeTab === 'details' && (
              <motion.div key="details" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                <p className="text-sm text-muted-foreground leading-relaxed">{product.description || 'No description available.'}</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="bg-gray-50 dark:bg-gray-950 rounded-lg p-3">
                    <p className={`text-[10px] uppercase tracking-wide ${product.stockQuantity <= 0 ? 'text-red-600' : 'text-muted-foreground'}`}>
                      {product.stockQuantity <= 0 ? 'Out of Stock' : 'In Stock'}
                    </p>
                    <p className={`text-sm font-semibold mt-0.5 ${
                      product.stockQuantity <= 0
                        ? 'text-red-600'
                        : product.stockQuantity <= (product.stockAlertThreshold ?? LOW_STOCK_THRESHOLD_DEFAULT)
                          ? 'text-amber-600'
                          : 'text-foreground'
                    }`}>
                      {formatQty(product.stockQuantity)} {purchasingUnit}
                    </p>
                    {liveStockAt !== null && product.stockQuantity > 0 && (
                      <p className="text-[10px] text-emerald-600 mt-1 flex items-center gap-1">
                        <span className="inline-block h-1 w-1 animate-pulse rounded-full bg-emerald-500" />
                        Updated live
                      </p>
                    )}
                  </div>
                  <div className="bg-gray-50 dark:bg-gray-950 rounded-lg p-3">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Min. Order</p>
                    <p className="text-sm font-semibold text-foreground mt-0.5">{product.moq} {purchasingUnit}</p>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'specifications' && (
              <motion.div key="specifications" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                {specEntries.length > 0 ? (
                  <div className="divide-y divide-gray-100 dark:divide-gray-800">
                    {specEntries.map(([key, value]) => (
                      <div key={key} className="flex justify-between py-2.5">
                        <span className="text-xs text-muted-foreground">{key}</span>
                        <span className="text-xs font-medium text-foreground text-right max-w-[60%]">{value}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground text-center py-4">No specifications available.</p>
                )}
              </motion.div>
            )}

            {activeTab === 'certifications' && (
              <motion.div key="certifications" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                <ProductCertifications productId={productId} />
              </motion.div>
            )}

            {activeTab === 'qa' && (
              <motion.div key="qa" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                <ProductQas productId={productId} />
              </motion.div>
            )}

            {activeTab === 'shipping' && (
              <motion.div key="shipping" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                <PdpDeliveryInformation productId={product.id} supplierName={product.supplier?.companyName} weightKg={product.weightKg} bundleSize={product.bundleSize} unit={product.unit} quantity={canRequestQuote?quantity:undefined} variantId={selectedVariantId}/>
              </motion.div>
            )}

            {activeTab === 'reviews' && (
              <motion.div key="reviews" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                <div className="flex items-center gap-4 mb-4">
                  <div className="text-center">
                    <p className="text-3xl font-bold text-foreground">{product.ratingAvg}</p>
                    <div className="flex items-center gap-0.5 mt-1">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star key={i} className={`w-3 h-3 ${i < Math.floor(product.ratingAvg) ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}`} />
                      ))}
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{product.reviewCount} reviews</p>
                  </div>
                </div>
                <Separator className="mb-3" />
                <div className="space-y-3">
                  {(product.reviews || []).length > 0 ? (
                    product.reviews.map(review => (
                      <div key={review.id} className="bg-gray-50 dark:bg-gray-950 rounded-lg p-3">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">
                            {(review.buyer?.buyerProfile?.fullName || 'A').charAt(0).toUpperCase()}
                          </div>
                          <div className="flex-1">
                            <p className="text-xs font-medium text-foreground">{recordedAuthorName(review.author,review.buyer)||t('Buyer')}</p>
                            <div className="flex items-center gap-1">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <Star key={i} className={`w-2.5 h-2.5 ${i < review.rating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}`} />
                              ))}
                              <span className="text-[10px] text-muted-foreground ml-1">{new Date(review.createdAt).toLocaleDateString()}</span>
                            </div>
                          </div>
                        </div>
                        {review.images && review.images.length > 0 && (
                          <div className="flex gap-2 mt-2 overflow-x-auto">
                            {review.images.map((img, i) => (
                               
                              <ReviewMediaPreview key={i} url={img} className={'rounded-lg shrink-0 '+(reviewMediaKind(img)==='video'?'h-28 w-40':'h-24 w-24')} />
                            ))}
                          </div>
                        )}
                        {review.comment && <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{review.comment}</p>}
                        {review.verifiedPurchase && <p className="text-[10px] text-green-800 dark:text-green-300 mt-1">✓ Verified purchase</p>}
                        {review.replies?.length > 0&&<div className="rounded-xl border border-border bg-muted/40 p-3 mt-3 space-y-2">
                          <p className="text-xs font-semibold">{t('Recorded replies')}</p>
                          {review.replies.map(reply=><RecordedReviewReply key={reply.id} reply={reply}/>)}
                        </div>}
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-6">
                      <Star className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                      <p className="text-xs text-muted-foreground">{t("No reviews yet. Be the first to review this product!")}</p>
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* ─── Related Products Rail (Task 129: real endpoint, honest no-op when empty) ─── */}
      <div className="bg-white dark:bg-gray-900 mt-2 px-4 py-4">
        <RelatedProductsRail productId={productId} />
        {/* ─── Recently Viewed (t291: this visitor's own history — renders nothing until a history exists) ─── */}
        <RecentlyViewedRail excludeId={productId} className="mt-5" />
      </div>

      {/* ─── 5. Supplier Section ─── */}
      <div className="bg-white dark:bg-gray-900 mt-2 px-4 py-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
            <Store className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-semibold text-foreground truncate">{product.supplier.companyName}</p>
              {product.supplier.verificationStatus === 'approved' && (
                <span className="inline-flex text-emerald-800 dark:text-emerald-300" aria-label={t("Verified Supplier")} title={t("Verified Supplier")}><CheckCircle2 className="size-4" aria-hidden="true"/><span className="sr-only">{t("Verified Supplier")}</span></span>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground">{product.supplier.city || '—'}</p>
          </div>
          <Button variant="outline" size="sm" className="text-primary border-primary hover:bg-primary/5 text-xs h-7"
            onClick={() => navigate('supplier-storefront', { supplierId: product.supplier.id })}>
            Visit Store
          </Button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="bg-gray-50 dark:bg-gray-950 rounded-lg p-2 text-center">
            <p className="text-xs font-bold text-foreground">{product.supplier.ratingAvg}</p>
            <p className="text-[10px] text-muted-foreground">{t("Rating")}</p>
          </div>
          <div className="bg-gray-50 dark:bg-gray-950 rounded-lg p-2 text-center">
            <p className="text-xs font-bold text-foreground">{product.supplier.ratingCount}</p>
            <p className="text-[10px] text-muted-foreground">Reviews</p>
          </div>
          <div className="bg-gray-50 dark:bg-gray-950 rounded-lg p-2 text-center">
            <p className="text-xs font-bold text-foreground">{product.reviewCount}</p>
            <p className="text-[10px] text-muted-foreground">{t("Products")}</p>
          </div>
        </div>
      </div>

      <div className="h-4" />

      {/* Task 90: sample rail dialog (mounted at page tail like the
          desktop PDP; the CTA button above toggles it) */}
      <InquiryRequestDialog open={inquiryOpen} onOpenChange={setInquiryOpen} supplierName={product.supplier?.companyName} product={{id:product.id,name:product.name,unit:product.unit,bundleSize:product.bundleSize}}/>
      <SampleRequestDialog
        open={sampleOpen}
        onOpenChange={setSampleOpen}
        productId={product.id}
        productName={product.name}
        unit={product.unit}
        moq={product.moq}
                  bundleSize={product.bundleSize}
                  variants={product.variants}
                  selectedVariantId={selectedVariantId}
      />
    </div>
  )
}