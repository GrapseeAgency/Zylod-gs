'use client'

import React,{useEffect,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Label} from '@/components/ui/label'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useCartStore} from '@/store/cart-store'
import {useWebLocale} from '@/lib/web-locale'
import {explicitWholesaleHundredths} from '@/lib/explicit-wholesale-decimal'
import {bdt} from '@/components/rfq/whole-basket'
import {ArrowLeft,Package,ShoppingCart} from 'lucide-react'
type Product={id:string;name:string;slug:string;sku:string|null;basePrice:number;unit:string;bundleSize:number|null;currency:string;moq:number;maxOrderQty:number|null;thumbnailUrl:string|null;description:string|null;supplier:{id:string;companyName:string;verificationStatus:string|null}}
type PriceTier={id:string;minQty:number;maxQty:number|null;pricePerUnit:number;discountPercent:number;label:string}
type Variant={id:string;sku:string|null;variantName:string;variantValue:string;availableStock:number;priceOverride:number|null}
type Quote={productId:string;variantId:string|null;productSku:string|null;variantSku:string|null;supplierId:string;quantity:number;unit:string;baseUnit:string;bundleSize:number|null;currency:string;unitPrice:number|null;priceSource:string|null;appliedTierId:string|null;lineTotal:number|null;issue:string|null;pricingBasis:string}
type Data={product:Product;priceTiers:PriceTier[];currentTier:PriceTier|null;variantOptions:Variant[];stockInfo:{quantity:number;inStock:boolean;shipsBy:null;basis:string};quote:Quote}
const qty=(s:string)=>{const n=explicitWholesaleHundredths(s,10000);return n!=null&&n>0?n/100:null}
const issueCopy:Record<string,string>={variant_required:'Choose an exact variant to see its current price.',below_current_moq:'Quantity is below today’s minimum order.',above_current_maximum:'Quantity exceeds today’s maximum order.',insufficient_stock:'Quantity exceeds available stock.',invalid_quantity:'Enter a positive quantity up to 10,000 with at most two decimal places.',unsupported_currency:'This listing currency is unsupported.',pricing_unavailable:'The current price is unavailable.'}
export function BulkPricingPage({pageParams:_params}:{pageParams?:Record<string,string>}){
 const {t}=useWebLocale(),{navigate,goBack,pageParams:storeParams}=useNavigationStore(),{user,isAuthenticated}=useAuthStore()
 const params=_params??storeParams??{},productId=params.productId??params.id??''
 const [draft,setDraft]=useState(params.quantity??''),[variantId,setVariantId]=useState(params.variantId??'')
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),[imageFailed,setImageFailed]=useState(false)
 const [adding,setAdding]=useState(false),[addError,setAddError]=useState(''),[ambiguous,setAmbiguous]=useState(false),[receipt,setReceipt]=useState<{quantity:number;unitPrice:number|null;totalPrice:number|null}|null>(null)
 useEffect(()=>{setDraft(params.quantity??'');setVariantId(params.variantId??'');setData(null);setImageFailed(false);setReceipt(null);setAmbiguous(false);setAddError('')},[productId,params.quantity,params.variantId])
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
 const product=data?.product,quote=data?.quote,unit=quote?quote.bundleSize?`bundle (${quote.bundleSize} ${quote.baseUnit})`:quote.unit:''
 const exact=!!quote&&!loading&&!error&&qty(draft)===quote.quantity&&(quote.variantId??'')===variantId&&!quote.issue&&quote.unitPrice!==null&&quote.lineTotal!==null
 const add=async()=>{
  if(!exact||!quote||adding||ambiguous||receipt)return
  if(!isAuthenticated||user?.userType!=='buyer'){setAddError(t('Sign in as a buyer to add products to your cart.'));return}
  setAdding(true);setAddError('')
  try{
   const r=await fetch('/api/cart/bulk',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:[{productId:quote.productId,variantId:quote.variantId,quantity:quote.quantity}]})}),j=await r.json().catch(()=>null)
   if(!r.ok||!j?.success||!Array.isArray(j.results)){if(r.status>=500||!j){setAmbiguous(true);setAddError(t('The cart addition could not be confirmed. Review your current cart before adding again.'))}else setAddError(j?.error||'Cart addition rejected');return}
   const result=j.results.find((x:any)=>x.productId===quote.productId&&(x.variantId??null)===quote.variantId)
   if(result?.status==='rejected'){setAddError(result.reason||'Cart rejected this line.');return}
   if(!result||!['added','merged'].includes(result.status)||!Number.isFinite(result.quantity)){setAmbiguous(true);setAddError(t('The cart addition could not be confirmed. Review your current cart before adding again.'));return}
   const item=(j.data?.suppliers??[]).flatMap((s:any)=>Array.isArray(s.items)?s.items:[]).find((x:any)=>x.productId===quote.productId&&(x.variantId??null)===quote.variantId)
   setReceipt({quantity:result.quantity,unitPrice:typeof item?.unitPrice==='number'?item.unitPrice:null,totalPrice:typeof item?.totalPrice==='number'?item.totalPrice:null})
   if(user?.id)void useCartStore.getState().syncWithApi(user.id)
  }catch{setAmbiguous(true);setAddError(t('The cart addition could not be confirmed. Review your current cart before adding again.'))}
  finally{setAdding(false)}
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
   {receipt&&<section className="rounded-xl border p-4 space-y-2" data-testid="bulk-price-receipt"><h2 className="font-bold">{t('Confirmed cart additions')}</h2><p>{t('Cart quantity')}: {receipt.quantity} {unit} · {t('Actual cart unit price')}: {bdt(receipt.unitPrice)}</p><p>{t('Cart line goods amount')}: {bdt(receipt.totalPrice)}</p><Button className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('View Cart')}</Button></section>}
   {addError&&<p role="alert" className="text-sm text-destructive">{addError}</p>}
   {ambiguous?<Button variant="outline" className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('Review your current cart')}</Button>:!receipt&&<Button className="min-h-11 w-full gap-2" onClick={()=>void add()} disabled={!exact||adding}><ShoppingCart className="h-4 w-4" aria-hidden/>{t(adding?'Submitting…':'Add reviewed lines to cart')}</Button>}
   {product&&<Button variant="outline" className="min-h-11 w-full" onClick={()=>navigate('product-detail',{productId:product.id,variantId})}>{t('View Product')}</Button>}
  </>}
 </div>
}
export default BulkPricingPage
