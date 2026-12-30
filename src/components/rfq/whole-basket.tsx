'use client'

import React, {useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {Label} from '@/components/ui/label'
import {useWebLocale} from '@/lib/web-locale'
import {useRfqFiling,RfqFilingPanel,RfqFilingNote} from '@/components/rfq/recoverable-filing'
import {parseServiceListing,reviewedServiceItem,serviceUnitText} from '@/components/product/use-reviewed-service-item'
import {useAuthStore} from '@/store/auth-store'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {normalizeWholesaleNumber} from '@/lib/wholesale-search-query'
import {parseReviewedSampleItem,sameSampleItem,type SampleItem} from '@/lib/sample-request-terms'
import {offerUnitLabel,sameRfqSku,type RfqOffer,type RfqSku} from '@/lib/rfq-offer'
import {ArrowLeft,Plus,Trash2} from 'lucide-react'

export type BasketOfferLine=RfqOffer & {requestItemId:string}
export type BasketRequestedItem={
 id:string;productName:string;quantity:number;unit:string;specifications?:string|null;
 requestedSku?:RfqSku|null;requestedBaseUnit?:string|null;requestedBundleSize?:number|null
}
export type BasketRequestMode='basket'|'sourcing-basket'
export const isBasketRequest=(mode?:string|null):mode is BasketRequestMode=>mode==='basket'||mode==='sourcing-basket'
export const basketPrice=(value:string):number|null=>{
 // Check the typed digits before JavaScript Number can erase a meaningful fraction.
 return normalizeWholesaleNumber(value)===undefined?null:exactPurchaseQuantity(value)
}
export function basketLineTotal(qty:number,price:number):number|null {
 const product=Math.round(qty*100)*Math.round(price*100),cents=Math.round(product/100)
 return Number.isSafeInteger(product)&&cents>0?cents/100:null
}
export const bdt=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?'৳'+value.toLocaleString('en-US',{maximumFractionDigits:2}):'—'
export function hasWholeBasket(quote:{offerMode?:string|null;lines?:BasketOfferLine[]|null;totalPrice:number},items:BasketRequestedItem[]):boolean {
 if(quote.offerMode!=='basket'||!Array.isArray(quote.lines)||items.length<2||quote.lines.length!==items.length)return false
 const seen=new Set(quote.lines.map(l=>l.requestItemId))
 return seen.size===items.length&&items.every(i=>{const l=quote.lines!.find(l=>l.requestItemId===i.id);return !!l&&l.quantity===i.quantity&&l.unit===i.unit&&(i.requestedSku?sameRfqSku(i.requestedSku,l):l.baseUnit===i.requestedBaseUnit&&l.bundleSize===(i.requestedBundleSize??null))})&&quote.lines.every(l=>Number.isFinite(l.totalPrice)&&l.totalPrice>0)&&Math.round(quote.lines.reduce((s,l)=>s+l.totalPrice,0)*100)===Math.round(quote.totalPrice*100)
}
export function BasketSkuDetails({sku}:{sku:RfqSku}){
 return <div className="min-w-0 break-words space-y-0.5"><p className="text-sm font-semibold">{sku.productName}{sku.productSku?' · '+sku.productSku:''}</p>{sku.variantId&&<p className="text-xs text-muted-foreground">{sku.variantName}: {sku.variantValue}{sku.variantSku?' · '+sku.variantSku:''}</p>}</div>
}
export function BasketRequestLineDetails({item}:{item:BasketRequestedItem}){
 const {t}=useWebLocale()
 return <div className="min-w-0 space-y-1">
  {item.requestedSku?<BasketSkuDetails sku={item.requestedSku}/>:<p className="break-words font-semibold">{item.productName}</p>}
  {item.specifications&&<p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{item.specifications}</p>}
  <p className="text-xs font-medium">{item.quantity.toLocaleString()} {item.requestedSku?offerUnitLabel(item.requestedSku):item.unit==='bundle'&&item.requestedBundleSize?`bundle (${item.requestedBundleSize} ${item.requestedBaseUnit})`:item.unit}</p>
  {!item.requestedSku&&item.requestedBundleSize&&<p className="text-xs text-muted-foreground">{t('Exact pack required')}</p>}
 </div>
}
export function BasketOfferDetails({lines,items,revision,total}:{lines:BasketOfferLine[];items:BasketRequestedItem[];revision:number;total:number}){
 const {t}=useWebLocale(),byId=new Map(lines.map(l=>[l.requestItemId,l]))
 return <section className="rounded-xl border border-border bg-muted/30 p-3 space-y-3" data-testid="rfq-basket-offer">
  <h4 className="font-bold text-sm">{t('Whole-basket quote · revision')} {revision}</h4>
  {items.map((item,index)=>{const l=byId.get(item.id);return l?<div key={item.id} className="border-b border-border pb-2 space-y-1">
   <p className="text-xs text-muted-foreground">{t('Requested line')} {index+1}: {item.productName}</p>
   {item.specifications&&<p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{item.specifications}</p>}
   <BasketSkuDetails sku={l}/>
   <p className="text-xs">{l.quantity.toLocaleString()} {offerUnitLabel(l)} × {bdt(l.pricePerUnit)} / {offerUnitLabel(l)}</p>
   <p className="text-sm font-semibold text-primary">{t('Line subtotal')}: {bdt(l.totalPrice)}</p>
  </div>:null})}
  <div className="flex items-baseline justify-between gap-3"><p className="text-xs font-semibold">{t('Goods subtotal (excludes delivery)')}</p><p className="font-bold text-primary">{bdt(total)}</p></div>
  <p className="text-xs text-muted-foreground">{t('All lines are awarded together. Delivery is arranged separately.')}</p>
 </section>
}

type CatalogVariant={id:string;variantName:string;variantValue:string;sku?:string|null;stockQuantity:number}
type CatalogProduct={id:string;name:string;sku?:string|null;unit:string;bundleSize?:number|null;moq:number;stockQuantity:number;supplierId:string;supplier?:{companyName?:string};variants:CatalogVariant[]}
type BasketDraft={id:string;product:CatalogProduct;variantId:string|null;quantity:string}
const purchaseUnit=(p:CatalogProduct)=>p.bundleSize&&p.bundleSize>1?'bundle':p.unit
const purchaseLabel=(p:CatalogProduct)=>purchaseUnit(p)==='bundle'?`bundle (${p.bundleSize} ${p.unit})`:p.unit
export function CatalogBasketRequest({onBack}:{onBack:()=>void}){
 const {t,language}=useWebLocale(),{isAuthenticated,user}=useAuthStore(),filing=useRfqFiling('basket')
 const [title,setTitle]=useState(''),[description,setDescription]=useState(''),[query,setQuery]=useState(''),[catalog,setCatalog]=useState<CatalogProduct[]>([])
 const [productId,setProductId]=useState(''),[variantId,setVariantId]=useState(''),[lines,setLines]=useState<BasketDraft[]>([])
 const [loading,setLoading]=useState(false),[catalogError,setCatalogError]=useState(''),[retry,setRetry]=useState(0)
 const [error,setError]=useState(''),submitting=filing.busy
 const [refreshing,setRefreshing]=useState(false),[freshNeeded,setFreshNeeded]=useState(false)
 const refreshBasket=async()=>{
  setFreshNeeded(true);setRefreshing(true);setError('')
  try{
   const refreshed=await Promise.all(lines.map(async l=>{
    const resp=await fetch('/api/products/'+encodeURIComponent(l.product.id),{credentials:'include',cache:'no-store'}),j=await resp.json().catch(()=>null)
    if(!resp.ok||!j?.success||!parseServiceListing(j.data,l.product.id))throw Error()
    return {...l,product:j.data as CatalogProduct}
   }))
   setLines(refreshed);setFreshNeeded(false)
  }catch{setError(t('Could not reload the basket listings. Review current catalog terms before sending.'))}
  finally{setRefreshing(false)}
 }
 const supplierId=lines[0]?.product.supplierId,product=catalog.find(p=>p.id===productId)
 useEffect(()=>{
  const controller=new AbortController()
  setLoading(true);setCatalogError('');setProductId('');setVariantId('')
  const timer=setTimeout(async()=>{
   try{
    const params=new URLSearchParams({limit:'40',page:'1',...(query.trim()?{search:query.trim()}:{}),...(supplierId?{supplierId}:{})})
    const r=await fetch('/api/products?'+params,{signal:controller.signal}),j=await r.json()
    if(!r.ok||!Array.isArray(j.data))throw Error(j.error||'Catalog unavailable')
    if(!controller.signal.aborted)setCatalog(j.data.filter((p:CatalogProduct)=>p.id&&p.supplierId&&p.unit&&Array.isArray(p.variants)&&(!supplierId||p.supplierId===supplierId)))
   }catch(e){if(!controller.signal.aborted){setCatalog([]);setCatalogError(e instanceof Error?e.message:'Catalog unavailable')}}
   finally{if(!controller.signal.aborted)setLoading(false)}
  },250)
  return()=>{clearTimeout(timer);controller.abort()}
 },[query,supplierId,retry])
 const add=()=>{
  if(!product||loading||lines.length>=50||product.variants.length>0&&!product.variants.some(v=>v.id===variantId))return
  if(supplierId&&product.supplierId!==supplierId){setError(t('Choose all items from the same supplier.'));return}
  const v=variantId||null,key=JSON.stringify([product.id,v])
  if(lines.some(l=>l.id===key)){setError(t('This SKU is already in your basket. Edit its quantity instead.'));return}
  setLines(prev=>[...prev,{id:key,product,variantId:v,quantity:product.moq>0?String(product.moq):''}]);setProductId('');setVariantId('');setError('')
 }
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();setError('')
  if(!isAuthenticated||user?.userType!=='buyer'){setError(t('Sign in as a buyer to send a quote request.'));return}
  if(lines.length<2||lines.length>50||!title.trim()||!description.trim()||lines.some(l=>basketPrice(l.quantity)===null)){setError(t('Enter a title, description and valid quantities for 2–50 exact SKUs.'));return}
  if(submitting||refreshing||freshNeeded||!filing.ready)return
  const reviewed=lines.map(l=>({l,item:reviewedServiceItem(parseServiceListing(l.product,l.product.id),l.variantId??'')}))
  if(reviewed.some(({item,l})=>!item||!l.variantId&&l.product.variants.length>0)){setFreshNeeded(true);setError(t('Review each current catalog SKU and option before sending.'));return}
  await filing.file({title:title.trim(),description:description.trim(),basketLines:reviewed.map(({l,item})=>({productId:l.product.id,variantId:l.variantId,quantity:basketPrice(l.quantity),unit:item!.unit,expectedItem:item}))},[title.trim(),description.trim(),...reviewed.map(({l,item})=>[item!.productName,item!.productSku,item!.variantSku,l.quantity+' '+serviceUnitText(item!,language==='bn')].filter(Boolean).join(' · '))])
 }
 if(filing.receipt||filing.attempt||filing.invalid)return <RfqFilingPanel filing={filing} onFreshReview={()=>void refreshBasket()}/>
 return <div className="min-h-screen bg-background px-4 py-5 pb-24 md:pb-8 max-w-3xl mx-auto space-y-4">
  <Button variant="ghost" className="min-h-11 px-2 gap-2" onClick={onBack} disabled={submitting}><ArrowLeft className="h-4 w-4" aria-hidden/>{t('Single item or inquiry')}</Button>
  {freshNeeded&&<Button type="button" variant="outline" className="min-h-11" disabled={refreshing} onClick={()=>void refreshBasket()}>{t('Reload basket listings')}</Button>}
  <form onSubmit={submit} className="space-y-4">
   <div><h1 className="text-xl font-bold">{t('Request a catalog basket quote')}</h1><p className="text-sm text-muted-foreground mt-1">{t('Choose 2–50 different exact SKUs from one supplier. Review all negotiated lines together. No inventory is reserved until you place the accepted order.')}</p></div>
   <section className="rounded-xl border bg-card p-4 space-y-3">
    <Label htmlFor="basket-title">{t('Title *')}</Label><Input id="basket-title" value={title} onChange={e=>setTitle(e.target.value)} required maxLength={250} className="min-h-11" disabled={submitting}/>
    <Label htmlFor="basket-description">{t('Description *')}</Label><Textarea id="basket-description" value={description} onChange={e=>setDescription(e.target.value)} required maxLength={10000} disabled={submitting}/>
   </section>
   <section className="rounded-xl border bg-card p-4 space-y-3">
    <h2 className="font-bold">{t('Choose actual catalog products')}</h2>
    {supplierId&&<p className="rounded-lg p-2 bg-muted text-xs">{t('Supplier')}: {lines[0].product.supplier?.companyName||supplierId}</p>}
    <Label htmlFor="basket-search">{t('Search products')}</Label><Input id="basket-search" value={query} onChange={e=>setQuery(e.target.value)} className="min-h-11" disabled={submitting}/>
    {loading?<p role="status" className="text-xs text-muted-foreground">{t('Loading products…')}</p>:catalogError?<div role="alert" className="space-y-2 text-sm text-destructive"><p>{catalogError}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>setRetry(x=>x+1)}>{t('Retry')}</Button></div>:!catalog.length?<p className="text-sm text-muted-foreground">{t('No products found')}</p>:null}
    <Label htmlFor="basket-product">{t('Choose product')}</Label>
    <select id="basket-product" value={productId} onChange={e=>{setProductId(e.target.value);setVariantId('')}} disabled={submitting||loading} className="w-full min-h-11 rounded-lg border bg-background px-2 text-sm">
     <option value="">{t('Select a product')}</option>{catalog.map(p=><option key={p.id} value={p.id}>{p.name} · {p.supplier?.companyName} · {purchaseLabel(p)}</option>)}
    </select>
    {!!product?.variants.length&&<><Label htmlFor="basket-variant">{t('Exact offered variant *')}</Label><select id="basket-variant" value={variantId} onChange={e=>setVariantId(e.target.value)} disabled={submitting} className="w-full min-h-11 rounded-lg border bg-background px-2 text-sm"><option value="">{t('Choose the exact SKU')}</option>{product.variants.map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue} {v.sku?'· '+v.sku:''} ({v.stockQuantity})</option>)}</select></>}
    <Button type="button" variant="outline" className="min-h-11 gap-2 w-full" disabled={!product||loading||submitting||lines.length>=50||!!product.variants.length&&!variantId} onClick={add}><Plus className="h-4 w-4" aria-hidden/>{t('Add exact SKU')}</Button>
   </section>
   <section className="rounded-xl border bg-card p-4 space-y-3">
    <h2 className="font-bold">{t('Requested items')} ({lines.length}/50)</h2>
    {!lines.length&&<p className="text-sm text-muted-foreground">{t('Select at least two different SKUs.')}</p>}
    {lines.map((line,i)=>{const v=line.product.variants.find(v=>v.id===line.variantId);return <fieldset className="rounded-lg border p-3 space-y-2 min-w-0" key={line.id}>
     <legend className="px-1 text-xs font-semibold">{t('Requested line')} {i+1}</legend>
     <p className="text-sm font-bold break-words">{line.product.name}{line.product.sku?' · '+line.product.sku:''}</p>
     {v&&<p className="text-xs break-words">{v.variantName}: {v.variantValue}{v.sku?' · '+v.sku:''}</p>}
     <p className="text-xs text-muted-foreground">{t('Purchase unit')}: {purchaseLabel(line.product)} · {t('Available stock')}: {v?.stockQuantity??line.product.stockQuantity}</p>
     <Label htmlFor={'basket-qty-'+i}>{t('Quantity')} ({purchaseLabel(line.product)})</Label>
     <div className="flex items-center gap-2"><Input id={'basket-qty-'+i} value={line.quantity} inputMode="decimal" className="min-h-11 min-w-0" onChange={e=>setLines(prev=>prev.map(l=>l.id===line.id?{...l,quantity:e.target.value}:l))} disabled={submitting}/><Button type="button" variant="outline" className="min-h-11 min-w-11 shrink-0" aria-label={t('Remove')+': '+line.product.name+(v?' '+v.variantValue:'')} onClick={()=>setLines(prev=>prev.filter(l=>l.id!==line.id))} disabled={submitting}><Trash2 className="h-4 w-4" aria-hidden/></Button></div>
    </fieldset>})}
   </section>
   {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
   <Button type="submit" className="w-full min-h-11" disabled={!filing.ready||submitting||refreshing||freshNeeded||lines.length<2||lines.some(l=>basketPrice(l.quantity)===null)}>{t(submitting?'Submitting…':'Submit basket request')}</Button>
   <RfqFilingNote/>
  </form>
 </div>
}

