'use client'

import { useWebLocale } from '@/lib/web-locale'
import React, { useEffect, useState } from 'react'
import { Star, Heart, BadgeCheck, ArrowUpRight, Package } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useCurrencyStore } from '@/store/currency-store'
import { toast } from 'sonner'

export interface HomeProduct {
  id: string
  name: string
  price: number
  moq: number
  unit?: string | null
  bundleSize?: number | null
  stockQuantity?: number | null
  // Only offer a minimum estimate when variant choices cannot alter the price.
  minimumUnitPrice?: number | null
  ratingAvg?: number | null
  reviewCount?: number | null
  thumbnailUrl?: string | null
  supplierName?: string | null
  supplierVerified?: boolean | null
  isFavorited?: boolean
}

export function ProductCard({ product, action }: { product: HomeProduct; action?: React.ReactNode }) {
  const { t } = useWebLocale()
  const { navigate } = useNavigationStore()
  const { isAuthenticated } = useAuthStore()
  const { formatPrice } = useCurrencyStore()
  const [wished, setWished] = useState(Boolean(product.isFavorited))
  const [toggling, setToggling] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  useEffect(() => { setWished(Boolean(product.isFavorited)) }, [product.id, product.isFavorited])
  useEffect(() => { setImageFailed(false) }, [product.thumbnailUrl])
  const href = '/?page=product-detail&productId=' + encodeURIComponent(product.id)
  const price = product.minimumUnitPrice ?? product.price
  const unit = product.bundleSize && product.bundleSize > 1 ? 'bundle' : product.unit
  const canCalculate = product.minimumUnitPrice != null && unit && product.moq > 0
  const cannotBuy = product.stockQuantity != null && product.stockQuantity < product.moq
  const hasRating = Number(product.ratingAvg) > 0

  const toggle = async () => {
    if (!isAuthenticated) { toast.error(t('Sign in to save products')); navigate('login'); return }
    if (toggling) return
    setToggling(true)
    try {
      const res = wished
        ? await fetch('/api/wishlist?productId=' + encodeURIComponent(product.id), { method:'DELETE', credentials:'include' })
        : await fetch('/api/wishlist', {method:'POST', credentials:'include', headers:{'Content-Type':'application/json'}, body:JSON.stringify({productId:product.id})})
      if (!res.ok) throw new Error('Could not update your wishlist')
      setWished(!wished)
      toast.success(t(wished ? 'Removed from wishlist' : 'Saved to wishlist'))
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Wishlist unavailable') }
    finally { setToggling(false) }
  }
  return (
    <article className="relative min-w-0 group rounded-2xl overflow-hidden bg-card border border-border hover:border-primary/30 transition-colors">
      <a href={href} onClick={e => {
        if (e.button===0 && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          e.preventDefault(); navigate('product-detail',{productId:product.id})
        }
      }} className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary">
        <div className="relative aspect-[5/4] bg-muted/40 overflow-hidden grid place-items-center p-2 sm:p-3">
          {product.thumbnailUrl && !imageFailed
            ? <img src={product.thumbnailUrl} alt={product.name} loading="lazy" onError={() => setImageFailed(true)} className="h-full w-full object-contain group-hover:scale-[1.02] motion-safe:transition-transform" />
            : <div className="flex flex-col items-center gap-1 text-muted-foreground"><Package className="h-9 w-9" aria-hidden /><span className="text-xs">{t("No photo")}</span></div>}
        </div>
        <div className="p-3 sm:p-4 space-y-2">
          <h3 className="text-[13px] sm:text-sm font-semibold leading-snug min-h-[2.5em]">{product.name}</h3>
          <div className="flex flex-wrap items-baseline gap-x-1 leading-tight">
            <span className="text-lg font-bold tracking-tight text-primary tabular-nums">{formatPrice(price)}</span>
            {unit && <span className="text-xs text-muted-foreground">/ {unit}</span>}
          </div>
          <div className="rounded-lg bg-muted/50 p-2 leading-snug text-xs">
            <p className="font-semibold text-foreground">{t("Min.")}{" "}{product.moq.toLocaleString()} {unit || 'units'}</p>
            {product.bundleSize && product.bundleSize > 1 && <p className="text-muted-foreground">{product.bundleSize} {product.unit || 'units'}{" "}{t("per bundle")}</p>}
            {cannotBuy ? <p className="font-medium text-destructive">{t("Minimum unavailable")}</p> : canCalculate
              ? <p className="mt-0.5 text-muted-foreground">{formatPrice(price * product.moq)}{" "}{t("min. before delivery")}</p>
              : <p className="mt-0.5 text-muted-foreground">{t("View buying options")}</p>}
          </div>
          <div className="text-xs leading-snug text-muted-foreground space-y-1">
            {product.supplierName && <p className="break-words">{product.supplierName}</p>}
            {product.supplierVerified && <p className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400"><BadgeCheck className="h-4 w-4 shrink-0" aria-hidden />{" "}{t("Verified supplier")}</p>}
            {hasRating && <p className="flex gap-1 items-center"><Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500" aria-hidden /> {product.ratingAvg!.toFixed(1)} {product.reviewCount ? '('+product.reviewCount+')' : ''}</p>}
          </div>
          <span className="text-xs font-semibold text-primary inline-flex items-center gap-1 min-h-8">{t("View buying options")}{" "}<ArrowUpRight className="h-3.5 w-3.5" /></span>
        </div>
      </a>
      {action && <div className="px-3 pb-3 sm:px-4">{action}</div>}
      <button type="button" className="absolute top-2 right-2 h-11 w-11 grid place-items-center bg-card text-primary border border-border rounded-full shadow-sm focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
        onClick={toggle} disabled={toggling} aria-label={t(wished ? 'Remove from wishlist' : 'Save to wishlist')} aria-pressed={wished}>
        <Heart className={'h-5 w-5 '+(wished ? 'fill-current' : '')} aria-hidden />
      </button>
    </article>
  )
}
