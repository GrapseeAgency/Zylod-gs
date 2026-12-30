'use client'
import {useEffect,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {SupplierFollowControl} from '@/components/supplier/supplier-follow-control'

type Row={relationshipId:string;id:string;name:string;available:boolean;verified:boolean;city:string;district:string;followedAt:string;published:number|null;rating:number|null;reviews:number|null;orderCount:number}
type Result={total:number;items:Row[];nextCursor:string|null}
export function FavoriteSuppliersPage(){
  const {t}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate),user=useAuthStore(s=>s.isAuthenticated?s.user:null)
  if(!user||user.userType!=='buyer')return <main className="mx-auto max-w-2xl space-y-3 px-4 py-10"><h1 className="text-xl font-bold">{t('Saved suppliers')}</h1>
    <p>{t('Sign in as a buyer to see the suppliers you saved.')}</p>{!user&&<Button onClick={()=>navigate('login')}>{t('Sign in')}</Button>}</main>
  return <Archive key={user.id}/>
}
function Archive(){
  const {t,language}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate),fmt=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  const [input,setInput]=useState(''),[sort,setSort]=useState('recent'),[trail,setTrail]=useState(['']),[attempt,setAttempt]=useState(0)
  const q=input.trim(),after=trail.at(-1)||'',key=JSON.stringify([q,sort,after,attempt])
  const [state,setState]=useState<{key:string;data?:Result;error?:true}|null>(null),view=state?.key===key?state:null,data=view?.data
  useEffect(()=>{
    const ctl=new AbortController()
    const timer=setTimeout(async()=>{
      const qp=new URLSearchParams({q,sort});if(after)qp.set('after',after)
      try{
        const r=await fetch('/api/buyer/favorite-suppliers/window?'+qp,{signal:ctl.signal,credentials:'include',cache:'no-store'});const j=await r.json()
        if(!r.ok||!j.success||!Array.isArray(j.data?.items))throw Error()
        if(!ctl.signal.aborted)setState({key,data:j.data})
      }catch{if(!ctl.signal.aborted)setState({key,error:true})}
    },q&&!after?220:0)
    return ()=>{clearTimeout(timer);ctl.abort()}
  },[q,sort,after,key])
  return <main className="mx-auto min-h-screen max-w-5xl space-y-4 px-4 pb-24 pt-6">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">{t('Saved suppliers')}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t('Only suppliers you chose to save appear here. Placing an order does not follow a supplier.')}</p></div>
      <Button variant="outline" onClick={()=>navigate('suppliers')}>{t('Find verified suppliers')}</Button></header>
    <div className="grid gap-3 sm:grid-cols-2">
      <label htmlFor="saved-supplier-search" className="text-sm font-semibold">{t('Company, city or district')}
        <input type="search" maxLength={160} id="saved-supplier-search" value={input} onChange={e=>{setInput(e.target.value);setTrail([''])}} className="mt-1 h-11 w-full rounded-lg border bg-card px-2"/></label>
      <label htmlFor="saved-supplier-sort" className="text-sm font-semibold">{t('Sort saved suppliers')}
        <select id="saved-supplier-sort" value={sort} onChange={e=>{setSort(e.target.value);setTrail([''])}} className="mt-1 h-11 w-full rounded-lg border bg-card px-2">
          <option value="recent">{t('Recently saved')}</option><option value="rating">{t('Highest recorded rating')}</option><option value="listings">{t('Most published listings')}</option></select></label>
    </div>
    {!view?<p role="status">{t('Loading saved suppliers…')}</p>:view.error?<div role="alert"><p>{t('Could not read saved suppliers.')}</p><Button variant="outline" onClick={()=>setAttempt(i=>i+1)}>{t('Try again')}</Button></div>:null}
    {data&&<><p role="status">{t('Matching suppliers')}: {fmt(data.total)}</p>
      {!data.items.length&&<p>{t(q?'No saved suppliers match this search.':after?'No more suppliers at this position.':'You have not saved a supplier yet.')}</p>}
      <ul className="grid gap-3 md:grid-cols-2">{data.items.map(s=>{
        const place=[...new Set([s.city,s.district].filter(Boolean))].join(', ')
        return <li key={s.relationshipId} className="min-w-0 space-y-2 rounded-xl border bg-card p-4">
          <h2 className="break-words font-semibold">{s.available?<a href={'/?'+new URLSearchParams({page:'seller-storefront',supplierId:s.id})} className="text-primary underline" onClick={e=>{
            if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();navigate('seller-storefront',{supplierId:s.id})}
          }}>{s.name}</a>:s.name}</h2>
          {s.available?<><p className="break-words text-sm">{[s.verified?t('Verified supplier'):'',place].filter(Boolean).join(' · ')}</p>
            <p className="text-sm">{t('Published listings')}: {fmt(s.published??0)} · {s.rating===null?t('No recorded reviews'):t('Rating')+': '+fmt(s.rating)+' / '+fmt(5)+' ('+fmt(s.reviews??0)+')'}</p></>:
            <p className="text-sm text-muted-foreground">{t('This storefront is unavailable. Your saved relationship remains until you remove it.')}</p>}
          <p className="text-xs text-muted-foreground">{t('Your orders with this supplier')}: {fmt(s.orderCount)}</p>
          <SupplierFollowControl supplierId={s.id} relationship={s.relationshipId} allowCreate={false} onChanged={()=>setAttempt(i=>i+1)}/>
        </li>
      })}</ul></>}
    {(trail.length>1||data?.nextCursor)&&<nav aria-label={t('Saved supplier pages')} className="flex flex-wrap items-center gap-2">
      <Button variant="outline" disabled={trail.length===1} onClick={()=>setTrail(old=>old.slice(0,-1))}>{t('Previous suppliers')}</Button>
      <span>{t('Page')} {fmt(trail.length)}</span>
      <Button variant="outline" disabled={!data?.nextCursor} onClick={()=>{if(data?.nextCursor)setTrail(old=>[...old,data.nextCursor!])}}>{t('Next suppliers')}</Button>
    </nav>}
  </main>
}
export default FavoriteSuppliersPage
