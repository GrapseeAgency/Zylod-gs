'use client'
import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Dialog,DialogContent,DialogHeader,DialogTitle} from '@/components/ui/dialog'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {ledgerMoney,ledgerTime} from '@/components/wallet/ledger-display'
type RecordRow={id:string;orderId:string;orderNumber:string;method:string;status:string;receiptState:string;amount:number;orderTotal:number;orderStatus:string;paidAt:string|null;transactionId:string|null;currency:string}
type Cursor={id:string;before:string}
type Filters={status:string;method:string;from:string;to:string}
const blank:Filters={status:'',method:'',from:'',to:''}
const labels:Record<string,[string,string]>={
 success:['সফল','Successful'],pending:['অপেক্ষমাণ','Pending'],failed:['ব্যর্থ','Failed'],refunded:['ফেরত হিসেবে নথিভুক্ত','Marked refunded'],unpaid:['অপরিশোধিত','Unpaid'],partial:['আংশিক পরিশোধিত','Partially paid'],paid:['পরিশোধিত','Paid'],
 wallet:['ওয়ালেট','Wallet'],bank_transfer:['ব্যাংক ট্রান্সফার','Bank transfer'],mobile_banking:['মোবাইল ব্যাংকিং','Mobile banking'],cod:['ক্যাশ অন ডেলিভারি','Cash on delivery'],card:['কার্ড','Card'],
}
type Register={owner:object;rows:RecordRow[];next:Cursor|null;total:number;loading:boolean;code:number|null}
type Detail={owner:object;id:string;data:RecordRow|null;code:number}
const valid=(p:RecordRow)=>!!(p?.id && p.orderId && p.currency && p.receiptState===(p.status==='success'?'recorded_success':'not_a_successful_receipt'))
export function PaymentHistoryPage(){
 const {language}=useWebLocale(),bn=language==='bn',l=(b:string,e:string)=>bn?b:e,t=(s:string)=>labels[s]?.[bn?0:1]??s
 const {user,token,isAuthenticated}=useAuthStore(),{goBack,navigate}=useNavigationStore()
 const [draft,setDraft]=useState(blank),[filters,setFilters]=useState(blank)
 const scope=useMemo(()=>({id:user?.id,token,isAuthenticated,filters}),[user?.id,token,isAuthenticated,filters])
 const [reg,setReg]=useState<Register|null>(null),[selection,setSelection]=useState<{owner:object;id:string}|null>(null),[detail,setDetail]=useState<Detail|null>(null),[retry,setRetry]=useState(0)
 const cancel=useRef<AbortController|null>(null)
 const call=useCallback(async(cursor:Cursor|null)=>{
  cancel.current?.abort();const ctrl=new AbortController();cancel.current=ctrl
  if(!scope.isAuthenticated){setReg(null);return}
  setReg(old=>({owner:scope,rows:cursor&&old?.owner===scope?old.rows:[],total:cursor&&old?.owner===scope?old.total:0,next:cursor,loading:true,code:null}))
  const q=new URLSearchParams({paging:'cursor',limit:'20'})
  Object.entries(scope.filters).forEach(([k,v])=>{if(v)q.set(k,v)})
  if(cursor){q.set('cursor',cursor.id);q.set('before',cursor.before)}
  try{
   const r=await fetch('/api/payments/history?'+q,{credentials:'include',headers:scope.token?{Authorization:'Bearer '+scope.token}:{},signal:ctrl.signal})
   const j=await r.json(),m=j.meta
   if(!r.ok||!j.success||!Array.isArray(j.data)||m?.scope!=='own_purchases'||!Number.isSafeInteger(m?.total)||j.data.some((p:RecordRow)=>!valid(p))||(m.hasMore&&(!m.nextCursor||!m.nextBefore)))throw Error(String(r.ok?502:r.status))
   if(ctrl.signal.aborted)return
   setReg(old=>{const rows=cursor&&old?.owner===scope?old.rows:[],seen=new Set(rows.map(p=>p.id));return {owner:scope,rows:[...rows,...(j.data as RecordRow[]).filter(p=>!seen.has(p.id))],total:m.total,next:m.hasMore?{id:m.nextCursor,before:m.nextBefore}:null,loading:false,code:null}})
  }catch(e){
   if(ctrl.signal.aborted)return
   const code=e instanceof Error&&/^\d{3}$/.test(e.message)?Number(e.message):0
   setReg(old=>({owner:scope,rows:code!==401&&code!==403&&old?.owner===scope?old.rows:[],total:old?.owner===scope?old.total:0,next:cursor,loading:false,code}))
  }
 },[scope])
 useEffect(()=>{void call(null);return()=>cancel.current?.abort()},[call])
 const id=selection?.owner===scope?selection.id:''
 useEffect(()=>{
  if(!id||!scope.isAuthenticated)return
  const ctrl=new AbortController()
  ;(async()=>{try{
   const res=await fetch('/api/payments/history/'+encodeURIComponent(id),{credentials:'include',signal:ctrl.signal,headers:scope.token?{Authorization:'Bearer '+scope.token}:{}})
   const j=await res.json(),hit=res.ok&&j.success&&j.data?.id===id&&valid(j.data)
   if(!ctrl.signal.aborted)setDetail({owner:scope,id,code:res.ok&&!hit?502:res.status,data:hit?j.data:null})
  }catch{if(!ctrl.signal.aborted)setDetail({owner:scope,id,code:0,data:null})}})()
  return()=>ctrl.abort()
 },[id,scope,retry])
 const view=reg?.owner===scope?reg:null,selected=detail?.owner===scope&&detail.id===id?detail:null,row=selected?.data
 const choose=(id:string)=>{setDetail(null);setSelection({owner:scope,id})}
 const no=l('নথিভুক্ত নেই','Not recorded')
 const facts=row?[
  [l('অর্ডার','Order'),row.orderNumber],[l('পেমেন্ট রেকর্ড আইডি','Payment record ID'),row.id],
  [l('এই পেমেন্টের পরিমাণ','This payment record'),ledgerMoney(row.amount,row.currency,language)],
  [l('পেমেন্টের অবস্থা','Payment record status'),t(row.status)],[l('মাধ্যম','Method'),t(row.method)],
  [l('প্রদত্ত লেনদেন রেফারেন্স','Submitted remittance reference'),row.transactionId||no],
  [l('নথিভুক্ত পরিশোধের সময় (ঢাকা)','Recorded payment time (Dhaka)'),row.paidAt?ledgerTime(row.paidAt,language):no],
  [l('অর্ডারের মোট','Whole order charge'),ledgerMoney(row.orderTotal,row.currency,language)],[l('অর্ডারের পরিশোধ','Order payment status'),t(row.orderStatus)],
 ]:[]
 return <main lang={language} className="mx-auto min-h-screen max-w-3xl space-y-4 px-4 py-5 pb-24">
  <header className="flex items-center gap-3"><Button variant="ghost" onClick={goBack}>{l('ফিরুন','Back')}</Button><h1 className="text-xl font-bold">{l('পেমেন্ট ইতিহাস','Payment history')}</h1></header>
  {!isAuthenticated||view?.code===401?<Button onClick={()=>navigate('login')}>{l('প্রবেশ করুন','Sign in')}</Button>:<>
   <form className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();setFilters({...draft})}}>
    {(['status','method'] as const).map(k=><label key={k}>{k==='status'?l('পেমেন্টের অবস্থা','Payment record status'):l('মাধ্যম','Method')}
     <select value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})} className="block min-h-11 w-full rounded border bg-background px-2">
      {(k==='status'?['','success','pending','failed','refunded']:['','cod','wallet','bank_transfer','mobile_banking','card']).map(v=><option key={v} value={v}>{v?t(v):l('সকল','All')}</option>)}
     </select></label>)}
    {(['from','to'] as const).map(k=><label key={k}>{k==='from'?l('পরিশোধের তারিখ শুরু (ঢাকা)','Recorded payment date from (Dhaka)'):l('পরিশোধের তারিখ শেষ (ঢাকা)','Recorded payment date to (Dhaka)')}<Input type="date" value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}
    <p className="text-xs sm:col-span-2">{l('তারিখহীন রেকর্ড তারিখ ফিল্টারে দেখানো হয় না।','Undated records are not included when filtering by a payment date.')}</p>
    <Button disabled={!!draft.from&&!!draft.to&&draft.from>draft.to} type="submit">{l('ফিল্টার প্রয়োগ','Apply filters')}</Button><Button type="button" variant="outline" onClick={()=>{setDraft(blank);setFilters({...blank})}}>{l('ফিল্টার মুছুন','Clear filters')}</Button>
   </form>
   {!!view?.rows.length&&<ul className="space-y-2">{view.rows.map(p=><li key={p.id}><button data-payment-row={p.id} onClick={()=>choose(p.id)} className="grid min-h-14 w-full gap-1 rounded-xl border p-3 text-left sm:grid-cols-2">
    <span className="font-semibold">{p.orderNumber}</span><span>{ledgerMoney(p.amount,p.currency,language)} · {t(p.status)}</span><span className="break-all text-xs">{p.id}</span><span className="text-xs">{p.paidAt?ledgerTime(p.paidAt,language):l('পরিশোধের সময় নথিভুক্ত নেই','No recorded payment time')}</span>
   </button></li>)}</ul>}
   {(!view||view.loading)&&<p role="status">{l('রেকর্ড পড়া হচ্ছে…','Reading records…')}</p>}
   {view?.code!=null&&<div role="alert">{l('পেমেন্ট রেকর্ড পড়া যায়নি।','Could not read payment records.')} <Button onClick={()=>void call(view.next)}>{l('আবার চেষ্টা করুন','Retry')}</Button></div>}
   {view&&!view.loading&&view.code===null&&!view.rows.length&&<p>{l('এই নির্বাচনে পেমেন্ট রেকর্ড নেই।','No payment records match this selection.')}</p>}
   {view&&!view.loading&&view.code===null&&view.next&&<Button variant="outline" onClick={()=>void call(view.next)}>{l('আরও পেমেন্ট দেখুন','Load more payment records')}</Button>}
  </>}
  <Dialog open={!!id} onOpenChange={open=>{if(!open)setSelection(null)}}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{l('পেমেন্টের বিবরণ','Payment record details')}</DialogTitle></DialogHeader>
   {!selected?<p role="status">{l('রেকর্ড পড়া হচ্ছে…','Reading record…')}</p>:!row?<div role="alert">{selected.code===404?l('পেমেন্টটি পাওয়া যায়নি।','Payment record not found.'):l('পেমেন্টটি পড়া যায়নি।','Could not read this payment record.')} <Button onClick={()=>{setDetail(null);setRetry(n=>n+1)}}>{l('আবার চেষ্টা করুন','Retry')}</Button></div>:<>
    <dl data-payment-detail={row.id} className="divide-y">{facts.map(([k,v])=><div className="grid grid-cols-2 gap-2 py-2" key={k}><dt>{k}</dt><dd className="break-all text-right font-semibold">{v}</dd></div>)}</dl>
    <p>{row.receiptState==='recorded_success'?l('এই রেকর্ডে পেমেন্ট সফল হিসেবে নথিভুক্ত।','This row records a successful payment.'):l('এটি সফল পেমেন্টের রসিদ নয়। এই রেকর্ড দেখে আবার পরিশোধ করবেন না।','This is not a successful payment receipt. Do not pay again based on this record.')}</p>
    <Button onClick={()=>navigate('order-invoice',{orderId:row.orderId})}>{l('অর্ডারের বিবরণী','Open order statement')}</Button>
   </>}
  </DialogContent></Dialog>
 </main>
}
export default PaymentHistoryPage
