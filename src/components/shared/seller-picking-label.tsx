'use client'
import type {OrderPickingIdentity} from '@/lib/order-picking-identity'
import {useWebLocale} from '@/lib/web-locale'

export function SellerPickingLabel({identity}:{identity:OrderPickingIdentity|null|undefined}){
  const {language}=useWebLocale(),bn=language==='bn'
  if(!identity)return <span className="block text-xs text-muted-foreground">{bn?'মূল পরিচয় রেকর্ড করা নেই। ক্যাটালগের নামটি বর্তমান।':'Original item identity not recorded. Any catalog name shown is current.'}</span>
  return <span className="block space-y-0.5 text-xs text-muted-foreground break-words">
    {identity.variantLabel&&<span className="block">{identity.variantLabel}</span>}
    {identity.optionEvidence==='unknown'&&<span className="block">{bn?'মূল অপশন রেকর্ড করা নেই':'Original option not recorded'}</span>}
    {identity.variantSku&&<span className="block">{bn?'অপশন SKU':'Option SKU'}: {identity.variantSku}</span>}
    {identity.productSku&&<span className="block">{bn?'পণ্যের SKU':'Product SKU'}: {identity.productSku}</span>}
    {!identity.variantSku&&!identity.productSku&&identity.recordedSku&&<span className="block">{bn?'রেকর্ড করা SKU':'Recorded SKU'}: {identity.recordedSku}</span>}
  </span>
}
