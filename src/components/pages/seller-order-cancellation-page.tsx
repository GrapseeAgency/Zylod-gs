'use client'

import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import { Button } from '@/components/ui/button'
import { ArrowLeft, AlertTriangle } from 'lucide-react'
import { useWebLocale } from '@/lib/web-locale'

/** Seller cancellation policy is not exposed by the fulfillment mutation.
 * Never offer a broken cancelled-status PATCH or imply a refund. */
export function SellerOrderCancellationPage(){
  const {navigate,goBack,pageParams}=useNavigationStore(),{t}=useWebLocale()
  const user=useAuthStore(s=>s.isAuthenticated?s.user:null)
  if(!user||user.userType!=='supplier')return <AccountGate title="Supplier account required" message="Order review belongs to your supplier account."/>
  const orderId=pageParams?.orderId,subOrderId=pageParams?.subOrderId
  return <div className="min-h-screen bg-background pb-24 md:pb-10">
    <header className="sticky top-0 bg-card border-b px-4 py-3 flex items-center gap-2">
      <Button variant="ghost" size="icon" className="size-11" aria-label={t('Back')} onClick={goBack}><ArrowLeft size={20}/></Button><h1 className="font-semibold text-lg">{t('Cancellation review')}</h1>
    </header>
    <main className="max-w-xl mx-auto p-4 space-y-4">
      <section className="rounded-xl border bg-card p-5 space-y-3">
        <AlertTriangle className="text-primary" size={26}/>
        <h2 className="font-semibold">{t('Seller cancellation is not available here')}</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">{t('This page cannot cancel a shipment or issue a refund. Review the actual order and contact Zylod support for the supported cancellation review. Keep existing fulfillment and payment obligations unchanged until a decision is recorded.')}</p>
        {orderId&&<p className="text-xs text-muted-foreground break-all">Order reference: {orderId}{subOrderId?` · Shipment reference: ${subOrderId}`:''}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Button className="min-h-11" onClick={()=>navigate('help-center')}>{t('Get support')}</Button>
          {orderId&&<Button variant="outline" className="min-h-11" onClick={()=>navigate('seller-order-detail',{orderId,...(subOrderId?{subOrderId}:{})})}>{t('View order')}</Button>}
        </div>
      </section>
    </main>
  </div>
}
export default SellerOrderCancellationPage
