'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {legacyProductPayloadSchema,type ProductPayload} from '@/lib/product-contract'

type PendingListing={status:'pending';key:string;payload:ProductPayload}
type ConfirmedListing={status:'confirmed';key:string;productId:string;productName:string}
type CreationRecord=PendingListing|ConfirmedListing
type Result={ok:boolean;message:string;status?:number;productId?:string;replayed?:boolean;issues?:Record<string,string[]>}
const prefix='zylod-listing-creation:'
const storageKey=(owner:string)=>prefix+owner
const unknown='Listing creation outcome is not confirmed. Recover the original listing before starting another.'
function readRecord(owner:string):CreationRecord|null{
  const raw=localStorage.getItem(storageKey(owner))
  if(!raw)return null
  const row=JSON.parse(raw)
  if(!row||!/^[A-Za-z0-9_-]{16,100}$/.test(row.key))throw Error('Invalid saved creation intent')
  if(row.status==='confirmed'&&typeof row.productId==='string'&&row.productId&&typeof row.productName==='string')return row
  if(row.status==='pending'){
    // Reopen the original prior intent without silently changing its
    // historical fingerprint. The server allows only a recorded legacy
    // receipt or an exactly valid fresh listing.
    const parsed=legacyProductPayloadSchema.safeParse(row.payload)
    if(parsed.success)return {status:'pending',key:row.key,payload:parsed.data}
  }
  throw Error('Invalid saved creation intent')
}

/** A committed creation must not become a second listing when its response is
 * lost, or when a subsequent video attachment fails. Keep exactly one explicit
 * owner-scoped pending payload and a confirmed identity until the seller
 * explicitly starts another listing. Store no auth credentials or raw files. */
