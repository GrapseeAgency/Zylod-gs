'use client'
import React,{useCallback,useEffect,useRef,useState} from 'react'
import {BuyerOrderPicker} from '@/components/orders/buyer-order-picker'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {AccountGate} from '@/components/shared/account-gate'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {PageLoader} from '@/components/ui/page-loader'
import {useSupportFilingDraft} from '@/components/support/use-support-filing-draft'
import {SupportFilingReceiptPanel,type SupportFilingOutcome} from '@/components/support/support-filing-receipt'
import {ArrowLeft,Send} from 'lucide-react'

const categories=[
  {value:'order_issue',label:'Order & Consignment Issue'},{value:'payment_issue',label:'Payments & Verification'},{value:'account_issue',label:'Account, 2FA & Login'},
  {value:'product_issue',label:'Product Quality & Counterfeit'},{value:'seller_issue',label:'Supplier Dispute & Breach'},{value:'general',label:'General Commercial Support'},
]
const priorities=['low','medium','high','urgent']
const field='w-full min-h-11 border border-input rounded-xl bg-background px-3 text-sm'
const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4'
const action='min-h-11 rounded-xl text-sm whitespace-normal font-semibold'

export function SubmitTicketPage(){
  const {navigate,goBack,pageParams}=useNavigationStore(),{t}=useWebLocale()
  const {isAuthenticated,user}=useAuthStore()
  const reviewRef=typeof pageParams.reviewId==='string'&&pageParams.reviewId?pageParams.reviewId:''
  const productRef=reviewRef&&typeof pageParams.productId==='string'?pageParams.productId:''
  const initialOrderId=pageParams.orderId||pageParams.id||''
  const context=reviewRef?'review:'+reviewRef+':'+productRef:initialOrderId?'order:'+initialOrderId:'general'
  const filing=useSupportFilingDraft(isAuthenticated?user?.id:null,'buyer',context,{
    category:reviewRef?'general':'order_issue',priority:'medium',subject:reviewRef?'Product review issue':'',description:'',relatedOrderId:initialOrderId,
  })
  const {form,setForm,ready}=filing
  const [verifiedOrder,setVerifiedOrder]=useState<{scope:string;id:string}|null>(null)
  const relatedOrderValid=!form.relatedOrderId||(verifiedOrder?.scope===filing.scope&&verifiedOrder.id===form.relatedOrderId)
  const verifyOrder=useCallback((valid:boolean)=>setVerifiedOrder(valid?{scope:filing.scope,id:form.relatedOrderId}:null),[filing.scope,form.relatedOrderId])
  const [submitting,setSubmitting]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState('')
  const [outcome,setOutcome]=useState<{scope:string;result:SupportFilingOutcome}|null>(null)
  const busy=useRef(false)
  useEffect(()=>{busy.current=false;setSubmitting(false);setError('');setConflict('');setOutcome(null)},[filing.scope])
  async function submit(e:React.FormEvent){
    e.preventDefault();if(!ready||busy.current)return
    setError('');setConflict('')
    if(form.subject.trim().length<5){setError(t('Subject must be at least 5 characters.'));return}
    if(form.description.trim().length<20){setError(t(reviewRef?'Describe the review issue in at least 20 characters.':'Please describe the issue in at least 20 characters.'));return}
    if(!relatedOrderValid){setError(t('Choose a verified related order or remove the attachment.'));return}
    const description=reviewRef?['Review reference: '+reviewRef,...(productRef?['Product reference: '+productRef]:[]),'',form.description.trim()].join('\n'):form.description.trim()
    const payload={category:form.category,priority:form.priority,subject:form.subject.trim(),description,relatedOrderId:form.relatedOrderId||null}
    const key=filing.prepare(payload)
    if(!key)return
    const scope=filing.scope
    busy.current=true;setSubmitting(true)
    try{
      const response=await fetch('/api/support/tickets',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)})
      const j=await response.json().catch(()=>null)
      if(!filing.isCurrent())return
      if(response.ok&&j?.success&&j.data?.id){
        setOutcome({scope,result:{data:j.data,filingReceipt:j.filingReceipt??null,replayed:j.replayed===true}});filing.clear()
      }else if(response.status===409&&j?.existingTicketId){
        setConflict(j.existingTicketId);setError(t('A prior ticket reference was returned. No new ticket is confirmed.'))
      }else setError(j?.error||t('Could not verify the ticket response. Retry the exact same draft.'))
    }catch{if(filing.isCurrent())setError(t('Could not verify the ticket response. Retry the exact same draft.'))}
    finally{busy.current=false;if(filing.isCurrent())setSubmitting(false)}
  }
  if(!isAuthenticated)return <AccountGate title="Sign in to open a ticket" message="Support tickets are tied to your account so our team can follow up. Sign in to continue."/>
  if(!ready)return <PageLoader className="min-h-[50vh]"/>
  if(outcome?.scope===filing.scope)return <main className="max-w-xl mx-auto px-4 py-5 md:py-8 min-h-[60vh] flex flex-col justify-center">
    <SupportFilingReceiptPanel outcome={outcome.result} onView={()=>navigate('ticket-detail',{id:outcome.result.data.id})} onNew={()=>{setOutcome(null);setError('');setConflict('')}}/>
  </main>
  return <main className="w-full max-w-2xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 text-foreground space-y-4">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0"><h1 className="text-xl sm:text-2xl font-black">{t('Open support ticket')}</h1><p className="text-sm text-muted-foreground">{t('Submit your actual issue or question to marketplace support.')}</p></div>
    </div>
    <form onSubmit={submit} className={card}>
      {reviewRef&&<section className="rounded-xl border border-border bg-muted/40 p-3 space-y-1 text-sm break-words">
        <h2 className="font-semibold">{t('Product review issue')}</h2>
        <p className="text-muted-foreground">{t('Provided review reference')}: <span data-support-review-ref={reviewRef} className="font-mono break-all">{reviewRef}</span></p>
        {productRef&&<p className="text-muted-foreground">{t('Product reference')}: <span className="font-mono break-all">{productRef}</span></p>}
        <p className="text-xs text-muted-foreground">{t('The reference will be included in the ticket description when you submit. This is a support request, not an automatic review moderation action.')}</p>
      </section>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><label htmlFor="ticket-category" className="text-sm font-semibold">{t('Category *')}</label><select id="ticket-category" value={form.category} onChange={e=>setForm(old=>({...old,category:e.target.value}))} className={field} disabled={submitting}>{categories.map(c=><option key={c.value} value={c.value}>{t(c.label)}</option>)}</select></div>
        <div className="space-y-1.5"><label htmlFor="ticket-priority" className="text-sm font-semibold">{t('Priority')}</label><select id="ticket-priority" value={form.priority} onChange={e=>setForm(old=>({...old,priority:e.target.value}))} disabled={submitting} className={field}>{priorities.map(v=><option key={v} value={v}>{t(v.charAt(0).toUpperCase()+v.slice(1))}</option>)}</select></div>
      </div>
      <BuyerOrderPicker value={form.relatedOrderId} onChange={id=>{setVerifiedOrder(null);setForm(old=>({...old,relatedOrderId:id}))}} onValidityChange={verifyOrder} disabled={submitting} label="Related order (optional)"/>
      <div className="space-y-1.5"><label htmlFor="ticket-subject" className="text-sm font-semibold">{t('Ticket Subject *')}</label><Input id="ticket-subject" required value={form.subject} onChange={e=>setForm(old=>({...old,subject:e.target.value}))} disabled={submitting} className="min-h-11 rounded-xl bg-background text-base"/></div>
      <div className="space-y-1.5"><label htmlFor="ticket-description" className="text-sm font-semibold">{t('Detailed Description *')}</label><Textarea id="ticket-description" required rows={5} value={form.description} onChange={e=>setForm(old=>({...old,description:e.target.value}))} disabled={submitting} className="rounded-xl text-base"/><p className="text-xs text-muted-foreground">{t('Minimum 20 characters.')}</p></div>
      {filing.storageError&&<section role="alert" className="p-3 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 text-sm space-y-2"><p>{t('Draft storage is unavailable. Keep this page open to avoid losing changes.')}</p><Button type="button" variant="outline" onClick={filing.retryStorage} className={action}>{t('Retry saving draft')}</Button></section>}
      {error&&<section role="alert" className="rounded-xl p-3 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 break-words text-sm space-y-2"><p>{error}</p>{conflict&&<Button type="button" variant="outline" className={action} onClick={()=>navigate('ticket-detail',{id:conflict})}>{t('View earlier ticket')}</Button>}</section>}
      <Button type="submit" disabled={submitting||!relatedOrderValid} className={'w-full '+action}><Send aria-hidden="true" className="w-4 h-4 mr-1"/>{t(submitting?'Submitting…':'Open Official Ticket')}</Button>
      <p className="text-xs text-muted-foreground">{t('If a response is interrupted, keep your exact draft and retry to retrieve the existing ticket when available.')}</p>
    </form>
  </main>
}
export default SubmitTicketPage
