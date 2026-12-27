'use client'

import React from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {offerUnitLabel,type RfqOffer} from '@/lib/rfq-offer'
import {BasketSkuDetails,bdt} from './whole-basket'
export type NegotiatedOrderSource={
 evidence:'verified_at_conversion'|'request_link_only';
 request:{id:string;title:string;description:string;mode:string|null};
 quote:{id:string;revision:number;supplierId:string;totalPrice:number;deliveryDays:number|null;message:string|null}|null;
 convertedAt?:string;
 lines:{orderItemId:string;requestItemId:string|null;requested:{productName:string;specifications:string|null;quantity:number;unit:string;baseUnit:string|null;bundleSize:number|null}|null;offer:RfqOffer}[]
}
export function agreedOrderOffer(source:NegotiatedOrderSource|null|undefined,itemId:string):RfqOffer|null{
 return source?.evidence==='verified_at_conversion'&&source.quote&&Array.isArray(source.lines)?source.lines.find(l=>l.orderItemId===itemId)?.offer??null:null
}
export function OrderProcurementDetails({source}:{source:NegotiatedOrderSource|null|undefined}){
 const {t}=useWebLocale()
 if(!source?.request)return null
 const verified=source.evidence==='verified_at_conversion'&&!!source.quote&&Array.isArray(source.lines)&&source.lines.length>0
 return <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3 min-w-0" data-testid="order-procurement-source">
  <h2 className="text-base font-bold">{t('Negotiated order reference')}</h2>
  <div className="space-y-1"><p className="text-sm font-semibold break-words">{source.request.title}</p><p className="text-xs text-muted-foreground break-all">{t('RFQ reference')}: {source.request.id}</p>
    {source.request.description&&<p className="text-sm text-muted-foreground break-words whitespace-pre-wrap">{source.request.description}</p>}
  </div>
  {!verified?<p role="status" className="text-sm rounded-lg bg-muted p-3">{t('Linked request recorded; historical negotiated line terms could not be independently verified. The stored order remains authoritative.')}</p>:<>
   <div className="flex flex-wrap items-baseline justify-between gap-2 border-t pt-3"><p className="text-sm font-semibold">{t('Accepted quote revision')}: {source.quote!.revision}</p>
    <p className="text-xs text-muted-foreground">{t('Verified at conversion')}</p></div>
   {source.lines.map((line,i)=><article key={line.orderItemId} className="rounded-xl border bg-muted/30 p-3 space-y-2 min-w-0">
     <p className="text-xs font-semibold text-muted-foreground">{t('Agreed order line')} {i+1}</p>
     {line.requested&&<div className="text-xs space-y-1"><p className="font-semibold break-words">{t('Requested item')}: {line.requested.productName}</p>{line.requested.specifications&&<p className="text-muted-foreground break-words whitespace-pre-wrap">{line.requested.specifications}</p>}</div>}
     <BasketSkuDetails sku={line.offer}/>
     <p className="text-sm">{line.offer.quantity.toLocaleString()} {offerUnitLabel(line.offer)} × {bdt(line.offer.pricePerUnit)} / {offerUnitLabel(line.offer)}</p>
     <p className="font-bold text-primary text-sm">{t('Line subtotal')}: {bdt(line.offer.totalPrice)}</p>
   </article>)}
   <div className="flex items-baseline justify-between gap-3 border-t pt-3"><span className="font-medium text-sm">{t('Negotiated goods subtotal')}</span><span className="font-bold text-primary">{bdt(source.quote!.totalPrice)}</span></div>
   {source.quote!.message&&<p className="text-xs whitespace-pre-wrap break-words">{t('Accepted supplier message')}: {source.quote!.message}</p>}
   {source.quote!.deliveryDays!=null&&<p className="text-xs text-muted-foreground">{t('Supplier quoted lead time (not tracking)')}: {source.quote!.deliveryDays} {t('days')}</p>}
   <p className="text-xs text-muted-foreground">{t('These are the agreed goods terms recorded at conversion, not today’s catalog price, shipping payment or settlement status.')}</p>
  </>}
 </section>
}
