'use client'

import React,{useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Label} from '@/components/ui/label'
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog'
import {useWebLocale} from '@/lib/web-locale'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {purchasableUnitLabel} from '@/lib/settlement-display'
import {toast} from 'sonner'

type InquiryType='pre_order'|'custom_request'|'complaint'
type Pending={key:string;hash:string}
async function fingerprint(body:Record<string,unknown>){
 const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)))
 return [...new Uint8Array(data)].map(x=>x.toString(16).padStart(2,'0')).join('')
}

/** A retry key belongs to the exact private inquiry. Only the hash and retry
 * key are kept in this tab's session storage; no buyer message or credentials.
 * An uncertain result must not silently become a different second filing. */
export function InquiryRequestDialog({open,onOpenChange,supplierId,supplierName,product}:{open:boolean;onOpenChange:(v:boolean)=>void;supplierId?:string; supplierName?:string;product?:{id:string;name:string;unit:string;bundleSize?:number|null}}){
 const {t}=useWebLocale(),user=useAuthStore(s=>s.user),{navigate}=useNavigationStore()
 const [queryType,setQueryType]=useState<InquiryType>('pre_order')
 const [subject,setSubject]=useState(''),[message,setMessage]=useState('')
 const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [confirmed,setConfirmed]=useState<string|null>(null)
 const isBuyer=user?.userType==='buyer'
 const scope=user?.id&&(product?.id||supplierId)?'zylod-inquiry-retry:'+user.id+':'+(product?.id?'product:'+product.id:'supplier:'+supplierId):null
 const scopeRef=useRef(scope);scopeRef.current=scope
 useEffect(()=>{
  setSubject('');setMessage('');setQueryType('pre_order');setError('');setConfirmed(null);setBusy(false)
  try{const saved=scope?JSON.parse(sessionStorage.getItem(scope)||'null'):null;setPending(saved?.key&&saved?.hash?saved:null)}catch{setPending(null)}
 },[scope])
 useEffect(()=>{if(open)setConfirmed(null)},[open])
 function clearPending(){setPending(null);if(scope)try{sessionStorage.removeItem(scope)}catch{/* ephemeral storage unavailable */}}
 async function submit(){
  if(!scope||!isBuyer||busy||subject.trim().length<3||message.trim().length<5)return
  setBusy(true);setError('')
  const body={...(product?.id?{productId:product.id}:{}),...(supplierId?{supplierId}:{}),queryType,subject:subject.trim(),message:message.trim()}
  try{
   const hash=await fingerprint(body)
   if(pending&&pending.hash!==hash){
    setError(t('The previous result is not confirmed. Re-enter the same question to retry, or review your inquiries before starting a different one.'));return
   }
   const operation=pending??{key:crypto.randomUUID(),hash}
   setPending(operation)
   try{sessionStorage.setItem(scope,JSON.stringify(operation))}catch{/* retry remains in this open dialog */}
   const res=await fetch('/api/queries',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':operation.key},body:JSON.stringify(body)})
   const data=await res.json().catch(()=>null)
   if(scopeRef.current!==scope)return
   if(res.ok&&data?.success&&typeof data.data?.id==='string'){
    clearPending();setConfirmed(data.data.id);setSubject('');setMessage('')
    toast.success(t('Private inquiry recorded'))
    return
   }
   // An existing-key conflict or server/network failure may still involve a
   // previously committed inquiry; keep the same key until consciously reviewed.
   if(res.status>=400&&res.status<500&&![408,409,429].includes(res.status))clearPending()
   setError(data?.error||t('Could not confirm that your inquiry was recorded. Retry the same question.'))
  }catch{
   if(scopeRef.current===scope)setError(t('Could not confirm that your inquiry was recorded. Retry the same question.'))
  }finally{if(scopeRef.current===scope)setBusy(false)}
 }
 return <Dialog open={open} onOpenChange={next=>{if(!busy)onOpenChange(next)}}>
  <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
   <DialogHeader>
    <DialogTitle>{t(product?'Ask privately about this product':'Ask the seller privately')}</DialogTitle>
    <DialogDescription>{supplierName||''} {product?.name? '· '+product.name+' · '+purchasableUnitLabel(product.unit,product.bundleSize):''}<br/>{t('This is not public product Q&A, an order, payment or accepted quote. Describe any specific option in your question.')}</DialogDescription>
   </DialogHeader>
   {!isBuyer?<div className="space-y-3"><p className="text-sm">{t('Sign in as a buyer to send a private inquiry.')}</p><Button onClick={()=>{onOpenChange(false);navigate('login')}}>{t('Sign In')}</Button></div>:confirmed?<div className="space-y-3">
    <p className="font-semibold">{t('Private inquiry recorded')}</p><p className="text-xs font-mono break-all">{confirmed}</p>
    <Button onClick={()=>{setConfirmed(null);onOpenChange(false);navigate('buyer-queries')}}>{t('View my private inquiries')}</Button>
    <Button variant="outline" onClick={()=>{setConfirmed(null);onOpenChange(false)}}>{t('Close')}</Button>
   </div>:<div className="space-y-3">
    {pending&&!busy&&<div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2 text-xs text-amber-900 dark:text-amber-200">
     <p>{t('A previous submission is not confirmed. Retry the same question before creating another.')}</p>
     <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={busy} className="min-h-11" onClick={()=>{onOpenChange(false);navigate('buyer-queries')}}>{t('Review my inquiries')}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={()=>{clearPending();setError('')}}>{t('Start a different inquiry')}</Button>
     </div>
    </div>}
    <div className="space-y-1"><Label htmlFor="private-ask-type">{t('What is this about?')}</Label><select id="private-ask-type" value={queryType} onChange={e=>setQueryType(e.target.value as InquiryType)} disabled={busy} className="min-h-11 border rounded-lg bg-background w-full px-3 text-sm"><option value="pre_order">{t('Pre-order question')}</option><option value="custom_request">{t('Custom order request')}</option><option value="complaint">{t('Complaint')}</option></select></div>
    <div className="space-y-1"><Label htmlFor="private-ask-subject">{t('Subject')}</Label><Input id="private-ask-subject" value={subject} onChange={e=>setSubject(e.target.value)} maxLength={160} disabled={busy} className="min-h-11"/></div>
    <div className="space-y-1"><Label htmlFor="private-ask-message">{t('Message')}</Label><textarea id="private-ask-message" value={message} onChange={e=>setMessage(e.target.value)} rows={4} maxLength={2000} disabled={busy} className="w-full rounded-lg border bg-background px-3 py-2 text-sm"/></div>
    {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
    <DialogFooter><Button variant="outline" disabled={busy} className="min-h-11" onClick={()=>onOpenChange(false)}>{t('Cancel')}</Button><Button className="min-h-11" disabled={busy||!scope||subject.trim().length<3||message.trim().length<5} onClick={()=>void submit()}>{t(busy?'Sending…':pending?'Retry same inquiry':'Send private inquiry')}</Button></DialogFooter>
   </div>}
  </DialogContent>
 </Dialog>
}
