'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowUpRight,Box,Search,Store} from 'lucide-react'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {SuggestionPurchaseTerms,type SuggestionPurchaseQuote} from '@/components/shared/suggestion-purchase-terms'

type Representative=SuggestionPurchaseQuote & {id:string;name:string;image:string|null;categoryName:string|null}
type Brand={name:string;productCount:number;supplierCount:number;representativeProduct:Representative}
type Chunk={data:Brand[];pagination:{total:number;listingTotal:number;nextCursor:string|null}}
async function readBrands(term:string,cursor:string|null,signal:AbortSignal):Promise<Chunk>{
  const params=new URLSearchParams({view:'directory',search:term,limit:'24'})
  if(cursor)params.set('cursor',cursor)
  const response=await fetch('/api/brands?'+params,{signal,cache:'no-store'})
  if(!response.ok)throw Error('Directory unavailable')
  const body=await response.json()
  if(!body.success||!Array.isArray(body.data)||!Number.isSafeInteger(body.pagination?.total))throw Error('Invalid directory')
  return body
}

export function BrandShowcasePage(){
  const {navigate,goBack,pageParams}=useNavigationStore(),{language}=useWebLocale(),bn=language==='bn'
  const [input,setInput]=useState(pageParams.brand??''),term=input.trim()
  const [rows,setRows]=useState<Brand[]>([]),[total,setTotal]=useState(0),[listings,setListings]=useState(0)
  const [cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(true),[more,setMore]=useState(false)
  const [error,setError]=useState(false),[retry,setRetry]=useState(0)
  const active=useRef<AbortController|null>(null),continuation=useRef(false)
  useEffect(()=>{
    active.current?.abort()
    const controller=new AbortController();active.current=controller;continuation.current=false
    setMore(false);setLoading(true);setRows([]);setCursor(null);setError(false);setTotal(0);setListings(0)
    const timer=setTimeout(async()=>{
      try{const data=await readBrands(term,null,controller.signal)
        if(!controller.signal.aborted){setRows(data.data);setCursor(data.pagination.nextCursor);setTotal(data.pagination.total);setListings(data.pagination.listingTotal)}
      }catch{if(!controller.signal.aborted)setError(true)}finally{if(!controller.signal.aborted)setLoading(false)}
    },term?180:0)
    return()=>{clearTimeout(timer);controller.abort()}
  },[term,retry])
  async function next(){
    const controller=active.current
    if(!cursor||!controller||controller.signal.aborted||continuation.current)return
    continuation.current=true;setMore(true);setError(false)
    try{const data=await readBrands(term,cursor,controller.signal)
      if(controller.signal.aborted)return
      setRows(prev=>{const shown=new Set(prev.map(r=>r.name));return [...prev,...data.data.filter(r=>!shown.has(r.name))]})
      setTotal(data.pagination.total);setListings(data.pagination.listingTotal);setCursor(data.pagination.nextCursor)
    }catch{if(!controller.signal.aborted)setError(true)}finally{if(!controller.signal.aborted){continuation.current=false;setMore(false)}}
  }
  const num=(n:number)=>n.toLocaleString(bn?'bn-BD':'en-BD')
  return <main className="mx-auto min-h-screen max-w-6xl px-4 pb-24 pt-4 text-foreground md:px-7 md:pt-8">
    <button type="button" className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:text-primary" onClick={goBack}><ArrowLeft size={17}/>{bn?'ফিরে যান':'Back'}</button>
    <header className="rounded-2xl border border-border border-l-4 border-l-primary bg-card p-5 md:p-7">
      <div className="flex items-center gap-2 text-xs font-semibold text-primary"><Store size={17}/>{bn?'পাইকারি ক্যাটালগ':'Wholesale catalog'}</div>
      <h1 className="mt-2 text-2xl font-bold md:text-3xl">{bn?'ব্র্যান্ড তালিকা':'Brand directory'}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{bn?'সরবরাহকারীর প্রকাশিত পণ্যে ব্যবহৃত ব্র্যান্ডের নাম। একটি ব্র্যান্ড বেছে তার পণ্য, প্যাক ও ন্যূনতম অর্ডারের শর্ত দেখুন।':'These names come from suppliers’ published listings. Choose a brand to compare its products, pack sizes and minimum orders.'}</p>
      <label className="mt-5 flex max-w-xl items-center gap-2 rounded-xl border border-border bg-background px-3 focus-within:ring-2 focus-within:ring-primary"><Search size={18} aria-hidden="true"/><input className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none" type="search" aria-label={bn?'ব্র্যান্ড খুঁজুন':'Search brands'} placeholder={bn?'ব্র্যান্ড খুঁজুন':'Search brands'} value={input} onChange={e=>setInput(e.target.value)} /></label>
    </header>
    <p className="my-4 text-sm text-muted-foreground" role="status" aria-live="polite">{loading?(bn?'ব্র্যান্ড তালিকা লোড হচ্ছে…':'Loading brands…'):!error||rows.length>0?(bn?`মোট ${num(total)}টি ব্র্যান্ডের মধ্যে ${num(rows.length)}টি দেখানো হচ্ছে · ${num(listings)}টি প্রকাশিত পণ্য`:`Showing ${num(rows.length)} of ${num(total)} brands · ${num(listings)} published listings`):''}</p>
    {error&&<div role="alert" className="my-4 rounded-xl border border-border p-3 text-sm">{bn?'ব্র্যান্ড তালিকা লোড করা যায়নি।':'Could not load this part of the directory.'} {!rows.length&&<button type="button" className="min-h-11 px-3 font-semibold text-primary" onClick={()=>setRetry(n=>n+1)}>{bn?'আবার চেষ্টা করুন':'Try again'}</button>}</div>}
    {!loading&&!error&&rows.length===0&&<p className="rounded-xl border border-dashed p-6 text-sm">{bn?'এই নামে কোনো প্রকাশিত ব্র্যান্ড নেই।':'No published brand matches this search.'}</p>}
    <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map(brand=>{const p=brand.representativeProduct
        return <article key={brand.name} data-testid="brand-entry" className="min-w-0 rounded-2xl border border-border bg-card p-4">
          <h2 className="break-words text-lg font-bold">{brand.name}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{bn?`${num(brand.productCount)}টি পণ্য · ${num(brand.supplierCount)} জন সরবরাহকারী`:`${num(brand.productCount)} listings · ${num(brand.supplierCount)} suppliers`}</p>
          <div className="mt-4 flex min-w-0 items-start gap-2 border-y border-border py-3">
           {p.image?<img src={p.image} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-md bg-muted object-contain"/>:<Box className="mt-1 h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true"/>}
           <div className="min-w-0 flex-1"><p className="text-[11px] text-muted-foreground">{bn?'প্রকাশিত পণ্যের উদাহরণ':'Example listing'}</p>
            <button type="button" className="min-h-11 break-words text-left text-sm font-medium hover:underline" onClick={()=>navigate('product-detail',{productId:p.id})}>{p.name}</button></div>
           <SuggestionPurchaseTerms quote={p}/>
          </div>
          <button type="button" className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-semibold text-primary hover:underline" onClick={()=>navigate('category-products',{brand:brand.name})}>{bn?'পণ্য দেখুন':'View listings'}<ArrowUpRight size={15} aria-hidden="true"/></button>
        </article>})}
    </div>
    {cursor&&<button type="button" className="mx-auto mt-5 block min-h-11 rounded-xl border border-border px-5 text-sm font-semibold" disabled={more} onClick={next}>{more?(bn?'লোড হচ্ছে…':'Loading…'):(bn?'আরও ব্র্যান্ড দেখুন':'Show more brands')}</button>}
  </main>
}
export default BrandShowcasePage
