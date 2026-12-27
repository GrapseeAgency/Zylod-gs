'use client'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'

export function InquiryArchiveControls({query,setQuery,appliedQuery,setAppliedQuery,status,setStatus,total,loaded,loading,onRefresh}:{query:string;setQuery:(s:string)=>void;appliedQuery:string;setAppliedQuery:(s:string)=>void;status:string;setStatus:(s:string)=>void;total:number|null;loaded:number;loading:boolean;onRefresh:()=>void}){
 const {t}=useWebLocale()
 return <form className="rounded-xl border bg-card p-3 space-y-3" onSubmit={e=>{e.preventDefault();setAppliedQuery(query.trim())}}>
  <div className="flex flex-col sm:flex-row sm:items-end gap-2">
   <label className="flex-1 min-w-0 text-xs font-semibold">{t('Search private inquiries')}
    <input value={query} onChange={e=>setQuery(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border bg-background px-3 text-sm" placeholder={t('Title, question, reply, product or reference')}/>
   </label>
   <Button type="submit" className="min-h-11">{t('Search')}</Button>
   {(query||appliedQuery)&&<Button type="button" variant="outline" className="min-h-11" onClick={()=>{setQuery('');setAppliedQuery('')}}>{t('Clear search')}</Button>}
  </div>
  <div className="flex flex-wrap items-center gap-2">
   <label htmlFor="private-inquiry-status" className="text-xs font-semibold">{t('Inquiry status')}</label>
   <select id="private-inquiry-status" value={status} onChange={e=>setStatus(e.target.value)} className="min-h-11 bg-background border rounded-lg px-3 text-sm">
    {['all','open','replied','resolved','closed'].map(s=><option value={s} key={s}>{t(s)}</option>)}
   </select>
   <Button type="button" variant="outline" className="min-h-11 ml-auto" onClick={onRefresh}>{t('Refresh')}</Button>
  </div>
  {!loading&&total!==null&&<p role="status" className="text-xs text-muted-foreground">{t('Loaded inquiries')}: {loaded} / {total}</p>}
 </form>
}
