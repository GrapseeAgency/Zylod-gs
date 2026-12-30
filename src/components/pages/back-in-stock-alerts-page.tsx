'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, Bell, Package, Plus } from 'lucide-react'
import { AccountGate } from '@/components/shared/account-gate'
import { Button } from '@/components/ui/button'
import { useWebLocale } from '@/lib/web-locale'
import { useAuthStore } from '@/store/auth-store'
import { useNavigationStore } from '@/store/navigation-store'

type Status = 'active' | 'notified' | 'cancelled'
type Watch = {
  id: string; productId: string; productName: string; productImage: string | null
  variantId: string | null; variantLabel: string | null; stockEvidence?: 'listing'|'exact_variant'|'unknown'
  unit?: string|null; baseUnit?: string|null; bundleSize?: number|null; currency?: string|null
  notificationEvidence?:'recorded'|'unknown'|'none'; restockNotificationId?:string|null
  inStock: boolean; stockQuantity: number; currentPrice: number; status: Status; lastNotifiedAt: string|null
}
const statuses: Record<Status,string> = {active:'Watching', notified:'Notification history', cancelled:'Cancelled'}
export function BackInStockAlertsPage() {
  const {isAuthenticated,user,token} = useAuthStore()
  if (!isAuthenticated) return <AccountGate title="Sign in to view your stock watches" message="Stock watches belong to your account."/>
  return <WatchArchive key={user?.id??token} token={token}/>
}

function WatchArchive({token}:{token:string|null}) {
  const {t}=useWebLocale()
  const {navigate,goBack}=useNavigationStore()
  const [status,setStatus]=useState<Status>('active')
  return <section className="mx-auto w-full max-w-4xl space-y-5 px-4 py-5 sm:px-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><Button variant="ghost" size="icon" className="min-h-11 min-w-11" onClick={goBack} aria-label={t('Go back')}><ArrowLeft/></Button><h1 className="text-xl font-bold">{t('Stock watches')}</h1></div>
      <Button className="min-h-11" onClick={()=>navigate('stock-alert-create')}><Plus aria-hidden/>{t('Watch a product')}</Button>
    </div>
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('Watch status')}>
      {(Object.keys(statuses) as Status[]).map(s=><Button key={s} className="min-h-11" variant={s===status?'default':'outline'} aria-pressed={s===status} onClick={()=>setStatus(s)}>{t(statuses[s])}</Button>)}
    </div>
    <WatchList key={status} status={status} token={token}/>
  </section>
}

