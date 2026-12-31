'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {walletAmount} from '@/lib/wallet-display'

type Rail='buyer'|'supplier'
type Row={id:string;amount:number;currency:string;method:string;status:string;reference:string|null;submittedAt:string}
type Window={rail:Rail;availableRails:Rail[];items:Row[];matching:number;counts:{all:number};nextCursor:string|null}
type Detail={rail:Rail;filing:{id:string;currency:string;amount:number;fee:number;method:string;destination:string|null;reference:string|null;status:string;createdAt:string;processedAt:string|null};transferEvidence:{amount:number;currency:string;method:string;reference:string;settledAt:string;basis:'operator_attested'}|null}

export function WithdrawalFilingHistory({token,initialRail,refresh}:{token:string|null;initialRail:Rail;refresh:number}){
 const {language}=useWebLocale(),bn=language==='bn'
 const [rail,setRail]=useState<Rail>(initialRail),[status,setStatus]=useState('all'),[rows,setRows]=useState<Window|null>(null)
 const [busy,setBusy]=useState(false),[error,setError]=useState(false),[retryCursor,setRetryCursor]=useState<string|null>(null)
 const [detail,setDetail]=useState<Detail|null>(null),[selected,setSelected]=useState<string|null>(null),[detailError,setDetailError]=useState(false)
 const op=useRef(0),detailOp=useRef(0),[rails,setRails]=useState<Rail[]>([initialRail])
 const say=(en:string,bangla:string)=>bn?bangla:en,n=(value:number)=>new Intl.NumberFormat(bn?'bn-BD':'en-BD').format(value)
 const date=(value:string)=>new Date(value).toLocaleString(bn?'bn-BD':'en-GB',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
 const names:Record<string,string>={all:say('All','সব'),pending:say('Pending','অপেক্ষমাণ'),processing:say('Processing','প্রক্রিয়াধীন'),completed:say('Recorded complete','সম্পন্ন হিসেবে নথিভুক্ত'),failed:say('Rejected','প্রত্যাখ্যাত')}
 const methods:Record<string,string>={bank_transfer:say('Bank transfer','ব্যাংক ট্রান্সফার'),bkash:'bKash',nagad:'Nagad',rocket:'Rocket',upay:'Upay'}
 function clearDetail(){++detailOp.current;setDetail(null);setSelected(null);setDetailError(false)}
 const load=useCallback(async(cursor:string|null)=>{
  const id=++op.current;setBusy(true);setError(false);setRetryCursor(cursor)
  if(!cursor)setRows(null)
  try{
   const q=new URLSearchParams({rail,status,limit:'20',...(cursor?{cursor}:{})}),r=await fetch('/api/wallet/withdrawal-filings?'+q,{cache:'no-store',credentials:'include',headers:token?{Authorization:'Bearer '+token}:{}}),j=await r.json()
   if(id!==op.current)return
   const w:Window=j?.data
   if(!r.ok||!j.success||w?.rail!==rail||!Array.isArray(w.items)||!Array.isArray(w.availableRails)||!w.availableRails.includes(rail))throw Error()
   setRails(w.availableRails)
   setRows(prev=>cursor&&prev?{...w,items:[...prev.items,...w.items.filter(row=>!prev.items.some(old=>old.id===row.id))]}:w)
  }catch{if(id===op.current)setError(true)}finally{if(id===op.current)setBusy(false)}
 },[rail,status,token])
 useEffect(()=>{clearDetail();void load(null);return ()=>{++op.current;++detailOp.current}},[load,refresh])
 async function open(id:string){
  const seq=++detailOp.current;setSelected(id);setDetail(null);setDetailError(false)
  try{const r=await fetch('/api/wallet/withdrawal-filings/'+encodeURIComponent(id)+'?rail='+rail,{cache:'no-store',credentials:'include',headers:token?{Authorization:'Bearer '+token}:{}}),j=await r.json()
   if(seq!==detailOp.current)return
   if(!r.ok||!j.success||j.data?.rail!==rail||j.data?.filing?.id!==id)throw Error()
   setDetail(j.data)
  }catch{if(seq===detailOp.current)setDetailError(true)}
 }
 return <section aria-label={say('Withdrawal request history','উত্তোলন আবেদনের ইতিহাস')} className="rounded-2xl border bg-card p-4 md:p-6 space-y-4">
  <div><h2 className="text-lg font-bold">{say('Withdrawal requests','উত্তোলনের আবেদন')}</h2>
   <p className="text-sm text-muted-foreground">{say('These are filed requests, not wallet transactions. Open a request to check its recorded destination and evidence.','এগুলো জমা দেওয়া আবেদন, ওয়ালেট লেনদেন নয়। নথিভুক্ত গন্তব্য ও প্রমাণ দেখতে আবেদন খুলুন।')}</p></div>
  <div className="flex flex-wrap gap-3 items-end">
   {rails.length>1&&<label className="grid gap-1 text-sm">{say('Archive','আর্কাইভ')}<select value={rail} onChange={e=>{setRail(e.target.value as Rail);setStatus('all')}} className="min-h-11 rounded border bg-background px-2">{rails.map(r=><option key={r} value={r}>{r==='buyer'?say('Buyer requests','ক্রেতার আবেদন'):say('Supplier requests','সরবরাহকারীর আবেদন')}</option>)}</select></label>}
   <label className="grid gap-1 text-sm">{say('Request status','আবেদনের অবস্থা')}<select className="min-h-11 rounded border bg-background px-2" value={status} onChange={e=>setStatus(e.target.value)}>{Object.entries(names).map(([v,label])=><option value={v} key={v}>{label}</option>)}</select></label>
  </div>
  {rows&&<p aria-live="polite" className="text-sm">{say('Showing','দেখানো হচ্ছে')} {n(rows.items.length)} / {n(rows.matching)} · {say('All statuses','সব অবস্থা')} {n(rows.counts.all)}</p>}
  {busy&&!rows&&<p role="status">{say('Loading requests…','আবেদন আনা হচ্ছে…')}</p>}
  {rows?.items.length===0&&<p>{say('No filings match this view.','এখানে কোনো আবেদন মেলেনি।')}</p>}
  {error&&<div role="alert">{say('This page could not be loaded.','এই পৃষ্ঠা আনা যায়নি।')} <button className="min-h-11 underline" onClick={()=>void load(retryCursor)}>{say('Retry page','আবার দেখুন')}</button></div>}
  <ul className="divide-y">{rows?.items.map(r=><li className="py-3 space-y-2" key={r.id} data-testid="withdrawal-filing">
   <div className="flex flex-wrap gap-x-3 items-baseline"><strong>{walletAmount(r.amount,r.currency,language)}</strong><span>{names[r.status]??r.status}</span><span className="text-sm text-muted-foreground">{methods[r.method]??r.method}</span></div>
   <p className="text-sm break-all"><time dateTime={r.submittedAt}>{date(r.submittedAt)}</time> · {r.id}</p>
   <button aria-expanded={selected===r.id} className="min-h-11 text-sm font-semibold underline" onClick={()=>selected===r.id?clearDetail():void open(r.id)}>{selected===r.id?say('Close request','আবেদন বন্ধ করুন'):say('View request','আবেদন দেখুন')}</button>
   {selected===r.id&&<div className="rounded-lg bg-muted p-3 text-sm space-y-2">
    {detailError?<div role="alert">{say('Request detail is unavailable.','আবেদনের বিবরণ পাওয়া যায়নি।')} <button className="min-h-11 underline" onClick={()=>void open(r.id)}>{say('Retry detail','বিবরণ আবার দেখুন')}</button></div>:!detail?<p role="status">{say('Loading detail…','বিবরণ আনা হচ্ছে…')}</p>:<>
     <p className="break-all">{say('Filed destination:','আবেদনে দেওয়া গন্তব্য:')} {detail.filing.destination||say('Not recorded','নথিভুক্ত নেই')}</p>
     {detail.filing.reference&&<p className="break-all">{say('Recorded reference:','নথিভুক্ত রেফারেন্স:')} {detail.filing.reference}</p>}
     {detail.transferEvidence?<p className="break-all">{say('Operator-recorded transfer:','অপারেটরের নথিভুক্ত স্থানান্তর:')} {walletAmount(detail.transferEvidence.amount,detail.transferEvidence.currency,language)} · {detail.transferEvidence.reference} · {date(detail.transferEvidence.settledAt)}</p>:<p>{say('No matching operator transfer record is attached.','এই আবেদনের সঙ্গে মেলা কোনো অপারেটর স্থানান্তরের রেকর্ড যুক্ত নেই।')}</p>}
     </>}
   </div>}
  </li>)}</ul>
  {rows?.nextCursor&&!error&&<button disabled={busy} className="min-h-11 text-sm font-semibold underline" onClick={()=>void load(rows.nextCursor)}>{busy?say('Loading…','আনা হচ্ছে…'):say('Show older requests','পুরোনো আবেদন দেখুন')}</button>}
 </section>
}
