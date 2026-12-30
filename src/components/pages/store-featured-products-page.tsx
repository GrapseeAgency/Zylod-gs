'use client'
import {useEffect,useState} from 'react'
import {Button} from '@/components/ui/button'
import {AccountGate} from '@/components/shared/account-gate'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {featuredIds,FEATURED_LIMIT} from '@/lib/store-featured-ids'
import {sectionObject} from '@/lib/storefront-sections'
import {SellerQuoteCatalogSearch,useSellerQuoteCatalog} from '@/components/rfq/seller-quote-catalog'

export function StoreFeaturedProductsPage(){
  const user=useAuthStore(s=>s.user)
  if(!user)return <AccountGate title="Sign in to manage featured listings" message="Sign in to publish your own supplier collection."/>
  if(user.userType!=='supplier')return <AccountGate title="Supplier accounts only" message="Only suppliers can publish a storefront collection." showBecomeSupplier/>
  return <CollectionEditor key={user.id} owner={user.id}/>
}
function CollectionEditor({owner}:{owner:string}){
  const {t,language}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate)
  const [ids,setIds]=useState<string[]>([]),[baseline,setBaseline]=useState<{raw:unknown;ids:string[];supplier:string}|null>(null)
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0),[saved,setSaved]=useState(false),[stale,setStale]=useState(false)
  const catalog=useSellerQuoteCatalog(baseline?owner:'',ids),byId=new Map(catalog.rows.map(r=>[r.id,r]))
  const edited=!!baseline&&JSON.stringify(ids)!==JSON.stringify(baseline.ids)
  useEffect(()=>{
    let active=true;setLoading(true);setError('');setBaseline(null);setStale(false);setSaved(false)
    fetch('/api/supplier/storefront',{credentials:'include',cache:'no-store'}).then(async res=>{
      const j=await res.json()
      if(!res.ok||!j?.success||typeof j.data?.id!=='string')throw Error('Could not load the saved collection.')
      const sections=sectionObject(j.data.storeCustomization?.customSections)
      if(!sections)throw Error('This collection could not be read.')
      const raw=sections.featuredProductIds??null,selected=raw===null?[]:featuredIds(raw)
      if(!selected)throw Error('This collection could not be read.')
      if(active){setBaseline({raw,ids:selected,supplier:j.data.id});setIds(selected)}
    }).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)})
    return()=>{active=false}
  },[owner,reload])
  const change=(newIds:string[])=>{setSaved(false);setIds(newIds)}
  const move=(i:number,d:number)=>{if(i+d<0||i+d>=ids.length)return;const ordered=[...ids];[ordered[i],ordered[i+d]]=[ordered[i+d],ordered[i]];change(ordered)}
  const missing=!catalog.loading&&!catalog.error&&ids.some(id=>!byId.has(id))
  async function publish(){
    if(!baseline||busy||stale||!edited||catalog.loading||catalog.error||missing)return
    setBusy(true);setError('');setSaved(false)
    try{
      const r=await fetch('/api/supplier/storefront',{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({customSections:{featuredProductIds:ids},expectedCustomSections:{featuredProductIds:baseline.raw}})})
      const j=await r.json().catch(()=>null)
      if(!r.ok){if(r.status===409){setStale(true);catalog.retry()}throw Error(j?.error||'Could not confirm the saved collection.')}
      const returned=sectionObject(j?.data?.customSections)?.featuredProductIds
      if(!j?.success||JSON.stringify(returned)!==JSON.stringify(ids))throw Error('Could not confirm the saved collection.')
      setBaseline({...baseline,raw:returned,ids:[...ids]});setSaved(true)
    }catch(e){setError(e instanceof Error?e.message:'Could not confirm the saved collection.')}finally{setBusy(false)}
  }
  const n=(v:number)=>v.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  return <main className="mx-auto max-w-4xl min-w-0 space-y-5 p-4 pb-24 [overflow-wrap:anywhere]">
    <header className="space-y-2"><h1 className="text-xl font-semibold">{t('Edit featured listings')}</h1><p className="text-sm text-muted-foreground">{t('Choose up to eight published listings. Their order here is their order on your public Featured tab.')}</p></header>
    {error&&<div role="alert" className="rounded-lg border p-3 text-sm space-y-2"><p>{t(error)}</p>{(!baseline||stale)&&<Button variant="outline" type="button" onClick={()=>setReload(v=>v+1)}>{t(stale?'Reload saved collection and discard this draft':'Retry')}</Button>}</div>}
    {loading?<p role="status">{t('Loading…')}</p>:baseline&&<>
      <section className="space-y-2"><h2 className="font-semibold">{t('Selected listings')}: {n(ids.length)} / {n(FEATURED_LIMIT)}</h2>
        {!ids.length&&<p className="text-sm text-muted-foreground">{t('No listings selected.')}</p>}
        <ol className="space-y-2">{ids.map((id,i)=>{
          const p=byId.get(id)
          return <li key={id} className="rounded-lg border p-3">
            <div className="text-sm font-semibold">{n(i+1)}. {p?p.name:catalog.loading?t('Loading…'):catalog.error?t('Could not load your approved catalog.'):t('No longer published')}</div>
            <p className="text-xs font-mono break-all">{p?.sku||id}</p>
            <div className="mt-2 flex flex-wrap gap-2">{[[-1,'Move up'],[1,'Move down']].map(([d,label])=><Button type="button" variant="outline" className="min-h-11" key={d} disabled={busy||stale||i+Number(d)<0||i+Number(d)>=ids.length} onClick={()=>move(i,Number(d))}>{t(String(label))}</Button>)}
              <Button type="button" variant="ghost" className="min-h-11" disabled={busy||stale} onClick={()=>change(ids.filter(x=>x!==id))}>{t('Remove')}</Button></div>
          </li>
        })}</ol>
      </section>
      <section className="space-y-2"><SellerQuoteCatalogSearch id="featured-catalog-search" model={catalog} disabled={busy||stale}/>
        {!catalog.loading&&!catalog.error&&catalog.ids.map(id=>{const p=byId.get(id);return p&&<button type="button" className="block min-h-11 w-full rounded-lg border px-3 py-2 text-start text-sm disabled:opacity-60" key={id}
          disabled={busy||stale||ids.includes(id)||ids.length>=FEATURED_LIMIT} onClick={()=>change([...ids,id])}>{t(ids.includes(id)?'Selected':'Select')}: {p.name}{p.sku&&' · '+p.sku}</button>})}
      </section>
      {missing&&<p role="status">{t('Remove unpublished listings before saving this collection.')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" type="button" disabled={!edited||busy||stale||catalog.loading||catalog.error||missing} onClick={publish}>{t(busy?'Saving…':'Publish collection')}</Button>
        <Button className="min-h-11" type="button" variant="outline" disabled={busy} onClick={()=>navigate('seller-storefront',{supplierId:baseline.supplier,tab:'featured'})}>{t('View public collection')}</Button>
      </div>
      {saved&&<p role="status">{t('Collection saved.')}</p>}
    </>}
  </main>
}
export default StoreFeaturedProductsPage
