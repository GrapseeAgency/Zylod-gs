'use client'

import { useWebLocale } from '@/lib/web-locale'
import React from 'react'
import { Hero } from '@/components/home/hero'
import { LeftRail } from '@/components/home/left-rail'
import { FeaturedSection } from '@/components/home/featured-section'
import { RecentlyViewedRail } from '@/components/home/recently-viewed-rail'

/** Buyer-first discovery. Search and categories always precede merchandising.
 * Optional service or seller information belongs below the shopping surface. */
export function HomePage() {
  const { t } = useWebLocale()
  return <main className="bg-background text-foreground min-w-0">
    <div className="mx-auto max-w-[1520px] px-3 sm:px-5 lg:px-8 py-3 sm:py-5">
      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-4 lg:gap-6 items-start">
        <div className="lg:col-start-2 lg:row-start-1 min-w-0"><Hero /></div>
        <aside aria-label={t("Browse the catalog")} className="lg:col-start-1 lg:row-start-1 lg:row-span-2 min-w-0"><LeftRail /></aside>
        <div className="lg:col-start-2 lg:row-start-2 min-w-0 space-y-6">
          <FeaturedSection />
          <RecentlyViewedRail />
        </div>
      </div>
    </div>
  </main>
}
export default HomePage
