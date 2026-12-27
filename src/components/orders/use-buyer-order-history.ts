'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'

export interface CompactBuyerOrder {
 id:string
 order_number:string
 total_amount:number
 payment_status:string
 status:string
 placed_at:string
 updated_at?:string
 shipping_address?:{label:string|null;address_line1:string|null;city:string|null;from_snapshot?:boolean}|null
 shipping_address_evidence?:'order_snapshot'|'live_unverified'|'not_recorded'
 sub_orders?:{id:string;status:string;supplier?:{company_name?:string}}[]
}
type Page={total:number;hasMore:boolean;nextCursor:string|null}
export function isCompactBuyerOrder(value:unknown):value is CompactBuyerOrder {
 const row=value as CompactBuyerOrder|null
 return Boolean(row&&typeof row.id==='string'&&row.id&&typeof row.order_number==='string'&&typeof row.placed_at==='string'&&typeof row.total_amount==='number'&&Number.isFinite(row.total_amount))
}
export function useBuyerOrderHistory({limit=20,enabled=true}:{limit?:number;enabled?:boolean}={}){
 const owner=useAuthStore(s=>s.isAuthenticated&&s.user?.userType==='buyer'?s.user.id:null)
 const [filters,setFilters]=useState<{owner:string|null;query:string;applied:string;status:string}>({owner:null,query:'',applied:'',status:'all'})
 const {query,applied,status}=filters.owner===owner?filters:{query:'',applied:'',status:'all'}
 const setQuery=(v:string)=>setFilters(old=>old.owner===owner?{...old,query:v}:{owner,query:v,applied:'',status:'all'})
 const setApplied=(v:string)=>setFilters(old=>old.owner===owner?{...old,applied:v}:{owner,query:v,applied:v,status:'all'})
 const setStatus=(v:string)=>setFilters(old=>old.owner===owner?{...old,status:v}:{owner,query:'',applied:'',status:v})
 useEffect(()=>{setFilters(old=>old.owner===owner?old:{owner,query:'',applied:'',status:'all'})},[owner])
 const scope=owner&&enabled?`${owner}:${limit}:${status}:${applied}`:null
 const scopeRef=useRef(scope);scopeRef.current=scope
 const [result,setResult]=useState<{scope:string;rows:CompactBuyerOrder[];page:Page|null}|null>(null)
 const [loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[error,setError]=useState(''),[needsAuth,setNeedsAuth]=useState(false)
 const seq=useRef(0),abort=useRef<AbortController|null>(null),busy=useRef(false)
 const current=result?.scope===scope?result:null,rows=current?.rows??[],page=current?.page??null
 const fetchPage=useCallback(async(cursor?:string)=>{
  if(!scope)return
  if(cursor&&busy.current)return
  abort.current?.abort()
  const controller=new AbortController();abort.current=controller
  const n=++seq.current,append=Boolean(cursor)
  const active=()=>!controller.signal.aborted&&seq.current===n&&scopeRef.current===scope
  busy.current=true;setLoading(!append);setLoadingMore(append);setError('');setNeedsAuth(false)
  try{
   const params=new URLSearchParams({limit:String(limit),status,...(applied?{search:applied}:{}),...(cursor?{cursor}:{page:'1'})})
   const res=await fetch(`/api/orders/my-orders?${params}`,{credentials:'include',signal:controller.signal,cache:'no-store'})
   const body=await res.json().catch(()=>null)
   if(!active())return
   if(res.status===401){setNeedsAuth(true);throw Error(body?.error||'Sign in as a buyer to see orders.')}
   if(!res.ok||!body?.success||!Array.isArray(body.data))throw Error(body?.error||'Could not load your orders.')
   const received=body.data.filter(isCompactBuyerOrder)
   if(received.length!==body.data.length)throw Error('Some order records are incomplete. Refresh or contact support rather than choosing an unverified order.')
   const p=body.pagination
   if(!p&&Number.isFinite(body.total)&&body.total>received.length)throw Error('Order archive continuation is unavailable. Refresh before choosing an older order.')
   // The older API deliberately returned a full matching archive. Until
   // pagination arrives, show those actual rows instead of stranding them.
   const next:Page|null=p&&Number.isFinite(p.total)?{total:p.total,hasMore:Boolean(p.hasMore),nextCursor:p.nextCursor??null}:Number.isFinite(body.total)?{total:body.total,hasMore:false,nextCursor:null}:null
   setResult(old=>{
    if(!append||old?.scope!==scope)return {scope,rows:received,page:next}
    return {scope,rows:Array.from(new Map([...old.rows,...received].map(row=>[row.id,row])).values()),page:next}
   })
  }catch(e){if(active())setError(e instanceof Error?e.message:'Could not load your orders.')}
  finally{if(active()){busy.current=false;setLoading(false);setLoadingMore(false)}}
 },[scope,limit,status,applied])
 useEffect(()=>{
  if(!scope){abort.current?.abort();seq.current++;busy.current=false;setLoading(false);setLoadingMore(false);setError('');setNeedsAuth(!owner);return}
  void fetchPage()
  return()=>{abort.current?.abort();busy.current=false}
 },[scope,fetchPage,owner])
 const refresh=useCallback(()=>fetchPage(),[fetchPage])
 const search=()=>{const next=query.trim();if(next===applied)void refresh();else setApplied(next)}
 const clear=()=>{setQuery('');if(applied) setApplied('');else void refresh()}
 const loadMore=()=>{if(page?.nextCursor&&!loading&&!loadingMore)void fetchPage(page.nextCursor)}
 return {owner,query,applied,setQuery,status,setStatus,rows,page,loading,loadingMore,error,needsAuth,refresh,search,clear,loadMore}
}
