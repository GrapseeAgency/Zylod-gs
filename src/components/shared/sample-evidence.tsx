'use client'

import type {SampleItem} from '@/lib/sample-request-terms'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import {useWebLocale} from '@/lib/web-locale'

export interface SampleEvidenceData{
 quantity:number;requestedItem?:SampleItem|null
 itemEvidence?:'request_snapshot'|'legacy_unknown'
 addressEvidence?:'request_snapshot'|'live_unverified'|'not_recorded'
 declaredValueStatus?:'not_declared'|'declared'|'legacy_value'
 valueDeclarationEvidence?:'explicit'|'omitted'|'legacy_unknown'|'not_declared'
 samplePrice:number
}
export function sampleQuantityLabel(row:SampleEvidenceData){
 const i=row.requestedItem
 return i?row.quantity+' '+reviewedPurchaseUnitLabel({unit:i.baseUnit??i.unit,bundleSize:i.bundleSize}):String(row.quantity)
}
export function SampleEvidence({sample}:{sample:SampleEvidenceData}){
 const {t}=useWebLocale(),i=sample.requestedItem
 return <div data-testid="sample-request-evidence" className="text-xs space-y-1 text-muted-foreground min-w-0">
   {i?<>
    <p className="font-semibold text-foreground break-words">{i.productName}{i.productSku?' · '+i.productSku:''}</p>
    <p>{t('Requested purchasing quantity')}: {sampleQuantityLabel(sample)}</p>
    {i.selection==='variant'&&<p className="break-words">{i.variantName}: {i.variantValue}{i.variantSku?' · '+i.variantSku:''}</p>}
    {i.selection==='listing_with_options'&&<p>{t('Listing-level sample; coordinate the exact product option with the supplier.')}</p>}
   </>:<p>{t('Recorded quantity')}: {sample.quantity}. {t('Original sample SKU and purchasing unit were not recorded.')}</p>}
   {sample.declaredValueStatus==='declared'?<p>{t('Recorded declared value (not payment)')}: <strong>{formatSettlementBdt(sample.samplePrice)}</strong></p>:sample.declaredValueStatus==='legacy_value'?<p>{t('Legacy value (declaration evidence unavailable)')}: {formatSettlementBdt(sample.samplePrice)}</p>:<p>{t(sample.valueDeclarationEvidence==='omitted'?'No declared value was recorded at shipment':'Declared value not yet recorded')}</p>}
 </div>
}
export function sampleAddressEvidenceText(evidence:SampleEvidenceData['addressEvidence']){
 return evidence==='request_snapshot'?'Original address at request time':evidence==='live_unverified'?'Current address; original request address unverified':'Original address not recorded'
}
