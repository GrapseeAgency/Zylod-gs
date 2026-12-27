'use client'

import React from 'react'
import { ArrowLeft, Info } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'

export function ShippingInformationLayout({ title, children }: { title: string; children: React.ReactNode }) {
  const goBack = useNavigationStore(s => s.goBack)
  return <main className="min-h-screen max-w-3xl mx-auto px-4 py-4 pb-24 md:px-6 md:pb-10 space-y-5">
    <button onClick={goBack} className="min-h-11 rounded-lg px-2 inline-flex gap-2 items-center text-sm font-medium"><ArrowLeft size={18}/> Back</button>
    <h1 className="text-xl md:text-2xl font-bold">{title}</h1>
    {children}
  </main>
}

export function ShippingAvailabilityNotice() {
  return <aside aria-label="Current logistics tool availability" className="rounded-xl border border-border bg-muted/40 p-4 flex items-start gap-3 min-w-0">
    <Info size={20} className="text-primary shrink-0 mt-0.5"/>
    <div className="space-y-2 text-sm">
      <p className="font-semibold">Current platform logistics tools</p>
      <p>Check operator-configured estimates for a specific destination and weight, or agree separate supplier delivery terms for an unquoted shipment. No universal district coverage, named carrier booking, physical pickup, guaranteed transit date, international booking or live carrier tracking is verified by these tools.</p>
      <p className="text-muted-foreground">Published policy and FAQ wording is shown as recorded. Confirm any service or discrepancy with support before relying on it.</p>
    </div>
  </aside>
}
