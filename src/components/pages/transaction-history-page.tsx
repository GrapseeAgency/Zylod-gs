'use client'
import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {ledgerMoney,ledgerTime,ledgerType,type WalletEntry} from '@/components/wallet/ledger-display'
type Filters={direction:string;type:string;search:string;from:string;to:string}
const blank:Filters={direction:'all',type:'all',search:'',from:'',to:''}
type Position={id:string;before:string}
type Data={key:object;rows:WalletEntry[];total:number;next:Position|null;loading:boolean;error:number|null}
export function TransactionHistoryPage(){
 const params=useNavigationStore(s=>s.pageParams)
 const fromRefunds=params.source==='refund-register'&&params.type==='refund'&&params.direction==='credit'
 return <History key={fromRefunds?'refund-credit':'all'} initial={fromRefunds?{...blank,type:'refund',direction:'credit'}:blank}/>
}
function History({initial}:{initial:Filters}){
 const {language}=useWebLocale(),bn=language==='bn',l=(b:string,e:string)=>bn?b:e
 const {goBack,navigate}=useNavigationStore(),{user,token,isAuthenticated}=useAuthStore()
 const [draft,setDraft]=useState<Filters>(initial),[filters,setFilters]=useState<Filters>(initial)
 const key=useMemo(()=>({user:user?.id,token,filters,isAuthenticated}),[user?.id,token,filters,isAuthenticated])
 const [state,setState]=useState<Data|null>(null),abort=useRef<AbortController|null>(null)
 const load=useCallback(async(position:Position|null)=>{
  abort.current?.abort()
  const controller=new AbortController();abort.current=controller
  if(!key.isAuthenticated){setState(null);return}
  setState(old=>({key,rows:position&&old?.key===key?old.rows:[],total:position&&old?.key===key?old.total:0,next:position,loading:true,error:null}))
  const q=new URLSearchParams({paging:'cursor',limit:'20'})
  for(const [name,val] of Object.entries(key.filters))if(val && val!=='all')q.set(name,val)
  if(position){q.set('cursor',position.id);q.set('before',position.before)}
  try{
   const res=await fetch('/api/wallet/transactions?'+q,{credentials:'include',signal:controller.signal,headers:key.token?{Authorization:'Bearer '+key.token}:{}})
   const reply=await res.json(),data=reply.data
   if(controller.signal.aborted)return
   if(!res.ok||!reply.success||!Array.isArray(data?.transactions)||!Number.isSafeInteger(data?.total)||(data.hasMore&&(!data.nextCursor||!data.nextBefore)))throw new Error(String(res.ok?502:res.status))
   setState(old=>{
    const prior=position&&old?.key===key?old.rows:[]
    const ids=new Set(prior.map(x=>x.id))
    const rows=(data.transactions as WalletEntry[]).filter(x=>x.id&&!ids.has(x.id))
    return {key,rows:[...prior,...rows],total:data.total,next:data.hasMore?{id:data.nextCursor,before:data.nextBefore}:null,loading:false,error:null}
   })
  }catch(e){
   if(controller.signal.aborted)return
   const code=e instanceof Error&&/^\d{3}$/.test(e.message)?Number(e.message):0
   setState(old=>({key,rows:code!==401&&code!==403&&old?.key===key?old.rows:[],total:old?.key===key?old.total:0,next:position,loading:false,error:code}))
  }
 },[key])
 useEffect(()=>{void load(null);return()=>abort.current?.abort()},[load])
 const s=state?.key===key?state:null
 return <main lang={language} className="mx-auto min-h-screen max-w-3xl space-y-4 px-4 py-5 pb-24">
  <header className="flex items-center justify-between gap-2"><Button variant="ghost" onClick={goBack}>{l('ফিরুন','Back')}</Button><h1 className="text-xl font-bold">{l('লেনদেনের ইতিহাস','Transaction history')}</h1><Button variant="outline" onClick={()=>navigate('balance-overview')}>{l('ব্যালান্স','Balance')}</Button></header>
  {!isAuthenticated||s?.error===401?<><p>{l('আপনার ওয়ালেটের নথি দেখতে প্রবেশ করুন।','Sign in to read your wallet records.')}</p><Button onClick={()=>navigate('login')}>{l('প্রবেশ করুন','Sign in')}</Button></>:<>
  <form className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();setFilters({...draft,search:draft.search.trim()})}}>
   <label className="block">{l('রেফারেন্স বা বিবরণ','Reference or description')}<Input maxLength={160} value={draft.search} onChange={e=>setDraft({...draft,search:e.target.value})}/></label>
   <label>{l('দিক','Direction')}<select className="block min-h-11 w-full rounded-md border bg-background px-2" value={draft.direction} onChange={e=>setDraft({...draft,direction:e.target.value})}>{[['all',l('সব','All')],['credit',l('যোগ','Money in')],['debit',l('বিয়োগ','Money out')],['zero',l('শূন্য','Zero')]].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
   <label>{l('ধরন','Type')}<select className="block min-h-11 w-full rounded-md border bg-background px-2" value={draft.type} onChange={e=>setDraft({...draft,type:e.target.value})}><option value="all">{l('সব ধরন','All types')}</option>{['deposit','withdrawal','payment','refund','cashback','payout','adjustment','credit'].map(t=><option key={t} value={t}>{ledgerType(t,language)}</option>)}</select></label>
   <div className="grid grid-cols-2 gap-2">{(['from','to'] as const).map(n=><label key={n}>{n==='from'?l('শুরু (ঢাকা)','From (Dhaka)'):l('শেষ (ঢাকা)','To (Dhaka)')}<Input type="date" value={draft[n]} onChange={e=>setDraft({...draft,[n]:e.target.value})}/></label>)}</div>
   <Button type="submit" disabled={!!draft.from&&!!draft.to&&draft.from>draft.to}>{l('ফিল্টার প্রয়োগ','Apply filters')}</Button><Button type="button" variant="outline" onClick={()=>{setDraft(blank);setFilters({...blank})}}>{l('ফিল্টার মুছুন','Clear filters')}</Button>
  </form>
  {s && s.error===null && !s.loading && <p aria-live="polite">{l('মিলেছে','Matching records')}: {s.total.toLocaleString(bn?'bn-BD':'en-BD')}</p>}
  {!!s?.rows.length && <ul className="space-y-2">{s.rows.map(row=><li key={row.id}><button data-wallet-entry={row.id} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-xl border p-3 text-left" onClick={()=>navigate('transaction-detail',{id:row.id})}>
   <span className="min-w-0"><strong>{ledgerType(row.type,language)}</strong><span className="block break-all text-xs">{row.id}</span><span className="text-xs">{ledgerTime(row.createdAt,language)}</span></span>
   <span className="text-right"><strong>{ledgerMoney(row.amount,row.currency,language,true)}</strong><span className="block text-xs">{l('পরের ব্যালান্স','Balance after')}: {ledgerMoney(row.balanceAfter,row.currency,language)}</span></span>
  </button></li>)}</ul>}
  {(!s||s.loading)&&<p role="status">{l('নথি পড়া হচ্ছে…','Reading records…')}</p>}
  {s?.error!=null&&<div role="alert">{s.error===400?l('ফিল্টার বা তারিখের সীমা ঠিক করুন।','Check your filters or date range.'):l('ওয়ালেটের নথি পড়া যায়নি।','Could not read this wallet register.')} <Button variant="outline" onClick={()=>void load(s.next)}>{l('আবার চেষ্টা করুন','Retry')}</Button></div>}
  {s&&!s.loading&&s.error===null&&s.rows.length===0&&<p>{l('এই নির্বাচনে কোনো লেনদেন নেই।','No entries match this selection.')}</p>}
  {s&&!s.loading&&s.error===null&&s.next&&<Button variant="outline" onClick={()=>void load(s.next)}>{l('পুরোনো লেনদেন দেখুন','Load older entries')}</Button>}
  </>}
 </main>
}

export default TransactionHistoryPage
