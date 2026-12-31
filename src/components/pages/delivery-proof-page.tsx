'use client'
import {useEffect,useState} from 'react'
import {DriverPhotoPage} from '@/components/shared/driver-photo-panel'
import {Button} from '@/components/ui/button'
import {AccountGate} from '@/components/shared/account-gate'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {overallOrderStatus} from '@/lib/order-overall-status'

type Event={id:string;status:string;location:string|null;note:string|null;trackedAt:string;lat?:number|null;lng?:number|null}
type Shipment={id:string;status:string|null;trackingNumber:string|null;supplier:{companyName?:string|null}|null;receiptConfirmed?:boolean;receiptConfirmedAt?:string|null;tracking?:Event[]}
type Evidence={id:string;orderNumber:string|null;subOrders:Shipment[];shippingAddress?:{addressLine1?:string|null;addressLine2?:string|null;city?:string|null;district?:string|null;postalCode?:string|null}|null}
const known:Record<string,string>={pending:'Pending',confirmed:'Confirmed',packed:'Packed',shipped:'Shipped',delivered:'Delivered',cancelled:'Cancelled',returned:'Returned',partial:'Partial fulfillment'}
export function DeliveryProofPage({pageParams:given}:{pageParams?:Record<string,string>}={}){
 const stored=useNavigationStore(s=>s.pageParams),{isAuthenticated,user}=useAuthStore(),orderId=(given??stored).orderId||(given??stored).id
 const p=given??stored
 const {t}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate)
 if(orderId&&p.subOrderId)return <DriverPhotoPage order={orderId} sub={p.subOrderId} expected={p.assignmentId??''}/>
 if(!isAuthenticated)return <AccountGate title="Sign in to view delivery evidence" message="Delivery evidence belongs to the account for this order."/>
 if(!orderId)return <section className="mx-auto max-w-xl space-y-3 p-5"><h1 className="text-xl font-semibold">{t('Choose an order')}</h1><Button className="min-h-11" onClick={()=>navigate('buyer-orders')}>{t('My orders')}</Button></section>
 return <Proof key={JSON.stringify([user?.id,orderId])} id={orderId}/>
}
function Proof({id}:{id:string}){
 const {t,language}=useWebLocale(),{navigate,goBack}=useNavigationStore()
 const [order,setOrder]=useState<Evidence|null>(null),[err,setErr]=useState(''),[expired,setExpired]=useState(false),[version,reload]=useState(0)
 useEffect(()=>{
   const ctrl=new AbortController();setErr('');setOrder(null)
   ;(async()=>{try{
     const r=await fetch('/api/orders/'+encodeURIComponent(id),{credentials:'include',cache:'no-store',signal:ctrl.signal})
     if(ctrl.signal.aborted)return
     if(r.status===401||r.status===403){setExpired(true);return}
     if(r.status===404){setErr('Order not found.');return}
     const j=await r.json();if(!r.ok||!j.success||j.data?.id!==id||!Array.isArray(j.data.subOrders))throw Error()
     if(!ctrl.signal.aborted)setOrder(j.data)
   }catch{if(!ctrl.signal.aborted)setErr('Could not load delivery evidence.')}})()
   return ()=>ctrl.abort()
 },[id,version])
 if(expired)return <AccountGate title="Session expired" message="Sign in to view delivery evidence"/>
 const locale=language==='bn'?'bn-BD':'en-BD'
 const date=(v?:string|null)=>{if(!v)return null;const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString(locale):null}
 const overall=order?.subOrders.length&&order.subOrders.every(s=>!!s.status&&known[s.status])?overallOrderStatus(order.subOrders.map(s=>s.status!)):null
 const address=order?.shippingAddress?[order.shippingAddress.addressLine1,order.shippingAddress.addressLine2,order.shippingAddress.city,order.shippingAddress.district,order.shippingAddress.postalCode].filter(Boolean).join(', '):null
 return <section className="mx-auto max-w-4xl space-y-4 px-4 py-6">
   <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-bold">{t('Delivery evidence')}</h1><Button className="min-h-11 print:hidden" variant="outline" onClick={goBack}>{t('Go back')}</Button></header>
   {err?<p role="alert">{t(err)} <Button className="min-h-11" variant="outline" onClick={()=>reload(v=>v+1)}>{t('Retry')}</Button></p>:!order?<p role="status">{t('Loading…')}</p>:<>
     <p className="break-words text-sm">{t('Order reference')}: {order.orderNumber||order.id} · {t('Current purchase status')}: {overall?t(known[overall]):t('Unknown')}</p>
     {address&&<p className="break-words text-sm">{t('Order shipping address')}: {address}</p>}
     <p className="text-sm text-muted-foreground">{language==='bn'?'চালানের অবস্থা, ট্র্যাকিং ঘটনা ও ক্রেতার নিশ্চয়তা আলাদা নথি। কোনো চালানের ব্যক্তিগত ছবি আলাদাভাবে খুলুন; ছবিটি স্বাক্ষর নয়।':'Shipment status, tracking events and buyer confirmation are separate records. Open private photos for a specific shipment; a filed photo is not a signature.'}</p>
     {!order.subOrders.length&&<p className="rounded-xl border p-4">{t('No shipments recorded.')}</p>}
     <div className="grid gap-3 md:grid-cols-2">{order.subOrders.map(so=>{
       const events=(so.tracking??[]).filter(e=>e.status?.toLowerCase()==='delivered').sort((a,b)=>new Date(b.trackedAt).getTime()-new Date(a.trackedAt).getTime()||a.id.localeCompare(b.id))
       const confirmedDate=date(so.receiptConfirmedAt)
       return <article key={so.id} className="min-w-0 space-y-2 break-words rounded-xl border bg-card p-4">
         <h2 className="font-semibold">{so.supplier?.companyName||t('Shipment')}</h2><p className="text-xs">{t('Shipment reference')}: <span className="break-all">{so.id}</span></p>
         <dl className="space-y-1 text-sm"><div><dt className="inline font-medium">{t('Recorded shipment status')}: </dt><dd className="inline">{so.status?t(known[so.status]||so.status):t('Unknown')}</dd></div>
           {so.trackingNumber&&<div><dt className="inline font-medium">{t('Tracking reference')}: </dt><dd className="inline">{so.trackingNumber}</dd></div>}
           <div><dt className="inline font-medium">{t('Buyer receipt')}: </dt><dd className="inline">{t(so.receiptConfirmed===true?'Receipt confirmed by buyer':so.receiptConfirmed===false?'No buyer receipt confirmation recorded':'Unknown')}{so.receiptConfirmed&&confirmedDate?' · '+confirmedDate:''}</dd></div></dl>
         <h3 className="text-sm font-medium">{t('Recorded delivery events')}</h3>
         {!events.length?<p className="text-sm text-muted-foreground">{t('No delivered tracking event is recorded for this shipment.')}</p>:<ul className="space-y-2 text-sm">{events.map(e=><li className="rounded-lg bg-muted p-2" key={e.id}><p>{date(e.trackedAt)??t('Date not recorded')}</p>{e.location&&<p>{e.location}</p>}{Number.isFinite(e.lat)&&Number.isFinite(e.lng)&&<p>{t('Recorded coordinates')}: {e.lat}, {e.lng}</p>}{e.note&&<p className="whitespace-pre-wrap">{e.note}</p>}</li>)}</ul>}
         <Button variant="outline" className="min-h-11 print:hidden" onClick={()=>navigate('delivery-proof',{orderId:id,subOrderId:so.id})}>{language==='bn'?'ব্যক্তিগত ছবি দেখুন':'View private photos'}</Button>
         <Button variant="outline" className="min-h-11 print:hidden" onClick={()=>navigate('order-detail',{orderId:id,subOrderId:so.id})}>{t('View shipment in order')}</Button>
       </article>
     })}</div>
     <div className="flex flex-wrap gap-2 print:hidden"><Button className="min-h-11" variant="outline" onClick={()=>window.print()}>{t('Print delivery evidence')}</Button><Button className="min-h-11" variant="ghost" onClick={()=>navigate('order-detail',{orderId:id})}>{t('View order')}</Button></div>
   </>}
 </section>
}
export default DeliveryProofPage
