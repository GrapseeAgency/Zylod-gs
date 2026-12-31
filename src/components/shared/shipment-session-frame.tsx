'use client'
import {useEffect,useState,type ReactNode} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {Button} from '@/components/ui/button'
export function useShipmentWords(){const {language}=useWebLocale();return {language,w:(english:string,bangla:string)=>language==='bn'?bangla:english}}
export function dhakaDate(raw:string,language:string){const d=new Date(raw);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka'}).format(d):''}
export class ShipmentHttpError extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export async function readShipment<T>(url:string,init?:RequestInit):Promise<T>{
 const r=await fetch(url,{credentials:'include',cache:'no-store',...init}),j=await r.json().catch(()=>null);if(!r.ok||!j?.data)throw new ShipmentHttpError(r.status,j?.code??'SHIPMENT_UNAVAILABLE');return j.data
}
export function ShipmentSessionFrame({order,sub,title,children}:{order:string;sub:string;title:string;children:(owner:string)=>ReactNode}){
 const actor=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token),{w,language}=useShipmentWords(),{goBack}=useNavigationStore()
 return <main lang={language} className="mx-auto w-full max-w-2xl space-y-4 px-3 py-5 pb-24 sm:px-6"><Button variant="ghost" className="min-h-11" onClick={goBack}>{w('Back','ফিরে যান')}</Button><header className="space-y-1 border-b pb-3"><h1 className="text-2xl font-semibold">{title}</h1><p className="break-all text-sm">{w('Shipment','চালান')}: {sub}</p></header><Check key={JSON.stringify([actor,token,order,sub])} expected={actor}>{children}</Check></main>
}
function Check({expected,children}:{expected?:string;children:(owner:string)=>ReactNode}){
 const [owner,setOwner]=useState(''),[status,setStatus]=useState(0),[version,retry]=useState(0),{w}=useShipmentWords(),navigate=useNavigationStore(s=>s.navigate)
 useEffect(()=>{let on=true;setStatus(0);readShipment<{id:string}>('/api/profile/me').then(x=>{if(on&&x.id&&(!expected||x.id===expected))setOwner(x.id);else if(on)setStatus(403)}).catch(e=>{if(on)setStatus(e instanceof ShipmentHttpError?e.status:503)});return()=>{on=false}},[expected,version])
 if(owner)return <>{children(owner)}</>
 return <section aria-live="polite" className="space-y-2 rounded-xl border p-4"><p>{!status?w('Checking signed-in account…','সাইন ইন করা হিসাব যাচাই হচ্ছে…'):status===401?w('Sign in to view this shipment.','এই চালান দেখতে সাইন ইন করুন।'):status===403?w('This session does not match the selected account.','সেশনটি নির্বাচিত হিসাবের সঙ্গে মিলছে না।'):w('Could not read your session.','আপনার সেশন পড়া যায়নি।')}</p>{status>0&&<Button onClick={()=>status===401?navigate('login'):retry(v=>v+1)}>{status===401?w('Sign in','সাইন ইন'):w('Retry','আবার চেষ্টা করুন')}</Button>}</section>
}
