'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { resolveClientUnitPrice, useCartStore } from '@/store/cart-store'
import { Button } from '@/components/ui/button'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { formatSettlementBdt } from '@/lib/settlement-display'
import { reviewedPurchaseUnitLabel } from '@/lib/purchase-basis-precondition'
import {parseReviewedSampleItem,type SampleItem} from '@/lib/sample-request-terms'
import type { CatalogCardTerms } from '@/lib/search-listing-terms'
import { readBulkWishlistReceipt, type BulkCartResult } from '@/lib/bulk-wishlist-receipt'

type Option={reviewedItem:SampleItem|null;id:string;variantName:string;variantValue:string;sku:string|null;stockQuantity:number;priceOverride:number|null}
type Product={reviewedItem:SampleItem|null;currency:string;id:string;name:string;unit:string;bundleSize:number|null;moq:number;maxOrderQty:number|null;stockQuantity:number;basePrice:number;
  priceTiers:{minQty:number;maxQty:number|null;pricePerUnit:number}[];purchaseTerms:CatalogCardTerms|null;requiresVariant:boolean;buyingOptions:Option[]}
type Entry={id:string;product:Product}
type Draft={quantity:string;optionId:string}
type Position={cursor:string;before:string}
type Frozen={wishlistItemId:string;productId:string;variantId:string|null;quantity:number;expectedItem:SampleItem;expectedUnitPrice:number;expectedCurrency:'BDT'}
type Filing={buyerId:string;key:string;items:Frozen[]}
const storageKey=(id:string)=>'zylod:bulk-wishlist:pending:v1:'+id
function pendingFiling(id:string):Filing|null{
  const raw=sessionStorage.getItem(storageKey(id));if(!raw)return null
  const f=JSON.parse(raw)
  if(f?.buyerId!==id||typeof f.key!=='string'||!/^[-A-Za-z0-9_]{16,100}$/.test(f.key)||!Array.isArray(f.items)||!f.items.length||f.items.length>50||
     !f.items.every((x:Frozen)=>typeof x?.wishlistItemId==='string'&&!!x.wishlistItemId&&typeof x.productId==='string'&&x.expectedCurrency==='BDT'&&x.expectedUnitPrice>0&&
       exactPurchaseQuantity(x.quantity)!==null&&parseReviewedSampleItem(x.expectedItem)?.productId===x.productId&&x.expectedItem.variantId===x.variantId))throw Error('Unreadable pending cart action.')
  return f as Filing
}

function review(p:Product,d:Draft){
  const qty=exactPurchaseQuantity(d.quantity),option=p.buyingOptions.find(v=>v.id===d.optionId),unit=reviewedPurchaseUnitLabel(p)
  const fail=(message:string)=>({qty,unit,option,price:null,goods:null,message})
  if(!p.purchaseTerms?.available)return fail('Minimum unavailable')
  if(p.requiresVariant&&!option)return fail('Choose a specific option')
  if(p.currency!=='BDT'||!(option?.reviewedItem??p.reviewedItem))return fail('Current SKU, pack or BDT price basis is unavailable')
  if(qty===null)return fail('Enter a positive quantity with up to two decimal places')
  if(qty<p.moq)return fail('Minimum: '+p.moq+' '+unit)
  const ceiling=Math.min(10000,p.maxOrderQty??10000,p.stockQuantity,option?.stockQuantity??p.stockQuantity)
  if(qty>ceiling)return fail('Maximum available for this line: '+ceiling+' '+unit)
  const price=resolveClientUnitPrice({basePrice:p.basePrice,variantPriceOverride:option?.priceOverride,priceTiers:p.priceTiers,quantity:qty})
  if(exactPurchaseQuantity(price)===null)return fail('Current price unavailable')
  return {qty,unit,option,price,goods:Math.round(price*qty*100)/100,message:''}
}

