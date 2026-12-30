'use client'

import {useCallback,useLayoutEffect,useRef,useSyncExternalStore} from 'react'
import {parseSampleItem,type SampleItem} from '@/lib/sample-request-terms'
import {useWebLocale} from '@/lib/web-locale'

export type ServiceRail='sample'|'inspection'
type SamplePayload={productId:string;quantity:number;variantId?:string;shippingAddressId?:string;expectedItem?:SampleItem}
type InspectionPayload={orderId:string;inspectorType:'self'|'third_party';note?:string}
type Payload=SamplePayload|InspectionPayload
type ReviewedLine={label:string;value:string}
export type ServiceAttempt={key:string;rail:ServiceRail;payload:Payload;reviewed:ReviewedLine[]}
type Snapshot={ready:boolean;attempt:ServiceAttempt|null;storageError:boolean;needsReview:boolean}
export type RecordedServiceReceipt={id:string;initialStatus:'requested'|'pending';createdAt:string;currentStatus:string;replayed:boolean}
const waiting:Snapshot={ready:false,attempt:null,storageError:false,needsReview:false}
const empty:Snapshot={ready:true,attempt:null,storageError:false,needsReview:false}
const entries=new Map<string,Snapshot>()
const listeners=new Map<string,Set<()=>void>>()
const attemptKey=(owner:string|null|undefined,rail:ServiceRail,target:string)=>owner&&target?'zylod-service-attempt-v1:'+encodeURIComponent(owner)+':'+rail+':'+encodeURIComponent(target):''
const nonempty=(v:unknown):v is string=>typeof v==='string'&&v.length>0
const stringOptional=(v:unknown)=>v===undefined||nonempty(v)
function validPayload(rail:ServiceRail,target:string,v:unknown):v is Payload {
  if(!v||typeof v!=='object')return false
  const p=v as Record<string,unknown>
  if(rail==='sample'){
    const expected=p.expectedItem===undefined?null:parseSampleItem(JSON.stringify(p.expectedItem))
    if(p.expectedItem!==undefined&&(!expected||expected.productId!==target||expected.variantId!==(p.variantId??null)))return false
    return p.productId===target&&typeof p.quantity==='number'&&Number.isFinite(p.quantity)&&p.quantity>=1&&p.quantity<=100&&stringOptional(p.variantId)&&stringOptional(p.shippingAddressId)&&Object.keys(p).every(k=>['productId','quantity','variantId','shippingAddressId','expectedItem'].includes(k))
  }
  return p.orderId===target&&(p.inspectorType==='self'||p.inspectorType==='third_party')&&stringOptional(p.note)&&Object.keys(p).every(k=>['orderId','inspectorType','note'].includes(k))
}
function loadAttempt(scope:string,rail:ServiceRail,target:string):Snapshot {
  let raw:string|null
  try{raw=sessionStorage.getItem(scope)}catch{return {ready:true,attempt:null,storageError:true,needsReview:false}}
  if(!raw)return empty
  try{
    const a=JSON.parse(raw)
    if(a?.rail!==rail||typeof a.key!=='string'||!/^[-A-Za-z0-9_]{16,100}$/.test(a.key)||!validPayload(rail,target,a.payload)||!Array.isArray(a.reviewed)||!a.reviewed.every((line:ReviewedLine)=>typeof line?.label==='string'&&typeof line?.value==='string')){
      // Do not turn an unreadable prior attempt into an automatic new request.
      return {ready:true,attempt:null,storageError:true,needsReview:true}
    }
    return {ready:true,attempt:a,storageError:false,needsReview:false}
  }catch{return {ready:true,attempt:null,storageError:true,needsReview:true}}
}
function notify(scope:string,snapshot:Snapshot){
  entries.set(scope,snapshot)
  listeners.get(scope)?.forEach(fn=>fn())
}
function write(scope:string,attempt:ServiceAttempt|null){
  let storageError=false
  try{if(attempt) sessionStorage.setItem(scope,JSON.stringify(attempt));else sessionStorage.removeItem(scope)}
  catch{storageError=true}
  notify(scope,{ready:true,attempt,storageError,needsReview:false})
}

/** Only an explicitly submitted, exact buyer/rail/target payload is saved.
 * Read and mutation observers share the same committed scope; no request is
 * sent by an effect, and changing account never reuses another buyer's key. */
