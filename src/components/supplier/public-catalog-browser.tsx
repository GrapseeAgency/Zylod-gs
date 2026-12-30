'use client'
import { useCallback,useEffect,useRef,useState } from 'react'
import { Button } from '@/components/ui/button'
import { useWebLocale } from '@/lib/web-locale'
import { PublicListingCard,supplierCardData,type SupplierCardData } from './public-listing-card'
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-products'

type Facet={id:string;slug:string;path:string;count:number}
type FacetPage={items:Facet[];total:number;nextCursor:string|null}

export function PublicCatalogBrowser({supplierId}:{supplierId:string}) {
  const {t,language}=useWebLocale(),fmt=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  const [draft,setDraft]=useState(''),[query,setQuery]=useState(''),[chosen,setChosen]=useState<Facet|null>(null)
  const [open,setOpen]=useState(false)
  return <section aria-label={t('Supplier catalog')} className="min-w-0 space-y-4">
    <form onSubmit={e=>{e.preventDefault();setQuery(draft.trim())}} className="space-y-2">
      <label htmlFor="store-product-search" className="text-sm font-semibold">{t('Search this supplier by product or SKU')}</label>
      <div className="flex gap-2"><input id="store-product-search" type="search" value={draft} maxLength={160} onChange={e=>{setDraft(e.target.value);if(!e.target.value.trim())setQuery('')}} className="h-11 min-w-0 flex-1 rounded-lg border bg-card px-3 text-sm"/>
        <Button type="submit" className="min-h-11">{t('Search')}</Button></div>
    </form>
    <div className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" className="min-h-11 max-w-full whitespace-normal break-words" aria-expanded={open} onClick={()=>setOpen(!open)}>{t('Filter by supplier category')}</Button>
        <span className="min-w-0 break-words text-sm">{chosen?chosen.path:t('All Products')}</span>
        {chosen&&<Button type="button" variant="ghost" className="min-h-11" onClick={()=>setChosen(null)}>{t('Clear category')}</Button>}
      </div>
      {open&&<FacetChooser supplierId={supplierId} chosen={chosen?.id} onChoose={f=>{setChosen(f);setOpen(false)}}/>}
    </div>
    {query&&<p className="break-words text-sm">{t('Search results for')}: {query}</p>}
    <ProductWindow key={JSON.stringify([supplierId,chosen?.id,query])} supplierId={supplierId} category={chosen} query={query} fmt={fmt}/>
  </section>
}

function FacetChooser({supplierId,chosen,onChoose}:{supplierId:string;chosen?:string;onChoose:(f:Facet)=>void}){
  const {t,language}=useWebLocale(),fmt=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  const [input,setInput]=useState(''),[trail,setTrail]=useState(['']),[attempt,setAttempt]=useState(0)
  const q=input.trim(),after=trail.at(-1)||'',key=JSON.stringify([q,after,attempt])
  const [state,setState]=useState<{key:string;data?:FacetPage;error?:boolean}|null>(null)
  const view=state?.key===key?state:null
  useEffect(()=>{
    const ctl=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const qp=new URLSearchParams({q});if(after)qp.set('after',after)
        const r=await fetch('/api/suppliers/'+encodeURIComponent(supplierId)+'/catalog-categories?'+qp,{signal:ctl.signal,cache:'no-store'})
        const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data?.items))throw Error()
        if(!ctl.signal.aborted)setState({key,data:j.data})
      }catch{if(!ctl.signal.aborted)setState({key,error:true})}
    },q&&!after?200:0)
    return ()=>{clearTimeout(timer);ctl.abort()}
  },[supplierId,q,after,key])
  const data=view?.data
  return <div className="mt-3 space-y-2 border-t pt-3">
    <label htmlFor="store-category-search" className="block text-sm font-semibold">{t('Find a category in this catalog')}</label>
    <input id="store-category-search" type="search" maxLength={160} value={input} onChange={e=>{setInput(e.target.value);setTrail([''])}} className="h-11 w-full rounded-lg border bg-background px-3 text-sm"/>
    <p className="text-xs text-muted-foreground">{t('Category counts include this supplier’s published listings in subcategories, before keyword search.')}</p>
    {!view?<p role="status">{t('Loading categories…')}</p>:view.error?<div role="alert"><p>{t('Could not read supplier categories.')}</p><Button variant="outline" onClick={()=>setAttempt(n=>n+1)}>{t('Try again')}</Button></div>:null}
    {data&&<><p className="text-sm" role="status">{t('Matching categories')}: {fmt(data.total)}</p>
      {!data.items.length&&<p className="text-sm">{t('No categories match this search.')}</p>}
      <ul className="max-h-64 overflow-y-auto rounded-md border">{data.items.map(f=><li key={f.id}>
        <button type="button" aria-pressed={f.id===chosen} className="flex min-h-11 w-full items-start justify-between gap-2 border-b p-2 text-left text-sm hover:bg-muted focus-visible:outline-primary" onClick={()=>onChoose(f)}>
          <span className="min-w-0 break-words">{f.path} <span className="text-xs text-muted-foreground">({f.slug})</span></span><span className="shrink-0">{fmt(f.count)}</span>
        </button></li>)}</ul></>}
    {(trail.length>1||data?.nextCursor)&&<nav aria-label={t('Supplier catalog category pages')} className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={trail.length===1} onClick={()=>setTrail(old=>old.slice(0,-1))}>{t('Previous categories')}</Button>
      <Button variant="outline" disabled={!data?.nextCursor} onClick={()=>{if(data?.nextCursor)setTrail(old=>[...old,data.nextCursor!])}}>{t('Next categories')}</Button>
    </nav>}
  </div>
}