export function BulkAddToCartPage(){
  const {navigate,goBack}=useNavigationStore()
  const buyer=useAuthStore(s=>s.user),signed=useAuthStore(s=>s.isAuthenticated)
  const [rows,setRows]=useState<Entry[]>([]),[drafts,setDrafts]=useState<Record<string,Draft>>({})
  const [chosen,setChosen]=useState<string[]>([]),[next,setNext]=useState<Position|null>(null)
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[sending,setSending]=useState(false)
  const [report,setReport]=useState<BulkCartResult[]>([]),[cartTotal,setCartTotal]=useState<number|null>(null)
  const [stale,setStale]=useState<string[]>([])
  const [filing,setFiling]=useState<Filing|null>(null),[missing,setMissing]=useState(false),[locked,setLocked]=useState(false)
  const [names,setNames]=useState<Record<string,string>>({}),[recovered,setRecovered]=useState(false)
  const ambiguous=!!filing||locked
  const busy=useRef(false)
  const load=useCallback(async(pos:Position|null,signal?:AbortSignal)=>{
    setLoading(true);setError('')
    try{
      const q=new URLSearchParams({limit:'20',buyingOptions:'1',...(pos??{})})
      const res=await fetch('/api/wishlist?'+q,{credentials:'include',signal})
      const out=await res.json()
      if(!res.ok||!out.success||!Array.isArray(out.data))throw Error('Could not load your wishlist. Try again.')
      const incoming:Entry[]=out.data
      setRows(old=>pos?[...old,...incoming.filter(r=>!old.some(x=>x.id===r.id))]:incoming)
      const init=Object.fromEntries(incoming.map(r=>[r.id,{quantity:String(r.product.moq),optionId:''}]))
      setDrafts(old=>pos?{...init,...old}:init)
      setNext(out.meta?.hasMore&&out.meta.nextCursor&&out.meta.nextBefore?{cursor:out.meta.nextCursor,before:out.meta.nextBefore}:null)
    }catch{if(!signal?.aborted)setError('Could not load your wishlist. Try again.')}
    finally{if(!signal?.aborted)setLoading(false)}
  },[])
  useEffect(()=>{const co=new AbortController();setRows([]);setDrafts({});setChosen([]);setNext(null);setReport([]);setCartTotal(null);setFiling(null);setMissing(false);setLocked(false);setRecovered(false);setNames({});setStale([])
    if(signed&&buyer?.id&&buyer.userType==='buyer'){
      try{setFiling(pendingFiling(buyer.id))}catch{setLocked(true);setError('The original pending cart request cannot be read in this tab. Check your cart before taking any further action.')}
      void load(null,co.signal)
    }else setLoading(false)
    return ()=>co.abort()
  },[buyer?.id,buyer?.userType,signed,load])
  const selected=rows.filter(r=>chosen.includes(r.id)),input=(r:Entry)=>drafts[r.id]??{quantity:String(r.product.moq),optionId:''}
  const reviewed=selected.map(r=>review(r.product,input(r)))
  const valid=selected.every(r=>!stale.includes(r.id))&&reviewed.every(x=>x.goods!==null),sum=reviewed.reduce((minor,v)=>minor+Math.round((v.goods??0)*100),0)/100
  const change=(id:string,field:keyof Draft,value:string)=>setDrafts(old=>({...old,[id]:{...old[id],[field]:value}}))
  const toggle=(id:string)=>setChosen(old=>old.includes(id)?old.filter(v=>v!==id):old.length<50?[...old,id]:old)
  const refresh=async(r:Entry)=>{
    if(busy.current)return
    busy.current=true;setSending(true);setError('')
    try{
      const res=await fetch('/api/wishlist?'+new URLSearchParams({buyingOptions:'1',itemId:r.id}),{credentials:'include',cache:'no-store'}),o=await res.json()
      if(!res.ok||!o?.success||!Array.isArray(o.data))throw Error()
      const next=o.data.find((v:Entry)=>v.id===r.id) as Entry|undefined
      if(next){setRows(old=>old.map(v=>v.id===r.id?next:v))
        if(drafts[r.id]?.optionId&&!next.product.buyingOptions.some(v=>v.id===drafts[r.id].optionId))change(r.id,'optionId','')
      }else{setRows(old=>old.filter(v=>v.id!==r.id));setChosen(old=>old.filter(v=>v!==r.id))}
      setStale(old=>old.filter(v=>v!==r.id))
    }catch{setError('Could not refresh this saved product. Its previous terms cannot be submitted.')}
    finally{busy.current=false;setSending(false)}
  }
  const send=async(f:Filing,mode:'new'|'lookup'|'retry')=>{
    if(busy.current||useAuthStore.getState().user?.id!==f.buyerId)return
    busy.current=true;setSending(true);setError('');setReport([]);setCartTotal(null);setRecovered(false)
    try{
      const res=await fetch('/api/cart/bulk',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':f.key},
        body:JSON.stringify(mode==='lookup'?{items:f.items,recoverOnly:true}:{items:f.items})})
      const out=await res.json().catch(()=>null)
      if(useAuthStore.getState().user?.id!==f.buyerId)return
      if(!res.ok){
        if(mode==='lookup'&&res.status===409&&out?.code==='bulk_cart_filing_not_found'){setMissing(true);setError('No recorded receipt yet. Nothing was added by this check. You can retry the original reviewed lines using the same key.');return}
        if(res.status===400&&mode==='new'){sessionStorage.removeItem(storageKey(f.buyerId));setFiling(null);setError(out?.error||'The reviewed request was not accepted.');return}
        throw Error()
      }
      const receipt=readBulkWishlistReceipt(out,f.items,true);if(!receipt)throw Error()
      setNames(Object.fromEntries(f.items.map(x=>[x.productId,x.expectedItem.productName])))
      setReport(receipt.results);setCartTotal(receipt.total);setRecovered(out.replayed===true)
      setChosen(f.items.filter((_,i)=>receipt.results[i].status==='rejected').map(x=>x.wishlistItemId))
      setDrafts(old=>({...old,...Object.fromEntries(f.items.filter((_,i)=>receipt.results[i].status==='rejected').map(x=>[x.wishlistItemId,{quantity:String(x.quantity),optionId:x.variantId??''}]))}))
      setStale(old=>[...new Set([...old,...f.items.filter((_,i)=>receipt.results[i].reviewChanged).map(x=>x.wishlistItemId)])])
      sessionStorage.removeItem(storageKey(f.buyerId));setFiling(null);setMissing(false)
      void useCartStore.getState().syncWithApi(f.buyerId)
    }catch{
      setError('The original cart response was not confirmed. Check its receipt before adding anything else.')
    }finally{busy.current=false;setSending(false)}
  }
  const submit=()=>{
    if(busy.current||ambiguous||!valid||!selected.length||selected.length>50||!buyer?.id)return
    const items=selected.map((r,i)=>({wishlistItemId:r.id,productId:r.product.id,variantId:reviewed[i].option?.id??null,quantity:reviewed[i].qty!,
      expectedItem:(reviewed[i].option?.reviewedItem??r.product.reviewedItem)!,expectedUnitPrice:reviewed[i].price!,expectedCurrency:'BDT' as const}))
    try{
      const prior=pendingFiling(buyer.id);if(prior){setFiling(prior);return}
      const f:Filing={buyerId:buyer.id,key:crypto.randomUUID(),items}
      sessionStorage.setItem(storageKey(buyer.id),JSON.stringify(f));setFiling(f);setMissing(false);void send(f,'new')
    }catch{setLocked(true);setError('This tab cannot safely retain the receipt key. No cart request was sent.')}
  }
  return <section className="mx-auto min-h-screen w-full max-w-5xl space-y-4 px-4 py-5 pb-24">
    <header className="flex items-start gap-3"><Button variant="outline" onClick={goBack}>Back</Button><div><h1 className="text-xl font-bold">Bulk add from wishlist</h1>
      <p className="text-sm text-muted-foreground">Set exact quantities and options for up to 50 saved products per request. Nothing is ordered or paid here.</p></div></header>
    {!signed||buyer?.userType!=='buyer'?<div><p>Sign in as a buyer to use your saved products.</p><Button onClick={()=>navigate('login')}>Sign in</Button></div>:<>
      {locked&&<p role="status">This tab cannot recover its pending cart request. Open your cart to check its current contents.</p>}
      {filing&&<div className="space-y-2 rounded-xl border p-4"><h2 className="font-semibold">Original cart request</h2><p>These exact lines are saved in this tab until their receipt is confirmed. Checking a receipt cannot add goods.</p>
        <ul>{filing.items.map(x=><li key={x.wishlistItemId} className="break-words">{x.expectedItem.productName}{x.expectedItem.variantId?' · '+[x.expectedItem.variantName,x.expectedItem.variantValue].filter(Boolean).join(': '):''}: {x.quantity} {reviewedPurchaseUnitLabel({unit:x.expectedItem.baseUnit,bundleSize:x.expectedItem.bundleSize})} at {formatSettlementBdt(x.expectedUnitPrice)}</li>)}</ul>
        <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={sending} onClick={()=>void send(filing,'lookup')}>Check original receipt</Button>
        {missing&&<Button disabled={sending} onClick={()=>void send(filing,'retry')}>Retry original request with same key</Button>}</div></div>}
      {error&&<p role="alert" className="rounded border p-3">{error}</p>}
      {!rows.length&&!loading&&!error&&<p>No saved products yet.</p>}
      {!!rows.length&&<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={sending||ambiguous} onClick={()=>setChosen(rows.filter(r=>r.product.purchaseTerms?.available).slice(0,50).map(r=>r.id))}>Select available loaded items (up to 50)</Button>
        <Button variant="ghost" disabled={sending||ambiguous} onClick={()=>setChosen([])}>Clear selection</Button></div>}
      <div className="grid gap-3 md:grid-cols-2">{rows.map(r=>{
        const p=r.product,d=input(r),v=review(p,d),unavailable=!p.purchaseTerms?.available
        return <article key={r.id} className="min-w-0 space-y-2 rounded-xl border bg-card p-4">
          <div className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-5 shrink-0" aria-label={'Select '+p.name} disabled={sending||ambiguous||unavailable||(!chosen.includes(r.id)&&chosen.length>=50)} checked={chosen.includes(r.id)} onChange={()=>toggle(r.id)}/>
            <h2 className="break-words font-semibold">{p.name}</h2></div>
          <p className="text-sm">Minimum {p.moq} {v.unit}</p>
          {p.requiresVariant&&!unavailable&&<label className="block text-sm">Buying option<select className="block min-h-11 w-full rounded border bg-background p-2" disabled={sending||ambiguous} value={d.optionId} onChange={e=>change(r.id,'optionId',e.target.value)}><option value="">Choose an option</option>{p.buyingOptions.map(o=><option key={o.id} value={o.id} disabled={Math.min(p.stockQuantity,o.stockQuantity)<p.moq}>{o.variantName}: {o.variantValue}{o.sku?' · '+o.sku:''}{Math.min(p.stockQuantity,o.stockQuantity)<p.moq?' · minimum unavailable':''}</option>)}</select></label>}
          {!unavailable&&<label className="block text-sm">Requested quantity<input className="block min-h-11 w-full rounded border bg-background px-3" type="text" inputMode="decimal" value={d.quantity} disabled={sending||ambiguous} onChange={e=>change(r.id,'quantity',e.target.value)}/></label>}
          {stale.includes(r.id)&&<div className="space-y-1"><p role="alert">The reviewed SKU, pack or price changed. This line was not added.</p><Button variant="outline" disabled={sending||ambiguous} onClick={()=>void refresh(r)}>Load current terms</Button></div>}
          {v.message?<p className="text-sm text-muted-foreground">{v.message}</p>:<p className="text-sm"><strong>{formatSettlementBdt(v.price!)}</strong> / {v.unit} · {formatSettlementBdt(v.goods!)} goods</p>}
        </article>
      })}</div>
      {loading?<p>Loading saved products…</p>:(next||(!rows.length&&error&&!ambiguous))&&<Button variant="outline" disabled={sending} onClick={()=>void load(next)}>{error?'Retry loading':'Load more saved products'}</Button>}
      {!!rows.length&&<div className="space-y-2 rounded-xl border bg-card p-4"><h2 className="font-semibold">Selected goods estimate: {valid?formatSettlementBdt(sum):'Unavailable'}</h2>
        <p className="text-sm text-muted-foreground">For these requested quantities as separate lines, before delivery. Existing cart lines are merged and re-priced by the server.</p>
        <Button disabled={sending||!selected.length||!valid||ambiguous} onClick={()=>void submit()}>{sending?'Adding…':'Add selected to cart'} ({selected.length})</Button></div>}
      {!!report.length&&<div role="status" className="space-y-2 rounded-xl border p-4"><h2 className="font-semibold">Cart results</h2><ul>{report.map((v,i)=><li key={i}>{names[v.productId]??rows.find(r=>r.product.id===v.productId)?.product.name??v.productId}: {v.status}{v.status==='rejected'?' · '+(v.reason??'Not added'):' · cart quantity '+v.quantity}{v.quoteAtAdd&&<p>At the time of this addition: {formatSettlementBdt(v.quoteAtAdd.unitPrice)} / {reviewedPurchaseUnitLabel(v.quoteAtAdd)} · {formatSettlementBdt(v.quoteAtAdd.lineTotal)} for the resulting line.</p>}</li>)}</ul>{cartTotal!==null&&<p>Confirmed cart goods subtotal: {formatSettlementBdt(cartTotal)}</p>}{cartTotal===null&&<p>{recovered?'Original receipt recovered. No items were added again. Open your cart for its current total.':'A complete priced cart subtotal is unavailable. Review your cart.'}</p>}</div>}
      {(ambiguous||!!report.length)&&<Button variant="outline" onClick={()=>navigate('cart')}>Open cart</Button>}
    </>}
  </section>
}
export default BulkAddToCartPage
