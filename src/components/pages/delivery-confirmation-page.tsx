'use client'
import {PhysicalGoods} from '@/components/receiving/physical-goods'

import React,{useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {PageLoader} from '@/components/ui/page-loader'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {recordedPurchaseBasisLabel} from '@/lib/recorded-purchase-basis'
import {reviewableProducts,type ReviewOrder} from '@/components/reviews/order-review-data'
import {ArrowLeft,Truck,Package,Star} from 'lucide-react'

export function DeliveryConfirmationPage({pageParams}:{pageParams?:Record<string,string>}={}){
 const stored=useNavigationStore(s=>s.pageParams),p=pageParams??stored,order=p.orderId||p.id||''
 if(order&&p.subOrderId)return <PhysicalGoods order={order} sub={p.subOrderId}/>
 return <DeliveryOverview pageParams={p}/>
}
function DeliveryOverview({pageParams:props}:{pageParams?:Record<string,string>}){
  const {navigate,goBack,pageParams:storeParams}=useNavigationStore()
  const {t,language}=useWebLocale()
  const params=props??storeParams??{}
  const orderId=params.orderId||params.id||''
  const [order,setOrder]=useState<ReviewOrder|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('')
  const active=useRef(orderId);active.current=orderId
  const load=useCallback(async()=>{
    setLoading(true);setError('')
    try{
      if(!orderId)return
      const res=await fetch('/api/orders/'+encodeURIComponent(orderId),{credentials:'include'})
      const json=await res.json().catch(()=>null)
      if(active.current!==orderId)return
      if(!res.ok||!json?.success||json.data?.id!==orderId)throw Error(json?.error||'Could not load this order.')
      setOrder(json.data)
    }catch(e){if(active.current===orderId){setError(e instanceof Error?e.message:'Could not load this order.');setOrder(null)}}
    finally{if(active.current===orderId)setLoading(false)}
  },[orderId])
  useEffect(()=>{setOrder(null);void load()},[load])
  const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
  const action='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'
  if(!orderId||error)return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center"><section className={card}>
    <h1 className="font-bold text-lg">{t(orderId?'Could not load your order':'Open this from an order')}</h1>
    <p className="text-sm text-muted-foreground break-words">{error||t('Choose an order to view its actual delivery status.')}</p>
    {error&&<Button onClick={()=>void load()} className={'w-full '+action}>{t('Retry')}</Button>}
    <Button variant="outline" className={'w-full '+action} onClick={()=>navigate('orders')}>{t('Go to my orders')}</Button>
  </section></main>
  if(loading||!order||order.id!==orderId)return <PageLoader className="min-h-[50vh]"/>
  const shipments=order.subOrders??[]
  const delivered=shipments.filter(s=>s.status==='delivered')
  const eligible=reviewableProducts(order)
  const allDelivered=shipments.length>0&&delivered.length===shipments.length
  return <main className="w-full max-w-2xl mx-auto px-4 py-5 pb-24 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0"><h1 className="text-xl sm:text-2xl font-black">{t(allDelivered?'All shipments delivered':'Delivery status')}</h1><p className="text-sm text-muted-foreground break-all">{t('Order')} {order.orderNumber}</p></div>
    </div>
    <section className="rounded-2xl border border-primary/25 bg-primary/5 p-4 flex gap-3 items-start text-sm"><Truck aria-hidden="true" className="w-5 h-5 text-primary mt-0.5 shrink-0"/><div className="min-w-0 space-y-1"><p className="font-semibold">{t('Shipments marked delivered')}: {delivered.length}/{shipments.length}</p><p className="text-muted-foreground">{t('Only items in shipments marked delivered are listed as delivered. A tracking event does not establish receipt of another shipment.')}</p></div></section>
    {shipments.length?shipments.map(s=>{
      const latest=(s.tracking??[]).filter(e=>e.status==='delivered'&&Number.isFinite(Date.parse(e.trackedAt))).map(e=>e.trackedAt).sort().pop()
      return <section key={s.id} data-delivery-shipment-id={s.id} className={card}>
        <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold break-words min-w-0">{s.supplier?.companyName??t('Supplier')}</h2><span className="text-sm font-semibold rounded-full bg-muted px-2 py-1">{t(s.status)}</span></div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" className={action} onClick={()=>navigate('delivery-confirmation',{orderId,subOrderId:s.id})}>{language==='bn'?'পণ্যের প্রকৃত পরিমাণ নথিভুক্ত করুন':'Record physical goods count'}</Button><Button variant="outline" className={action} onClick={()=>navigate('order-feedback',{orderId,subOrderId:s.id})}>{language==='bn'?'চালানের ব্যক্তিগত মতামত':'Private shipment feedback'}</Button></div>
        {s.trackingNumber&&<p className="text-sm text-muted-foreground break-all">{t('Tracking number')}: {s.trackingNumber}</p>}
        {latest?<p className="text-xs text-muted-foreground">{t('Recorded delivered tracking event')}: {new Date(latest).toLocaleString(language==='bn'?'bn-BD':'en-GB',{dateStyle:'medium',timeStyle:'short'})}</p>:<p className="text-xs text-muted-foreground">{t('No delivered tracking event recorded.')}</p>}
        <h3 className="font-semibold text-sm">{t(s.status==='delivered'?'Delivered shipment items':'Other shipment items')}</h3>
        {(s.items??[]).length?(s.items??[]).map(item=><div key={item.id} className="flex gap-2 min-w-0 border-t border-border pt-2 text-sm">
          <Package aria-hidden="true" className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground"/>
          <div className="min-w-0 break-words"><p className="font-semibold">{item.product?.name??t('Recorded product')}</p><p className="text-muted-foreground">{item.quantity} {recordedPurchaseBasisLabel(item.purchaseBasis)??t('Original unit not verified')}</p></div>
        </div>):<p className="text-sm text-muted-foreground">{t('No line items recorded.')}</p>}
      </section>
    }):<section className={card}><p className="text-sm text-muted-foreground">{t('No shipments recorded.')}</p></section>}
    <section className={card}>
      <h2 className="font-bold flex gap-2 items-center"><Star aria-hidden="true" className="w-5 h-5 text-primary"/>{t('Product and order feedback')}</h2>
      <p className="text-sm text-muted-foreground">{t(eligible.length?'Choose delivered products and explicitly submit their product reviews on the feedback page.':'There are no delivered products available for order feedback yet.')}</p>
      {eligible.length>0&&<Button onClick={()=>navigate('order-feedback',{orderId})} className={'w-full '+action}>{t('Review delivered products')}</Button>}
    </section>
    <div className="grid sm:grid-cols-2 gap-2">
      <Button variant="outline" className={action} onClick={()=>navigate('order-detail',{orderId})}>{t('View order')}</Button>
      <Button variant="outline" className={action} onClick={()=>navigate('delivery-proof',{orderId})}>{t('View recorded delivery proof')}</Button>
    </div>
  </main>
}
export default DeliveryConfirmationPage