const sourcingUnits=['pcs','dozen','kg','carton','box','set','bundle','meter','liter','bag']
type SourcingDraft={key:number;productName:string;specifications:string;quantity:string;unit:string;baseUnit:string;bundleSize:string}
const sourceDraft=(key:number):SourcingDraft=>({key,productName:'',specifications:'',quantity:'',unit:'pcs',baseUnit:'pcs',bundleSize:''})
export function SourcingBasketRequest({onBack}:{onBack:()=>void}){
 const {t}=useWebLocale(),{isAuthenticated,user}=useAuthStore(),filing=useRfqFiling('sourcing-basket')
 const [title,setTitle]=useState(''),[description,setDescription]=useState(''),[lines,setLines]=useState<SourcingDraft[]>([sourceDraft(1),sourceDraft(2)])
 const [serial,setSerial]=useState(3),[error,setError]=useState(''),submitting=filing.busy
 const set=(key:number,change:Partial<SourcingDraft>)=>setLines(prev=>prev.map(l=>l.key===key?{...l,...change}:l))
 const valid=lines.length>=2&&lines.length<=50&&lines.every(l=>l.productName.trim()&&l.specifications.trim()&&basketPrice(l.quantity)!==null&&(l.unit!=='bundle'||(basketPrice(l.bundleSize)??0)>1&&l.baseUnit!=='bundle'))
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();setError('')
  if(!isAuthenticated||user?.userType!=='buyer'){setError(t('Sign in as a buyer to send a quote request.'));return}
  if(!valid||!title.trim()||!description.trim()){setError(t('Enter every item requirement, exact purchase unit and quantity.'));return}
  if(submitting||!filing.ready)return
  await filing.file({title:title.trim(),description:description.trim(),sourcingLines:lines.map(l=>({productName:l.productName.trim(),specifications:l.specifications.trim(),quantity:basketPrice(l.quantity),unit:l.unit,baseUnit:l.unit==='bundle'?l.baseUnit:l.unit,bundleSize:l.unit==='bundle'?basketPrice(l.bundleSize):null}))},[title.trim(),description.trim(),...lines.map(l=>l.productName.trim()+' · '+l.specifications.trim()+' · '+l.quantity+' '+(l.unit==='bundle'?'bundle ('+l.bundleSize+' '+l.baseUnit+')':l.unit))])
 }
 if(filing.receipt||filing.attempt||filing.invalid)return <RfqFilingPanel filing={filing}/>
 return <div className="min-h-screen bg-background px-4 py-5 pb-24 md:pb-8 max-w-3xl mx-auto space-y-4">
  <Button variant="ghost" className="min-h-11 px-2 gap-2" onClick={onBack} disabled={submitting}><ArrowLeft className="h-4 w-4" aria-hidden/>{t('Single item or inquiry')}</Button>
  <form onSubmit={submit} className="space-y-4">
   <div><h1 className="text-xl font-bold">{t('Compare supplier sourcing baskets')}</h1><p className="text-sm text-muted-foreground mt-1">{t('Describe 2–50 distinct purchasing requirements. Suppliers offer specific catalog SKUs that you compare. You choose one entire supplier quote, not separate lines.')}</p></div>
   <section className="rounded-xl border bg-card p-4 space-y-3"><Label htmlFor="source-title">{t('Title *')}</Label><Input id="source-title" required maxLength={250} value={title} onChange={e=>setTitle(e.target.value)} className="min-h-11" disabled={submitting}/>
    <Label htmlFor="source-description">{t('Description *')}</Label><Textarea id="source-description" required maxLength={10000} value={description} onChange={e=>setDescription(e.target.value)} disabled={submitting}/>
   </section>
   {lines.map((l,i)=><fieldset className="rounded-xl border bg-card p-4 min-w-0 space-y-3" key={l.key}><legend className="font-semibold px-1">{t('Requested line')} {i+1}</legend>
    <Label htmlFor={'sourcing-product-'+l.key}>{t('Product name *')}</Label><Input id={'sourcing-product-'+l.key} required value={l.productName} maxLength={250} onChange={e=>set(l.key,{productName:e.target.value})} className="min-h-11" disabled={submitting}/>
    <Label htmlFor={'sourcing-spec-'+l.key}>{t('Specifications *')}</Label><Textarea id={'sourcing-spec-'+l.key} required value={l.specifications} maxLength={2000} onChange={e=>set(l.key,{specifications:e.target.value})} disabled={submitting}/>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><div className="space-y-1.5"><Label htmlFor={'sourcing-qty-'+l.key}>{t('Quantity')}</Label><Input id={'sourcing-qty-'+l.key} required inputMode="decimal" value={l.quantity} onChange={e=>set(l.key,{quantity:e.target.value})} className="min-h-11" disabled={submitting}/></div>
     <div className="space-y-1.5"><Label htmlFor={'sourcing-unit-'+l.key}>{t('Purchase unit')}</Label><select id={'sourcing-unit-'+l.key} value={l.unit} onChange={e=>set(l.key,{unit:e.target.value})} className="min-h-11 w-full rounded-lg border bg-background p-2" disabled={submitting}>{sourcingUnits.map(u=><option key={u} value={u}>{u}</option>)}</select></div>
    </div>
    {l.unit==='bundle'&&<div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><div className="space-y-1.5"><Label htmlFor={'sourcing-base-'+l.key}>{t('Units inside each bundle')}</Label><select id={'sourcing-base-'+l.key} value={l.baseUnit} onChange={e=>set(l.key,{baseUnit:e.target.value})} className="min-h-11 w-full rounded-lg border bg-background p-2" disabled={submitting}>{sourcingUnits.filter(u=>u!=='bundle').map(u=><option key={u} value={u}>{u}</option>)}</select></div>
     <div className="space-y-1.5"><Label htmlFor={'sourcing-pack-'+l.key}>{t('Exact pack size')}</Label><Input id={'sourcing-pack-'+l.key} required inputMode="decimal" value={l.bundleSize} onChange={e=>set(l.key,{bundleSize:e.target.value})} className="min-h-11" disabled={submitting}/></div></div>}
    <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={()=>setLines(prev=>prev.filter(x=>x.key!==l.key))} disabled={submitting||lines.length<=2}><Trash2 className="h-4 w-4" aria-hidden/>{t('Remove line')}</Button>
   </fieldset>)}
   <Button type="button" variant="outline" className="min-h-11 gap-2 w-full" onClick={()=>{setLines(prev=>[...prev,sourceDraft(serial)]);setSerial(n=>n+1)}} disabled={submitting||lines.length>=50}><Plus className="h-4 w-4" aria-hidden/>{t('Add requirement')}</Button>
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
   <Button type="submit" className="min-h-11 w-full" disabled={!filing.ready||submitting||!valid}>{t(submitting?'Submitting…':'Submit sourcing basket')}</Button>
   <RfqFilingNote/>
  </form>
 </div>
}

