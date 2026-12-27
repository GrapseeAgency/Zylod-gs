'use client'

import { ArrowLeft, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'

export function LogisticsDeliveryPolicyPage() {
  const {navigate,goBack}=useNavigationStore()
  return <main className="max-w-3xl mx-auto px-4 py-6 space-y-4">
    <Button variant="ghost" onClick={goBack}><ArrowLeft className="w-4 h-4 mr-2"/> Back</Button>
    <section className="rounded-2xl border p-5 bg-card space-y-3">
      <Truck className="w-7 h-7 text-primary"/>
      <h1 className="text-xl font-bold">Wholesale delivery and pickup</h1>
      <p className="text-sm text-muted-foreground">Shipping depends on each supplier, destination, weight and configured method. Zylod does not automatically book named courier partners through this application.</p>
      <h2 className="font-semibold">Supplier-arranged shipping</h2>
      <p className="text-sm">If checkout includes a shipping quote, review the method, price and estimated time before ordering. Where delivery is agreed separately, confirm the final fee and arrangements directly with the supplier. A dispatch estimate is not a guarantee.</p>
      <h2 className="font-semibold">Tracking and pickup</h2>
      <p className="text-sm">A supplier can record a waybill and shipment status. For pickup, confirm the verified warehouse location and collection time with the supplier. Consult your order for the most recent recorded status.</p>
      <div className="flex flex-wrap gap-2"><Button onClick={()=>navigate('orders')}>My orders</Button><Button variant="outline" onClick={()=>navigate('help-center')}>Report a delivery problem</Button></div>
    </section>
  </main>
}
export default LogisticsDeliveryPolicyPage
