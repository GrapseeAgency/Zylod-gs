'use client'
import {useCallback,useEffect,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
type Kind='score'|'limit'
type State='checking'|'unavailable'|'sign-in'|'could-not-confirm'
export function useTradeCreditDisclosure(kind:Kind){
 const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token)
 const [result,setResult]=useState<{key:string;state:State}|null>(null),[n,setN]=useState(0)
 const key=JSON.stringify([kind,owner,token,n]),retry=useCallback(()=>setN(v=>v+1),[])
 useEffect(()=>{
  if(!owner)return
  const c=new AbortController()
  const update=(state:State)=>{if(!c.signal.aborted)setResult({key,state})}
  fetch('/api/credits/'+kind,{credentials:'include',cache:'no-store',signal:c.signal,headers:token?{Authorization:'Bearer '+token}:{}}).then(async r=>{
   if(r.status===401||r.status===403){update('sign-in');return}
   const j=await r.json().catch(()=>null)
   if(r.status===503&&j?.code==='CREDIT_UNAVAILABLE'&&j.data?.ownerId===owner&&j.data?.capability===kind&&j.data?.availability==='unavailable'&&j.data?.applicationAccepted===false&&j.data?.checkoutAuthorized===false)update('unavailable')
   else update('could-not-confirm')
  }).catch(()=>update('could-not-confirm'))
  return ()=>c.abort()
 },[key,owner,token,kind])
 return {state:(!owner?'sign-in':result?.key===key?result.state:'checking') as State,retry}
}
