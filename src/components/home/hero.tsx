'use client'

import { useWebLocale } from '@/lib/web-locale'
import React from 'react'
import { Globe } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { HeroIntelligentSearch } from './hero-intelligent-search'

/* ════════════════════════════════════════════════════════════════════
   Hero — Intelligent Wholesale Product Search Hub
   Dedicated to products only with natural language parsing (price limits,
   wholesale MOQ constraints, sorting intent), live predictive typeahead,
   and zero-state search history & prompts.
   ════════════════════════════════════════════════════════════════════ */

const TRENDING_TAGS = ['Cotton Fabric', 'Jute Bag', 'Rice', 'Towel', 'Smartphone', 'Packaging']

export function Hero() {
  const { t } = useWebLocale()
  const { navigate } = useNavigationStore()

  return (
    <section
      aria-label={t("Zylod wholesale marketplace")}
      data-theme-lock="light"
      className="relative z-20 rounded-2xl border border-primary/10"
      style={{ background: 'linear-gradient(100deg, #FFF7F7 0%, #FDF0F1 55%, #FBE9EC 100%)' }}
    >
      <div className="relative flex">
        {/* ── Left column: Intelligent Product Search & Trending Pills ── */}
        <div className="relative z-10 flex flex-col justify-center w-full max-w-none py-3 sm:py-4 px-3 sm:px-5">
          {/* Mobile Home does not render the desktop account menu. Keep a
              compact real language-settings entry point beside discovery. */}
          <div className="flex items-center justify-between gap-2 mb-1 md:contents">
            <h1 className="text-base font-bold tracking-tight text-foreground md:sr-only">{t("Zylod Wholesale")}</h1>
            <button type="button" onClick={() => navigate('language-settings')} aria-label={t('Language & Currency')}
              className="md:hidden min-h-11 inline-flex items-center gap-1.5 px-2 text-xs font-semibold text-primary focus-visible:outline-2 focus-visible:outline-primary rounded-lg">
              <Globe className="h-4 w-4" aria-hidden /> <span lang="bn">বাংলা</span><span aria-hidden>/</span><span lang="en">English</span>
            </button>
          </div>
          {/* Most Advanced Intelligent Search for Products Only */}
          <HeroIntelligentSearch />

          {/* Trending pills */}
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400 shrink-0">{t("Try:")}</span>
            {TRENDING_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => navigate('search-results', { query: tag })}
                className="min-h-11 px-3 py-1.5 rounded-full text-xs focus-visible:outline-2 focus-visible:outline-primary font-medium text-gray-700 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)] hover:shadow-md hover:text-[#E31C3D] hover:border-red-200 active:scale-95 transition-all whitespace-nowrap border border-transparent"
              >
                {tag}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
