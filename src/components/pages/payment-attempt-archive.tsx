'use client'
import {useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
import {AttemptProofPanel} from '@/components/payments/attempt-proof-panel'
import {AccountGate} from '@/components/shared/account-gate'

type View='pending'|'failed'
type Row={id:string;orderId:string;orderNumber:string;status:string;amount:number;currency:string;method:string;transactionId:string|null;evidenceState:string;reviewedAt:string|null;submittedAt:string|null;paidAt:string|null}
const labels:Record<string,[string,string]>={
 no_reference_recorded:['No payment reference recorded','পরিশোধের রেফারেন্স নেই'],
 manual_report_waiting_review:['Reported reference awaits review','জমা দেওয়া রেফারেন্স যাচাইয়ের অপেক্ষায়'],
 manual_report_rejected:['Reviewer rejected this reference','পর্যালোচক এই রেফারেন্স প্রত্যাখ্যান করেছেন'],
 manual_report_accepted:['Reviewer accepted this reference','পর্যালোচক এই রেফারেন্স গ্রহণ করেছেন'],
 gateway_failure_recorded:['A gateway failure event was recorded','গেটওয়ের ব্যর্থতার ঘটনা নথিভুক্ত হয়েছে'],
 gateway_success_recorded:['A gateway success event was recorded','গেটওয়ের সফলতার ঘটনা নথিভুক্ত হয়েছে'],
 failure_source_unconfirmed:['Failure recorded; no confirmed reason','ব্যর্থতা নথিভুক্ত হয়েছে; কারণ নিশ্চিত নয়'],
 status_only:['Only the recorded status is available','শুধু নথিভুক্ত অবস্থা পাওয়া গেছে'],
 pending:['Pending','অপেক্ষমাণ'],failed:['Failed','ব্যর্থ'],success:['Successful','সফল'],
 bank_transfer:['Bank transfer','ব্যাংক ট্রান্সফার'],mobile_banking:['Mobile banking','মোবাইল ব্যাংকিং'],cod:['Cash on delivery','ডেলিভারিতে নগদ'],wallet:['Wallet','ওয়ালেট'],card:['Card','কার্ড']
}
export function PaymentAttemptArchive({view}:{view:View}){
 const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token),orderId=useNavigationStore(s=>s.pageParams.orderId)||'',bn=useWebLocale().language==='bn'
 if(!owner)return <AccountGate title={bn?'পরিশোধের রেকর্ড দেখতে সাইন ইন করুন':'Sign in to see payment records'} message={bn?'শুধু আপনার কেনাকাটার রেকর্ড এখানে দেখা যায়।':'Only records from your purchases appear here.'}/>
 return <Archive key={JSON.stringify([view,owner,orderId,token])} view={view} orderId={orderId} token={token} bn={bn}/>
}
function Archive({view,orderId,token,bn}:{view:View;orderId:string;token:string|null;bn:boolean}){
 const t=(en:string,b:string)=>bn?b:en,label=(k:string)=>labels[k]?.[bn?1:0]??k
 const nav=useNavigationStore(s=>s.navigate)
 const [rows,setRows]=useState<Row[]>([]),[total,setTotal]=useState(0),[next,setNext]=useState<string|null>(null),[cursor,setCursor]=useState(''),[recover,setRecover]=useState(0),[busy,setBusy]=useState(true),[error,setError]=useState(false)
 const [detail,setDetail]=useState<Row|null>(null),[reading,setReading]=useState(false),[detailError,setDetailError]=useState(false)
 const seq=useRef(0),detailController=useRef<AbortController|null>(null)
 useEffect(()=>()=>detailController.current?.abort(),[])
 useEffect(()=>{
  const c=new AbortController(),q=new URLSearchParams({view,limit:'20'})
  if(orderId)q.set('orderId',orderId);if(cursor)q.set('cursor',cursor)
  fetch('/api/payments/attempts?'+q,{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}).then(async r=>{
   const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data))throw Error()
   if(c.signal.aborted)return
   setRows(previous=>{const combined=cursor?[...previous,...j.data]:j.data;return [...new Map<string,Row>(combined.map((x:Row)=>[x.id,x])).values()]})
   setNext(j.meta.nextCursor);setTotal(j.meta.total);setError(false)
  }).catch(()=>{if(!c.signal.aborted)setError(true)}).finally(()=>{if(!c.signal.aborted)setBusy(false)})
  return ()=>c.abort()
 },[view,orderId,token,cursor,recover])
 async function read(r:Row){
  detailController.current?.abort();const c=new AbortController();detailController.current=c;const n=++seq.current
  setDetail(null);setReading(true);setDetailError(false)
  try{
   const result=await fetch('/api/payments/attempts/'+encodeURIComponent(r.id)+'?'+new URLSearchParams({orderId:r.orderId}),{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}),j=await result.json()
   if(!result.ok||j.data?.id!==r.id||j.data?.orderId!==r.orderId)throw Error()
   if(n!==seq.current||c.signal.aborted)return
   setDetail(j.data);if(j.data.status!==view){setRows(v=>v.filter(x=>x.id!==r.id));setBusy(true);setCursor('');setRecover(v=>v+1)}
  }catch{if(n===seq.current&&!c.signal.aborted)setDetailError(true)}finally{if(n===seq.current&&!c.signal.aborted)setReading(false)}
 }
 const fmt=new Intl.NumberFormat(bn?'bn-BD':'en-BD',{style:'currency',currency:'BDT'})
 return <main lang={bn?'bn':'en'} className="mx-auto max-w-3xl space-y-5 px-4 py-7 pb-24" data-payment-attempt-archive={view}>
 <header><h1 className="text-2xl font-bold">{view==='pending'?t('Pending payment records','অপেক্ষমাণ পরিশোধের রেকর্ড'):t('Failed payment records','ব্যর্থ পরিশোধের রেকর্ড')}</h1>
 <p className="mt-2 text-muted-foreground">{t('These are records from your purchases, not instructions to pay again. Escrow holds are separate.','এগুলো আপনার কেনাকাটার রেকর্ড, আবার পরিশোধের নির্দেশ নয়। এসক্রোতে রাখা অর্থ আলাদা।')}</p></header>
 <div aria-live="polite">{busy?t('Loading…','লোড হচ্ছে…'):error?<><span>{t('Could not load this list.','তালিকাটি লোড করা যায়নি।')}</span> <Button variant="outline" onClick={()=>{setBusy(true);setRecover(v=>v+1)}}>{t('Try again','আবার চেষ্টা করুন')}</Button></>:!rows.length?t('No matching records.','মিল পাওয়া কোনো রেকর্ড নেই।'):t('Matching records: ','মিল পাওয়া রেকর্ড: ')+total.toLocaleString(bn?'bn-BD':'en-BD')}</div>
 <ul className="space-y-2">{rows.map(r=><li className="rounded-lg border p-3" key={r.id}><strong className="break-all">{r.orderNumber}</strong><p>{fmt.format(r.amount)} · {label(r.method)}</p><p>{label(r.evidenceState)}</p><Button variant="outline" data-attempt-id={r.id} onClick={()=>void read(r)}>{t('Read current record','বর্তমান রেকর্ড দেখুন')}</Button></li>)}</ul>
 {next&&!error&&<Button variant="outline" disabled={busy} onClick={()=>{setBusy(true);setCursor(next)}}>{t('Load more','আরও দেখুন')}</Button>}
 <aside aria-live="polite">{reading?t('Reading this record…','রেকর্ড পড়া হচ্ছে…'):detailError?t('This exact record could not be read. Refresh the list before continuing.','এই রেকর্ডটি পড়া যায়নি। এগোনোর আগে তালিকাটি আবার দেখুন।'):null}
 {detail&&<section className="space-y-2 rounded-lg border p-4" data-attempt-detail={detail.id}><h2 className="text-xl font-semibold">{detail.orderNumber}</h2><p>{label(detail.status)} · {label(detail.evidenceState)}</p><p>{fmt.format(detail.amount)} · {label(detail.method)}</p><p className="break-all">{t('Reference: ','রেফারেন্স: ')}{detail.transactionId||t('Not recorded','নথিভুক্ত নেই')}</p>
 {([[t('Reported','জমা দেওয়া হয়েছে'),detail.submittedAt],[t('Reviewed','পর্যালোচিত'),detail.reviewedAt],[t('Payment date on record','নথিভুক্ত পরিশোধের সময়'),detail.paidAt]] as const).map(([s,v])=>v?<p key={s}>{s}: {new Date(v).toLocaleString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})} ({t('Dhaka','ঢাকা')})</p>:null)}
 <AttemptProofPanel key={detail.id} attempt={detail.id} order={detail.orderId}/>
 <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>void read(detail)}>{t('Check this record again','রেকর্ডটি আবার দেখুন')}</Button><Button onClick={()=>nav('order-detail',{orderId:detail.orderId})}>{t('Open original order','মূল অর্ডার দেখুন')}</Button></div></section>}</aside>
 </main>
}