function WatchList({status,token}:{status:Status;token:string|null}) {
  const {t,language}=useWebLocale()
  const navigate=useNavigationStore(s=>s.navigate)
  const [page,setPage]=useState(1), [refresh,reload]=useState(0)
  const [result,setResult]=useState<{rows:Watch[];pages:number}|null>(null)
  const [error,setError]=useState(''), [expired,setExpired]=useState(false)
  const [cancelling,setCancelling]=useState<string|null>(null), [actionError,setActionError]=useState('')
  const locale=language==='bn'?'bn-BD':'en-BD'
  const number=(n:number)=>n.toLocaleString(locale,{maximumFractionDigits:2})
  const headers:Record<string,string>=token?{Authorization:'Bearer '+token}:{}
  useEffect(()=>{
    const controller=new AbortController()
    setResult(null);setError('');setActionError('');setExpired(false)
    ;(async()=>{
      try {
        const r=await fetch('/api/stock-alerts?'+new URLSearchParams({status,page:String(page),limit:'20'}),{headers:token?{Authorization:'Bearer '+token}:{},signal:controller.signal,cache:'no-store'})
        if(controller.signal.aborted)return
        if(r.status===401||r.status===403){setExpired(true);return}
        const j=await r.json()
        if(!r.ok||!j.success||!Array.isArray(j.data)||!Number.isInteger(j.pagination?.totalPages))throw Error()
        if(controller.signal.aborted)return
        if(page>Math.max(1,j.pagination.totalPages)){setPage(Math.max(1,j.pagination.totalPages));return}
        setResult({rows:j.data,pages:j.pagination.totalPages})
      } catch {if(!controller.signal.aborted)setError('Could not load stock watches.')}
    })()
    return ()=>controller.abort()
  },[page,status,token,refresh])
  async function cancel(id:string) {
    if(cancelling)return
    setCancelling(id);setActionError('')
    try {
      const r=await fetch('/api/stock-alerts/'+encodeURIComponent(id),{method:'DELETE',headers})
      if(r.status===401||r.status===403){setExpired(true);return}
      if(!r.ok||!(await r.json()).success)throw Error()
      reload(n=>n+1)
    } catch {setActionError('Cancellation was not confirmed. Refresh before retrying.')}
    finally{setCancelling(null)}
  }
  if(expired)return <AccountGate title="Session expired" message="Sign in again to view your stock watches."/>
  if(error)return <div role="alert">{t(error)} <Button variant="outline" onClick={()=>reload(n=>n+1)}>{t('Retry')}</Button></div>
  if(!result)return <p role="status">{t('Loading stock watches…')}</p>
  return <div className="space-y-4">
    {actionError&&<p role="alert">{t(actionError)} <Button variant="outline" onClick={()=>reload(n=>n+1)}>{t('Refresh')}</Button></p>}
    {!result.rows.length&&<p className="rounded-xl border p-6">{t('No watches in this view.')}</p>}
    <div className="grid gap-3 md:grid-cols-2">{result.rows.map(row=>{
      const known=row.stockEvidence==='exact_variant'||row.stockEvidence==='listing'
      const unit=row.unit==='bundle'?(t('Bundle')+(row.bundleSize&&row.baseUnit?' ('+number(row.bundleSize)+' '+row.baseUnit+')':'')):row.unit
      const currency=row.currency?.trim().toUpperCase()
      const money=currency&&Number.isFinite(row.currentPrice)?(currency==='BDT'?'৳':currency+' ')+number(row.currentPrice):null
      const noticeDate=row.lastNotifiedAt?new Date(row.lastNotifiedAt):null
      return <article key={row.id} className="min-w-0 rounded-2xl border bg-card p-4">
        <div className="flex items-start gap-3">{row.productImage?<img src={row.productImage} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover"/>:<Package className="h-10 w-10 shrink-0 text-muted-foreground" aria-hidden/>}
          <div className="min-w-0 break-words"><h2 className="font-semibold">{row.productName}</h2><p className="text-sm text-muted-foreground">{row.variantLabel??(row.variantId?t('Selected variant'):t('Whole listing'))}</p></div></div>
        <dl className="mt-3 space-y-1 break-words text-sm">
          <div><dt className="inline font-medium">{t('Current availability')}: </dt><dd className="inline">{!known?t('Unknown'):row.inStock&&Number.isFinite(row.stockQuantity)?number(row.stockQuantity)+(unit?' '+unit:''):t('Not currently available')}</dd></div>
          <div><dt className="inline font-medium">{t('Listed price')}: </dt><dd className="inline">{known&&money?money+(unit?' / '+unit:''):t('Unknown')}</dd></div>
          {row.status==='notified'&&<div><dt className="inline font-medium">{t(row.notificationEvidence==='recorded'&&row.restockNotificationId?'In-app notice recorded':'Historical status; notice unverified')}: </dt><dd className="inline">{noticeDate&&Number.isFinite(noticeDate.getTime())?noticeDate.toLocaleDateString(locale):t('Date not recorded')}</dd></div>}
        </dl>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-2">
          <Button className="min-h-11" variant="outline" onClick={()=>navigate('product-detail',{productId:row.productId})}>{t('View listing')}</Button>
          {row.status==='active'&&<Button className="min-h-11" variant="ghost" disabled={!!cancelling} onClick={()=>void cancel(row.id)}>{t('Cancel watch')}</Button>}
        </div></article>
    })}</div>
    {result.pages>1&&<nav className="flex flex-wrap items-center justify-center gap-3" aria-label={t('Stock watch pages')}><Button disabled={page===1} className="min-h-11" variant="outline" onClick={()=>setPage(n=>n-1)}>{t('Previous')}</Button><span>{number(page)} / {number(result.pages)}</span><Button disabled={page>=result.pages} className="min-h-11" variant="outline" onClick={()=>setPage(n=>n+1)}>{t('Next')}</Button></nav>}
    <p className="flex items-start gap-2 text-sm text-muted-foreground"><Bell className="mt-0.5 h-4 w-4 shrink-0" aria-hidden/>{t('Restock notices depend on recorded stock changes and your notification settings.')}</p>
  </div>
}
export default BackInStockAlertsPage
