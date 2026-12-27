'use client'

import React,{useEffect,useMemo,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Label} from '@/components/ui/label'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useCartStore} from '@/store/cart-store'
import {useWebLocale} from '@/lib/web-locale'
import {bdt} from '@/components/rfq/whole-basket'
import {explicitWholesaleHundredths} from '@/lib/explicit-wholesale-decimal'
import {ArrowLeft,ShoppingCart} from 'lucide-react'
type Terms={name:string;productSku:string|null;variantSku:string|null;variant:string|null;unit:string;baseUnit:string;bundleSize:number|null}
type Historic=Terms & {quantity:number;unitPrice:number;totalPrice:number}
type Current=Terms & {productId:string;variantId:string|null;supplierId:string;currency:string;moq:number;maxOrderQty:number|null;availableStock:number}
type Line={
 orderItemId:string;productId:string;variantId:string|null;selectedQuantity:number;historical:Historic|null;current:Current|null;issue:string|null;
 cartQuantity:number;mergedQuantity:number;unitPrice:number|null;priceSource:string|null;previousCartLineTotal:number|null;mergedCartLineTotal:number|null;cartGoodsDelta:number|null
}
type Preview={orderId:string;orderNumber:string;ready:boolean;reviewKey:string|null;lines:Line[];selectionLimit:number;currency:string;pricingBasis:string}
type Selected={orderItemId:string;quantity:number}
type Operation={items:Selected[];reviewKey:string;operationKey:string}
type Receipt={orderId:string;cartId:string;items:{orderItemId:string;cartItemId:string;addedQuantity:number;cartQuantity:number;reviewedUnitPrice:number}[]}
type Draft=Record<string,{selected:boolean;quantity:string}>
const units=(x:Terms)=>x.bundleSize?`bundle (${x.bundleSize} ${x.baseUnit})`:x.unit
const qty=(v:string)=>{const n=explicitWholesaleHundredths(v,10000);return n!=null&&n>0?n/100:null}
const issues:Record<string,string>={
 original_pack_not_verified:'The historical purchase unit or pack cannot be verified. Do not repeat this line.',
 listing_unavailable:'This original listing is unavailable.',
 supplier_changed:'The original supplier changed. No substitute is added.',
 sku_or_variant_changed:'The original SKU or variant changed.',
 purchase_pack_changed:'The purchase unit or pack changed.',
 unsupported_currency:'The current listing currency is unsupported.',
 duplicate_selected_sku:'More than one selected line has the same exact SKU. Select one and enter the desired quantity.',
 ambiguous_cart_line:'An existing cart line cannot be safely reconciled.',
 invalid_quantity:'Enter a positive quantity up to 10,000 with at most two decimal places.',
 below_current_moq:'This quantity is below today’s minimum order.',
 above_current_maximum:'The combined cart quantity exceeds today’s maximum.',
 insufficient_current_stock:'The combined cart quantity exceeds available stock.',
 pricing_unavailable:'Current pricing cannot be verified.',
}
function storedOperation(key:string):Operation|null{
 try{const raw=sessionStorage.getItem(key);if(!raw)return null;const v=JSON.parse(raw)
  return /^[a-f0-9]{64}$/.test(v.reviewKey)&&typeof v.operationKey==='string'&&Array.isArray(v.items)&&v.items.length>0&&v.items.length<=50&&v.items.every((i:Selected)=>typeof i.orderItemId==='string'&&typeof i.quantity==='number'&&qty(String(i.quantity))!==null)?v:null
 }catch{return null}
}
function saveOperation(key:string,value:Operation|null){try{if(value)sessionStorage.setItem(key,JSON.stringify(value));else sessionStorage.removeItem(key)}catch{/* in-memory operation retained */}}
export function ReorderPage(){
 const {t}=useWebLocale(),{goBack,navigate,pageParams}=useNavigationStore(),{user,isAuthenticated}=useAuthStore()
 const orderId=pageParams?.orderId??pageParams?.id??'',buyerId=user?.id??'',orderEndpoint='/api/orders/'+encodeURIComponent(orderId)+'/reorder',storageKey='zylod-reorder:'+buyerId+':'+orderId
 const [initial,setInitial]=useState<Preview|null>(null),[review,setReview]=useState<Preview|null>(null),[draft,setDraft]=useState<Draft>({})
 const [loading,setLoading]=useState(false),[reviewing,setReviewing]=useState(false),[adding,setAdding]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0)
 const [operation,setOperation]=useState<Operation|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null),[replayed,setReplayed]=useState(false)
 const isBuyer=isAuthenticated&&user?.userType==='buyer'
 useEffect(()=>{
  setInitial(null);setReview(null);setDraft({});setReceipt(null);setError('');setOperation(null)
  if(!isBuyer||!buyerId||!orderId)return
  const pending=storedOperation(storageKey);if(pending)setOperation(pending)
  const c=new AbortController();setLoading(true)
  fetch(orderEndpoint,{credentials:'include',cache:'no-store',signal:c.signal}).then(async r=>{const j=await r.json().catch(()=>null);if(!r.ok||!j?.success||!Array.isArray(j.data?.lines))throw Error(j?.error||'Order preview unavailable')
   if(c.signal.aborted)return
   const view=j.data as Preview;setInitial(view)
   setDraft(Object.fromEntries(view.lines.map(l=>[l.orderItemId,{selected:view.lines.length<=view.selectionLimit,quantity:String(l.selectedQuantity)}])))
  }).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Order preview unavailable')}).finally(()=>{if(!c.signal.aborted)setLoading(false)})
  return()=>c.abort()
 },[isBuyer,buyerId,orderId,retry,storageKey,orderEndpoint])
 const selected=useMemo(()=>Object.entries(draft).filter(([,v])=>v.selected).map(([orderItemId,v])=>({orderItemId,quantity:qty(v.quantity)})),[draft])
 const valid=selected.length>0&&selected.length<=(initial?.selectionLimit??50)&&selected.every(l=>l.quantity!==null)
 const busy=reviewing||adding
 const update=(id:string,change:Partial<Draft[string]>)=>{
  if(operation||busy)return
  setDraft(prev=>({...prev,[id]:{...prev[id],...change}}));setReview(null);setError('')
 }
 const loadReview=async()=>{
  if(!valid||busy||operation)return
  setReviewing(true);setError('');setReview(null)
  try{
   const r=await fetch(orderEndpoint,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'preview',items:selected})}),j=await r.json().catch(()=>null)
   if(!r.ok||!j?.success||!Array.isArray(j.data?.lines))throw Error(j?.error||'Current terms unavailable')
   setReview(j.data)
  }catch(e){setError(e instanceof Error?e.message:'Current terms unavailable')}
  finally{setReviewing(false)}
 }
 const confirm=async()=>{
  if(busy)return
  let op=operation
  if(!op){
   if(!valid||!review?.ready||!review.reviewKey)return
   if(!globalThis.crypto?.randomUUID){setError(t('A secure confirmation token could not be created.'));return}
   op={items:selected as Selected[],reviewKey:review.reviewKey,operationKey:crypto.randomUUID()};setOperation(op);saveOperation(storageKey,op)
  }
  setAdding(true);setError('')
  try{
   const r=await fetch(orderEndpoint,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'add',...op})}),j=await r.json().catch(()=>null)
   if(r.status===409||r.status===400){setOperation(null);saveOperation(storageKey,null);setReview(null);setError(j?.error||t('Terms changed. Review current terms again before confirming.'));return}
   if(!r.ok||!j?.success||!j.data?.cartId||!Array.isArray(j.data.items)){setError(j?.error||t('Could not confirm the addition. Retry this same confirmation.'));return}
   setReceipt(j.data);setReplayed(!!j.replayed);setOperation(null);saveOperation(storageKey,null)
   void useCartStore.getState().syncWithApi(buyerId)
  }catch(e){setError(t('Could not confirm the addition. Retry this same confirmation.'))}
  finally{setAdding(false)}
 }
 const totalDelta=review&&review.lines.every(l=>l.cartGoodsDelta!==null)?review.lines.reduce((s,l)=>s+Math.round(l.cartGoodsDelta!*100),0)/100:undefined
 const rows=initial?.lines??[],reviewedById=new Map(review?.lines.map(l=>[l.orderItemId,l])??[])
 return <div className="min-h-screen bg-background pb-24 px-4 py-5 md:pb-8 max-w-3xl mx-auto space-y-4">
  <Button variant="ghost" onClick={goBack} className="min-h-11 px-2 gap-2"><ArrowLeft className="h-4 w-4" aria-hidden/>{t('Back')}</Button>
  <h1 className="text-xl font-bold">{t('Repeat an order')}</h1><p className="text-sm text-muted-foreground">{t('Review the current SKU, pack, stock and cart price before adding. This only adds items to your cart, not another order or charge.')}</p>
  {!orderId?<section className="rounded-xl border bg-card p-4 space-y-3"><p>{t('Choose a previous order to review its items.')}</p><Button className="min-h-11 w-full" onClick={()=>navigate('orders')}>{t('My Orders')}</Button></section>:!isBuyer?<section className="rounded-xl border p-4 space-y-3"><p>{t('Sign in as a buyer to repeat your own orders.')}</p>{!isAuthenticated&&<Button onClick={()=>navigate('login')} className="w-full min-h-11">{t('Sign in')}</Button>}</section>:receipt?<section className="rounded-xl border bg-card p-4 space-y-3" data-testid="reorder-receipt">
   <h2 className="font-bold">{t(replayed?'Previous cart addition confirmed':'Reviewed items added to cart')}</h2><p className="text-xs text-muted-foreground">{t('This receipt records the addition, not the current cart total or a placed order.')}</p>
   {receipt.items.map(l=><div key={l.orderItemId} className="border-b pb-2 text-sm space-y-1"><p className="font-semibold break-words">{rows.find(r=>r.orderItemId===l.orderItemId)?.historical?.name??t('Recorded order line')}</p><p>{t('Added quantity')}: {l.addedQuantity} · {t('Cart quantity at confirmation')}: {l.cartQuantity}</p><p>{t('Reviewed unit price')}: {bdt(l.reviewedUnitPrice)}</p></div>)}
   <Button className="min-h-11 w-full gap-2" onClick={()=>navigate('cart')}><ShoppingCart className="h-4 w-4" aria-hidden/>{t('View Cart')}</Button>
  </section>:<>
   {operation&&<section className="rounded-xl border bg-muted p-3 space-y-2"><p className="text-sm">{t('A previous cart confirmation is unresolved. Retry the exact same operation before changing the selection.')}</p><Button className="min-h-11 w-full" onClick={()=>void confirm()} disabled={adding}>{t(adding?'Submitting…':'Retry same confirmation')}</Button></section>}
   {loading&&<p role="status" className="text-sm text-muted-foreground">{t('Loading…')}</p>}
   {initial&&<>
    <p className="text-sm font-semibold">{t('Order')}: {initial.orderNumber}</p>
    {rows.length>initial.selectionLimit&&<p className="text-sm text-muted-foreground">{t('Choose up to 50 lines per reviewed addition. No lines were silently selected.')}</p>}
    <div className="space-y-3">
     {rows.map((origin,i)=>{const line=reviewedById.get(origin.orderItemId)??origin,d=draft[origin.orderItemId],isSelected=!!d?.selected;return <fieldset key={origin.orderItemId} className="rounded-xl p-3 sm:p-4 border bg-card min-w-0 space-y-3">
      <legend className="px-1 text-xs font-semibold">{t('Recorded order line')} {i+1}</legend>
      <label className="flex items-start gap-3 min-h-11 text-sm font-semibold"><input type="checkbox" checked={isSelected} className="h-5 w-5 mt-1 shrink-0" disabled={busy||!!operation} onChange={e=>update(origin.orderItemId,{selected:e.target.checked})}/><span className="break-words">{origin.historical?.name??origin.current?.name??t('Recorded order line')}</span></label>
      {origin.historical?<div className="rounded-lg bg-muted/50 p-3 text-sm space-y-1"><p className="text-xs font-bold">{t('Previous agreed terms')}</p><p className="break-words">{origin.historical.variant??''} {origin.historical.variantSku??origin.historical.productSku??''}</p><p>{origin.historical.quantity} {units(origin.historical)} × {bdt(origin.historical.unitPrice)} · {bdt(origin.historical.totalPrice)}</p></div>:<p className="text-sm text-muted-foreground">{t('Historical purchase terms unavailable')}</p>}
      {line.current?<div className="text-sm space-y-1"><p className="text-xs font-bold">{t('Current listing')}</p><p className="font-semibold break-words">{line.current.name}{line.current.variant?' · '+line.current.variant:''}</p><p className="text-xs text-muted-foreground break-words">{line.current.variantSku??line.current.productSku??''} · {units(line.current)}</p><p className="text-xs text-muted-foreground">{t('MOQ')}: {line.current.moq} {units(line.current)} · {t('Available stock')}: {line.current.availableStock}{line.current.maxOrderQty!=null?' · '+t('Maximum')+': '+line.current.maxOrderQty:''}</p></div>:<p className="text-xs text-destructive">{t('Current listing unavailable')}</p>}
      <Label htmlFor={'repeat-qty-'+i}>{t('Quantity to add')}{line.current?' ('+units(line.current)+')':''}</Label><Input id={'repeat-qty-'+i} inputMode="decimal" value={d?.quantity??''} disabled={!isSelected||busy||!!operation} onChange={e=>update(origin.orderItemId,{quantity:e.target.value})} className="min-h-11"/>
      {isSelected&&qty(d?.quantity??'')===null&&<p className="text-xs text-destructive">{t(issues.invalid_quantity)}</p>}
      {isSelected&&line.issue&&<p className="rounded-lg bg-muted p-2 text-sm text-destructive" role="status">{!reviewedById.has(origin.orderItemId)&&t('Initial preview')+': '}{t(issues[line.issue]??'Current terms cannot be verified.')}</p>}
      {isSelected&&reviewedById.has(origin.orderItemId)&&!line.issue&&<dl className="space-y-1.5 border-t pt-3 text-sm" data-testid="reorder-reviewed-line">
       <div className="flex justify-between gap-3"><dt>{t('Already in cart')}</dt><dd>{line.cartQuantity}</dd></div>
       <div className="flex justify-between gap-3"><dt>{t('Combined cart quantity')}</dt><dd className="font-medium">{line.mergedQuantity}</dd></div>
       <div className="flex justify-between gap-3"><dt>{t('Reviewed unit price')}</dt><dd className="font-medium">{bdt(line.unitPrice)}{line.priceSource&&<span className="block text-xs text-muted-foreground">{t(line.priceSource==='tier'?'Volume tier':line.priceSource==='variant_override'?'Variant price':'Base price')}</span>}</dd></div>
       <div className="flex justify-between gap-3"><dt>{t('Previous cart goods amount')}</dt><dd>{bdt(line.previousCartLineTotal)}</dd></div>
       <div className="flex justify-between gap-3"><dt>{t('New cart line goods amount')}</dt><dd>{bdt(line.mergedCartLineTotal)}</dd></div>
       <div className="flex justify-between gap-3"><dt>{t('Change in cart goods amount')}</dt><dd className="font-bold text-primary">{bdt(line.cartGoodsDelta)}</dd></div>
      </dl>}
     </fieldset>})}
    </div>
    <Button variant="outline" className="min-h-11 w-full" disabled={!valid||busy||!!operation} onClick={()=>void loadReview()}>{t(reviewing?'Loading…':'Review selected current terms')}</Button>
    {review&&<section className="rounded-xl border bg-card p-4 space-y-3" data-testid="reorder-review">
     <h2 className="font-bold">{t('Current cart review')}</h2><p className="text-xs text-muted-foreground">{t('Current goods prices use the combined exact cart quantity. Checkout discounts and delivery are not included.')}</p>
     {review.ready?<><p className="text-sm">{t('Selected lines')}: {review.lines.length}</p><p className="text-sm font-semibold">{t('Change in cart goods amount')}: {totalDelta===undefined?t('Unavailable'):bdt(totalDelta)}</p>
      <Button className="min-h-11 w-full gap-2" disabled={busy||!review.reviewKey||!!operation} onClick={()=>void confirm()}><ShoppingCart className="h-4 w-4" aria-hidden/>{t('Confirm reviewed addition to cart')}</Button></>:<p className="text-sm text-destructive">{t('Some selected lines are blocked. Adjust or deselect them and review again.')}</p>}
    </section>}
   </>}
   {error&&<div role="alert" className="rounded-xl border p-3 text-sm text-destructive space-y-2"><p className="break-words">{error}</p>{!initial&&!loading&&!operation&&<Button variant="outline" onClick={()=>setRetry(n=>n+1)} className="min-h-11">{t('Retry')}</Button>}</div>}
  </>}
 </div>
}
export default ReorderPage
