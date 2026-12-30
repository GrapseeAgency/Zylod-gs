'use client'
import {useEffect,useState} from 'react'
import {certStatuses,certStatusLabel,type CertificationStatus} from '@/lib/certification-date'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'

type Filing={id:string;certName:string;issuedBy:string;issuedAt:string;expiresAt:string|null;status:CertificationStatus;productId:string;productName:string}
export interface StorefrontCertRollup{total:number;active:number;expiringSoon:number;expired:number;issuers:string[];recent:Filing[]}
type Data={items:Filing[];total:number;nextCursor:string|null}
export function StorefrontCertifications({supplierId}:{supplierId:string}){
  const {t,language}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate),fmt=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  const [input,setInput]=useState(''),[status,setStatus]=useState('all'),[trail,setTrail]=useState(['']),[attempt,setAttempt]=useState(0)
  const q=input.trim(),after=trail.at(-1)||'',key=JSON.stringify([supplierId,q,status,after,attempt])
  const [state,setState]=useState<{key:string;data?:Data;error?:boolean}|null>(null),view=state?.key===key?state:null
  useEffect(()=>{
    if(!supplierId)return
    const ctl=new AbortController()
    const timer=setTimeout(async()=>{
      const params=new URLSearchParams({q,status});if(after)params.set('after',after)
      try{
        const r=await fetch('/api/suppliers/'+encodeURIComponent(supplierId)+'/certificate-window?'+params,{signal:ctl.signal,cache:'no-store'})
        const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data?.items))throw Error()
        if(!ctl.signal.aborted)setState({key,data:j.data})
      }catch{if(!ctl.signal.aborted)setState({key,error:true})}
    },q&&!after?220:0)
    return ()=>{clearTimeout(timer);ctl.abort()}
  },[supplierId,q,status,after,key])
  const data=view?.data
  const date=(iso:string)=>new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-BD',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}).format(new Date(iso))
  return <section aria-label={t('Supplier-filed certificates')} className="min-w-0 space-y-3">
    <h2 className="font-semibold">{t('Supplier-filed certificates')}</h2>
    <p className="text-sm text-muted-foreground">{t('Dates and issuers are reported by the supplier. Independent verification is not confirmed.')}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-medium" htmlFor="store-filing-search">{t('Find a filing, issuer or product')}
        <input type="search" id="store-filing-search" maxLength={160} value={input} onChange={e=>{setInput(e.target.value);setTrail([''])}} className="mt-1 h-11 w-full rounded-lg border bg-card px-2"/></label>
      <label className="text-sm font-medium" htmlFor="store-filing-state">{t('Filed date status')}
        <select id="store-filing-state" value={status} onChange={e=>{setStatus(e.target.value);setTrail([''])}} className="mt-1 h-11 w-full rounded-lg border bg-card px-2">
          <option value="all">{t('All filing dates')}</option>{certStatuses.map(k=><option key={k} value={k}>{t(certStatusLabel[k])}</option>)}</select></label>
    </div>
    {!view?<p role="status">{t('Loading supplier filings…')}</p>:view.error?<div role="alert"><p>{t('Could not load supplier filings.')}</p><Button onClick={()=>setAttempt(i=>i+1)} variant="outline">{t('Try again')}</Button></div>:null}
    {data&&<><p role="status" className="text-sm">{t('Matching filings')}: {fmt(data.total)}</p>
      {!data.items.length&&<p>{t(q||status!=='all'?'No filings match these filters.':after?'No more filings at this position.':'No certificates filed for published products.')}</p>}
      <ul className="space-y-3">{data.items.map(f=>{
        const target={page:'product-detail',productId:f.productId,tab:'certifications'}
        return <li key={f.id} className="min-w-0 space-y-1 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="break-words font-semibold">{f.certName}</h3>
            <span className="break-words rounded border px-2 py-1 text-xs">{t(certStatusLabel[f.status]||'Date status unavailable')}</span></div>
          <p className="break-words text-sm">{t('Filed issuer')}: {f.issuedBy}</p>
          <p className="text-xs text-muted-foreground">{t('Filed issue date')}: {date(f.issuedAt)} · {t('Filed expiry')}: {f.expiresAt?date(f.expiresAt):t('No expiry recorded')}</p>
          <a href={'/?'+new URLSearchParams(target)} onClick={e=>{if(e.button===0&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();navigate('product-detail',{productId:f.productId,tab:'certifications'})}}}
            className="inline-flex min-h-11 items-center break-words text-sm font-semibold text-primary underline">{t('Open product')}: {f.productName}</a>
        </li>
      })}</ul></>}
    {(trail.length>1||data?.nextCursor)&&<nav aria-label={t('Supplier filing pages')} className="flex flex-wrap items-center gap-2">
      <Button variant="outline" disabled={trail.length===1} onClick={()=>setTrail(old=>old.slice(0,-1))}>{t('Newer filings')}</Button>
      <span>{t('Page')} {fmt(trail.length)}</span>
      <Button variant="outline" disabled={!data?.nextCursor} onClick={()=>{if(data?.nextCursor)setTrail(old=>[...old,data.nextCursor!])}}>{t('Older filings')}</Button>
    </nav>}
  </section>
}
export default StorefrontCertifications