export function useServiceRequestAttempt(owner:string|null|undefined,rail:ServiceRail,target:string){
  const scope=attemptKey(owner,rail,target)
  const active=useRef('')
  useLayoutEffect(()=>{
    active.current=scope
    return()=>{if(active.current===scope)active.current=''}
  },[scope])
  const subscribe=useCallback((fn:()=>void)=>{
    if(!scope)return ()=>{}
    let group=listeners.get(scope)
    if(!group){ group=new Set();listeners.set(scope,group) }
    group.add(fn)
    if(!entries.has(scope))notify(scope,loadAttempt(scope,rail,target))
    return()=>{group?.delete(fn);if(group?.size===0)listeners.delete(scope)}
  },[scope,rail,target])
  const getSnapshot=useCallback(()=>scope?(entries.get(scope)??waiting):waiting,[scope])
  const state=useSyncExternalStore(subscribe,getSnapshot,()=>waiting)
  function reserve(payload:Payload,reviewed:ReviewedLine[]):ServiceAttempt|null{
    if(!scope||active.current!==scope||!validPayload(rail,target,payload))return null
    const current=entries.get(scope)
    if(!current?.ready||current.attempt||current.needsReview)return null
    const a:ServiceAttempt={key:crypto.randomUUID(),rail,payload,reviewed}
    write(scope,a)
    return a
  }
  function clear(key:string){
    if(scope&&entries.get(scope)?.attempt?.key===key)write(scope,null)
  }
  function discard(){
    if(scope&&active.current===scope)write(scope,null)
  }
  return {...state,reserve,clear,discard,isCurrent:()=>!!scope&&active.current===scope}
}

export function serviceReceiptFromResponse(json:unknown,rail:ServiceRail):RecordedServiceReceipt|null {
  if(!json||typeof json!=='object')return null
  const j=json as {success?:boolean;replayed?:boolean;data?:{sampleId?:string;inspectionId?:string;status?:string};filingReceipt?:{id?:string;status?:string;createdAt?:string}}
  const receipt=j.filingReceipt
  const id=rail==='sample'?j.data?.sampleId:j.data?.inspectionId
  const initialStatus=rail==='sample'?'requested':'pending'
  if(!j.success||typeof j.replayed!=='boolean'||!nonempty(id)||!nonempty(j.data?.status)||receipt?.id!==id||receipt?.status!==initialStatus||!nonempty(receipt.createdAt)||!Number.isFinite(Date.parse(receipt.createdAt)))return null
  return {id,initialStatus,createdAt:receipt.createdAt,currentStatus:j.data.status,replayed:j.replayed}
}

export function ServiceAttemptReview({attempt,storageError}:{attempt:ServiceAttempt;storageError:boolean}){
  const {t}=useWebLocale()
  return <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" role="status">
    <p className="font-semibold">{t('Earlier request response not confirmed')}</p>
    <p>{t('Recover this exact earlier request before starting another. The following details were reviewed in this browser, not confirmed by the server.')}</p>
    <dl className="space-y-1">
      {attempt.reviewed.map((line,i)=><div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-2"><dt>{t(line.label)}</dt><dd className="break-words font-medium">{line.value}</dd></div>)}
    </dl>
    {storageError&&<p>{t('Could not save recovery details for a reload. Keep this page open to retry.')}</p>}
  </div>
}
export function ServiceReceiptPanel({receipt}:{receipt:RecordedServiceReceipt}){
  const {t}=useWebLocale()
  return <div role="status" className="space-y-2 rounded-lg border border-green-600/40 bg-green-50 p-3 text-sm text-green-950 dark:bg-green-950/30 dark:text-green-100">
    <p className="font-semibold">{t(receipt.replayed?'Earlier request recovered':'Request recorded')}</p>
    <dl className="space-y-1">
      <div><dt className="font-medium">{t('Request reference')}</dt><dd className="break-all font-mono text-xs">{receipt.id}</dd></div>
      <div className="flex flex-wrap justify-between gap-2"><dt>{t('Original filing status')}</dt><dd>{t(receipt.initialStatus)}</dd></div>
      <div className="flex flex-wrap justify-between gap-2"><dt>{t('Current recorded status')}</dt><dd>{t(receipt.currentStatus)}</dd></div>
      <div><dt>{t('Original filing time')}</dt><dd>{new Date(receipt.createdAt).toLocaleString()}</dd></div>
    </dl>
    <p>{t('This receipt is not a payment, delivery booking, provider appointment or quality certification.')}</p>
  </div>
}
