'use client'

import {historySearchContext} from '@/lib/history-search-context'
import {optionDetailParams,optionSkuLabel,type OptionSkuMatch} from '@/lib/catalog-option-match'
import { searchListingTerms } from '@/lib/search-listing-terms'
import { useWebLocale } from '@/lib/web-locale'
import {catalogSearchParams,catalogFilterKeys,hasCatalogSearchIntent,parseWholesaleProductQuery,wholesaleNavigationParams} from '@/lib/wholesale-search-query'
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import { useCartStore, resolveClientUnitPrice, type ClientPriceTier } from '@/store/cart-store'
import { useWishlistStore } from '@/store/wishlist-store'
import { useAuthStore } from '@/store/auth-store'
import { recordSearch } from '@/hooks/use-search-history'
import {
  Search, ShoppingCart, Heart,
  Package, AlertTriangle, LogIn, RotateCcw, Tag,
} from 'lucide-react'

/* ─── Real GET /api/products row shape (src/app/api/products/route.ts):
 * products include supplier{id,companyName,ratingAvg}, category{id,name,slug},
 * images[{imageUrl,altText,sortOrder}], priceTiers[{minQty,maxQty,pricePerUnit}],
 * variants[{id,variantName,variantValue,sku,stockQuantity,priceOverride}] ─── */
interface Product {
  id: string
  name: string
  slug: string
  sku: string | null
  unit: string
  moq: number
  maxOrderQty: number | null
  basePrice: number
  stockQuantity: number
  bundleSize: number | null
  weightKg: number | null
  soldCount: number
  thumbnailUrl: string | null
  supplierId: string
  supplierName: string
  imageUrls: string[]
  priceTiers: ClientPriceTier[]
  currency: string
  variants: {stockQuantity:number;priceOverride:number|null}[]
  optionSkuMatch: OptionSkuMatch | null
  requiresVariant: boolean
}

function normalizeProduct(raw: Record<string, unknown>): Product {
  const supplier = raw.supplier as { id?: string; companyName?: string } | undefined
  const images = raw.images as { imageUrl?: string }[] | undefined
  const tiers = raw.priceTiers as ClientPriceTier[] | undefined
  return {
    id: (raw.id as string) ?? '',
    name: (raw.name as string) ?? '',
    slug: (raw.slug as string) ?? '',
    sku: (raw.sku as string) || null,
    unit: (raw.unit as string) ?? 'pcs',
    moq: (raw.moq as number) ?? 1,
    maxOrderQty: (raw.maxOrderQty as number | null) ?? null,
    basePrice: (raw.basePrice as number) ?? 0,
    stockQuantity: (raw.stockQuantity as number) ?? 0,
    bundleSize: typeof raw.bundleSize === 'number' ? raw.bundleSize : null,
    weightKg: typeof raw.weightKg === 'number' ? raw.weightKg : null,
    currency: typeof raw.currency==='string'?raw.currency:'',
    variants: Array.isArray(raw.variants)?raw.variants.map(v=>({stockQuantity:v?.stockQuantity,priceOverride:v?.priceOverride})):[],
    optionSkuMatch: (raw.optionSkuMatch as OptionSkuMatch|undefined) ?? null,
    requiresVariant: Array.isArray(raw.variants) && raw.variants.length > 0,
    soldCount: (raw.soldCount as number) ?? 0,
    thumbnailUrl: (raw.thumbnailUrl as string | null) ?? null,
    supplierId: (raw.supplierId as string) ?? supplier?.id ?? '',
    supplierName: supplier?.companyName ?? '',
    imageUrls: Array.isArray(images)
      ? images.map((i) => i?.imageUrl).filter((u): u is string => typeof u === 'string' && u.length > 0)
      : [],
    // Real per-product volume breaks, ordered by minQty server-side.
    priceTiers: Array.isArray(tiers)
      ? tiers
          .map((t) => ({ minQty: t.minQty, maxQty: t.maxQty ?? null, pricePerUnit: t.pricePerUnit }))
          .sort((a, b) => a.minQty - b.minQty)
      : [],
  }
}

interface CategoryChip {
  id: string
  name: string
  slug: string
  productCount: number
}

