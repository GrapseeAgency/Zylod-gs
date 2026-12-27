'use client'

import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'

type ServiceHistoryEndpoint='/api/samples'|'/api/supplier/samples'|'/api/inspections'|'/api/admin/inspections'
export type ServiceHistoryFilters={recordId:string;parentId:string;status:string}
type HistoryRow={id:string;status:string;createdAt:string}
type Page={page:number;limit:number;total:number;totalPages:number;hasMore:boolean;nextCursor:string|null}
type History<R,S>={key:string;rows:R[];stats:S|null;page:Page|null;loadedPages:number;loading:boolean;refreshing:boolean;loadingMore:boolean;needsAuth:boolean;error:string;lastUpdated:number|null}
const blank=<R,S>(key:string):History<R,S>=>({key,rows:[],stats:null,page:null,loadedPages:0,loading:true,refreshing:false,loadingMore:false,needsAuth:false,error:'',lastUpdated:null})
export const serviceHistoryFilters=(recordId='',parentId='',status=''):ServiceHistoryFilters=>({recordId,parentId,status})
const sample=(endpoint:ServiceHistoryEndpoint)=>endpoint.includes('samples')
const paramsFor=(endpoint:ServiceHistoryEndpoint,f:ServiceHistoryFilters,limit=30)=>{
  const q=new URLSearchParams({limit:String(limit)})
  if(f.recordId)q.set(sample(endpoint)?'sampleId':'inspectionId',f.recordId)
  if(f.parentId)q.set(sample(endpoint)?'productId':'orderId',f.parentId)
  if(f.status)q.set('status',f.status)
  return q
}
const readRows=<R,>(json:any,endpoint:ServiceHistoryEndpoint):R[]|null=>{
  const arr=sample(endpoint)?json?.data?.samples:json?.data?.inspections
  return Array.isArray(arr)?arr:null
}
const merge=<R extends HistoryRow>(a:R[],b:R[])=>[...new Map([...a,...b].map(row=>[row.id,row])).values()].sort((x,y)=>Date.parse(y.createdAt)-Date.parse(x.createdAt)||(x.id<y.id?1:x.id>y.id?-1:0))

/** A first page can refresh periodically; while the reader is inspecting
 * earlier pages we do not wipe loaded records or falsely label them live.
 * Deliberate refresh returns to the real latest page. Lifecycle actions
 * refresh the exact affected record and the actual matching summary. */
export function useServiceHistory<R extends HistoryRow,S=Record<string,number>>(endpoint:ServiceHistoryEndpoint,owner:string|null|undefined,seed:ServiceHistoryFilters,auto=true){
  const [filters,setFilters]=useState<ServiceHistoryFilters>(seed)
  const key=JSON.stringify([endpoint,owner,filters])
  const [view,setView]=useState<History<R,S>>(()=>blank(key))
  const entry=useRef<History<R,S>>(blank(key))
  const active=useRef(''),seq=useRef(0),metaSeq=useRef(0),busy=useRef(false)
  useLayoutEffect(()=>{active.current=key;return()=>{if(active.current===key)active.current=''}},[key])
  const update=useCallback((next:History<R,S>)=>{entry.current=next;setView(next)},[])
  const load=useCallback(async(kind:'reset'|'more'|'refresh'|'latest'='reset')=>{
    const current=entry.current
    if(!owner){update({...blank(key),loading:false,needsAuth:true});return}
    if(kind==='latest'&&(busy.current||current.loadedPages>1))return
    if(kind==='more'&&(busy.current||!current.page?.hasMore||!current.page.nextCursor))return
    const request=++seq.current
    metaSeq.current++
    busy.current=true
    update(kind==='reset'?blank(key):{...current,refreshing:kind==='refresh'||kind==='latest',loadingMore:kind==='more',error:''})
    try{
      const q=paramsFor(endpoint,filters)
      if(kind==='more'&&current.page?.nextCursor)q.set('cursor',current.page.nextCursor)
      const res=await fetch(endpoint+'?'+q.toString(),{credentials:'include'})
      const j=await res.json().catch(()=>null)
      if(request!==seq.current||active.current!==key)return
      if(res.status===401||res.status===403){update({...blank(key),loading:false,needsAuth:true});return}
      const rows=readRows<R>(j,endpoint)
      if(!res.ok||!j?.success||!rows||!j.pagination)throw Error(j?.error||'Could not load actual service history.')
      update({key,rows:kind==='more'?merge(current.rows,rows):rows,stats:(j.data?.stats??null) as S|null,page:j.pagination,loadedPages:kind==='more'?current.loadedPages+1:1,loading:false,refreshing:false,loadingMore:false,error:'',lastUpdated:Date.now(),needsAuth:false})
    }catch(e){if(request===seq.current&&active.current===key)update({...entry.current,loading:false,refreshing:false,loadingMore:false,error:e instanceof Error?e.message:'Could not load actual service history.'})}
    finally{if(request===seq.current&&active.current===key)busy.current=false}
  },[endpoint,owner,filters,key,update])
  useEffect(()=>{
    busy.current=false;void load()
    const timer=auto&&owner?setInterval(()=>{if(!document.hidden)void load('latest')},30_000):undefined
    return()=>{seq.current++;metaSeq.current++;if(timer)clearInterval(timer)}
  },[load,auto,owner])
  const reloadRecord=useCallback(async(id:string)=>{
    if(!owner||active.current!==key)return
    const request=++metaSeq.current
    try{
      const exact=paramsFor(endpoint,{recordId:id,parentId:filters.parentId,status:''},1)
      const currentQuery=paramsFor(endpoint,filters,1)
      const [one,summary]=await Promise.all([fetch(endpoint+'?'+exact,{credentials:'include'}),fetch(endpoint+'?'+currentQuery,{credentials:'include'})])
      const [a,b]=await Promise.all([one.json().catch(()=>null),summary.json().catch(()=>null)])
      if(request!==metaSeq.current||active.current!==key)return
      const row=one.ok&&a?.success?readRows<R>(a,endpoint)?.find(r=>r.id===id):undefined
      const meta=summary.ok&&b?.success&&b.pagination
      const current=entry.current
      const matching=row&&(!filters.recordId||filters.recordId===id)&&(!filters.status||row.status===filters.status)
      const rows=row?current.rows.flatMap(r=>r.id!==id?[r]:matching?[row]:[]):current.rows
      update({...current,rows,stats:meta?(b.data?.stats??current.stats):current.stats,page:meta&&current.page?{...current.page,total:b.pagination.total,totalPages:b.pagination.totalPages}:current.page,error:row&&meta?'':'Could not verify the updated service history. Refresh to retry.',lastUpdated:row&&meta?Date.now():current.lastUpdated})
    }catch{if(request===metaSeq.current&&active.current===key)update({...entry.current,error:'Could not verify the updated service history. Refresh to retry.'})}
  },[owner,key,endpoint,filters,update])
  const state=view.key===key?view:blank<R,S>(key)
  return {...state,filters,setFilters,refresh:()=>load('refresh'),refreshLatest:()=>load('latest'),loadMore:()=>load('more'),reloadRecord}
}

