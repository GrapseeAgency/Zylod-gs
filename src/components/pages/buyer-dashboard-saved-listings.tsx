'use client'

import {Button} from '@/components/ui/button'
import {useMoneyWords} from './buyer-dashboard-money'
import {unsupportedPurchaseCurrency} from '@/lib/purchase-currency'
import {useWebLocale} from '@/lib/web-locale'
import type {CatalogCardTerms} from '@/lib/search-listing-terms'

export type SavedListingPreview={id:string;productId:string|null;published:boolean;name:string|null;supplier:string|null;thumbnailUrl:string|null;
  currency:string|null;unit:string|null;bundleSize:number|null;moq:number|null;requiresVariant:boolean;purchaseTerms:CatalogCardTerms|null}
const units:Record<string,string>={pcs:'পিস',piece:'পিস',pieces:'পিস',kg:'কেজি',kilogram:'কেজি',box:'বাক্স',pair:'জোড়া',meter:'মিটার',metre:'মিটার',liter:'লিটার',litre:'লিটার',set:'সেট',roll:'রোল',dozen:'ডজন',unit:'একক'}
export function DashboardSavedListings({items,open,shortlist}:{items:SavedListingPreview[];open:(id:string)=>void;shortlist:()=>void}){
  const {word,amount,number}=useMoneyWords(),{language}=useWebLocale()
  return <ul aria-label={word('Saved product previews','সংরক্ষিত পণ্যের সারাংশ')} className="space-y-2">{items.map(i=>{
    const t=i.purchaseTerms,currencyIssue=i.published?unsupportedPurchaseCurrency(i.currency,language):null
    const base=i.unit?word(i.unit,units[i.unit.toLowerCase()]??i.unit):null
    const unit=base&&i.bundleSize!=null&&i.bundleSize>1?word('bundle','বান্ডিল')+' ('+number(i.bundleSize)+' '+base+')':base
    return <li key={i.id} className="break-words rounded-lg border p-3">
      <p className="font-medium">{i.name??word('Unavailable saved listing','সংরক্ষিত পণ্যটি এখন পাওয়া যাচ্ছে না')}</p>
      {i.supplier&&<p className="text-xs text-muted-foreground">{i.supplier}</p>}
      {i.published&&t?.available&&t.min!=null&&t.max!=null&&unit&&i.moq!=null?<>
        <p className="mt-1 font-semibold">{amount(t.min)}{t.max!==t.min?' – '+amount(t.max):''} / {unit}</p>
        <p className="text-sm">{word('Minimum:','ন্যূনতম:')} {number(i.moq)} {unit}</p>
        {t.goods!=null?<p className="text-sm">{word('Goods at minimum, before delivery:','ডেলিভারি ছাড়া ন্যূনতম পরিমাণে পণ্যমূল্য:')} {amount(t.goods)}</p>:
          <p className="text-xs">{word('Choose an available option for the exact goods total.','সঠিক পণ্যমূল্য দেখতে মজুত আছে এমন বিকল্প বেছে নিন।')}</p>}
      </>:<p className="mt-1 text-sm text-muted-foreground">{currencyIssue??(!i.published?word('No current purchase price is shown.','বর্তমান ক্রয়মূল্য দেখানো হয়নি।'):
        !unit?word('Purchase unit not confirmed.','ক্রয়ের একক নিশ্চিত নয়।'):word('No current price for an available minimum order.','ন্যূনতম পরিমাণে অর্ডারের জন্য বর্তমান মূল্য পাওয়া যাচ্ছে না।'))}</p>}
      {i.published&&i.productId?<Button type="button" variant="outline" size="sm" className="mt-2 min-h-11 whitespace-normal" onClick={()=>open(i.productId!)}>{word('View listing','পণ্য দেখুন')}</Button>:
        <Button type="button" variant="outline" size="sm" className="mt-2 min-h-11 whitespace-normal" onClick={shortlist}>{word('Manage saved items','সংরক্ষিত পণ্য পরিচালনা করুন')}</Button>}
    </li>})}</ul>
}
