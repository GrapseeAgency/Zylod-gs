'use client'
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'

export const complaintStatuses=['all','open','in_review','resolved','rejected','withdrawn'] as const
export type ComplaintStatus=typeof complaintStatuses[number]
export type ComplaintFilters={complaintId:string;orderId:string;subOrderId:string;status:ComplaintStatus}
export const complaintFilters=(params?:Record<string,string>):ComplaintFilters=>({complaintId:params?.complaintId??params?.id??'',orderId:params?.orderId??'',subOrderId:params?.subOrderId??'',status:complaintStatuses.includes(params?.status as ComplaintStatus)?params!.status as ComplaintStatus:'all'})
type Row={id:string;status:string;createdAt:string}
type Page={page:number;limit:number;total:number;totalPages:number;hasMore:boolean;nextCursor:string|null}
type View<T,S>={key:string;rows:T[];counts:S|null;notes:string[];page:Page|null;pages:number;loading:boolean;refreshing:boolean;loadingMore:boolean;needsAuth:boolean;error:string;lastUpdated:Date|null}
const blank=<T,S>(key:string):View<T,S>=>({key,rows:[],counts:null,notes:[],page:null,pages:0,loading:true,refreshing:false,loadingMore:false,needsAuth:false,error:'',lastUpdated:null})
const paramsFor=(f:ComplaintFilters,take=30)=>{const p=new URLSearchParams({status:f.status,take:String(take)});for(const k of ['complaintId','orderId','subOrderId'] as const)if(f[k])p.set(k,f[k]);return p}
const merge=<T extends Row>(a:T[],b:T[])=>[...new Map([...a,...b].map(r=>[r.id,r])).values()].sort((x,y)=>Date.parse(y.createdAt)-Date.parse(x.createdAt)||(x.id<y.id?1:x.id>y.id?-1:0))

export function useComplaintArchive<T extends Row,S=Record<string,number>>(role:'buyer'|'admin',owner:string|null|undefined,seed:ComplaintFilters,pause=false){
  const endpoint=role==='admin'?'/api/admin/complaints':'/api/complaints'
  const [filters,setFilters]=useState(seed),key=JSON.stringify([owner,role,filters])
  const [view,setView]=useState<View<T,S>>(()=>blank(key)),entry=useRef<View<T,S>>(blank(key))
  const active=useRef(''),seq=useRef(0),busy=useRef(false),metaSeq=useRef(0),paused=useRef(false)
  useLayoutEffect(()=>{active.current=key;return()=>{if(active.current===key)active.current=''}},[key])
  useLayoutEffect(()=>{paused.current=pause},[pause])
  const update=useCallback((v:View<T,S>)=>{entry.current=v;setView(v)},[])
  const read=useCallback((j:any)=>role==='admin'?j?.data?.complaints:j?.data,[role])
  const load=useCallback(async(kind:'reset'|'more'|'refresh'|'latest'='reset')=>{
    const old=entry.current
    if(!owner){update({...blank(key),loading:false,needsAuth:true});return}
    if(kind==='latest'&&(busy.current||paused.current||old.pages>1))return
    if(kind==='more'&&(busy.current||!old.page?.hasMore||!old.page.nextCursor))return
    const n=++seq.current;metaSeq.current++;busy.current=true
    update(kind==='reset'?blank(key):{...old,error:'',refreshing:kind==='refresh'||kind==='latest',loadingMore:kind==='more'})
    try{
      const p=paramsFor(filters);if(kind==='more'&&old.page?.nextCursor)p.set('cursor',old.page.nextCursor)
      const r=await fetch(endpoint+'?'+p,{credentials:'include',cache:'no-store'}),j=await r.json().catch(()=>null)
      if(n!==seq.current||active.current!==key)return
      if(r.status===401||r.status===403){update({...blank(key),loading:false,needsAuth:true});return}
      const rows=read(j)
      if(!r.ok||!j?.success||!Array.isArray(rows)||!j.pagination)throw Error(j?.error||'Could not load actual complaints.')
      update({key,rows:kind==='more'?merge(old.rows,rows):rows,counts:role==='admin'?j.data.counts??null:null,notes:role==='admin'&&Array.isArray(j.data.dataNotes)?j.data.dataNotes:[],page:j.pagination,pages:kind==='more'?old.pages+1:1,loading:false,refreshing:false,loadingMore:false,needsAuth:false,error:'',lastUpdated:new Date()})
    }catch(e){if(n===seq.current&&active.current===key)update({...entry.current,loading:false,refreshing:false,loadingMore:false,error:e instanceof Error?e.message:'Could not load actual complaints.'})}
    finally{if(n===seq.current&&active.current===key)busy.current=false}
  },[endpoint,owner,key,filters,role,read,update])
  useEffect(()=>{
    busy.current=false;void load()
    const timer=setInterval(()=>{if(!document.hidden)void load('latest')},30_000)
    return()=>{seq.current++;metaSeq.current++;clearInterval(timer)}
  },[load])
  const reloadRecord=useCallback(async(id:string)=>{
    if(!owner||active.current!==key)return
    const n=++metaSeq.current
    try{
      const exact=paramsFor({...filters,complaintId:id,status:'all'},1),summary=paramsFor(filters,1)
      const [one,meta]=await Promise.all([fetch(endpoint+'?'+exact,{credentials:'include'}),fetch(endpoint+'?'+summary,{credentials:'include'})])
      const [a,b]=await Promise.all([one.json().catch(()=>null),meta.json().catch(()=>null)])
      if(n!==metaSeq.current||active.current!==key)return
      const row=one.ok&&a?.success&&Array.isArray(read(a))?read(a).find((x:T)=>x.id===id) as T|undefined:undefined
      const validMeta=meta.ok&&b?.success&&b.pagination
      if(!row||!validMeta)throw Error('Could not verify the updated complaint. Refresh to retry.')
      const cur=entry.current,matching=(!filters.complaintId||filters.complaintId===id)&&(filters.status==='all'||row.status===filters.status)
      update({...cur,rows:cur.rows.flatMap(r=>r.id!==id?[r]:matching?[row]:[]),counts:role==='admin'?b.data.counts??cur.counts:null,notes:role==='admin'&&Array.isArray(b.data.dataNotes)?b.data.dataNotes:cur.notes,page:cur.page?{...cur.page,total:b.pagination.total,totalPages:b.pagination.totalPages}:cur.page,lastUpdated:new Date(),error:''})
    }catch(e){if(n===metaSeq.current&&active.current===key)update({...entry.current,error:e instanceof Error?e.message:'Could not verify the updated complaint. Refresh to retry.'})}
  },[owner,key,endpoint,filters,role,read,update])
  const state=view.key===key?view:blank<T,S>(key)
  return {...state,filters,setFilters,refresh:()=>load('refresh'),refreshLatest:()=>load('latest'),loadMore:()=>load('more'),reloadRecord}
}

