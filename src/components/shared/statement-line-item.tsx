import type {OrderPickingIdentity} from '@/lib/order-picking-identity'
import {recordedPurchaseBasisLabel,type RecordedPurchaseBasis} from '@/lib/recorded-purchase-basis'
import {formatSettlementBdt} from '@/lib/settlement-display'

export interface StatementLine {
  id:string; productName?:string; name?:string; quantity:number; unitPrice:number
  originalItem?:OrderPickingIdentity|null; originalBasis?:RecordedPurchaseBasis|null
}

/** Common to the printable statement, order receipt and the archive preview.
 * Keep order-time SKU evidence separate from today's catalog fallback. */
export function StatementLineItem({line}:{line:StatementLine}){
  const item=line.originalItem, basis=recordedPurchaseBasisLabel(line.originalBasis)
  return <div className="min-w-0 space-y-0.5 break-words [overflow-wrap:anywhere]" data-statement-line={line.id}>
    <p className="font-semibold">{item?.productName||line.productName||line.name||'Order line'}</p>
    {!item && <p className="text-xs text-muted-foreground">Original item identity not verified.</p>}
    {item?.variantLabel && <p className="text-xs">{item.variantLabel}</p>}
    {item?.variantSku && <p className="text-xs">Option SKU: {item.variantSku}</p>}
    {item?.productSku && <p className="text-xs">Listing SKU: {item.productSku}</p>}
    {item?.recordedSku && !item.variantSku && !item.productSku && <p className="text-xs">Recorded SKU: {item.recordedSku}</p>}
    <p className="text-xs">{line.quantity}{basis?' × '+basis:' ordered'} · {formatSettlementBdt(line.unitPrice)}{basis?' / '+basis:' per ordered unit'}</p>
    {!basis && <p className="text-xs text-muted-foreground">Original purchase unit or pack not verified.</p>}
  </div>
}
