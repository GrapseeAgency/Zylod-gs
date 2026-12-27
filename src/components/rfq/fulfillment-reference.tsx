'use client'
import {useWebLocale} from '@/lib/web-locale'

export type ConvertedFulfillment=
 | {evidence:'verified_shipment';orderId:string;orderNumber:string;shipmentId:string;status:string}
 | {evidence:'unknown';orderId:null;orderNumber:null;shipmentId:null;status:null}

/** The converted RFQ remains awarded even when its separate shipment is
 * cancelled. Render only the canonical linked-shipment evidence. */
export function RfqFulfillmentReference({fulfillment}:{fulfillment:ConvertedFulfillment|null|undefined}){
 const {t}=useWebLocale()
 if(!fulfillment)return null
 return <div data-testid="rfq-fulfillment-reference" className="rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1 min-w-0">
   {fulfillment.evidence==='verified_shipment'?<>
    <p className="font-semibold">{t('Linked order')}: <span className="font-mono break-all">{fulfillment.orderNumber}</span></p>
    <p>{t('Shipment status')}: <strong>{t(fulfillment.status)}</strong></p>
   </>:<p>{t('An order link is recorded, but its shipment could not be verified.')}</p>}
 </div>
}
