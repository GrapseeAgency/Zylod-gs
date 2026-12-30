'use client'

import {optionDetailParams,optionSkuLabel,type OptionSkuMatch} from '@/lib/catalog-option-match'
import {Package} from 'lucide-react'
import {catalogCardTerms,type CatalogCardTerms} from '@/lib/search-listing-terms'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {isUsableReviewedPurchaseBasis,normalizeReviewedPurchaseBasis,type ReviewedPurchaseBasis} from '@/lib/purchase-basis-precondition'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {useCurrencyStore} from '@/store/currency-store'

export type SupplierCardData={
  id:string;name:string;image:string|null;sku:string|null;currency:string|null;minimum:number|null
  option:OptionSkuMatch|null;basis:ReviewedPurchaseBasis|null;terms:CatalogCardTerms|null;hasOptions:boolean
}
export function supplierCardData(raw:Record<string,unknown>):SupplierCardData|null{
  if(typeof raw.id!=='string'||!raw.id||typeof raw.name!=='string'||!raw.name)return null
  const images=Array.isArray(raw.images)?raw.images:[],first=images.find(i=>i&&typeof i.imageUrl==='string'&&i.imageUrl)
  const option=(raw.optionSkuMatch as OptionSkuMatch|null|undefined)??null
  return {id:raw.id,option,name:raw.name,image:typeof raw.thumbnailUrl==='string'&&raw.thumbnailUrl?raw.thumbnailUrl:first?.imageUrl??null,
    sku:typeof raw.sku==='string'?raw.sku:null,currency:typeof raw.currency==='string'?raw.currency:null,
    minimum:typeof raw.moq==='number'?exactPurchaseQuantity(raw.moq):null,
    basis:isUsableReviewedPurchaseBasis(raw)?normalizeReviewedPurchaseBasis(raw):null,terms:option?option.purchaseTerms:catalogCardTerms(raw),hasOptions:Array.isArray(raw.variants)&&raw.variants.length>0}
}
export function PublicListingCard({item}:{item:SupplierCardData}){
  const {language,t}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate)
  const currentCurrency=useCurrencyStore(s=>s.currentCurrency),formatDisplay=useCurrencyStore(s=>s.formatPrice)
  const digits=(n:number)=>language==='bn'?String(n).replace(/[0-9]/g,c=>'০১২৩৪৫৬৭৮৯'[Number(c)]):String(n)
  const money=(n:number)=>'৳'+n.toLocaleString(language==='bn'?'bn-BD':'en-BD',{minimumFractionDigits:2,maximumFractionDigits:2})
  const units:Record<string,string>={pcs:'পিস',kg:'কেজি',box:'বাক্স',meter:'মিটার',liter:'লিটার',set:'সেট',dozen:'ডজন'}
  const base=item.basis?(language==='bn'?(units[item.basis.unit]??item.basis.unit):item.basis.unit):null
  const unit=item.basis?.bundleSize?(language==='bn'?'বান্ডিল':'bundle')+' ('+digits(item.basis.bundleSize)+' '+base+')':base
  const terms=item.terms,min=terms?.available?terms.min:null,max=terms?.available?terms.max:null
  const destination=optionDetailParams(item.id,item.option)
  return <a lang={language} className="min-w-0 overflow-hidden rounded-xl border bg-card text-card-foreground focus-visible:outline-2 focus-visible:outline-primary" href={'/?'+new URLSearchParams({page:'product-detail',...destination})} onClick={e=>{
    if(e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();navigate('product-detail',destination)}
  }}>
    <div className="aspect-square bg-muted grid place-items-center">{item.image?<img src={item.image} alt="" loading="lazy" className="h-full w-full object-cover"/>:<Package className="w-7 h-7 text-muted-foreground" aria-hidden/>}</div>
    <div className="p-3 space-y-2 text-xs break-words">
      <h3 className="text-sm font-semibold leading-snug">{item.name}</h3>
      {(item.option||item.sku)&&<p className="text-muted-foreground [overflow-wrap:anywhere]">{item.option?optionSkuLabel(item.option,language==='bn'):'SKU: '+item.sku}</p>}
      <p>{t('Minimum order')}: {item.minimum!==null&&unit?digits(item.minimum)+' '+unit:t('Not recorded')}</p>
      {min!==null&&max!==null&&unit?<div>
        <p className="text-muted-foreground">{t(item.option?.option?'Matched option price at the minimum':item.hasOptions?'Eligible options at the minimum':'Unit price at the minimum')}</p>
        <p className="font-bold text-primary">{money(min)}{min!==max&&(' – '+money(max))} / {unit}</p>
        {currentCurrency!=='BDT'&&<p className="text-muted-foreground">{t('Display estimate')}: ≈ {formatDisplay(min)}{min!==max&&(' – '+formatDisplay(max))}</p>}
      </div>:<p className="text-muted-foreground">{t('No confirmed BDT price at this minimum')}{item.currency&&item.currency!=='BDT'?' · '+item.currency:''}</p>}
      <p className="font-medium">{t('View buying options')}</p>
    </div>
  </a>
}
