'use client'
import {useEffect,useRef,useState} from 'react'
import {MapPin, Search, Warehouse} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'

interface Facility {id:string;name:string;city:string;district:string;addressLine1:string;addressLine2:string|null;supplierId:string;companyName:string;ratingAvg:number;ratingCount:number;verificationStatus:string}
interface Directory {data:Facility[];districts:string[];allDistrictTotal:number;total:number;pagination:{page:number;limit:number;hasMore:boolean;nextCursor:string|null}}
export function WarehouseLocatorPage(){
  const {t,language}=useWebLocale(),{navigate,goBack}=useNavigationStore()
  const n=(value:number)=>value.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  const [input,setInput]=useState(''),[query,setQuery]=useState(''),[district,setDistrict]=useState('')
  const [stack,setStack]=useState<(string|null)[]>([null]),cursor=stack[stack.length-1]
  const [reload,setReload]=useState(0),[result,setResult]=useState<Directory|null>(null),[error,setError]=useState('')
  const [facets,setFacets]=useState<{districts:string[];total:number}|null>(null)
  const resultLabel=useRef<HTMLParagraphElement>(null),focusResults=useRef(false)
  useEffect(()=>{if(result&&focusResults.current){focusResults.current=false;resultLabel.current?.focus()}},[result])
  useEffect(()=>{
    const controller=new AbortController();setError('');setResult(null)
    ;(async()=>{
      try{
        const params=new URLSearchParams({q:query,district,limit:'25',...(cursor?{cursor}:{})})
        const r=await fetch('/api/warehouses?'+params,{signal:controller.signal,cache:'no-store'})
        const j=await r.json()
        if(controller.signal.aborted)return
        if(r.status===400&&cursor){setError('The directory changed. Start again from the first page.');return}
        if(!r.ok||!j.success||!Array.isArray(j.data)||!Array.isArray(j.districts)||!j.pagination||!Number.isInteger(j.allDistrictTotal)||!Number.isInteger(j.total))throw Error()
        setFacets({districts:j.districts,total:j.allDistrictTotal});setResult(j)
      }catch{if(!controller.signal.aborted)setError('Could not load the warehouse directory.')}
    })()
    return ()=>controller.abort()
  },[query,district,cursor,reload])
  function restart(){setStack([null]);setReload(v=>v+1)}
  return <section className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">{t('Warehouse directory')}</h1><p className="mt-1 text-sm text-muted-foreground">{t('Supplier-published ship-from addresses. These locations do not confirm stock or offer pickup reservations.')}</p></div><Button className="min-h-11" variant="outline" onClick={goBack}>{t('Go back')}</Button></div>
    <form onSubmit={e=>{e.preventDefault();setQuery(input.trim());setDistrict('');restart()}} className="space-y-2"><label htmlFor="warehouse-query" className="text-sm font-semibold">{t('Find a warehouse, supplier or city')}</label>
      <div className="flex gap-2"><Input id="warehouse-query" maxLength={120} value={input} onChange={e=>setInput(e.target.value)} className="min-h-11 min-w-0"/><Button className="min-h-11" type="submit"><Search aria-hidden/>{t('Search')}</Button></div>
    </form>
    {facets&&<label className="block space-y-1 text-sm"><span>{t('District')}</span><select className="block min-h-11 max-w-full rounded-md border bg-background px-3" value={district} onChange={e=>{setDistrict(e.target.value);restart()}}><option value="">{t('All districts')} ({n(facets.total)})</option>{[...new Set([...facets.districts,...(district?[district]:[])])].map(d=><option key={d} value={d}>{d}</option>)}</select></label>}
    {error?<div role="alert" className="rounded-xl border p-4">{t(error)} <Button className="min-h-11" variant="outline" onClick={restart}>{t(cursor?'Restart directory':'Retry')}</Button></div>:!result?<p role="status">{t('Loading…')}</p>:<>
      <p ref={resultLabel} tabIndex={-1} className="text-sm" aria-live="polite">{t('Matching locations')}: {n(result.total)}{query?' · '+query:''}{district?' · '+district:''}</p>
      {!result.data.length?<p className="rounded-xl border p-5">{t('No published locations match these filters.')}</p>:
        <div className="grid gap-3 sm:grid-cols-2">{result.data.map(f=><article key={f.id} className="min-w-0 space-y-2 break-words rounded-xl border bg-card p-4">
          <Warehouse className="h-5 w-5 text-primary" aria-hidden/><h2 className="font-bold">{f.name}</h2>
          <p>{f.companyName}</p>{f.verificationStatus==='approved'&&<p className="text-sm text-muted-foreground">{t('Verified supplier')}</p>}
          <p className="flex items-start gap-2 text-sm"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden/>{[f.addressLine1,f.addressLine2,f.city,f.district].filter(Boolean).join(', ')}</p>
          {f.ratingCount>0&&<p className="text-sm">{t('Supplier rating')}: {n(f.ratingAvg)} ({n(f.ratingCount)})</p>}
          <Button variant="outline" className="min-h-11" onClick={()=>navigate('seller-storefront',{supplierId:f.supplierId})}>{t('View supplier')}</Button>
        </article>)}</div>}
      {(stack.length>1||result.pagination.hasMore)&&<nav aria-label={t('Warehouse directory pages')} className="flex flex-wrap items-center justify-center gap-3"><Button variant="outline" className="min-h-11" disabled={stack.length===1} onClick={()=>{focusResults.current=true;setStack(s=>s.slice(0,-1))}}>{t('Previous')}</Button><span>{t('Page')} {n(result.pagination.page)}</span>
        <Button variant="outline" className="min-h-11" disabled={!result.pagination.hasMore||!result.pagination.nextCursor} onClick={()=>{const next=result.pagination.nextCursor;if(next){focusResults.current=true;setStack(s=>s[s.length-1]===next?s:[...s,next])}}}>{t('Next')}</Button>
      </nav>}
    </>}
    <div className="flex flex-wrap gap-2"><Button variant="ghost" className="min-h-11" onClick={()=>navigate('shipping-calculator')}>{t('Shipping calculator')}</Button><Button variant="ghost" className="min-h-11" onClick={()=>navigate('buyer-orders')}>{t('My orders')}</Button></div>
  </section>
}
export default WarehouseLocatorPage
