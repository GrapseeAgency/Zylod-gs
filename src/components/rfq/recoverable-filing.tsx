'use client'

import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'

export type FilingMode='single'|'basket'|'sourcing-basket'
type Frozen={version:1;mode:FilingMode;key:string;body:string;review:string[]}
type Receipt={id:string;createdAt:string;initial:string;current:string|null;replayed:boolean}
type State={scope:string;ready:boolean;attempt:Frozen|null;invalid:boolean;storageError:boolean;busy:boolean;error:string;receipt:Receipt|null}
const inTab=new Map<string,Frozen>()
const isMode=(m:unknown):m is FilingMode=>m==='single'||m==='basket'||m==='sourcing-basket'
const blank:State={scope:'',ready:false,attempt:null,invalid:false,storageError:false,busy:false,error:'',receipt:null}
function validFrozen(raw:unknown,mode:FilingMode):raw is Frozen{
 if(!raw||typeof raw!=='object')return false
 const a=raw as Frozen
 if(a.version!==1||a.mode!==mode||typeof a.key!=='string'||!/^[-A-Za-z0-9_]{16,100}$/.test(a.key)||typeof a.body!=='string'||!Array.isArray(a.review)||!a.review.every(v=>typeof v==='string'))return false
 try{const b=JSON.parse(a.body);return !!b&&typeof b.title==='string'&&typeof b.description==='string'&&(mode==='single'?!b.basketLines&&!b.sourcingLines:mode==='basket'?Array.isArray(b.basketLines):Array.isArray(b.sourcingLines))}catch{return false}
}
/** Only a buyer's explicitly submitted RFQ is held in this browser tab.
 * It can be recovered even if entering this flow later from a different PDP.
 * No expiry, network error, changed catalog or new render silently authorizes
 * different terms or assigns a second filing key. */
