'use client'

import { useWebLocale } from '@/lib/web-locale'
import React, { useEffect, useState } from 'react'
import { LayoutGrid, ChevronRight, Package, ArrowRight } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'

type CatalogCategory = { id: string; slug: string; name: string; productCount?: number }

/** One truthful category source at every breakpoint. Static slug aliases cannot
 * send a buyer to an empty listing when the catalog changes. */
export function LeftRail() {
  const { t } = useWebLocale()
  const { navigate } = useNavigationStore()
  const [categories, setCategories] = useState<CatalogCategory[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState('loading')
    fetch('/api/categories', { signal: controller.signal })
      .then(async r => {
        if (!r.ok) throw Error('categories')
        const data = await r.json()
        if (!Array.isArray(data.data)) throw Error('categories')
        if (controller.signal.aborted) return
        setCategories(data.data.filter((c: CatalogCategory) => c.id && c.slug && c.name))
        setState('ready')
      })
      .catch(() => { if (!controller.signal.aborted) setState('error') })
    return () => controller.abort()
  }, [retry])
  return (
    <nav aria-label={t("Product categories")} className="min-w-0 rounded-2xl bg-card border border-border p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h2 className="flex items-center gap-2 font-bold text-base"><LayoutGrid className="h-5 w-5 text-primary" />{" "}{t("Categories")}</h2>
        <button onClick={() => navigate('category-navigation')} className="min-h-11 text-xs font-semibold text-primary inline-flex items-center gap-1">{t("View all")}{" "}<ArrowRight className="h-4 w-4" /></button>
      </div>
      {state === 'loading' && <p role="status" className="text-sm text-muted-foreground py-2">{t("Loading categories…")}</p>}
      {state === 'error' && <button className="min-h-11 text-primary text-sm" onClick={() => setRetry(n => n+1)}>{t("Could not load categories. Retry")}</button>}
      {state === 'ready' && categories.length === 0 && <p className="text-sm text-muted-foreground py-2">{t("No categories are available yet.")}</p>}
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-x-2 gap-y-1">
        {categories.map((cat, idx) => (
          <li key={cat.id} className={idx >= 6 ? 'hidden lg:block' : idx >= 4 ? 'hidden sm:block' : undefined}>
            <a href={'/?page=category-products&category='+encodeURIComponent(cat.slug)}
              onClick={e => { if (e.button===0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {e.preventDefault();navigate('category-products',{category:cat.slug})} }}
              className="min-h-12 px-2 py-2 flex items-center gap-2 rounded-xl hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary transition-colors">
              <span className="h-8 w-8 shrink-0 bg-primary/10 text-primary rounded-lg grid place-items-center"><Package className="h-4 w-4" aria-hidden /></span>
              <span className="text-xs sm:text-sm font-medium leading-snug flex-1 min-w-0">{cat.name}</span>
              <ChevronRight className="hidden lg:block h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
