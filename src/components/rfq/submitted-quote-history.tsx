'use client'

import React,{useState} from 'react'
import {Button} from '@/components/ui/button'
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog'
import {useWebLocale} from '@/lib/web-locale'
import {offerUnitLabel,type RfqOffer} from '@/lib/rfq-offer'
import {BasketSkuDetails,bdt,type BasketOfferLine} from './whole-basket'
type Terms={id:string;rfqId:string;supplierId:string;revision:number;offerMode:string|null;pricePerUnit:number|null;totalPrice:number;deliveryDays:number|null;message:string|null;offer:RfqOffer|null;lines:BasketOfferLine[]|null}
type Entry={revision:number;evidence:'submission'|'preceding_snapshot'|'not_recorded'|'inconsistent';submittedAt:string|null;capturedAt:string|null;terms:Terms|null}
type History={rfqId:string;quoteId:string;supplierId:string;currentRevision:number;currentStatus:string;originRevision:number|null;history:Entry[];nextBeforeRevision:number|null}
function date(value:string|null){return value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString():null}
export function SubmittedQuoteHistory({rfqId,quoteId,highlightRevision}:{rfqId:string;quoteId:string;highlightRevision?:number}){
 const {t}=useWebLocale(),[open,setOpen]=useState(false),[data,setData]=useState<History|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('')
 const load=async(before?:number)=>{
  setLoading(true);setError('')
  try{
   const r=await fetch('/api/rfq/'+encodeURIComponent(rfqId)+'/quotes/'+encodeURIComponent(quoteId)+'/history'+(before!==undefined?'?beforeRevision='+before:''),{credentials:'include',cache:'no-store'}),j=await r.json().catch(()=>null)
   if(!r.ok||!j?.success||!Array.isArray(j.data?.history))throw Error(j?.error||'Submitted quote history unavailable')
   setData(prev=>before!==undefined&&prev?{...j.data,history:[...prev.history,...j.data.history.filter((h:Entry)=>!prev.history.some(x=>x.revision===h.revision))]}:j.data)
  }catch(e){setError(e instanceof Error?e.message:'Submitted quote history unavailable')}finally{setLoading(false)}
 }
 return <>
  <Button variant="ghost" className="min-h-11 text-xs px-2" onClick={()=>{setOpen(true);setData(null);void load()}}>{t('View submitted quote history')}</Button>
  <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto rounded-xl">
   <DialogHeader><DialogTitle>{t('Submitted quote history')}</DialogTitle><DialogDescription>{t('These are recorded supplier sheets, separate from buyer revision requests. Only the current valid revision can be accepted.')}</DialogDescription></DialogHeader>
   {loading&&<p role="status" className="text-sm text-muted-foreground">{t('Loading…')}</p>}
   {error&&<div role="alert" className="text-sm text-destructive space-y-2"><p>{error}</p><Button variant="outline" className="min-h-11" onClick={()=>void load()}>{t('Retry')}</Button></div>}
   {data&&<section className="space-y-3">
    <p className="text-xs text-muted-foreground">{t('Current quote revision')}: {data.currentRevision} · {t(data.currentStatus)}</p>
    {data.originRevision===null&&<p className="text-xs text-muted-foreground">{t('Original submitted revision not recorded')}</p>}
    {highlightRevision!==undefined&&!data.history.some(h=>h.revision===highlightRevision)&&<p className="text-xs text-muted-foreground">{t('Notification or archived revision not present in loaded history.')}{data.nextBeforeRevision!=null?' '+t('Load older submitted sheets'):''}</p>}
    {data.history.map(h=><article className={`rounded-xl border p-3 space-y-2 min-w-0 ${h.revision===highlightRevision?'border-primary ring-1 ring-primary':''}`} key={h.revision} data-testid="submitted-quote-revision">
     <h3 className="font-semibold text-sm">{t('revision')} {h.revision}</h3>
     {h.revision===highlightRevision&&<p className="text-xs font-semibold text-primary">{t('Referenced revision')}</p>}
     {h.evidence==='submission'?<p className="text-xs text-muted-foreground">{t('Recorded submission')}{date(h.submittedAt)?': '+date(h.submittedAt):''}</p>:h.evidence==='preceding_snapshot'?<p className="text-xs text-muted-foreground">{t('Prior sheet captured during a later revision; original submission time unknown.')}{date(h.capturedAt)?' '+t('Captured')+': '+date(h.capturedAt):''}</p>:<p className="text-sm text-muted-foreground">{t(h.evidence==='inconsistent'?'Conflicting historical evidence; terms not shown.':'No verified submission evidence remains.')}</p>}
     {h.terms&&(h.evidence==='submission'||h.evidence==='preceding_snapshot')&&<>
      {h.terms.lines?.length?h.terms.lines.map(l=><div key={l.requestItemId} className="rounded-lg bg-muted/40 p-2 space-y-1"><BasketSkuDetails sku={l}/><p className="text-xs">{l.quantity} {offerUnitLabel(l)} × {bdt(l.pricePerUnit)} / {offerUnitLabel(l)}</p><p className="font-semibold text-sm">{t('Line subtotal')}: {bdt(l.totalPrice)}</p></div>):h.terms.offer?<div className="rounded-lg bg-muted/40 p-2 space-y-1"><BasketSkuDetails sku={h.terms.offer}/><p className="text-xs">{h.terms.offer.quantity} {offerUnitLabel(h.terms.offer)} × {bdt(h.terms.offer.pricePerUnit)} / {offerUnitLabel(h.terms.offer)}</p></div>:<p className="text-xs text-muted-foreground">{t('Recorded inquiry or legacy scalar quote; no proven orderable SKU.')}{h.terms.pricePerUnit!=null?' '+t('Quoted unit price')+': '+bdt(h.terms.pricePerUnit):''}</p>}
      {(h.terms.lines?.length||h.terms.offer)&&<p className="text-sm font-bold text-primary">{t('Goods subtotal (excludes delivery)')}: {bdt(h.terms.totalPrice)}</p>}
      {h.terms.message&&<p className="text-xs break-words whitespace-pre-wrap">{h.terms.message}</p>}
      {h.terms.deliveryDays!=null&&<p className="text-xs text-muted-foreground">{t('Supplier quoted lead time (not tracking)')}: {h.terms.deliveryDays} {t('days')}</p>}
     </>}
    </article>)}
    {data.nextBeforeRevision!=null&&<Button variant="outline" className="min-h-11 w-full" disabled={loading} onClick={()=>void load(data.nextBeforeRevision!)}>{t('Load older submitted sheets')}</Button>}
   </section>}
  </DialogContent></Dialog>
 </>
}
