'use client'

import React,{useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {Label} from '@/components/ui/label'
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog'
import {useWebLocale} from '@/lib/web-locale'
import {offerUnitLabel} from '@/lib/rfq-offer'
import {basketPrice,bdt,type BasketOfferLine} from './whole-basket'

export type RevisionTarget={
 requestItemId:string;productId:string;variantId:string|null;productName:string;variantName:string|null;variantValue:string|null;
 unit:string;baseUnit:string;bundleSize:number|null;quantity:number;quotedPricePerUnit:number;targetPricePerUnit:number
}
export type RevisionRequest={
 id:string;quoteRevision:number;status:string;note?:string|null;targets?:RevisionTarget[]|null;termsUnavailable?:boolean;
 responseNote?:string|null;responseRevision?:number|null;createdAt?:string;resolvedAt?:string|null
}
type RevisionQuote={id:string;revision:number;status:string;lines?:BasketOfferLine[]|null;revisionRequest?:RevisionRequest|null}
const endpoint=(rfqId:string,quoteId:string)=>'/api/rfq/'+encodeURIComponent(rfqId)+'/quotes/'+encodeURIComponent(quoteId)+'/revision-request'
export function RevisionSummary({request}:{request:RevisionRequest}){
 const {t}=useWebLocale()
 return <section className="rounded-lg border bg-muted/30 p-3 space-y-2 min-w-0" data-testid="rfq-private-revision">
  <div className="flex flex-wrap gap-2 items-center justify-between"><h4 className="font-semibold text-sm">{t('Private revision request')} · {t('revision')} {request.quoteRevision}</h4><span className="rounded-full border px-2 py-1 text-xs font-medium">{t(request.status)}</span></div>
  {request.note&&<p className="text-xs whitespace-pre-wrap break-words">{request.note}</p>}
  {request.termsUnavailable?<p className="text-xs text-destructive">{t('Stored revision targets unavailable')}</p>:request.targets?.map(line=><div key={line.requestItemId} className="border-b pb-2 text-xs space-y-1"><p className="font-semibold break-words">{line.productName}{line.variantId?' · '+line.variantName+': '+line.variantValue:''}</p><p>{line.quantity} {offerUnitLabel(line)} · {t('Quoted unit price')}: {bdt(line.quotedPricePerUnit)}</p><p>{t('Requested target per unit')}: <span className="font-semibold text-primary">{bdt(line.targetPricePerUnit)}</span></p></div>)}
  {request.responseNote&&<p className="text-xs whitespace-pre-wrap break-words">{t('Supplier response')}: {request.responseNote}</p>}
  {request.responseRevision!=null&&<p className="text-xs">{t('Revised sheet')}: {request.responseRevision}</p>}
  {request.status==='pending'&&<p className="text-xs text-muted-foreground">{t('This is a non-binding request. The current quote remains unchanged until the supplier publishes a new complete sheet or the buyer awards it.')}</p>}
  {request.status==='declined'&&<p className="text-xs text-muted-foreground">{t('The original quote remains unchanged.')}</p>}
 </section>
}
function RevisionHistory({rfqId,quoteId}:{rfqId:string;quoteId:string}){
 const {t}=useWebLocale(),[open,setOpen]=useState(false),[rows,setRows]=useState<RevisionRequest[]>([]),[next,setNext]=useState<number|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 const load=async(cursor?:number)=>{
  setLoading(true);setError('')
  try{const r=await fetch(endpoint(rfqId,quoteId)+(cursor?'?beforeRevision='+cursor:''),{credentials:'include',cache:'no-store'}),j=await r.json().catch(()=>null)
   if(!r.ok||!j?.success||!Array.isArray(j.data?.history))throw Error(j?.error||'Revision history unavailable')
   setRows(prev=>cursor?[...prev,...j.data.history.filter((x:RevisionRequest)=>!prev.some(y=>y.id===x.id))]:j.data.history)
   setNext(j.data.nextBeforeRevision??null)
  }catch(e){setError(e instanceof Error?e.message:'Revision history unavailable')}
  finally{setLoading(false)}
 }
 return <div className="space-y-2">
  <Button type="button" variant="ghost" className="min-h-11 px-2 text-xs" onClick={()=>{setOpen(x=>!x);if(!open)void load()}} aria-expanded={open}>{t(open?'Hide revision history':'View private revision history')}</Button>
  {open&&<div className="space-y-2">
   {loading&&<p role="status" className="text-xs text-muted-foreground">{t('Loading…')}</p>}
   {error&&<div role="alert" className="text-xs text-destructive space-y-2"><p>{error}</p><Button variant="outline" type="button" className="min-h-11" onClick={()=>void load()}>{t('Retry')}</Button></div>}
   {!loading&&!error&&!rows.length&&<p className="text-xs text-muted-foreground">{t('No revision requests yet')}</p>}
   {rows.map(r=><RevisionSummary key={r.id} request={r}/>)}
   {next!=null&&<Button type="button" variant="outline" onClick={()=>void load(next)} disabled={loading} className="min-h-11 w-full">{t('Load older requests')}</Button>}
  </div>}
 </div>
}

export function BuyerRevisionRequest({rfqId,quote,canRequest,onRefresh}:{rfqId:string;quote:RevisionQuote;canRequest:boolean;onRefresh:()=>void|Promise<void>}){
 const {t}=useWebLocale(),[open,setOpen]=useState(false),[note,setNote]=useState(''),[prices,setPrices]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const lines=quote.lines??[],current=quote.revisionRequest?.quoteRevision===quote.revision
 const available=canRequest&&quote.status==='pending'&&!current&&lines.length>=2
 const targets=lines.filter(l=>prices[l.requestItemId]?.trim()).map(l=>({requestItemId:l.requestItemId,targetPricePerUnit:basketPrice(prices[l.requestItemId])}))
 const valid=targets.every(t=>t.targetPricePerUnit!==null)&&(!!note.trim()||targets.length>0)
 const submit=async()=>{
  if(!available||busy||!valid)return
  setBusy(true);setError('')
  try{
   const r=await fetch(endpoint(rfqId,quote.id),{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedRevision:quote.revision,...(note.trim()?{note:note.trim()}:{}),...(targets.length?{targets}:{})})})
   const j=await r.json().catch(()=>null)
   if(!r.ok||!j?.success||!j.data?.id)throw Error(j?.error||'Unable to request a revision')
   setOpen(false);setNote('');setPrices({});await onRefresh()
  }catch(e){setError(e instanceof Error?e.message:'Unable to request a revision')}
  finally{setBusy(false)}
 }
 return <div className="space-y-2">
  {quote.revisionRequest&&<RevisionSummary request={quote.revisionRequest}/>}
  {available&&<Button type="button" variant="outline" className="w-full min-h-11 text-xs" onClick={()=>{setNote('');setPrices({});setError('');setOpen(true)}}>{t('Ask this supplier to revise')}</Button>}
  {quote.revisionRequest&&<RevisionHistory rfqId={rfqId} quoteId={quote.id}/>}
  <Dialog open={open} onOpenChange={v=>{if(!busy)setOpen(v)}}>
   <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto rounded-xl">
    <DialogHeader><DialogTitle>{t('Request a private quote revision')}</DialogTitle><DialogDescription>{t('Only this supplier will receive your note and optional BDT targets. This does not accept the quote or change the supplier’s offered prices.')}</DialogDescription></DialogHeader>
    <div className="space-y-3"><p className="text-sm font-semibold">{t('Reviewed quote revision')}: {quote.revision}</p>
     <Label htmlFor={'revision-note-'+quote.id}>{t('Note to this supplier (optional)')}</Label><Textarea id={'revision-note-'+quote.id} value={note} onChange={e=>setNote(e.target.value)} maxLength={2000} disabled={busy}/>
     {lines.map((l,i)=><fieldset className="rounded-lg border p-3 space-y-2 min-w-0" key={l.requestItemId}><legend className="text-xs px-1">{t('Requested line')} {i+1}</legend><p className="text-sm font-semibold break-words">{l.productName}{l.variantId?' · '+l.variantName+': '+l.variantValue:''}</p><p className="text-xs text-muted-foreground">{l.quantity} {offerUnitLabel(l)} · {t('Quoted unit price')}: {bdt(l.pricePerUnit)}</p>
      <Label htmlFor={'revision-target-'+quote.id+'-'+i}>{t('Optional target price per unit')} ({offerUnitLabel(l)}) · BDT</Label><Input id={'revision-target-'+quote.id+'-'+i} value={prices[l.requestItemId]??''} inputMode="decimal" className="min-h-11" onChange={e=>setPrices(p=>({...p,[l.requestItemId]:e.target.value}))} disabled={busy}/>
      {!!prices[l.requestItemId]?.trim()&&basketPrice(prices[l.requestItemId])===null&&<p className="text-xs text-destructive">{t('Enter a positive BDT amount with at most two decimal places.')}</p>}
     </fieldset>)}
     {error&&<p role="alert" className="text-xs text-destructive break-words">{error}</p>}
    </div>
    <DialogFooter><Button variant="outline" className="min-h-11" onClick={()=>setOpen(false)} disabled={busy}>{t('Cancel')}</Button><Button className="min-h-11" disabled={!valid||busy||!available} onClick={()=>void submit()}>{t(busy?'Submitting…':'Send revision request')}</Button></DialogFooter>
   </DialogContent>
  </Dialog>
 </div>
}

