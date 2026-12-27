'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'

type ReturnStatus = 'all'|'pending'|'approved'|'rejected'|'refunded'
type Page = {total:number;hasMore:boolean;nextCursor:string|null}

export function useReturnArchive<T extends {id:string}>(role:'buyer'|'supplier') {
  const owner=useAuthStore(s=>s.isAuthenticated&&s.user?.userType===role?s.user.id:null)
  const endpoint=role==='buyer'?'/api/returns':'/api/seller/returns'
  const [filters,setFilters]=useState<{owner:string|null;query:string;applied:string;status:ReturnStatus}>({owner:null,query:'',applied:'',status:'all'})
  // A different signed-in account must never inherit the previous search text
  // or filtered results (which may contain a private return reference).
  const {query,applied,status}=filters.owner===owner?filters:{query:'',applied:'',status:'all' as ReturnStatus}
  const setQuery=(next:string)=>setFilters(old=>old.owner===owner?{...old,query:next}:{owner,query:next,applied:'',status:'all'})
  const setApplied=(next:string)=>setFilters(old=>old.owner===owner?{...old,applied:next}:{owner,query:next,applied:next,status:'all'})
  const setStatus=(next:ReturnStatus)=>setFilters(old=>old.owner===owner?{...old,status:next}:{owner,query:'',applied:'',status:next})
  useEffect(()=>{setFilters(old=>old.owner===owner?old:{owner,query:'',applied:'',status:'all'})},[owner])
  const [result,setResult]=useState<{scope:string;rows:T[];page:Page|null}|null>(null)
  const [loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[error,setError]=useState('')
  const scope=owner?`${owner}:${role}:${applied}:${status}`:null
  const scopeRef=useRef(scope);scopeRef.current=scope
  const sequence=useRef(0),controller=useRef<AbortController|null>(null),requestBusy=useRef(false)
  const current=result?.scope===scope?result:null
  const rows=current?.rows??[],page=current?.page??null
  const pageRef=useRef(page);pageRef.current=page
  const get=useCallback(async (cursor?:string)=>{
    if(!scope)return
    if(cursor&&requestBusy.current)return
    controller.current?.abort()
    const ctrl=new AbortController();controller.current=ctrl
    const seq=++sequence.current,append=Boolean(cursor)
    requestBusy.current=true;setError('');setLoading(!append);setLoadingMore(append)
    const args=new URLSearchParams({limit:'30',status})
    if(applied.trim())args.set('q',applied.trim())
    if(cursor)args.set('cursor',cursor)
    try{
      const res=await fetch(`${endpoint}?${args}`,{credentials:'include',signal:ctrl.signal,cache:'no-store'})
      const body=await res.json().catch(()=>null)
      if(ctrl.signal.aborted||sequence.current!==seq||scopeRef.current!==scope)return
      if(!res.ok||!body?.success||!Array.isArray(body.data))throw Error(body?.error||'Could not load your return archive.')
      const received=body.data as T[]
      const p=body.pagination
      const next:Page|null=p&&Number.isFinite(p.total)?{total:p.total,hasMore:Boolean(p.hasMore),nextCursor:p.nextCursor??null}:null
      setResult(old=>{
        if(!append||old?.scope!==scope)return {scope,rows:received,page:next}
        const combined=new Map(old.rows.map(row=>[row.id,row]))
        for(const row of received)combined.set(row.id,row)
        return {scope,rows:Array.from(combined.values()),page:next}
      })
    }catch(e){if(!ctrl.signal.aborted&&sequence.current===seq&&scopeRef.current===scope)setError(e instanceof Error?e.message:'Could not load your return archive.')}
    finally{if(!ctrl.signal.aborted&&sequence.current===seq){requestBusy.current=false;setLoading(false);setLoadingMore(false)}}
  },[scope,endpoint,status,applied])
  useEffect(()=>{
    if(!scope){controller.current?.abort();sequence.current++;requestBusy.current=false;setLoading(false);setLoadingMore(false);setResult(null);setError('');return}
    void get()
    return ()=>{controller.current?.abort();requestBusy.current=false}
  },[scope,get])
  const loadMore=()=>{const cursor=pageRef.current?.nextCursor;if(cursor&&!loadingMore&&!loading)void get(cursor)}
  const refresh=useCallback(()=>get(),[get])
  // A receipt is attached to an existing request, not a new request. Read
  // that exact row after confirmation and update it in the loaded archive
  // without throwing the supplier back to the first page.
  const refreshOne=useCallback(async(id:string)=>{
    if(!scope)return
    try{
      const params=new URLSearchParams({q:id,limit:'1',status:'all'})
      const res=await fetch(`${endpoint}?${params}`,{credentials:'include',cache:'no-store'})
      const body=await res.json().catch(()=>null)
      if(scopeRef.current!==scope)return
      const returned=Array.isArray(body?.data)?body.data.find((row:T)=>row.id===id):null
      if(!res.ok||!returned){await refresh();return}
      setResult(old=>old?.scope===scope?{...old,rows:old.rows.map(row=>row.id===id?returned:row)}:old)
    }catch{if(scopeRef.current===scope)await refresh()}
  },[scope,endpoint,refresh])
  const search=()=>{const next=query.trim();if(next===applied)void refresh();else setApplied(next)}
  const clear=()=>{setQuery('');if(applied==='')void refresh();else setApplied('')}
  return {owner,query,setQuery,applied,status,setStatus,rows,page,loading,loadingMore,error,loadMore,refresh,refreshOne,search,clear}
}
