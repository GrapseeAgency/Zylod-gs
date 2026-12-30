'use client'
import {useEffect,useState} from 'react'
import {Button} from '@/components/ui/button'
import {AccountGate} from '@/components/shared/account-gate'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'

interface Notice{id:string;title:string;message:string;timestamp:string;isRead:boolean}
export function PromoNotificationsPage(){
  const {isAuthenticated,user,token}=useAuthStore()
  if(!isAuthenticated)return <AccountGate title="Sign in to view promotion notices" message="Promotion notices belong to your account."/>
  return <Archive key={user?.id??token} token={token}/>
}
function Archive({token}:{token:string|null}){
  const {t,language}=useWebLocale(),{navigate,goBack}=useNavigationStore()
  const locale=language==='bn'?'bn-BD':'en-BD'
  const [page,setPage]=useState(1),[unread,setUnread]=useState(false),[version,reload]=useState(0)
  const [result,setResult]=useState<{rows:Notice[];pages:number;total:number}|null>(null),[error,setError]=useState(false),[expired,setExpired]=useState(false)
  useEffect(()=>{
    const ctrl=new AbortController();setResult(null);setError(false)
    ;(async()=>{try{
      const params=new URLSearchParams({type:'promotion',unreadOnly:String(unread),page:String(page),limit:'20'})
      const r=await fetch('/api/notifications/by-type?'+params,{headers:token?{Authorization:'Bearer '+token}:{},cache:'no-store',signal:ctrl.signal})
      if(ctrl.signal.aborted)return
      if(r.status===401||r.status===403){setExpired(true);return}
      const j=await r.json()
      if(!r.ok||!j.success||!Array.isArray(j.data)||!Number.isInteger(j.pagination?.totalPages)||!Number.isInteger(j.pagination?.total))throw Error()
      if(ctrl.signal.aborted)return
      if(page>Math.max(1,j.pagination.totalPages)){setPage(Math.max(1,j.pagination.totalPages));return}
      setResult({rows:j.data,pages:j.pagination.totalPages,total:j.pagination.total})
    }catch{if(!ctrl.signal.aborted)setError(true)}})()
    return ()=>ctrl.abort()
  },[page,unread,version,token])
  if(expired)return <AccountGate title="Session expired" message="Sign in again to view promotion notices."/>
  return <section className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-bold">{t('Promotion notices')}</h1><Button variant="outline" className="min-h-11" onClick={goBack}>{t('Go back')}</Button></header>
    <p className="text-sm text-muted-foreground">{t('These are recorded account messages. A notice alone does not confirm a current offer or a checkout discount.')}</p>
    <div className="flex flex-wrap gap-2"><Button className="min-h-11" variant={!unread?'default':'outline'} aria-pressed={!unread} onClick={()=>{setUnread(false);setPage(1)}}>{t('All notices')}</Button><Button className="min-h-11" variant={unread?'default':'outline'} aria-pressed={unread} onClick={()=>{setUnread(true);setPage(1)}}>{t('Unread only')}</Button><Button className="min-h-11" variant="ghost" onClick={()=>navigate('promo-preferences')}>{t('Notification preferences')}</Button></div>
    {error?<p role="alert">{t('Could not load promotion notices.')} <Button variant="outline" className="min-h-11" onClick={()=>reload(v=>v+1)}>{t('Retry')}</Button></p>:!result?<p role="status">{t('Loading…')}</p>:<>
      <p className="text-sm" aria-live="polite">{t('Matching notices')}: {result.total.toLocaleString(locale)}</p>
      {!result.rows.length&&<p className="rounded-xl border p-4">{t('No promotion notices in this view.')}</p>}
      <div className="grid gap-3 md:grid-cols-2">{result.rows.map(row=>{const date=new Date(row.timestamp);return <article key={row.id} className="min-w-0 space-y-2 break-words rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">{t(row.isRead?'Read':'Unread')}{Number.isFinite(date.getTime())?' · '+date.toLocaleDateString(locale):''}</p><h2 className="font-semibold">{row.title}</h2><p className="whitespace-pre-wrap text-sm">{row.message}</p>
        <Button className="min-h-11" variant="outline" onClick={()=>navigate('notification-detail',{id:row.id})}>{t('Open notice')}</Button></article>})}</div>
      {result.pages>1&&<nav aria-label={t('Promotion notice pages')} className="flex flex-wrap items-center justify-center gap-3"><Button className="min-h-11" variant="outline" disabled={page===1} onClick={()=>setPage(v=>v-1)}>{t('Previous')}</Button><span>{page.toLocaleString(locale)} / {result.pages.toLocaleString(locale)}</span><Button className="min-h-11" variant="outline" disabled={page>=result.pages} onClick={()=>setPage(v=>v+1)}>{t('Next')}</Button></nav>}
    </>}
  </section>
}
export default PromoNotificationsPage