export function useRfqFiling(mode:FilingMode){
 const owner=useAuthStore(s=>s.isAuthenticated&&s.user?.userType==='buyer'?s.user.id:null)
 const token=useAuthStore(s=>s.token)
 const scope=owner?'zylod-rfq-filing-v1:'+encodeURIComponent(owner):''
 const [state,setState]=useState<State>(blank),ref=useRef<State>(blank),active=useRef(scope)
 const put=useCallback((s:State)=>{ref.current=s;setState(s)},[])
 useLayoutEffect(()=>{
  active.current=scope
  let a:Frozen|null=inTab.get(scope)??null,invalid=false,storageError=false,raw:string|null=null
  try{if(scope)raw=sessionStorage.getItem(scope)}catch{storageError=true}
  if(raw)try{const x=JSON.parse(raw);if(!isMode(x?.mode)||!validFrozen(x,x.mode))throw Error();a=x;inTab.set(scope,x)}catch{invalid=true}
  put({...blank,scope,ready:true,attempt:a,invalid,storageError})
  return()=>{active.current=''}
 },[scope,mode,put])
 const apply=(patch:Partial<State>)=>{if(active.current===scope&&ref.current.scope===scope)put({...ref.current,...patch})}
 const forget=()=>{inTab.delete(scope);let storageError=false;try{sessionStorage.removeItem(scope)}catch{storageError=true};apply({attempt:null,invalid:false,storageError,error:''})}
 const send=async(attempt:Frozen,recoverOnly:boolean)=>{
  if(!scope||active.current!==scope||ref.current.busy)return
  apply({busy:true,error:''})
  try{
   const r=await fetch('/api/rfq',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':attempt.key,...(token?{Authorization:'Bearer '+token}:{})},body:recoverOnly?JSON.stringify({...JSON.parse(attempt.body),recoverOnly:true}):attempt.body})
   const j=await r.json().catch(()=>null)
   if(!scope||active.current!==scope||ref.current.attempt?.key!==attempt.key)return
   const data=j?.data,receipt=j?.filingReceipt
   if((r.status===200||r.status===201)&&j?.success&&typeof j.replayed==='boolean'&&j.replayed===(r.status===200)&&typeof data?.id==='string'&&receipt?.id===data.id&&receipt.status==='open'&&typeof receipt.createdAt==='string'&&Number.isFinite(Date.parse(receipt.createdAt))&&(attempt.mode==='single'?!data.requestMode||data.requestMode==='single':data.requestMode===attempt.mode)){
    forget();apply({receipt:{id:data.id,createdAt:receipt.createdAt,initial:receipt.status,current:typeof data.status==='string'?data.status:null,replayed:j.replayed}});return
   }
   apply({error:j?.code==='rfq_filing_not_found'?'No matching filing receipt was found. Nothing new was published. Review the request before filing again.':j?.error||'Could not verify the filing receipt. Recover the exact request before starting another.'})
  }catch{apply({error:'Could not verify the filing receipt. Recover the exact request before starting another.'})}
  finally{apply({busy:false})}
 }
 const file=async(body:Record<string,unknown>,review:string[])=>{
  if(!scope||!ref.current.ready||ref.current.scope!==scope||ref.current.busy||ref.current.attempt||ref.current.invalid||ref.current.receipt)return
  const prior=inTab.get(scope)
  if(prior){apply({attempt:prior});return}
  const a:Frozen={version:1,mode,key:crypto.randomUUID(),body:JSON.stringify(body),review}
  if(!validFrozen(a,mode))return
  inTab.set(scope,a);let storageError=false;try{sessionStorage.setItem(scope,JSON.stringify(a))}catch{storageError=true}
  apply({attempt:a,storageError,error:''});await send(a,false)
 }
 return {...(state.scope===scope?state:blank),file,recover:()=>{const a=ref.current.attempt;if(a)void send(a,true)},discard:()=>{if(!ref.current.busy)forget()},signedIn:!!scope}
}
export function RfqFilingNote(){const {t}=useWebLocale();return <p className="text-xs text-muted-foreground">{t('This tab keeps the submitted terms until the server confirms a receipt, so a retry does not publish a second request.')}</p>}
type Filing=ReturnType<typeof useRfqFiling>
export function RfqFilingPanel({filing,onFreshReview}:{filing:Filing;onFreshReview?:()=>void}){
 const {t,language}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate),heading=useRef<HTMLHeadingElement>(null)
 useEffect(()=>{heading.current?.focus()},[filing.receipt?.id,filing.invalid])
 const receipt=filing.receipt,attempt=filing.attempt
 return <section className="mx-auto max-w-xl px-4 py-6 pb-24 min-w-0 space-y-4" aria-live="polite">
  <h1 ref={heading} tabIndex={-1} className="font-bold text-xl">{t(receipt?(receipt.replayed?'Earlier quote request recovered':'Quote request submitted'):'Review your earlier quote request')}</h1>
  {receipt?<div className="space-y-2 rounded-xl border p-4 text-sm">
    <p>{t('Reference')}: <span className="font-mono break-all">{receipt.id}</span></p><p>{t('Original filing status')}: {t(receipt.initial)}</p>
    <p>{t('Original filing time')}: <time dateTime={receipt.createdAt}>{new Date(receipt.createdAt).toLocaleString(language==='bn'?'bn-BD':'en-BD')}</time></p>
    <p>{t('Current recorded status')}: {t(receipt.current??'Not recorded')}</p><p>{t('This is a request for supplier quotes, not an order or a payment.')}</p>
  </div>:attempt?<div className="space-y-2 rounded-xl border p-4">
    <p className="text-sm">{t('These are the terms submitted in this tab. They are not a confirmed filing until a receipt is returned.')}</p>
    <ul className="list-disc pl-5 text-sm space-y-1">{attempt.review.map((v,i)=><li key={i} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{v}</li>)}</ul>
    {filing.storageError&&<p>{t('Could not save recovery details for a reload. Keep this page open to retry.')}</p>}
  </div>:<p role="alert">{t('Earlier recovery details cannot be read. Check request history before you explicitly start another.')}</p>}
  {filing.error&&<p role="alert" className="text-sm text-destructive break-words">{t(filing.error)}</p>}
  {!receipt&&attempt&&<Button type="button" className="w-full min-h-11" disabled={filing.busy} onClick={filing.recover}>{t(filing.busy?'Submitting…':'Recover this exact RFQ')}</Button>}
  <Button type="button" variant="outline" className="w-full min-h-11" disabled={filing.busy} onClick={()=>navigate('rfq-list')}>{t('View My Quote Requests')}</Button>
  {!receipt&&<Button type="button" variant="ghost" className="min-h-11 w-full whitespace-normal" disabled={filing.busy} onClick={()=>{filing.discard();onFreshReview?.()}}>{t('Start a different RFQ instead')}</Button>}
 </section>
}
