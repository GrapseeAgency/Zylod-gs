'use client'

import React,{useCallback,useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'

export type InventoryAdjustment={productId?:string;variantId?:string;delta?:number;newQuantity?:number;stockAlertThreshold?:number|null;expectedInventoryRevision?:number}
type Pending={key:string;updates:InventoryAdjustment[]}
type Result={ok:boolean;message:string;status?:number;replayed?:boolean}
const prefix='zylod-pending-inventory-adjustment:'
const storageKey=(owner:string)=>prefix+owner
const unknown='Stock adjustment outcome is not confirmed. Recover the same adjustment before starting another.'
const blocked='An earlier stock adjustment is not confirmed. Recover it before starting a different adjustment.'
const knownRejectCodes=new Set(['STOCK_REVISION_REQUIRED','STOCK_REVISION_CHANGED','VARIANT_TOTAL','STOCK_TARGET_CHANGED','NEGATIVE_STOCK','INVENTORY_OFF_GRID'])
function readPending(owner:string):Pending|null{
  const raw=localStorage.getItem(storageKey(owner))
  if(!raw)return null
  const row=JSON.parse(raw) as Pending
  if(!/^[A-Za-z0-9_-]{16,100}$/.test(row.key)||!Array.isArray(row.updates)||!row.updates.length||row.updates.length>50)throw Error('Pending adjustment record could not be read.')
  return row
}
function confirmedClear(owner:string,key:string){
  try{if(readPending(owner)?.key===key)localStorage.removeItem(storageKey(owner))}catch{}
}

/** An uncertain HTTP response is not proof that no stock moved. Store one
 * explicit, owner-scoped unresolved operation before the write. Recover that
 * exact key+payload even after reload, never rebase its requested count or
 * accidentally send a second copy. New operations are deliberate after a
 * confirmed receipt/rejection. No credentials are stored by this helper. */
export function useInventoryAdjustment(){
  const owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token)
  const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[storageError,setStorageError]=useState('')
  const active=useRef(false)
  const sync=useCallback(()=>{
    if(useAuthStore.getState().user?.id!==owner)return
    setPending(null);setStorageError('')
    if(!owner)return
    try{setPending(readPending(owner))}catch{setStorageError('Cannot safely read stored adjustment intent. Do not retry blindly; review the inventory record.')}
  },[owner])
  useEffect(()=>{sync();const refresh=(event:StorageEvent)=>{if(event.key===null||event.key===storageKey(owner??''))sync()};window.addEventListener('storage',refresh);return()=>window.removeEventListener('storage',refresh)},[sync,owner])

  const run=useCallback(async(updates?:InventoryAdjustment[]):Promise<Result>=>{
    if(!owner)return {ok:false,message:'Sign in to your supplier account before adjusting stock.'}
    if(active.current)return {ok:false,message:'Wait for the adjustment already being checked.'}
    active.current=true;setBusy(true)
    const work=async():Promise<Result>=>{
      if(useAuthStore.getState().user?.id!==owner)return {ok:false,message:'Account changed. No adjustment was sent.'}
      let row:Pending
      try{
        const old=readPending(owner)
        if(old&&updates&&JSON.stringify(old.updates)!==JSON.stringify(updates)){setPending(old);return {ok:false,message:blocked}}
        if(!old&&!updates)return {ok:false,message:'No pending stock adjustment remains.'}
        row=old??{key:crypto.randomUUID(),updates:updates!}
        if(!old)localStorage.setItem(storageKey(owner),JSON.stringify(row))
        if(readPending(owner)?.key!==row.key)throw Error('Pending intent not saved')
        setPending(row)
      }catch{
        setStorageError('Cannot safely store the stock adjustment intent. No new adjustment was sent.')
        return {ok:false,message:'Cannot safely prepare this adjustment. No new adjustment was sent.'}
      }
      try{
        if(useAuthStore.getState().user?.id!==owner)return {ok:false,message:'Account changed. Recover the original adjustment on that account.'}
        const res=await fetch('/api/supplier/inventory',{method:'PATCH',credentials:'include',headers:{
          'Content-Type':'application/json','Idempotency-Key':row.key,...(token?{Authorization:`Bearer ${token}`}:{})
        },body:JSON.stringify({updates:row.updates})})
        const j=await res.json().catch(()=>null)
        if(res.ok&&j?.success===true&&Array.isArray(j.data?.results)){
          confirmedClear(owner,row.key);sync()
          return {ok:true,status:res.status,replayed:j.data.replayed===true,message:j.data.replayed===true?'Recovered recorded stock adjustment. Review the latest inventory.':j.message||'Stock adjustment recorded.'}
        }
        // The exact key was checked against its receipt before known business
        // rejection. Auth/rate/unknown/changed-intent failures remain pending.
        if(j&&typeof j.error==='string'&&([400,404,422].includes(res.status)||(res.status===409&&knownRejectCodes.has(j.code)))){
          confirmedClear(owner,row.key);sync();return {ok:false,status:res.status,message:j.error}
        }
        sync();return {ok:false,status:res.status,message:j?.error?j.error+' The original adjustment remains pending.':unknown}
      }catch{sync();return {ok:false,message:unknown}}
    }
    try{
      return typeof navigator.locks?.request==='function'?await navigator.locks.request(storageKey(owner),work):await work()
    }catch{sync();return {ok:false,message:unknown}}finally{active.current=false;setBusy(false)}
  },[owner,token,sync])
  const submit=useCallback((updates:InventoryAdjustment[])=>run(updates),[run])
  const recover=useCallback(()=>run(),[run])
  return {pending,busy,storageError,submit,recover}
}
export function InventoryAdjustmentRecovery({pending,busy,storageError,onRecover}:{pending:Pending|null;busy:boolean;storageError:string;onRecover:()=>void}){
  if(!pending&&!storageError)return null
  return <section className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" role="status">
    <p>{storageError||`There is an unconfirmed stock adjustment (${pending!.updates.length} ${pending!.updates.length===1?'item':'items'}). Recover the exact original request before making another adjustment.`}</p>
    {pending&&<button type="button" onClick={onRecover} disabled={busy} className="min-h-11 rounded-lg bg-amber-800 px-3 font-medium text-white disabled:opacity-60">{busy?'Checking adjustment…':'Recover stock adjustment'}</button>}
  </section>
}
export const inventoryPurchaseUnit=(item:{unit:string;bundleSize?:number|null})=>item.bundleSize!=null&&item.bundleSize>1?`bundle (${item.bundleSize} ${item.unit})`:item.unit
