'use client'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {RefreshCw,Search} from 'lucide-react'

type Status='all'|'pending'|'approved'|'rejected'|'refunded'
export function ReturnArchiveControls({query,setQuery,applied,status,setStatus,loading,loadingMore,rows,page,search,clear,refresh}:{
  query:string;setQuery:(s:string)=>void;applied:string;status:Status;setStatus:(s:Status)=>void
  loading:boolean;loadingMore:boolean;rows:{id:string}[];page:{total:number}|null
  search:()=>void;clear:()=>void;refresh:()=>Promise<void>
}) {
 const {t}=useWebLocale()
 return <div className="space-y-2">
  <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={e=>{e.preventDefault();search()}}>
   <label className="min-w-0 block text-sm font-medium"><span className="sr-only">{t('Search return requests')}</span><Input value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} placeholder={t('Return, order or reason')} className="min-h-11 text-sm"/></label>
   <Button type="submit" className="min-h-11"><Search size={16}/>{t('Search')}</Button>
  </form>
  <div className="flex flex-wrap items-center gap-2">
   <label className="text-sm min-w-0 flex-1 flex items-center gap-2"><span>{t('Return status')}</span>
    <select value={status} onChange={e=>setStatus(e.target.value as Status)} className="min-h-11 flex-1 min-w-0 bg-background border rounded-md px-2 text-sm">{(['all','pending','approved','rejected','refunded'] as Status[]).map(s=><option key={s} value={s}>{t(s==='all'?'All statuses':s)}</option>)}</select>
   </label>
   <Button type="button" variant="outline" className="min-h-11" disabled={loading||loadingMore} onClick={()=>void refresh()} aria-label={t('Refresh returns')}><RefreshCw size={15}/>{t('Refresh')}</Button>
   {(applied||query)&&<Button type="button" variant="outline" className="min-h-11" onClick={clear}>{t('Clear search')}</Button>}
  </div>
  {!loading&&<p aria-live="polite" className="text-xs text-muted-foreground">{t('Loaded return requests')}: {rows.length}{page?` / ${page.total}`:''}</p>}
 </div>
}
