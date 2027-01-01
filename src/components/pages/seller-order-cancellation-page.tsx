'use client'

import { useNavigationStore } from '@/store/navigation-store'
import {ReviewedSellerShipmentAction} from '@/components/shared/reviewed-seller-shipment-action'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import { Button } from '@/components/ui/button'
import { ArrowLeft } from 'lucide-react'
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
      <ReviewedSellerShipmentAction mode="cancel" orderId={orderId??''} shipmentId={subOrderId??''}/>
      {orderId&&<Button variant="outline" className="min-h-11" onClick={()=>navigate('seller-order-detail',{orderId,...(subOrderId?{subOrderId}:{})})}>{t('View order')}</Button>}

    </main>
  </div>
}
export default SellerOrderCancellationPage
