'use client'

import {useWebLocale} from '@/lib/web-locale'

export type StatementProcurementReference =
  | {evidence:'verified_at_conversion';rfqId:string;quoteId:string;quoteRevision:number;convertedAt:string}
  | {evidence:'request_link_only';rfqId:string;quoteId:null;quoteRevision:null;convertedAt:null}

/** Minimal printable document reference. Never display competing offers,
 * private notes or inferred historical terms on a commercial statement. */
export function StatementProcurement({reference}:{reference:StatementProcurementReference|null|undefined}) {
  const {t,language}=useWebLocale()
  if(!reference?.rfqId)return null
  const verified=reference.evidence==='verified_at_conversion'
  return <section lang={language} className="break-inside-avoid min-w-0 rounded-xl border border-border p-3 space-y-2 text-xs text-foreground print:border-slate-300 print:text-black" data-testid="statement-procurement-reference">
    <h3 className="font-bold text-sm">{t('Negotiated order reference')}</h3>
    <dl className="grid gap-2">
      <div><dt className="text-muted-foreground print:text-slate-700">{t('RFQ reference')}</dt><dd className="font-mono break-all">{reference.rfqId}</dd></div>
      {verified&&<>
        <div><dt className="text-muted-foreground print:text-slate-700">{t('Accepted quote reference')}</dt><dd className="font-mono break-all">{reference.quoteId}</dd></div>
        <div><dt className="text-muted-foreground print:text-slate-700">{t('Accepted revision')}</dt><dd className="font-semibold">{reference.quoteRevision}</dd></div>
        {reference.convertedAt&&<div><dt className="text-muted-foreground print:text-slate-700">{t('Conversion recorded at (UTC)')}</dt><dd className="break-all"><time dateTime={reference.convertedAt}>{reference.convertedAt}</time></dd></div>}
      </>}
    </dl>
    <p>{verified?t('Reference to the recorded negotiated award; not evidence of payment, dispatch or tax issuance.'):t('Linked request only. The accepted quote and revision could not be independently verified.')}</p>
  </section>
}

/** Print only the commercial document, not the surrounding marketplace
 * navigation, account overlays or locale notices. The screen is unaffected. */
export function StatementPrintLayout(){
  return <style>{`
    @media print {
      body:has([data-commercial-statement-print]) > :not(:has([data-commercial-statement-print])):not([data-commercial-statement-print]),
      body:has([data-commercial-statement-print]) :has([data-commercial-statement-print]) > :not(:has([data-commercial-statement-print])):not([data-commercial-statement-print]) {
        display: none !important;
      }
      body:has([data-commercial-statement-print]) :has([data-commercial-statement-print]) {
        min-height: 0 !important; height: auto !important; overflow: visible !important;
        padding: 0 !important; margin: 0 !important; max-width: none !important;
      }
      [data-commercial-statement-print] {
        width: 100% !important; max-width: none !important; box-shadow: none !important;
        border: 0 !important; background: white !important; color: #111 !important;
      }
      [data-commercial-statement-print] * {
        color: #111 !important; background: transparent !important; border-color: #ddd !important;
      }
    }
  `}</style>
}
