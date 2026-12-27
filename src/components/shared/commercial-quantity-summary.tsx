import type {orderPurchaseQuantitySummary} from '@/lib/order-purchase-quantity-summary'
import {recordedPurchaseBasisLabel} from '@/lib/recorded-purchase-basis'

export type CommercialQuantitySummary=ReturnType<typeof orderPurchaseQuantitySummary>

/** Never add kg, pieces and packs together, or hydrate historical units from
 * current listings. Render exact recorded groups and unknown line counts. */
export function CommercialQuantities({summary}:{summary:CommercialQuantitySummary|undefined}){
 if(!summary)return <span>Recorded quantities unavailable</span>
 return <div className="space-y-1 break-words">
  {summary.groups.map(g=><div key={JSON.stringify([g.unit,g.baseUnit,g.bundleSize])}>{g.quantity} {recordedPurchaseBasisLabel(g)}</div>)}
  {summary.unaggregatedLineCount>0&&<div className="text-xs text-muted-foreground">{summary.unaggregatedLineCount} purchase line{summary.unaggregatedLineCount===1?'':'s'} without comparable recorded quantities</div>}
  {summary.lineCount===0&&<div>No paid purchase lines</div>}
 </div>
}