export function useListingCreationIntent(){
  const owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token)
  const [record,setRecord]=useState<CreationRecord|null>(null),[busy,setBusy]=useState(false),[storageError,setStorageError]=useState('')
  const active=useRef(false)
  const sync=useCallback(()=>{
    if(useAuthStore.getState().user?.id!==owner)return
    setRecord(null);setStorageError('')
    if(!owner)return
    try{setRecord(readRecord(owner))}catch{setStorageError('Cannot safely read your recorded creation intent. Review your listings before trying again.')}
  },[owner])
  useEffect(()=>{sync();const check=(event:StorageEvent)=>{if(event.key===null||event.key===storageKey(owner??''))sync()};window.addEventListener('storage',check);return()=>window.removeEventListener('storage',check)},[sync,owner])
  const run=useCallback(async(payload?:ProductPayload,revision?:string):Promise<Result>=>{
    if(payload&&(!revision||!(/^[0-9a-f]{64}$/).test(revision)))return {ok:false,message:'Review the actual product and category before filing.'}
    if(!owner)return {ok:false,message:'Sign in as a supplier before creating a product.'}
    if(active.current)return {ok:false,message:'Wait for the current listing creation to finish.'}
    active.current=true;setBusy(true)
    const work=async():Promise<Result>=>{
      if(useAuthStore.getState().user?.id!==owner)return {ok:false,message:'Account changed. No listing creation was sent.'}
      let intent:PendingListing
      try{
        const saved=readRecord(owner)
        if(saved?.status==='confirmed'){
          setRecord(saved)
          return {ok:true,productId:saved.productId,replayed:true,message:'This listing already exists. Open your listings to review it.'}
        }
        if(saved&&payload&&JSON.stringify(saved.payload)!==JSON.stringify(payload)){
          setRecord(saved);return {ok:false,message:'Recover the existing unconfirmed listing before submitting a different product.'}
        }
        if(!saved&&!payload)return {ok:false,message:'No unconfirmed listing creation remains.'}
        intent=saved??{status:'pending',key:crypto.randomUUID(),payload:payload!}
        if(!saved)localStorage.setItem(storageKey(owner),JSON.stringify(intent))
        if(readRecord(owner)?.key!==intent.key)throw Error('Creation intent not saved')
        setRecord(intent)
      }catch{setStorageError('Cannot safely save the creation intent. No new listing was submitted.');return {ok:false,message:'Cannot safely prepare a listing creation. No new listing was submitted.'}}
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45_000)
      try{
        if(useAuthStore.getState().user?.id!==owner)return {ok:false,message:'Account changed; recover the original creation on that account.'}
        const lookup=payload===undefined
        const res=await fetch('/api/supplier/products/'+(lookup?'receipt':'file'),{method:lookup?'GET':'POST',credentials:'include',cache:'no-store',signal:controller.signal,headers:{'Idempotency-Key':intent.key,...lookup?{}:{'Content-Type':'application/json','X-Listing-Review':revision!},...(token?{Authorization:`Bearer ${token}`}:{})},...lookup?{}:{body:JSON.stringify(intent.payload)}})
        const j=await res.json().catch(()=>null)
        if(res.ok&&j?.success===true&&(!lookup||j.ownerId===owner)&&typeof j.data?.id==='string'&&j.data.id){
          const confirmed:ConfirmedListing={status:'confirmed',key:intent.key,productId:j.data.id,productName:typeof j.data.name==='string'?j.data.name:intent.payload.name}
          // If confirmation storage fails, keep the original pending key
          // so a reload can recover the same committed listing again.
          try{if(readRecord(owner)?.key===intent.key)localStorage.setItem(storageKey(owner),JSON.stringify(confirmed))}catch{}
          if(useAuthStore.getState().user?.id!==owner)return {ok:false,message:'This recorded listing belongs to the original supplier account. Review it on that account.'}
          setRecord(confirmed)
          return {ok:true,status:res.status,productId:confirmed.productId,replayed:j.replayed===true,message:j.message||'Product created.'}
        }
        if(lookup&&res.status===404&&j?.code==='LISTING_ORIGINAL_NOT_FOUND')return {ok:false,status:404,message:'No original found. Review the same saved filing before making any further attempt.'}
        if(!lookup&&j&&(res.status===400||['SUPPLIER_APPROVAL_REQUIRED','CATEGORY_NOT_AVAILABLE','LISTING_REVIEW_CHANGED','CREATE_EXPECTS_NEW_LISTING_ONLY','VARIANT_STOCK_TOTAL_MISMATCH'].includes(j.code))){
          try{if(readRecord(owner)?.key===intent.key)localStorage.removeItem(storageKey(owner))}catch{}
          sync();return {ok:false,status:res.status,message:j.error||j.code,issues:j.issues}
        }
        sync();return {ok:false,status:res.status,message:j?.error?j.error+' The original creation remains pending.':unknown,issues:j?.issues}
      }catch{sync();return {ok:false,message:unknown}}finally{clearTimeout(timeout)}
    }
    try{return typeof navigator.locks?.request==='function'?await navigator.locks.request(storageKey(owner),work):await work()}
    catch{sync();return {ok:false,message:unknown}}finally{active.current=false;setBusy(false)}
  },[owner,token,sync])
  const submit=useCallback((payload:ProductPayload,revision:string)=>run(payload,revision),[run])
  const recover=useCallback(()=>run(),[run])
  const startAnother=useCallback(async()=>{
    if(!owner||active.current||useAuthStore.getState().user?.id!==owner)return false
    const work=()=>{
      try{
        const old=readRecord(owner)
        if(old?.status!=='confirmed'){sync();return false}
        localStorage.removeItem(storageKey(owner));sync();return true
      }catch{setStorageError('Cannot safely clear the confirmed creation record. Review your listings first.');return false}
    }
    try{return typeof navigator.locks?.request==='function'?await navigator.locks.request(storageKey(owner),work):work()}
    catch{sync();return false}
  },[owner,sync])
  return {record,busy,storageError,submit,recover,startAnother}
}
