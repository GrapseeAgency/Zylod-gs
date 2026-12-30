'use client'

import React,{useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Label} from '@/components/ui/label'
import {useNavigationStore} from '@/store/navigation-store'
import {useCartStore} from '@/store/cart-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {parseReviewedSampleItem,sameSampleItem,type SampleItem} from '@/lib/sample-request-terms'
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
type SavedAdd={key:string;rows:Row[]}
type CartQuote={currency:string;unitPrice:number;lineTotal:number;item:SampleItem}
type Proof={id:string;cartId:string;createdAt:string;replayed:boolean}
type Result={cartQuoteAtAdd?:CartQuote|null;productId:string;variantId:string|null;status:'added'|'merged'|'rejected';quantity:number;previousQuantity?:number;reason?:string;details?:{code?:string;field?:string}}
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
const storedAdds=new Map<string,SavedAdd>()
const validAttempt=(v:unknown):v is SavedAdd=>{
 if(!v||typeof v!=='object')return false
 const a=v as Partial<SavedAdd>
 return typeof a.key==='string'&&/^[-A-Za-z0-9_]{16,100}$/.test(a.key)&&Array.isArray(a.rows)&&a.rows.length>0&&a.rows.length<=50&&a.rows.every(r=>typeof r?.sku==='string'&&r.line&&typeof r.draft==='string'&&r.line.currency==='BDT'&&typeof r.line.unitPrice==='number'&&r.line.unitPrice>0&&Number.isFinite(r.line.unitPrice)&&r.line.quantity===quantity(r.draft)&&!!reviewed(r.line))&&new Set(a.rows.map(r=>keyOf(r.line))).size===a.rows.length
}
function bodyFor(a:SavedAdd){return {items:a.rows.map(r=>({productId:r.line.productId,variantId:r.line.variantId,quantity:r.line.quantity,expectedItem:reviewed(r.line),expectedUnitPrice:r.line.unitPrice,expectedCurrency:r.line.currency}))}}
export function QuickOrderPage(){
 const owner=useAuthStore(s=>s.isAuthenticated&&s.user?.userType==='buyer'?s.user.id:null)
 return <BuyerQuickOrder key={owner??'guest'} owner={owner}/>
}
function BuyerQuickOrder({owner}:{owner:string|null}){
 const {t,language}=useWebLocale(),{navigate,goBack}=useNavigationStore(),{isAuthenticated,user}=useAuthStore()
 const locale=language==='bn'?'bn-BD':'en-BD'
 const unit=(x:Option)=>x.purchaseBasisKnown===true?serviceUnitText(x,language==='bn'):t('Not recorded')
 const [sku,setSku]=useState(''),[initialQty,setInitialQty]=useState(''),[options,setOptions]=useState<Lookup|null>(null)
 const [query,setQuery]=useState<{sku:string;qty:string}|null>(null),[looking,setLooking]=useState(false),[lookupError,setLookupError]=useState('')
 const [rows,setRows]=useState<Row[]>([]),[adding,setAdding]=useState(false),[addError,setAddError]=useState(''),[receipt,setReceipt]=useState<Confirmed[]>([])
 const scope=owner?'zylod-quick-cart-v1:'+encodeURIComponent(owner):''
 const [attempt,setAttempt]=useState<SavedAdd|null>(null),[recoveryReady,setRecoveryReady]=useState(false),[unreadable,setUnreadable]=useState(false),[storageError,setStorageError]=useState(false),[missing,setMissing]=useState(false),[proof,setProof]=useState<Proof|null>(null)
 const lock=useRef(false),alive=useRef(false)
 useEffect(()=>{
  alive.current=true
  if(scope){try{const raw=sessionStorage.getItem(scope);const prior=storedAdds.get(scope)??(raw?JSON.parse(raw):null);if(prior){if(validAttempt(prior)){storedAdds.set(scope,prior);setAttempt(prior)}else setUnreadable(true)}}catch{const prior=storedAdds.get(scope);if(prior)setAttempt(prior);else setUnreadable(true);setStorageError(true)}}
  setRecoveryReady(true);return()=>{alive.current=false}
 },[scope])
 const ambiguous=!!attempt||unreadable||!recoveryReady
 const current=()=>alive.current&&(!owner||useAuthStore.getState().user?.id===owner)
 const reserve=(a:SavedAdd)=>{storedAdds.set(scope,a);try{sessionStorage.setItem(scope,JSON.stringify(a))}catch{setStorageError(true)}setAttempt(a);setMissing(false)}
 const finish=()=>{storedAdds.delete(scope);try{sessionStorage.removeItem(scope)}catch{setStorageError(true)}setAttempt(null);setMissing(false);setUnreadable(false)}
 const pending=useRef<Record<string,{timer?:ReturnType<typeof setTimeout>;controller?:AbortController;version:number}>>({})
 useEffect(()=>()=>Object.values(pending.current).forEach(p=>{if(p.timer)clearTimeout(p.timer);p.controller?.abort()}),[])
 const ready=rows.length>0&&rows.length<=50&&rows.every(r=>!r.reviewing&&!r.error&&!r.resultReason&&!r.line.issue&&!!reviewed(r.line)&&r.line.currency==='BDT'&&r.line.unitPrice!==null&&r.line.lineTotal!==null&&quantity(r.draft)===r.line.quantity)
 const subtotal=ready?rows.reduce((s,r)=>s+Math.round(r.line.lineTotal!*100),0)/100:null
 const resolved=(code:string,d:Lookup)=>{
  if(d.state!=='resolved'||!d.line)return false
  const line=d.line,id=keyOf(line)
  if(rows.some(r=>keyOf(r.line)===id)){setLookupError(t('This exact SKU and variant are already selected. Edit its quantity below.'));return false}
  if(rows.length>=50){setLookupError(t('Quick Order supports at most 50 selected lines.'));return false}
  setRows(prev=>[...prev,{sku:code,line,draft:String(line.quantity),reviewing:false,error:''}]);setOptions(null);setQuery(null);setSku('');setInitialQty('');setLookupError('');setReceipt([]);setProof(null)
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
 const submit=async(mode:'new'|'recover'|'retry')=>{
  if(lock.current||!current()||!recoveryReady||unreadable)return
  if(!isAuthenticated||user?.userType!=='buyer'||!scope){setAddError(t('Sign in as a buyer to add products to your cart.'));return}
  if(mode==='new'&&(!ready||attempt||storedAdds.has(scope))||mode==='retry'&&!missing)return
  const a:SavedAdd|null=mode==='new'?{key:crypto.randomUUID(),rows:JSON.parse(JSON.stringify(rows))}:attempt
  if(!a||!validAttempt(a))return
  lock.current=true;setAdding(true);setAddError('');setReceipt([]);setProof(null)
  if(mode==='new')reserve(a)
  try{
   const res=await fetch('/api/cart/bulk',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':a.key},body:JSON.stringify({...bodyFor(a),...(mode==='recover'?{recoverOnly:true}:{})})}),j=await res.json().catch(()=>null)
   if(!current())return
   if(!res.ok||!j?.success){
    if(mode==='recover'&&res.status===409&&j?.code==='bulk_cart_filing_not_found'){setMissing(true);setAddError(t('No original cart receipt was found. Nothing was added by this check.'))}
    else if(res.status===400&&mode!=='recover'){finish();setRows(a.rows.map(r=>({...r,resultReason:t('Review this line before adding it.')})));setAddError(t('The cart rejected these inputs. Review the original quantities and prices.'))}
    else setAddError(t('The cart addition could not be confirmed. Check the original receipt before adding again.'))
    return
   }
   const h=j.filingReceipt
   if(!h||typeof h.id!=='string'||!h.id||typeof h.cartId!=='string'||!h.cartId||typeof h.createdAt!=='string'||!Number.isFinite(Date.parse(h.createdAt))||typeof j.replayed!=='boolean'||mode==='recover'&&j.replayed!==true||!Array.isArray(j.results)||j.results.length!==a.rows.length)throw Error('unverified receipt')
   const accepted:Confirmed[]=[],rejected:Row[]=[]
   for(let idx=0;idx<a.rows.length;idx++){
    const row=a.rows[idx],result=j.results[idx] as Result,addedQty=row.line.quantity
    if(!result||keyOf(result)!==keyOf(row.line)||!['added','merged','rejected'].includes(result.status)||!Number.isFinite(result.quantity))throw Error('unverified row')
    if(result.status==='merged'?typeof result.previousQuantity!=='number'||!Number.isFinite(result.previousQuantity)||result.previousQuantity<=0||Math.round((result.quantity-result.previousQuantity)*100)!==Math.round(addedQty*100):result.quantity!==addedQty)throw Error('unverified quantity')
    if(result.status==='rejected'){rejected.push({...row,resultReason:result.details?.code==='cart_review_changed'?t('The reviewed SKU, pack or stand-alone price changed. Review the current line before adding it.'):result.reason||t('Review this line before adding it.')});continue}
    const quote=result.cartQuoteAtAdd,original=quote?parseReviewedSampleItem(quote.item):null,expected=reviewed(row.line)
    const known=quote?.currency==='BDT'&&original&&expected&&sameSampleItem(original,expected)&&typeof quote.unitPrice==='number'&&Number.isFinite(quote.unitPrice)&&quote.unitPrice>=0&&typeof quote.lineTotal==='number'&&Number.isFinite(quote.lineTotal)&&quote.lineTotal>=0
    accepted.push({row,result,unitPrice:known?quote.unitPrice:null,lineTotal:known?quote.lineTotal:null,currentUnit:known?original:null})
   }
   setReceipt(accepted);setRows(rejected);setProof({id:h.id,cartId:h.cartId,createdAt:h.createdAt,replayed:j.replayed});finish()
   if(user?.id)void useCartStore.getState().syncWithApi(user.id)
   if(!accepted.length)setAddError(t('No selected lines were added. Review the rejected reasons.'))
  }catch{if(current())setAddError(t('The cart addition could not be confirmed. Check the original receipt before adding again.'))}
  finally{lock.current=false;if(current())setAdding(false)}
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
     <Button type="button" variant="outline" className="min-h-11 w-full" onClick={()=>void choose(o)} disabled={looking||adding||ambiguous}>{t('Choose this option')}</Button>
    </article>)}
    {options.hasMore&&<Button type="button" variant="outline" className="min-h-11 w-full" disabled={looking||adding||ambiguous} onClick={()=>void more()}>{t('Load more options')}</Button>}
   </section>}
  </form>
  {!ambiguous&&<section className="space-y-3">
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
  </section>}
  {proof&&<div role="status" className="rounded-lg border p-3 text-xs space-y-1 break-words"><p className="font-semibold">{t(proof.replayed?'Original cart receipt recovered. Nothing was added again.':'Original cart action recorded.')}</p><p>{t('Cart at time of action')} · <time dateTime={proof.createdAt}>{new Date(proof.createdAt).toLocaleString(locale)}</time></p><p>{t('Receipt ID')}: {proof.id}</p></div>}
  {receipt.length>0&&<section className="rounded-xl border bg-card p-4 space-y-3" data-testid="quick-order-cart-result"><h2 className="font-bold">{t('Confirmed cart additions')} ({receipt.length})</h2>
   {receipt.map(x=><article key={keyOf(x.row.line)} className="border-b pb-2 space-y-1 text-sm"><p className="font-semibold break-words">{x.row.line.productName}{x.row.line.variantValue?' · '+x.row.line.variantValue:''}</p>
    <p className="text-xs">{t(x.result.status)} · {t('Quantity added')}: {x.row.line.quantity.toLocaleString(locale)} · {t('Cart quantity at time of action')}: {x.result.quantity.toLocaleString(locale)} {unit(x.row.line)}</p><p className="text-xs">{t('Actual cart unit price')}: {unitPriceText(x.unitPrice,locale)}{x.currentUnit?' / '+serviceUnitText(x.currentUnit,language==='bn'):''} · {t('Cart line goods amount')}: {bdt(x.lineTotal)}</p>
   </article>)}
   <Button className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('View Cart')}</Button>
  </section>}
  {addError&&<p role="alert" className="rounded-lg border p-3 text-sm text-destructive break-words">{addError}</p>}
  {storageError&&<p role="status" className="text-xs">{t('This tab could not save recovery details reliably. Keep it open until you confirm the result.')}</p>}
  {ambiguous?<section className="rounded-xl border p-4 space-y-3" aria-live="polite">
    {attempt&&<><p className="font-semibold">{t('Check your original cart addition')}</p><ul className="space-y-1 text-sm">{attempt.rows.map(r=><li key={keyOf(r.line)} className="break-words">{r.line.productName}{r.line.variantValue?' · '+r.line.variantValue:''} · {r.line.variantSku??r.line.productSku??r.sku} · {r.line.quantity.toLocaleString(locale)} × {unitPriceText(r.line.unitPrice,locale)} / {unit(r.line)}</li>)}</ul>
     <Button variant="outline" className="min-h-11 w-full" onClick={()=>void submit('recover')} disabled={adding}>{t('Check original cart receipt')}</Button>
     {missing&&<><p className="text-xs">{t('Retrying uses the same key and original terms. It may add the goods if the earlier action did not finish.')}</p><Button className="min-h-11 w-full" onClick={()=>void submit('retry')} disabled={adding}>{t('Retry the original reviewed add')}</Button></>}
    </>}
    {unreadable&&<><p className="text-sm">{t('The previous cart attempt could not be read. Check the current cart before starting another addition.')}</p><Button variant="outline" className="min-h-11 w-full" onClick={()=>{finish();setRows([]);setAddError('')}}>{t('Start a fresh review')}</Button></>}
    <Button variant="outline" className="min-h-11 w-full" onClick={()=>navigate('cart')}>{t('Review your current cart')}</Button>
   </section>:<section className="rounded-xl border bg-card p-4 space-y-3">
    <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{t('Current selected goods subtotal')}</span><span className="font-bold text-primary">{subtotal===null?'—':bdt(subtotal)}</span></div><p className="text-xs text-muted-foreground">{t('These are current selected-quantity prices before cart merges, checkout discounts or delivery.')}</p>
    <Button onClick={()=>void submit('new')} className="min-h-11 w-full gap-2" disabled={!ready||adding}><ShoppingCart className="h-4 w-4" aria-hidden/>{t(adding?'Submitting…':'Add reviewed lines to cart')}</Button>
   </section>}
 </div>
}
export default QuickOrderPage
