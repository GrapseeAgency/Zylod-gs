'use client'
import {useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {readShipment,ShipmentHttpError,useShipmentWords} from '@/components/shared/shipment-session-frame'
type Stored={key:string;intent:string;projection:string}
const digest=async(v:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),b=>b.toString(16).padStart(2,'0')).join('')
function decode(s:string|null):Stored|null{if(!s)return null;const p=JSON.parse(s);if(!p||typeof p.key!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(p.key)||typeof p.intent!=='string'||!/^[a-f0-9]{64}$/.test(p.intent)||typeof p.projection!=='string'||!/^[a-f0-9]{64}$/.test(p.projection))throw Error();return p}
export function useOriginalFiling<C,R>({owner,order,sub,path,missing,expected,observed,onOriginal,onRejected}:{owner:string;order:string;sub:string;path:string;missing:string;expected:(c:C)=>unknown;observed:(r:R)=>unknown;onOriginal:(r:R)=>void;onRejected:()=>void}){
 const storage='zylod.buyer-shipment-filing.v1:'+JSON.stringify([owner,order,sub,path]),url='/api/orders/'+encodeURIComponent(order)+'/'+path
 const [pending,store]=useState<Stored|null>(null),[absent,setAbsent]=useState(false),[busy,setBusy]=useState(false),[notice,say]=useState(''),[blocked,stop]=useState(false),alive=useRef(true),lock=useRef(false)
 useEffect(()=>{alive.current=true;try{store(decode(localStorage.getItem(storage)))}catch{stop(true);say('storage')}return()=>{alive.current=false}},[storage])
 const drop=(p:Stored)=>{try{if(decode(localStorage.getItem(storage))?.key===p.key)localStorage.removeItem(storage)}catch{}store(null);setAbsent(false)}
 const accept=async(r:R,p:Stored)=>{if(await digest(observed(r))!==p.projection)throw Error();if(!alive.current)return;drop(p);say('filed');onOriginal(r)}
 const run=async(fn:()=>Promise<void>)=>{if(lock.current||blocked)return;lock.current=true;setBusy(true);try{await fn()}finally{lock.current=false;if(alive.current)setBusy(false)}}
 async function check(){await run(async()=>{if(!pending)return;setAbsent(false);try{const r=await readShipment<R>(url+'?'+new URLSearchParams({subOrderId:sub}),{headers:{'Idempotency-Key':pending.key}});if(alive.current)await accept(r,pending)}catch(e){if(alive.current){const no=e instanceof ShipmentHttpError&&e.code===missing;setAbsent(no);say(no?'absent':'unknown')}}})}
 async function submit(c:C){await run(async()=>{let p:Stored
  try{const prior=decode(localStorage.getItem(storage));if(prior&&prior.key!==pending?.key){store(prior);setAbsent(false);say('unknown');return}
   const current=await digest(c),projection=await digest(expected(c));if(pending&&(!absent||pending.intent!==current||pending.projection!==projection)){say('changed');return}
   p=pending??{key:crypto.randomUUID(),intent:current,projection};const repr=JSON.stringify(p);localStorage.setItem(storage,repr);if(localStorage.getItem(storage)!==repr)throw Error()}
  catch{say('storage');return}
  store(p);setAbsent(false);say('');try{const r=await readShipment<R>(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':p.key},body:JSON.stringify(c)});if(alive.current)await accept(r,p)}
  catch(e){if(!alive.current)return;if(e instanceof ShipmentHttpError&&[400,403,404,409,422,429].includes(e.status)&&!e.code.includes('INTENT_CHANGED')){drop(p);say('rejected');onRejected()}else say('unknown')}})}
 const discard=()=>{if(!busy&&pending&&absent){drop(pending);say('')}}
 return {busy,blocked,pending:!!pending,absent,notice,check,submit,discard}
}
export function FilingRecovery({filing}:{filing:{notice:string;busy:boolean;pending:boolean;absent:boolean;check:()=>Promise<void>;discard:()=>void}}){
 const {w}=useShipmentWords(),messages:Record<string,string>={filed:w('Original filing recorded.','মূল নথি জমা হয়েছে।'),unknown:w('Not confirmed. Read the original before filing again.','নিশ্চিত নয়। আবার জমা দেওয়ার আগে মূল নথি পড়ুন।'),absent:w('No original found. Re-enter the exact earlier review or discard the unfiled review.','মূল নথি পাওয়া যায়নি। আগের পর্যালোচনার একই তথ্য আবার দিন, অথবা জমা না-হওয়া পর্যালোচনা বাদ দিন।'),changed:w('This differs from the earlier review. No new filing was sent.','এটি আগের পর্যালোচনার সঙ্গে মেলে না। নতুন কিছু জমা দেওয়া হয়নি।'),storage:w('The original filing reference could not be retained; no new filing was sent.','মূল নথির রেফারেন্স রাখা যায়নি; নতুন কিছু জমা দেওয়া হয়নি।'),rejected:w('Not accepted. Refresh the current shipment before reviewing again.','গৃহীত হয়নি। আবার পর্যালোচনার আগে বর্তমান চালান হালনাগাদ করুন।')}
 return <div className="space-y-2"><p role="status">{messages[filing.notice]}</p>{filing.pending&&<Button disabled={filing.busy} variant="outline" onClick={()=>void filing.check()}>{w('Check original filing','মূল নথি যাচাই করুন')}</Button>} {filing.absent&&<Button disabled={filing.busy} variant="outline" onClick={filing.discard}>{w('Discard unfiled review','জমা না-হওয়া পর্যালোচনা বাদ দিন')}</Button>}</div>
}
