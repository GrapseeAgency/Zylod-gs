'use client'

import React,{useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {PageLoader} from '@/components/ui/page-loader'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {formatSettlementBdt} from '@/lib/settlement-display'

interface QuoteArchiveRow{
 quoteId:string;rfqId:string;requestTitle:string;requestStatus:string
 submissionWindow:string|null;revision:number;quoteStatus:string;decisionReason:'accepted'|'declined'|'not_selected'|null
 revisionRequested:boolean;offerMode:string|null
 pricePerUnit:number|null;totalPrice:number|null;deliveryDays:number|null
 firstSubmittedAt:string
}

const outcomes=['all','pending','accepted','rejected','declined','not_selected'] as const

/** A seller's own submitted offers, separate from requests open for quotes.
 * The cursor belongs to the exact selected search and outcome filter. */
export function SupplierQuoteArchive(){
 const {navigate,pageParams}=useNavigationStore(),{t}=useWebLocale()
 const accountId=useAuthStore(s=>s.user?.id)
 const [query,setQuery]=useState(pageParams?.archiveQ??''),[appliedQuery,setAppliedQuery]=useState(pageParams?.archiveQ??'')
 const [outcome,setOutcome]=useState<string>(outcomes.includes(pageParams?.archiveOutcome as typeof outcomes[number])?(pageParams?.archiveOutcome??'all'):'all')
 const [rows,setRows]=useState<QuoteArchiveRow[]>([]),[nextCursor,setNextCursor]=useState<string|null>(null)
 const [total,setTotal]=useState<number|null>(null),[loading,setLoading]=useState(true),[more,setMore]=useState(false)
 const [error,setError]=useState(''),[moreError,setMoreError]=useState('')
 const seq=useRef(0)
 const load=useCallback(async (cursor?:string|null)=>{
  const n=++seq.current,append=!!cursor
  if(append){setMore(true);setMoreError('')}else{setLoading(true);setError('');setMoreError('')}
  const p=new URLSearchParams({outcome,limit:'30'})
  if(appliedQuery)p.set('q',appliedQuery)
  if(cursor)p.set('cursor',cursor)
  try{
   const res=await fetch('/api/supplier/quotes?'+p.toString(),{credentials:'include',cache:'no-store'})
   const j=await res.json().catch(()=>null)
   if(n!==seq.current)return
   if(!res.ok||!j?.success||!Array.isArray(j.data))throw Error(j?.error||'Could not load your submitted quotes.')
   const current=j.data as QuoteArchiveRow[]
   setRows(prev=>append?[...prev,...current.filter(r=>!prev.some(x=>x.quoteId===r.quoteId))]:current)
   setTotal(typeof j.pagination?.total==='number'?j.pagination.total:null)
   setNextCursor(j.pagination?.hasMore&&typeof j.pagination?.nextCursor==='string'?j.pagination.nextCursor:null)
  }catch(e){
   if(n!==seq.current)return
   const msg=e instanceof Error?e.message:'Could not load your submitted quotes.'
   if(append)setMoreError(msg)
   else{setRows([]);setNextCursor(null);setError(msg)}
  }finally{if(n===seq.current){setLoading(false);setMore(false)}}
 },[accountId,outcome,appliedQuery])
 useEffect(()=>{setRows([]);setNextCursor(null);setTotal(null);void load();return()=>{seq.current++}},[load])
 const statusLabel=(r:QuoteArchiveRow)=>r.decisionReason==='not_selected'?t('Not selected'):r.decisionReason==='declined'?t('Declined'):t(r.quoteStatus)
 return <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-4">
  <header className="flex flex-wrap items-start justify-between gap-3">
   <div><h1 className="text-xl sm:text-2xl font-bold">{t('My submitted quotes')}</h1><p className="text-sm text-muted-foreground">{t('Your own submitted sheets and recorded decisions. Live sourcing opportunities are in the RFQ inbox.')}</p></div>
   <Button variant="outline" className="min-h-11" onClick={()=>navigate('customer-rfq-inbox',{})}>{t('View all RFQ opportunities')}</Button>
  </header>
  <form className="rounded-xl border bg-card p-3 space-y-3" onSubmit={e=>{e.preventDefault();setAppliedQuery(query.trim())}}>
   <div className="flex flex-col sm:flex-row sm:items-end gap-2">
    <label className="flex-1 min-w-0 text-xs font-semibold">{t('Search submitted quotes')}<input value={query} onChange={e=>setQuery(e.target.value)} placeholder={t('Request title, RFQ ID or quote ID')} className="mt-1 w-full min-h-11 rounded-lg border bg-background px-3 text-sm"/></label>
    <Button className="min-h-11" type="submit">{t('Search')}</Button>
    {(query||appliedQuery)&&<Button variant="outline" type="button" className="min-h-11" onClick={()=>{setQuery('');setAppliedQuery('')}}>{t('Clear search')}</Button>}
   </div>
   <div className="flex flex-wrap items-center gap-2">
    <label htmlFor="supplier-quote-outcome" className="text-xs font-semibold">{t('Quote outcome')}</label>
    <select id="supplier-quote-outcome" value={outcome} onChange={e=>setOutcome(e.target.value)} className="min-h-11 rounded-lg border bg-background px-3 text-sm">
     {outcomes.map(x=><option key={x} value={x}>{t(x==='not_selected'?'Not selected':x==='declined'?'Declined':x)}</option>)}
    </select>
    <Button variant="outline" type="button" className="min-h-11 ml-auto" onClick={()=>void load()}>{t('Refresh')}</Button>
   </div>
   {!loading&&total!==null&&<p className="text-xs text-muted-foreground" role="status">{t('Loaded quotes')}: {rows.length} / {total}</p>}
  </form>
  {loading?<PageLoader label={t('Loading submitted quotes…')}/>:error?<div className="border rounded-xl p-4 space-y-2" role="alert"><p className="text-destructive text-sm break-words">{error}</p><Button onClick={()=>void load()} variant="outline">{t('Retry')}</Button></div>:!rows.length?<div className="border rounded-xl bg-card p-6 text-center"><h2 className="font-bold">{t('No matching submitted quotes')}</h2><p className="text-sm text-muted-foreground">{t('Try another request title, reference or outcome.')}</p></div>:<div className="space-y-3">
   {rows.map(r=><article key={r.quoteId} data-testid="supplier-submitted-quote" data-quote-id={r.quoteId} className="rounded-xl border border-border bg-card p-4 space-y-3 min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-2">
     <div className="min-w-0 flex-1"><h2 className="font-bold text-sm break-words">{r.requestTitle}</h2><p className="text-xs text-muted-foreground">{t('RFQ status')}: {t(r.requestStatus)}</p></div>
     <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold">{statusLabel(r)}</span>
    </div>
    <dl className="grid gap-2 text-xs sm:grid-cols-2">
     <div><dt className="text-muted-foreground">{t('RFQ reference')}</dt><dd className="font-mono break-all">{r.rfqId}</dd></div>
     <div><dt className="text-muted-foreground">{t('Quote reference')}</dt><dd className="font-mono break-all">{r.quoteId}</dd></div>
     <div><dt className="text-muted-foreground">{t('Latest submitted revision')}</dt><dd className="font-semibold">{r.revision}</dd></div>
     <div><dt className="text-muted-foreground">{t('First submitted')}</dt><dd>{new Date(r.firstSubmittedAt).toLocaleDateString()}</dd></div>
     {r.offerMode==='basket'?<div><dt className="text-muted-foreground">{t('Recorded basket offer total (BDT)')}</dt><dd className="font-bold">{r.totalPrice===null?'—':formatSettlementBdt(r.totalPrice)}</dd></div>:r.pricePerUnit!==null&&<div><dt className="text-muted-foreground">{t('Recorded offer unit price (BDT)')}</dt><dd className="font-bold">{formatSettlementBdt(r.pricePerUnit)}</dd></div>}
     {r.deliveryDays!==null&&<div><dt className="text-muted-foreground">{t('Offered delivery days')}</dt><dd>{r.deliveryDays}</dd></div>}
    </dl>
    {r.quoteStatus!=='pending'&&!r.decisionReason&&<p className="text-xs text-muted-foreground">{t('Decision reason not recorded')}</p>}
    {r.revisionRequested&&<p className="text-xs font-semibold text-primary">{t('Buyer revision requested')}</p>}
    <Button variant="outline" className="min-h-11" onClick={()=>navigate('customer-rfq-inbox',{rfqId:r.rfqId,quoteId:r.quoteId,quoteRevision:String(r.revision),source:'archive',archiveQ:appliedQuery,archiveOutcome:outcome})}>{t('View this RFQ quote')}</Button>
   </article>)}
  </div>}
  {!loading&&nextCursor&&<div className="text-center space-y-2">
   {moreError&&<p role="alert" className="text-xs text-destructive break-words">{moreError}</p>}
   <Button variant="outline" className="min-h-11" disabled={more} onClick={()=>void load(nextCursor)}>{t(more?'Loading more…':'Load more quotes')}</Button>
  </div>}
 </div>
}
