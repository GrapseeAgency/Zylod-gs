'use client'
import {useEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {useAuthStore} from '@/store/auth-store'
type Field='theme'|'language'
type State={value:string;source:'platform_default'|'legacy_unattributed'|'legacy_explicit'|'owner_selected';revision:number}
type Pending={key:string;expected:State;value:string}
type Receipt={id:string;ownerId:string;field:Field;source:string;expected:State;result:State;filedAt:string;devicePreferenceChanged:boolean}
const choices={theme:['system','light','dark'],language:['bn','en']}
const style='min-h-12 rounded-xl border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50'
const state=(x:State):State=>({value:x.value,source:x.source,revision:x.revision})
const valid=(x:State)=>x&&typeof x.value==='string'&&['owner_selected','legacy_explicit','legacy_unattributed','platform_default'].includes(x.source)&&Number.isSafeInteger(x.revision)&&x.revision>=0
const same=(a:State,b:State)=>a.value===b.value&&a.source===b.source&&a.revision===b.revision
export function ReviewedAppearance({field}:{field:Field}){
 const {user,isAuthenticated,token}=useAuthStore()
 return isAuthenticated&&user?<Editor key={user.id+':'+(token??'cookie')+':'+field} field={field} owner={user.id} token={token}/>:null
}
function Editor({field,owner,token}:{field:Field;owner:string;token:string|null}){
 const {language}=useWebLocale(),l=(en:string,bn:string)=>language==='bn'?bn:en
 const [current,setCurrent]=useState<State|null>(null),[draft,setDraft]=useState<{expected:State;value:string}|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null),[pending,setPending]=useState<Pending|null>(null),[missing,setMissing]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(true),[round,reload]=useState(0)
 const live=useRef(true),lock=useRef(false),g=useRef(0),active=()=>live.current&&useAuthStore.getState().user?.id===owner
 const slot='zylod:appearance-original:1:'+field+':'+owner
 function local(){const s=localStorage.getItem(slot);if(!s)return null;const p=JSON.parse(s) as Pending;if(!/^[\w-]{16,100}$/.test(p.key)||!valid(p.expected)||!choices[field].includes(p.value))throw Error('pending');return p}
 function clear(p:Pending){if(local()?.key===p.key)localStorage.removeItem(slot);setPending(null);setMissing(false)}
 const request=(options:RequestInit={})=>fetch('/api/profile/'+field,{...options,cache:'no-store',credentials:'include',headers:{...token&&{Authorization:'Bearer '+token},...options.headers}})
 async function currentValue(){const r=await request(),j=await r.json();if(!r.ok||j.data?.ownerId!==owner||j.data?.field!==field||!valid(j.data)||j.data[field]!==j.data.value)throw Error('read');if(active())setCurrent(state(j.data))}
 async function received(p:Pending,x:Receipt){if(!x?.id||x.ownerId!==owner||x.field!==field||x.source!=='account_appearance_choice'||!valid(x.expected)||!same(x.expected,p.expected)||x.result?.value!==p.value||x.result.source!=='owner_selected'||x.result.revision!==p.expected.revision+1||x.devicePreferenceChanged!==false)throw Error('original')
  if(active()){setReceipt(x);setDraft(null);clear(p);await currentValue();if(active()&&field==='language')window.dispatchEvent(new CustomEvent('zylod:account-language-refresh',{detail:{owner}}))}
 }
 async function recover(p:Pending){const r=await request({headers:{'Idempotency-Key':p.key}}),j=await r.json();if(!active())return
  if(r.status===404&&j.code==='APPEARANCE_FILING_NOT_FOUND'){setMissing(true);return}if(!r.ok)throw Error('read');await received(p,j.data)}
 useEffect(()=>{live.current=true;const generation=++g.current;setBusy(true);setError('');(async()=>{try{await currentValue();if(!active()||generation!==g.current)return;const p=local();setPending(p);if(p)await recover(p)}catch{if(active()&&generation===g.current)setError('read')}finally{if(active()&&generation===g.current)setBusy(false)}})();return()=>{live.current=false;g.current++}},[round,field,owner,token]) // eslint-disable-line react-hooks/exhaustive-deps
 async function submit(){if(!draft||lock.current||busy)return;lock.current=true;setBusy(true);setError('');let stored=false
  try{const before=local();if(before&&before.key!==pending?.key){setPending(before);setDraft(null);await recover(before);return}
   const p=before??{key:crypto.randomUUID(),...draft}
   if(p.value!==draft.value||!same(p.expected,draft.expected))throw Error('different')
   localStorage.setItem(slot,JSON.stringify(p));stored=true;setPending(p);setMissing(false)
   const r=await request({method:'PATCH',headers:{'Content-Type':'application/json','Idempotency-Key':p.key},body:JSON.stringify({ownerId:owner,expected:p.expected,value:p.value})}),j=await r.json()
   if(!active())return
   if(r.ok){await received(p,j.data);return}
   if(r.status===409&&j.code==='REVIEWED_APPEARANCE_CHANGED'){clear(p);setDraft(null);await currentValue();setError('stale');return}throw Error('uncertain')
  }catch{if(active()){setDraft(null);setError(stored?'unknown':'read')}}finally{lock.current=false;if(active())setBusy(false)}}
 const label=(v:string)=>({bn:'বাংলা',en:'English',light:l('Light','হালকা'),dark:l('Dark','গাঢ়'),system:l('System','সিস্টেম')}[v]??v)
 const source=(s:State['source'])=>({platform_default:l('Platform default; no personal choice recorded','প্ল্যাটফর্মের ডিফল্ট; ব্যক্তিগত পছন্দ নথিভুক্ত নেই'),legacy_unattributed:l('Older stored value; personal choice not confirmed','আগের সংরক্ষিত মান; ব্যক্তিগত পছন্দ নিশ্চিত নয়'),legacy_explicit:l('Earlier recorded personal choice','আগে নথিভুক্ত ব্যক্তিগত পছন্দ'),owner_selected:l('Your recorded account choice','আপনার নথিভুক্ত অ্যাকাউন্ট পছন্দ')}[s])
 return <section data-testid={'account-appearance-'+field} className="min-w-0 space-y-3 rounded-2xl border bg-card p-4">
 <h2 className="text-lg font-bold">{field==='theme'?l('Account theme','অ্যাকাউন্ট থিম'):l('Account language','অ্যাকাউন্টের ভাষা')}</h2>
 <p className="text-sm text-muted-foreground">{field==='theme'?l('This saves an account choice, not a device setting.','এটি অ্যাকাউন্টের পছন্দ সংরক্ষণ করে, ডিভাইসের সেটিং নয়।'):l('An explicit account choice is used by the signed-in website. It does not overwrite your browser’s guest language or your Android device setting.','সাইন ইন করা ওয়েবসাইটে আপনার নথিভুক্ত অ্যাকাউন্ট পছন্দ ব্যবহৃত হয়। এতে অতিথি ব্রাউজার বা অ্যান্ড্রয়েডের ভাষা বদলায় না।')}</p>
 {current&&<p data-testid="appearance-current" className="break-words text-sm">{label(current.value)} · {source(current.source)}</p>}
 {error&&<p role="alert" data-testid="appearance-error" className="text-sm">{error==='stale'?l('This choice changed on another device. Review the current value again.','অন্য ডিভাইসে পছন্দ বদলেছে। বর্তমান মান আবার পর্যালোচনা করুন।'):error==='unknown'?l('Save unconfirmed. Check the original before trying again.','সংরক্ষণ নিশ্চিত নয়। আবার চেষ্টা করার আগে মূল রেকর্ড দেখুন।'):l('The account record could not be read. Nothing is confirmed.','অ্যাকাউন্ট রেকর্ড পড়া যায়নি। কিছুই নিশ্চিত হয়নি।')}</p>}
 {receipt&&<p data-testid="appearance-receipt" className="break-words text-sm">{l('Original account choice','মূল অ্যাকাউন্ট পছন্দ')}: {label(receipt.result.value)} · {new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka'}).format(new Date(receipt.filedAt))} ({l('Dhaka','ঢাকা')})</p>}
 {pending&&!draft&&<div className="space-y-2" data-testid="appearance-pending"><p>{missing?l('No original found. You may review the same change again, or discard its local reference.','মূল রেকর্ড পাওয়া যায়নি। একই পরিবর্তন আবার পর্যালোচনা করুন অথবা স্থানীয় রেফারেন্স সরান।'):l('Look up the original without writing again.','আবার না লিখে মূল রেকর্ডটি দেখুন।')}</p><button className={style} disabled={busy} onClick={()=>reload(v=>v+1)}>{l('Check original','মূল রেকর্ড দেখুন')}</button>{missing&&<><button className={style} data-testid="appearance-retry-original" disabled={busy} onClick={()=>{setDraft({expected:pending.expected,value:pending.value});setError('')}}>{l('Review original change','মূল পরিবর্তন পর্যালোচনা করুন')}</button><button className={style} disabled={busy} onClick={()=>{clear(pending);setError('')}}>{l('Discard local reference','স্থানীয় রেফারেন্স সরান')}</button></>}</div>}
 {current&&!draft&&!pending&&<div className="flex flex-wrap gap-2">{choices[field].map(v=><button key={v} data-testid={'account-choice-'+v} className={style} disabled={busy||current.source==='owner_selected'&&current.value===v} onClick={()=>{setDraft({expected:current,value:v});setError('');setReceipt(null)}}>{label(v)}</button>)}</div>}
 {draft&&<div className="space-y-2 rounded-xl border p-3" data-testid="appearance-review"><p>{l('Review account choice','অ্যাকাউন্ট পছন্দ পর্যালোচনা')}: {label(draft.expected.value)} → <strong>{label(draft.value)}</strong></p><div className="flex flex-wrap gap-2"><button className={style+' bg-primary text-white'} data-testid="appearance-confirm" disabled={busy} onClick={()=>void submit()}>{l('Save account choice','অ্যাকাউন্ট পছন্দ সংরক্ষণ')}</button><button className={style} disabled={busy} onClick={()=>setDraft(null)}>{l('Cancel','বাতিল')}</button></div></div>}
 {!current&&!busy&&<button className={style} onClick={()=>reload(v=>v+1)}>{l('Retry','আবার চেষ্টা করুন')}</button>}</section>
}
