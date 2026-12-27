'use client'

import { useWebLocale } from '@/lib/web-locale'
import React, { useState, useEffect, useRef, useCallback } from 'react'
import { ArrowRight } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { ProductCard, type HomeProduct } from './product-card'
import { resolveClientUnitPrice } from '@/store/cart-store'

/* ════════════════════════════════════════════════════════════════════
   Featured Products — REAL marketplace data only.

   t223 honesty fix: this section used to render a hardcoded
   MOCKUP_PRODUCTS array (fabricated ids like "prod-led-bulb", invented
   ratings/review counts and supplier names from the design mockup).
   Every card navigated to a product-detail id that does not exist in
   the database → "Product not found" dead end. The grid now loads the
   best-selling products from /api/products (real ids, real prices,
   real suppliers, real ratings) and renders honest loading / error /
   empty states — never fabricated rows.
   ════════════════════════════════════════════════════════════════════ */

interface ApiSupplier {
  companyName?: string | null
  verificationStatus?: string | null
}

interface ApiProduct {
  id: string
  name: string
  basePrice: number
  moq: number
  unit?: string | null
  ratingAvg?: number | null
  reviewCount?: number | null
  thumbnailUrl?: string | null
  isActive?: boolean
  bundleSize?: number | null
  stockQuantity?: number | null
  variants?: unknown[]
  priceTiers?: {minQty:number;maxQty:number|null;pricePerUnit:number}[]
  supplier?: ApiSupplier | null
}

/** API row → card model. Every field is real or absent — no fallbacks. */
function toHomeProduct(p: ApiProduct): HomeProduct {
  return {
    id: p.id,
    name: p.name,
    price: p.basePrice,
    moq: p.moq,
    unit: p.unit,
    bundleSize: p.bundleSize,
    stockQuantity: p.stockQuantity,
    minimumUnitPrice: Array.isArray(p.variants) && p.variants.length === 0 && Array.isArray(p.priceTiers) ? resolveClientUnitPrice({basePrice:p.basePrice, priceTiers:p.priceTiers, quantity:p.moq}) : null,
    ratingAvg: p.ratingAvg,
    reviewCount: p.reviewCount,
    thumbnailUrl: p.thumbnailUrl,
    supplierName: p.supplier?.companyName ?? null,
    // The DB's verified-supplier state is verificationStatus 'approved'
    // ('pending' suppliers correctly get no chip).
    supplierVerified: p.supplier?.verificationStatus === 'approved' || p.supplier?.verificationStatus === 'verified',
    isFavorited: false,
  }
}

/** Skeleton matching the real card's aspect so the grid doesn't jump. */
function CardSkeleton() {
  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200/90 dark:border-gray-800 overflow-hidden animate-pulse" aria-hidden>
      <div className="aspect-square bg-gray-100 dark:bg-gray-800" />
      <div className="px-2 pt-1.5 pb-2 space-y-1.5">
        <div className="h-3 w-full rounded bg-gray-100 dark:bg-gray-800" />
        <div className="h-3 w-3/4 rounded bg-gray-100 dark:bg-gray-800" />
        <div className="h-4 w-1/2 rounded bg-gray-100 dark:bg-gray-800" />
        <div className="h-2.5 w-2/3 rounded bg-gray-100 dark:bg-gray-800" />
      </div>
    </div>
  )
}

const SKELETONS = Array.from({ length: 12 }, (_, i) => i)

const PAGE_SIZE = 12

/** API row filter + mapper shared by the first page and every appended page. */
function mapProductRows(rows: ApiProduct[]): HomeProduct[] {
  return rows.filter((p) => p && p.id && p.isActive !== false).map(toHomeProduct)
}

