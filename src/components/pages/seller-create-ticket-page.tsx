'use client'
import React,{useEffect,useRef,useState,useCallback} from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {AccountGate} from '@/components/shared/account-gate'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {PageLoader} from '@/components/ui/page-loader'
import {useSupportFilingDraft} from '@/components/support/use-support-filing-draft'
import {SupportFilingReceiptPanel,type SupportFilingOutcome} from '@/components/support/support-filing-receipt'
import {SellerShipmentPicker,type SupportShipment} from '@/components/support/seller-shipment-picker'
import {ArrowLeft,Send} from 'lucide-react'

const categories=['account','orders','payments','products','technical','other']
const priorities=['low','medium','high','urgent']
const field='w-full min-h-11 border border-input rounded-xl bg-background px-3 text-sm'
const action='min-h-11 rounded-xl text-sm whitespace-normal font-semibold'
const label=(value:string)=>value.charAt(0).toUpperCase()+value.slice(1)

type SellerTicketPayload={category:string;priority:string;subject:string;description:string;relatedShipmentId?:string}
function earlierPayload(raw:string):SellerTicketPayload|null{
  if(!raw)return null
  try{
    const v=JSON.parse(raw)
    if(!categories.includes(v?.category)||!priorities.includes(v?.priority)||typeof v.subject!=='string'||v.subject.trim()!==v.subject||typeof v.description!=='string'||v.description.trim()!==v.description||!v.subject||!v.description||!Object.keys(v).every(k=>['category','priority','subject','description','relatedShipmentId'].includes(k)))return null
    if(v.relatedShipmentId!==undefined&&(v.category!=='orders'||typeof v.relatedShipmentId!=='string'||!v.relatedShipmentId))return null
    return v
  }catch{return null}
}
export function SellerCreateTicketPage(){
  const {navigate,goBack,pageParams}=useNavigationStore(),{t}=useWebLocale()
  const {isAuthenticated,user}=useAuthStore()
  const allowed=Boolean(isAuthenticated&&user?.userType==='supplier')
  const seed=typeof pageParams.shipmentId==='string'?pageParams.shipmentId:typeof pageParams.relatedShipmentId==='string'?pageParams.relatedShipmentId:''
  const context=seed?'shipment:'+seed:'general'
  const filing=useSupportFilingDraft(allowed?user?.id:null,'seller',context,{category:'orders',priority:'medium',subject:'',description:'',relatedOrderId:'',relatedShipmentId:seed,relatedShipmentLabel:''})
  const {form,setForm,ready}=filing
  const [verified,setVerified]=useState<{scope:string;row:SupportShipment}|null>(null)
  const chosen=verified?.scope===filing.scope&&verified.row.id===form.relatedShipmentId?verified.row:null
  const onVerified=useCallback((row:SupportShipment|null)=>setVerified(row?{scope:filing.scope,row}:null),[filing.scope])
  const hasEarlier=!!filing.preparedIntent
  const earlier=earlierPayload(filing.preparedIntent)
  const [submitting,setSubmitting]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState('')
  const [outcome,setOutcome]=useState<{scope:string;result:SupportFilingOutcome}|null>(null)
  const busy=useRef(false)
  useEffect(()=>{busy.current=false;setSubmitting(false);setError('');setConflict('');setOutcome(null)},[filing.scope])
  async function submit(e:React.FormEvent){
    e.preventDefault();if(!ready||busy.current)return
    setError('');setConflict('')
    let payload:SellerTicketPayload
    if(hasEarlier){
      if(!earlier){setError(t('Earlier filing details cannot be read. Review ticket history before starting another.'));return}
      // The immutable exact earlier request can replay even if the selected
      // shipment is no longer returned by today's own shipment archive.
      payload=earlier
    }else{
      if(form.subject.trim().length<3){setError(t('Subject must be at least 3 characters.'));return}
      if(form.description.trim().length<10){setError(t('Description must be at least 10 characters.'));return}
      if(form.relatedShipmentId&&(!chosen||form.category!=='orders')){setError(t('Choose a verified related shipment or remove the attachment.'));return}
      if(chosen)setForm(old=>({...old,relatedOrderId:chosen.orderId,relatedShipmentLabel:chosen.orderNumber}))
      payload={category:form.category,priority:form.priority,subject:form.subject.trim(),description:form.description.trim(),...(form.relatedShipmentId?{relatedShipmentId:form.relatedShipmentId}:{})}
    }
    const key=filing.prepare(payload)
    if(!key)return
    const scope=filing.scope
    busy.current=true;setSubmitting(true)
    try{
      const response=await fetch('/api/supplier/support',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)})
      const j=await response.json().catch(()=>null)
      if(!filing.isCurrent())return
      if(response.ok&&j?.success&&j.data?.id){
        if(j.filingReceipt?.id!==j.data.id||(payload.relatedShipmentId&&(j.filingReceipt.relatedShipmentId!==payload.relatedShipmentId||j.data.relatedShipmentId!==payload.relatedShipmentId||!j.filingReceipt.relatedOrderId||!j.filingReceipt.relatedOrderNumber||j.data.relatedOrderId!==j.filingReceipt.relatedOrderId||j.data.relatedOrderNumber!==j.filingReceipt.relatedOrderNumber))){setError(t('Could not verify the ticket response. Retry the exact same draft.'));return}
        setOutcome({scope,result:{data:j.data,filingReceipt:j.filingReceipt??null,replayed:j.replayed===true}});filing.clear()
      }else if(response.status===409&&j?.existingTicketId){
        setConflict(j.existingTicketId);setError(t('A prior ticket reference was returned. No new ticket is confirmed.'))
      }else setError(j?.error||t('Could not verify the ticket response. Retry the exact same draft.'))
    }catch{if(filing.isCurrent())setError(t('Could not verify the ticket response. Retry the exact same draft.'))}
    finally{busy.current=false;if(filing.isCurrent())setSubmitting(false)}
  }
  if(!allowed)return <AccountGate title="Seller sign-in required" message="Support tickets are tied to your supplier account. Sign in with a supplier account to open one."/>
  if(!ready)return <PageLoader className="min-h-[50vh]"/>
  if(outcome?.scope===filing.scope)return <main className="max-w-xl mx-auto px-4 py-5 md:py-8 min-h-[60vh] flex flex-col justify-center">
    <SupportFilingReceiptPanel outcome={outcome.result} onView={()=>navigate('seller-ticket-detail',{id:outcome.result.data.id})} onNew={()=>{setOutcome(null);setError('');setConflict('')}}/>
  </main>
  return <main className="w-full max-w-2xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 text-foreground space-y-4">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0"><h1 className="text-xl sm:text-2xl font-black">{t('Open seller support ticket')}</h1><p className="text-sm text-muted-foreground">{t('Submit your actual supplier issue to marketplace support.')}</p></div>
    </div>
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
      {hasEarlier?<section className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2 text-sm">
        <p className="font-semibold">{t('Earlier ticket response not confirmed')}</p>
        {earlier?<><p>{t('Recover this exact reviewed filing before deliberately starting another ticket.')}</p><p className="font-medium break-words">{earlier.subject}</p><p className="whitespace-pre-wrap break-words">{earlier.description}</p><p>{t('Category')}: {t(earlier.category)} · {t('Priority')}: {t(earlier.priority)}</p>
          {earlier.relatedShipmentId?<><p className="break-all">{t('Related shipment reference')}: {earlier.relatedShipmentId}</p>{form.relatedShipmentId===earlier.relatedShipmentId&&form.relatedShipmentLabel&&<p>{t('Previously reviewed order number')}: {form.relatedShipmentLabel}</p>}</>:<p>{t('No specific shipment attached')}</p>}</>:<p role="alert">{t('Earlier filing details cannot be read. Review ticket history before starting another.')}</p>}
        <Button type="button" variant="outline" className={action} disabled={submitting} onClick={()=>{filing.discardPrepared();setError('');setConflict('')}}>{t('Start a new ticket instead')}</Button>
      </section>:<>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><label htmlFor="seller-ticket-category" className="text-sm font-semibold">{t('Category')}</label><select id="seller-ticket-category" className={field} value={form.category} onChange={e=>setForm(old=>({...old,category:e.target.value,...(e.target.value!=='orders'?{relatedShipmentId:'',relatedOrderId:'',relatedShipmentLabel:''}:{})}))} disabled={submitting}>{categories.map(v=><option key={v} value={v}>{t(label(v))}</option>)}</select></div>
        <div className="space-y-1.5"><label htmlFor="seller-ticket-priority" className="text-sm font-semibold">{t('Priority')}</label><select id="seller-ticket-priority" className={field} value={form.priority} onChange={e=>setForm(old=>({...old,priority:e.target.value}))} disabled={submitting}>{priorities.map(v=><option key={v} value={v}>{t(label(v))}</option>)}</select></div>
      </div>
      <div className="space-y-1.5"><label htmlFor="seller-ticket-subject" className="text-sm font-semibold">{t('Subject')}</label><Input id="seller-ticket-subject" value={form.subject} onChange={e=>setForm(old=>({...old,subject:e.target.value}))} required maxLength={150} disabled={submitting} className="min-h-11 rounded-xl text-base"/></div>
      <div className="space-y-1.5"><label htmlFor="seller-ticket-description" className="text-sm font-semibold">{t('Description')}</label><Textarea id="seller-ticket-description" value={form.description} onChange={e=>setForm(old=>({...old,description:e.target.value}))} required maxLength={4000} disabled={submitting} rows={5} className="rounded-xl text-base"/></div>
      {form.category==='orders'&&user?.id&&<SellerShipmentPicker key={filing.scope} owner={user.id} value={form.relatedShipmentId??''} onVerified={onVerified} onChange={row=>{setVerified(row?{scope:filing.scope,row}:null);setForm(old=>({...old,relatedShipmentId:row?.id??'',relatedOrderId:row?.orderId??'',relatedShipmentLabel:row?.orderNumber??''}))}} disabled={submitting}/>}
      </>}
      {filing.storageError&&<section role="alert" className="p-3 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 text-sm space-y-2"><p>{t('Draft storage is unavailable. Keep this page open to avoid losing changes.')}</p><Button type="button" variant="outline" onClick={filing.retryStorage} className={action}>{t('Retry saving draft')}</Button></section>}
      {error&&<section role="alert" className="rounded-xl p-3 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 break-words text-sm space-y-2"><p>{error}</p>{conflict&&<Button type="button" variant="outline" className={action} onClick={()=>navigate('seller-ticket-detail',{id:conflict})}>{t('View earlier ticket')}</Button>}</section>}
      <Button type="submit" disabled={submitting||(hasEarlier?!earlier:!!form.relatedShipmentId&&!chosen)} className={'w-full '+action}><Send aria-hidden="true" className="w-4 h-4 mr-1"/>{t(submitting?'Submitting…':hasEarlier?'Recover previous ticket':'Open Official Ticket')}</Button>
      <p className="text-xs text-muted-foreground">{t('If a response is interrupted, keep your exact draft and retry to retrieve the existing ticket when available.')}</p>
    </form>
  </main>
}
export default SellerCreateTicketPage
