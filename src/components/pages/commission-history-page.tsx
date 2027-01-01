'use client'
import {useState,useEffect,useRef} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {Button} from '@/components/ui/button'
import {AccountGate} from '@/components/shared/account-gate'

type Item={id:string;orderNumber:string;shipmentCount:number;grossAmount:number;netPayout:number|null;heldAmount:number|null;postedProceeds:{total:number|null;unknownCount:number};releasedEscrow:{total:number|null};commissionStatus:string;status:string;walletEntryId:string|null}
export function CommissionHistoryPage(){
 const who=useAuthStore(s=>s.isAuthenticated?s.user:null),token=useAuthStore(s=>s.token),bn=useWebLocale().language==='bn'
 if(who?.userType!=='supplier')return <AccountGate title={bn?'সরবরাহকারীর বিবরণী':'Supplier statements'} message={bn?'এই হিসাব কেবল সংশ্লিষ্ট সরবরাহকারীর জন্য।':'Only the supplier can see these records.'}/>
 return <SupplierStatements key={JSON.stringify([who.id,token])} bn={bn} token={token}/>
}
function SupplierStatements({bn,token}:{bn:boolean;token:string|null}){
 const [input,setInput]=useState(''),[evidence,setEvidence]=useState('all'),[from,setFrom]=useState(''),[to,setTo]=useState(''),[selected,setSelected]=useState({query:'',evidence:'all',from:'',to:''})
 const t=(en:string,b:string)=>bn?b:en
 return <main lang={bn?'bn':'en'} data-supplier-statements className="mx-auto max-w-3xl space-y-5 p-4 pb-24">
 <header><h1 className="text-2xl font-bold">{t('Commission and order statements','কমিশন ও অর্ডারের বিবরণী')}</h1>
 <p>{t('There is no approved commission ledger. The records below are sales statements, not earned commissions or promised rewards.','অনুমোদিত কমিশনের খতিয়ান নেই। নিচে বিক্রির বিবরণী দেখানো হচ্ছে; এগুলো অর্জিত কমিশন বা পুরস্কারের প্রতিশ্রুতি নয়।')}</p></header>
 <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();setSelected({query:input.trim(),evidence,from,to})}}><label>{t('Exact order number','সঠিক অর্ডার নম্বর')}<input data-statement-number className="block min-h-11 rounded border bg-background p-2" value={input} maxLength={190} onChange={e=>setInput(e.target.value)}/></label>
 <label>{t('Settlement evidence','নিষ্পত্তির রেকর্ড')}<select className="block min-h-11 max-w-full rounded border bg-background p-2" value={evidence} data-statement-evidence onChange={e=>setEvidence(e.target.value)}>{[['all',t('All sales records','বিক্রির সব রেকর্ড')],['held_record',t('Escrow hold recorded','এসক্রোতে রাখা')],['released_record',t('Escrow release recorded','এসক্রো ছাড়ের রেকর্ড')],['posted_bdt',t('BDT wallet payout posted','ওয়ালেটে টাকায় জমা')],['no_record',t('No escrow or payout record','এসক্রো বা জমার রেকর্ড নেই')]].map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
 <label>{t('From (Dhaka)','শুরু (ঢাকা)')}<input data-settle-from type="date" className="block min-h-11 rounded border bg-background p-2" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
 <label>{t('Through (Dhaka)','শেষ (ঢাকা)')}<input data-settle-to type="date" className="block min-h-11 rounded border bg-background p-2" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
 <p className="basis-full text-sm text-muted-foreground">{t('Dates apply to the latest non-cancelled shipment for each order. Escrow and wallet records can overlap. These filters do not mean commission was earned, paid or cancelled.','তারিখ প্রতি অর্ডারে সর্বশেষ বাতিল না হওয়া চালানের। এসক্রো ও ওয়ালেটের রেকর্ড একই অর্ডারে থাকতে পারে। এগুলো দিয়ে কমিশন অর্জিত, পরিশোধিত বা বাতিল বোঝায় না।')}</p>
 <Button type="submit" data-apply-settlement disabled={Boolean(from)!==Boolean(to)||Boolean(from&&from>to)}>{t('Find statements','বিবরণী খুঁজুন')}</Button><Button type="button" variant="outline" onClick={()=>{setInput('');setEvidence('all');setFrom('');setTo('');setSelected({query:'',evidence:'all',from:'',to:''})}}>{t('Show all','সব দেখুন')}</Button></form>
 <Records key={JSON.stringify(selected)} {...selected} token={token} bn={bn}/></main>
}
function Records({query,evidence,from,to,token,bn}:{query:string;evidence:string;from:string;to:string;token:string|null;bn:boolean}){
 const t=(en:string,b:string)=>bn?b:en,nav=useNavigationStore(s=>s.navigate)
 const [rows,setRows]=useState<Item[]>([]),[next,setNext]=useState<string|null>(null),[cursor,setCursor]=useState(''),[retry,setRetry]=useState(0),[busy,setBusy]=useState(true),[error,setError]=useState(false)
 const [counts,setCounts]=useState<{orders:number;shipments:number}|null>(null)
 const [item,setItem]=useState<Item|null>(null),[reading,setReading]=useState(false),[missing,setMissing]=useState(false),detail=useRef<AbortController|null>(null)
 useEffect(()=>()=>detail.current?.abort(),[])
 useEffect(()=>{
  const c=new AbortController(),q=new URLSearchParams({limit:'20',evidence});if(from&&to){q.set('period','custom');q.set('from',from);q.set('to',to)}if(query)q.set('orderNumber',query);if(cursor)q.set('cursor',cursor)
  fetch('/api/finance/commissions?'+q,{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}).then(async r=>{const j=await r.json();if(!r.ok||!Array.isArray(j.data?.items))throw Error();if(c.signal.aborted)return
   setRows(prev=>[...new Map<string,Item>((cursor?[...prev,...j.data.items]:j.data.items).map((i:Item)=>[i.id,i])).values()]);setNext(j.data.nextCursor);setCounts({orders:j.data.totalOrderCount,shipments:j.data.totalShipmentCount});setError(false)
  }).catch(()=>{if(!c.signal.aborted)setError(true)}).finally(()=>{if(!c.signal.aborted)setBusy(false)})
  return ()=>c.abort()
 },[query,evidence,from,to,token,cursor,retry])
 async function read(id:string){detail.current?.abort();const c=new AbortController();detail.current=c;setItem(null);setReading(true);setMissing(false)
  try{const r=await fetch('/api/finance/commissions?'+new URLSearchParams({orderId:id}),{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}),j=await r.json()
   if(!r.ok||j.data?.items?.length!==1||j.data.items[0].id!==id)throw Error();if(!c.signal.aborted)setItem(j.data.items[0])
  }catch{if(!c.signal.aborted)setMissing(true)}finally{if(!c.signal.aborted)setReading(false)}
 }
 const money=(n:number|null)=>n===null?t('Not established','নিশ্চিত নয়'):new Intl.NumberFormat(bn?'bn-BD':'en-BD',{style:'currency',currency:'BDT'}).format(n)
 return <section className="space-y-3">{counts&&<p data-evidence-counts aria-live="polite">{t('Matching orders: ','মিল পাওয়া অর্ডার: ')}{counts.orders.toLocaleString(bn?'bn-BD':'en-BD')} · {t('Shipments: ','চালান: ')}{counts.shipments.toLocaleString(bn?'bn-BD':'en-BD')}</p>}
 <div aria-live="polite">{busy?t('Loading…','লোড হচ্ছে…'):error?<Button onClick={()=>{setBusy(true);setRetry(n=>n+1)}}>{t('Could not read statements. Try again','বিবরণী পড়া যায়নি। আবার চেষ্টা করুন')}</Button>:!rows.length?t('No matching sales statements.','মিল পাওয়া বিক্রির বিবরণী নেই।'):null}</div>
 <ul>{rows.map(r=><li className="rounded-lg border p-3" key={r.id}><strong className="break-all">{r.orderNumber}</strong><p>{t('Booked: ','নথিভুক্ত: ')}{money(r.grossAmount)}</p><Button data-statement-id={r.id} variant="outline" onClick={()=>void read(r.id)}>{t('Read statement','বিবরণী দেখুন')}</Button></li>)}</ul>
 {next&&!error&&<Button disabled={busy} onClick={()=>{setBusy(true);setCursor(next)}}>{t('Load more','আরও দেখুন')}</Button>}
 <aside aria-live="polite">{reading?t('Checking statement…','বিবরণী দেখা হচ্ছে…'):missing?t('This statement is unavailable.','এই বিবরণীটি পাওয়া যাচ্ছে না।'):null}
 {item&&<div className="rounded-lg border p-4" data-statement-detail={item.id}><h2 className="break-all text-xl font-semibold">{item.orderNumber}</h2><dl className="space-y-2">
 {[[t('Booked amount','নথিভুক্ত মূল্য'),money(item.grossAmount)],[t('Shipment count','চালানের সংখ্যা'),item.shipmentCount.toLocaleString(bn?'bn-BD':'en-BD')],[t('Held escrow','সংরক্ষিত এসক্রো'),money(item.heldAmount)],[t('Released escrow record','এসক্রো ছাড়ের রেকর্ড'),money(item.releasedEscrow.total)],[t('Actual wallet proceeds posted','ওয়ালেটে জমার রেকর্ড'),money(item.postedProceeds.total)],[t('Matched release and wallet posting','মিল পাওয়া এসক্রো ছাড় ও ওয়ালেট জমা'),money(item.netPayout)],[t('Commission','কমিশন'),t('Not recorded','নথিভুক্ত নেই')]].map(([name,val])=><div key={name}><dt className="text-muted-foreground">{name}</dt><dd>{val}</dd></div>)}</dl>{item.walletEntryId&&<Button variant="outline" onClick={()=>nav('transaction-detail',{id:item.walletEntryId!})}>{t('Open matched wallet entry','মিল পাওয়া ওয়ালেট রেকর্ড দেখুন')}</Button>}</div>}</aside>
 </section>
}