export function SellerRevisionRequest({rfqId,quote,onRefresh}:{rfqId:string;quote:RevisionQuote;onRefresh:()=>void|Promise<void>}){
 const {t}=useWebLocale(),[open,setOpen]=useState(false),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const request=quote.revisionRequest
 if(!request)return null
 const pending=request.status==='pending'&&request.quoteRevision===quote.revision&&quote.status==='pending'
 const decline=async()=>{
  if(!pending||busy)return
  setBusy(true);setError('')
  try{
   const r=await fetch(endpoint(rfqId,quote.id),{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'decline',expectedRevision:quote.revision,...(note.trim()?{note:note.trim()}:{} )})}),j=await r.json().catch(()=>null)
   if(!r.ok||!j?.success||!j.data?.id)throw Error(j?.error||'Unable to decline revision')
   setOpen(false);setNote('');await onRefresh()
  }catch(e){setError(e instanceof Error?e.message:'Unable to decline revision')}
  finally{setBusy(false)}
 }
 return <section className="space-y-2"><RevisionSummary request={request}/>
  {pending&&<><p className="text-xs text-muted-foreground">{t('To respond with different prices, use Update quote and submit your own complete new sheet. Buyer targets are not substituted for your prices.')}</p><Button type="button" variant="outline" className="min-h-11 w-full" onClick={()=>{setOpen(true);setError('');setNote('')}}>{t('Decline revision request')}</Button></>}
  <RevisionHistory rfqId={rfqId} quoteId={quote.id}/>
  <Dialog open={open} onOpenChange={v=>{if(!busy)setOpen(v)}}><DialogContent className="max-w-sm rounded-xl">
   <DialogHeader><DialogTitle>{t('Decline revision request')}</DialogTitle><DialogDescription>{t('This declines the request to revise only. Your existing quote remains unchanged.')}</DialogDescription></DialogHeader>
   <Label htmlFor={'decline-note-'+quote.id}>{t('Response note (optional)')}</Label><Textarea id={'decline-note-'+quote.id} value={note} maxLength={2000} onChange={e=>setNote(e.target.value)} disabled={busy}/>
   {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
   <DialogFooter><Button variant="outline" className="min-h-11" onClick={()=>setOpen(false)} disabled={busy}>{t('Cancel')}</Button><Button className="min-h-11" disabled={busy||!pending} onClick={()=>void decline()}>{t(busy?'Submitting…':'Confirm decline request')}</Button></DialogFooter>
  </DialogContent></Dialog>
 </section>
}