export function SearchResultsPage() {
  const { t,language } = useWebLocale()
  const { navigate, pageParams: storeParams } = useNavigationStore()
  const { formatPrice } = useCurrencyStore()
  const { addItem, syncWithApi } = useCartStore()
  const { toggleItem, isInWishlist } = useWishlistStore()

  const pageParams = storeParams || {}
  const paramQuery = pageParams.query || pageParams.search || ''

  const [query, setQuery] = useState(paramQuery)
  const activeSearch=paramQuery
  const filterKey=catalogFilterKeys.map(key=>pageParams[key]||'').join('\u001f')
  const searchFilters=useMemo(()=>Object.fromEntries(catalogFilterKeys.map(key=>[key,pageParams[key]])),[filterKey])
  const searchIntent=hasCatalogSearchIntent(activeSearch,searchFilters)
  const requestGeneration=useRef(0)
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<CategoryChip[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [errorStatus, setErrorStatus] = useState<number | null>(null)
  const [visibleCount, setVisibleCount] = useState(10)
  const [addingId, setAddingId] = useState<string | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  // t223: social-media-style infinite scroll — one loader shared by the
  // auto sentinel and the button fallback: expand local visibility first
  // (cheaper than a network round-trip), then fetch the next API page.
  const handleLoadMore = useCallback(async () => {
    if (loadingMore) return
    if (visibleCount < products.length) {
      setVisibleCount((c) => c + 10)
      return
    }
    if (!hasMore) return
    setLoadingMore(true)
    const generation=requestGeneration.current
    try {
      const nextPage = page + 1
      const res = await fetch('/api/products?'+catalogSearchParams(activeSearch,searchFilters,nextPage))
      if (res.ok) {
        const json = await res.json()
        const items = Array.isArray(json?.data) ? json.data.map(normalizeProduct) : []
        if(generation!==requestGeneration.current)return
        setProducts((prev) => [...prev, ...items])
        setVisibleCount((c) => c + items.length)
        setPage(nextPage)
        const pag = json?.pagination
        setHasMore(pag ? pag.page < pag.totalPages : false)
      }
    } catch {
      // best-effort — keep what we have
    } finally {
      if(generation===requestGeneration.current)setLoadingMore(false)
    }
  }, [loadingMore, visibleCount, products.length, hasMore, page, activeSearch,filterKey])

  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null)
  const canLoadMore = !loading && !loadError && (visibleCount < products.length || hasMore)
  useEffect(() => {
    if (!canLoadMore) return
    const el = loadMoreSentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void handleLoadMore()
      },
      { rootMargin: '400px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [canLoadMore, handleLoadMore])

  // Search navigation can change query or only filters on this same page.
  useEffect(()=>{setQuery(paramQuery)},[paramQuery,filterKey])

  useEffect(() => {
    let mounted = true
    const authAtStart=useAuthStore.getState(),startOwner=authAtStart.isAuthenticated?authAtStart.user?.id:null,startToken=authAtStart.token
    requestGeneration.current++
    setLoadingMore(false);setHasMore(false);setPage(1);setVisibleCount(10);setProducts([])
    const fetchResults = async () => {
      if (!searchIntent) {
        // Honest state: an empty search box searches nothing — show the
        // prompt instead of pretending the whole catalog is "results".
        setProducts([])
        setLoadError(null)
        setErrorStatus(null)
        setLoading(false)
        return
      }
      setLoading(true)
      setLoadError(null)
      setErrorStatus(null)
      try {
        const searchUrl=catalogSearchParams(activeSearch,searchFilters)

        const [prodRes, catRes] = await Promise.all([
          fetch(`/api/products?${searchUrl.toString()}`),
          fetch('/api/categories'),
        ])

        if (prodRes.ok) {
          const prodData = await prodRes.json()
          const items = Array.isArray(prodData?.data) ? prodData.data.map(normalizeProduct) : []
          if (mounted) {
            setProducts(items)
            setVisibleCount(10)
            setPage(1)
            const pag = prodData?.pagination
            setHasMore(pag ? pag.page < pag.totalPages : false)
          }
          // Do not attribute an old request to a newly signed-in account, publish
          // an account query as a trend, or write it into the guest's device store.
          const current=useAuthStore.getState()
          if (mounted&&activeSearch.trim()&&startOwner===(current.isAuthenticated?current.user?.id:null)&&startToken===current.token) {
            const {isAuthenticated,token}=current
            // Voice/image flows land here with pageParams.type set (voice-search
            // navigates with { query, type: 'voice' }) — record the real type,
            // not 'text', so the ?type=voice history filters stay truthful.
            const rawType = typeof pageParams?.type === 'string' ? pageParams.type : ''
            const recordedType = ['voice', 'image', 'qr', 'barcode'].includes(rawType) ? rawType : 'text'
            if (isAuthenticated) {
              fetch('/api/search/history', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({query:activeSearch.trim(),searchType:recordedType,resultCount:prodData?.pagination?.total??items.length,filters:JSON.stringify(historySearchContext(searchFilters)??{})}),
              }).catch(() => { /* history is optional context, never a blocker */ })
            } else {
              // Guests (t293): the API is buyer-scoped 401-by-design, so their
              // only honest history is the device-local store (same doctrine as
              // the Recently Viewed rail) — read back by search-home, the search
              // history page, recent-searches and the voice history page.
              recordSearch({ query: activeSearch.trim(), searchType: recordedType, resultCount: items.length })
            }
          }
        } else {
          if (mounted) {
            setLoadError(`Product search failed (${prodRes.status}). Try again.`)
            setErrorStatus(prodRes.status)
            setProducts([])
          }
        }

        if (catRes.ok) {
          const catData = await catRes.json()
          const cats = Array.isArray(catData?.data) ? catData.data : []
          if (mounted) {
            setCategories(
              cats.map((c: Record<string, unknown>) => ({
                id: (c.id as string) ?? '',
                name: (c.name as string) ?? '',
                slug: (c.slug as string) ?? '',
                productCount: (c.productCount as number) ?? 0,
              }))
            )
          }
        }
      } catch {
        if (mounted) {
          setLoadError('Could not reach the product service. Check your connection and try again.')
          setProducts([])
        }
      } finally {
        if (mounted) setLoading(false)
      }
    }

    fetchResults()
    return () => { mounted = false }
  }, [activeSearch, filterKey, retryToken])

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed=parseWholesaleProductQuery(query.trim())
    navigate('search-results',wholesaleNavigationParams(parsed))
    setRetryToken(t=>t+1)
  }

  const handleAddToCart = useCallback(async (e: React.MouseEvent, product: Product) => {
    e.stopPropagation()
    if (product.requiresVariant) { navigate('product-detail',optionDetailParams(product.id,product.optionSkuMatch));return }
    // t197 ACCOUNT WALL — parity with the PDP: a guest never grows a cart.
    if (!useAuthStore.getState().isAuthenticated) {
      toast.error('Sign in to add products to your cart')
      navigate('login')
      return
    }

    if (addingId) return
    setAddingId(product.id)
    try {
      // Canonical pricing at the wholesale default quantity (MOQ):
      // covering tier at qty, else base price — mirrors resolveUnitPrice.
      const unitPrice = resolveClientUnitPrice({
        basePrice: product.basePrice,
        variantPriceOverride: null,
        priceTiers: product.priceTiers,
        quantity: product.moq,
      })
      const added = await addItem({
        id: `cart-${product.id}-${Date.now()}`,
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        productImage: product.imageUrls[0] || product.thumbnailUrl || null,
        variantId: null,
        variantName: null,
        variantValue: null,
        quantity: product.moq,
        unitPrice,
        totalPrice: unitPrice * product.moq,
        moq: product.moq,
        maxOrderQty: product.maxOrderQty,
        supplierId: product.supplierId,
        supplierName: product.supplierName,
        // supplierProfiles has no slug column — honest empty, never invented.
        supplierSlug: '',
        unit: product.unit,
        bundleSize: product.bundleSize,
        weightKg: product.weightKg,
        priceTiers: product.priceTiers,
        basePrice: product.basePrice,
        variantPriceOverride: null,
      })
      if (!added) return
      // One server sync so authenticated buyers see the cart the API priced.
      const authStorage = typeof window !== 'undefined'
        ? JSON.parse(window.localStorage.getItem('b2b-auth-storage') || '{}')
        : null
      const buyerId = authStorage?.state?.user?.id
      if (buyerId) void syncWithApi(buyerId)
      toast.success('Added to cart', {
        description: `${product.moq.toLocaleString()} ${product.bundleSize && product.bundleSize > 1 ? "bundle" : product.unit} of ${product.name} at ${formatPrice(unitPrice)}`,
      })
    } finally { setAddingId(null) }
  }, [addItem, addingId, formatPrice, syncWithApi])

  const handleToggleWishlist = useCallback((e: React.MouseEvent, product: Product) => {
    e.stopPropagation()
    toggleItem({
      id: product.id,
      name: product.name,
      price: product.basePrice,
      originalPrice: product.basePrice,
      moq: product.moq,
      unit: product.unit,
      supplier: product.supplierName,
      location: '',
      category: '',
      customizable: false
    })
  }, [toggleItem])

  const visibleProducts = useMemo(() => products.slice(0, visibleCount), [products, visibleCount])

  const hasQuery = searchIntent

  return (
    <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
      <h1 className="sr-only">{t("Search wholesale products")}</h1>
      {/* Search Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:px-6">
        <form onSubmit={handleSearchSubmit} className="relative flex items-center md:max-w-3xl md:mx-auto">
          <Search className="absolute left-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search products, categories...")}
            aria-label={t("Search wholesale products")}
            className="pl-10 pr-4 h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-sm font-medium focus-visible:ring-primary"
          />
        </form>
      </header>

      {(pageParams.minPrice!==undefined||pageParams.maxPrice!==undefined||pageParams.moq!==undefined)&&<div className="px-4 md:px-6 py-2 flex flex-wrap gap-2 max-w-5xl mx-auto text-xs" aria-label={t('Applied filters')}>
        {pageParams.minPrice!==undefined&&<span className="rounded-full border px-3 py-1.5">≥ ৳{pageParams.minPrice}</span>}
        {pageParams.maxPrice!==undefined&&<span className="rounded-full border px-3 py-1.5">≤ ৳{pageParams.maxPrice}</span>}
        {pageParams.moq!==undefined&&<span className="rounded-full border px-3 py-1.5">{t('MOQ')} ≤ {pageParams.moq}</span>}
      </div>}
      {/* Related Categories — real counts from GET /api/categories */}
      {categories.length > 0 && (
        <section className="px-4 py-4 md:px-6 md:max-w-5xl mx-auto">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-neutral-300 mb-3">
            {t("Browse Categories")}
          </h2>
          <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1">
            {categories.slice(0, 8).map((c, i) => (
              <button
                key={c.id || c.slug || i}
                onClick={() => navigate('category-products', { category: c.slug })}
                className="flex flex-col items-center justify-center min-h-11 p-3 bg-white dark:bg-gray-900 rounded-2xl border border-slate-100 dark:border-neutral-800 shadow-2xs hover:shadow-md transition-all min-w-[96px] shrink-0"
              >
                <span className="text-sm font-semibold text-slate-700 dark:text-neutral-300 text-center">
                  {c.name}
                </span>
                <span className="text-xs text-muted-foreground mt-0.5">
                  {c.productCount.toLocaleString()}{" "}{t("products")}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Results */}
      <div className="px-4 pt-2 md:px-6 md:max-w-5xl md:mx-auto md:w-full md:pt-4">
        {hasQuery && !loading && !loadError && (
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-black text-slate-900 dark:text-neutral-100 tracking-tight">
              {t("Products (")}{products.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              {activeSearch.trim()?<>for &ldquo;<span className="font-semibold text-slate-800 dark:text-neutral-200">{activeSearch}</span>&rdquo;</>:t('Matching your filters')}
            </p>
          </div>
        )}

        {/* Idle state — nothing searched yet */}
        {!hasQuery && !loading ? (
          <div className="text-center py-16 px-4 bg-white dark:bg-gray-900 rounded-2xl border border-slate-100 dark:border-neutral-800">
            <Search className="h-12 w-12 mx-auto text-slate-300 mb-3" />
            <h3 className="text-base font-bold text-slate-800 dark:text-neutral-200">{t("Search wholesale products")}</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
              {t("Search by product, brand or SKU. Compare prices, minimum quantities and buying options.")}
            </p>
          </div>
        ) : loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white dark:bg-gray-900 rounded-2xl p-3 border border-slate-100 dark:border-neutral-800 flex gap-3">
                <Skeleton className="w-24 h-24 rounded-xl shrink-0" />
                <div className="flex-1 space-y-2 py-1">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/3" />
                  <Skeleton className="h-5 w-24 mt-2" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="text-center py-16 px-4 bg-white dark:bg-gray-900 rounded-2xl border border-slate-100 dark:border-neutral-800">
            <AlertTriangle className="h-12 w-12 mx-auto text-primary mb-3" />
            <h3 className="text-base font-bold text-slate-800 dark:text-neutral-200">{loadError}</h3>
            {errorStatus ? (
              <p className="text-xs text-muted-foreground mt-1">HTTP {errorStatus} from /api/products</p>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className="mt-4 min-h-11 text-xs font-semibold text-primary border-primary"
              onClick={() => setRetryToken((t) => t + 1)}
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />{" "}{t("Retry")}
            </Button>
          </div>
        ) : products.length === 0 ? (
          <div className="text-center py-16 px-4 bg-white dark:bg-gray-900 rounded-2xl border border-slate-100 dark:border-neutral-800">
            <Package className="h-12 w-12 mx-auto text-slate-300 mb-3" />
            <h3 className="text-base font-bold text-slate-800 dark:text-neutral-200">{t("No results found")}</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
              {activeSearch.trim()?<>We couldn&apos;t find any products matching &ldquo;{activeSearch}&rdquo;. Try another term or browse categories.</>:t('No products match these filters.')}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4 min-h-11 text-xs font-semibold text-primary border-primary"
              onClick={() => navigate('category-browser')}
            >
              {t("Browse All Categories")}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleProducts.map((product) => {
              const inWish = isInWishlist(product.id)
              const unit = product.bundleSize && product.bundleSize > 1 ? "bundle" : product.unit
              const minimumUnitPrice = resolveClientUnitPrice({basePrice:product.basePrice,priceTiers:product.priceTiers,quantity:product.moq})
              const terms = product.optionSkuMatch ? product.optionSkuMatch.purchaseTerms ??
                {available:false,min:null,max:null,savings:undefined,goods:null} : searchListingTerms(product,minimumUnitPrice)
              const outOfStock = !terms.available

              return (
                <motion.div
                  key={product.id}
                  initial={{ y: 8 }}
                  animate={{ y: 0 }}
                  className="relative bg-card rounded-2xl border border-border p-3 shadow-2xs hover:border-primary/25 transition-colors"
                >
                  <a href={'/?'+new URLSearchParams({page:'product-detail',...optionDetailParams(product.id,product.optionSkuMatch)}).toString()} onClick={e=>{if(e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();navigate('product-detail',optionDetailParams(product.id,product.optionSkuMatch))}}} className="flex gap-3 items-start rounded-lg focus-visible:outline-2 focus-visible:outline-primary">
                  {/* Thumbnail */}
                  <div className="relative w-24 h-24 rounded-xl bg-slate-100 dark:bg-card shrink-0 overflow-hidden">
                    {product.imageUrls[0] || product.thumbnailUrl ? (
                      <img
                        src={product.imageUrls[0] || product.thumbnailUrl || ''}
                        alt={product.name}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-300">
                        <Package className="h-8 w-8" />
                      </div>
                    )}
                    {outOfStock && (
                      <div className="absolute inset-x-0 bottom-0 bg-neutral-900/80 text-white text-[9px] font-black uppercase tracking-wider text-center py-0.5">
                        {t("Minimum unavailable")}
                      </div>
                    )}
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0 pr-14">
                    <h3 className="text-sm font-bold text-slate-800 dark:text-neutral-200 line-clamp-2 leading-snug">
                      {product.name}
                    </h3>
                    {product.optionSkuMatch ? <p className="break-all text-xs text-muted-foreground mt-0.5">{optionSkuLabel(product.optionSkuMatch,language==='bn')}</p> : product.sku ? (
                      <p className="text-xs text-muted-foreground mt-0.5">{t("SKU:")}{" "}{product.sku}</p>
                    ) : null}
                    {product.supplierName ? (
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                        {product.supplierName}
                      </p>
                    ) : null}

                    <div className="mt-2">
                      <div className="text-sm font-black text-primary">
                        {terms.min!==null && terms.max!==null ? <>
                          {formatPrice(terms.min)}{terms.min!==terms.max && ('–'+formatPrice(terms.max))}
                          <span className="text-[10px] font-medium text-muted-foreground"> /{unit}</span>
                        </> : t("Minimum unavailable")}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-xs text-muted-foreground font-medium bg-slate-100 dark:bg-card rounded-md px-1.5 py-0.5">
                          {t("MOQ")}{" "}{product.moq.toLocaleString()} {unit}
                        </span>
                        {product.bundleSize && product.bundleSize>1 && <span className="text-xs text-muted-foreground">{product.bundleSize} {product.unit} {t("per bundle")}</span>}
                        {terms.goods!==null && <span className="text-xs text-muted-foreground">{formatPrice(terms.goods)} {t("min. before delivery")}</span>}
                        {terms.savings && terms.savings.percent > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-800 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950 rounded-md px-1.5 py-0.5">
                            <Tag className="h-2.5 w-2.5" />
                            {t("Save")}{" "}{terms.savings.percent}% · {terms.savings.from.toLocaleString()}{terms.savings.through!==terms.savings.from && ('–'+terms.savings.through.toLocaleString())} {unit}
                          </span>
                        )}
                        {product.soldCount > 0 && (
                          <span className="text-xs text-muted-foreground">
                            {product.soldCount.toLocaleString()}{" "}{t("sold")}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  </a>
                  {/* Actions — 44px touch targets */}
                  <button
                    onClick={(e) => handleToggleWishlist(e, product)}
                    aria-pressed={inWish}
                    aria-label={t(inWish ? "Remove from wishlist" : "Add to wishlist")+": "+product.name}
                    className="absolute top-2 right-2 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-primary transition-colors"
                  >
                    <Heart className={`h-4 w-4 ${inWish ? 'fill-primary text-primary' : ''}`} />
                  </button>

                  <button
                    onClick={(e) => handleAddToCart(e, product)}
                    disabled={addingId!==null || outOfStock}
                    aria-label={(product.requiresVariant ? t("Choose buying options") : t("Add minimum order to cart"))+": "+product.name}
                    title={outOfStock ? t("Minimum unavailable") : product.requiresVariant ? t("Choose buying options") : t("Add minimum order to cart")}
                    className="absolute bottom-2 right-2 h-11 w-11 flex items-center justify-center rounded-full bg-red-50 text-primary hover:bg-primary hover:text-white transition-colors disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <ShoppingCart className="h-4 w-4" />
                  </button>
                </motion.div>
              )
            })}
          </div>
        )}

        {/* Infinite-scroll sentinel + Load More fallback (fetches the next
            page from the API; previously button-only) */}
        {canLoadMore && (
          <>
            <div ref={loadMoreSentinelRef} className="h-px" aria-hidden />
            <div className="mt-6 text-center">
              <button
                onClick={() => void handleLoadMore()}
                disabled={loadingMore}
                className="text-xs font-bold text-primary hover:underline py-3 px-4 rounded-full min-h-11 disabled:opacity-50"
              >
                {loadingMore
                  ? 'Loading...'
                  : hasMore
                    ? `Load More Results (page ${page + 1})`
                    : `Show all ${products.length} results`}
              </button>
            </div>
          </>
        )}

        {/* Sign-in hint for cart sync — cart persistence requires a buyer account */}
        {!loading && !loadError && products.length > 0 && !useAuthStore.getState().isAuthenticated && (
          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <LogIn className="h-3 w-3" />
            Sign in as a buyer to keep your cart across devices.
          </div>
        )}
      </div>
    </div>
  )
}

export default SearchResultsPage
