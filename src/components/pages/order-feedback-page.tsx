'use client'
import {PrivateServiceFeedback} from '@/components/receiving/private-service-feedback'

import React,{useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Textarea} from '@/components/ui/textarea'
import {PageLoader} from '@/components/ui/page-loader'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {recordedPurchaseBasisLabel} from '@/lib/recorded-purchase-basis'
import {RatingPicker} from '@/components/reviews/rating-picker'
import {reviewableProducts,type ReviewOrder} from '@/components/reviews/order-review-data'
import {ArrowLeft,Package,CheckCircle2} from 'lucide-react'

type SavedReview={id:string;productId:string;rating:number;verifiedPurchase:boolean;createdAt:string}
type Result={feedbackRecordId?:string;id?:string;orderId:string;createdReviews?:SavedReview[];existingReviews?:SavedReview[];eligibleProductIds?:string[];unavailableProductIds?:string[]}
const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
const action='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'

export function OrderFeedbackPage({pageParams}:{pageParams?:Record<string,string>}={}){
 const stored=useNavigationStore(s=>s.pageParams),p=pageParams??stored,order=p.orderId||p.id||''
 if(order&&p.subOrderId)return <PrivateServiceFeedback order={order} sub={p.subOrderId}/>
 return <PublicOrderReviews pageParams={p}/>
}
function PublicOrderReviews({pageParams:props}:{pageParams?:Record<string,string>}){
  const {navigate,goBack,pageParams:storeParams}=useNavigationStore()
  const {t,language}=useWebLocale()
  const orderId=(props??storeParams??{}).orderId||(props??storeParams??{}).id||''
  const [order,setOrder]=useState<ReviewOrder|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('')
  const [selected,setSelected]=useState<string[]>([])
  const [quality,setQuality]=useState(0),[speed,setSpeed]=useState(0),[communication,setCommunication]=useState(0)
  const [note,setNote]=useState(''),[submitting,setSubmitting]=useState(false),[submitError,setSubmitError]=useState('')
  const [result,setResult]=useState<{data:Result;replayed:boolean;alreadyReviewed:boolean}|null>(null)
  const busy=useRef(false),active=useRef(orderId);active.current=orderId
  const load=useCallback(async()=>{
    setLoading(true);setError('')
    try{
      if(!orderId)return
      const response=await fetch('/api/orders/'+encodeURIComponent(orderId),{credentials:'include'})
      const json=await response.json().catch(()=>null)
      if(active.current!==orderId)return
      if(!response.ok||!json?.success||json.data?.id!==orderId)throw Error(json?.error||'Could not load this order.')
      const next=json.data as ReviewOrder
      setOrder(next)
      const ids=new Set(reviewableProducts(next).map(p=>p.id))
      setSelected(old=>old.filter(id=>ids.has(id)))
    }catch(e){if(active.current===orderId){setError(e instanceof Error?e.message:'Could not load this order.');setOrder(null)}}
    finally{if(active.current===orderId)setLoading(false)}
  },[orderId])
  useEffect(()=>{setOrder(null);setSelected([]);setQuality(0);setSpeed(0);setCommunication(0);setNote('');setSubmitError('');setResult(null);busy.current=false;setSubmitting(false);void load()},[load])
  const products=reviewableProducts(order)
  const unavailable=(order?.subOrders??[]).filter(s=>s.status!=='delivered').flatMap(s=>(s.items??[]).map(item=>({item,shipment:s})))
  const allRated=quality>0&&speed>0&&communication>0
  const overall=allRated?Math.round((quality+speed+communication)/3):0
  const productName=(id:string)=>products.find(p=>p.id===id)?.lines[0]?.product?.name??id
  async function submit(e:React.FormEvent){
    e.preventDefault();if(busy.current||!selected.length||!allRated||!order||order.id!==orderId)return
    busy.current=true;setSubmitting(true);setSubmitError('');setResult(null)
    const target=orderId
    try{
      const response=await fetch('/api/orders/'+encodeURIComponent(target)+'/feedback',{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({productIds:selected,overallRating:overall,productQuality:quality,deliverySpeed:speed,supplierCommunication:communication,reviewText:note.trim()||undefined}),
      })
      const json=await response.json().catch(()=>null)
      if(active.current!==target)return
      if(response.ok&&json?.success&&json.data?.feedbackRecordId){
        setResult({data:json.data,replayed:json.replayed===true,alreadyReviewed:false})
      }else if(response.status===409&&json?.alreadyReviewed&&Array.isArray(json.data?.existingReviews)){
        setResult({data:json.data,replayed:false,alreadyReviewed:true})
      }else{
        setSubmitError(json?.error||'Could not verify the review response. Retry the same selection and ratings.')
        if(response.status===422||response.status===409)await load()
      }
    }catch{if(active.current===target)setSubmitError('Could not verify the review response. Retry the same selection and ratings.')}
    finally{if(active.current===target){busy.current=false;setSubmitting(false)}}
  }
  const lineLabel=(line:typeof products[number]['lines'][number])=>{
    const basis=recordedPurchaseBasisLabel(line.purchaseBasis)
    return <div className="text-xs sm:text-sm text-muted-foreground break-words" key={line.id}>
      {line.shipment.supplier?.companyName??t('Supplier')} · {line.quantity} {basis??t('Original unit not verified')}
      {line.variant?.variantName&&line.variant?.variantValue?' · '+t('Current variant label')+': '+line.variant.variantName+': '+line.variant.variantValue:''}
    </div>
  }

  if(!orderId||error){
    return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center"><section className={card}>
      <h1 className="font-bold text-lg">{t(orderId?'Could not load your order':'Open this from an order')}</h1>
      <p className="text-sm text-muted-foreground break-words">{error||t('Choose delivered products from one of your orders to leave feedback.')}</p>
      {error&&<Button onClick={()=>void load()} className={'w-full '+action}>{t('Retry')}</Button>}
      <Button variant="outline" onClick={()=>navigate('orders')} className={'w-full '+action}>{t('Go to my orders')}</Button>
    </section></main>
  }
  if(loading||!order||order.id!==orderId)return <PageLoader className="min-h-[50vh]"/>
  return <main className="w-full max-w-2xl mx-auto px-4 py-5 pb-24 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0"><h1 className="text-xl sm:text-2xl font-black">{t('Order feedback')}</h1><p className="text-sm text-muted-foreground break-all">{t('Order')} {order.orderNumber}</p></div>
    </div>
    <section className="rounded-2xl border border-primary/25 bg-primary/5 p-4 text-sm leading-relaxed space-y-1">
      <h2 className="font-semibold">{t('Review products from delivered shipments')}</h2>
      <p>{t('Choose the delivered products these ratings apply to. Each selected product receives the same overall product review. These are not separate courier ratings.')}</p>
    </section>
    {unavailable.length>0&&<section className={card}>
      <h2 className="font-bold">{t('Other shipment items (not eligible through this shipment)')}</h2>
      {unavailable.map(({item,shipment})=><div key={item.id} className="flex flex-wrap gap-2 justify-between text-sm border-t border-border pt-2"><span className="min-w-0 break-words">{item.product?.name??t('Product')}</span><span className="text-muted-foreground">{t(shipment.status)}</span></div>)}
    </section>}
    {!!order?.subOrders?.length&&<section className={card}><h2 className="font-semibold">{language==='bn'?'চালানের ব্যক্তিগত সেবা মূল্যায়ন':'Private shipment service feedback'}</h2><p>{language==='bn'?'এই বিকল্পটি প্রকাশ্য পণ্য পর্যালোচনা তৈরি করে না।':'This option does not create a public product review.'}</p>{order.subOrders.map(s=><Button variant="outline" key={s.id} className={action} onClick={()=>navigate('order-feedback',{orderId,subOrderId:s.id})}>{language==='bn'?'চালানের ব্যক্তিগত মতামত':'Private shipment feedback'}: {s.supplier?.companyName??s.id}</Button>)}</section>}
    {result?<section role="status" className={card}>
      <h2 className="font-bold flex gap-2 items-center">{!result.alreadyReviewed&&<CheckCircle2 aria-hidden="true" className="w-5 h-5 text-emerald-600"/>}{t(result.alreadyReviewed?'Existing reviews found':result.replayed?'Previous feedback receipt retrieved':'Feedback recorded')}</h2>
      {result.data.feedbackRecordId&&<p className="text-xs font-mono break-all text-muted-foreground">{t('Feedback reference')}: {result.data.feedbackRecordId}</p>}
      {result.alreadyReviewed?<p className="text-sm">{t('No new review was created for these already-reviewed products.')}</p>:<p className="text-sm">{t('The receipt identifies the actual newly recorded and previously existing product reviews.')}</p>}
      {[{label:'New reviews in this receipt',rows:result.data.createdReviews??[]},{label:'Previously recorded reviews',rows:result.data.existingReviews??[]}].filter(group=>group.rows.length).map(group=><div key={group.label} className="space-y-2">
        <h3 className="font-semibold text-sm">{t(group.label)}</h3>
        {group.rows.map(r=><article key={r.id} data-review-result-id={r.id} className="border-t border-border pt-2 space-y-1 break-words"><p className="font-medium text-sm">{productName(r.productId)} · {r.rating}/5</p><p className="text-xs text-muted-foreground">{t(r.verifiedPurchase?'Verified purchase':'Purchase not verified')}</p><p className="text-xs font-mono text-muted-foreground break-all">{r.id}</p></article>)}
      </div>)}
      <Button variant="outline" className={'w-full '+action} onClick={()=>{setResult(null);setSelected([]);setQuality(0);setSpeed(0);setCommunication(0);setNote('');void load()}}>{t('Review another eligible product')}</Button>
    </section>:products.length>0?<form className="space-y-4" onSubmit={submit}>
      <fieldset className={card+' min-w-0'} disabled={submitting}>
        <legend className="text-base font-bold px-1">{t('Select products to review')}</legend>
        {products.map(p=><label key={p.id} data-review-product-id={p.id} className={'flex items-start gap-3 p-3 min-h-11 rounded-xl border cursor-pointer '+(selected.includes(p.id)?'border-primary bg-primary/5':'border-border')}>
          <input className="mt-1.5 shrink-0" type="checkbox" checked={selected.includes(p.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))} aria-label={p.lines[0].product?.name??p.id}/>
          <div className="w-12 h-12 shrink-0 rounded-lg bg-muted flex items-center justify-center overflow-hidden">{p.lines[0].product?.thumbnailUrl?<img src={p.lines[0].product.thumbnailUrl} alt="" className="w-full h-full object-cover"/>:<Package aria-hidden="true" className="w-5 h-5 text-muted-foreground"/>}</div>
          <div className="min-w-0 flex-1 space-y-1"><p className="text-sm font-semibold break-words">{p.lines[0].product?.name??t('Recorded product')}</p>{p.lines.map(lineLabel)}</div>
        </label>)}
      </fieldset>
      <section className={card}>
        <h2 className="font-bold">{t('Rate your experience')}</h2>
        <RatingPicker name="quality" label={t('Item quality')} value={quality} onChange={setQuality} disabled={submitting}/>
        <RatingPicker name="speed" label={t('Shipping speed')} value={speed} onChange={setSpeed} disabled={submitting}/>
        <RatingPicker name="communication" label={t('Supplier communication')} value={communication} onChange={setCommunication} disabled={submitting}/>
        <p className="text-sm text-muted-foreground">{t('Overall product rating (rounded average)')}: {overall?overall+'/5':t('Rate all three criteria first')}</p>
        <div className="space-y-1.5">
          <label htmlFor="order-review-note" className="text-sm font-semibold">{t('Detailed feedback (optional)')}</label>
          <Textarea id="order-review-note" value={note} onChange={e=>setNote(e.target.value)} disabled={submitting} rows={4} className="text-base rounded-xl"/>
        </div>
        {submitError&&<p role="alert" className="p-3 rounded-xl border border-red-200 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 text-sm break-words">{submitError}</p>}
        <Button type="submit" className={'w-full '+action} disabled={!allRated||!selected.length||submitting}>{t(submitting?'Submitting…':'Submit selected product reviews')}</Button>
        <p className="text-xs text-muted-foreground">{t('Selected products')}: {selected.length}</p>
      </section>
    </form>:<section className={card}><h2 className="font-bold">{t('No delivered products eligible for review yet')}</h2><p className="text-sm text-muted-foreground">{t('Review becomes available for products in delivered shipments.')}</p>{submitError&&<p role="alert" className="text-sm text-red-700">{submitError}</p>}</section>}
    <div className="grid sm:grid-cols-2 gap-2">
      <Button variant="outline" className={action} onClick={()=>navigate('order-detail',{orderId})}>{t('View order')}</Button>
      <Button variant="outline" className={action} onClick={()=>navigate('delivery-confirmation',{orderId})}>{t('View delivery status')}</Button>
    </div>
  </main>
}
export default OrderFeedbackPage
