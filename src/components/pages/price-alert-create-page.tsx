'use client'
import {useEffect,useState} from 'react'
import {ArrowLeft, Bell} from 'lucide-react'
import {AccountGate} from '@/components/shared/account-gate'
import {listingAlertBasis,alertBasisLabel} from '@/lib/web-price-watch-basis'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'

// Price thresholds apply to the listing base, not an option, tier or checkout.
type Product={id:string;name:string;unit:string;bundleSize:number|null;basePrice:number;currency:string}
export function PriceAlertCreatePage(){
  const {isAuthenticated,user,token}=useAuthStore()
  const productId=useNavigationStore(s=>s.pageParams?.productId)
  if(!isAuthenticated)return <AccountGate title="Sign in to view price watches" message="Price watches belong to your account."/>
  return <WatchForm key={JSON.stringify([user?.id,productId])} initialProduct={productId} token={token}/>
}
function WatchForm({initialProduct,token}:{initialProduct?:string;token:string|null}){
  const {t,language}=useWebLocale(), {goBack,navigate}=useNavigationStore()
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[retry,setRetry]=useState(0)
  const [rows,setRows]=useState<Product[]|null>(null),[productId,choose]=useState(initialProduct??'')
  const [product,setProduct]=useState<Product|null>(null),[draft,setDraft]=useState('')
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [confirmed,setConfirmed]=useState(false),[pending,setPending]=useState(false),[expired,setExpired]=useState(false),[writeError,setWriteError]=useState('')
  const [stale,setStale]=useState(false)
  const basis=product?listingAlertBasis(product.unit,product.bundleSize):null
  useEffect(()=>{
    const ctrl=new AbortController()
    setProduct(null);setStale(false);setConfirmed(false);setWriteError('');setError('');setRows(null);setBusy(false)
    if(!productId&&!search)return
    setBusy(true)
    ;(async()=>{
      try{
        const r=await fetch(productId?'/api/products/'+encodeURIComponent(productId):'/api/products?'+new URLSearchParams({search,limit:'10'}),{signal:ctrl.signal,cache:'no-store'})
        const j=await r.json()
        if(!r.ok||!j.success||(productId?!j.data?.id:!Array.isArray(j.data)))throw Error()
        if(!ctrl.signal.aborted){if(productId)setProduct(j.data);else setRows(j.data)}
      }catch{if(!ctrl.signal.aborted)setError(productId?'Could not load this listing.':'Could not search listings.')}
      finally{if(!ctrl.signal.aborted)setBusy(false)}
    })()
    return ()=>ctrl.abort()
  },[productId,search,retry])
  async function save(){
    if(!product||!basis||pending||confirmed||stale)return
    setWriteError('')
    if(exactPurchaseQuantity(draft)===null){setWriteError('Enter a positive BDT target with up to two decimal places.');return}
    setPending(true)
    try{
      const r=await fetch('/api/price-alerts',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({productId:product.id,targetPrice:draft,expectedBasis:basis})})
      if(r.status===401||r.status===403){setExpired(true);return}
      const j=await r.json()
      if(r.status===409&&j.code==='price_watch_basis_changed'){setStale(true);setWriteError('The purchasing unit changed before saving. Reload the listing and review the unit before you save.');return}
      if(r.status===409){setWriteError('A watch already exists for this listing. Open your price watches to edit its target.');return}
      if(r.status===404||r.status===422){setWriteError('This listing is no longer available for a BDT price watch.');return}
      if(r.status!==201||!j.success||!j.data?.id||j.data?.productId!==product.id)throw Error()
      setConfirmed(true)
    }catch{setWriteError('Change not confirmed. Refresh before retrying.')}finally{setPending(false)}
  }
  if(expired)return <AccountGate title="Session expired" message="Sign in again to view price watches."/>
  const numerical=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD',{maximumFractionDigits:2})
  const unit=alertBasisLabel(basis,t,numerical)
  return <section className="mx-auto max-w-xl space-y-4 p-4 sm:p-6"><header className="flex items-center gap-2"><Button variant="ghost" size="icon" onClick={goBack} aria-label={t('Go back')} className="min-h-11 min-w-11"><ArrowLeft/></Button><h1 className="text-xl font-bold">{t('Watch a listing price')}</h1></header>
    {!productId?<><form className="space-y-2" onSubmit={e=>{e.preventDefault();if(query.trim()){setSearch(query.trim());setRetry(n=>n+1)}}}><label htmlFor="watch-find" className="font-medium">{t('Find a listing')}</label><div className="flex gap-2"><Input id="watch-find" value={query} onChange={e=>setQuery(e.target.value)} className="min-h-11 min-w-0"/><Button disabled={!query.trim()||busy} className="min-h-11">{t('Search')}</Button></div></form>
    {rows&&<div className="space-y-2"><p className="text-sm text-muted-foreground">{t(rows.length?'Choose a listing from these search results.':'No matching listings.')}</p>{rows.map(p=><button key={p.id} type="button" className="block min-h-11 w-full break-words rounded-xl border p-3 text-left font-semibold hover:bg-muted" onClick={()=>{setDraft('');choose(p.id)}}>{p.name}</button>)}</div>}</>:<Button variant="outline" className="min-h-11" disabled={pending} onClick={()=>{setDraft('');choose('')}}>{t('Choose another listing')}</Button>}
    {busy&&<p role="status">{t('Loading…')}</p>}
    {error&&<p role="alert">{t(error)} <Button variant="outline" onClick={()=>setRetry(n=>n+1)}>{t('Retry')}</Button></p>}
    {product&&<article className="min-w-0 space-y-4 rounded-xl border bg-card p-4"><h2 className="break-words font-semibold">{product.name}</h2>
      <p className="text-sm">{t('Current listing base price')}: {Number.isFinite(product.basePrice)&&product.currency?(product.currency==='BDT'?'৳':product.currency+' ')+numerical(product.basePrice)+(unit?' / '+unit:''):t('Unknown')}</p>
      <p className="text-sm text-muted-foreground">{t('Compare BDT base prices. Variant prices, volume discounts and freight are not included.')}</p>
      {confirmed?<p role="status" className="rounded-lg border p-3 font-medium">{t('Price watch saved.')}</p>:product.currency!=='BDT'?<p role="status">{t('This listing is not priced in BDT and cannot be watched here.')}</p>:
        !basis?<p role="status">{t('The purchase basis cannot be verified. No current price comparison is available.')}</p>:<form onSubmit={e=>{e.preventDefault();void save()}} className="space-y-2"><label className="block text-sm font-medium">{t('Target price (BDT)')}<Input className="mt-1 min-h-11" required inputMode="decimal" value={draft} onChange={e=>setDraft(e.target.value)} disabled={pending}/></label>
        <Button className="min-h-11" disabled={pending||stale||!draft.trim()}>{t('Save watch')}</Button></form>}
      {writeError&&<p role="alert" className="text-sm text-destructive">{t(writeError)} {stale&&<Button variant="outline" className="min-h-11" onClick={()=>setRetry(v=>v+1)}>{t('Reload listing')}</Button>}</p>}
    </article>}
    <Button variant="outline" className="min-h-11" onClick={()=>navigate('price-drop-alerts')}><Bell aria-hidden/>{t('View my price watches')}</Button>
  </section>
}
export default PriceAlertCreatePage
