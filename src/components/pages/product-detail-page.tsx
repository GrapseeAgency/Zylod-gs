'use client'

import { useWebLocale } from '@/lib/web-locale'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import {purchaseDraftIssue,formatPurchaseDisplay,stepPurchaseQuantity} from '@/lib/purchase-display'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {isUsableReviewedPurchaseBasis,reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import {PdpDeliveryInformation} from '@/components/product/pdp-delivery-information'
import {ReviewMediaPreview} from '@/components/reviews/review-media-preview'
import {RecordedReviewReply,recordedAuthorName,type PublicReviewAuthor,type RecordedReply} from '@/components/reviews/recorded-review-reply'
import {reviewMediaKind} from '@/components/reviews/review-draft'
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { motion } from 'framer-motion'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageLoader } from '@/components/ui/page-loader'
import { Carousel, CarouselContent, CarouselItem, CarouselPrevious, CarouselNext } from '@/components/ui/carousel'
import { Label } from '@/components/ui/label'
import { useNavigationStore } from '@/store/navigation-store'
import { useCartStore, CartItemData } from '@/store/cart-store'
import { useAuthStore } from '@/store/auth-store'
import { useCurrencyStore } from '@/store/currency-store'
import { useToast } from '@/hooks/use-toast'
import { useIsMobile } from '@/hooks/use-mobile'
import { useRealtimeRoom, type RealtimeRoomMessage } from '@/hooks/use-realtime-room'
import { MobileProductDetailPage } from '@/components/mobile/mobile-product-detail-page'
import { ProductQRCodeDialog } from '@/components/shared/product-qr-code'
import { ProductShareDialog } from '@/components/shared/product-share-dialog'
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
  ShoppingCart, Package, Star, Heart, ChevronLeft,
  Truck, Shield, MessageSquare, Minus, Plus, ArrowRight,
  Store, Database, AlertCircle, Clock,
  MapPin, Globe, Factory, Percent,
  Tag, Phone, ChevronRight,
  Zap, CircleCheck, X,
  Building2, TrendingDown, Info,
  Navigation, User, Loader2, ExternalLink, RefreshCw, Edit,
  ShieldAlert, ShieldCheck, AlertTriangle, PackageOpen, BadgePercent,
} from 'lucide-react'

/* Order-confirmation/tracking types removed with the inline one-click order
   dialog — buying now routes through the buy-now page (auth gate + address
   selection + server-priced order) and tracking lives on track-order. */

/* ─── API types (camelCase, matching GET /api/products/[id]) ─── */

interface PriceTier {
  id: string
  minQty: number
  maxQty: number | null
  pricePerUnit: number
}

interface ProductImage {
  id: string
  imageUrl: string
  altText: string | null
  sortOrder: number
}

interface ProductVariant {
  id: string
  variantName: string
  variantValue: string
  sku: string | null
  stockQuantity: number
  priceOverride: number | null
}

interface ProductVideo {
  id: string
  videoUrl: string
  thumbnailUrl: string | null
  title: string | null
  sortOrder: number
}

/**
 * Task 80-b: an honest video player. A <video> element only plays DIRECT
 * media streams — a pasted YouTube/Drive PAGE link (or a dead file) renders
 * as a silent black box otherwise. On error the player swaps itself for the
 * truth: what failed, plus a way out (open the source in a new tab).
 */
function VideoPlayer({ video, productName }: { video: ProductVideo; productName: string }) {
  const { t } = useWebLocale()
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div className="space-y-1" data-video-failed>
        <div className="w-full aspect-video bg-muted rounded-xl border border-dashed border-muted-foreground/30 flex flex-col items-center justify-center gap-2 p-4 text-center">
          <AlertTriangle className="h-5 w-5 text-amber-500" aria-hidden />
          <p className="text-xs font-semibold">This video can&apos;t be played in the browser player</p>
          <p className="text-[11px] text-muted-foreground">
            The link is not a direct video stream (or the file is gone).
          </p>
          <a
            href={video.videoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-primary underline underline-offset-2"
          >
            Open the source in a new tab
          </a>
        </div>
        {video.title && <p className="text-xs text-muted-foreground">{video.title}</p>}
      </div>
    )
  }
  return (
    <div className="space-y-1">
      <video
        controls
        preload="metadata"
        playsInline
        poster={video.thumbnailUrl || undefined}
        src={video.videoUrl}
        className="w-full aspect-video bg-muted rounded-xl object-cover"
        aria-label={video.title || `Product video for ${productName}`}
        onError={() => setFailed(true)}
      />
      {video.title && <p className="text-xs text-muted-foreground">{video.title}</p>}
    </div>
  )
}

interface ReviewData {
  author?:PublicReviewAuthor|null
  replies?:RecordedReply[]
  images?: string[]
  verifiedPurchase?: boolean
  id: string
  rating: number
  comment: string
  createdAt: string
  buyer: { id: string; buyerProfile: { fullName: string } }
}

interface ProductData {
  id: string
  name: string
  slug: string
  description: string | null
  brand: string | null
  unit: string
  bundleSize: number | null
  /** Task 95: kg per ONE purchasable unit — feeds the checkout courier quote. */
  weightKg: number | null
  basePrice: number
  moq: number
  maxOrderQty: number | null
  stockQuantity: number
  /** Task 57-b: seller-tuned low-stock urgency threshold (null = platform default 5). */
  stockAlertThreshold: number | null
  thumbnailUrl: string | null
  ratingAvg: number
  reviewCount: number
  isActive: boolean
  isApproved: boolean
  categoryId: string
  supplierId: string
  category: { id: string; name: string; slug: string; parentId: string | null }
  supplier: { id: string; userId: string; companyName: string; ratingAvg: number; ratingCount: number; verificationStatus: string }
  priceTiers: PriceTier[]
  images: ProductImage[]
  variants: ProductVariant[]
  videos: ProductVideo[]
  reviews: ReviewData[]
  /** Task 100: the live platform campaign pinned to this product (window filtered server-side). */
  activePromotion?: {
    id: string
    name: string
    description: string | null
    type: string
    value: number
    minOrderAmount: number | null
    maxDiscount: number | null
    validUntil: string
  } | null
  createdAt: string
}

/* ─── Helper: Stock Status ───
    Task 57-b: the threshold is the SELLER-tuned products.stockAlertThreshold
    (nullable schema column); null falls back to this platform default. */
const LOW_STOCK_THRESHOLD_DEFAULT = 5

function getStockStatus(stock: number, maxStock: number, threshold: number = LOW_STOCK_THRESHOLD_DEFAULT) {
  const ratio = maxStock > 0 ? stock / maxStock : 0
  if (stock === 0) return { label: 'Out of Stock', color: 'text-red-800', bg: 'bg-red-50', barColor: 'bg-red-500', urgency: false }
  if (stock <= threshold || ratio < 0.2) return { label: `Only ${formatQty(stock)} left!`, color: 'text-amber-800', bg: 'bg-amber-50', barColor: 'bg-amber-500', urgency: true }
  if (ratio < 0.5) return { label: 'Low Stock', color: 'text-yellow-600', bg: 'bg-yellow-50', barColor: 'bg-yellow-500', urgency: false }
  return { label: 'In Stock', color: 'text-green-800', bg: 'bg-green-50', barColor: 'bg-green-500', urgency: false }
}

