import { buildFinancialStatement, type FinancialOrder } from '@/lib/order-financials'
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
  return {...statement,procurementReference}
}