function ProductWindow({supplierId,category,query,fmt}:{supplierId:string;category:Facet|null;query:string;fmt:(n:number)=>string}){
  const {t}=useWebLocale()
  const [items,setItems]=useState<SupplierCardData[]>([]),[total,setTotal]=useState<number|null>(null)
  const [lastPage,setLastPage]=useState(0),[pages,setPages]=useState(0),[wanted,setWanted]=useState(1),[retry,setRetry]=useState(0)
  const [error,setError]=useState(false),[reading,setReading]=useState(true)
  const lock=useRef(true),categoryId=category?.id??'',categorySlug=category?.slug??''
  useEffect(()=>{
    const ctl=new AbortController();lock.current=true;setReading(true);setError(false)
    const params=new URLSearchParams({supplierId,limit:'12',page:String(wanted)})
    if(query)params.set('search',query)
    if(categoryId){params.set('categoryId',categoryId);params.set('category',categorySlug)}
    fetch('/api/products?'+params,{signal:ctl.signal,cache:'no-store'}).then(async r=>{
      const j=await r.json()
      if(!r.ok||!j.success||!Array.isArray(j.data)||!Number.isInteger(j.pagination?.total))throw Error()
      if(ctl.signal.aborted)return
      const rows:SupplierCardData[]=j.data.map(supplierCardData).filter(Boolean)
      setItems(prior=>{const seen=new Set(prior.map(x=>x.id));return wanted===1?rows:[...prior,...rows.filter(x=>!seen.has(x.id))]})
      setTotal(j.pagination.total);setPages(j.pagination.totalPages);setLastPage(wanted)
    }).catch(()=>{if(!ctl.signal.aborted)setError(true)})
      .finally(()=>{if(!ctl.signal.aborted){lock.current=false;setReading(false)}})
    return ()=>ctl.abort()
  },[supplierId,categoryId,categorySlug,query,wanted,retry])
  const canLoad=!reading&&!error&&lastPage<pages
  const loadMore=useCallback(()=>{if(!canLoad||lock.current)return;lock.current=true;setWanted(lastPage+1)},[canLoad,lastPage])
  const sentinel=useInfiniteScrollSentinel(loadMore,canLoad)
  return <div className="space-y-3">
    <h2 className="font-semibold">{t(category||query?'Matching listings':'Published listings')}{total===null?'':': '+fmt(total)}</h2>
    {reading&&<p role="status">{t('Loading…')}</p>}
    {error&&<div role="alert"><p>{t('Could not load this catalog page.')}</p><Button variant="outline" onClick={()=>setRetry(n=>n+1)}>{t('Try again')}</Button></div>}
    {!reading&&!error&&total===0&&<p>{t(category||query?'No published listings match these filters.':'This supplier has no published listings.')}</p>}
    {items.length>0&&<div className="grid grid-cols-2 gap-3 md:grid-cols-3">{items.map(p=><PublicListingCard key={p.id} item={p}/>)}</div>}
    {canLoad&&<><div ref={sentinel} className="h-px" aria-hidden="true"/><Button variant="outline" className="min-h-11 w-full" onClick={loadMore}>{t('Load more listings')} ({fmt(Math.max(0,(total??0)-items.length))})</Button></>}
  </div>
}
