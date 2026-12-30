import { buildFinancialStatement, type FinancialOrder } from '@/lib/order-financials'
import {originalPickingIdentity,recordedOrderPickingIndex} from '@/lib/order-picking-identity'
import {purchaseBasisForOrderItem,recordedOrderPurchaseBases} from '@/lib/order-restoration-basis'
import { readNegotiatedOrderSource } from '@/lib/rfq-order-provenance'

/** The financial statement is unchanged. Add only a reference suitable for
 * a shared/printed commercial document, not private negotiation messages,
 * supplier comparisons or another assertion of payment/tax liability. */
export async function buildOrderStatementDetail(order:FinancialOrder, supplierId:string|null){
  const visible=order.subOrders.filter(shipment=>!supplierId||shipment.supplierId===supplierId)
  const [statement,source]=await Promise.all([
    buildFinancialStatement(order,supplierId),
    // Negotiated conversion supports exactly one supplier shipment. Never
    // infer procurement provenance from a subset of a multi-supplier order.
    order.subOrders.length===1&&visible.length===1?readNegotiatedOrderSource(order,visible):null,
  ])
  const procurementReference=source?.evidence==='verified_at_conversion'
    ? {evidence:source.evidence,rfqId:source.request.id,quoteId:source.quote.id,quoteRevision:source.quote.revision,convertedAt:source.convertedAt}
    : source?.evidence==='request_link_only'
      ? {evidence:source.evidence,rfqId:source.request.id,quoteId:null,quoteRevision:null,convertedAt:null}
      : null
  const original=recordedOrderPickingIndex(order.financialSnapshot)
  const bases=statement.snapshotVersion===2?recordedOrderPurchaseBases(order.financialSnapshot):undefined
  const evidence=new Map(visible.flatMap(shipment=>shipment.items.map(line=>{
    const identity=originalPickingIdentity(original,shipment,line)
    // A quantity-only or version-only match is not enough: require the same
    // stored shipment, order line and original price as the printable row.
    return [line.id,{identity,basis:identity?purchaseBasisForOrderItem(bases,line.id,line.quantity):null}] as const
  })))
  const items=statement.items.map(line=>({...line,originalItem:evidence.get(line.id)?.identity??null,originalBasis:evidence.get(line.id)?.basis??null}))
  // This store has no issuer-published binary document, signature, or
  // document revision. A locally rendered commercial copy is not that file.
  return {...statement,items,procurementReference,issuedPdfStatus:'no_issued_file_on_record' as const,issuedPdf:null}

}
