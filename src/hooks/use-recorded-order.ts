'use client'

import {useCallback,useEffect,useRef,useState} from 'react'

type Snapshot<T>={orderId:string;order:T|null;loading:boolean;error:string;needsAuth:boolean;notFound:boolean;lastUpdated:Date|null}
const empty=<T,>(orderId:string):Snapshot<T>=>({orderId,order:null,loading:!!orderId,error:'',needsAuth:false,notFound:false,lastUpdated:null})
type Scope={orderId:string;controller:AbortController|null;disposed:boolean}

/** Keep previously recorded order details during transient refresh failures.
 * A changed order ID must never show the prior order's shipments. */
export function useRecordedOrder<T extends {id:string}>(orderId:string){
 const [snapshot,setSnapshot]=useState<Snapshot<T>>(()=>empty(orderId))
 const scopeRef=useRef<Scope|null>(null)
 const refresh=useCallback(async()=>{
  const scope=scopeRef.current
  if(!orderId||!scope||scope.orderId!==orderId||scope.disposed||scope.controller)return
  const controller=new AbortController()
  scope.controller=controller
  const active=()=>scopeRef.current===scope&&!scope.disposed&&!controller.signal.aborted
  setSnapshot(previous=>({...((previous.orderId===orderId)?previous:empty<T>(orderId)),loading:true}))
  try{
   const response=await fetch(`/api/orders/${encodeURIComponent(orderId)}`,{credentials:'include',cache:'no-store',signal:controller.signal})
   const json=await response.json().catch(()=>null)
   if(!active())return
   if(!response.ok||!json?.success||json?.data?.id!==orderId){
    const terminal=[401,403,404].includes(response.status)
    setSnapshot(previous=>({...previous,orderId,loading:false,needsAuth:response.status===401,notFound:response.status===404,error:json?.error||`Could not load order (HTTP ${response.status}).`,...(terminal?{order:null,lastUpdated:null}:{})}))
   }else setSnapshot({orderId,order:json.data as T,loading:false,error:'',needsAuth:false,notFound:false,lastUpdated:new Date()})
  }catch{
   if(active())setSnapshot(previous=>({...previous,loading:false,error:'Could not reach the order service.'}))
  }finally{scope.controller=null}
 },[orderId])
 useEffect(()=>{
  const scope:Scope={orderId,controller:null,disposed:false}
  scopeRef.current=scope
  if(orderId)queueMicrotask(()=>{if(!scope.disposed)void refresh()})
  const interval=setInterval(()=>{if(!document.hidden)void refresh()},20_000)
  const visible=()=>{if(!document.hidden)void refresh()}
  document.addEventListener('visibilitychange',visible)
  return()=>{scope.disposed=true;scope.controller?.abort();clearInterval(interval);document.removeEventListener('visibilitychange',visible)}
 },[orderId,refresh])
 return {...(snapshot.orderId===orderId?snapshot:empty<T>(orderId)),refresh}
}
