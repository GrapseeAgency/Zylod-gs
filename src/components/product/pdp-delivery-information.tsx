'use client'
import React,{useEffect,useState} from 'react'
import {Truck,Package,MessageSquare,MapPin} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {isUsableReviewedPurchaseBasis,reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'

type DeliveryMethod={id:string;name:string;description?:string|null}
interface Props{
 productId:string; supplierName?:string|null; weightKg?:number|null
 bundleSize?:number|null; unit:string; quantity?:number; variantId?:string|null
}

/** Product discovery never represents generic method settings as a booked
 * shipment or ETA. A quote is calculated for the actual address, weight,
 * quantity and method; otherwise buyer and supplier agree delivery separately. */
export function PdpDeliveryInformation(p:Props){
 const {t}=useWebLocale(),{navigate}=useNavigationStore()
 const [methods,setMethods]=useState<DeliveryMethod[]>([]),[loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0)
 useEffect(()=>{
  const controller=new AbortController()
  setLoading(true);setFailed(false);setMethods([])
  fetch('/api/delivery-methods',{signal:controller.signal}).then(async res=>{
   const j=await res.json().catch(()=>null)
   if(!res.ok||!j?.success||!Array.isArray(j.data))throw Error('unavailable')
   if(!controller.signal.aborted)setMethods(j.data.filter((m:DeliveryMethod)=>typeof m.id==='string'&&typeof m.name==='string'&&m.name.trim()))
  }).catch(()=>{if(!controller.signal.aborted)setFailed(true)}).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
  return()=>controller.abort()
 },[retry])
 const purchaseBasis={unit:p.unit,bundleSize:p.bundleSize}
 const basisUsable=isUsableReviewedPurchaseBasis(purchaseBasis)
 const hasWeight=typeof p.weightKg==='number'&&Number.isFinite(p.weightKg)&&p.weightKg>0
 const requestQuote=()=>{if(basisUsable&&p.quantity!==undefined)navigate('quote-request',{productId:p.productId,quantity:String(p.quantity),...(p.variantId?{variantId:p.variantId}:{})})}
 return <section className="space-y-4 min-w-0" aria-labelledby="pdp-delivery-title">
  <div className="rounded-2xl bg-muted/50 border border-border p-4 sm:p-5 space-y-3">
   <h3 id="pdp-delivery-title" className="font-semibold flex items-center gap-2"><Truck className="size-5 shrink-0 text-primary"/>{t('Shipping & delivery')}</h3>
   <p className="text-sm text-muted-foreground leading-relaxed">{t('Delivery cost and timing depend on your destination, order quantity and supplier. This product page does not confirm a shipping price or delivery date.')}</p>
   <p className="text-sm leading-relaxed">{t('Checkout can show a real configured freight quote when enough shipping information is available. Otherwise, delivery costs and terms must be agreed separately with the supplier.')}</p>
   <dl className="text-sm space-y-2 border-t border-border pt-3">
    {p.supplierName&&<div className="flex flex-wrap gap-x-4 gap-y-1 justify-between"><dt className="text-muted-foreground">{t('Supplier')}</dt><dd className="font-medium min-w-0 break-words [overflow-wrap:anywhere]">{p.supplierName}</dd></div>}
    <div className="flex flex-wrap gap-x-4 gap-y-1 justify-between"><dt className="text-muted-foreground flex items-center gap-1.5"><Package className="size-4 shrink-0"/>{t('Recorded shipping weight')}</dt><dd className="font-medium">{hasWeight?<>{p.weightKg} {basisUsable?<>{t('kg per purchasable unit')} ({t(reviewedPurchaseUnitLabel(purchaseBasis))})</>:t('kg recorded; purchase basis unavailable')}</>:t('Not provided')}</dd></div>
   </dl>
   {!hasWeight&&<p className="text-xs text-muted-foreground">{t('Shipping weight is not recorded. Request a supplier delivery quote rather than assuming a rate.')}</p>}
   <Button type="button" variant="outline" className="min-h-11 w-full sm:w-auto text-primary border-primary/40" disabled={!basisUsable||p.quantity===undefined} onClick={requestQuote}><MessageSquare className="size-4 mr-1"/>{t('Request Quote')}</Button>
  </div>
  <div className="rounded-2xl border border-border p-4 sm:p-5 space-y-3">
   <h3 className="font-semibold">{t('Configured delivery options')}</h3>
   <p className="text-sm text-muted-foreground">{t('These are published platform delivery methods, not a confirmed quote or availability for this product or address.')}</p>
   {loading?<p role="status" className="text-sm text-muted-foreground">{t('Loading delivery options…')}</p>:failed?<div role="alert" className="space-y-2 text-sm text-muted-foreground"><p>{t('Delivery options could not be loaded. Request a supplier quote.')}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>setRetry(i=>i+1)}>{t('Retry')}</Button></div>:methods.length===0?<p className="text-sm text-muted-foreground">{t('No platform delivery options are currently published. Request a supplier quote.')}</p>:<ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">{methods.map(m=><li key={m.id} className="p-3 rounded-xl border border-border min-w-0"><p className="text-sm font-medium break-words">{m.name}</p>{m.description&&<p className="text-xs text-muted-foreground mt-1 break-words">{m.description}</p>}</li>)}</ul>}
  </div>
  <div className="rounded-2xl border border-border p-4 sm:p-5 space-y-3">
   <h3 className="font-semibold flex items-center gap-2"><MapPin className="size-5 text-primary"/>{t('Actual order tracking')}</h3>
   <p className="text-sm text-muted-foreground">{t('After purchase, open your own order to view recorded shipment updates. Tracking information appears only when available from the supplier or delivery service.')}</p>
   <Button type="button" variant="outline" className="min-h-11" onClick={()=>navigate('orders')}>{t('View My Orders')}</Button>
  </div>
 </section>
}
