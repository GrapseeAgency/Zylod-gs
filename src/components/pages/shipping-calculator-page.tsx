'use client'

import React from 'react'
import { ArrowLeft } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { ShippingQuoteForm } from '@/components/shared/shipping-quote-form'

export function ShippingCalculatorPage() {
  const goBack = useNavigationStore(s => s.goBack)
  return <main className="min-h-screen bg-background px-4 py-4 pb-24 md:pb-10 max-w-3xl mx-auto space-y-4">
    <button onClick={goBack} className="inline-flex gap-2 items-center min-h-11 rounded-lg px-2 text-sm font-medium"><ArrowLeft size={18} /> Back</button>
    <header><h1 className="text-xl md:text-2xl font-bold">Freight calculator</h1><p className="text-sm text-muted-foreground mt-1">Check a configured estimate for your actual shipment.</p></header>
    <ShippingQuoteForm />
  </main>
}

export default ShippingCalculatorPage
