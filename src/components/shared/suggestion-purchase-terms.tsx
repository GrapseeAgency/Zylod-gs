'use client'

import {optionSkuLabel,type OptionSkuMatch} from '@/lib/catalog-option-match'
import type {CatalogCardTerms} from '@/lib/search-listing-terms'
import {reviewedPurchaseUnitLabel,isUsableReviewedPurchaseBasis} from '@/lib/purchase-basis-precondition'
import {formatPurchaseDisplay} from '@/lib/purchase-display'
import {useCurrencyStore} from '@/store/currency-store'
import {useWebLocale} from '@/lib/web-locale'

export type SuggestionPurchaseQuote = {
  currency?:string;unit?:string|null;bundleSize?:number|null;moq?:number;
  purchaseTerms?:CatalogCardTerms|null;optionSkuMatch?:OptionSkuMatch|null;
}
export function SuggestionPurchaseTerms({quote}:{quote?:SuggestionPurchaseQuote}) {
  const {getCurrencyInfo}=useCurrencyStore()
  const {language}=useWebLocale(),bn=language==='bn'
  const match=quote?.optionSkuMatch
  const terms=match ? match.purchaseTerms : quote?.purchaseTerms, minimum=quote?.moq
  const identity=match&&<span className="block break-all">{optionSkuLabel(match,bn)}</span>
  const recorded={unit:quote?.unit,bundleSize:quote?.bundleSize}
  if (!terms?.available || terms.min===null || terms.max===null || quote?.currency!=='BDT' ||
      !isUsableReviewedPurchaseBasis(recorded) || typeof minimum!=='number' || !Number.isFinite(minimum) || minimum<=0) {
    return <span className="max-w-[42%] text-right text-xs text-muted-foreground">{identity}{bn?'দর ও শর্ত দেখুন':'View terms'}</span>
  }
  const currency=getCurrencyInfo(), min=formatPurchaseDisplay(terms.min,currency), max=formatPurchaseDisplay(terms.max,currency)
  const basis=reviewedPurchaseUnitLabel(recorded)
  return <span className="min-w-0 max-w-[46%] break-words text-right text-xs leading-snug">
    {identity}
    <strong className="block text-primary">{min}{terms.min!==terms.max?'–'+max:''} / {basis}</strong>
    <span className="block text-muted-foreground">{bn?'ন্যূনতম':'Minimum'} {minimum.toLocaleString(bn?'bn-BD':'en-BD')} {basis}</span>
  </span>
}
