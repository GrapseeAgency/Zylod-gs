'use client'

import React,{useEffect,useRef,useState} from 'react'
import type {RfqSku} from '@/lib/rfq-offer'
import {serviceUnitText} from '@/components/product/use-reviewed-service-item'
import type {SampleSelection} from '@/lib/sample-request-terms'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'

export interface InquiryProductEvidence{
 filedProduct?:RfqSku|null
 filedSelection?:SampleSelection|null
 productEvidence?:'filing_snapshot'|'store_only'|'legacy_live_unverified'|'legacy_unknown'
}
interface Reply{sequence:number|null;replyMessage:string;sentAt:string|null;source:string}
export interface InquiryHistory{
 replyHistory?:Reply[]
 replyHistoryCount?:number
 replyHistoryPage?:number
 replyHistoryHasMore?:boolean
 replyHistoryCoverage?:'recorded_since_filing'|'legacy_prior_history_unknown'
}
export function InquiryProductContext({data,liveName}:{data:InquiryProductEvidence;liveName?:string|null}){
 const {t,language}=useWebLocale(),p=data.filedProduct
 return <div data-testid="inquiry-product-evidence" className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-1 break-words">
   {data.productEvidence==='filing_snapshot'&&p?<>
    <p className="font-semibold">{t('Product recorded when filed')}: {p.productName}</p>
    {p.productSku&&<p className="font-mono break-all">SKU: {p.productSku}</p>}
    <p>{t('Recorded purchasing unit')}: {serviceUnitText(p,language==='bn')}</p>
    {p.variantId?<p>{t('Requested product option')}: {[p.variantName,p.variantValue,p.variantSku].filter(Boolean).join(' · ')||t('Not recorded')}</p>:data.filedSelection==='listing_with_options'?<p>{t('Listing inquiry; no option was chosen.')}</p>:data.filedSelection!=='listing'?<p>{t('Original option selection was not recorded.')}</p>:null}
   </>:data.productEvidence==='store_only'?<p>{t('Store inquiry; no product was linked.')}</p>:data.productEvidence==='legacy_live_unverified'?<p>{t('Current linked listing (original terms not recorded)')}{liveName?': '+liveName:''}</p>:<p>{t('Original product context is not recorded.')}</p>}
 </div>
}

/** Show only persisted submitted replies, including explicit legacy evidence
 * gaps. If a new reply changes the offset page during reading, require a
 * refresh of the latest history rather than skipping/doubling an old reply. */
export function InquiryReplyHistory({queryId,role,initial,initiallyOpen=false}:{queryId:string;role:'buyer'|'supplier';initial:InquiryHistory;initiallyOpen?:boolean}){
 const {t}=useWebLocale()
 const [open,setOpen]=useState(initiallyOpen)
 const [rows,setRows]=useState<Reply[]>(initial.replyHistory??[])
 const [page,setPage]=useState(initial.replyHistoryPage??1)
 const [count,setCount]=useState(initial.replyHistoryCount??0)
 const [hasMore,setHasMore]=useState(!!initial.replyHistoryHasMore)
 const [coverage,setCoverage]=useState(initial.replyHistoryCoverage)
 const [loading,setLoading]=useState(false),[error,setError]=useState('')
 const sequence=useRef(0)
 useEffect(()=>{
  sequence.current++
  setRows(initial.replyHistory??[]);setPage(initial.replyHistoryPage??1);setCount(initial.replyHistoryCount??0);setCoverage(initial.replyHistoryCoverage);setHasMore(!!initial.replyHistoryHasMore);setError('');setLoading(false)
  return()=>{sequence.current++}
 },[queryId,initial.replyHistory,initial.replyHistoryCount,initial.replyHistoryHasMore,initial.replyHistoryCoverage,initial.replyHistoryPage])
 const load=async(next:number)=>{
  const n=++sequence.current;setLoading(true);setError('')
  try{
   const endpoint=role==='buyer'?'/api/queries?'+new URLSearchParams({queryId,replyPage:String(next)}):'/api/supplier/queries/'+encodeURIComponent(queryId)+'?replyPage='+next
   const res=await fetch(endpoint,{credentials:'include',cache:'no-store'}),j=await res.json().catch(()=>null)
   if(n!==sequence.current)return
   const detail=role==='buyer'?j?.data?.queries?.[0]:j?.data
   if(!res.ok||!j?.success||detail?.id!==queryId||!Array.isArray(detail.replyHistory))throw Error(j?.error||'Could not load recorded replies.')
   if(next>1&&detail.replyHistoryCount!==count){setError(t('Reply history changed. Refresh the latest replies before loading older ones.'));return}
   const loaded=detail.replyHistory as Reply[]
   setRows(prev=>next===1?loaded:[...prev,...loaded.filter(r=>!prev.some(p=>p.sequence!==null&&p.sequence===r.sequence))])
   setPage(detail.replyHistoryPage);setCount(detail.replyHistoryCount);setCoverage(detail.replyHistoryCoverage);setHasMore(!!detail.replyHistoryHasMore)
  }catch(e){if(n===sequence.current)setError(e instanceof Error?e.message:'Could not load recorded replies.')}
  finally{if(n===sequence.current)setLoading(false)}
 }
 return <section data-testid="inquiry-reply-history" className="space-y-2 min-w-0">
  <Button variant="outline" className="min-h-11" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{t(open?'Hide recorded replies':'View recorded replies')} ({count})</Button>
  {open&&<div className="rounded-xl border border-border p-3 space-y-3">
   {coverage==='legacy_prior_history_unknown'&&<p className="text-xs text-muted-foreground">{t('Earlier reply history may be missing. Only recorded replies are shown.')}</p>}
   {!rows.length&&<p className="text-sm text-muted-foreground">{t('No recorded replies yet')}</p>}
   {rows.map((r,i)=><article key={r.sequence??'legacy-'+i} data-testid="inquiry-reply-history-row" className="space-y-1 border-b border-border pb-2 last:border-b-0">
    <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
     <strong className="text-foreground">{r.source==='legacy_saved_reply'?t('Saved legacy reply'):t('Recorded reply')+(r.sequence===null?'':' #'+r.sequence)}</strong>
     {r.sentAt?<time dateTime={r.sentAt}>{new Date(r.sentAt).toLocaleString()}</time>:<span>{t('Reply time not recorded')}</span>}
    </div>
    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm">{r.replyMessage}</p>
   </article>)}
   {error&&<div role="alert" className="text-xs text-destructive space-y-1"><p>{error}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>void load(1)}>{t('Refresh latest replies')}</Button></div>}
   {hasMore&&!error&&<Button type="button" variant="outline" className="min-h-11" disabled={loading} onClick={()=>void load(page+1)}>{t(loading?'Loading more…':'Load older replies')}</Button>}
  </div>}
 </section>
}
