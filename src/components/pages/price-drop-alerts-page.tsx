'use client'
import {useEffect,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {AccountGate} from '@/components/shared/account-gate'
import {useWebLocale} from '@/lib/web-locale'
import {alertBasisLabel,type AlertBasis} from '@/lib/web-price-watch-basis'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'

type Status='active'|'triggered'|'expired'|'cancelled'
type Watch={targetBasis?:AlertBasis|null;currentBasis?:AlertBasis|null;comparisonEvidence?:'same_basis'|'changed_basis'|'unknown';id:string;productId:string;productName:string;status:Status;targetPrice:number;currentPrice:number;currentPriceEvidence?:'listing'|'unknown';triggerEvidence?:'recorded'|'unknown'|'none';triggerPrice:number|null;triggerNotificationId:string|null;lastNotifiedAt:string|null;unit:string|null;baseUnit:string|null;bundleSize:number|null}
const filters:Record<Status,string>={active:'Watching',triggered:'Trigger history',expired:'Expired',cancelled:'Cancelled'}
export function PriceDropAlertsPage(){
  const {isAuthenticated,user,token}=useAuthStore(),{t}=useWebLocale(),{goBack,navigate}=useNavigationStore()
  const [status,setStatus]=useState<Status>('active')
  if(!isAuthenticated)return <AccountGate title="Sign in to view price watches" message="Price watches belong to your account."/>
  return <section className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5 sm:px-6">
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-bold">{t('Listing price watches')}</h1><Button variant="outline" className="min-h-11" onClick={goBack}>{t('Go back')}</Button></header>
    <p className="text-sm text-muted-foreground">{t('Compare BDT base prices. Variant prices, volume discounts and freight are not included.')}</p>
    <Button className="min-h-11" onClick={()=>navigate('price-alert-create')}>{t('Watch a listing price')}</Button>
    <div role="group" aria-label={t('Watch status')} className="flex flex-wrap gap-2">{(Object.keys(filters) as Status[]).map(s=><Button key={s} className="min-h-11" aria-pressed={s===status} variant={s===status?'default':'outline'} onClick={()=>setStatus(s)}>{t(filters[s])}</Button>)}</div>
    <PriceList key={JSON.stringify([user?.id,status])} status={status} token={token}/>
  </section>
}
function PriceList({status,token}:{status:Status;token:string|null}){
  const {t,language}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate)
  const [page,setPage]=useState(1),[revision,reload]=useState(0),[rows,setRows]=useState<Watch[]|null>(null),[pages,setPages]=useState(0)
  const [loadError,setLoadError]=useState(false),[expired,setExpired]=useState(false)
  const [actionError,setActionError]=useState(''),[pending,setPending]=useState(false),[editing,edit]=useState(''),[draft,setDraft]=useState('')
  const locale=language==='bn'?'bn-BD':'en-BD',n=(v:number)=>v.toLocaleString(locale,{maximumFractionDigits:2}),money=(v:number)=>'৳'+n(v)
  useEffect(()=>{
    const ctrl=new AbortController();setRows(null);setLoadError(false)
    ;(async()=>{try{
      const r=await fetch('/api/price-alerts?'+new URLSearchParams({status,page:String(page),limit:'20'}),{cache:'no-store',signal:ctrl.signal,headers:token?{Authorization:'Bearer '+token}:{}})
      if(ctrl.signal.aborted)return
      if(r.status===401||r.status===403){setExpired(true);return}
      const j=await r.json()
      if(!r.ok||!j.success||!Array.isArray(j.data)||!Number.isInteger(j.pagination?.totalPages))throw Error()
      if(ctrl.signal.aborted)return
      const totalPages=j.pagination.totalPages
      if(page>Math.max(1,totalPages)){setPage(Math.max(1,totalPages));return}
      setPages(totalPages);setRows(j.data)
    }catch{if(!ctrl.signal.aborted)setLoadError(true)}})()
    return ()=>ctrl.abort()
  },[page,status,token,revision])
  async function submit(id:string,method:'DELETE'|'PATCH',expectedBasis?:AlertBasis|null){
    if(pending)return
    setActionError('')
    if(method==='PATCH'&&exactPurchaseQuantity(draft)===null){setActionError('Enter a positive BDT target with up to two decimal places.');return}
    setPending(true)
    try{
      const r=await fetch('/api/price-alerts/'+encodeURIComponent(id),{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(method==='PATCH'?{'Content-Type':'application/json'}:{})},...(method==='PATCH'?{body:JSON.stringify({targetPrice:draft,expectedBasis})}:{})})
      if(r.status===401||r.status===403){setExpired(true);return}
      const j=await r.json()
      if(!r.ok||!j.success||(method==='PATCH'&&j.data?.id!==id)){setActionError(r.status===409?'This watch changed. Refresh to see its current status.':'Change not confirmed. Refresh before retrying.');return}
      edit('');setDraft('');reload(v=>v+1)
    }catch{setActionError('Change not confirmed. Refresh before retrying.')}finally{setPending(false)}
  }
  if(expired)return <AccountGate title="Session expired" message="Sign in again to view price watches."/>
  if(loadError)return <p role="alert">{t('Could not load price watches.')} <Button variant="outline" className="min-h-11" onClick={()=>reload(v=>v+1)}>{t('Retry')}</Button></p>
  if(!rows)return <p role="status">{t('Loading…')}</p>
  return <div className="space-y-4">
    {actionError&&<p role="alert" className="text-sm text-destructive">{t(actionError)} <Button variant="outline" className="min-h-11" onClick={()=>{setActionError('');reload(v=>v+1)}}>{t('Refresh')}</Button></p>}
    {!rows.length&&<p className="rounded-xl border p-4">{t('No watches in this view.')}</p>}
    <div className="grid gap-3 md:grid-cols-2">{rows.map(a=>{
      const live=a.currentPriceEvidence==='listing'&&Number.isFinite(a.currentPrice)
      const unit=alertBasisLabel(a.currentBasis,t,n),targetUnit=alertBasisLabel(a.targetBasis,t,n)
      const comparable=live&&a.comparisonEvidence==='same_basis'&&!!targetUnit&&!!unit
      const recorded=a.triggerEvidence==='recorded'&&!!a.triggerNotificationId
      const when=a.lastNotifiedAt?new Date(a.lastNotifiedAt):null
      return <article key={a.id} className="min-w-0 space-y-3 break-words rounded-xl border bg-card p-4"><h2 className="font-semibold">{a.productName}</h2>
        <dl className="space-y-1 text-sm"><div><dt className="inline font-medium">{t('Your target')}: </dt><dd className="inline">{Number.isFinite(a.targetPrice)?money(a.targetPrice):t('Unknown')}</dd></div>
          <div><dt className="inline font-medium">{t('Original purchasing unit')}: </dt><dd className="inline">{targetUnit||t('Unknown')}</dd></div>
          <div><dt className="inline font-medium">{t('Current listing base price')}: </dt><dd className="inline">{live?money(a.currentPrice)+(unit?' / '+unit:''):t('Unknown')}</dd></div>
          {recorded&&<div><dt className="inline font-medium">{t('In-app notice recorded')}: </dt><dd className="inline">{typeof a.triggerPrice==='number'&&Number.isFinite(a.triggerPrice)?money(a.triggerPrice)+(targetUnit?' / '+targetUnit:''):t('Unknown')}{when&&Number.isFinite(when.getTime())?' · '+when.toLocaleDateString(locale):''}</dd></div>}
        </dl>
        {!recorded&&(a.triggerEvidence==='unknown'||a.status==='triggered')&&<p className="text-sm">{t('Historical status; notice unverified')}</p>}
        {a.status==='active'&&!comparable&&<p className="text-sm">{t(a.comparisonEvidence==='changed_basis'?'The purchasing unit changed. Cancel this watch and review the new unit before creating a new target.':'The purchase basis cannot be verified. No current price comparison is available.')}</p>}
        {a.status==='active'&&comparable&&a.currentPrice<=a.targetPrice&&<p className="text-sm">{t('Current base price meets your target. This comparison is not a notification receipt.')}</p>}
        <div className="flex flex-wrap gap-2">{live&&<Button variant="outline" className="min-h-11" onClick={()=>navigate('product-detail',{productId:a.productId})}>{t('View listing')}</Button>}
          {a.status==='active'&&<>{comparable&&<Button variant="outline" className="min-h-11" disabled={pending} onClick={()=>{edit(a.id);setDraft(String(a.targetPrice));setActionError('')}}>{t('Edit target')}</Button>}<Button variant="ghost" className="min-h-11" disabled={pending} onClick={()=>void submit(a.id,'DELETE')}>{t('Cancel watch')}</Button></>}
        </div>
        {editing===a.id&&a.status==='active'&&comparable&&<form className="space-y-2 border-t pt-3" onSubmit={e=>{e.preventDefault();void submit(a.id,'PATCH',a.currentBasis)}}><label className="block text-sm font-medium">{t('Target price (BDT)')}<Input required inputMode="decimal" className="mt-1 min-h-11" value={draft} onChange={e=>setDraft(e.target.value)}/></label>
          <div className="flex flex-wrap gap-2"><Button className="min-h-11" disabled={pending}>{t('Save target')}</Button><Button className="min-h-11" type="button" variant="ghost" disabled={pending} onClick={()=>{edit('');setActionError('')}}>{t('Discard changes')}</Button></div></form>}
      </article>
    })}</div>
    {pages>1&&<nav aria-label={t('Price watch pages')} className="flex flex-wrap items-center justify-center gap-2"><Button variant="outline" className="min-h-11" disabled={page===1||pending} onClick={()=>setPage(v=>v-1)}>{t('Previous')}</Button><span>{n(page)} / {n(pages)}</span><Button variant="outline" className="min-h-11" disabled={page>=pages||pending} onClick={()=>setPage(v=>v+1)}>{t('Next')}</Button></nav>}
  </div>
}
export default PriceDropAlertsPage
