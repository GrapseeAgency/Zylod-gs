'use client'
import {useEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {Button} from '@/components/ui/button'
import {AccountGate} from '@/components/shared/account-gate'

type Row={id:string;orderId:string;orderNumber:string;returnRequestId:string;returnNumber:string;amount:number;currency:string;reference:string;method:string;status:string;createdAt:string;externalTransferEvidence:null|{source:string;method:string;reference:string;settledAt:string}}
export function RefundToWalletPage(){
 const who=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token),bn=useWebLocale().language==='bn',params=useNavigationStore(s=>s.pageParams)
 if(!who)return <AccountGate title={bn?'ফেরতের রেকর্ড দেখতে সাইন ইন করুন':'Sign in to see refund records'} message={bn?'আপনার কেনাকাটার রেকর্ড এখানে দেখা যায়।':'Only your purchases are included.'}/>
 const order=params.orderId||'',ret=params.returnRequestId||params.returnId||''
 return <Refunds key={JSON.stringify([who,token,order,ret])} token={token} order={order} ret={ret} bn={bn}/>
}
function Refunds({token,order,ret,bn}:{token:string|null;order:string;ret:string;bn:boolean}){
 const t=(en:string,b:string)=>bn?b:en,nav=useNavigationStore(s=>s.navigate)
 const [list,setList]=useState<Row[]>([]),[total,setTotal]=useState(0),[next,setNext]=useState<string|null>(null),[cursor,setCursor]=useState(''),[retry,setRetry]=useState(0),[busy,setBusy]=useState(true),[error,setError]=useState(false)
 const [detail,setDetail]=useState<Row|null>(null),[detailError,setDetailError]=useState(false),[reading,setReading]=useState(false)
 const lookup=useRef<AbortController|null>(null)
 useEffect(()=>()=>lookup.current?.abort(),[])
 useEffect(()=>{
  const c=new AbortController(),q=new URLSearchParams({limit:'20'});if(cursor)q.set('cursor',cursor);if(order)q.set('orderId',order);if(ret)q.set('returnRequestId',ret)
  fetch('/api/wallet/refund?'+q,{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}).then(async r=>{
   const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data))throw Error();if(c.signal.aborted)return
   setList(prev=>[...new Map<string,Row>((cursor?[...prev,...j.data]:j.data).map((x:Row)=>[x.id,x])).values()]);setNext(j.meta.nextCursor);setTotal(j.meta.total);setError(false)
  }).catch(()=>{if(!c.signal.aborted)setError(true)}).finally(()=>{if(!c.signal.aborted)setBusy(false)})
  return ()=>c.abort()
 },[token,order,ret,cursor,retry])
 async function read(r:Row){
  lookup.current?.abort();const c=new AbortController();lookup.current=c;setReading(true);setDetail(null);setDetailError(false)
  try{const res=await fetch('/api/wallet/refund/'+encodeURIComponent(r.id)+'?'+new URLSearchParams({orderId:r.orderId,returnRequestId:r.returnRequestId}),{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}),j=await res.json()
   if(!res.ok||j.data?.id!==r.id||j.data?.returnRequestId!==r.returnRequestId||j.data?.orderId!==r.orderId)throw Error();if(!c.signal.aborted)setDetail(j.data)
  }catch{if(!c.signal.aborted)setDetailError(true)}finally{if(!c.signal.aborted)setReading(false)}
 }
 const money=(r:Row)=>new Intl.NumberFormat(bn?'bn-BD':'en-BD',{style:'currency',currency:r.currency}).format(r.amount)
 const date=(d:string)=>new Date(d).toLocaleString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})
 const method=(r:string)=>r==='bank_transfer'?t('Bank transfer','ব্যাংক ট্রান্সফার'):r==='mobile_banking'?t('Mobile banking','মোবাইল ব্যাংকিং'):r==='cash'?t('Cash','নগদ'):r
 return <main lang={bn?'bn':'en'} data-refund-archive className="mx-auto max-w-3xl space-y-5 px-4 py-7 pb-24">
  <header><h1 className="text-2xl font-bold">{t('Refund records','অর্থ ফেরতের রেকর্ড')}</h1><p className="mt-2 text-muted-foreground">{t('A return decision, an external refund record, and a wallet credit are separate. Opening this page does not move money.','পণ্য ফেরতের সিদ্ধান্ত, বাইরের মাধ্যমে অর্থ ফেরতের রেকর্ড ও ওয়ালেটে জমা আলাদা। এই পৃষ্ঠা খুললে টাকা সরানো হয় না।')}</p></header>
  <Button variant="outline" data-wallet-refunds onClick={()=>nav('transaction-history',{type:'refund',direction:'credit',source:'refund-register'})}>{t('See separately recorded wallet refund credits','ওয়ালেটে ফেরতের স্বতন্ত্র জমা দেখুন')}</Button>
  <div aria-live="polite">{busy?t('Loading…','লোড হচ্ছে…'):error?<><span>{t('Could not load refunds.','ফেরতের রেকর্ড লোড করা যায়নি।')}</span> <Button onClick={()=>{setBusy(true);setRetry(n=>n+1)}}>{t('Try again','আবার চেষ্টা করুন')}</Button></>:!list.length?t('No matching refund records.','মিল পাওয়া কোনো অর্থ ফেরতের রেকর্ড নেই।'):t('Matching refunds: ','মিল পাওয়া অর্থ ফেরত: ')+total.toLocaleString(bn?'bn-BD':'en-BD')}</div>
  <ul className="space-y-2">{list.map(r=><li key={r.id} className="rounded-lg border p-3"><strong className="break-all">{r.orderNumber} · {r.returnNumber}</strong><p>{money(r)} · {method(r.method)}</p><p className="break-all">{r.reference}</p><Button variant="outline" data-refund-id={r.id} onClick={()=>void read(r)}>{t('View refund evidence','অর্থ ফেরতের প্রমাণ দেখুন')}</Button></li>)}</ul>
  {next&&!error&&<Button disabled={busy} onClick={()=>{setBusy(true);setCursor(next)}}>{t('Load more','আরও দেখুন')}</Button>}
  <aside aria-live="polite">{reading?t('Loading record…','রেকর্ড লোড হচ্ছে…'):detailError?t('This refund record is unavailable.','এই অর্থ ফেরতের রেকর্ডটি পাওয়া যাচ্ছে না।'):null}
  {detail&&<section className="space-y-2 rounded-lg border p-4" data-refund-detail={detail.id}><h2 className="text-xl font-semibold">{money(detail)} · {method(detail.method)}</h2><p className="break-all">{detail.orderNumber} · {detail.returnNumber} · {detail.reference}</p>
  <p>{t('Recorded: ','নথিভুক্ত: ')}{date(detail.createdAt)} ({t('Dhaka','ঢাকা')})</p>
  <p>{detail.externalTransferEvidence?t('An operator attested an external transfer on ','একজন অপারেটর বাইরের মাধ্যমে অর্থ পাঠানোর নথি দিয়েছেন: ')+date(detail.externalTransferEvidence.settledAt):t('No matching external transfer attestation is on file.','বাইরের মাধ্যমে অর্থ পাঠানোর মিল পাওয়া প্রমাণ নেই।')}</p>
  <p>{t('Bank arrival and wallet credit are not confirmed by this record.','এই রেকর্ড দিয়ে ব্যাংকে পৌঁছানো বা ওয়ালেটে জমা নিশ্চিত নয়।')}</p>
  <Button onClick={()=>nav('return-detail',{orderId:detail.orderId,returnId:detail.returnRequestId,notifiedRefundId:detail.id,source:'refund-register'})}>{t('Open original return','মূল ফেরতের আবেদন দেখুন')}</Button></section>}</aside>
 </main>
}