/* ─── Task 55-c bundle display helpers ───
   Quantities are unit-bearing decimals — format with toLocaleString, never
   parseInt the decimals away (e.g. 2.5 stays 2.5). */
function formatQty(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}


/* ─── Main Component ─── */

/* ─── Mobile redirect wrapper ─── */
export function ProductDetailPage() {
  const isMobile = useIsMobile()

  if (isMobile === undefined) {
    return <PageLoader />
  }

  if (isMobile) {
    return <MobileProductDetailPage />
  }

  return <DesktopProductDetailPage />
}

/* ─── Desktop Product Detail Page (original) ─── */
function DesktopProductDetailPage() {
  const { t } = useWebLocale()
  const { navigate, pageParams } = useNavigationStore()
  const { addItem } = useCartStore()
  const { getCurrencyInfo } = useCurrencyStore()
  const currency=getCurrencyInfo()
  const formatPrice=(amount:number)=>formatPurchaseDisplay(amount,currency)
  const { toast } = useToast()

  // State
  const [loading, setLoading] = useState(true)
  const [product, setProduct] = useState<ProductData | null>(null)
  const sampleOwner=useAuthStore(s=>s.user?.userType==='buyer'?s.user.id:null)
  const sampleRecovery=useServiceRequestAttempt(sampleOwner,'sample',product?.id??'')
  const [specifications, setSpecifications] = useState<Record<string, Array<{ specName: string; specValue: string }>>>({})
  // Task 92: real certification count for the trust tab (null = not loaded yet)
  const [certCount, setCertCount] = useState<number | null>(null)
  // Task 93: real Q&A count for the ask-a-question tab (null = not loaded yet)
  const [qaCount, setQaCount] = useState<number | null>(null)
  const [quantityText,setQuantityText]=useState("")
  const parsedQuantity=exactPurchaseQuantity(quantityText)
  const quantity=parsedQuantity??0
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState('details')
  const [addedToCart, setAddedToCart] = useState(false)
  const [wishlist, setWishlist] = useState(false)
  const [wishlistLoading, setWishlistLoading] = useState(false)

  // Task 90: sample rail dialog
  const [sampleOpen, setSampleOpen] = useState(false)
  const [inquiryOpen,setInquiryOpen]=useState(false)

  // Sticky Buy Now bar visibility
  const [showStickyBar, setShowStickyBar] = useState(false)
  const buyButtonRef = useRef<HTMLDivElement | null>(null)

  const productId = pageParams.productId || pageParams.id || pageParams.slug || ''

  useEffect(() => {
    async function fetchProduct() {
      if (!productId) {
        setLoading(false)
        return
      }

      setLoading(true)
      setProduct(null)
      try {
        const res = await fetch(`/api/products/${productId}`)
        if (!res.ok) throw new Error('Failed to load product')
        const result = await res.json()
        if (!result.success || !result.data) throw new Error('Product not found')

        setProduct(result.data as ProductData)
        setQuantityText(String(result.data.moq || 1))
        setSelectedVariantId(result.data.variants?.some((v:ProductVariant)=>v.id===pageParams.variantId)?pageParams.variantId:null)

        // Task 104: record the view server-side (browsingHistory) so the
        // Recently Viewed page reflects real browsing. Fire-and-forget: a
        // guest's POST 401s and simply leaves no server history — the rail
        // is buyer-scoped by design; a failure here must never disturb the
        // product page itself.
        fetch('/api/products/recently-viewed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ productId }),
        }).catch(() => { /* buyer-scoped history is optional context, never a blocker */ })

        // Fetch detailed specifications for the Specifications tab
        const specRes = await fetch(`/api/products/${productId}/specifications`)
        if (specRes.ok) {
          const specResult = await specRes.json()
          if (specResult.success && specResult.data?.groupedSpecifications) {
            setSpecifications(specResult.data.groupedSpecifications)
          }
        }

        // Task 92: real certification count for the trust tab label
        fetch(`/api/products/${productId}/certifications`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => setCertCount(typeof j?.count === 'number' ? j.count : 0))
          .catch(() => setCertCount(0))

        // Task 93: real Q&A count for the tab label
        fetch(`/api/products/${productId}/qa`, { credentials: 'include' })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => setQaCount(typeof j?.count === 'number' ? j.count : 0))
          .catch(() => setQaCount(0))
      } catch {
        // Silently handle errors
      } finally {
        setLoading(false)
      }
    }

    fetchProduct()
  }, [productId])

  const moq = product?.moq || 1
  const qtyStep = product?.unit === "kg" ? 0.5 : 1

  // ─── Recently Viewed (t291): record this product into the visitor's
  // device-local browsing history once the real product row resolves.
  // The ref guard prevents re-recording on live-stock re-renders (the
  // product object identity changes on socket updates; the id does not).
  // Guests get history too — the store is device-local by design.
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

  // ─── Real-time stock (Task 51-a + Task 56-c): PUBLIC product room — no
  // token needed, joined only while this page is mounted (the hook connects
  // on mount and disconnects on unmount). Two events update the stock card:
  //   inventory:updated — seller inventory quick-edits (absolute after + delta)
  //   product:stock     — canonical availability event {productId,
  //                       stockQuantity, unit, bundleSize, inStock, soldCount?}
  //                       from inventory edits, product edits, orders and RFQ
  //                       conversions
  // Only the payload's absolute fields are applied (stockQuantity is the
  // server's persisted after-value; applying delta too would double-count).
  // Malformed payloads are ignored silently; a down socket just means the
  // static HTTP-fetched stock stays on screen — never an error, never a crash.
  const [liveStockAt, setLiveStockAt] = useState<number | null>(null)
  const liveHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleRealtimeEvent = useCallback(
    (msg: RealtimeRoomMessage) => {
      if (msg.event !== 'inventory:updated' && msg.event !== 'product:stock') return
      const d = msg.data as Record<string, unknown> | null
      if (!d || typeof d !== 'object' || Array.isArray(d)) return
      if (typeof d.productId !== 'string' || d.productId !== productId) return
      const stock = d.stockQuantity
      if (typeof stock !== 'number' || !Number.isFinite(stock) || stock < 0) return
      const variantId =
        typeof d.variantId === 'string' && d.variantId.length > 0 ? d.variantId : null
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
        return { ...prev, stockQuantity: stock }
      })
      setLiveStockAt(Date.now())
      if (liveHideTimerRef.current) clearTimeout(liveHideTimerRef.current)
      liveHideTimerRef.current = setTimeout(() => setLiveStockAt(null), 4_000)
    },
    [productId]
  )

  // `connected` drives the persistent Live badge; false (socket down /
  // connecting) simply hides it and leaves the last known stock on screen.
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

  // ─── Sticky Buy Now Bar: Show when main buy button is scrolled past ───
  useEffect(() => {
    const handleScroll = () => {
      if (!buyButtonRef.current) return
      const rect = buyButtonRef.current.getBoundingClientRect()
      // Show sticky bar when the buy button area is above the viewport
      setShowStickyBar(rect.bottom < 0)
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  // Wishlist toggle handler
  const handleWishlistToggle = async () => {
    const currentProductId = product?.id || ''
    setWishlistLoading(true)
    try {
      if (wishlist) {
        // DELETE reads productId from query string (per /api/wishlist route.ts), not body.
        const res = await fetch(`/api/wishlist?productId=${encodeURIComponent(currentProductId)}`, {
          method: 'DELETE',
        })
        const data = await res.json()
        if (data.success) {
          setWishlist(false)
          toast({ title: 'Removed from Wishlist', description: `${productName} removed from your wishlist` })
        } else {
          toast({ title: 'Could not remove', description: data.error || 'Please try again', variant: 'destructive' })
        }
      } else {
        const res = await fetch('/api/wishlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: currentProductId }),
        })
        const data = await res.json()
        if (data.success) {
          setWishlist(true)
          toast({ title: 'Added to Wishlist', description: `${productName} added to your wishlist` })
        }
      }
    } catch {
      // Fallback: just toggle local state
      setWishlist(!wishlist)
      toast({ title: wishlist ? 'Removed from Wishlist' : 'Added to Wishlist', description: `${productName} ${wishlist ? 'removed from' : 'added to'} your wishlist` })
    } finally {
      setWishlistLoading(false)
    }
  }

  // Current selected variant stock
  const currentVariantStock = useMemo(() => {
    if (selectedVariantId && product?.variants) {
      const variant = product.variants.find(v => v.id === selectedVariantId)
      if (variant) return Math.min(variant.stockQuantity,product.stockQuantity)
    }
    return product?.stockQuantity || 0
  }, [product, selectedVariantId])

  // Task 65: the selected variant row itself — feeds the per-variant restock
  // watch CTA (watch THIS variant when it alone is out of stock).
  const selectedVariant = useMemo(() => (
    selectedVariantId && product?.variants
      ? product.variants.find(v => v.id === selectedVariantId) ?? null
      : null
  ), [product, selectedVariantId])
  const selectedVariantLabel = selectedVariant
    ? `${selectedVariant.variantName}: ${selectedVariant.variantValue}`.replace(/\s+/g, ' ').trim()
    : null

  // Calculate applicable price — CANONICAL WHOLESALE PRICING RULE:
  // a variant with priceOverride is priced individually (tiers do NOT
  // apply); otherwise the tier matching the current quantity applies;
  // otherwise the product's base price.
  const getApplicablePrice = () => {
    if (!product) return 0
    const selectedVariant = selectedVariantId && product.variants
      ? product.variants.find(v => v.id === selectedVariantId)
      : null
    if (selectedVariant && selectedVariant.priceOverride != null) {
      return selectedVariant.priceOverride
    }
    let price = product.basePrice
    if (product.priceTiers && product.priceTiers.length > 0) {
      for (const tier of product.priceTiers) {
        if (quantity >= tier.minQty && (tier.maxQty === null || quantity <= tier.maxQty)) {
          price = tier.pricePerUnit
          break
        }
      }
    }
    return price
  }

  const applicablePrice = getApplicablePrice()
  const totalPrice = applicablePrice * quantity
  const basePrice = product?.basePrice || 0
  const savingsPercent = basePrice > 0 ? Math.round(((basePrice - applicablePrice) / basePrice) * 100) : 0
  // Task 130 honest-numbers fix: the Trust tile's "Up to X% off" must state the
  // REAL maximum a buyer can reach across the WHOLE tier ladder — not the
  // savings at the current quantity, which is 0% at MOQ and made the tile
  // claim "Up to 0% off" on products whose tiers DO discount at volume.
  const maxSavingsPercent = useMemo(() => {
    if (basePrice <= 0) return 0
    let max = 0
    for (const tier of product?.priceTiers ?? []) {
      const pct = Math.round(((basePrice - tier.pricePerUnit) / basePrice) * 100)
      if (pct > max) max = pct
    }
    return max
  }, [product?.priceTiers, basePrice])
  const unit = product?.unit ?? ''
  // Task 55-c bundle semantics: bundleSize > 1 ⇒ the price is PER BUNDLE and
  // the effective per-unit kom-dam price is displayed next to it. Pricing
  // math itself does NOT change — display depth only.
  const bundleSize = product?.bundleSize
  const purchaseBasis={unit,bundleSize}
  const basisUsable=isUsableReviewedPurchaseBasis(purchaseBasis)
  const isBundle = basisUsable&&bundleSize != null && bundleSize > 1
  const purchasingUnit=t(reviewedPurchaseUnitLabel(purchaseBasis))
  const priceUnitLabel = basisUsable?(isBundle?'bundle':unit):purchasingUnit
  const quantityIssue=basisUsable?purchaseDraftIssue(quantityText,moq,product?.maxOrderQty,currentVariantStock):'Recorded purchase basis is unavailable. Ask the supplier to clarify the unit or pack before purchasing.'
  const variantRequired=!!product?.variants?.length&&!selectedVariant
  const canPurchase=!quantityIssue&&!variantRequired
  const canRequestQuote=basisUsable&&parsedQuantity!==null&&!variantRequired
  const effectivePerUnit = isBundle && bundleSize ? applicablePrice / bundleSize : applicablePrice
  const maxStock = product?.stockQuantity || 0
  // Task 57-b: the seller's own threshold drives the urgent state; the
  // platform default (5) applies when the seller never tuned one.
  const stockAlertThreshold = product?.stockAlertThreshold ?? LOW_STOCK_THRESHOLD_DEFAULT
  const stockStatus = getStockStatus(currentVariantStock, maxStock, stockAlertThreshold)
  const deliveryDays = null

  const handleAddToCart = async () => {
    if (!product || !canPurchase) return
    // t195 ACCOUNT WALL: the cart is account-scoped (server-synced, MOQ
    // enforcement, order history). A guest tapping Add to Cart gets the
    // sign-in nudge — the item is NOT stored, so no ghost cart survives a
    // later login and nothing can silently ride into checkout.
    if (!useAuthStore.getState().isAuthenticated) {
      toast({ title: 'Sign in required', description: 'Create a Zylod account or sign in to add products to your cart.' })
      navigate('login')
      return
    }
    const selectedVariant = selectedVariantId && product.variants
      ? product.variants.find(v => v.id === selectedVariantId)
      : null
    if (product.variants?.length && !selectedVariant) { toast({title:'Choose a product option first'});return }

    const added = await addItem({
      id: `cart-${product.id}-${selectedVariantId || 'default'}-${Date.now()}`,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      productImage: product.thumbnailUrl,
      variantId: selectedVariantId,
      variantName: selectedVariant?.variantName || null,
      variantValue: selectedVariant?.variantValue || null,
      quantity,
      unitPrice: applicablePrice,
      totalPrice,
      moq: product.moq,
      maxOrderQty: product.maxOrderQty,
      supplierId: product.supplier.id,
      supplierName: product.supplier.companyName,
      // supplierProfiles has no slug column — honest empty, never invented.
      supplierSlug: '',
      unit: product.unit,
      // Task 55-c: bundle display depth for the cart line label.
      bundleSize: product.bundleSize ?? null,
      // Task 95: per-unit weight — checkout quotes courier rates from it.
      weightKg: product.weightKg ?? null,
      priceTiers: product.priceTiers?.map(t => ({
        minQty: t.minQty,
        maxQty: t.maxQty,
        pricePerUnit: t.pricePerUnit,
      })) || [],
    })
    if (!added) return
    setAddedToCart(true)
    toast({ title: 'Added to Cart', description: `${quantity} ${purchasingUnit} of ${productName} added` })
    setTimeout(() => setAddedToCart(false), 2000)
  }

  // ─── Real chat: create (or reuse) a conversation via the chat API, then
  // navigate to it with the REAL conversation id. Never fabricates one. ───
  const [chatLoading, setChatLoading] = useState(false)
  const handleChatWithSupplier = useCallback(async () => {
    if (!product?.supplier) return
    setChatLoading(true)
    try {
      const res = await fetch('/api/chat/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: product.supplier.userId,
          productId: product.id,
        }),
      })
      if (res.status === 401) {
        toast({ title: 'Sign in required', description: 'Sign in to chat with this supplier.' })
        navigate('login')
        return
      }
      const data = await res.json()
      if (res.ok && data.success && data.data?.id) {
        navigate('chat-detail', { conversationId: data.data.id })
      } else {
        toast({ title: 'Chat unavailable', description: data.error || 'Could not start the conversation. Please try again.', variant: 'destructive' })
      }
    } catch {
      toast({ title: 'Chat unavailable', description: 'Could not reach the chat service. Please try again.', variant: 'destructive' })
    } finally {
      setChatLoading(false)
    }
  }, [product, navigate, toast])

  // ─── Buy Now Handler ───
  // SECURITY/UX CONTRACT: buying NEVER happens inline on the PDP. The old
  // one-click handler POSTed /api/orders/create-direct with a hardcoded
  // 'cod' payment method — a real order with no login wall, no shipping
  // address and no payment step. Buying now routes through the buy-now
  // page, which enforces the buyer session (Sign in required state),
  // collects a real shipping address, and lets the server price the order
  // (client-sent prices are ignored by the API contract).
  const handleBuyNow = useCallback(() => {
    if (!product || !canPurchase) return
    navigate('buy-now',{productId:product.id,quantity:String(quantity),...(selectedVariantId?{variantId:selectedVariantId}:{})})
  },[product,canPurchase,quantity,selectedVariantId,navigate])

  // ─── Loading State — the standard page loader ───
  if (loading) {
    return <PageLoader />
  }

  // ─── Product Not Found ───
  if (!product) {
    return (
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center py-12">
        <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
        <p className="text-lg font-medium">{t("Product not found")}</p>
        <p className="text-muted-foreground mb-4">{t("The product you're looking for doesn't exist or has been removed.")}</p>
        <Button onClick={() => navigate('home')}>{t("Back to Home")}</Button>
      </motion.div>
    )
  }

  // ─── Images ───
  const realImages = product ? [
    ...(product.thumbnailUrl ? [{ id: 'thumb', imageUrl: product.thumbnailUrl, altText: product.name, sortOrder: 0 }] : []),
    ...(product.images || []).sort((a, b) => a.sortOrder - b.sortOrder),
  ] : []

  const productName = product?.name || 'Product'
  const productSlug = product?.slug || ''
  const productBrand = product?.brand || ''
  const productCategory = product?.category?.name || 'Category'
  const productRating = product?.ratingAvg || 0
  const productReviewCount = product?.reviewCount || 0
  const productDescription = product?.description || 'No description available.'
  const productSupplier = product?.supplier || null

  return (
    <div className="w-full bg-background">
      <div className="max-w-[1440px] mx-auto px-4 py-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
          {/* Back Button */}
          <Button variant="ghost" size="sm" onClick={() => navigate('category-products')} className="hover:bg-red-50">
            <ChevronLeft className="h-4 w-4 mr-1" />{" "}{t("Back to Products")}
          </Button>

      {/* Main Product Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ─── Product Images ─── */}
        <div className="space-y-3">
          {realImages.length > 1 ? (
            <Carousel className="w-full">
              <CarouselContent>
                {realImages.map((img) => (
                  <CarouselItem key={img.id}>
                    <div className="aspect-square bg-muted rounded-xl flex items-center justify-center overflow-hidden">
                      {img.imageUrl ? (
                        <img src={img.imageUrl} alt={img.altText || productName} className="w-full h-full object-contain" />
                      ) : (
                        <Package className="h-24 w-24 text-muted-foreground" />
                      )}
                    </div>
                  </CarouselItem>
                ))}
              </CarouselContent>
              {/* Arrows sit INSIDE the image (native pattern). shadcn's
                  default -left-12/-right-12 pokes 48px outside the carousel
                  root: at <lg the single-column layout has only ~16px of
                  container padding → a real 32px horizontal document
                  overflow at 768px. left-3/right-3 keep them inside bounds
                  on every breakpoint; tailwind-merge resolves the conflict. */}
              <CarouselPrevious className="left-3 bg-background/90 shadow-sm" />
              <CarouselNext className="right-3 bg-background/90 shadow-sm" />
            </Carousel>
          ) : (
            <div className="aspect-square bg-muted rounded-xl flex items-center justify-center overflow-hidden">
              {product?.thumbnailUrl ? (
                <img src={product.thumbnailUrl} alt={productName} className="w-full h-full object-contain" />
              ) : (
                <Package className="h-24 w-24 text-muted-foreground" />
              )}
            </div>
          )}

          {/* Thumbnail strip */}
          {realImages.length > 1 && (
            <div className="grid grid-cols-4 gap-2">
              {realImages.slice(0, 4).map((img) => (
                <div key={img.id} className="aspect-square bg-muted rounded-lg overflow-hidden">
                  {img.imageUrl ? (
                    <img src={img.imageUrl} alt={img.altText || productName} className="w-full h-full object-contain" />
                  ) : (
                    <Package className="h-8 w-8 mx-auto text-muted-foreground" />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ─── Product Videos (only when the supplier uploaded real ones) ─── */}
          {product?.videos && product.videos.length > 0 && (
            <div className="pt-2 space-y-2">
              <h2 className="text-sm font-semibold">{t("Product Videos")}</h2>
              <div className={`grid gap-3 ${product.videos.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {product.videos.map((video) => (
                  <VideoPlayer key={video.id} video={video} productName={productName} />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ─── Product Info ─── */}
        <div className="space-y-4">
          {/* Title + QR/Share */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <h1 className="text-2xl font-bold leading-tight">{productName}</h1>
              <button
                onClick={() => navigate('seller-storefront', { supplierId: product?.supplierId || productSupplier?.id || '' })}
                className="text-sm text-muted-foreground mt-1 hover:text-primary transition-colors"
              >
                Visit store: by {productSupplier?.companyName || product?.supplier?.companyName || 'Unknown Supplier'}
              </button>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <ProductQRCodeDialog productId={product?.id || ''} productName={productName} />
              <ProductShareDialog productId={product?.id || ''} productName={productName} productPrice={basisUsable?basePrice:undefined} />
              {product && (
                <SampleRequestDialog
                  open={sampleOpen}
                  onOpenChange={setSampleOpen}
                  productId={product.id}
                  productName={productName}
                  unit={product.unit}
                  moq={product.moq}
                  bundleSize={product.bundleSize}
                  variants={product.variants}
                  selectedVariantId={selectedVariantId}
                />
              )}
            </div>
          </div>

          {/* Badges Row */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="text-xs">{productCategory}</Badge>
            {productBrand && <Badge variant="outline" className="text-xs">{productBrand}</Badge>}
            {/* Task 55-c: wholesale bundle chip — 1 purchasable bundle = N base units */}
            {isBundle && (
              <Badge variant="outline" className="text-xs border-primary/40 text-primary bg-primary/5">
                <Package className="h-3 w-3 mr-1" />
                1 bundle = {String(bundleSize)} {unit}
              </Badge>
            )}
            {/* Task 95: the filed shipping weight — buyers see what couriers quote against */}
            {basisUsable&&product.weightKg != null && Number.isFinite(product.weightKg) && product.weightKg>0 && (
              <Badge variant="outline" className="text-xs border-slate-300 text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                <Truck className="h-3 w-3 mr-1" />
                {String(product.weightKg)} kg per {isBundle ? 'bundle' : unit}
              </Badge>
            )}
            {/* t279 honesty: stars only when reviews exist — a rating cannot
                exist with zero reviews (seed rows like "4.6 (0 reviews)"). */}
            {productReviewCount > 0 ? (
              <div className="flex items-center gap-1 text-sm">
                <Star className="h-4 w-4 fill-[primary] text-primary" />
                <span className="font-medium">{productRating.toFixed(1)}</span>
                <span className="text-muted-foreground">({productReviewCount} reviews)</span>
              </div>
            ) : (
              <div className="flex items-center gap-1 text-sm">
                <span className="text-muted-foreground">{t("No reviews yet")}</span>
              </div>
            )}
          </div>

          {/* ─── Stock Availability ─── */}
          <Card className="border-0 shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className={`h-2.5 w-2.5 rounded-full ${stockStatus.barColor}`} />
                  <span className={`font-medium text-sm ${stockStatus.color}`}>
                    {!basisUsable?t('Unavailable purchase basis'):currentVariantStock > 0 ? `In Stock: ${formatQty(currentVariantStock)} ${purchasingUnit} available` : 'Out of Stock'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {liveConnected && liveStockAt === null && (
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                      <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                      {t("Live")}
                    </Badge>
                  )}
                  {liveStockAt !== null && (
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                      <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                      {t("Live • stock updated")}
                    </Badge>
                  )}
                  {basisUsable&&stockStatus.urgency && (
                    <Badge className="bg-amber-50 text-amber-700 border-amber-200 text-xs animate-pulse">
                      <AlertCircle className="h-3 w-3 mr-1" /> Only {formatQty(currentVariantStock)} {purchasingUnit} left!
                    </Badge>
                  )}
                </div>
              </div>
              {/* Stock progress bar (maxStock 0 → 0%, never NaN) */}
              <div className="w-full h-2 bg-gray-100 dark:bg-gray-900 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${stockStatus.barColor}`}
                  style={{ width: `${maxStock > 0 ? Math.min(100, (currentVariantStock / maxStock) * 100) : 0}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-2 items-center justify-between mt-2 text-xs text-muted-foreground">
                <span>{maxStock > 0 ? `${Math.round((currentVariantStock / maxStock) * 100)}% available` : '0% available'}</span>
                <div className="flex items-center gap-1">
                  <Truck className="h-3 w-3" />
                  <span>{t("Delivery quote or supplier agreement")}</span>
                </div>
              </div>
            </CardContent>
          </Card>






          {/* ─── Product Variants ─── */}
          {product?.variants && product.variants.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium" id="pdp-variant-label">{t("Select Variant")}</p>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="pdp-variant-label">
                {product.variants.map((variant) => (
                  <Button
                    key={variant.id}
                    variant={selectedVariantId === variant.id ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setSelectedVariantId(variant.id)}
                    aria-pressed={selectedVariantId === variant.id}
                    className={`min-h-11 whitespace-normal text-sm ${selectedVariantId === variant.id ? 'bg-primary hover:bg-[#C62828] dark:hover:bg-primary/90' : 'hover:border-primary hover:text-primary'} ${variant.stockQuantity === 0 ? 'opacity-80' : ''}`}
                  >
                    {variant.variantName}: {variant.variantValue}
                    {variant.priceOverride != null && (
                      <span className="ml-1 text-xs">({formatPrice(variant.priceOverride)})</span>
                    )}
                    {/* Task 57-b: per-variant urgency inherits the product's threshold.
                        Task 65: an OOS variant stays SELECTABLE on purpose — picking it
                        is how the buyer reaches the per-variant restock watch. Ordering
                        it stays impossible: Add to Cart / Buy Now independently disable
                        on the selected variant's stock. */}
                    {variant.stockQuantity === 0 && <span className="ml-1 text-[10px] text-red-600 dark:text-red-400">{t("(Out of stock)")}</span>}
                    {variant.stockQuantity > 0 && variant.stockQuantity <= stockAlertThreshold && (
                      <span className="ml-1 text-[10px] text-amber-600 dark:text-amber-400">(Only {formatQty(variant.stockQuantity)} left)</span>
                    )}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Price tiers */}
          {basisUsable&&product?.priceTiers && product.priceTiers.length > 0 && (
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2 px-4 pt-4">
                <CardTitle className="text-sm font-semibold">
                  {t("Price Tiers (per")}{" "}{priceUnitLabel})
                </CardTitle>
                <CardDescription className="text-xs">{t("Buy more, save more — wholesale pricing")}</CardDescription>
              </CardHeader>
              <CardContent className="px-4 pb-4">
                <div className="space-y-1.5">
                  {product.priceTiers.map((tier) => {
                    const isActive = parsedQuantity!==null&&!variantRequired&&selectedVariant?.priceOverride==null&&quantity >= tier.minQty && (tier.maxQty === null || quantity <= tier.maxQty)
                    return (
                      <div key={tier.id} className={`flex items-center justify-between p-2.5 rounded-lg text-sm ${
                        isActive ? 'bg-primary/10 border border-primary/30 font-medium' : 'bg-gray-50 dark:bg-gray-950'
                      }`}>
                        <span className={isActive ? 'text-primary' : 'text-muted-foreground'}>
                          {formatQty(tier.minQty)} - {tier.maxQty === null ? '∞' : formatQty(tier.maxQty)} {isBundle ? 'bundles' : unit}
                        </span>
                        <span className={`font-semibold ${isActive ? 'text-primary' : 'text-foreground'}`}>
                          {formatPrice(tier.pricePerUnit)}/{priceUnitLabel}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* ─── Current Price Display ─── */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-primary/5 to-primary/10 border border-primary/20">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t("Your price per")}{" "}{priceUnitLabel}</p>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-primary">{!basisUsable||variantRequired?"—":formatPrice(applicablePrice)}</span>
                  {basisUsable&&!variantRequired&&savingsPercent > 0 && (
                    <Badge className="bg-green-100 text-green-700 text-xs">
                      <TrendingDown className="h-3 w-3 mr-0.5" />{" "}{t("Save")}{" "}{savingsPercent}%
                    </Badge>
                  )}
                </div>
                {/* Task 55-c: effective per-unit kom-dam line (display depth only).
                    The effective price is per BASE unit inside the bundle, so the
                    label is the exact recorded base unit; never invent an inner unit. */}
                {isBundle && !variantRequired && (
                  <p className="text-xs text-muted-foreground mt-1">
                    ≈ {formatPrice(effectivePerUnit)} / {unit} — you pay per bundle of {String(bundleSize)} {unit}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-xs text-muted-foreground mb-1">{t("Goods subtotal")} · {parsedQuantity===null?"—":quantity} {purchasingUnit}</p>
                <p className="text-xl font-bold text-foreground" data-testid="pdp-goods-total">{canPurchase?formatPrice(totalPrice):"—"}</p>
                {canPurchase&&currency.code!=="BDT"&&<p className="text-xs text-muted-foreground">{t("Actual goods amount (BDT)")}: {formatSettlementBdt(totalPrice)}</p>}
              </div>
            </div>
          </div>

          {/* ─── Task 100: platform promotion banner (automatic at checkout) ─── */}
          {product.activePromotion && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
              <BadgePercent className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
              <div className="min-w-0 text-xs">
                <p className="font-bold text-emerald-800">
                  {product.activePromotion.name} — {' '}
                  {product.activePromotion.type === 'percentage'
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

          {/* Exact typed purchasing amount, never silently repaired or rounded. */}
          <div className="space-y-2">
            <div className="flex items-center gap-3 flex-wrap">
              <Label htmlFor="pdp-purchase-qty" className="text-sm font-semibold">{t("Quantity")} ({purchasingUnit})</Label>
              <Badge variant="secondary" className="text-xs">{t("MOQ:")} {moq} {purchasingUnit}</Badge>
              <SizeGuideButton productId={product.id} className="ml-auto min-h-11" />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center border rounded-lg overflow-hidden">
                <Button variant="ghost" size="icon" className="h-11 w-11 rounded-none"
                  aria-label={t("Decrease quantity")}
                  disabled={!basisUsable||parsedQuantity===null||!!purchaseDraftIssue(stepPurchaseQuantity(quantity,-qtyStep),moq,product.maxOrderQty,currentVariantStock)}
                  onClick={()=>setQuantityText(String(stepPurchaseQuantity(quantity,-qtyStep)))}>
                  <Minus className="h-4 w-4" />
                </Button>
                <input id="pdp-purchase-qty" inputMode="decimal" value={quantityText} disabled={!basisUsable}
                  onChange={e=>setQuantityText(e.target.value)}
                  className="text-lg font-semibold w-24 text-center border-x h-11 focus-visible:ring-2 focus-visible:ring-primary bg-background"
                  aria-invalid={!!quantityIssue} aria-describedby={quantityIssue?"pdp-quantity-error":undefined}/>
                <Button variant="ghost" size="icon" className="h-11 w-11 rounded-none"
                  aria-label={t("Increase quantity")}
                  disabled={!basisUsable||parsedQuantity===null||!!purchaseDraftIssue(stepPurchaseQuantity(quantity,qtyStep),moq,product.maxOrderQty,currentVariantStock)}
                  onClick={()=>setQuantityText(String(stepPurchaseQuantity(quantity,qtyStep)))}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {canPurchase&&<div className="text-sm text-muted-foreground">
                {formatPrice(applicablePrice)} × {quantity} = <span className="font-semibold text-foreground">{formatPrice(totalPrice)}</span>
              </div>}
            </div>
            {quantityIssue&&<p id="pdp-quantity-error" className="text-sm text-destructive" role="alert">{t(quantityIssue)}</p>}
            {variantRequired&&<p className="text-sm text-muted-foreground">{t("Choose a specific product option before purchasing.")}</p>}
          </div>

          {/* ─── Action Buttons ─── */}
          <div className="space-y-3" ref={buyButtonRef}>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                className="flex-1 min-h-12 text-base font-semibold border-primary text-primary hover:bg-primary/5"
                size="lg"
                onClick={handleAddToCart}
                disabled={!canPurchase}
              >
                <ShoppingCart className="h-5 w-5 mr-2" />
                {t(addedToCart ? 'Added to Cart ✓' : 'Add to Cart')}
              </Button>
              <Button
                className="flex-1 h-14 text-base font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
                size="lg"
                onClick={handleBuyNow}
                disabled={!canPurchase}
              >
                <Zap className="h-5 w-5 mr-2" />
                {t("Buy Now")}
              </Button>
            </div>
            {/* Task 61: out-of-stock restock watch — renders only when the
                PRODUCT itself is at zero stock (the stockAlerts model is
                product-level; per-variant OOS keeps its own badge) and
                disappears on its own when live stock returns.
                Task 65: when the product still has stock but the SELECTED
                variant is at zero, the CTA becomes a watch pinned to that
                exact variant — it completes only when THAT variant restocks. */}
            {/* Task 90: the sample rail — try one before the bulk carton */}
            <Button
              variant="outline"
              className="w-full h-11"
              disabled={!basisUsable&&!sampleRecovery.attempt}
              onClick={() => setSampleOpen(true)}
            >
              <PackageOpen className="h-4 w-4 mr-2 text-primary" />
              {t(sampleRecovery.attempt?"Recover earlier sample request":"Request a sample first")}
            </Button>
            <BackInStockButton
              productId={product.id}
              productName={productName}
              stockQuantity={product.stockQuantity}
              variantId={selectedVariant?.id ?? null}
              variantLabel={selectedVariantLabel}
              variantStock={selectedVariant ? currentVariantStock : null}
              className="w-full h-11"
              onRequireLogin={() => {
                toast({ title: 'Sign in required', description: 'Sign in to get a restock alert for this product.' })
                navigate('login')
              }}
              onSubscribed={() =>
                toast({
                  title: 'Restock watch set',
                  description: selectedVariant && product.stockQuantity > 0
                    ? `We'll notify you the moment ${selectedVariantLabel} of ${productName} is back.`
                    : `We'll notify you the moment ${productName} is back in stock.`,
                })
              }
            />
            <div className="flex gap-3">
              <Button
                variant="outline"
                size="lg"
                className={`h-12 flex-1 ${wishlist ? 'bg-primary/10 border-primary text-primary' : ''}`}
                onClick={handleWishlistToggle}
                disabled={wishlistLoading}
              >
                <Heart className={`h-5 w-5 mr-2 ${wishlist ? 'fill-[primary]' : ''}`} />
                {wishlist ? 'Wishlisted' : 'Wishlist'}
              </Button>
              <Button disabled={!canRequestQuote}
                variant="outline"
                size="lg"
                className="h-12 flex-1 hover:border-primary hover:text-primary"
                onClick={() => {
                  if(!canRequestQuote)return
                  toast({ title: 'Navigating to Quote Request', description: `Requesting quote for ${productName}` })
                  navigate('quote-request', { productId: product?.id || '', quantity:String(quantity), ...(selectedVariantId?{variantId:selectedVariantId}:{}) })
                }}
              >
                <MessageSquare className="h-5 w-5 mr-2" />{" "}{t("Request Quote")}
              </Button>
            </div>
          </div>

          <Button variant="outline" className="w-full min-h-11" onClick={()=>setInquiryOpen(true)}>{t('Ask privately about this product')}</Button>
          <InquiryRequestDialog open={inquiryOpen} onOpenChange={setInquiryOpen} supplierName={product.supplier?.companyName} product={{id:product.id,name:product.name,unit:product.unit,bundleSize:product.bundleSize}}/>

          {/* ─── Supplier Info Card ─── */}
          <Card className="border-0 shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <Factory className="h-6 w-6 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-semibold">{productSupplier?.companyName || product?.supplier?.companyName || 'Supplier'}</h2>
                    {productSupplier?.verificationStatus === 'approved' && (
                      <Badge className="bg-primary/5 text-primary border-primary/30 text-[10px] px-1.5 py-0">
                        <span className="material-symbols-outlined mr-0.5" style={{ fontSize: 12, fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}>verified</span>{" "}{t("Verified")}
                      </Badge>
                    )}
                    {(productSupplier?.id || product?.supplierId) && (
                      <span className="text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                        ID: SUP-{(productSupplier?.id || product?.supplierId).slice(-6).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground mt-1">
                    <span className="flex items-center gap-1">
                      <Star className="h-3 w-3 fill-[primary] text-primary" />
                      {productSupplier?.ratingAvg?.toFixed(1) || '0.0'}
                    </span>
                    {/* No city field exists on supplierProfiles — the old
                        'Bangladesh' fallback fabricated a location. Removed
                        rather than invented. */}
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="hover:border-primary hover:text-primary"
                    onClick={handleChatWithSupplier}
                    disabled={chatLoading}
                  >
                    {chatLoading ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <MessageSquare className="h-4 w-4 mr-1" />
                    )}
                    {t("Chat")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-[11px] text-muted-foreground hover:text-red-600 h-7 px-2"
                    onClick={() => {
                      navigate('seller-storefront', { supplierId: productSupplier?.id || product?.supplierId || '' })
                    }}
                  >
                    <Store className="h-3.5 w-3.5 mr-1" />{" "}{t("Visit store")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-[11px] text-muted-foreground hover:text-red-600 h-7 px-2"
                    onClick={() => {
                      navigate('report-user', {
                        sellerId: productSupplier?.id || product?.supplierId || '',
                        sellerName: productSupplier?.companyName || product?.supplier?.companyName || '',
                        productId: product?.id || '',
                      })
                    }}
                  >
                    <ShieldAlert className="h-3.5 w-3.5 mr-1 text-red-500" />{" "}{t("Report")}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* ─── Payment Verification Trust Banner ─── */}
          <div className="bg-gradient-to-r from-red-50/70 via-slate-50 to-orange-50/50 rounded-2xl p-3.5 border border-red-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold text-gray-900 dark:text-gray-100 text-[11px]">{t("Order stays UNPAID until payment is verified")}</p>
                <p className="text-[10px] text-gray-500 dark:text-gray-400 dark:text-gray-500">{t("Pay only via the bank transfer or bKash/Nagad details shown for your order — the supplier ships once Zylod verifies the payment.")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-semibold text-red-600">
              <button onClick={() => navigate('escrow-protection-guide')} className="hover:underline">
                {t("Payment Rules")}
              </button>
              <span>•</span>
              <button onClick={() => navigate('buyer-protection-policy')} className="hover:underline">
                {t("Return Policy")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Product Details & Specs Tabs ─── */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full min-w-0 h-auto min-h-11 justify-start overflow-x-auto overscroll-x-contain">
          <TabsTrigger value="details" className="min-h-11 shrink-0">{t("Product Details")}</TabsTrigger>
          <TabsTrigger value="specifications" className="min-h-11 shrink-0">{t("Specifications")}</TabsTrigger>
          <TabsTrigger value="certifications" className="min-h-11 shrink-0">{t("Certifications")}{certCount !== null ? ` (${certCount})` : ''}</TabsTrigger>
          <TabsTrigger value="qa" className="min-h-11 shrink-0">{t("Q&A")}{qaCount !== null ? ` (${qaCount})` : ''}</TabsTrigger>
          <TabsTrigger value="reviews" className="min-h-11 shrink-0">{t("Reviews (")}{productReviewCount})</TabsTrigger>
          <TabsTrigger value="shipping" className="min-h-11 shrink-0">{t("Shipping & Delivery")}</TabsTrigger>
        </TabsList>

        {/* ─── Details Tab ─── */}
        <TabsContent value="details">
          <Card className="border-0 shadow-sm">
            <CardContent className="p-6">
              <p className="text-muted-foreground leading-relaxed">{productDescription}</p>
              <Separator className="my-4" />
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">{t("Unit Type")}</span>
                  <p className="font-medium break-words">{purchasingUnit}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Stock")}</span>
                  <p className={`font-medium ${currentVariantStock === 0 ? 'text-red-600' : ''}`}>{formatQty(currentVariantStock)} {purchasingUnit}</p>
                </div>
                {productBrand && (
                  <div>
                    <span className="text-muted-foreground">{t("Brand")}</span>
                    <p className="font-medium">{productBrand}</p>
                  </div>
                )}
                <div>
                  <span className="text-muted-foreground">{t("Category")}</span>
                  <p className="font-medium">{productCategory}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("MOQ")}</span>
                  <p className="font-medium break-words">{moq} {purchasingUnit}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Max Order")}</span>
                  <p className="font-medium break-words">{product?.maxOrderQty!=null?`${product.maxOrderQty.toLocaleString()} ${purchasingUnit}`:'N/A'}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Supplier")}</span>
                  <p className="font-medium">{productSupplier?.companyName || product?.supplier?.companyName || 'N/A'}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Rating")}</span>
                  <p className="font-medium flex items-center gap-1">
                    <Star className="h-4 w-4 fill-[primary] text-primary" />
                    {productRating.toFixed(1)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ─── Specifications Tab ─── */}
        <TabsContent value="specifications">
          <Card className="border-0 shadow-sm">
            <CardContent className="p-6">
              {Object.keys(specifications).length > 0 ? (
                <div className="space-y-6">
                  {Object.entries(specifications).map(([category, specs]) => (
                    <div key={category}>
                      <h4 className="text-sm font-medium text-foreground mb-2">{category}</h4>
                      <div className="rounded-md border bg-muted/30 divide-y">
                        {specs.map((spec, idx) => (
                          <div key={idx} className="flex px-4 py-3">
                            <span className="text-sm text-muted-foreground w-44 shrink-0">{spec.specName}</span>
                            <span className="text-sm font-medium whitespace-normal">{spec.specValue}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-6">
                  <Info className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                  <p className="text-muted-foreground">{t("No detailed specifications available for this product.")}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ─── Certifications Tab (Task 92: the real trust rail) ─── */}
        <TabsContent value="certifications">
          <Card className="border-0 shadow-sm">
            <CardContent className="p-0">
              <ProductCertifications productId={productId} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ─── Q&A Tab (Task 93: the real pre-purchase conversation) ─── */}
        <TabsContent value="qa">
          <Card className="border-0 shadow-sm">
            <CardContent className="p-0">
              <ProductQas productId={productId} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ─── Reviews Tab ─── */}
        <TabsContent value="reviews">
          <Card className="border-0 shadow-sm">
            <CardContent className="p-6">
              {/* Rating summary */}
              <div className="flex items-center gap-6 mb-6">
                <div className="text-center">
                  <p className="text-4xl font-bold text-primary">{productRating.toFixed(1)}</p>
                  <div className="flex items-center gap-0.5 mt-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} className={`h-4 w-4 ${i < Math.round(productRating) ? 'fill-[primary] text-primary' : 'text-gray-200'}`} />
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{productReviewCount} reviews</p>
                </div>
                <div className="flex-1 space-y-1.5">
                  {[5, 4, 3, 2, 1].map((stars) => {
                    const count = productReviewCount > 0
                      ? Math.round(productReviewCount * (stars === 5 ? 0.55 : stars === 4 ? 0.25 : stars === 3 ? 0.12 : stars === 2 ? 0.05 : 0.03))
                      : 0
                    return (
                      <div key={stars} className="flex items-center gap-2 text-xs">
                        <span className="w-3 text-right">{stars}</span>
                        <Star className="h-3 w-3 fill-[primary] text-primary" />
                        <div className="flex-1 h-2 bg-gray-100 dark:bg-gray-900 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full"
                            style={{ width: `${productReviewCount > 0 ? (count / productReviewCount) * 100 : 0}%` }}
                          />
                        </div>
                        <span className="w-8 text-muted-foreground">{count}</span>
                      </div>
                    )
                  })}
                </div>
              </div>

              <Separator className="mb-4" />

              <div className="flex items-center justify-between mb-4">
                <h2 className="font-semibold">{t("Customer Reviews")}</h2>
                <Button size="sm" variant="outline" onClick={() => navigate('write-review', { productId })}>
                  <Edit className="mr-1.5 h-3.5 w-3.5" />{" "}{t("Write a Review")}
                </Button>
              </div>

              {product?.reviews && product.reviews.length > 0 ? (
                <div className="space-y-4 max-h-96 overflow-y-auto scrollbar-thin">
                  {product.reviews.map((review) => (
                    <div key={review.id} className="border-b pb-4 last:border-0">
                      <div className="flex items-center gap-2 mb-2">
                        <div className="flex items-center gap-0.5">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star key={i} className={`h-3 w-3 ${i < review.rating ? 'fill-[primary] text-primary' : 'text-gray-200'}`} />
                          ))}
                        </div>
                        <span className="font-medium text-sm">{recordedAuthorName(review.author,review.buyer)||t('Buyer')}</span>
                        <span className="text-xs text-muted-foreground">{new Date(review.createdAt).toLocaleDateString()}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{review.comment}</p>
                      {review.verifiedPurchase&&<p className="text-xs text-green-800 dark:text-green-300 mt-1">{t('Verified purchase')}</p>}
                      {!!review.images?.length&&<div className="flex gap-2 mt-2 overflow-x-auto">
                        {review.images.map((url,i)=><ReviewMediaPreview key={i} url={url} className={'rounded-lg shrink-0 '+(reviewMediaKind(url)==='video'?'h-28 w-40':'h-24 w-24')}/>)}
                      </div>}
                      {!!review.replies?.length&&<div className="rounded-xl border border-border bg-muted/40 p-3 mt-3 space-y-2">
                        <p className="text-xs font-semibold">{t('Recorded replies')}</p>
                        {review.replies.map(reply=><RecordedReviewReply key={reply.id} reply={reply}/>)}
                      </div>}

                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-6">
                  <Star className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                  <p className="text-muted-foreground">{t("No reviews yet. Be the first to review this product!")}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Real configured options and quote/ship status policy, never a pretend shipment. */}
        <TabsContent value="shipping">
          <Card className="border-0 shadow-sm">
            <CardContent className="p-3 sm:p-6">
              <PdpDeliveryInformation productId={product.id} supplierName={product.supplier?.companyName} weightKg={product.weightKg} bundleSize={product.bundleSize} unit={product.unit} quantity={canRequestQuote?quantity:undefined} variantId={selectedVariantId}/>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ─── Related Products Rail (Task 129: real endpoint, real source reasons — honest no-op when empty) ─── */}
      <RelatedProductsRail productId={product.id} />

      {/* ─── Recently Viewed (t291: this visitor's own browsing history — renders nothing until a history exists) ─── */}
      <RecentlyViewedRail excludeId={product.id} />

      {/* ─── Trust Signals ─── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="flex items-center gap-2 p-3 rounded-lg bg-muted text-sm">
          <Truck className="h-5 w-5 text-primary shrink-0" />
          <div>
            <p className="font-medium text-xs">{t("Delivery quote")}</p>
            <p className="text-muted-foreground text-[10px]">{t("At checkout or supplier agreement")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 p-3 rounded-lg bg-muted text-sm">
          <span className="material-symbols-outlined text-primary shrink-0" style={{ fontSize: 20, fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}>{["approved","verified"].includes(product.supplier?.verificationStatus||"")?'verified':'storefront'}</span>
          <div>
            <p className="font-medium text-xs">{t(["approved","verified"].includes(product.supplier?.verificationStatus||"")?"Verified Supplier":"Supplier")}</p>
            <p className="text-muted-foreground text-[10px]">{t(["approved","verified"].includes(product.supplier?.verificationStatus||"")?"Verification status recorded":"Verification not confirmed")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 p-3 rounded-lg bg-muted text-sm">
          <Package className="h-5 w-5 text-primary shrink-0" />
          <div>
            <p className="font-medium text-xs">{t("MOQ:")}{" "}{moq}</p>
            <p className="text-muted-foreground text-[10px]">Min order quantity</p>
          </div>
        </div>
        <div className="flex items-center gap-2 p-3 rounded-lg bg-muted text-sm">
          <Tag className="h-5 w-5 text-primary shrink-0" />
          <div>
            <p className="font-medium text-xs">Bulk Discounts</p>
            <p className="text-muted-foreground text-[10px]">
              {!basisUsable?t('Unavailable purchase basis'):maxSavingsPercent > 0 ? `Up to ${maxSavingsPercent}% off` : 'No tiered discounts set'}
            </p>
          </div>
        </div>
      </div>


      {/* ─── Sticky Buy Now Bar (Mobile) ─── */}
      {showStickyBar && (
        <motion.div
          initial={{ y: 100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 100, opacity: 0 }}
          className="fixed bottom-[var(--bottom-nav-h)] left-0 right-0 z-50 lg:hidden border-t bg-white dark:bg-gray-900/95 backdrop-blur-sm shadow-[0_-4px_20px_rgba(0,0,0,0.1)]"
        >
          <div className="max-w-[1440px] mx-auto px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-primary text-lg">{canPurchase?formatPrice(totalPrice):"—"}</p>
                <p className="text-xs text-muted-foreground">{canPurchase?`${quantity} ${purchasingUnit} × ${formatPrice(applicablePrice)}`:t("Choose a valid quantity and option")}</p>
              </div>
              <Button
                variant="outline"
                size="lg"
                className="h-12 w-12 p-0 shrink-0"
                title={t("Message supplier")}
                onClick={handleChatWithSupplier}
                disabled={chatLoading}
              >
                {chatLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageSquare className="h-5 w-5" />}
              </Button>
              <Button
                className="h-12 px-8 text-base font-bold bg-primary text-primary-foreground hover:bg-primary/90 shrink-0"
                size="lg"
                onClick={handleBuyNow}
                disabled={!canPurchase}
              >
                <Zap className="h-5 w-5 mr-2" />
                {t("Buy Now")}
              </Button>
            </div>
          </div>
        </motion.div>
      )}

      {/* ─── Bottom spacer for sticky bar on mobile ─── */}
      {showStickyBar && <div className="h-20 lg:hidden" />}
    </motion.div>
      </div>
    </div>
  )
}
