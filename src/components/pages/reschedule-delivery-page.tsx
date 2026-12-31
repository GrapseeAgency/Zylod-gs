'use client'

import {useAuthStore} from '@/store/auth-store'
import {AssignedWindowPage} from '@/components/shared/assigned-window-panel'
import React, {useCallback, useEffect, useRef, useState} from 'react'
import {Button} from '@/components/ui/button'
import {Textarea} from '@/components/ui/textarea'
import {PageLoader} from '@/components/ui/page-loader'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {realRescheduleCalendarDate} from '@/lib/order-reschedule-date'
import {ArrowLeft, Calendar, Clock, Info, MapPin, RefreshCw} from 'lucide-react'

type Window = 'morning' | 'afternoon'
type Order = {
  id:string; orderNumber:string
  shippingAddress?: {addressLine1?:string|null;addressLine2?:string|null;city?:string|null;district?:string|null;postalCode?:string|null;fromSnapshot?:boolean}|null
  subOrders?: {id:string;status:string;estimatedDelivery?:string|null;supplier?:{companyName?:string|null}|null}[]
}
type Row = {
  id:string; requestedDate:string; requestedCalendarDate?:string|null; submittedCalendarInput?:string|null
  calendarDateEvidence?:'recorded'|'invalid_historical'|'legacy_unknown'; window:string
  instructions:string|null; status:string; createdAt:string; confirmationStatus?:string|null
}
type Notice = {kind:'success'|'error'|'info';text:string;detail?:string}
const final = ['delivered','cancelled','returned']
const windowLabel = (value:string) => value==='morning'?'Morning (8:00 AM – 12:00 PM)':value==='afternoon'?'Afternoon (12:00 PM – 4:00 PM)':value
const timestamp = (value:string|null|undefined, language:string) => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(value)) : null

/** Both delivery entry points submit the same owner-scoped pending request.
 * Never display a date-only buyer preference by shifting an ISO instant in the browser's timezone. */
