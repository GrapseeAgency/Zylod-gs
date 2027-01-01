'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuthStore } from '@/store/auth-store'
import { useWebLocale } from '@/lib/web-locale'

type Row = {id:string;name:string;sku:string|null;isActive:boolean;isApproved:boolean;moderation:string;catalogFlagsAllowPublic:boolean;latestStaffReason:string|null}
type Review = {productId:string;current:Row;targetActive:boolean;catalogFlagsAllowPublicAfter:boolean;historicalOrderLines:number;reviewRevision:string}
type Receipt = {ownerId:string;productId:string;productName:string;recordedActive:boolean;recordedAt:string}
const route='/api/supplier/listings'
const states:Record<string,[string,string]>={
 all:['All states','সব অবস্থা'],public:['Public catalog flags','প্রকাশ্য তালিকা'],hidden:['Hidden listings','লুকানো পণ্য'],
 approved:['Marketplace approved','মার্কেটপ্লেস অনুমোদিত'],submitted:['Submitted for review','পর্যালোচনায় জমা'],
 withdrawn:['Approval withdrawn by staff','কর্মী প্রকাশের অনুমোদন প্রত্যাহার করেছেন'],decision_unclassified:['Earlier negative decision, type not recorded','আগের নেতিবাচক সিদ্ধান্তের ধরন নথিভুক্ত নেই'],
 rejected:['Staff rejection recorded','প্রত্যাখ্যান নথিভুক্ত'],unrecorded:['No decision or filing recorded','সিদ্ধান্ত বা জমার রেকর্ড নেই'],
 conflicting:['Conflicting recorded evidence','রেকর্ডে অসংগতি'],
}
export type ListingOpenRequest={id:string;sequence:number}|null

