'use client'

import React,{useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Label} from '@/components/ui/label'
import {useNavigationStore} from '@/store/navigation-store'
import {useCartStore} from '@/store/cart-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {parseReviewedSampleItem,type SampleItem} from '@/lib/sample-request-terms'
import {isUsableReviewedPurchaseBasis} from '@/lib/purchase-basis-precondition'
import {serviceUnitText} from '@/components/product/use-reviewed-service-item'
import {explicitWholesaleHundredths} from '@/lib/explicit-wholesale-decimal'
import {bdt} from '@/components/rfq/whole-basket'
import {ArrowLeft,Package,ShoppingCart,Trash2} from 'lucide-react'

type Option={
 productId:string;variantId:string|null;supplierId:string;supplierName:string;productName:string;slug:string;thumbnailUrl:string|null;
 productSku:string|null;variantSku:string|null;variantName:string|null;variantValue:string|null;matchedBy:'product_sku'|'variant_sku';
 unit:string;baseUnit:string;bundleSize:number|null;currency:string;purchaseBasisKnown:boolean;moq:number;maxOrderQty:number|null;availableStock:number
}
type Quote=Option & {quantity:number;unitPrice:number|null;priceSource:string|null;lineTotal:number|null;issue:string|null}
type Lookup={querySku:string;state:'choose'|'resolved';options:Option[];line:Quote|null;page:number;pageSize:number;hasMore:boolean;pricingBasis:string}
type Row={sku:string;line:Quote;draft:string;reviewing:boolean;error:string;resultReason?:string|null}
type Result={productId:string;variantId:string|null;status:'added'|'merged'|'rejected';quantity:number;previousQuantity?:number;reason?:string;details?:{code?:string;field?:string}}
type Confirmed={row:Row;result:Result;unitPrice:number|null;lineTotal:number|null;currentUnit:{unit:string;baseUnit:string;bundleSize:number|null}|null}
const keyOf=(x:{productId:string;variantId:string|null})=>JSON.stringify([x.productId,x.variantId])
function reviewed(x:Option):SampleItem|null{
 if(x.purchaseBasisKnown!==true)return null
 return parseReviewedSampleItem({productId:x.productId,productName:x.productName,productSku:x.productSku,supplierId:x.supplierId,variantId:x.variantId,variantName:x.variantName,variantValue:x.variantValue,variantSku:x.variantSku,unit:x.unit,baseUnit:x.baseUnit,bundleSize:x.bundleSize,selection:x.variantId?'variant':'listing'})
}
const unitPriceText=(p:number|null,locale:string)=>p!==null&&Number.isFinite(p)?'৳'+p.toLocaleString(locale,{maximumFractionDigits:20}):'—'
const quantity=(s:string)=>{const n=explicitWholesaleHundredths(s,10000);return n!=null&&n>0?n/100:null}
const issues:Record<string,string>={
 below_current_moq:'Quantity is below today’s minimum order.',above_current_maximum:'Quantity exceeds today’s maximum order.',insufficient_stock:'Quantity exceeds available stock.',
 unverified_purchase_basis:'The catalog purchasing unit is not verified. Ask the seller to clarify it.',invalid_quantity:'Enter a positive quantity up to 10,000 with at most two decimal places.',unsupported_currency:'This listing currency is unsupported.',pricing_unavailable:'The current price is unavailable.'
}
async function lookup(sku:string,rawQty:string,selected?:Option,page=1,signal?:AbortSignal):Promise<Lookup>{
 const q=new URLSearchParams({sku, ...(rawQty.trim()?{quantity:String(quantity(rawQty)??rawQty.trim())}:{}),...(selected?{productId:selected.productId,supplierId:selected.supplierId,...(selected.variantId?{variantId:selected.variantId}:{})}:{}),...(page>1?{page:String(page)}:{})})
 const res=await fetch('/api/products/by-sku?'+q.toString(),{cache:'no-store',signal}),j=await res.json().catch(()=>null)
 if(!res.ok||!j?.success||!j.data||!['choose','resolved'].includes(j.data.state))throw Error(j?.error||'Exact SKU lookup unavailable.')
 return j.data
}
export function QuickOrderPage(){
 const {t,language}=useWebLocale(),{navigate,goBack}=useNavigationStore(),{isAuthenticated,user}=useAuthStore()
 const locale=language==='bn'?'bn-BD':'en-BD'
 const unit=(x:Option)=>x.purchaseBasisKnown===true?serviceUnitText(x,language==='bn'):t('Not recorded')
 const [sku,setSku]=useState(''),[initialQty,setInitialQty]=useState(''),[options,setOptions]=useState<Lookup|null>(null)
 const [query,setQuery]=useState<{sku:string;qty:string}|null>(null),[looking,setLooking]=useState(false),[lookupError,setLookupError]=useState('')
 const [rows,setRows]=useState<Row[]>([]),[adding,setAdding]=useState(false),[addError,setAddError]=useState(''),[ambiguous,setAmbiguous]=useState(false),[receipt,setReceipt]=useState<Confirmed[]>([])
 const pending=useRef<Record<string,{timer?:ReturnType<typeof setTimeout>;controller?:AbortController;version:number}>>({})
 useEffect(()=>()=>Object.values(pending.current).forEach(p=>{if(p.timer)clearTimeout(p.timer);p.controller?.abort()}),[])
 const ready=rows.length>0&&rows.length<=50&&rows.every(r=>!r.reviewing&&!r.error&&!r.resultReason&&!r.line.issue&&!!reviewed(r.line)&&r.line.currency==='BDT'&&r.line.unitPrice!==null&&r.line.lineTotal!==null&&quantity(r.draft)===r.line.quantity)
 const subtotal=ready?rows.reduce((s,r)=>s+Math.round(r.line.lineTotal!*100),0)/100:null
 const resolved=(code:string,d:Lookup)=>{
  if(d.state!=='resolved'||!d.line)return false
  const line=d.line,id=keyOf(line)
  if(rows.some(r=>keyOf(r.line)===id)){setLookupError(t('This exact SKU and variant are already selected. Edit its quantity below.'));return false}
  if(rows.length>=50){setLookupError(t('Quick Order supports at most 50 selected lines.'));return false}
  setRows(prev=>[...prev,{sku:code,line,draft:String(line.quantity),reviewing:false,error:''}]);setOptions(null);setQuery(null);setSku('');setInitialQty('');setLookupError('');setReceipt([])
  return true
 }
 const search=async(e?:React.FormEvent)=>{
  e?.preventDefault();const code=sku.trim()
  if(!code||looking||adding)return
  if(initialQty.trim()&&quantity(initialQty)===null){setLookupError(t(issues.invalid_quantity));return}
  setLooking(true);setLookupError('');setOptions(null);setQuery({sku:code,qty:initialQty})
  try{
   const d=await lookup(code,initialQty)
   if(d.state==='choose')setOptions(d)
   else resolved(code,d)
  }catch(e){setLookupError(e instanceof Error?e.message:'Exact SKU lookup unavailable.')}
  finally{setLooking(false)}
 }
 const choose=async(option:Option)=>{
  if(!query||looking||adding)return
  setLooking(true);setLookupError('')
  try{const d=await lookup(query.sku,query.qty,option)
   if(d.state!=='resolved'||!d.line||keyOf(d.line)!==keyOf(option))throw Error(t('The exact catalog selection could not be verified. Search again.'))
   resolved(query.sku,d)
  }catch(e){setLookupError(e instanceof Error?e.message:'Exact SKU lookup unavailable.')}
  finally{setLooking(false)}
 }
 const more=async()=>{
  if(!query||!options?.hasMore||looking)return
  setLooking(true);setLookupError('')
  try{
   const d=await lookup(query.sku,query.qty,undefined,options.page+1)
   if(d.state!=='choose')throw Error(t('The exact catalog selection could not be verified. Search again.'))
   setOptions({...d,options:[...options.options,...d.options.filter(o=>!options.options.some(x=>keyOf(x)===keyOf(o)))]})
  }catch(e){setLookupError(e instanceof Error?e.message:'Exact SKU lookup unavailable.')}
  finally{setLooking(false)}
 }
 const reviewRow=(row:Row,raw:string)=>{
  const id=keyOf(row.line),old=pending.current[id];if(old?.timer)clearTimeout(old.timer);old?.controller?.abort()
  const v=(old?.version??0)+1,op={version:v,controller:undefined as AbortController|undefined,timer:undefined as ReturnType<typeof setTimeout>|undefined}
  pending.current[id]=op
  const n=quantity(raw)
  setRows(prev=>prev.map(r=>keyOf(r.line)===id?{...r,draft:raw,reviewing:n!==null,error:n===null?t(issues.invalid_quantity):'',resultReason:null}:r))
  setAddError('')
  if(n===null)return
  op.timer=setTimeout(async()=>{
   const c=new AbortController();op.controller=c
   try{
    const d=await lookup(row.sku,raw,row.line,1,c.signal)
    if(!d.line||d.state!=='resolved'||keyOf(d.line)!==id)throw Error(t('The exact catalog selection could not be verified. Search again.'))
    if(pending.current[id]?.version===v&&!c.signal.aborted)setRows(prev=>prev.map(r=>keyOf(r.line)===id?{...r,line:d.line!,reviewing:false,error:''}:r))
   }catch(e){if(pending.current[id]?.version===v&&!c.signal.aborted)setRows(prev=>prev.map(r=>keyOf(r.line)===id?{...r,reviewing:false,error:e instanceof Error?e.message:'Exact SKU lookup unavailable.'}:r))}
  },350)
 }
 const remove=(id:string)=>{const p=pending.current[id];if(p?.timer)clearTimeout(p.timer);p?.controller?.abort();delete pending.current[id];setRows(prev=>prev.filter(r=>keyOf(r.line)!==id))}
 const add=async()=>{
  if(!ready||adding||ambiguous)return
  if(!isAuthenticated||user?.userType!=='buyer'){setAddError(t('Sign in as a buyer to add products to your cart.'));return}
  setAdding(true);setAddError('');setReceipt([])
  try{
   const res=await fetch('/api/cart/bulk',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:rows.map(r=>({productId:r.line.productId,variantId:r.line.variantId,quantity:r.line.quantity,expectedItem:reviewed(r.line),expectedUnitPrice:r.line.unitPrice,expectedCurrency:r.line.currency}))})}),j=await res.json().catch(()=>null)
   if(!res.ok||!j?.success||!Array.isArray(j.results)){
    if(res.status>=500||!j){setAmbiguous(true);setAddError(t('The cart addition could not be confirmed. Review your current cart before adding again.'))}
    else setAddError(j?.error||'Cart addition rejected')
    return
   }
   const resultMap=new Map<string,Result>(j.results.map((r:Result)=>[keyOf(r),r]))
   if(resultMap.size!==rows.length||rows.some(r=>{const v=resultMap.get(keyOf(r.line));return !v||!['added','merged','rejected'].includes(v.status)||!Number.isFinite(v.quantity)})){setAmbiguous(true);setAddError(t('The cart addition could not be confirmed. Review your current cart before adding again.'));return}
   const actual=(j.data?.suppliers??[]).flatMap((s:any)=>Array.isArray(s.items)?s.items:[]),accepted:Confirmed[]=[]
   for(const row of rows){const result=resultMap.get(keyOf(row.line))!
    if(result.status==='added'||result.status==='merged'){const l=actual.find((x:any)=>x.productId===row.line.productId&&(x.variantId??null)===row.line.variantId);const basis=l?.product&&{unit:l.product.unit,bundleSize:l.product.bundleSize},quoted=isUsableReviewedPurchaseBasis(basis)&&l.product.currency==='BDT'&&typeof l.unitPrice==='number'&&Number.isFinite(l.unitPrice)&&l.unitPrice>0
     const size=quoted&&typeof basis.bundleSize==='number'&&basis.bundleSize>1?basis.bundleSize:null
     accepted.push({row,result,unitPrice:quoted?l.unitPrice:null,lineTotal:quoted&&typeof l.totalPrice==='number'?l.totalPrice:null,currentUnit:quoted?{unit:size===null?basis.unit:'bundle',baseUnit:basis.unit,bundleSize:size}:null})}
   }
   setReceipt(accepted)
   setRows(prev=>prev.filter(row=>resultMap.get(keyOf(row.line))?.status==='rejected').map(row=>({...row,resultReason:resultMap.get(keyOf(row.line))?.details?.code==='cart_review_changed'?t('The reviewed SKU, pack or stand-alone price changed. Review the current line before adding it.'):resultMap.get(keyOf(row.line))?.reason||'Cart rejected this line.'})))
   if(user?.id)void useCartStore.getState().syncWithApi(user.id)
   if(accepted.length===0)setAddError(t('No selected lines were added. Review the rejected reasons.'))
  }catch{setAmbiguous(true);setAddError(t('The cart addition could not be confirmed. Review your current cart before adding again.'))}
  finally{setAdding(false)}
 }
 return <div className="min-h-screen bg-background pb-24 md:pb-8 px-4 py-5 max-w-3xl mx-auto space-y-4">
  <Button variant="ghost" onClick={goBack} className="min-h-11 px-2 gap-2"><ArrowLeft className="h-4 w-4" aria-hidden/>{t('Back')}</Button>
  <div><h1 className="text-xl font-bold">{t('Quick Order')}</h1><p className="text-sm text-muted-foreground mt-1">{t('Enter an exact seller SKU. Compare matching listings and variants, then review quantities and cart prices. No order is placed here.')}</p></div>
  <form onSubmit={search} className="rounded-xl border bg-card p-4 space-y-3">
   <Label htmlFor="quick-sku">{t('Exact SKU')}</Label><Input id="quick-sku" value={sku} onChange={e=>{setSku(e.target.value);setOptions(null);setQuery(null);setLookupError('')}} maxLength={100} disabled={looking||adding||ambiguous} className="min-h-11" placeholder={t('Enter product or variant SKU')}/>
   <Label htmlFor="quick-quantity">{t('Quantity (optional)')}</Label><Input id="quick-quantity" inputMode="decimal" value={initialQty} onChange={e=>{setInitialQty(e.target.value);setOptions(null);setQuery(null)}} className="min-h-11" disabled={looking||adding||ambiguous}/>
   <p className="text-xs text-muted-foreground">{t('Leave quantity blank to use the listing’s actual minimum order.')}</p>
   <Button type="submit" className="min-h-11 w-full" disabled={!sku.trim()||looking||adding||ambiguous}>{t(looking?'Loading…':'Find exact SKU')}</Button>
   {lookupError&&<p role="alert" className="text-sm text-destructive break-words">{lookupError}</p>}
   {options&&<section className="space-y-2" data-testid="quick-sku-options"><h2 className="font-bold">{t('Choose the exact listing and variant')}</h2><p className="text-xs text-muted-foreground">{t('The code matches more than one buying option. No seller or variant has been selected automatically.')}</p>
    {options.options.map(o=><article key={keyOf(o)} className="rounded-lg border p-3 space-y-2">
     <h3 className="text-sm font-semibold break-words">{o.productName}</h3><p className="text-xs text-muted-foreground break-words">{o.supplierName} · {o.variantName&&o.variantValue?o.variantName+': '+o.variantValue+' · ':''}{o.variantSku??o.productSku??''}</p>
     <p className="text-xs">{t('Purchase unit')}: {unit(o)} · {t('MOQ')}: {o.moq} · {t('Available stock')}: {o.availableStock}</p>
     <Button type="button" variant="outline" className="min-h-11 w-full" onClick={()=>void choose(o)} disabled={looking}>{t('Choose this option')}</Button>
    </article>)}
    {options.hasMore&&<Button type="button" variant="outline" className="min-h-11 w-full" disabled={looking} onClick={()=>void more()}>{t('Load more options')}</Button>}
   </section>}
  </form>
  <section className="space-y-3">
   <h2 className="font-bold">{t('Selected lines')} ({rows.length}/50)</h2>
   {rows.length===0&&<div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground text-center"><Package className="h-8 w-8 mx-auto mb-2" aria-hidden/>{t('Enter an exact SKU to get started.')}</div>}
   {rows.map((row,i)=>{const l=row.line,id=keyOf(l),stale=quantity(row.draft)!==l.quantity;return <article key={id} className="rounded-xl border bg-card p-3 sm:p-4 space-y-3 min-w-0" data-testid="quick-order-line">
    <div className="flex justify-between items-start gap-2"><div className="min-w-0"><h3 className="font-semibold text-sm break-words">{l.productName}</h3><p className="text-xs text-muted-foreground break-words">{l.supplierName} · {l.variantName&&l.variantValue?l.variantName+': '+l.variantValue+' · ':''}{l.variantSku??l.productSku??row.sku}</p></div>
     <Button variant="outline" className="min-h-11 min-w-11 shrink-0" aria-label={t('Remove')+': '+l.productName+(l.variantValue?' '+l.variantValue:'')} onClick={()=>remove(id)} disabled={adding||ambiguous}><Trash2 className="h-4 w-4" aria-hidden/></Button></div>
    <p className="text-xs text-muted-foreground">{t('Purchase unit')}: {unit(l)} · {t('MOQ')}: {l.moq} · {t('Available stock')}: {l.availableStock}{l.maxOrderQty!=null?' · '+t('Maximum')+': '+l.maxOrderQty:''}</p>
    <Label htmlFor={'quick-line-quantity-'+i}>{t('Quantity')} ({unit(l)})</Label><Input id={'quick-line-quantity-'+i} inputMode="decimal" value={row.draft} onChange={e=>reviewRow(row,e.target.value)} disabled={adding||ambiguous} className="min-h-11"/>
    {row.reviewing?<p role="status" className="text-xs text-muted-foreground">{t('Checking current price…')}</p>:row.error?<p role="alert" className="text-xs text-destructive">{row.error}</p>:stale?<p className="text-xs text-muted-foreground">{t('Current quantity has not been reviewed.')}</p>:l.issue?<p role="status" className="text-xs text-destructive">{t(issues[l.issue]??'Current pricing unavailable.')}</p>:<div className="flex flex-wrap items-baseline justify-between gap-2 border-t pt-2 text-sm"><p>{unitPriceText(l.unitPrice,locale)} / {unit(l)}{l.priceSource&&<span className="block mt-1 text-xs text-muted-foreground">{t(l.priceSource==='tier'?'Volume tier':l.priceSource==='variant_override'?'Variant price':'Base price')}</span>}</p><p className="font-bold text-primary">{t('Line subtotal')}: {bdt(l.lineTotal)}</p></div>}
    {row.error&&quantity(row.draft)!==null&&<Button variant="outline" className="min-h-11" disabled={adding||ambiguous} onClick={()=>reviewRow(row,row.draft)}>{t('Retry current lookup')}</Button>}
    {row.resultReason&&<div role="alert" className="space-y-2"><p className="text-xs text-destructive">{row.resultReason}</p><Button variant="outline" className="min-h-11" disabled={adding||ambiguous} onClick={()=>reviewRow(row,row.draft)}>{t('Review quantity again')}</Button></div>}
   </article>})}
  </section>
  {receipt.length>0&&<section className="rounded-xl border bg-card p-4 space-y-3" data-testid="quick-order-cart-result"><h2 className="font-bold">{t('Confirmed cart additions')} ({receipt.length})</h2>
   {receipt.map(x=><article key={keyOf(x.row.line)} className="border-b pb-2 space-y-1 text-sm"><p className="font-semibold break-words">{x.row.line.productName}{x.row.line.variantValue?' · '+x.row.line.variantValue:''}</p>
    <p className="text-xs">{t(x.result.status)} · {t('Cart quantity')}: {x.result.quantity} {unit(x.row.line)}</p><p className="text-xs">{t('Actual cart unit price')}: {unitPriceText(x.unitPrice,locale)}{x.currentUnit?' / '+serviceUnitText(x.currentUnit,language==='bn'):''} · {t('Cart line goods amount')}: {bdt(x.lineTotal)}</p>
   </article>)}
   <Button className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('View Cart')}</Button>
  </section>}
  {addError&&<p role="alert" className="rounded-lg border p-3 text-sm text-destructive break-words">{addError}</p>}
  {ambiguous?<Button variant="outline" className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('Review your current cart')}</Button>:<section className="rounded-xl border bg-card p-4 space-y-3">
    <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{t('Current selected goods subtotal')}</span><span className="font-bold text-primary">{subtotal===null?'—':bdt(subtotal)}</span></div><p className="text-xs text-muted-foreground">{t('These are current selected-quantity prices before cart merges, checkout discounts or delivery.')}</p>
    <Button onClick={()=>void add()} className="min-h-11 w-full gap-2" disabled={!ready||adding}><ShoppingCart className="h-4 w-4" aria-hidden/>{t(adding?'Submitting…':'Add reviewed lines to cart')}</Button>
   </section>}
 </div>
}
export default QuickOrderPage
