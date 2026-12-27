'use client'

import React from 'react'
import { useNavigationStore } from '@/store/navigation-store'
import { ShippingInformationLayout, ShippingAvailabilityNotice } from '@/components/shared/shipping-information-layout'

export function InternationalShippingPage() {
  const navigate = useNavigationStore(s => s.navigate)
  return <ShippingInformationLayout title="International wholesale inquiries">
    <ShippingAvailabilityNotice />
    <section className="bg-card border border-border rounded-xl p-4 space-y-3">
      <h2 className="font-semibold">Request goods information from a supplier</h2>
      <p className="text-sm text-muted-foreground">If sourcing goods for an international destination, describe the actual requested products, quantities and destination in the inquiry. Ask the supplier what shipment arrangements they can actually offer before making a commitment.</p>
      <p className="text-sm">An RFQ can record a goods inquiry or an exact offer; it does not book cross-border freight or confirm export/import services.</p>
      <button onClick={() => navigate('quote-request')} className="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground font-semibold text-sm">Request a goods quote</button>
    </section>
    <section className="bg-card border border-border rounded-xl p-4 space-y-3">
      <h2 className="font-semibold">Services not verified</h2>
      <p className="text-sm text-muted-foreground">This marketplace does not currently provide a verified automated international carrier or customs-booking workflow. Carrier, shipping dates, charges, documents, customs responsibilities and any separate settlement need confirmation for the actual shipment.</p>
      <button onClick={() => navigate('help-center')} className="min-h-11 px-4 rounded-lg border border-border font-semibold text-sm">Help center</button>
    </section>
  </ShippingInformationLayout>
}
export default InternationalShippingPage