export function ServiceHistoryControls({kind,filters,onApply,statuses,showStatus=true}:{kind:'sample'|'inspection';filters:ServiceHistoryFilters;onApply:(filters:ServiceHistoryFilters)=>void;statuses:readonly string[];showStatus?:boolean}){
  const {t}=useWebLocale()
  const [draft,setDraft]=useState(filters)
  useEffect(()=>{setDraft(filters)},[filters])
  const reset=()=>{const f=serviceHistoryFilters();setDraft(f);onApply(f)}
  return <form className="space-y-3 rounded-xl border border-border bg-card p-4" onSubmit={e=>{e.preventDefault();onApply({recordId:draft.recordId.trim(),parentId:draft.parentId.trim(),status:showStatus?draft.status:filters.status})}}>
    <p className="font-semibold text-sm">{t(kind==='sample'?'Find recorded sample requests':'Find recorded inspections')}</p>
    <div className="grid sm:grid-cols-2 gap-3">
      <div><label className="text-xs font-semibold" htmlFor={kind+'-archive-ref'}>{t(kind==='sample'?'Exact sample reference':'Exact inspection reference')}</label><Input id={kind+'-archive-ref'} value={draft.recordId} onChange={e=>setDraft(old=>({...old,recordId:e.target.value}))} className="min-h-11 mt-1"/></div>
      <div><label className="text-xs font-semibold" htmlFor={kind+'-archive-parent'}>{t(kind==='sample'?'Exact product reference':'Exact related order reference')}</label><Input id={kind+'-archive-parent'} value={draft.parentId} onChange={e=>setDraft(old=>({...old,parentId:e.target.value}))} className="min-h-11 mt-1"/></div>
    </div>
    {showStatus&&<div><label className="text-xs font-semibold" htmlFor={kind+'-archive-status'}>{t('Request status')}</label><select id={kind+'-archive-status'} value={draft.status} onChange={e=>setDraft(old=>({...old,status:e.target.value}))} className="block w-full min-h-11 rounded-lg border border-input bg-background text-sm px-2 mt-1"><option value="">{t('All statuses')}</option>{statuses.map(s=><option key={s} value={s}>{t(s)}</option>)}</select></div>}
    <div className="flex flex-wrap gap-2"><Button type="submit" className="min-h-11">{t('Apply filters')}</Button><Button type="button" variant="outline" onClick={reset} className="min-h-11">{t('Reset filters')}</Button></div>
  </form>
}
export function ServiceHistoryPageControls({kind,loaded,page,loadingMore,refreshing,onMore,loadedPages,auto=true,lastUpdated}:{kind:'sample'|'inspection';loaded:number;page:Page|null;loadingMore:boolean;refreshing:boolean;onMore:()=>void;loadedPages:number;auto?:boolean;lastUpdated:number|null}){
  const {t}=useWebLocale()
  return <section className="space-y-2">
    {page&&<p role="status" data-service-loaded={loaded} data-service-total={page.total} className="text-sm text-muted-foreground">{t('Loaded records')}: {loaded} / {page.total}</p>}
    {page?.hasMore&&<Button type="button" variant="outline" className="w-full min-h-11" disabled={loadingMore||refreshing} onClick={onMore}>{t(loadingMore?'Loading records…':kind==='sample'?'Load more samples':'Load more inspections')}</Button>}
    {lastUpdated&&<p className="text-xs text-muted-foreground">{t('Last verified read')}: {new Date(lastUpdated).toLocaleTimeString()} {auto?' · '+t(loadedPages>1?'Latest-page auto-refresh paused while earlier records are loaded.':'Latest page checks every 30 seconds while visible.'):''}</p>}
  </section>
}