export function FeaturedSection() {
  const { t } = useWebLocale()
  const { navigate } = useNavigationStore()
  const [products, setProducts] = useState<HomeProduct[] | null>(null) // null = loading
  const [loadFailed, setLoadFailed] = useState(false)
  const [favoritedIds, setFavoritedIds] = useState<Set<string>>(new Set())
  // t228 social-style infinite scroll (same pattern as search-results-page):
  // a sentinel at the grid end fetches the next /api/products page and APPENDS
  // rows (deduped by id) until the API runs out of pages.
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const pageRef = useRef(1)
  const loadingRef = useRef(false) // guards against concurrent sentinel double-fetches
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      try {
        const res = await fetch(`/api/products?sortBy=soldCount&sortOrder=desc&limit=${PAGE_SIZE}&page=1`, {
          credentials: 'include',
        })
        if (!res.ok) throw new Error(`products ${res.status}`)
        const body = await res.json()
        const rows: ApiProduct[] = Array.isArray(body.data) ? body.data : []
        if (cancelled) return
        const pag = body?.pagination
        setHasMore(pag ? pag.page < pag.totalPages : false)
        pageRef.current = 1
        setProducts(mapProductRows(rows))
      } catch {
        if (!cancelled) setLoadFailed(true)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [retryTick])

  const handleLoadMore = useCallback(async () => {
    if (loadingRef.current) return
    if (!hasMore || products === null) return
    loadingRef.current = true
    setLoadingMore(true)
    try {
      const nextPage = pageRef.current + 1
      const res = await fetch(`/api/products?sortBy=soldCount&sortOrder=desc&limit=${PAGE_SIZE}&page=${nextPage}`, {
        credentials: 'include',
      })
      if (res.ok) {
        const body = await res.json()
        const rows: ApiProduct[] = Array.isArray(body.data) ? body.data : []
        const seen = new Set(products.map((p) => p.id))
        const fresh = mapProductRows(rows).filter((p) => !seen.has(p.id))
        const pag = body?.pagination
        // t228b: append whatever is NEW — including the FINAL page (the old
        // `page < totalPages` gate discarded the last page's rows entirely,
        // so with limit=12/totalPages=2 the grid could never exceed 12).
        // hasMore is computed independently: true only if the API says more
        // pages exist after the one just consumed.
        if (fresh.length > 0) {
          setProducts((prev) => (prev ? [...prev, ...fresh] : fresh))
          pageRef.current = nextPage
        }
        setHasMore(Boolean(pag && pag.page < pag.totalPages))
      } else {
        setHasMore(false)
      }
    } catch {
      // best-effort — keep what we have; the sentinel can retry on re-entry
    } finally {
      loadingRef.current = false
      setLoadingMore(false)
    }
  }, [hasMore, products])

  useEffect(() => {
    if (!hasMore || products === null) return
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void handleLoadMore()
      },
      { rootMargin: '400px 0px' },
    )
    observer.observe(el)
    // t229f: jump-proofing ported from category-products-page (t229d) — a
    // fast scroll (End key, scrollbar drag) can skip the sentinel's
    // intersection transitions and land below it where the observer never
    // fires, silently ending the feed. A passive scroll listener recomputes
    // the geometric condition on every scroll event; handleLoadMore's own
    // loadingRef guard prevents duplicates.
    const onScroll = () => {
      if (el.getBoundingClientRect().top <= window.innerHeight + 400) {
        void handleLoadMore()
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
    }
  }, [hasMore, products, handleLoadMore])

  // Signed-in: seed real wishlist hearts onto the loaded (real) products.
  useEffect(() => {
    let cancelled = false

    const loadWishlist = async () => {
      if (!useAuthStore.getState().isAuthenticated) return
      try {
        const favRes = await fetch('/api/favorites', { credentials: 'include' })
        if (favRes.ok && !cancelled) {
          const favBody = await favRes.json()
          const list: Array<{ product?: { id?: string } }> = Array.isArray(favBody.data) ? favBody.data : []
          const favIds = new Set(list.map((f) => f.product?.id).filter(Boolean) as string[])
          setFavoritedIds(favIds)
        }
      } catch {
        // Keep default wishlist state
      }
    }

    loadWishlist()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section aria-labelledby="featured-products-heading">
      {/* Section header — red bar + title + View All */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <span className="h-5 w-1 rounded-full" style={{ background: '#E31C3D' }} aria-hidden />
          <h2 id="featured-products-heading" className="text-xl font-bold text-gray-900 dark:text-gray-100">
            {t("Featured products")}
          </h2>
        </div>
        <button
          onClick={() => navigate('category-products', { category: 'all' })}
          className="group min-h-11 inline-flex items-center gap-1 text-sm text-primary font-semibold hover:gap-2 transition-all focus-visible:outline-2 focus-visible:outline-primary rounded-lg"
        >
          {t("View All")}{" "}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </button>
      </div>

      {/* Loading — skeletons in the real grid layout */}
      {products === null && !loadFailed && (
        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3 md:gap-3.5 xl:gap-4">
          {SKELETONS.map((i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      )}

      {/* Failure — honest error with retry, never fabricated rows */}
      {loadFailed && (
        <FeaturedLoadError onRetry={() => { setLoadFailed(false); setProducts(null); setRetryTick((t) => t + 1) }} />
      )}

      {/* Loaded */}
      {products !== null && !loadFailed && (
        products.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {t("No products are live in the marketplace yet — check back soon.")}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3 md:gap-3.5 xl:gap-4">
              {products.map((p) => (
                <ProductCard key={p.id} product={{...p, isFavorited: favoritedIds.has(p.id)}} />
              ))}
            </div>

            {/* t228: infinite-scroll sentinel — fetches the next page when visible */}
            {hasMore && (
              <div ref={sentinelRef} aria-hidden className="py-3 text-center">
                {loadingMore && (
                  <p className="text-xs text-muted-foreground">{t("Loading more products…")}</p>
                )}
              </div>
            )}
          </>
        )
      )}
    </section>
  )
}

function FeaturedLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useWebLocale()
  return (
    <div role="status" className="py-10 text-center space-y-2">
      <p className="text-sm text-muted-foreground">
        {t("Featured products couldn't load right now.")}
      </p>
      <button
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 text-sm font-semibold rounded-lg border border-border px-4 py-2 hover:bg-muted/50 transition-colors"
        style={{ color: '#E31C3D' }}
      >
        {t("Try again")}
      </button>
    </div>
  )
}

export default FeaturedSection
