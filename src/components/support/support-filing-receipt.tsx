'use client'
import React from 'react'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
import {CheckCircle2} from 'lucide-react'

export type SupportTicketRow={id:string;subject?:string;status:string;category:string;priority:string;createdAt:string;relatedOrderId?:string|null;relatedShipmentId?:string|null;relatedOrderNumber?:string|null}
export type SupportFilingReceipt={id:string;category:string;priority:string;status:string;createdAt:string;relatedOrderId?:string|null;relatedShipmentId?:string|null;relatedOrderNumber?:string|null}
export type SupportFilingOutcome={data:SupportTicketRow;filingReceipt?:SupportFilingReceipt|null;replayed:boolean}

export function SupportFilingReceiptPanel({outcome,onView,onNew}:{outcome:SupportFilingOutcome;onView:()=>void;onNew:()=>void}){
  const {t,language}=useWebLocale()
  const {data,filingReceipt,replayed}=outcome
  const historical=filingReceipt?.id===data.id?filingReceipt:null
  const date=(iso:string)=>Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{dateStyle:'medium',timeStyle:'short'}).format(new Date(iso)):t('Date not recorded')
  return <section role="status" className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-4 break-words">
    <div className="flex items-start gap-3"><CheckCircle2 aria-hidden="true" className="w-6 h-6 mt-1 shrink-0 text-emerald-600"/><div className="min-w-0">
      <h1 className="text-lg font-bold">{t(replayed?'Existing ticket retrieved':'Support ticket recorded')}</h1>
      <p className="text-sm text-muted-foreground">{t(replayed?'This is the previously recorded ticket, not a new filing.':'Your support ticket was recorded. Its current status may change as support reviews it.')}</p>
    </div></div>
    {data.subject&&<p className="font-semibold">{data.subject}</p>}
    <p className="text-sm text-muted-foreground">{t('Ticket reference')}: <span className="font-mono break-all text-foreground">{data.id}</span></p>
    <div className="rounded-xl bg-muted/50 border border-border p-3"><p className="text-sm font-semibold">{t('Current ticket status')}</p><p className="text-sm capitalize">{t(data.status)}</p></div>
    {historical&&<div className="rounded-xl border border-border p-3 space-y-1 text-sm">
      <p className="font-semibold">{t('Original filing acknowledgment')}</p>
      <p>{t('Status at filing')}: <span className="capitalize">{t(historical.status)}</span></p>
      <p>{t('Recorded at')}: {date(historical.createdAt)}</p>
      {historical.relatedOrderNumber&&<p>{t('Recorded order number')}: {historical.relatedOrderNumber}</p>}
      {historical.relatedOrderId&&<p className="break-all">{t('Related order reference')}: {historical.relatedOrderId}</p>}
      {historical.relatedShipmentId&&<p className="break-all">{t('Related shipment reference')}: {historical.relatedShipmentId}</p>}
    </div>}
    <div className="grid sm:grid-cols-2 gap-2">
      <Button onClick={onView} className="min-h-11 rounded-xl whitespace-normal font-semibold">{t('View ticket')}</Button>
      <Button variant="outline" onClick={onNew} className="min-h-11 rounded-xl whitespace-normal font-semibold">{t('Open another ticket')}</Button>
    </div>
  </section>
}