export function ListingPublicationRegister({request,refreshCatalog}:{request:ListingOpenRequest;refreshCatalog:()=>void}){
 const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token)
 const bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en
 const [open,setOpen]=useState(false),[q,setQ]=useState(''),[query,search]=useState(''),[filter,choose]=useState('all')
 const [rows,setRows]=useState<Row[]>([]),[total,count]=useState<number|null>(null),[next,setNext]=useState<string|null>(null)
 const [current,select]=useState<Row|null>(null),[review,setReview]=useState<Review|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null)
 const [pending,setPending]=useState<string|null>(null),[missing,setMissing]=useState(false),[error,fail]=useState(''),[busy,loading]=useState(false)
 const listAbort=useRef<AbortController|null>(null),detailAbort=useRef<AbortController|null>(null),live=useRef(true)
 const selectedId=useRef<string|null>(null),selectionVersion=useRef(0)
 const slot='zylod:supplier-visibility:'+owner
 const headers=useCallback((k?:string):Record<string,string>=>({...token?{Authorization:'Bearer '+token}:{},...k?{'Idempotency-Key':k}:{}}),[token])
 useEffect(()=>{live.current=true;try{const key=sessionStorage.getItem(slot);setPending(key);if(key)setOpen(true)}catch{}return()=>{live.current=false;listAbort.current?.abort();detailAbort.current?.abort()}},[slot])
 const loadRows=useCallback(async(after?:string)=>{
  if(!open)return
  listAbort.current?.abort();const c=new AbortController;listAbort.current=c
  if(!after){setRows([]);count(null);setNext(null)}
  try{
   const p=new URLSearchParams({state:filter,q:query,limit:'12',...after?{after}:{}})
   const r=await fetch(route+'?'+p,{headers:headers(),credentials:'include',cache:'no-store',signal:c.signal}),j=await r.json()
   if(c.signal.aborted)return
   if(!r.ok||j.data?.ownerId!==owner||!Array.isArray(j.data.rows))throw Error(j.code||'LISTING_REGISTER_UNAVAILABLE')
   setRows(old=>after?[...old,...j.data.rows.filter((x:Row)=>!old.some(y=>x.id===y.id))]:j.data.rows)
   count(j.data.total);setNext(j.data.next)
  }catch(e){if(!c.signal.aborted)fail((e as Error).message)}
 },[filter,query,open,owner,headers])
 useEffect(()=>{void loadRows();return()=>listAbort.current?.abort()},[loadRows])
 const exact=useCallback(async(id:string)=>{
  selectedId.current=id;selectionVersion.current++;detailAbort.current?.abort();const c=new AbortController;detailAbort.current=c;setOpen(true);setReview(null);select(null);fail('')
  try{
   const r=await fetch(route+'?'+new URLSearchParams({id}),{headers:headers(),credentials:'include',cache:'no-store',signal:c.signal}),j=await r.json()
   if(c.signal.aborted)return
   if(!r.ok||j.data?.ownerId!==owner||j.data?.rows?.[0]?.id!==id)throw Error(j.code||'LISTING_NOT_FOUND')
   select(j.data.rows[0])
  }catch(e){if(!c.signal.aborted)fail((e as Error).message)}
 },[headers,owner])
 useEffect(()=>{if(request)void exact(request.id)},[request,exact])
 async function prepare(){
  if(!current||pending||busy)return
  const version=selectionVersion.current,selection={productId:current.id,targetActive:!current.isActive};loading(true);setReceipt(null);fail('')
  try{
   const r=await fetch(route+'/visibility/review',{method:'POST',credentials:'include',cache:'no-store',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify(selection)}),j=await r.json()
   if(!live.current||selectedId.current!==selection.productId||selectionVersion.current!==version)return
   if(!r.ok||j.data?.ownerId!==owner||j.data?.productId!==selection.productId||j.data?.targetActive!==selection.targetActive)throw Error(j.code||'VISIBILITY_REVIEW_UNCONFIRMED')
   setReview(j.data)
  }catch(e){if(live.current)fail((e as Error).message)}finally{if(live.current)loading(false)}
 }
 async function finish(recover:boolean){
  if(busy||(!recover&&(!review||pending)))return
  const k=recover?pending:crypto.randomUUID();if(!k)return
  loading(true);fail('');setMissing(false)
  try{
   if(!recover){sessionStorage.setItem(slot,k);if(sessionStorage.getItem(slot)!==k)throw Error('ORIGINAL_KEY_UNAVAILABLE')}
   setPending(k)
   const r=await fetch(route+'/visibility/'+(recover?'receipt':'file'),{
    method:recover?'GET':'POST',credentials:'include',cache:'no-store',headers:{...headers(k),...recover?{}:{'Content-Type':'application/json'}},
    ...recover?{}:{body:JSON.stringify({productId:review!.productId,targetActive:review!.targetActive,reviewRevision:review!.reviewRevision,confirmListingVisibility:true})},
   }),j=await r.json()
   if(!live.current)return
   if(!r.ok||j.data?.ownerId!==owner||!j.data.productId){
    if(recover&&j.code==='VISIBILITY_ORIGINAL_NOT_FOUND')setMissing(true)
    if(!recover&&['LISTING_NOT_FOUND','SUPPLIER_APPROVAL_REQUIRED','VISIBILITY_REVIEW_CHANGED','LISTING_VISIBILITY_UNCHANGED'].includes(j.code)){
     sessionStorage.removeItem(slot);setPending(null);setReview(null);if(review)void exact(review.productId)
    }
    throw Error(j.code||'VISIBILITY_UNCONFIRMED')
   }
   setReceipt(j.data);sessionStorage.removeItem(slot);setPending(null);setReview(null);refreshCatalog();await loadRows();await exact(j.data.productId)
  }catch(e){if(live.current)fail((e as Error).message)}finally{if(live.current)loading(false)}
 }
 function resetSelection(){selectionVersion.current++;selectedId.current=null;detailAbort.current?.abort();select(null);setReview(null);fail('')}
 const label=(s:string)=>states[s]?.[bn?1:0]??s
 const button='min-h-11 max-w-full rounded-lg border px-3 py-2 text-start'
 return <section data-publication-register className="space-y-3 rounded-xl border bg-background p-3 [overflow-wrap:anywhere]">
  <button type="button" data-open-publications className={button} onClick={()=>setOpen(v=>!v)}>{t('Publication decisions and visibility','প্রকাশের সিদ্ধান্ত ও দৃশ্যমানতা')}</button>
  {open&&<>
   <p>{t('A hidden listing is not deleted. A missing decision is not a rejection.','লুকানো পণ্য মুছে যায় না। সিদ্ধান্ত না থাকা মানে প্রত্যাখ্যান নয়।')}</p>
   <form onSubmit={e=>{e.preventDefault();search(q.trim());resetSelection()}} className="flex flex-wrap gap-2">
    <input data-publication-query className="min-h-11 min-w-0 max-w-full rounded border p-2" value={q} onChange={e=>setQ(e.target.value)} aria-label={t('Search listing or option SKU','পণ্যের নাম বা অপশনের SKU খুঁজুন')}/>
    <button type="submit" className={button}>{t('Search','খুঁজুন')}</button>
    <select data-publication-state className={button} value={filter} onChange={e=>{choose(e.target.value);resetSelection()}}>{Object.keys(states).map(s=><option key={s} value={s}>{label(s)}</option>)}</select>
   </form>
   {total!==null&&<p data-publication-total={total}>{t('Matching listings: ','মিলেছে: ')}{total.toLocaleString(bn?'bn-BD':'en-BD')}</p>}
   {rows.map(r=><button key={r.id} type="button" className={'block w-full '+button} data-publication-row={r.id} disabled={busy||!!pending} onClick={()=>void exact(r.id)}>{r.name} · {label(r.moderation)}{!r.isActive&&' · '+label('hidden')}</button>)}
   {next&&<button type="button" className={button} onClick={()=>void loadRows(next)}>{t('More matching listings','আরও পণ্য')}</button>}
   {current&&<div data-publication-detail={current.id} className="space-y-2 rounded-lg border p-2">
    <strong>{current.name}</strong><p>{label(current.moderation)} · {current.catalogFlagsAllowPublic?t('Catalog flags allow public listing','তালিকার অবস্থা: প্রকাশযোগ্য'):t('Not publicly listed','প্রকাশ্য তালিকায় নেই')}</p>
    {current.latestStaffReason&&<p>{t('Recorded staff explanation: ','কর্মীর নথিভুক্ত ব্যাখ্যা: ')}{current.latestStaffReason}</p>}
    {!review&&!pending&&<button data-review-listing-visibility className={button} type="button" disabled={busy} onClick={()=>void prepare()}>{current.isActive?t('Review hiding this listing','পণ্য লুকানোর আগে পর্যালোচনা'):t('Review showing this listing','পণ্য দেখানোর আগে পর্যালোচনা')}</button>}
   </div>}
   {review&&!pending&&<div data-confirm-listing-visibility className="space-y-2 rounded-lg border p-3"><strong>{review.current.name}</strong>
    <p>{review.targetActive?(review.catalogFlagsAllowPublicAfter?t('Will be publicly listed.','প্রকাশ্য তালিকায় যাবে।'):t('Will be active but still not publicly approved.','সক্রিয় হবে, প্রকাশের অনুমোদন পাবে না।')):t('Will be hidden from the storefront.','দোকানের প্রকাশ্য তালিকা থেকে লুকানো হবে।')}</p>
    <p>{t('Historical order lines retained: ','সংরক্ষিত পূর্বের অর্ডার লাইন: ')}{review.historicalOrderLines.toLocaleString(bn?'bn-BD':'en-BD')}. {t('No order is cancelled and stock is unchanged.','কোনো অর্ডার বাতিল বা মজুত পরিবর্তন হবে না।')}</p>
    <button data-file-listing-visibility type="button" className={button} disabled={busy} onClick={()=>void finish(false)}>{t('Confirm visibility','দৃশ্যমানতা নিশ্চিত করুন')}</button>
    <button data-cancel-listing-visibility type="button" className={button} disabled={busy} onClick={()=>setReview(null)}>{t('Cancel','বাতিল')}</button></div>}
   {pending&&<button data-read-visibility-original type="button" className={button} disabled={busy} onClick={()=>void finish(true)}>{t('Read original visibility change','দৃশ্যমানতার মূল রেকর্ড দেখুন')}</button>}
   {missing&&pending&&<button type="button" className={button} disabled={busy} onClick={()=>{sessionStorage.removeItem(slot);setPending(null);setMissing(false);setReview(null);select(null);void loadRows()}}>{t('Return to current listings','বর্তমান পণ্যে ফিরুন')}</button>}
   {receipt&&<p role="status" data-visibility-original={receipt.productId}>{t('Original change: ','মূল পরিবর্তন: ')}{receipt.productName} · {receipt.recordedActive?t('Active','সক্রিয়'):label('hidden')} · {new Date(receipt.recordedAt).toLocaleString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p>}
   {error&&<p role="alert">{error}</p>}
  </>}
 </section>
}