export function RescheduleDeliveryPage({pageParams:props,missed=false}:{pageParams?:Record<string,string>;missed?:boolean}) {
  const actor=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token),stored=useNavigationStore(s=>s.pageParams),p=props??stored??{},order=p.orderId||p.id||''
  if(!missed&&order&&p.subOrderId)return <AssignedWindowPage order={order} sub={p.subOrderId} expected={p.assignmentId??''}/>
  return <OrderWidePreference key={JSON.stringify([actor,token,order,missed])} pageParams={p} missed={missed}/>
}
function OrderWidePreference({pageParams:props,missed}:{pageParams:Record<string,string>;missed:boolean}) {
  const {navigate,goBack,pageParams:storeParams}=useNavigationStore()
  const {language,t}=useWebLocale()
  const params=props??storeParams??{}
  const orderId=params.orderId||params.id||''
  const [order,setOrder]=useState<Order|null>(null),[actor,setActor]=useState(''),[journal,setJournal]=useState(''),[notFiled,setNotFiled]=useState(false),[original,setOriginal]=useState<Row|null>(null)
  const w=(en:string,bn:string)=>language==='bn'?bn:en
  const storage='zylod.order-preference.v1:'+JSON.stringify([actor,orderId])
  useEffect(()=>{if(!actor||!orderId)return;try{const k=localStorage.getItem(storage);if(k&&/^[\w-]{16,100}$/.test(k))setJournal(k)}catch{}},[storage,actor,orderId])
  const [rows,setRows]=useState<Row[]>([])
  const [loading,setLoading]=useState(true)
  const [loadError,setLoadError]=useState('')
  const [needsAuth,setNeedsAuth]=useState(false)
  const [date,setDate]=useState('')
  const [window,setWindow]=useState<Window>('morning')
  const [instructions,setInstructions]=useState('')
  const [submitting,setSubmitting]=useState(false)
  const [notice,setNotice]=useState<Notice|null>(null)
  const generation=useRef(0),busy=useRef(false),activeId=useRef(orderId)
  activeId.current=orderId

  const load=useCallback(async()=>{
    const seq=++generation.current
    if(!orderId){setLoading(false);return}
    setLoading(true);setLoadError('');setNeedsAuth(false)
    try{
      const [o,h,me]=await Promise.all([
        fetch('/api/orders/'+encodeURIComponent(orderId),{credentials:'include'}),
        fetch('/api/orders/'+encodeURIComponent(orderId)+'/reschedule',{credentials:'include',cache:'no-store'}),
        fetch('/api/profile/me',{credentials:'include',cache:'no-store'}),
      ])
      const [oj,hj,profile]=await Promise.all([o.json().catch(()=>null),h.json().catch(()=>null),me.json().catch(()=>null)])
      if(seq!==generation.current||activeId.current!==orderId)return
      if(o.status===401||h.status===401){setNeedsAuth(true);setOrder(null);setRows([]);return}
      if(!o.ok||!oj?.success||oj?.data?.id!==orderId)throw Error(oj?.error||'Could not load this order.')
      if(!h.ok||!hj?.success||!Array.isArray(hj.data))throw Error(hj?.error||'Could not verify request history.')
      setActor(me.ok&&profile?.data?.userType==='buyer'&&profile.data.id===oj.data.buyerId?profile.data.id:'');setOrder(oj.data);setRows(hj.data)
    }catch(e){
      if(seq===generation.current&&activeId.current===orderId){setOrder(null);setRows([]);setLoadError(e instanceof Error?e.message:'Could not load this order.')}
    }finally{if(seq===generation.current&&activeId.current===orderId)setLoading(false)}
  },[orderId])

  useEffect(()=>{
    setOrder(null);setRows([]);setNotice(null);setDate('');setInstructions('');setWindow('morning');busy.current=false;setSubmitting(false)
    void load()
    return()=>{generation.current++;activeId.current=''}
  },[load])

  const pending=rows.filter(r=>r.status==='pending')
  const shipments=order?.subOrders??[]
  const allFinal=shipments.length>0&&shipments.every(s=>final.includes(s.status)),hasEligible=shipments.some(s=>['pending','confirmed','packed','shipped'].includes(s.status))
  const blocked=pending.length>0||!hasEligible||!actor||!!journal&&!notFiled||submitting||loading||!!loadError||!order

  const validOriginal=(x:Row&{source?:string;orderId?:string;appointmentBooked?:boolean})=>x?.source==='original_buyer_date_preference'&&x.orderId===orderId&&x.appointmentBooked===false&&x.confirmationStatus==='not_confirmed'&&typeof x.id==='string'&&realRescheduleCalendarDate(x.requestedCalendarDate??'')
  function clearKey(){try{localStorage.removeItem(storage)}catch{}setJournal('');setNotFiled(false)}
  function applyOriginal(x:Row){clearKey();setOriginal(x);setNotice(null);setInstructions('');setDate('')}
  async function recover(){
    if(!journal||busy.current||!actor)return
    const target=orderId;busy.current=true;setSubmitting(true);setNotFiled(false)
    try{const r=await fetch('/api/orders/'+encodeURIComponent(target)+'/reschedule/receipt',{credentials:'include',cache:'no-store',headers:{'Idempotency-Key':journal}}),j=await r.json().catch(()=>null)
      if(activeId.current!==target)return
      if(r.ok&&j?.success&&validOriginal(j.data)){applyOriginal(j.data);await load();return}
      if(r.status===404&&j?.code==='RESCHEDULE_FILING_NOT_FOUND'){setNotFiled(true);setNotice({kind:'info',text:w('No filing found for this original reference. No request was created.','এই মূল রেফারেন্সে কোনো নথি নেই। নতুন অনুরোধ তৈরি হয়নি।')});return}
      if(r.status===401){setNeedsAuth(true);return}throw Error()
    }catch{if(activeId.current===target)setNotice({kind:'info',text:w('The original filing could not be verified. Nothing was submitted again.','মূল নথি যাচাই করা যায়নি। আবার কিছু জমা হয়নি।')})}
    finally{if(activeId.current===target){busy.current=false;setSubmitting(false)}}
  }
  async function submit(e:React.FormEvent){
    e.preventDefault();if(blocked||busy.current||!orderId)return
    if(!realRescheduleCalendarDate(date)){setNotice({kind:'error',text:'Enter an actual calendar date.'});return}
    const target=orderId,key=journal||crypto.randomUUID(),body={requestedDate:date,window,instructions:instructions.trim()||null}
    try{localStorage.setItem(storage,key);if(localStorage.getItem(storage)!==key)throw Error()}catch{setNotice({kind:'error',text:w('Cannot keep a recovery reference. No request was sent.','পুনরুদ্ধারের রেফারেন্স রাখা যাচ্ছে না। অনুরোধ পাঠানো হয়নি।')});return}
    busy.current=true;setSubmitting(true);setJournal(key);setNotFiled(false);setOriginal(null);setNotice(null)
    try{const r=await fetch('/api/orders/'+encodeURIComponent(target)+'/reschedule',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)}),j=await r.json().catch(()=>null)
      if(activeId.current!==target)return
      if(r.status===401){setNeedsAuth(true);return}
      if(r.ok&&j?.success&&validOriginal(j.data)&&j.data.requestedCalendarDate===body.requestedDate&&j.data.window===body.window&&j.data.instructions===body.instructions){applyOriginal(j.data);await load();return}
      if(j&&[400,403,404,409,422,429].includes(r.status)){
        if(j.code!=='RESCHEDULE_INTENT_CHANGED')clearKey()
        setNotice({kind:'info',text:j.code==='OTHER_PENDING_RESCHEDULE_EXISTS'?w('Another request is pending. It is not the original filing for this reference.','অন্য একটি অনুরোধ অপেক্ষমাণ। এটি এই রেফারেন্সের মূল নথি নয়।'):w('Request not accepted. Check the current order and original filing.','অনুরোধ গ্রহণ করা হয়নি। বর্তমান অর্ডার ও মূল নথি যাচাই করুন।')});await load();return
      }throw Error()
    }catch{if(activeId.current===target){setNotice({kind:'info',text:w('Submission unconfirmed. Check the original reference before sending again.','জমা নিশ্চিত নয়। আবার পাঠানোর আগে মূল রেফারেন্স যাচাই করুন।')});await load()}}
    finally{if(activeId.current===target){busy.current=false;setSubmitting(false)}}
  }
  const buttonClass='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'
  const cardClass='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
  const dateLabel=(row:Row)=>row.calendarDateEvidence==='recorded'&&realRescheduleCalendarDate(row.requestedCalendarDate)
    ? timestamp(row.requestedCalendarDate,language)??row.requestedCalendarDate
    : row.calendarDateEvidence==='invalid_historical'
      ? t('Invalid historical date input')+': '+(row.submittedCalendarInput??'')
      : t('Original requested date not verified')
  const requestView=(row:Row)=><article key={row.id} data-reschedule-id={row.id} className="border-t border-border pt-3 first:border-t-0 first:pt-0 space-y-1.5 break-words">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <p className="font-semibold text-foreground">{dateLabel(row)}</p>
      <span className={'rounded-full px-2.5 py-1 text-xs font-semibold '+(row.status==='pending'?'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200':'bg-muted text-foreground')}>{t(row.status)}</span>
    </div>
    <p className="text-sm text-foreground">{t(windowLabel(row.window))}</p>
    {row.calendarDateEvidence!=='recorded'&&<p className="text-xs text-muted-foreground">{t('Stored timestamp (not proof of the requested date)')}: {row.requestedDate}</p>}
    {row.instructions&&<p className="text-sm text-muted-foreground whitespace-pre-wrap">{t('Note')}: {row.instructions}</p>}
    {row.status==='pending'&&<p className="text-xs font-medium text-muted-foreground">{t('Delivery date has not been changed or confirmed.')}</p>}
  </article>

  if(!orderId||needsAuth||loadError){
    return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center">
      <div className={cardClass}>
        <h1 className="font-bold text-lg">{t(!orderId?'Open this from an order':needsAuth?'Sign in required':'Could not load delivery requests')}</h1>
        <p className="text-sm text-muted-foreground break-words">{!orderId?t('Choose an actual order to review or request a delivery preference.'):needsAuth?t('Reschedule requests are tied to your buyer account.'):t(loadError)}</p>
        {notice&&<p role="status" className="text-sm font-medium">{t(notice.text)}</p>}
        <div className="grid gap-2">
          {needsAuth?<Button className={buttonClass} onClick={()=>navigate('login')}>{t('Sign In')}</Button>:loadError?<Button className={buttonClass} onClick={()=>void load()}>{t('Retry')}</Button>:null}
          <Button className={buttonClass} variant="outline" onClick={()=>navigate('orders')}>{t('Go to my orders')}</Button>
        </div>
      </div>
    </main>
  }
  if(loading||!order||order.id!==orderId)return <PageLoader className="min-h-[50vh]"/>

  return <main className="mx-auto w-full max-w-2xl min-w-0 px-4 pt-4 pb-24 sm:px-6 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0">
        <h1 className="text-xl sm:text-2xl font-black break-words">{t(missed?'Missed delivery':'Reschedule delivery')}</h1>
        <p className="text-sm text-muted-foreground break-all">{t('Order')} {order.orderNumber}</p>
      </div>
    </div>
    <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 flex gap-3 items-start">
      <Info aria-hidden="true" className="w-5 h-5 text-primary shrink-0 mt-0.5"/>
      <div className="space-y-1 min-w-0">
        <p className="font-semibold text-sm">{t('Request only, not a confirmed delivery date')}</p>
        <p className="text-sm text-muted-foreground leading-relaxed">{t(missed?'If a delivery attempt was missed, you can record a new preference for this order.':'Record your preferred future day and delivery window for this order.')}{' '}{t('The request does not change shipment dates or confirm a booking with a seller or carrier.')}</p>
      </div>
    </div>
    <section className={cardClass} aria-label={t('Current order and shipment estimates')}>
      <h2 className="text-base font-bold">{t('Current order and shipment estimates')}</h2>
      {order.shippingAddress&&<div className="flex gap-2 text-sm text-muted-foreground"><MapPin aria-hidden="true" className="w-4 h-4 mt-0.5 shrink-0"/><div className="min-w-0 break-words">
        <p className="font-semibold text-foreground">{t(order.shippingAddress.fromSnapshot?'Recorded order address':'Current address (order-time not verified)')}</p>
        <p>{[order.shippingAddress.addressLine1,order.shippingAddress.addressLine2,order.shippingAddress.city,order.shippingAddress.district,order.shippingAddress.postalCode].filter(Boolean).join(', ')||t('Address details not recorded')}</p>
      </div></div>}
      {shipments.length?shipments.map(s=><div key={s.id} className="border-t border-border pt-3 flex flex-wrap justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 break-words"><p className="font-semibold text-sm">{s.supplier?.companyName||t('Supplier')}</p><p className="text-xs text-muted-foreground">{t(s.status)}</p></div>
        <span className="text-sm text-muted-foreground flex gap-1.5 items-center"><Clock aria-hidden="true" className="w-4 h-4 shrink-0"/>{timestamp(s.estimatedDelivery,language)?t('Estimate')+': '+timestamp(s.estimatedDelivery,language):t('No recorded estimate')}</span>
        <Button className="min-h-11" variant="outline" onClick={()=>navigate('reschedule-delivery',{orderId,subOrderId:s.id})}>{language==='bn'?'এই চালানের নির্ধারিত সময় দেখুন':'View this shipment’s appointments'}</Button>
      </div>):<p className="text-sm text-muted-foreground">{t('No shipments recorded.')}</p>}
    </section>
    {notice&&<div role={notice.kind==='error'?'alert':'status'} className={'p-4 rounded-2xl border break-words text-sm '+(notice.kind==='error'?'bg-red-50 border-red-200 text-red-900 dark:bg-red-950 dark:text-red-200':notice.kind==='success'?'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200':'bg-muted border-border text-foreground')}>
      <p className="font-semibold">{t(notice.text)}</p>
      {notice.detail&&<p className="mt-1">{notice.detail}</p>}
      {notice.kind==='success'&&<p className="mt-1">{t('Delivery date has not been changed or confirmed.')}</p>}
    </div>}
    {pending.length>0&&<section className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-950/50 dark:border-amber-800 p-4 space-y-2 text-amber-950 dark:text-amber-100">
      <h2 className="font-bold text-base">{t('A reschedule request is already pending')}</h2>
      <p className="text-sm leading-relaxed">{t('A new request cannot be recorded while an earlier one is pending. Review the recorded history below. The delivery date is not confirmed.')}</p>
      {pending.length>1&&<p className="text-sm font-medium">{t('More than one earlier pending request exists. Review the history and contact support.')}</p>}
    </section>}
    {journal&&<section className={cardClass}><h2 className="font-semibold">{w('Interrupted preference filing','অসম্পূর্ণ পছন্দের নথি')}</h2><p>{w('Current history does not prove which original request you filed. Checking does not send anything.','বর্তমান ইতিহাস দিয়ে আপনার জমা দেওয়া মূল অনুরোধ শনাক্ত হয় না। যাচাই করলে কিছু পাঠানো হয় না।')}</p><Button variant="outline" disabled={submitting||!actor} onClick={()=>void recover()}>{w('Check original preference','মূল পছন্দের নথি যাচাই করুন')}</Button></section>}
    {original&&<section className={cardClass}><h2 className="font-semibold">{w('Original preference receipt','পছন্দের মূল রসিদ')}</h2><p>{w('This shows the original pending filing, not its current status or a booking.','এটি জমা দেওয়ার সময়ের অপেক্ষমাণ নথি; বর্তমান অবস্থা বা বুকিং নয়।')}</p><p className="break-all text-xs">{original.id}</p>{requestView(original)}</section>}
    {allFinal&&<div className="rounded-2xl bg-muted p-4 text-sm" role="status">{t('Every shipment is already delivered or closed. There is no delivery left to reschedule.')}</div>}
    {!hasEligible&&!allFinal&&<p role="status">{language==='bn'?'নতুন অনুরোধ নেওয়ার মতো খোলা চালান নেই।':'No eligible open shipment can receive a new preference.'}</p>}
    {!pending.length&&hasEligible&&<form className={cardClass} onSubmit={submit}>
      <h2 className="font-bold flex items-center gap-2"><Calendar aria-hidden="true" className="w-5 h-5 text-primary"/>{t('Request a new delivery preference')}</h2>
      <div className="space-y-1.5">
        <label htmlFor="reschedule-date" className="text-sm font-semibold">{t('Preferred date')}</label>
        <input id="reschedule-date" type="date" required value={date} onChange={e=>setDate(e.target.value)} disabled={blocked} className="block w-full min-w-0 min-h-11 rounded-xl px-3 border border-input bg-background text-sm"/>
        <p className="text-xs text-muted-foreground">{t('Choose a future calendar date. This is a preference, not a reservation.')}</p>
      </div>
      <fieldset className="min-w-0" disabled={blocked}>
        <legend className="text-sm font-semibold mb-2">{t('Preferred window')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['morning','afternoon'] as const).map(value=><label key={value} className={'min-h-11 flex items-center gap-2 rounded-xl p-3 border cursor-pointer '+(window===value?'border-primary bg-primary/5':'border-border')}>
            <input type="radio" name="reschedule-window" value={value} checked={window===value} onChange={()=>setWindow(value)}/><span className="text-sm break-words">{t(windowLabel(value))}</span>
          </label>)}
        </div>
      </fieldset>
      <div className="space-y-1.5">
        <label htmlFor="reschedule-instructions" className="text-sm font-semibold">{t('Note for the supplier (optional)')}</label>
        <Textarea id="reschedule-instructions" rows={3} maxLength={500} value={instructions} onChange={e=>setInstructions(e.target.value)} disabled={blocked} className="text-base rounded-xl"/>
        <p className="text-xs text-muted-foreground">{language==='bn'?'খোলা চালানের সরবরাহকারীরা একই নোটটি তাঁদের অর্ডারের ভিতরে পড়তে পারবেন। বিজ্ঞপ্তিতে নোটের লেখা দেখানো হয় না।':'Suppliers with open shipments can read the same note inside their order. It is not copied into notification previews.'}</p>
        <p className="text-xs text-muted-foreground text-right">{instructions.length}/500</p>
      </div>
      <Button type="submit" disabled={blocked||!date} className={'w-full '+buttonClass}>{journal?w('Submit again with the original reference','মূল রেফারেন্স দিয়ে আবার জমা দিন'):t(submitting?'Submitting…':'Record reschedule request')}</Button>
    </form>}
    <section className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-base">{t('Recent request history')}</h2>
        <Button variant="outline" onClick={()=>void load()} className={buttonClass} disabled={submitting}><RefreshCw aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Refresh history')}</Button>
      </div>
      {rows.length?rows.map(requestView):<p className="text-sm text-muted-foreground">{t('No reschedule requests recorded.')}</p>}
      {rows.length===20&&<p className="text-xs text-muted-foreground">{t('Showing the latest 20 recorded requests.')}</p>}
    </section>
    <div className="grid gap-2 sm:grid-cols-2">
      <Button variant="outline" className={buttonClass} onClick={()=>navigate('order-detail',{orderId})}>{t('View order')}</Button>
      <Button variant="outline" className={buttonClass} onClick={()=>navigate('submit-ticket',{orderId})}>{t('Contact support')}</Button>
    </div>
  </main>
}
export default RescheduleDeliveryPage
