'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Heart, Package, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useCartStore } from '@/store/cart-store'
import { useWebLocale } from '@/lib/web-locale'
import { formatSettlementBdt, purchasableUnitLabel } from '@/lib/settlement-display'
import type { CatalogCardTerms } from '@/lib/search-listing-terms'

type Product = {
  id:string; name:string; slug:string; thumbnailUrl:string|null; isActive:boolean; isApproved:boolean
  unit:string; bundleSize:number|null; moq:number; basePrice:number; maxOrderQty:number|null; weightKg:number|null
  supplier:{id:string;companyName:string}|null; requiresVariant:boolean; purchaseTerms:CatalogCardTerms|null
  ratingAvg:number; reviewCount:number; priceTiers:{minQty:number;maxQty:number|null;pricePerUnit:number}[]
}
type Row = {id:string; product:Product}
type Position = {cursor:string; before:string}

export function WishlistPage(){
  const {navigate,goBack}=useNavigationStore()
  const addItem=useCartStore(s=>s.addItem)
  const {language}=useWebLocale()
  const label=(en:string,bn:string)=>language==='bn'?bn:en
  const [rows,setRows]=useState<Row[]>([])
  const [next,setNext]=useState<Position|null>(null)
  const [loading,setLoading]=useState(true),[error,setError]=useState(false),[guest,setGuest]=useState(false)
  const [available,setAvailable]=useState(false),[sort,setSort]=useState('recent')
  const [batch,setBatch]=useState(false),[selected,setSelected]=useState<string[]>([])
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('')
  const working=useRef(false)
  const load=useCallback(async(pos:Position|null,signal?:AbortSignal)=>{
    setLoading(true);setError(false)
    try{
      const q=new URLSearchParams({limit:'20',...(pos??{})})
      const res=await fetch('/api/wishlist?'+q,{credentials:'include',signal})
      if(res.status===401){setGuest(true);setRows([]);setNext(null);return}
      if(!res.ok)throw Error('wishlist')
      const out=await res.json()
      if(!out.success||!Array.isArray(out.data))throw Error('wishlist')
      setGuest(false);const incoming:Row[]=out.data
      setRows(old=>pos?[...old,...incoming.filter(r=>!old.some(x=>x.id===r.id))]:incoming)
      setNext(out.meta?.hasMore&&out.meta.nextCursor&&out.meta.nextBefore?{cursor:out.meta.nextCursor,before:out.meta.nextBefore}:null)
    }catch{if(!signal?.aborted)setError(true)}
    finally{if(!signal?.aborted)setLoading(false)}
  },[])
  useEffect(()=>{const c=new AbortController();void load(null,c.signal);return ()=>c.abort()},[load])
  const visible=rows.filter(r=>!available||r.product.purchaseTerms?.available).sort((a,b)=>{
    if(sort==='recent')return 0
    if(sort==='rating')return (b.product.reviewCount?b.product.ratingAvg:-1)-(a.product.reviewCount?a.product.ratingAvg:-1)
    const x=a.product.purchaseTerms?.min,y=b.product.purchaseTerms?.min
    if(x==null||y==null)return x==null?(y==null?0:1):-1
    return sort==='low'?x-y:y-x
  })
  const perform=async(kind:'buy'|'remove',targets:Row[])=>{
    if(working.current||!targets.length)return
    if(kind==='buy'&&targets.length===1&&targets[0].product.requiresVariant&&targets[0].product.purchaseTerms?.available){navigate('product-detail',{productId:targets[0].product.id});return}
    if(kind==='buy'&&!useAuthStore.getState().isAuthenticated){navigate('login');return}
    working.current=true;setBusy(true);setNotice('')
    const done=new Set<string>();let options=0,unavailable=0,failed=0
    try{
      for(const {id,product:p} of targets){
        try{
          if(kind==='remove'){
            const r=await fetch('/api/wishlist/'+encodeURIComponent(id),{method:'DELETE',credentials:'include'})
            if(!r.ok)throw Error('remove')
          }else{
            const terms=p.purchaseTerms
            if(!terms?.available||terms.min==null){unavailable++;continue}
            if(p.requiresVariant){options++;continue}
            const ok=await addItem({id:'wish-'+id,productId:p.id,productName:p.name,productSlug:p.slug,productImage:p.thumbnailUrl,
              variantId:null,variantName:null,variantValue:null,quantity:p.moq,unitPrice:terms.min,totalPrice:terms.goods??p.moq*terms.min,
              moq:p.moq,maxOrderQty:p.maxOrderQty,supplierId:p.supplier?.id??'',supplierName:p.supplier?.companyName??'',supplierSlug:'',
              unit:p.unit,bundleSize:p.bundleSize,weightKg:p.weightKg,basePrice:p.basePrice,priceTiers:p.priceTiers})
            if(!ok)throw Error('cart')
          }
          done.add(id)
        }catch{failed++}
      }
      if(kind==='remove')setRows(old=>old.filter(r=>!done.has(r.id)))
      setSelected(old=>old.filter(id=>!done.has(id)))
      const messages=[(kind==='remove'?label('Removed','সরানো হয়েছে'):label('Added to cart','কার্টে যোগ হয়েছে'))+': '+done.size]
      if(options)messages.push(label('Choose options on product pages','পণ্যের পাতায় বিকল্প বেছে নিন')+': '+options)
      if(unavailable)messages.push(label('Minimum unavailable','ন্যূনতম পরিমাণ পাওয়া যাচ্ছে না')+': '+unavailable)
      if(failed)messages.push(label('Not confirmed; try again','নিশ্চিত হয়নি; আবার চেষ্টা করুন')+': '+failed)
      setNotice(messages.join(' · '))
    }finally{working.current=false;setBusy(false)}
  }
  return <section lang={language} className="mx-auto min-h-screen max-w-5xl space-y-5 px-4 py-5 pb-24 md:px-6">
    <header className="flex items-center gap-3">
      <Button size="icon" variant="ghost" aria-label={label('Go back','ফিরে যান')} onClick={goBack}><ArrowLeft/></Button>
      <div className="min-w-0 flex-1"><h1 className="text-xl font-bold">{label('My Wishlist','আমার পছন্দের তালিকা')}</h1><p className="text-sm text-muted-foreground">{label('Review current minimums before buying.','কেনার আগে বর্তমান ন্যূনতম পরিমাণ দেখে নিন।')}</p></div>
      {!guest&&<Button size="icon" variant="ghost" aria-label={label('Shared wishlists','শেয়ার করা পছন্দের তালিকা')} onClick={()=>navigate('shared-wishlist')}><Share2/></Button>}
    </header>
    {guest?<div><p>{label('Sign in to see your saved products.','সংরক্ষিত পণ্য দেখতে সাইন ইন করুন।')}</p><Button onClick={()=>navigate('login')}>{label('Sign in','সাইন ইন')}</Button></div>:<>
      {!!rows.length&&<div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={()=>navigate('bulk-add-to-cart')}>{label('Bulk quantity worksheet','পাইকারি পরিমাণের ফর্ম')}</Button>
        <Button variant={available?'outline':'default'} aria-pressed={!available} onClick={()=>setAvailable(false)}>{label('All loaded','লোড করা সব')}</Button>
        <Button variant={available?'default':'outline'} aria-pressed={available} onClick={()=>setAvailable(true)}>{label('Available at MOQ','ন্যূনতম পরিমাণে পাওয়া যায়')}</Button>
        <label className="text-sm">{label('Sort loaded items','লোড করা পণ্য সাজান')} <select className="min-h-11 max-w-full rounded border bg-background p-1" value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="recent">{label('Recently saved','সম্প্রতি সংরক্ষিত')}</option><option value="low">{label('MOQ unit price: low first','ন্যূনতম পরিমাণে একক দাম: কম আগে')}</option>
          <option value="high">{label('MOQ unit price: high first','ন্যূনতম পরিমাণে একক দাম: বেশি আগে')}</option><option value="rating">{label('Rating','রেটিং')}</option></select></label>
        <Button variant="outline" disabled={busy} onClick={()=>{setBatch(!batch);setSelected([])}}>{batch?label('Cancel selection','নির্বাচন বাতিল'):label('Select items','পণ্য নির্বাচন')}</Button>
      </div>}
      <p role="status" aria-live="polite" className="text-sm">{notice}</p>
      {batch&&<div className="flex flex-wrap gap-2"><Button disabled={busy||!selected.length} onClick={()=>void perform('buy',rows.filter(r=>selected.includes(r.id)))}>{label('Add selected to cart','নির্বাচিত পণ্য কার্টে যোগ করুন')} ({selected.length})</Button>
        <Button variant="outline" disabled={busy||!selected.length} onClick={()=>void perform('remove',rows.filter(r=>selected.includes(r.id)))}>{label('Remove selected','নির্বাচিত পণ্য সরান')} ({selected.length})</Button></div>}
      <div className="grid gap-3 md:grid-cols-2">{visible.map(row=>{
        const {id,product:p}=row,terms=p.purchaseTerms,active=p.isActive&&p.isApproved,unit=purchasableUnitLabel(p.unit,p.bundleSize)
        return <article key={id} className="flex min-w-0 gap-3 rounded-xl border bg-card p-3">
          {batch&&<input type="checkbox" className="size-5 shrink-0 self-center" aria-label={p.name} disabled={busy} checked={selected.includes(id)} onChange={()=>setSelected(old=>old.includes(id)?old.filter(i=>i!==id):[...old,id])}/>}
          {p.thumbnailUrl?<img src={p.thumbnailUrl} alt="" className="size-14 shrink-0 rounded object-cover sm:size-20"/>:<Package className="size-12 shrink-0 text-muted-foreground"/>}
          <div className="min-w-0 flex-1 space-y-1"><h2 className="break-words font-semibold">{active?<button className="text-start hover:underline" onClick={()=>navigate('product-detail',{productId:p.id})}>{p.name}</button>:p.name}</h2>
            {p.supplier?.companyName&&<p className="break-words text-sm text-muted-foreground">{p.supplier.companyName}</p>}
            {terms?.available&&terms.min!=null&&terms.max!=null?<><p className="font-semibold text-primary">{formatSettlementBdt(terms.min)}{terms.min!==terms.max?'–'+formatSettlementBdt(terms.max):''} / {unit}</p>
              <p className="text-xs">{label('Minimum','ন্যূনতম')} {p.moq} {unit}{terms.goods!=null?' · '+formatSettlementBdt(terms.goods)+' '+label('before delivery','ডেলিভারি ছাড়া'):''}</p></>:
              <p className="text-sm">{active?label('Minimum unavailable','ন্যূনতম পরিমাণ পাওয়া যাচ্ছে না'):label('Listing unavailable','পণ্যটি পাওয়া যাচ্ছে না')}</p>}
            <div className="flex flex-wrap gap-2 pt-1"><Button size="sm" className="min-h-11 whitespace-normal" disabled={busy||!terms?.available} onClick={()=>void perform('buy',[row])}>{p.requiresVariant?label('Choose options','বিকল্প বেছে নিন'):label('Add minimum to cart','ন্যূনতম পরিমাণ কার্টে যোগ করুন')}</Button>
              <Button variant="ghost" size="sm" className="min-h-11" onClick={()=>navigate('wishlist-detail',{itemId:id})}>{label('Personal note','ব্যক্তিগত নোট')}</Button>
              <Button variant="ghost" size="sm" className="min-h-11" disabled={busy} onClick={()=>void perform('remove',[row])}>{label('Remove','সরান')}</Button></div>
          </div></article>
      })}</div>
      {!loading&&!error&&!visible.length&&<div className="space-y-2 py-5"><Heart/><p>{rows.length?label('No loaded items meet this filter.','লোড করা পণ্যগুলোর মধ্যে কোনোটি এই শর্ত পূরণ করে না।'):label('Your wishlist is empty.','আপনার পছন্দের তালিকা খালি।')}</p>{!rows.length&&<Button onClick={()=>navigate('home')}>{label('Explore products','পণ্য দেখুন')}</Button>}</div>}
      {error&&<p role="alert">{label('Could not load your saved products.','সংরক্ষিত পণ্য লোড করা যায়নি।')}</p>}
      {loading?<p>{label('Loading saved products…','সংরক্ষিত পণ্য লোড হচ্ছে…')}</p>:(next||error)&&<Button variant="outline" onClick={()=>void load(next)}>{error?label('Retry','আবার চেষ্টা করুন'):label('Load more saved items','আরও সংরক্ষিত পণ্য দেখুন')}</Button>}
    </>}
  </section>
}
export default WishlistPage
