'use client'
import {useEffect,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
/** Hide the previous account's amount immediately. Only an available BDT
 * amount after both rails' holds can enable a fresh wallet purchase. */
export function useCheckoutFunds(){
 const {user,token}=useAuthStore(),id=user?.id??'',scope=id+'\u0000'+(token??'cookie'),[v,S]=useState<{scope:string;amount:number}|null>(null)
 useEffect(()=>{if(!id)return;const c=new AbortController();(async()=>{const r=await fetch('/api/wallet/balance',{credentials:'include',cache:'no-store',signal:c.signal,headers:token?{Authorization:'Bearer '+token}:{}});const j=await r.json(),d=j.data;if(!c.signal.aborted&&r.ok&&j.success&&d?.ownerId===id&&d.walletState==='recorded'&&d.currency==='BDT'&&typeof d.availableBalance==='number'&&Number.isFinite(d.availableBalance)&&d.availableBalance>=0)S({scope,amount:d.availableBalance})})().catch(()=>{});return()=>c.abort()},[id,scope,token]);return v?.scope===scope?v.amount:null
}
