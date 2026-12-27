'use client'

/**
 * useLiveDelivery — feeds the customer's live delivery map.
 *
 * Transport strategy (real-time only via socket.io, per project rules):
 *  1. REST: GET /api/delivery/orders/[orderId]/live gives the full snapshot
 *     (latest persisted ping, destination, OSRM route/ETA, honest notes).
 *  2. PUSH: fetches a short-lived signed room token from
 *     GET /api/delivery/orders/[orderId]/room-token (same authorization as
 *     the /live endpoint), then subscribes to the delivery socket.io room
 *     with it; every driver ping triggers an immediate snapshot refresh so
 *     route/ETA stay consistent. The token is refreshed ~8 min (it expires
 *     after 10) and re-fetched on every socket reconnect.
 *  3. FALLBACK: while the socket is disconnected OR the room join was
 *     denied, the hook polls the REST snapshot every 20s — live data never
 *     depends on the push channel and denied state is rendered honestly.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import type {DeliveryPositionState} from '@/lib/delivery-position'

export interface LivePing {
  lat: number
  lng: number
  accuracy: number | null
  speed: number | null
  heading: number | null
  recordedAt: string
}

export interface LiveLeg {
  subOrderId: string
  assignmentId:string
  assignedAt:string
  positionState:DeliveryPositionState
  status: string
  driver: { id: string; name: string }
  latestPing: LivePing | null
}

export interface LiveRouting {
  distanceM: number | null
  durationS: number | null
  geometry: [number, number][] | null
  straightLineM: number
  provider: string | null
}

export interface LiveDestination {
  lat: number
  lng: number
  label: string
  city: string
  district: string
  addressLine1: string
}

export interface LiveDeliveryData {
  live: true
  trackingStatus:DeliveryPositionState
  observedAt:string
  positionSubOrderId:string|null
  orderNumber: string
  legs: LiveLeg[]
  destination: LiveDestination | null
  routing: LiveRouting | null
  notes: string[]
}

export interface LiveDeliveryUnavailable {
  live: false
  trackingStatus?:'inactive'
  observedAt?:string
  reason: string
  message: string
  orderNumber?: string
}

export type LiveDeliveryResponse = LiveDeliveryData | LiveDeliveryUnavailable

const POLL_MS = 20_000
// Room tokens expire after 10 min (DELIVERY_ROOM_TOKEN_TTL_SECONDS) —
// re-subscribe with a fresh token before that.
const ROOM_TOKEN_REFRESH_MS = 8 * 60 * 1000

/**
 * Push-channel authorization state:
 *  - 'connecting' → socket up, token fetch / room join in flight;
 *  - 'live'       → joined the signed room, push is active;
 *  - 'denied'     → the server refused the join (missing/invalid/expired
 *    token, not signed in, or token endpoint unreachable) — NO fake push
 *    data; the 20s REST polling keeps the map honest instead.
 */
export type LiveFeedStatus = 'connecting' | 'live' | 'denied'

type SnapshotState={scope:string;data:LiveDeliveryResponse|null;loading:boolean;error:string|null;lastUpdated:Date|null}
type ActiveScope={orderId:string;disposed:boolean;pending:boolean;again:boolean;controller:AbortController|null}
const emptySnapshot=(scope:string,loading:boolean):SnapshotState=>({scope,data:null,loading,error:null,lastUpdated:null})
type Connection={scope:string;connected:boolean;feed:LiveFeedStatus}

