'use client'

import React, { type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { Loader2 } from 'lucide-react'

// Keep the established client-only SPA (including its native WebView contract)
// while the server independently supplies truthful metadata and a readable
// no-JavaScript product summary for shared public listing URLs.
const AppEntry = dynamic(() => import('@/components/app-entry').then(mod=>mod.AppEntry), {
  ssr:false,
  loading:()=><div className="flex min-h-screen flex-col items-center justify-center gap-3">
    <Loader2 aria-hidden className="h-8 w-8 animate-spin text-primary"/><p role="status" className="text-sm text-muted-foreground">Loading marketplace…</p>
  </div>,
})
export function MarketplaceEntry({ fallback }: {fallback?:ReactNode}) {
  return <>{fallback && <noscript>{fallback}</noscript>}<AppEntry/></>
}
