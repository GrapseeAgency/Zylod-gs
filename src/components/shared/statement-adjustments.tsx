'use client'

import { useWebLocale } from '@/lib/web-locale'
import { formatSettlementBdt } from '@/lib/settlement-display'

export function StatementAdjustments({statement}:{statement:{lineRoundingAdjustment?:number|null;discount:number;otherCharge:number}}){
  const bn=useWebLocale().language==='bn'
  const r=statement.lineRoundingAdjustment
  const row=(label:string,value:number)=> <div className="flex justify-between gap-3"><span>{label}</span><span className="shrink-0">{value<0?'− ':'+ '}{formatSettlementBdt(Math.abs(value))}</span></div>
  return <>
    {typeof r==='number'&&Number.isFinite(r)&&r!==0&&row(bn?'লাইনের প্রদর্শিত অঙ্ক গোল করার পার্থক্য':'Line display rounding',r)}
    {statement.discount>0&&row(bn?'নথিভুক্ত মোটে কমেছে':'Reduction in recorded total',-statement.discount)}
    {statement.otherCharge>0&&row(bn?'নথিভুক্ত মোটে যোগ হয়েছে':'Additional amount in recorded total',statement.otherCharge)}
  </>
}
