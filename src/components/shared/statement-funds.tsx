import {formatSettlementBdt as bdt} from '@/lib/settlement-display'

export interface StatementFunds {
  documentType:string; paymentStatus:string; verifiedReceived?:number|null; verifiedRefunded?:number|null
  netCharge?:number|null; netReceived?:number|null; balanceDue?:number|null; refundEvidenceStatus?:string
  heldSupplierProceeds?:number|null; releasedSupplierProceeds?:number|null; refundedSupplierProceeds?:number|null
  freightEvidence?:{separateShipments:number;quotedShipments:number;includedAmount:number}|null
}
const amount=(n:number|null|undefined)=>typeof n==='number'&&Number.isFinite(n)?bdt(n):'Not recorded'

export function StatementFreight({statement}:{statement:StatementFunds}){
  const freight=statement.freightEvidence
  if(!freight)return <p className="text-xs text-muted-foreground">How freight was agreed is not recorded here.</p>
  return <div className="text-xs space-y-1" data-statement-freight>
    <div className="flex justify-between gap-2"><span>Freight included in this charge</span><strong>{amount(freight.includedAmount)}</strong></div>
    {freight.separateShipments>0 && <p>Separate freight is excluded from this charge for {freight.separateShipments} shipment{freight.separateShipments===1?'':'s'}. See the shipment’s delivery agreement; this statement does not establish that delivery is free.</p>}
    {freight.quotedShipments>0 && <p>{freight.quotedShipments} shipment{freight.quotedShipments===1?' has':'s have'} freight recorded in this charge.</p>}
  </div>
}

export function StatementFundsRecord({statement:s}:{statement:StatementFunds}){
  const supplier=s.documentType==='supplier_order_statement'
  const status=s.paymentStatus?.toLowerCase()
  // A restored historical status may have no corresponding receipts. A
  // statement is not authority to collect a second payment or claim a payout.
  const mismatch=s.refundEvidenceStatus==='historical_or_unallocated' ||
    (status==='paid' && (s.balanceDue==null || s.balanceDue>0)) ||
    (status==='refunded' && !(typeof s.verifiedRefunded==='number'&&s.verifiedRefunded>0)) ||
    (status==='partial' && (!(typeof s.verifiedReceived==='number' && s.verifiedReceived>0) || !(typeof s.balanceDue==='number' && s.balanceDue>0))) ||
    (['unpaid','pending'].includes(status) && typeof s.verifiedReceived==='number' && s.verifiedReceived>0)
  const facts:Array<[string,number|null|undefined]>=supplier?[
    ['Held in escrow for this supplier',s.heldSupplierProceeds],['Released from escrow to this supplier',s.releasedSupplierProceeds],['Refund funded by this supplier',s.refundedSupplierProceeds],
  ]:[
    ['Successful receipts on record',s.verifiedReceived],['Refunds on record',s.verifiedRefunded],
    ...(mismatch?[]:[['Balance against recorded charge',s.balanceDue] as [string,number|null|undefined]])
  ]
  return <section className="pt-2 text-xs space-y-1 border-t" data-statement-funds>
    <h3 className="font-semibold">{supplier?'Your settlement records':'Payment records'}</h3>
    <dl className="space-y-1">{facts.map(([label,value])=><div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd className="font-semibold text-right">{amount(value)}</dd></div>)}</dl>
    {supplier && <p>Whole-order payment status is not a supplier payout.</p>}
    {!supplier && mismatch && <p>The order status and settlement evidence do not fully reconcile. Do not pay again based on this statement.</p>}
  </section>
}
