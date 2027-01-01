'use client'

import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'

export interface StatementArchiveRow {
  id:string; invoiceNumber:string; orderNumber:string; date:string; dueDate:string|null
  subtotal:number; shipping:number; grandTotal:number; buyerName:string; itemsCount:number; paymentStatus:string
  heldSupplierProceeds:number|null; releasedSupplierProceeds:number|null
}
type Position = {id:string;before:string}
type Result = {key:object;totalMatching?:number;rows:StatementArchiveRow[];next:Position|null;loading:boolean;failed:boolean;status:number}
export function useStatementArchive(filter:string,sellerOnly=false,from='',to='',orderNumber='',operator=false) {
  const owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token)
  const key=useMemo(()=>({filter,sellerOnly,token,owner,from,to,orderNumber,operator}),[filter,sellerOnly,token,owner,from,to,orderNumber,operator])
  const sequence=useRef(0)
  const controller=useRef<AbortController|null>(null)
  const [result,setResult]=useState<Result|null>(null)
  const load=useCallback(async (position:Position|null=null)=>{
    const {filter,sellerOnly,token,from,to,orderNumber,operator}=key
    controller.current?.abort()
    const abort=new AbortController()
    controller.current=abort
    const seq=++sequence.current
    setResult(old=>({key,rows:position && old?.key===key?old.rows:[],next:position,loading:true,failed:false,status:0}))
    const params=new URLSearchParams({status:filter,limit:'20',view:'summary',sort:'order_date'})
    params.set('scope',sellerOnly?'supplier':operator?'operator':'purchases')
    if(from&&to){params.set('period','custom');params.set('from',from);params.set('to',to)}
    if(orderNumber)params.set('orderNumber',orderNumber)
    if (position) {params.set('cursor',position.id);params.set('before',position.before)}
    try {
      const r=await fetch('/api/invoices?'+params.toString(),{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:abort.signal})
      const json=await r.json().catch(()=>null)
      if(seq!==sequence.current || abort.signal.aborted)return
      if(!r.ok || !json?.success || !Array.isArray(json.data) || !json.meta || (json.meta.hasMore && (!json.meta.nextCursor || !json.meta.nextBefore))){
        setResult(old=>({key,rows:r.status===401||r.status===403?[]:old?.rows??[],next:position,loading:false,failed:true,status:r.status}));return
      }
      setResult(old=>{
        const rows=position && old?.key===key?old.rows:[]
        const seen=new Set(rows.map(row=>row.id))
        return {key,totalMatching:json.meta.totalMatching,rows:[...rows,...(json.data as StatementArchiveRow[]).filter(row=>!seen.has(row.id))],next:json.meta.hasMore?{id:json.meta.nextCursor,before:json.meta.nextBefore}:null,loading:false,failed:false,status:r.status}
      })
    }catch{
      if(seq===sequence.current && !abort.signal.aborted)setResult(old=>({key,rows:old?.rows??[],next:position,loading:false,failed:true,status:0}))
    }
  },[key])
  useEffect(()=>{void load();return ()=>controller.current?.abort()},[load])
  // Don't show another account's rows, even for the first render after switching.
  const active=result?.key===key?result:null
  return {totalMatching:active?.totalMatching??null,rows:active?.rows??[],next:active?.next??null,loading:active?.loading??true,failed:active?.failed??false,status:active?.status??0,
    retry:()=>load(active?.next??null),more:()=>{if(active?.next && !active.loading)void load(active.next)}}
}
