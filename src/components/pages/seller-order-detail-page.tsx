'use client'
import {SupplierRescheduleNotes} from '@/components/shared/supplier-reschedule-notes'
import {ReviewedSellerShipmentAction} from '@/components/shared/reviewed-seller-shipment-action'
import {SellerPickingLabel} from '@/components/shared/seller-picking-label'
import type {OrderPickingIdentity} from '@/lib/order-picking-identity'
import { recordedPurchaseBasisLabel, type RecordedPurchaseBasis } from '@/lib/recorded-purchase-basis'

import React, { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Package, MapPin, AlertTriangle, User, RefreshCw } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { ManualDeliveryAgreement } from '@/components/shared/manual-delivery-agreement'
import {agreedOrderOffer,OrderProcurementDetails,type NegotiatedOrderSource} from '@/components/rfq/order-provenance'
import {offerUnitLabel} from '@/lib/rfq-offer'
import { toast } from 'sonner'
import { PageLoader } from '@/components/ui/page-loader'
import { formatSettlementBdt } from '@/lib/settlement-display'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'

type Item = { id:string; pickingIdentity?:OrderPickingIdentity|null; purchaseBasis?:RecordedPurchaseBasis|null; quantity:number; unitPrice:number; totalPrice:number; product?:{id:string;name:string;thumbnailUrl:string|null;unit:string|null}; variant?:{variantName:string;variantValue:string}|null }
type Shipment = { id:string; status:string; subtotal:number; shippingCost:number|null; shippingMethodName?:string|null; trackingNumber?:string|null; items:Item[] }
type SellerOrder = {
  id:string; orderNumber:string; placedAt?:string; createdAt?:string; paymentStatus?:string
  buyer?:{phone?:string|null;email?:string|null;buyerProfile?:{fullName?:string|null;businessName?:string|null}|null}
  shippingAddress?:{addressLine1?:string|null;addressLine2?:string|null;city?:string|null;district?:string|null;postalCode?:string|null}|null
  subOrders:Shipment[]
  procurement?:NegotiatedOrderSource|null
}
const bdt=formatSettlementBdt
const formatDate=(s?:string)=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString():'Date unavailable'
const next:Record<string,{status:string;label:string}>={
  shipped:{status:'delivered',label:'Record actual delivery'},
}
export function SellerOrderDetailPage() {
  const {t,language}=useWebLocale()
  const {pageParams,goBack,navigate}=useNavigationStore()
  const token=useAuthStore(s=>s.token)
  const orderId=pageParams?.orderId,selectedShipment=pageParams?.subOrderId
  const [order,setOrder]=useState<SellerOrder|null>(null)
  const freshStatus=useCallback((id:string,status:string)=>setOrder(o=>!o||!o.subOrders.some(s=>s.id===id&&s.status!==status)?o:{...o,subOrders:o.subOrders.map(s=>s.id===id?{...s,status}:s)}),[])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState<string|null>(null)
  const [tracking,setTracking]=useState<Record<string,string>>({})
  const load=useCallback(async(signal?:AbortSignal)=>{
    setLoading(true);setError('')
    if(!orderId){setOrder(null);setError('Order reference is missing.');setLoading(false);return}
    try{
      const r=await fetch('/api/supplier/orders/'+encodeURIComponent(orderId),{credentials:'include',cache:'no-store',...(token?{headers:{Authorization:'Bearer '+token}}:{}),signal})
      const j=await r.json().catch(()=>null)
      if(!r.ok||!j?.success||!Array.isArray(j.data?.subOrders))throw Error(j?.error||'Order details unavailable')
      if(!signal?.aborted)setOrder(j.data)
    }catch(e){if(!signal?.aborted){setOrder(null);setError(e instanceof Error?e.message:'Unable to load this order')}}
    finally{if(!signal?.aborted)setLoading(false)}
  },[orderId,token])
  useEffect(()=>{const c=new AbortController();void load(c.signal);return()=>c.abort()},[load])
  const advance=async(shipment:Shipment)=>{
    const action=next[shipment.status]
    if(!order||!action||busy)return
    const reference=(tracking[shipment.id]??'').trim()
    if(action.status==='shipped'&&!reference){toast.error('Enter the actual tracking or handoff reference first.');return}
    setBusy(shipment.id)
    try{
      // Use the existing server-guarded shipment lifecycle. This never
      // books a courier or releases money from the separate agreement panel.
      const r=await fetch('/api/supplier/orders/'+encodeURIComponent(order.id),{method:'PATCH',credentials:'include',headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({subOrderId:shipment.id,status:action.status,...(action.status==='shipped'?{trackingNumber:reference}:{})})})
      const j=await r.json().catch(()=>null)
      if(!r.ok||!j?.success)throw Error(j?.error||'Shipment status could not be recorded')
      toast.success('Shipment status recorded');await load()
    }catch(e){toast.error(e instanceof Error?e.message:'Unable to update the shipment')}
    finally{setBusy(null)}
  }
  if(loading&&!order)return <PageLoader/>
  return <div className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8">
    <header className="sticky top-0 z-10 border-b bg-white dark:bg-gray-900 dark:border-gray-800 px-4 py-3 md:static">
      <div className="max-w-4xl mx-auto flex gap-3 items-start">
        <button onClick={goBack} aria-label="Go back" className="min-h-11 min-w-11 flex items-center justify-center rounded-lg"><ArrowLeft className="h-5 w-5"/></button>
        <div className="min-w-0"><h1 className="font-semibold text-lg break-words">{order?'Order #'+order.orderNumber:'Seller order details'}</h1>{order&&<p className="text-xs text-muted-foreground">Placed {formatDate(order.placedAt??order.createdAt)}</p>}</div>
      </div>
    </header>
    <main className="max-w-4xl mx-auto p-4 md:p-6 space-y-4">
      {error&&<div role="alert" className="rounded-xl border p-4 text-sm text-amber-800 dark:text-amber-200 bg-white dark:bg-gray-900"><p className="flex gap-2"><AlertTriangle className="h-4 w-4 shrink-0"/>{error}</p><button type="button" onClick={()=>void load()} className="min-h-11 inline-flex items-center gap-2 mt-2 border px-3 rounded-lg"><RefreshCw size={15}/> Retry</button></div>}
      {order&&<>
        <SupplierRescheduleNotes key={JSON.stringify([order.id,token])} order={order.id} token={token}/>
        <div className="rounded-xl border p-4 bg-white dark:bg-gray-900 space-y-1">
          <p className="text-sm font-medium">Marketplace payment record: <span className="font-semibold capitalize">{order.paymentStatus??'Unknown'}</span></p>
          <p className="text-xs text-muted-foreground">This status is not a supplier payout or a separate delivery payment confirmation. Fulfillment transitions remain subject to the server's payment and shipment rules.</p>
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          <section className="rounded-xl border p-4 bg-white dark:bg-gray-900 space-y-2">
            <h2 className="font-medium flex items-center gap-2"><User size={16}/> Buyer details</h2>
            {order.buyer?.buyerProfile?.businessName&&<p className="text-sm break-words">{order.buyer.buyerProfile.businessName}</p>}
            {order.buyer?.buyerProfile?.fullName&&<p className="text-sm break-words">{order.buyer.buyerProfile.fullName}</p>}
            {order.buyer?.phone&&<p className="text-sm break-words">{order.buyer.phone}</p>}
            {!order.buyer?.buyerProfile?.fullName&&!order.buyer?.buyerProfile?.businessName&&!order.buyer?.phone&&<p className="text-sm text-muted-foreground">Contact details not returned for this shipment.</p>}
          </section>
          <section className="rounded-xl border p-4 bg-white dark:bg-gray-900 space-y-2">
            <h2 className="font-medium flex items-center gap-2"><MapPin size={16}/> Delivery address</h2>
            {order.shippingAddress?.addressLine1?<div className="text-sm break-words">
              <p>{order.shippingAddress.addressLine1}</p>{order.shippingAddress.addressLine2&&<p>{order.shippingAddress.addressLine2}</p>}
              <p>{[order.shippingAddress.city,order.shippingAddress.district,order.shippingAddress.postalCode].filter(Boolean).join(', ')}</p>
            </div>:<p className="text-sm text-muted-foreground">Address detail not returned. Confirm the recorded destination through the authorized order workflow.</p>}
          </section>
        </div>
        <OrderProcurementDetails source={order.procurement}/>
        {selectedShipment&&!order.subOrders.some(s=>s.id===selectedShipment)&&<p role="alert" className="text-sm text-destructive">{t('The referenced shipment is not available in this order.')}</p>}
        {order.subOrders.length===0&&<p className="text-sm text-muted-foreground">No shipments were returned for your account.</p>}
        {order.subOrders.map((shipment,i)=><section key={shipment.id} data-ship-detail-id={shipment.id} className={`rounded-xl border p-4 bg-card space-y-4 ${selectedShipment===shipment.id?'border-primary ring-1 ring-primary/25':''}`}>
          <button className="min-h-11 max-w-full whitespace-normal rounded-lg border px-3 py-2 text-sm font-medium" onClick={()=>navigate('pickup-point',{orderId:order.id,subOrderId:shipment.id})}>{language==='bn'?'চালানের সংগ্রহ কেন্দ্র প্রস্তাব':'Shipment collection offers'}</button>
          <header className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold flex gap-2 items-center"><Package size={17}/> Shipment {i+1}{selectedShipment===shipment.id&&<span className="text-xs font-medium text-primary">Selected shipment</span>}</h2><span className="rounded-lg border px-2 py-1 text-xs capitalize">{shipment.status}</span>
          </header>
          <ul className="divide-y dark:divide-gray-800">
            {shipment.items.map(item=>{const historical=agreedOrderOffer(order.procurement,item.id);const originalUnit=historical?offerUnitLabel(historical):recordedPurchaseBasisLabel(item.purchaseBasis);return <li key={item.id} data-order-line={item.id} className="flex items-start gap-3 py-3">
              <div className="h-14 w-14 rounded-md bg-muted overflow-hidden flex items-center justify-center shrink-0">
                {item.product?.thumbnailUrl?<img src={item.product.thumbnailUrl} alt="" className="h-full w-full object-cover"/>:<Package size={20} className="text-muted-foreground"/>}
              </div>
              <div className="min-w-0 flex-1"><p className="font-medium text-sm break-words">{historical?.productName??item.pickingIdentity?.productName??item.product?.name??'Recorded product'}</p>
                {historical?.variantId?<p className="text-xs text-muted-foreground break-words">{historical.variantName}: {historical.variantValue}</p>:!historical&&<SellerPickingLabel identity={item.pickingIdentity}/>}
                <p className="text-xs text-muted-foreground">{item.quantity}{originalUnit?' '+originalUnit:''} × {bdt(item.unitPrice)}</p>
                {!originalUnit&&<p className="text-xs text-muted-foreground">Original purchasing unit not recorded</p>}
              </div><p className="font-medium text-sm shrink-0">{bdt(item.totalPrice)}</p>
            </li>})}
          </ul>
          <dl className="space-y-1 text-sm border-t pt-3">
            <div className="flex justify-between gap-2"><dt>Recorded goods amount</dt><dd className="font-medium">{bdt(shipment.subtotal)}</dd></div>
            <div className="flex justify-between gap-2"><dt>Marketplace shipping charge</dt><dd className="font-medium">{shipment.shippingCost===null?'Separate, not included':bdt(shipment.shippingCost)}</dd></div>
            {shipment.shippingMethodName&&<p className="text-xs text-muted-foreground break-words">Recorded method: {shipment.shippingMethodName}</p>}
          </dl>
          {shipment.shippingCost===null&&<ManualDeliveryAgreement orderId={order.id} shipmentId={shipment.id}/>}
          {shipment.trackingNumber&&<p className="text-xs break-all text-muted-foreground">Recorded tracking reference: {shipment.trackingNumber}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-11 whitespace-normal h-auto" onClick={()=>navigate('seller-create-ticket',{shipmentId:shipment.id})}>{t('Open shipment support ticket')}</Button>
            <Button type="button" variant="outline" className="min-h-11 whitespace-normal h-auto" onClick={()=>navigate('seller-support',{relatedShipmentId:shipment.id})}>{t('Shipment support history')}</Button>
          </div>
          {(!selectedShipment||selectedShipment===shipment.id)&&<ReviewedSellerShipmentAction orderId={order.id} shipmentId={shipment.id} mode="milestone" onCurrent={freshStatus}/>}
          <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" className="min-h-11 whitespace-normal" onClick={()=>navigate('seller-order-disputes',{orderId:order.id,subOrderId:shipment.id})}>{language==='bn'?'চালানের বিরোধ ও প্রমাণ':'Shipment cases and evidence'}</Button>
          {['pending','confirmed'].includes(shipment.status)&&<Button type="button" variant="outline" className="min-h-11 whitespace-normal" onClick={()=>navigate('seller-order-cancellation',{orderId:order.id,subOrderId:shipment.id})}>{language==='bn'?'বাতিল পর্যালোচনা':'Review cancellation'}</Button>}</div>
          {next[shipment.status]&&<div className="space-y-2 pt-2 border-t">
            {shipment.status==='packed'&&<label className="block text-xs font-medium">Actual tracking or handoff reference<input value={tracking[shipment.id]??''} onChange={e=>setTracking(t=>({...t,[shipment.id]:e.target.value}))} maxLength={120} className="w-full min-h-11 border rounded-lg mt-1 px-3 bg-transparent text-sm" placeholder="Enter the real dispatch reference"/></label>}
            <button type="button" disabled={busy!==null||(shipment.status==='packed'&&!(tracking[shipment.id]??'').trim())} onClick={()=>void advance(shipment)} className="min-h-11 w-full sm:w-auto bg-primary text-white px-4 rounded-lg text-sm font-medium disabled:opacity-50">{busy===shipment.id?'Recording…':next[shipment.status].label}</button>
            <p className="text-xs text-muted-foreground">Record only an actual fulfillment step. Separate delivery agreement acceptance does not itself dispatch the shipment or collect money.</p>
          </div>}
        </section>)}
      </>}
    </main>
  </div>
}
export default SellerOrderDetailPage
