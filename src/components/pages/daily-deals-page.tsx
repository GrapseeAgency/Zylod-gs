'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { scheduledDealsAvailable, FLASH_DEAL_REASON } from '@/lib/merchandising-availability'
import { motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import { useCartStore } from '@/store/cart-store'
import { useAuthStore } from '@/store/auth-store'
import { toast } from 'sonner'
import { ArrowLeft, HelpCircle, Sun, Zap, AlertTriangle, ShoppingCart } from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'
import { useInfiniteProducts, type InfinitePage } from '@/hooks/use-infinite-products'

interface DailyDeal {
  id: string
  productId: string
  productName: string
  productSlug: string
  productThumbnail: string | null
  originalPrice: number
  dealPrice: number
  discountPercent: number
  moq: number
  unit: string
  rating: number
  supplierName: string
  supplierId: string
  supplierVerified: boolean
  endAt: string
}

const DEALS_PAGE_SIZE = 20

export function DailyDealsPage() {
  const { navigate, goBack } = useNavigationStore()
  const { formatPrice } = useCurrencyStore()
  const { addItem } = useCartStore()

  // t230: social-style infinite scroll — /api/deals is paginated (page/limit,
  // max 50). The shared hook loads page 1, then auto-appends each further
  // page (deduped by deal id) when the sentinel nears the viewport, with a
  // manual "Load more" button fallback. The endpoint wraps its rows as
  // { data: { dailyDeals }, pagination: { daily: {...} } } — the fetcher
  // below adapts that to the hook's flat page shape.
  const fetchDealsPage = useCallback(async (page: number): Promise<InfinitePage<DailyDeal>> => {
    const res = await fetch(`/api/deals?type=daily&limit=${DEALS_PAGE_SIZE}&page=${page}`)
    if (!res.ok) throw new Error(`deals ${res.status}`)
    const body: {
      success?: boolean
      data?: { dailyDeals?: DailyDeal[] }
      pagination?: { daily?: { page?: number; total?: number; totalPages?: number } }
    } = await res.json()
    const rows: DailyDeal[] = Array.isArray(body?.data?.dailyDeals) ? body.data.dailyDeals : []
    const pag = body?.pagination?.daily
    return {
      data: rows,
      pagination: {
        page: typeof pag?.page === 'number' ? pag.page : page,
        total: typeof pag?.total === 'number' ? pag.total : rows.length,
        totalPages: typeof pag?.totalPages === 'number' ? pag.totalPages : 1,
      },
    }
  }, [])

  const {
    items: deals,
    loading: isLoading,
    loadingMore,
    hasMore,
    sentinelRef,
    loadMore,
    failed,
  } = useInfiniteProducts<DailyDeal>(fetchDealsPage)
  const loadError = failed ? 'Daily deals are unavailable right now.' : null

  const [nowTs, setNowTs] = useState(Date.now())

  // Live countdown to the end of the deal day (real expiry from the API).
  // t221 SMOOTHNESS: the displayed value is HOURS ("Xh left", line ~147) —
  // the previous 1 Hz tick re-rendered the whole page (hero + framer-motion
  // grid) 3600× more often than the shown value could ever change, a pure
  // dropped-frame tax while scrolling inside the native WebView. A 60 s tick
  // is still 60× finer than the display granularity.
  useEffect(() => {
    if (deals.length === 0) return
    const timer = setInterval(() => setNowTs(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [deals.length])

  // Highest discount leads the page as Deal of the Day
  const sortedDeals = useMemo(
    () => [...deals].sort((a, b) => b.discountPercent - a.discountPercent),
    [deals]
  )
  const heroDeal = sortedDeals[0]
  const restDeals = sortedDeals.slice(1)

  const endsAt = useMemo(() => {
    if (sortedDeals.length === 0) return null
    return new Date(sortedDeals[0].endAt)
  }, [sortedDeals])

  const hoursLeft = endsAt ? Math.max(0, Math.floor((endsAt.getTime() - nowTs) / 3600000)) : null

  const handleAddToCart = async (e: React.MouseEvent, deal: DailyDeal) => {
    e.stopPropagation()
    // t197 ACCOUNT WALL — a guest never grows a cart (PDP parity).
    if (!useAuthStore.getState().isAuthenticated) {
      toast.error('Sign in to add products to your cart')
      navigate('login')
      return
    }
    if (!(await addItem({
      id: deal.productId,
      productId: deal.productId,
      productName: deal.productName,
      productSlug: deal.productSlug,
      productImage: deal.productThumbnail,
      variantId: null,
      variantName: null,
      variantValue: null,
      unitPrice: deal.dealPrice,
      totalPrice: deal.dealPrice * deal.moq,
      quantity: deal.moq,
      moq: deal.moq,
      maxOrderQty: null,
      supplierId: deal.supplierId,
      supplierName: deal.supplierName,
      supplierSlug: deal.supplierId,
      unit: deal.unit,
      priceTiers: [],
    }))) return
    toast.success(`Added ${deal.productName} to cart!`, {
      description: `Today's deal price applied — MOQ ${deal.moq} ${deal.unit}.`,
    })
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-gray-950 pb-24 md:pb-8">
      {/* ─── Top Nav Bar ─── */}
      <header className="sticky top-0 z-40 bg-white dark:bg-gray-900 border-b border-[#E0E0E0] dark:border-gray-800 h-14 flex items-center justify-between px-4 md:hidden">
        <button
          onClick={goBack}
          className="p-2 -ml-2 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition-colors"
          aria-label="Go back"
        >
          <ArrowLeft className="h-5 w-5 text-primary" />
        </button>
        <span className="text-lg font-bold text-primary">Zylod</span>
        <button
          onClick={() => navigate('help-center')}
          className="p-2 -mr-2 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition-colors"
          aria-label="Help"
        >
          <HelpCircle className="h-5 w-5 text-[#6B7280] dark:text-gray-400" />
        </button>
      </header>

      <div className="max-w-md mx-auto px-4 pt-6 space-y-6 md:max-w-5xl md:px-6 md:pt-8">
        {/* ─── Editorial Headline ─── */}
        <div className="text-center">
          <h1 className="text-2xl md:text-3xl font-serif font-black text-[#1A1A1A] dark:text-white tracking-tight">
            Daily Deal Program
          </h1>
          {!scheduledDealsAvailable()&&<p className="text-xs text-muted-foreground">{FLASH_DEAL_REASON}</p>}
          <p className="text-xs text-[#6B7280] dark:text-gray-400 mt-1.5 leading-relaxed">
            {scheduledDealsAvailable()?'Exclusive wholesale lots, available for 24 hours.':'No new daily deal can be published or purchased through this program.'}
            {scheduledDealsAvailable() && hoursLeft !== null && hoursLeft > 0 && ` ${hoursLeft}h left today.`}
          </p>
        </div>

        {/* ─── Loading State ─── */}
        {isLoading && (
          <PageLoader label="Loading today's deals…" />
        )}

        {/* ─── Error / Empty States ─── */}
        {!isLoading && loadError && (
          <div className="flex flex-col items-center gap-3 py-16">
            <AlertTriangle className="w-8 h-8 text-primary" />
            <p className="text-sm text-[#4B5563] dark:text-gray-300">{loadError}</p>
          </div>
        )}

        {!isLoading && !loadError && deals.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <Sun className="w-8 h-8 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
            <p className="text-sm text-[#6B7280] dark:text-gray-400 max-w-[260px]">
              Today&apos;s picks have sold out. A fresh selection drops at midnight.
            </p>
            <button
              onClick={() => navigate('flash-deals')}
              className="mt-1 px-4 py-2 bg-primary hover:bg-primary/90 text-white text-xs font-semibold rounded-lg"
            >
              Browse Flash Deals
            </button>
          </div>
        )}

        {/* ─── Deal of the Day Card ─── */}
        {heroDeal && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            onClick={() => navigate('product-detail', { productId: heroDeal.productId })}
            className="bg-white dark:bg-gray-900 rounded-2xl border border-[#E0E0E0] dark:border-gray-800 overflow-hidden shadow-sm hover:shadow-md transition-shadow cursor-pointer md:max-w-3xl md:mx-auto md:w-full"
          >
            <div className="relative aspect-[16/10] w-full bg-gray-100 dark:bg-gray-900">
              {heroDeal.productThumbnail ? (
                 
                <img
                  src={heroDeal.productThumbnail}
                  alt={heroDeal.productName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Sun className="h-10 w-10 text-gray-300" />
                </div>
              )}
            </div>

            <div className="p-4 bg-gradient-to-b from-white via-[#FAF4F5] to-white dark:from-gray-900 dark:via-[#1a0a0d] dark:to-gray-900">
              <span className="inline-block bg-primary text-white text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded mb-2">
                Deal of the Day · -{heroDeal.discountPercent}%
              </span>

              <h2 className="font-serif font-bold text-base text-[#1A1A1A] dark:text-white leading-snug line-clamp-2">
                {heroDeal.productName}
              </h2>

              <div className="flex items-center justify-between mt-3 pt-1">
                <div>
                  <div className="text-xl font-bold text-primary">
                    {formatPrice(heroDeal.dealPrice)}
                    <span className="text-xs font-normal text-[#6B7280] dark:text-gray-400"> / {heroDeal.unit}</span>
                  </div>
                  <div className="text-xs text-[#6B7280] dark:text-gray-400">
                    <span className="line-through">{formatPrice(heroDeal.originalPrice)}</span> MSRP · MOQ {heroDeal.moq}
                  </div>
                </div>

                <button
                  onClick={(e) => handleAddToCart(e, heroDeal)}
                  className="px-5 py-2.5 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-lg shadow-sm transition-colors"
                >
                  Add to Cart
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* ─── Section: Today's Picks ─── */}
        {restDeals.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Sun className="h-4 w-4 text-[#F59E0B]" />
              <h2 className="text-lg font-serif font-bold text-[#1A1A1A] dark:text-white">Today&apos;s Picks</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
              {restDeals.map((deal, idx) => (
                <motion.div
                  key={deal.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.05, 0.5) }}
                  onClick={() => navigate('product-detail', { productId: deal.productId })}
                  className="bg-white dark:bg-gray-900 rounded-2xl border border-[#E0E0E0] dark:border-gray-800 overflow-hidden shadow-sm hover:shadow-md transition-shadow cursor-pointer"
                >
                  <div className="relative aspect-[16/8] w-full bg-gray-100 dark:bg-gray-900">
                    {deal.productThumbnail ? (
                       
                      <img src={deal.productThumbnail} alt={deal.productName} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ShoppingCart className="h-8 w-8 text-gray-300" />
                      </div>
                    )}
                    <span className="absolute top-3 right-3 bg-primary text-white text-[11px] font-extrabold px-2.5 py-0.5 rounded shadow">
                      -{deal.discountPercent}%
                    </span>
                  </div>

                  <div className="p-4">
                    <h3 className="font-bold text-sm text-[#1A1A1A] dark:text-white line-clamp-1">{deal.productName}</h3>
                    <div className="text-base font-bold text-primary mt-1">
                      {formatPrice(deal.dealPrice)}
                      <span className="text-xs font-normal text-[#6B7280] dark:text-gray-400"> / {deal.unit}</span>{' '}
                      <span className="text-xs font-normal text-gray-400 dark:text-gray-500 dark:text-gray-400 line-through">{formatPrice(deal.originalPrice)}</span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-gray-400 mt-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                      <span>MOQ: {deal.moq} {deal.unit}</span>
                      <button
                        onClick={(e) => handleAddToCart(e, deal)}
                        className="font-semibold text-primary hover:text-[#A50D24]"
                      >
                        Add to Cart
                      </button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {/* ─── Infinite scroll: sentinel + manual fallback ─── */}
        {!isLoading && !loadError && hasMore && (
          <>
            {/* Sentinel — fetches the next page when it nears the viewport */}
            <div ref={sentinelRef} aria-hidden className="py-3 text-center">
              {loadingMore && (
                <p className="text-xs text-muted-foreground">Loading more deals…</p>
              )}
            </div>

            {/* Fallback for when the sentinel never fires (e.g. no scrolling) */}
            <div className="text-center">
              <button
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="inline-flex items-center gap-1.5 text-sm font-semibold rounded-lg border border-border px-4 py-2 hover:bg-muted/50 transition-colors disabled:opacity-60"
                style={{ color: '#E31C3D' }}
              >
                {loadingMore ? 'Loading…' : 'Load more deals'}
              </button>
            </div>
          </>
        )}

        {/* ─── Cross-link: Flash Deals ─── */}
        {!isLoading && deals.length > 0 && (
          <button
            onClick={() => navigate('flash-deals')}
            className="w-full md:max-w-3xl md:mx-auto bg-white dark:bg-gray-900 rounded-2xl p-4 flex items-center gap-3 shadow-sm hover:border-[#FF4D6D]/40 border border-gray-200 dark:border-gray-800 transition-all text-left"
          >
            <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center shrink-0">
              <Zap className="h-5 w-5 text-[#FF4D6D]" />
            </div>
            <div className="flex-1">
              <h4 className="text-sm font-bold text-white">Flash Deal Program</h4>
              <p className="text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400 mt-0.5">Steeper cuts, ticking clock — while stock lasts.</p>
            </div>
          </button>
        )}
      </div>
    </div>
  )
}

export default DailyDealsPage