export function ComplaintArchiveFilters({filters,onApply,showStatus=true}:{filters:ComplaintFilters;onApply:(f:ComplaintFilters)=>void;showStatus?:boolean}){
 const {t}=useWebLocale(),[draft,setDraft]=useState(filters)
 useEffect(()=>{setDraft(filters)},[filters])
 return <form className="rounded-xl border bg-card p-3 sm:p-4 space-y-3 min-w-0" onSubmit={e=>{e.preventDefault();onApply({...draft,complaintId:draft.complaintId.trim(),orderId:draft.orderId.trim(),subOrderId:draft.subOrderId.trim(),status:showStatus?draft.status:filters.status})}}>
  <h2 className="text-sm font-semibold">{t('Find recorded complaints')}</h2>
  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
   {([['complaintId','Exact complaint reference'],['orderId','Exact related order reference'],['subOrderId','Exact shipment reference']] as const).map(([k,label])=><label key={k} className="text-sm min-w-0">{t(label)}<Input id={'complaint-filter-'+k} value={draft[k]} onChange={e=>setDraft(prev=>({...prev,[k]:e.target.value}))} className="min-h-11 mt-1"/></label>)}
   {showStatus&&<label className="text-sm">{t('Request status')}<select id="complaint-filter-status" value={draft.status} onChange={e=>setDraft(prev=>({...prev,status:e.target.value as ComplaintStatus}))} className="w-full min-h-11 mt-1 rounded-md border bg-background px-2">{complaintStatuses.map(s=><option key={s} value={s}>{t(s)}</option>)}</select></label>}
  </div>
  <div className="flex flex-wrap gap-2"><Button type="submit" className="min-h-11">{t('Apply filters')}</Button><Button type="button" variant="outline" className="min-h-11" onClick={()=>{const f=complaintFilters();setDraft(f);onApply(f)}}>{t('Reset filters')}</Button></div>
 </form>
}
export function ComplaintArchivePageControls({loaded,page,pages,loadingMore,refreshing,onMore}:{loaded:number;page:Page|null;pages:number;loadingMore:boolean;refreshing:boolean;onMore:()=>void}){
 const {t}=useWebLocale()
 return <div className="space-y-2">{page&&<p role="status" className="text-sm text-muted-foreground" data-complaints-loaded={loaded} data-complaints-total={page.total}>{t('Loaded records')}: {loaded} / {page.total}</p>}{page?.hasMore&&<Button type="button" variant="outline" className="min-h-11 w-full" disabled={loadingMore||refreshing} onClick={onMore}>{t(loadingMore?'Loading records…':'Load more complaints')}</Button>}<p className="text-xs text-muted-foreground">{t(pages>1?'Latest-page auto-refresh paused while earlier records are loaded.':'Latest page checks every 30 seconds while visible.')}</p></div>
}
