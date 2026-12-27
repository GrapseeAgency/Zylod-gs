'use client'
import React,{useEffect,useRef,useState} from 'react'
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
import {ArrowLeft,Send} from 'lucide-react'

const categories=['account','orders','payments','products','technical','other']
const priorities=['low','medium','high','urgent']
const field='w-full min-h-11 border border-input rounded-xl bg-background px-3 text-sm'
const action='min-h-11 rounded-xl text-sm whitespace-normal font-semibold'
const label=(value:string)=>value.charAt(0).toUpperCase()+value.slice(1)

export function SellerCreateTicketPage(){
  const {navigate,goBack}=useNavigationStore(),{t}=useWebLocale()
  const {isAuthenticated,user}=useAuthStore()
  const allowed=Boolean(isAuthenticated&&(user?.userType==='supplier'||user?.userType==='admin'))
  const filing=useSupportFilingDraft(allowed?user?.id:null,'seller','general',{category:'orders',priority:'medium',subject:'',description:'',relatedOrderId:''})
  const {form,setForm,ready}=filing
  const [submitting,setSubmitting]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState('')
  const [outcome,setOutcome]=useState<{scope:string;result:SupportFilingOutcome}|null>(null)
  const busy=useRef(false)
  useEffect(()=>{busy.current=false;setSubmitting(false);setError('');setConflict('');setOutcome(null)},[filing.scope])
  async function submit(e:React.FormEvent){
    e.preventDefault();if(!ready||busy.current)return
    setError('');setConflict('')
    if(form.subject.trim().length<3){setError(t('Subject must be at least 3 characters.'));return}
    if(form.description.trim().length<10){setError(t('Description must be at least 10 characters.'));return}
    const payload={category:form.category,priority:form.priority,subject:form.subject.trim(),description:form.description.trim()}
    const key=filing.prepare(payload)
    if(!key)return
    const scope=filing.scope
    busy.current=true;setSubmitting(true)
    try{
      const response=await fetch('/api/supplier/support',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)})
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
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><label htmlFor="seller-ticket-category" className="text-sm font-semibold">{t('Category')}</label><select id="seller-ticket-category" className={field} value={form.category} onChange={e=>setForm(old=>({...old,category:e.target.value}))} disabled={submitting}>{categories.map(v=><option key={v} value={v}>{t(label(v))}</option>)}</select></div>
        <div className="space-y-1.5"><label htmlFor="seller-ticket-priority" className="text-sm font-semibold">{t('Priority')}</label><select id="seller-ticket-priority" className={field} value={form.priority} onChange={e=>setForm(old=>({...old,priority:e.target.value}))} disabled={submitting}>{priorities.map(v=><option key={v} value={v}>{t(label(v))}</option>)}</select></div>
      </div>
      <div className="space-y-1.5"><label htmlFor="seller-ticket-subject" className="text-sm font-semibold">{t('Subject')}</label><Input id="seller-ticket-subject" value={form.subject} onChange={e=>setForm(old=>({...old,subject:e.target.value}))} required maxLength={150} disabled={submitting} className="min-h-11 rounded-xl text-base"/></div>
      <div className="space-y-1.5"><label htmlFor="seller-ticket-description" className="text-sm font-semibold">{t('Description')}</label><Textarea id="seller-ticket-description" value={form.description} onChange={e=>setForm(old=>({...old,description:e.target.value}))} required maxLength={4000} disabled={submitting} rows={5} className="rounded-xl text-base"/></div>
      {filing.storageError&&<section role="alert" className="p-3 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 text-sm space-y-2"><p>{t('Draft storage is unavailable. Keep this page open to avoid losing changes.')}</p><Button type="button" variant="outline" onClick={filing.retryStorage} className={action}>{t('Retry saving draft')}</Button></section>}
      {error&&<section role="alert" className="rounded-xl p-3 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 break-words text-sm space-y-2"><p>{error}</p>{conflict&&<Button type="button" variant="outline" className={action} onClick={()=>navigate('seller-ticket-detail',{id:conflict})}>{t('View earlier ticket')}</Button>}</section>}
      <Button type="submit" disabled={submitting} className={'w-full '+action}><Send aria-hidden="true" className="w-4 h-4 mr-1"/>{t(submitting?'Submitting…':'Open Official Ticket')}</Button>
      <p className="text-xs text-muted-foreground">{t('If a response is interrupted, keep your exact draft and retry to retrieve the existing ticket when available.')}</p>
    </form>
  </main>
}
export default SellerCreateTicketPage
