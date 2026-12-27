'use client'

import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ArrowLeft, Gem, Sparkles, Clock, ShoppingBag
} from 'lucide-react'

/* t187-d: the REAL deal row — everything comes from /api/deals/exclusive,
   which serves only live promotion campaigns joined to live products. No
   invented VIP tier, factory name, or countdown exists anymore. */
interface ExclusiveDeal {
  id: string
  productId: string
  name: string
  slug: string
  thumbnailUrl: string | null
  supplierName: string | null
  regularPriceBDT: number
  dealPriceBDT: number | null
  promotionName: string
  promotionType: string
  promotionValue: number
  maxDiscount: number | null
  minOrderAmount: number | null
  validUntil: string
  moq: number
  stockAvailable: number
}

export function ExclusiveDealsPage() {
  const { navigate, goBack } = useNavigationStore()
  const { formatPrice } = useCurrencyStore()

  const [deals, setDeals] = useState<ExclusiveDeal[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/deals/exclusive')
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.data)) {
          setDeals(data.data)
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="flex flex-col min-h-screen bg-background text-gray-900 dark:text-white">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-card/95 backdrop-blur-md border-b border-slate-200 dark:border-neutral-800 px-4 py-3.5 flex items-center justify-between shadow-sm md:hidden">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-card transition md:hidden">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex items-center gap-2">
            <Gem className="w-5 h-5 text-amber-500 dark:text-amber-400" />
            <h1 className="font-bold text-base">VIP Exclusive Deals</h1>
          </div>
        </div>

        <Button
          size="sm"
          onClick={() => navigate('vip-membership')}
          className="h-8 text-xs font-bold bg-amber-400 hover:bg-amber-500 text-slate-950 rounded-xl"
        >
          My VIP Status
        </Button>
      </div>

      <div className="flex-1 px-4 py-4 md:px-6 md:py-6 max-w-3xl mx-auto lg:max-w-6xl w-full space-y-4 md:space-y-6 pb-24 md:pb-8">
        {/* Banner */}
        <div className="bg-gradient-to-r from-amber-600 via-yellow-600 to-amber-700 rounded-3xl p-5 md:p-6 text-slate-950 shadow-xl space-y-1.5 md:flex md:items-center md:justify-between md:gap-6 md:space-y-0">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-neutral-100">
              <Sparkles className="w-4 h-4" /> Live Supplier Promotions
            </div>
            <h2 className="text-base sm:text-lg md:text-2xl font-black">Active Wholesale Campaigns</h2>
            <p className="text-xs text-slate-900 dark:text-neutral-100">
              Time-boxed promotions from real suppliers — pricing comes straight from each campaign&apos;s actual terms, applied again at checkout.
            </p>
          </div>

          <Button
            size="sm"
            onClick={() => navigate('vip-membership')}
            className="hidden md:inline-flex h-9 text-xs font-bold bg-neutral-950 hover:bg-neutral-900 text-amber-400 rounded-xl shrink-0"
          >
            My VIP Status
          </Button>
        </div>

        {/* Deals Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
          {loading ? (
            [1, 2, 3, 4].map(i => (
              <div key={i} className="bg-white dark:bg-card rounded-3xl p-4 border border-slate-200 dark:border-neutral-700 animate-pulse space-y-3">
                <Skeleton className="h-28 w-full rounded-2xl bg-slate-200 dark:bg-gray-800" />
                <Skeleton className="h-4 w-3/4 rounded bg-slate-200 dark:bg-gray-800" />
              </div>
            ))
          ) : deals.length === 0 ? (
            <div className="col-span-2 lg:col-span-3 text-center py-16 text-slate-400 dark:text-neutral-500">
              No exclusive deals active at this moment.
            </div>
          ) : (
            deals.map(deal => {
              // Real countdown from the campaign's actual end time.
              const msLeft = new Date(deal.validUntil).getTime() - Date.now()
              const hoursLeft = Math.floor(msLeft / 3600000)
              const realSaving = deal.dealPriceBDT != null
                ? deal.regularPriceBDT - deal.dealPriceBDT
                : 0
              return (
              <div
                key={deal.id}
                onClick={() => navigate('product-detail', { id: deal.productId })}
                className="bg-white dark:bg-card/90 border border-slate-200 dark:border-neutral-700 rounded-3xl p-4 space-y-3 shadow-sm hover:border-amber-400 transition cursor-pointer flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge className="bg-amber-400/10 text-amber-600 dark:text-amber-400 border border-amber-400/30 text-[10px] uppercase font-bold max-w-full whitespace-normal">
                      {deal.promotionName}
                    </Badge>
                    {msLeft > 0 && (
                      <span className="text-[10px] text-slate-400 dark:text-neutral-500 flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" /> Ends in {Math.max(1, hoursLeft)}h
                      </span>
                    )}
                  </div>

                  <div className="aspect-[16/9] w-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-card flex items-center justify-center">
                    {/* t187-d: neutral icon placeholder — no invented stock photo */}
                    {deal.thumbnailUrl ? (
                      <img
                        src={deal.thumbnailUrl}
                        alt={deal.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ShoppingBag className="w-8 h-8 text-slate-300 dark:text-neutral-600" />
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white line-clamp-2">{deal.name}</h3>
                    <p className="text-[11px] text-slate-400 dark:text-neutral-500 truncate">
                      {deal.supplierName ? `${deal.supplierName} · ` : ''}MOQ: {deal.moq} Units
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-neutral-700/80 flex items-center justify-between">
                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-base font-black text-amber-600 dark:text-amber-400">
                        {formatPrice(deal.dealPriceBDT ?? deal.regularPriceBDT)}
                      </span>
                      {realSaving > 0 && (
                        <span className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 line-through">{formatPrice(deal.regularPriceBDT)}</span>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground">Base unit price. {deal.promotionType==='percentage'?`${deal.promotionValue}%`:formatPrice(deal.promotionValue)} off eligible order subtotal, not per unit.{deal.minOrderAmount!=null?` Minimum ${formatPrice(deal.minOrderAmount)}.`:''}{deal.maxDiscount!=null?` Cap ${formatPrice(deal.maxDiscount)}.`:''} Checkout applies the best eligible campaign.</p>
                  </div>

                  <Button
                    size="sm"
                    className="bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs rounded-xl"
                  >
                    View Lot →
                  </Button>
                </div>
              </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

export default ExclusiveDealsPage
