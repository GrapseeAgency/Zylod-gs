'use client'

import React,{useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Label} from '@/components/ui/label'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useCartStore} from '@/store/cart-store'
import {useWebLocale} from '@/lib/web-locale'
import {explicitWholesaleHundredths} from '@/lib/explicit-wholesale-decimal'
import {bdt} from '@/components/rfq/whole-basket'
import {parseReviewedSampleItem,type SampleItem} from '@/lib/sample-request-terms'
import {reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import {readBulkWishlistReceipt} from '@/lib/bulk-wishlist-receipt'
import {clearCatalogFiling,saveCatalogFiling,storedCatalogFiling,type CatalogBulkFiling} from '@/lib/catalog-bulk-filing'
import {ArrowLeft,Package,ShoppingCart} from 'lucide-react'
type Product={id:string;name:string;slug:string;sku:string|null;basePrice:number;unit:string;bundleSize:number|null;currency:string;moq:number;maxOrderQty:number|null;thumbnailUrl:string|null;description:string|null;supplier:{id:string;companyName:string;verificationStatus:string|null}}
type PriceTier={id:string;minQty:number;maxQty:number|null;pricePerUnit:number;discountPercent:number;label:string}
type Variant={id:string;sku:string|null;variantName:string;variantValue:string;availableStock:number;priceOverride:number|null}
type Quote={reviewedItem:SampleItem|null;productId:string;variantId:string|null;productSku:string|null;variantSku:string|null;supplierId:string;quantity:number;unit:string;baseUnit:string;bundleSize:number|null;currency:string;unitPrice:number|null;priceSource:string|null;appliedTierId:string|null;lineTotal:number|null;issue:string|null;pricingBasis:string}
type Data={product:Product;priceTiers:PriceTier[];currentTier:PriceTier|null;variantOptions:Variant[];stockInfo:{quantity:number;inStock:boolean;shipsBy:null;basis:string};quote:Quote}
const qty=(s:string)=>{const n=explicitWholesaleHundredths(s,10000);return n!=null&&n>0?n/100:null}
const issueCopy:Record<string,string>={invalid_purchase_basis:'The recorded purchase unit or pack is invalid. Ask the supplier to clarify it.',variant_required:'Choose an exact variant to see its current price.',below_current_moq:'Quantity is below today’s minimum order.',above_current_maximum:'Quantity exceeds today’s maximum order.',insufficient_stock:'Quantity exceeds available stock.',invalid_quantity:'Enter a positive quantity up to 10,000 with at most two decimal places.',unsupported_currency:'This listing currency is unsupported.',pricing_unavailable:'The current price is unavailable.'}
export function BulkPricingPage({pageParams:_params}:{pageParams?:Record<string,string>}){
 const {t}=useWebLocale(),{navigate,goBack,pageParams:storeParams}=useNavigationStore(),{user,isAuthenticated}=useAuthStore()
 const params=_params??storeParams??{},productId=params.productId??params.id??''
 const [draft,setDraft]=useState(params.quantity??''),[variantId,setVariantId]=useState(params.variantId??'')
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),[imageFailed,setImageFailed]=useState(false)
 const [filing,setFiling]=useState<CatalogBulkFiling|null>(null),[missing,setMissing]=useState(false),[locked,setLocked]=useState(false),[recovered,setRecovered]=useState(false),working=useRef(false)
 const [adding,setAdding]=useState(false),[addError,setAddError]=useState(''),[receipt,setReceipt]=useState<{quantity:number;unit:string;unitPrice:number|null;totalPrice:number|null}|null>(null)
 useEffect(()=>{setDraft(params.quantity??'');setVariantId(params.variantId??'');setData(null);setImageFailed(false);setReceipt(null);setAddError('');setMissing(false);setRecovered(false);setFiling(null);setLocked(false);if(user?.id&&productId){try{setFiling(storedCatalogFiling(user.id,productId))}catch{setLocked(true)}}},[productId,params.quantity,params.variantId,user?.id])
 useEffect(()=>{
  if(!productId)return
  const n=draft.trim()?qty(draft):null
  if(draft.trim()&&n===null){setError(t(issueCopy.invalid_quantity));setLoading(false);return}
  const c=new AbortController();setLoading(true);setError('')
  const timer=setTimeout(async()=>{try{
   const q=new URLSearchParams({...(n!==null?{quantity:String(n)}:{}),...(variantId?{variantId}:{})})
   const r=await fetch('/api/products/'+encodeURIComponent(productId)+'/bulk-pricing?'+q.toString(),{cache:'no-store',signal:c.signal}),j=await r.json().catch(()=>null)
   if(!r.ok||!j?.success||!j.data?.quote)throw Error(j?.error||'Bulk pricing unavailable')
   if(c.signal.aborted)return
   setData(j.data);if(!draft.trim())setDraft(String(j.data.quote.quantity))
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Bulk pricing unavailable')}
  finally{if(!c.signal.aborted)setLoading(false)}},250)
  return()=>{clearTimeout(timer);c.abort()}
 },[productId,draft,variantId,retry,t])
 const product=data?.product,quote=data?.quote,unit=quote?reviewedPurchaseUnitLabel({unit:quote.baseUnit,bundleSize:quote.bundleSize}):''
 const ambiguous=!!filing||locked
 const reviewed=quote?parseReviewedSampleItem(quote.reviewedItem):null
 const exact=!!reviewed&&!!quote&&quote.currency==='BDT'&&!loading&&!error&&qty(draft)===quote.quantity&&(quote.variantId??'')===variantId&&!quote.issue&&quote.unitPrice!==null&&quote.lineTotal!==null
 const send=async(f:CatalogBulkFiling,mode:'new'|'lookup'|'retry')=>{
   if(working.current||useAuthStore.getState().user?.id!==f.buyerId)return
   working.current=true;setAdding(true);setAddError('')
   try{
     const r=await fetch('/api/cart/bulk',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':f.key},
       body:JSON.stringify(mode==='lookup'?{items:f.items,recoverOnly:true}:{items:f.items})}),j=await r.json().catch(()=>null)
     if(useAuthStore.getState().user?.id!==f.buyerId)return
     if(!r.ok){
       if(mode==='lookup'&&r.status===409&&j?.code==='bulk_cart_filing_not_found'){setMissing(true);setAddError(t('No receipt is recorded. This check has not added anything.'));return}
       if(mode==='new'&&r.status===400){clearCatalogFiling(f,productId);setFiling(null);setAddError(j?.error||t('This cart request was not accepted.'));return}
       throw Error()
     }
     const confirmed=readBulkWishlistReceipt(j,f.items,true),result=confirmed?.results[0];if(!result)throw Error()
     clearCatalogFiling(f,productId);setFiling(null);setMissing(false)
     if(result.status==='rejected'){
       setAddError(result.reason||t('The cart rejected this reviewed line.'))
       // A rejected precondition changes no merchandise. Never resubmit while
       // the old quote is still displayed as something the buyer can accept.
       if(result.reviewChanged){setData(null);setLoading(true);setRetry(v=>v+1)}
       return
     }
     const item=f.items[0].expectedItem
     setReceipt({quantity:result.quantity,unit:reviewedPurchaseUnitLabel({unit:item.baseUnit,bundleSize:item.bundleSize}),unitPrice:result.quoteAtAdd?.unitPrice??null,totalPrice:result.quoteAtAdd?.lineTotal??null})
     setRecovered(j.replayed===true);void useCartStore.getState().syncWithApi(f.buyerId)
   }catch{setAddError(t('The cart addition was not confirmed. Check the original receipt before adding again.'))}
   finally{working.current=false;setAdding(false)}
 }
 const add=()=>{
   if(!exact||!reviewed||!quote||quote.unitPrice===null||adding||ambiguous||receipt)return
   if(!isAuthenticated||user?.userType!=='buyer'){setAddError(t('Sign in as a buyer to add products to your cart.'));return}
   try{
     const prior=storedCatalogFiling(user.id,productId);if(prior){setFiling(prior);return}
     const f:CatalogBulkFiling={buyerId:user.id,key:crypto.randomUUID(),items:[{productId:quote.productId,variantId:quote.variantId,quantity:quote.quantity,expectedItem:reviewed,expectedCurrency:'BDT',expectedUnitPrice:quote.unitPrice}]}
     saveCatalogFiling(f,productId);setFiling(f);setMissing(false);void send(f,'new')
   }catch{setLocked(true);setAddError(t('Cannot retain the original receipt key in this tab. No new cart request was sent.'))}
 }
 return <div className="min-h-screen bg-background px-4 py-5 pb-24 md:pb-8 max-w-3xl mx-auto space-y-4">
  <Button variant="ghost" onClick={goBack} className="min-h-11 px-2 gap-2"><ArrowLeft className="h-4 w-4" aria-hidden/>{t('Back')}</Button>
  <div><h1 className="text-xl font-bold">{t('Bulk pricing calculator')}</h1><p className="text-sm text-muted-foreground">{t('Check the current price for an exact purchasing unit, variant and wholesale quantity.')}</p></div>
  {!productId?<section className="rounded-xl border bg-card p-4 space-y-3"><p>{t('Choose a real catalog product to calculate bulk pricing.')}</p><Button className="min-h-11 w-full" onClick={()=>navigate('all-products')}>{t('Browse Products')}</Button></section>:<>
   {product&&<article className="rounded-xl border bg-card p-4 flex items-start gap-3 min-w-0">
    <div className="h-20 w-20 rounded-lg bg-muted shrink-0 overflow-hidden grid place-items-center">{product.thumbnailUrl&&!imageFailed?<img src={product.thumbnailUrl} className="h-full w-full object-contain" alt={product.name} onError={()=>setImageFailed(true)}/>:<Package className="h-8 w-8 text-muted-foreground" aria-hidden/>}</div>
    <div className="min-w-0"><p className="font-bold break-words">{product.name}</p><p className="text-xs text-muted-foreground break-words">{product.supplier.companyName}{product.sku?' · '+product.sku:''}</p>
     <p className="text-sm mt-2">{t('Purchase unit')}: {unit} · {t('MOQ')}: {product.moq}</p>
    </div>
   </article>}
   <section className="rounded-xl border bg-card p-4 space-y-3">
    {!!data?.variantOptions.length&&<><Label htmlFor="pricing-variant">{t('Choose the exact variant')}</Label><select id="pricing-variant" value={variantId} onChange={e=>{setVariantId(e.target.value);setReceipt(null);setAddError('')}} disabled={adding||ambiguous} className="w-full min-h-11 rounded-lg border bg-background p-2 text-sm"><option value="">{t('Select a variant')}</option>{data.variantOptions.map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue}{v.sku?' · '+v.sku:''} ({v.availableStock})</option>)}</select></>}
    <Label htmlFor="pricing-quantity">{t('Quantity')}{unit?' ('+unit+')':''}</Label><Input id="pricing-quantity" inputMode="decimal" value={draft} onChange={e=>{setDraft(e.target.value);setReceipt(null);setAddError('')}} className="min-h-11" disabled={adding||ambiguous}/>
    {loading&&<p role="status" className="text-xs text-muted-foreground">{t('Checking current price…')}</p>}
    {error&&<div role="alert" className="space-y-2 text-sm text-destructive"><p>{error}</p><Button variant="outline" className="min-h-11" onClick={()=>setRetry(n=>n+1)}>{t('Retry')}</Button>{variantId&&<Button variant="outline" className="min-h-11" onClick={()=>setVariantId('')}>{t('Choose another variant')}</Button>}</div>}
    {data&&!loading&&!error&&<div className="text-xs text-muted-foreground">{t(data.stockInfo.basis==='product_aggregate'?'Aggregate stock, not a selected variant':'Available stock')}: {data.stockInfo.quantity} {unit}</div>}
    {quote&&!loading&&!error&&quote.issue&&<p role="status" className="text-sm text-destructive">{t(issueCopy[quote.issue]??'Current pricing unavailable.')}</p>}
    {exact&&<div className="rounded-lg bg-muted/40 p-3 space-y-2" data-testid="bulk-price-current"><p className="text-xs font-semibold text-muted-foreground">{t(quote!.priceSource==='tier'?'Volume tier':quote!.priceSource==='variant_override'?'Variant price':'Base price')}</p>
     <p className="text-lg font-bold text-primary">{bdt(quote!.unitPrice)} <span className="text-sm text-muted-foreground">/ {unit}</span></p>
     <div className="flex items-baseline justify-between gap-2 border-t pt-2"><span className="text-sm">{t('Current goods subtotal')}</span><strong className="text-primary">{bdt(quote!.lineTotal)}</strong></div>
     <p className="text-xs text-muted-foreground">{t('Prices exclude cart merges, checkout discounts or delivery. No dispatch date is recorded.')}</p></div>}
   </section>
   {data&&<section className="rounded-xl border bg-card p-4 space-y-3"><h2 className="font-semibold">{t('Supplier’s listed price tiers')}</h2><p className="text-xs text-muted-foreground">{t('These are the parent listing’s filed tiers. Only the actual server quote shows the applicable rate.')}</p>
    {!data.priceTiers.length?<p className="text-sm">{t('No listed volume tiers')}</p>:data.priceTiers.map(tier=><div key={tier.id} className={'rounded-lg border p-3 flex items-center justify-between gap-2 '+(exact&&data.currentTier?.id===tier.id?'border-primary bg-primary/5':'')}><div className="min-w-0"><p className="text-sm font-medium">{tier.minQty}{tier.maxQty===null?'+':' – '+tier.maxQty} {unit}</p>{exact&&data.currentTier?.id===tier.id&&<span className="text-xs text-primary">{t('Applicable current tier')}</span>}</div><span className="font-semibold">{bdt(tier.pricePerUnit)} / {unit}</span></div>)}
   </section>}
   {locked&&<p role="alert">{t('This tab cannot read its original pending action. Check your current cart before adding goods.')}</p>}
   {filing&&<section className="space-y-2 rounded-xl border p-3"><h2 className="font-semibold">{t('Original calculator request')}</h2>
     {filing.items.map(v=><p key={v.productId} className="break-words text-sm">{v.expectedItem.productName} · {[v.expectedItem.variantName,v.expectedItem.variantValue].filter(Boolean).join(': ')} {v.quantity} {reviewedPurchaseUnitLabel({unit:v.expectedItem.baseUnit,bundleSize:v.expectedItem.bundleSize})} · {bdt(v.expectedUnitPrice)}</p>)}
     <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={adding} onClick={()=>void send(filing,'lookup')}>{t('Check original calculator receipt')}</Button>
     {missing&&<Button disabled={adding} onClick={()=>void send(filing,'retry')}>{t('Retry original quantity with same key')}</Button>}</div></section>}
   {receipt&&<section className="rounded-xl border p-4 space-y-2" data-testid="bulk-price-receipt"><h2 className="font-bold">{t('Confirmed cart additions')}</h2><p>{t('Cart quantity')}: {receipt.quantity} {receipt.unit} · {t('Recorded cart unit price')}: {receipt.unitPrice===null?'—':bdt(receipt.unitPrice)}</p><p>{t('Cart line goods amount')}: {receipt.totalPrice===null?'—':bdt(receipt.totalPrice)}</p>{recovered&&<p role="status">{t('Original receipt recovered. Nothing was added again.')}</p>}<Button className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('View Cart')}</Button></section>}
   {addError&&<p role="alert" className="text-sm text-destructive">{addError}</p>}
   {ambiguous?<Button variant="outline" className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('Review your current cart')}</Button>:!receipt&&<Button className="min-h-11 w-full gap-2" onClick={()=>void add()} disabled={!exact||adding}><ShoppingCart className="h-4 w-4" aria-hidden/>{t(adding?'Submitting…':'Add reviewed lines to cart')}</Button>}
   {product&&<Button variant="outline" className="min-h-11 w-full" onClick={()=>navigate('product-detail',{productId:product.id,variantId})}>{t('View Product')}</Button>}
  </>}
 </div>
}
export default BulkPricingPage
