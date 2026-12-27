'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'

export function usePrivateInquiryArchive<T extends {id:string}>(role:'buyer'|'supplier'){
 const accountId=useAuthStore(s=>s.user?.id)
 const [rows,setRows]=useState<T[]>([]),[loading,setLoading]=useState(true)
 const [query,setQuery]=useState(''),[appliedQuery,setAppliedQuery]=useState(''),[status,setStatus]=useState('all')
 const [total,setTotal]=useState<number|null>(null),[cursor,setCursor]=useState<string|null>(null)
 const [error,setError]=useState(''),[moreError,setMoreError]=useState(''),[loadingMore,setLoadingMore]=useState(false),[needsAuth,setNeedsAuth]=useState(false)
 const seq=useRef(0)
 const load=useCallback(async(next?:string|null)=>{
  const n=++seq.current,append=!!next
  if(append){setLoadingMore(true);setMoreError('')}else{setLoading(true);setError('');setMoreError('');setNeedsAuth(false)}
  const p=new URLSearchParams({limit:'30'})
  if(status!=='all')p.set('status',status)
  if(appliedQuery)p.set('q',appliedQuery)
  if(next)p.set('cursor',next)
  try{
   const endpoint=role==='buyer'?'/api/queries':'/api/supplier/queries'
   const res=await fetch(endpoint+'?'+p.toString(),{credentials:'include',cache:'no-store'})
   const j=await res.json().catch(()=>null)
   if(n!==seq.current)return
   if(res.status===401){setNeedsAuth(true);throw Error('Sign in required.')}
   const data=role==='buyer'?j?.data?.queries:j?.data
   if(!res.ok||!j?.success||!Array.isArray(data))throw Error(j?.error||'Could not load private inquiries.')
   const items=data as T[]
   setRows(prev=>append?[...prev,...items.filter(r=>!prev.some(q=>q.id===r.id))]:items)
   setTotal(typeof j.pagination?.total==='number'?j.pagination.total:null)
   setCursor(j.pagination?.hasMore&&typeof j.pagination?.nextCursor==='string'?j.pagination.nextCursor:null)
  }catch(e){
   if(n!==seq.current)return
   const msg=e instanceof Error?e.message:'Could not load private inquiries.'
   if(append)setMoreError(msg);else{setRows([]);setCursor(null);setError(msg)}
  }finally{if(n===seq.current){setLoading(false);setLoadingMore(false)}}
 },[accountId,role,status,appliedQuery])
 useEffect(()=>{setRows([]);setCursor(null);setTotal(null);void load();return()=>{seq.current++}},[load])
 return {rows,loading,query,setQuery,appliedQuery,setAppliedQuery,status,setStatus,total,cursor,error,moreError,loadingMore,needsAuth,load}
}
