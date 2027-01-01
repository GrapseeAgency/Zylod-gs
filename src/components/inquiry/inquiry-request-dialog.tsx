'use client'

import React,{useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Label} from '@/components/ui/label'
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog'
import {useWebLocale} from '@/lib/web-locale'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useReviewedServiceListing,reviewedServiceItem,serviceUnitText} from '@/components/product/use-reviewed-service-item'
import {parseSampleItem,type SampleItem} from '@/lib/sample-request-terms'
import {toast} from 'sonner'

type InquiryType='pre_order'|'custom_request'|'complaint'
type Pending={key:string;hash:string;version?:2;expectedItem?:SampleItem}
async function fingerprint(body:Record<string,unknown>){
 const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)))
 return [...new Uint8Array(data)].map(x=>x.toString(16).padStart(2,'0')).join('')
}

/** A retry key belongs to the exact private inquiry. Only the hash, retry key and original public product terms are kept in this tab; never the private question or credentials.
 * An uncertain result must not silently become a different second filing. */
export function InquiryRequestDialog({open,onOpenChange,supplierId,supplierName,product}:{open:boolean;onOpenChange:(v:boolean)=>void;supplierId?:string; supplierName?:string;product?:{id:string;name:string;unit:string;bundleSize?:number|null;selectedVariantId?:string|null}}){
 const {t,language}=useWebLocale(),user=useAuthStore(s=>s.user),{navigate}=useNavigationStore()
 const [queryType,setQueryType]=useState<InquiryType>('pre_order')
 const [subject,setSubject]=useState(''),[message,setMessage]=useState('')
 const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [confirmed,setConfirmed]=useState<string|null>(null)
 const [original,setOriginal]=useState<{supplierProfileId:string;filedAt:string}|null>(null),[missing,setMissing]=useState(false)
 const isBuyer=user?.userType==='buyer'
 const productId=product?.id??'',initialVariant=product?.selectedVariantId??''
 const current=useReviewedServiceListing(open&&!!isBuyer&&!!productId,productId)
 const [choice,setChoice]=useState(''),[stale,setStale]=useState(false),[unreadable,setUnreadable]=useState(false)
 const [storageWarning,setStorageWarning]=useState(false)
 const item=reviewedServiceItem(current.listing,choice),missingChoice=!!choice&&!!current.listing&&!current.listing.variants.some(v=>v.id===choice)
 useEffect(()=>{if(open){setChoice(initialVariant);setStale(false)}},[open,productId,initialVariant])
 const refresh=()=>{setStale(false);setError('');current.reload()}
 const scope=user?.id&&(product?.id||supplierId)?'zylod-inquiry-retry:'+user.id+':'+(product?.id?'product:'+product.id:'supplier:'+supplierId):null
 const scopeRef=useRef(scope),sending=useRef<string|null>(null);scopeRef.current=scope
 useEffect(()=>{
  setSubject('');setMessage('');setQueryType('pre_order');setError('');setConfirmed(null);setOriginal(null);setMissing(false);setBusy(false)
  setUnreadable(false);setStorageWarning(false);setPending(null)
  if(!scope)return
  let raw:string|null
  try{raw=sessionStorage.getItem(scope)}catch{setStorageWarning(true);return}
  if(!raw)return
  try{const a=JSON.parse(raw),terms=a.expectedItem===undefined?null:parseSampleItem(JSON.stringify(a.expectedItem))
   if(typeof a.key!=='string'||!/^[-A-Za-z0-9_]{16,100}$/.test(a.key)||typeof a.hash!=='string'||!/^[a-f0-9]{64}$/.test(a.hash)||(a.version!==undefined&&a.version!==2)||(a.expectedItem!==undefined&&(!terms||terms.productId!==productId))||(a.version===2&&productId&&!terms))throw Error()
   setPending({key:a.key,hash:a.hash,...(a.version===2?{version:2 as const}:{}),...(terms?{expectedItem:terms}:{})})
  }catch{setUnreadable(true)}
 },[scope,productId])
 useEffect(()=>{if(open)setConfirmed(null)},[open])
 function clearPending(){setPending(null);setMissing(false);setUnreadable(false);if(scope)try{sessionStorage.removeItem(scope)}catch{/* ephemeral storage unavailable */}}
 const earlierStore=pending?.expectedItem?.supplierId??(!productId?supplierId:null)
 async function readOriginal(){
  if(!scope||!pending||busy||sending.current===scope||!isBuyer||!earlierStore)return
  sending.current=scope;setBusy(true);setError('');setMissing(false)
  try{
   const r=await fetch('/api/queries/receipt?'+new URLSearchParams({supplierId:earlierStore}),{credentials:'include',cache:'no-store',headers:{'Idempotency-Key':pending.key}})
   const j=await r.json()
   if(scopeRef.current!==scope)return
   if(r.status===404&&j.code==='INQUIRY_ORIGINAL_NOT_FOUND'){
    setMissing(true);setError(t('No original was found. No question was sent. Check your inquiry history before deciding whether to file.'));return
   }
   const d=j.data
   if(!r.ok||j.success!==true||d?.ownerId!==user?.id||d?.supplierProfileId!==earlierStore||typeof d.inquiryId!=='string'||!d.inquiryId||!['immutable_filing','retained_legacy_inquiry'].includes(d.source)||typeof d.filedAt!=='string'||new Date(d.filedAt).toISOString()!==d.filedAt)throw Error()
   setOriginal({supplierProfileId:d.supplierProfileId,filedAt:d.filedAt});setConfirmed(d.inquiryId);setSubject('');setMessage('');clearPending()
  }catch{if(scopeRef.current===scope)setError(t('The original could not be verified. No new question was sent.'))}
  finally{if(sending.current===scope)sending.current=null;if(scopeRef.current===scope)setBusy(false)}
 }
 async function submit(){
  if(!scope||sending.current===scope||!isBuyer||busy||unreadable||(pending&&!missing)||(!pending&&productId&&(!item||stale))||subject.trim().length<3||message.trim().length<5)return
  sending.current=scope;setBusy(true);setError('')
  const reviewed=pending?(pending.expectedItem??null):item
  const body={...(product?.id?{productId:product.id}:{}),...(supplierId?{supplierId}:{}),queryType,subject:subject.trim(),message:message.trim(),...(reviewed?{...(reviewed.variantId?{variantId:reviewed.variantId}:{}),expectedItem:reviewed}:{})}
  try{
   const hash=await fingerprint(body)
   if(scopeRef.current!==scope)return
   if(pending&&pending.hash!==hash){
    setError(t('The previous result is not confirmed. Re-enter the same question to retry, or review your inquiries before starting a different one.'));return
   }
   const operation=pending??{key:crypto.randomUUID(),hash,version:2 as const,...(reviewed?{expectedItem:reviewed}:{})}
   setOriginal(null);setMissing(false);setPending(operation)
   try{sessionStorage.setItem(scope,JSON.stringify(operation))}catch{setStorageWarning(true)}
   const res=await fetch('/api/queries',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':operation.key},body:JSON.stringify(pending&&pending.version!==2?{...body,recoverOnly:true}:body)})
   const data=await res.json().catch(()=>null)
   if(scopeRef.current!==scope)return
   if(res.ok&&data?.success&&typeof data.data?.id==='string'){
    clearPending();setConfirmed(data.data.id);setSubject('');setMessage('')
    toast.success(t('Private inquiry recorded'))
    return
   }
   if(res.status===409&&(data?.code==='inquiry_item_changed'||data?.code==='inquiry_receipt_not_found')){
    clearPending();setStale(true);setError(t(data?.code==='inquiry_item_changed'?'The product changed before this question was filed. Reload and review the current item.':'No earlier inquiry receipt was found. No new question was sent. Review before filing again.'));return
   }
   // An existing-key conflict or server/network failure may still involve a
   // previously committed inquiry; keep the same key until consciously reviewed.
   if(res.status>=400&&res.status<500&&![408,409,429].includes(res.status))clearPending()
   setError(data?.error||t('The original could not be verified. No new question was sent.'))
  }catch{
   if(scopeRef.current===scope)setError(t('The earlier submission is unconfirmed. Check its original before sending another.'))
  }finally{if(sending.current===scope)sending.current=null;if(scopeRef.current===scope)setBusy(false)}
 }
 return <Dialog open={open} onOpenChange={next=>{if(!busy)onOpenChange(next)}}>
  <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
   <DialogHeader>
    <DialogTitle>{t(product?'Ask privately about this product':'Ask the seller privately')}</DialogTitle>
    <DialogDescription>{!productId&&supplierName&&<>{supplierName}<br/></>}{t('This private question is not public product Q&A, an order, payment or accepted quote.')}</DialogDescription>
   </DialogHeader>
   {!isBuyer?<div className="space-y-3"><p className="text-sm">{t('Sign in as a buyer to send a private inquiry.')}</p><Button onClick={()=>{onOpenChange(false);navigate('login')}}>{t('Sign In')}</Button></div>:confirmed?<div className="space-y-3">
    <p className="font-semibold">{t('Private inquiry recorded')}</p><p className="text-xs font-mono break-all">{confirmed}</p>
    {original&&<p data-private-inquiry-original className="text-sm break-words">{t('Original shop reference')}: <span className="font-mono">{original.supplierProfileId}</span><br/>{new Date(original.filedAt).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p>}
    <Button onClick={()=>{setConfirmed(null);onOpenChange(false);navigate('buyer-queries')}}>{t('View my private inquiries')}</Button>
    <Button variant="outline" onClick={()=>{setConfirmed(null);onOpenChange(false)}}>{t('Close')}</Button>
   </div>:<div className="space-y-3">
    {productId&&!pending&&!unreadable&&<div className="rounded-lg border p-3 space-y-2 text-sm min-w-0">
     {current.loading?<p role="status">{t('Loading the current listing…')}</p>:current.listing?<>
       <p className="font-semibold break-words">{current.listing.name}</p>
       {current.listing.supplierName&&<p>{t('Seller')}: {current.listing.supplierName}</p>}
       <p>{t('Listing SKU')}: <span className="font-mono break-all">{current.listing.sku??t('Not recorded')}</span></p>
       {item&&<p>{t('Recorded purchasing unit')}: {serviceUnitText(item,language==='bn')}</p>}
       {(current.listing.variants.length>0||missingChoice)&&<><Label htmlFor="private-inquiry-option">{t('Requested product option')}</Label>
       <select id="private-inquiry-option" value={choice} onChange={e=>setChoice(e.target.value)} disabled={busy} className="min-h-11 w-full border rounded-lg bg-background px-2">
       {missingChoice&&<option value={choice} disabled>{t('Earlier option no longer available. Choose the exact option or a listing-level request.')}</option>}
       <option value="">{t('Ask about the listing without selecting an option')}</option>
       {current.listing.variants.map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue}{v.sku?' · '+v.sku:''}</option>)}</select></>}
     </>:<p role="alert">{t('The current SKU and purchasing unit could not be verified. Nothing has been filed.')}</p>}
     {(current.error||stale)&&<Button type="button" variant="outline" className="min-h-11" onClick={refresh}>{t('Reload listing')}</Button>}
    </div>}
    {storageWarning&&<p role="status" className="text-xs">{t('Could not save recovery details for a reload. Keep this page open to retry.')}</p>}
    {unreadable&&<div role="alert" className="space-y-2 text-sm"><p>{t('Earlier recovery details cannot be read. Check request history before you explicitly start another.')}</p><Button type="button" variant="outline" onClick={()=>{onOpenChange(false);navigate('buyer-queries')}}>{t('Review my inquiries')}</Button><Button type="button" variant="outline" onClick={()=>{clearPending();refresh()}}>{t('Start a different inquiry')}</Button></div>}
    {pending&&!busy&&<div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2 text-xs text-amber-900 dark:text-amber-200">
     <p>{t('The earlier submission is unconfirmed. Check its original before sending another.')}</p>
     {pending.expectedItem&&<p className="break-words">{pending.expectedItem.productName} · {pending.expectedItem.productSku??t('Not recorded')} · {serviceUnitText(pending.expectedItem,language==='bn')}{pending.expectedItem.variantId?' · '+[pending.expectedItem.variantName,pending.expectedItem.variantValue,pending.expectedItem.variantSku].filter(Boolean).join(' · '):''}</p>}
     <div className="flex flex-wrap gap-2">
      {earlierStore&&<Button type="button" data-read-inquiry-original className="min-h-11" disabled={busy} onClick={()=>void readOriginal()}>{t('Check original inquiry')}</Button>}
      <Button type="button" variant="outline" disabled={busy} className="min-h-11" onClick={()=>{onOpenChange(false);navigate('buyer-queries')}}>{t('Review my inquiries')}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={()=>{clearPending();refresh()}}>{t('Start a different inquiry')}</Button>
     </div>
    </div>}
    {(!pending||missing)&&<><div className="space-y-1"><Label htmlFor="private-ask-type">{t('What is this about?')}</Label><select id="private-ask-type" value={queryType} onChange={e=>setQueryType(e.target.value as InquiryType)} disabled={busy} className="min-h-11 border rounded-lg bg-background w-full px-3 text-sm"><option value="pre_order">{t('Pre-order question')}</option><option value="custom_request">{t('Custom order request')}</option><option value="complaint">{t('Complaint')}</option></select></div>
    <div className="space-y-1"><Label htmlFor="private-ask-subject">{t('Subject')}</Label><Input id="private-ask-subject" value={subject} onChange={e=>setSubject(e.target.value)} maxLength={160} disabled={busy} className="min-h-11"/></div>
    <div className="space-y-1"><Label htmlFor="private-ask-message">{t('Message')}</Label><textarea id="private-ask-message" value={message} onChange={e=>setMessage(e.target.value)} rows={4} maxLength={2000} disabled={busy} className="w-full rounded-lg border bg-background px-3 py-2 text-sm"/></div></>}
    {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
    <DialogFooter><Button variant="outline" disabled={busy} className="min-h-11" onClick={()=>onOpenChange(false)}>{t('Cancel')}</Button>{(!pending||missing)&&<Button className="min-h-11" disabled={busy||!scope||unreadable||(!pending&&!!productId&&(!item||stale))||subject.trim().length<3||message.trim().length<5} onClick={()=>void submit()}>{t(busy?'Sending…':pending?'Retry same inquiry':'Send private inquiry')}</Button>}</DialogFooter>
   </div>}
  </DialogContent>
 </Dialog>
}