export function reviewFromBasketOffer(l:BasketOfferLine):SampleItem|null{
 const {requestItemId,quantity,pricePerUnit,totalPrice,lineTotalRule,...sku}=l
 return parseReviewedSampleItem({...sku,selection:sku.variantId?'variant':'listing'})
}
export type BasketDraftPrices=Record<string,{price:string;productId:string;variantId:string;ready:boolean;review?:SampleItem|null}>
export function basketQuotePayload(mode:BasketRequestMode,items:BasketRequestedItem[],draft:BasketDraftPrices){
 if(items.length<2||items.length>50)return null
 const sourcing=mode==='sourcing-basket',seen=new Set<string>()
 const result:{requestItemId:string;pricePerUnit:number;offeredProductId?:string;offeredVariantId?:string|null;expectedItem?:SampleItem}[]=[]
 let totalCents=0
 for(const item of items){
  const line=draft[item.id],price=basketPrice(line?.price??'')
  if(price===null||(!sourcing&&!item.requestedSku)||sourcing&&(!line?.ready||!line.productId||!line.review||line.review.productId!==line.productId||line.review.variantId!==(line.variantId||null)))return null
  const subtotal=basketLineTotal(item.quantity,price)
  if(subtotal===null||!Number.isSafeInteger(totalCents+Math.round(subtotal*100)))return null
  totalCents+=Math.round(subtotal*100)
  if(sourcing){const key=JSON.stringify([line.productId,line.variantId||null]);if(seen.has(key))return null;seen.add(key)}
  result.push({requestItemId:item.id,pricePerUnit:price,...(sourcing?{offeredProductId:line.productId,offeredVariantId:line.variantId||null,expectedItem:line.review!}:{})})
 }
 return {lines:result,total:totalCents/100}
}
type SellerProduct=CatalogProduct & {isApproved:boolean;isActive:boolean}
const matchesPack=(p:SellerProduct,item:BasketRequestedItem)=>purchaseUnit(p)===item.unit&&p.unit===item.requestedBaseUnit&&(p.bundleSize&&p.bundleSize>1?p.bundleSize:null)===(item.requestedBundleSize??null)
export function BasketQuoteEditor({mode,items,draft,onDraft,disabled,stale=false,onRefreshed}:{stale?:boolean;onRefreshed?:()=>void;mode:BasketRequestMode;items:BasketRequestedItem[];draft:BasketDraftPrices;onDraft:React.Dispatch<React.SetStateAction<BasketDraftPrices>>;disabled:boolean}){
 const {t}=useWebLocale(),sourcing=mode==='sourcing-basket'
 const [query,setQuery]=useState(''),[catalog,setCatalog]=useState<SellerProduct[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0)
 const [refreshing,setRefreshing]=useState(false),refreshOp=useRef(0)
 useEffect(()=>()=>{refreshOp.current++},[])
 const pinnedKey=Object.values(draft).map(d=>d.productId).filter(Boolean).sort().join(',')
 // Keep actual selected products when a seller searches for another line. Recheck
 // every quoted product/variant's exact pack against the API on the server.
 useEffect(()=>{
  if(!sourcing)return
  const controller=new AbortController()
  setLoading(true);setError('')
  const timer=setTimeout(async()=>{try{
   const params=new URLSearchParams({status:'approved',limit:'40',page:'1',...(query.trim()?{search:query.trim()}:{})})
   const res=await fetch('/api/supplier/products?'+params,{credentials:'include',signal:controller.signal}),j=await res.json()
   if(!res.ok||!Array.isArray(j.data?.items))throw Error(j.error||'Could not load your approved catalog.')
   let rows:SellerProduct[]=j.data.items
   for(const id of [...new Set(pinnedKey.split(',').filter(Boolean))])if(!rows.some(p=>p.id===id)){
    const r=await fetch('/api/supplier/products/'+encodeURIComponent(id),{credentials:'include',signal:controller.signal}),one=await r.json().catch(()=>null)
    if(r.ok&&one?.data)rows.push(one.data)
   }
   if(!controller.signal.aborted)setCatalog(rows.filter(p=>p?.isActive&&p?.isApproved&&Array.isArray(p.variants)))
  }catch(e){if(!controller.signal.aborted){setCatalog([]);setError(e instanceof Error?e.message:'Could not load your approved catalog.')}}
  finally{if(!controller.signal.aborted)setLoading(false)}},250)
  return()=>{clearTimeout(timer);controller.abort()}
 },[sourcing,query,retry,pinnedKey])
 useEffect(()=>{
  if(!sourcing)return
  onDraft(prev=>{let changed=false;const next={...prev};for(const item of items){
   const d=prev[item.id];if(!d)continue
   const p=catalog.find(p=>p.id===d.productId),v=p?.variants.find(v=>v.id===d.variantId)
   const current=p?reviewedServiceItem(parseServiceListing(p,p.id),d.variantId||''):null
   const review=d.review??current
   const ready=!stale&&!loading&&!refreshing&&!!p&&!!review&&!!current&&sameSampleItem(review,current)&&matchesPack(p,item)&&item.quantity<=p.stockQuantity&&(!p.variants.length?!d.variantId:!!v&&item.quantity<=v.stockQuantity)
   if(d.ready!==ready||(!d.review&&!!review)){next[item.id]={...d,ready,review};changed=true}
  }return changed?next:prev})
 },[sourcing,catalog,items,onDraft,draft,stale,loading,refreshing])
 const refreshSelections=async()=>{
  if(disabled||refreshing||loading)return
  const seq=++refreshOp.current,ids=[...new Set(Object.values(draft).map(d=>d.productId).filter(Boolean))]
  setRefreshing(true);setError('')
  try{
   const fresh:SellerProduct[]=[]
   for(let i=0;i<ids.length;i+=5){
    const group=await Promise.all(ids.slice(i,i+5).map(async id=>{
     const r=await fetch('/api/supplier/products/'+encodeURIComponent(id),{credentials:'include',cache:'no-store'})
     if(r.status===404)return null
     const j=await r.json().catch(()=>null)
     if(!r.ok||!j?.success||j.data?.id!==id||!Array.isArray(j.data.variants))throw Error()
     return j.data.isActive&&j.data.isApproved?j.data as SellerProduct:null
    }));fresh.push(...group.filter((p):p is SellerProduct=>!!p))
   }
   if(seq!==refreshOp.current)return
   setCatalog(prev=>[...prev.filter(p=>!ids.includes(p.id)),...fresh]);onRefreshed?.()
  }catch{if(seq===refreshOp.current)setError(t('The selected catalog lines could not be refreshed. Nothing was quoted.'))}
  finally{if(seq===refreshOp.current)setRefreshing(false)}
 }
 const update=(id:string,change:Partial<BasketDraftPrices[string]>)=>onDraft(prev=>({...prev,[id]:{...(prev[id]??{price:'',productId:'',variantId:'',ready:false}),...change}}))
 const calculated=basketQuotePayload(mode,items,draft)
 return <section className="space-y-3" data-testid="rfq-basket-quote-editor"><h3 className="text-sm font-bold">{t('Price every requested line in BDT')}</h3><p className="text-xs text-muted-foreground">{t('The complete quoted basket is reviewed and accepted together. Prices exclude delivery.')}</p>
  {sourcing&&stale&&<div role="alert" className="rounded-lg border p-3 space-y-2"><p className="text-sm">{t('A selected SKU changed. Reload the selected lines before sending the whole quote.')}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>void refreshSelections()} disabled={disabled||refreshing||loading}>{t('Reload selected catalog lines')}</Button></div>}
  {sourcing&&<div className="space-y-1.5"><Label htmlFor="basket-owned-search">{t('Search your approved listings')}</Label><Input id="basket-owned-search" value={query} onChange={e=>setQuery(e.target.value)} className="min-h-11" disabled={disabled}/>
   {loading&&<p role="status" className="text-xs text-muted-foreground">{t('Loading your approved listings…')}</p>}{error&&<div role="alert" className="text-sm text-destructive"><p>{error}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>setRetry(n=>n+1)}>{t('Retry')}</Button></div>}
  </div>}
  {items.map((item,i)=>{const d=draft[item.id]??{price:'',productId:'',variantId:'',ready:false},p=catalog.find(p=>p.id===d.productId),current=p?reviewedServiceItem(parseServiceListing(p,p.id),d.variantId||''):null,price=basketPrice(d.price),total=price===null?null:basketLineTotal(item.quantity,price);return <fieldset key={item.id} className="rounded-xl border p-3 min-w-0 space-y-2">
   <legend className="font-semibold px-1">{t('Requested line')} {i+1}</legend><BasketRequestLineDetails item={item}/>
   {sourcing&&<><Label htmlFor={'basket-offer-product-'+i}>{t('Exact offered listing *')}</Label><select id={'basket-offer-product-'+i} value={d.productId} onChange={e=>update(item.id,{productId:e.target.value,variantId:'',ready:false,review:null})} disabled={disabled||loading} className="w-full min-h-11 rounded-lg border bg-background p-2 text-sm">
    <option value="">{t('Choose your matching SKU')}</option>{catalog.filter(p=>matchesPack(p,item)).map(p=><option key={p.id} value={p.id}>{p.name}{p.sku?' · '+p.sku:''} · {purchaseLabel(p)}</option>)}
   </select>{!!p?.variants.length&&<><Label htmlFor={'basket-offer-variant-'+i}>{t('Exact offered variant *')}</Label><select id={'basket-offer-variant-'+i} value={d.variantId} onChange={e=>update(item.id,{variantId:e.target.value,ready:false,review:null})} disabled={disabled||loading} className="w-full min-h-11 rounded-lg border bg-background p-2 text-sm"><option value="">{t('Choose the exact SKU')}</option>{p.variants.map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue}{v.sku?' · '+v.sku:''} ({v.stockQuantity})</option>)}</select></>}
    {!stale&&!!d.review&&current&&!sameSampleItem(d.review,current)&&<div role="alert" className="border rounded-lg p-2 text-xs space-y-2 break-words"><p>{t('Previously reviewed SKU')}: {d.review.productName} · {d.review.variantSku??d.review.productSku} {d.review.variantValue} · {offerUnitLabel(d.review)}</p><p>{t('Current catalog SKU')}: {current.productName} · {current.variantSku??current.productSku} {current.variantValue} · {offerUnitLabel(current)}</p><Button variant="outline" type="button" className="min-h-11" disabled={disabled||loading||refreshing} onClick={()=>update(item.id,{review:current,ready:false})}>{t('Use this current selection')}</Button></div>}
    {d.productId&&!d.ready&&!loading&&<p className="text-xs text-destructive">{t('Choose an exact matching pack and available variant.')}</p>}
    <p className="text-xs text-muted-foreground">{t('The buyer reviews the actual listed product against their specifications.')}</p>
   </>}
   <Label htmlFor={'basket-unit-price-'+i}>{t('Price per unit')} ({item.requestedSku?offerUnitLabel(item.requestedSku):item.unit}) · BDT</Label><Input id={'basket-unit-price-'+i} inputMode="decimal" value={d.price} onChange={e=>update(item.id,{price:e.target.value})} disabled={disabled} className="min-h-11"/>
   {total!==null&&<p className="font-semibold text-sm">{t('Line subtotal')}: {bdt(total)}</p>}
  </fieldset>})}
  {calculated&&<p className="font-bold text-sm text-primary">{t('Goods subtotal (excludes delivery)')}: {bdt(calculated.total)}</p>}
 </section>
}
