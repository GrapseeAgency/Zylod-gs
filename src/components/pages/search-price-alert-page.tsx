'use client'
import { useEffect,useState } from 'react'
import {alertBasisLabel,type AlertBasis} from '@/lib/web-price-watch-basis'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AccountGate } from '@/components/shared/account-gate'
import { useWebLocale } from '@/lib/web-locale'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'

type Match={id:string;name:string;unit:string|null;baseUnit:string|null;bundleSize:number|null;moq:number|null}
type BasisGroup={basis:AlertBasis;matchCount:number;lowestListingPriceBDT:number;bestListing:Match}
type Watch={basisGroups?:BasisGroup[];basisCoverage?:'one_basis'|'mixed_or_unknown'|'unknown_basis_only'|'no_matches';unknownBasisMatchCount?:number;id:string;query:string;targetPrice:number|null;currentBestPrice:number|null;bestListing:Match|null;targetReached:boolean|null;isActive:boolean;matchCount:number}
export function SearchPriceAlertPage() {
  const {isAuthenticated,user,token}=useAuthStore()
  if(!isAuthenticated)return <AccountGate title="Sign in to view saved price searches" message="Your saved searches belong to your account."/>
  return <SearchWatchList key={user?.id??token} token={token}/>
}
function SearchWatchList({token}:{token:string|null}){
  const {t,language}=useWebLocale(),{navigate,goBack}=useNavigationStore()
  const [items,setItems]=useState<Watch[]|null>(null),[loading,setLoading]=useState(true),[expired,setExpired]=useState(false),[error,setError]=useState(''),[refresh,reload]=useState(0)
  const [query,setQuery]=useState(''),[price,setPrice]=useState(''),[pending,setPending]=useState(false),[open,setOpen]=useState(false)
  const [actionError,setActionError]=useState('')
  const number=(v:number)=>v.toLocaleString(language==='bn'?'bn-BD':'en-BD',{maximumFractionDigits:20})
  useEffect(()=>{
    const ctrl=new AbortController()
    setLoading(true);setError('')
    ;(async()=>{
      try{
        const r=await fetch('/api/search/price-alerts',{headers:token?{Authorization:'Bearer '+token}:{},signal:ctrl.signal,cache:'no-store'})
        if(ctrl.signal.aborted)return
        if(r.status===401||r.status===403){setExpired(true);return}
        const j=await r.json()
        if(!r.ok||!j.success||!Array.isArray(j.data))throw Error()
        if(!ctrl.signal.aborted)setItems(j.data)
      }catch{if(!ctrl.signal.aborted)setError('Could not refresh saved price searches.')}
      finally{if(!ctrl.signal.aborted)setLoading(false)}
    })()
    return ()=>ctrl.abort()
  },[token,refresh])
  async function change(method:'POST'|'PATCH'|'DELETE',id?:string,body?:{query?:string;targetPrice?:string;isActive?:boolean}){
    if(pending)return
    setPending(true);setActionError('')
    try{
      const r=await fetch('/api/search/price-alerts'+(id?'/'+encodeURIComponent(id):''),{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})})
      if(r.status===401||r.status===403){setExpired(true);return}
      const j=await r.json()
      if(!r.ok||!j.success){setActionError(typeof j.error==='string'?j.error:'Change not confirmed. Refresh before retrying.');return}
      if(method==='POST'){setPrice('');setQuery('');setOpen(false)}
      reload(n=>n+1)
    }catch{setActionError('Change not confirmed. Refresh before retrying.')}
    finally{setPending(false)}
  }
  if(expired)return <AccountGate title="Session expired" message="Sign in again to view your saved price searches."/>
  return <section className="mx-auto max-w-3xl space-y-4 px-4 py-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-bold">{t('Saved price searches')}</h1><Button variant="outline" className="min-h-11" onClick={goBack}>{t('Go back')}</Button></div>
    <p className="text-sm text-muted-foreground">{t('Refresh to compare current listing prices. This search does not send automatic price alerts.')}</p>
    <div className="flex flex-wrap gap-2"><Button className="min-h-11" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{t('New price search')}</Button><Button variant="outline" className="min-h-11" disabled={loading||pending} onClick={()=>reload(n=>n+1)}>{t('Refresh')}</Button></div>
    {open&&<form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();if(query.trim()&&price.trim())void change('POST',undefined,{query:query.trim(),targetPrice:price})}}>
      <label className="block text-sm font-medium">{t('Search term')}<Input required value={query} onChange={e=>setQuery(e.target.value)} className="mt-1 min-h-11"/></label>
      <label className="block text-sm font-medium">{t('Target price (BDT)')}<Input required inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} className="mt-1 min-h-11"/></label>
      <Button className="min-h-11" disabled={pending||!query.trim()||!price.trim()}>{t('Save')}</Button>
    </form>}
    {(error||actionError)&&<p role="alert" className="text-sm text-destructive">{t(error||actionError)}</p>}
    {loading&&<p role="status">{t('Refreshing…')}</p>}
    {items?.length===0&&!error&&<p className="rounded-xl border p-4">{t('No saved price searches.')}</p>}
    {!!items?.length&&<div className="grid gap-3 sm:grid-cols-2">{items.map(a=>{
      const best=a.bestListing
      const hasBest=!!best&&a.currentBestPrice!==null&&Number.isFinite(a.currentBestPrice)
      const unit=best?.unit==='bundle'?(t('Bundle')+(best.bundleSize&&best.baseUnit?' ('+number(best.bundleSize)+' '+best.baseUnit+')':'')):best?.unit
      return <article key={a.id} className="min-w-0 space-y-2 rounded-xl border bg-card p-4">
        <h2 className="break-words font-semibold">{a.query}</h2>
        <p>{t('Target price (BDT)')}: {typeof a.targetPrice==='number'&&Number.isFinite(a.targetPrice)?'৳'+number(a.targetPrice):t('Not recorded')}</p>
        <p className="text-sm">{t('Matching listings')}: {number(a.matchCount)}</p>
        {hasBest&&best?<div className="rounded-lg bg-muted p-3 text-sm"><p className="font-medium break-words">{best.name}</p><p>{t('Lowest price number among these listings')}: ৳{number(a.currentBestPrice!)}{unit?' / '+unit:''}</p>{best.moq!=null&&<p>{t('MOQ')}: {number(best.moq)} {unit}</p>}
        {a.matchCount>1&&<p className="text-muted-foreground">{t('Matches may use different units, pack sizes and minimum quantities. A lower listed number does not establish a better unit price.')}</p>}
        {!unit&&<p>{t('Purchase unit not recorded. This amount is not comparable to a known unit price.')}</p>}
        {a.targetReached===true&&unit&&<p>{t('This listing’s base price meets the target for its displayed unit.')}</p>}
        <Button variant="link" className="min-h-11 px-0" onClick={()=>navigate('product-detail',{productId:best.id})}>{t('View listing')}</Button></div>:<p className="text-sm text-muted-foreground">{t('No current comparison price.')}</p>}
        {a.basisCoverage==='mixed_or_unknown'&&Array.isArray(a.basisGroups)&&a.basisGroups.length>0&&<details className="rounded-lg border p-3 text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{t('Compare by purchasing unit')} ({number(a.basisGroups.length)})</summary>
          <p className="text-muted-foreground">{t('Each group shows its lowest listed BDT base price. Volume tiers, variants and freight are not included.')}</p>
          <ul className="mt-2 divide-y">{a.basisGroups.map(g=>{
            const unitName=alertBasisLabel(g.basis,t,number)
            if(!unitName||!g.bestListing?.id||!Number.isFinite(g.lowestListingPriceBDT))return null
            return <li key={JSON.stringify([g.basis.baseUnit,g.basis.bundleSize])} className="min-w-0 break-words py-2">
              <h3 className="font-medium">{unitName}</h3><p>{t('Matching listings')}: {number(g.matchCount)}</p>
              <p>{g.bestListing.name}: ৳{number(g.lowestListingPriceBDT)} / {unitName}</p>
              {typeof g.bestListing.moq==='number'&&Number.isFinite(g.bestListing.moq)&&<p>{t('MOQ')}: {number(g.bestListing.moq)} {unitName}</p>}
              <Button variant="link" className="min-h-11 px-0" onClick={()=>navigate('product-detail',{productId:g.bestListing.id})}>{t('View listing')}</Button>
            </li>
          })}</ul>
        </details>}
        {typeof a.unknownBasisMatchCount==='number'&&a.unknownBasisMatchCount>0&&<p className="text-sm text-muted-foreground">{t('Matches without a verified purchasing unit')}: {number(a.unknownBasisMatchCount)}</p>}
        <p className="text-sm">{t('Status')}: {t(a.isActive?'Active':'Paused')}</p>
        <div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-11" disabled={pending||loading||!!error} onClick={()=>void change('PATCH',a.id,{isActive:!a.isActive})}>{t(a.isActive?'Pause':'Resume')}</Button>
        <Button variant="ghost" className="min-h-11" disabled={pending||loading||!!error} onClick={()=>void change('DELETE',a.id)}>{t('Delete')}</Button>
        <Button variant="ghost" className="min-h-11" onClick={()=>navigate('search-results',{query:a.query})}>{t('Search again')}</Button></div>
      </article>})}</div>}
  </section>
}
export default SearchPriceAlertPage
