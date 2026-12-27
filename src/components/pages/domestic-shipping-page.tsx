'use client'

import React from 'react'
import { useNavigationStore } from '@/store/navigation-store'
import { ShippingInformationLayout, ShippingAvailabilityNotice } from '@/components/shared/shipping-information-layout'

export function DomesticShippingPage() {
  const navigate = useNavigationStore(s => s.navigate)
  return <ShippingInformationLayout title="Domestic wholesale delivery">
    <ShippingAvailabilityNotice />
    <section className="bg-card border border-border rounded-xl p-4 space-y-3">
      <h2 className="font-semibold">Configured delivery quote</h2>
      <p className="text-sm text-muted-foreground">Enter the actual destination district, chargeable weight and optionally the goods subtotal. Available configured rates and transit estimates depend on the matching zone, weight band and method. Checkout recalculates shipping for each supplier shipment using the recorded product weight.</p>
      <button onClick={() => navigate('shipping-calculator')} className="bg-primary text-primary-foreground min-h-11 rounded-lg px-4 font-semibold text-sm">Check configured rates</button>
    </section>
    <section className="bg-card border border-border rounded-xl p-4 space-y-3">
      <h2 className="font-semibold">Separate delivery arrangement</h2>
      <p className="text-sm text-muted-foreground">If no quote is available, checkout explicitly discloses separately arranged shipping. The supplier can propose an exact BDT fee and written delivery terms for the specific shipment. The buyer can accept that exact revision. The separate agreement does not add a marketplace order charge, settle payment, reserve a warehouse pickup or book a carrier.</p>
      <button onClick={() => navigate('orders')} className="min-h-11 rounded-lg px-4 font-semibold text-sm border border-border">Review my orders</button>
    </section>
    <section className="bg-card border border-border rounded-xl p-4 space-y-2">
      <h2 className="font-semibold">Shipment updates</h2>
      <p className="text-sm text-muted-foreground">Open the actual order for recorded fulfillment milestones and any tracking reference recorded by the operator. Automatic live carrier tracking and SMS delivery are not guaranteed.</p>
      <button onClick={() => navigate('shipping-policy')} className="min-h-11 rounded-lg px-4 font-semibold text-sm border border-border">Published shipping policy</button>
    </section>
  </ShippingInformationLayout>
}
export default DomesticShippingPage