export function useLiveDelivery(orderId:string,enabled=true){
 const [snapshot,setSnapshot]=useState(()=>emptySnapshot(orderId,enabled&&!!orderId))
 const [connection,setConnection]=useState<Connection>({scope:orderId,connected:false,feed:'connecting'})
 const current=useRef<ActiveScope|null>(null)

 const refresh=useCallback(async function refreshRecorded(){
  const scope=current.current
  if(!enabled||!orderId||!scope||scope.disposed||scope.orderId!==orderId)return
  // Pings, polling and manual refresh all request the same persisted snapshot.
  // Coalesce while one fetch is in flight, then refresh once more if needed.
  if(scope.pending){scope.again=true;return}
  scope.pending=true
  const controller=new AbortController();scope.controller=controller
  const active=()=>current.current===scope&&!scope.disposed&&!controller.signal.aborted
  setSnapshot(previous=>({...((previous.scope===orderId)?previous:emptySnapshot(orderId,true)),loading:true}))
  try{
   const res=await fetch(`/api/delivery/orders/${encodeURIComponent(orderId)}/live`,{credentials:'include',cache:'no-store',signal:controller.signal})
   if(!active())return
   if(!res.ok){
    const message=res.status===401?'Sign in to view delivery tracking.':res.status===403?'Unable to view this delivery.':res.status===404?'This order is no longer available.':res.status===429?'Too many refresh requests — waiting a moment.':`Delivery service error (${res.status}).`
    setSnapshot(previous=>({...previous,scope:orderId,loading:false,error:message,...([401,403,404].includes(res.status)?{data:null,lastUpdated:null}:{})}))
   }else{
    const json=await res.json() as LiveDeliveryResponse
    if(active())setSnapshot({scope:orderId,data:json,loading:false,error:null,lastUpdated:new Date()})
   }
  }catch{
   if(active())setSnapshot(previous=>({...previous,scope:orderId,loading:false,error:'Could not reach the delivery service.'}))
  }finally{
   scope.pending=false;scope.controller=null
   if(active()){
    setSnapshot(previous=>previous.scope===orderId?{...previous,loading:false}:previous)
    if(scope.again){scope.again=false;void refreshRecorded()}
   }
  }
 },[orderId,enabled])

 useEffect(()=>{
  if(!orderId||!enabled)return
  const scope:ActiveScope={orderId,disposed:false,pending:false,again:false,controller:null}
  current.current=scope
  queueMicrotask(()=>{if(!scope.disposed){setSnapshot(emptySnapshot(orderId,true));void refresh()}})
  const interval=setInterval(()=>{if(!document.hidden)void refresh()},POLL_MS)
  const visible=()=>{if(!document.hidden)void refresh()}
  document.addEventListener('visibilitychange',visible)
  return()=>{scope.disposed=true;scope.controller?.abort();if(current.current===scope)current.current=null;clearInterval(interval);document.removeEventListener('visibilitychange',visible)}
 },[orderId,enabled,refresh])

 useEffect(()=>{
  if(!orderId||!enabled)return
  let disposed=false
  queueMicrotask(()=>{if(!disposed)setConnection({scope:orderId,connected:false,feed:'connecting'})})
  const socket=io('/?XTransformPort=3005',{path:'/',transports:['polling','websocket'],reconnectionDelay:2000})
  const subscribeWithToken=async()=>{
   try{
    const res=await fetch(`/api/delivery/orders/${encodeURIComponent(orderId)}/room-token`,{credentials:'include',cache:'no-store'})
    if(disposed||!socket.connected)return
    const body=res.ok?await res.json():null
    if(disposed||!socket.connected)return
    if(typeof body?.token!=='string'||!body.token){setConnection({scope:orderId,connected:true,feed:'denied'});return}
    socket.emit('subscribe',{orderId,token:body.token})
   }catch{if(!disposed&&socket.connected)setConnection({scope:orderId,connected:true,feed:'denied'})}
  }
  socket.on('connect',()=>{if(disposed)return;setConnection({scope:orderId,connected:true,feed:'connecting'});void refresh();void subscribeWithToken()})
  socket.on('disconnect',()=>{if(!disposed)setConnection({scope:orderId,connected:false,feed:'connecting'})})
  socket.on('connect_error',()=>{if(!disposed)setConnection({scope:orderId,connected:false,feed:'connecting'})})
  socket.on('subscribe:ok',()=>{if(!disposed){setConnection({scope:orderId,connected:true,feed:'live'});void refresh()}})
  socket.on('subscribe:denied',()=>{if(!disposed)setConnection({scope:orderId,connected:socket.connected,feed:'denied'})})
  socket.on('delivery:ping',()=>{if(!disposed)void refresh()})
  const tokenTimer=setInterval(()=>{if(!disposed&&socket.connected)void subscribeWithToken()},ROOM_TOKEN_REFRESH_MS)
  return()=>{disposed=true;clearInterval(tokenTimer);socket.removeAllListeners();socket.disconnect()}
 },[orderId,enabled,refresh])

 const isCurrent=enabled&&snapshot.scope===orderId
 const isConnected=enabled&&connection.scope===orderId
 return {data:isCurrent?snapshot.data:null,loading:enabled&&!!orderId?(isCurrent?snapshot.loading:true):false,error:isCurrent?snapshot.error:null,lastUpdated:isCurrent?snapshot.lastUpdated:null,socketConnected:isConnected&&connection.connected,liveFeed:isConnected?connection.feed:'connecting',refresh}
}
