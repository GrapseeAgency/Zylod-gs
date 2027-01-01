'use client'
import {useState,useEffect} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {AccountGate} from '@/components/shared/account-gate'
import {Button} from '@/components/ui/button'

type Measure={knownAmount:number|null;total:number|null;recordCount:number;unknownCount:number}
type Data={dailyBookedWindow:{from:string;to:string};dailyBooked:(Measure&{day:string})[];period:{from:string|null;to:string|null};bookedOrderCount:number;bookedShipmentCount:number;bookedGoodsAndFreight:Measure;postedWalletReleases:Measure;recordedExternalPayouts:Measure;current:{walletState:string;walletCurrency:string|null;buyerHoldBDT:number|null;supplierHoldBDT:number|null;spendableBDT:number|null;supplierEscrow:Measure};recentSales:{shipmentId:string;orderId:string;orderNumber:string;total:number|null;date:string;status:string}[]}
export function EarningsDashboardPage(){
 const a=useAuthStore(s=>s.isAuthenticated?s.user:null),token=useAuthStore(s=>s.token),bn=useWebLocale().language==='bn'
 if(!a||a.userType!=='supplier')return <AccountGate title={bn?'সরবরাহকারীর আয়ের হিসাব':'Supplier earnings'} message={bn?'স্বতন্ত্র সরবরাহকারী অ্যাকাউন্টেই বিক্রির হিসাব দেখা যায়।':'Only a supplier account can view its sales records.'}/>
 return <Controls key={JSON.stringify([a.id,token])} token={token} bn={bn}/>
}
function Controls({token,bn}:{token:string|null;bn:boolean}){
 const [mode,setMode]=useState('month'),[from,setFrom]=useState(''),[to,setTo]=useState(''),[query,setQuery]=useState('period=month')
 const t=(e:string,b:string)=>bn?b:e
 return <main lang={bn?'bn':'en'} data-supplier-earnings className="mx-auto max-w-4xl space-y-5 p-4 pb-24">
  <header><h1 className="text-2xl font-bold">{t('Supplier earnings','সরবরাহকারীর আয়ের হিসাব')}</h1><p>{t('Compare booked sales, actual wallet postings and externally recorded payouts. These are not interchangeable.','নথিভুক্ত বিক্রি, ওয়ালেটে জমা ও বাইরের মাধ্যমে পেআউটের হিসাব আলাদা।')}</p></header>
  <form className="flex flex-wrap items-end gap-3" onSubmit={e=>{e.preventDefault();const q=new URLSearchParams({period:mode});if(mode==='custom'){q.set('from',from);q.set('to',to)}setQuery(q.toString())}}>
   <label>{t('Reporting period','হিসাবের সময়সীমা')}<select className="block min-h-11 rounded border bg-background p-2" value={mode} onChange={e=>setMode(e.target.value)}>{[['month',t('This month','এই মাস')],['7d',t('Last 7 days','গত ৭ দিন')],['30d',t('Last 30 days','গত ৩০ দিন')],['custom',t('Choose dates','তারিখ বেছে নিন')],['all',t('All dates','সব তারিখ')]].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   {mode==='custom'&&<><label>{t('From','শুরু')}<input data-earnings-from className="block min-h-11 rounded border bg-background p-2" type="date" required value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label><label>{t('Through','শেষ')}<input data-earnings-to className="block min-h-11 rounded border bg-background p-2" type="date" required value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label></>}
   <Button data-earnings-apply type="submit" disabled={mode==='custom'&&(!from||!to||from>to)}>{t('Show period','হিসাব দেখুন')}</Button>
  </form>
  <Figures key={query} query={query} token={token} bn={bn}/>
 </main>
}
function Figures({query,token,bn}:{query:string;token:string|null;bn:boolean}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0),nav=useNavigationStore(s=>s.navigate)
 const t=(e:string,b:string)=>bn?b:e
 useEffect(()=>{const c=new AbortController();fetch('/api/finance/earnings?'+query,{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.success||!j.data?.current)throw Error();if(!c.signal.aborted)setData(j.data)}).catch(()=>{if(!c.signal.aborted)setError(true)});return ()=>c.abort()},[query,token,retry])
 if(error)return <section role="alert">{t('Could not read this supplier’s records.','এই সরবরাহকারীর রেকর্ড পড়া যায়নি।')} <Button onClick={()=>{setError(false);setRetry(v=>v+1)}}>{t('Try again','আবার চেষ্টা করুন')}</Button></section>
 if(!data)return <p role="status">{t('Loading…','লোড হচ্ছে…')}</p>
 const money=(v:number|null)=>v===null?t('Not established','নিশ্চিত নয়'):new Intl.NumberFormat(bn?'bn-BD':'en-BD',{style:'currency',currency:'BDT'}).format(v)
 const count=(v:number)=>v.toLocaleString(bn?'bn-BD':'en-BD')
 const measure=(m:Measure)=>m.total!==null?money(m.total):t('Known BDT subtotal: ','নিশ্চিত টাকার উপমোট: ')+money(m.knownAmount)+' · '+count(m.unknownCount)+t(' excluded or unconfirmed records','টি বাদ পড়া বা অনিশ্চিত রেকর্ড')
 return <div className="space-y-5" data-earnings-figures>
 <section className="space-y-3 rounded-lg border p-4"><h2 className="text-lg font-semibold">{data.period.from?data.period.from+' – '+data.period.to+' · '+t('Dhaka','ঢাকা'):t('All dates','সব তারিখ')}</h2>
 <dl className="grid gap-3 sm:grid-cols-2">{[
  [t('Booked goods and quoted freight','নথিভুক্ত পণ্য ও পরিবহনমূল্য'),measure(data.bookedGoodsAndFreight)],
  [t('Distinct orders / shipments','স্বতন্ত্র অর্ডার / চালান'),count(data.bookedOrderCount)+' / '+count(data.bookedShipmentCount)],
  [t('Credits recorded as seller proceeds','বিক্রেতার প্রাপ্তি হিসেবে জমা'),measure(data.postedWalletReleases)],
  [t('External payouts attested by an operator','অপারেটরের নথিভুক্ত বাহ্যিক পেআউট'),measure(data.recordedExternalPayouts)]
 ].map(([name,val])=><div key={name}><dt className="text-muted-foreground">{name}</dt><dd className="font-semibold">{val}</dd></div>)}</dl>
 <p>{t('A booking is not cash received. Net profit and platform commission are not established. An external payout entry does not confirm bank arrival.','অর্ডার নথিভুক্ত হলেই নগদ পাওয়া যায় না। নিট মুনাফা ও প্ল্যাটফর্ম কমিশন নিশ্চিত নয়। বাহ্যিক পেআউটের রেকর্ড ব্যাংকে পৌঁছানোর প্রমাণ নয়।')}</p></section>
 <section className="space-y-3 rounded-lg border p-4"><h2 className="text-lg font-semibold">{t('Current wallet and holds','বর্তমান ওয়ালেট ও সংরক্ষিত অর্থ')}</h2>
 <p>{t('These are current records, not balances as of the selected end date.','এগুলো বর্তমান রেকর্ড; নির্বাচিত শেষ তারিখের ব্যালেন্স নয়।')}</p>
 <dl>{[[t('Available for BDT withdrawal','টাকায় উত্তোলনযোগ্য'),money(data.current.spendableBDT)],[t('Buyer withdrawal hold','ক্রেতার উত্তোলনে সংরক্ষিত'),money(data.current.buyerHoldBDT)],[t('Supplier withdrawal hold','সরবরাহকারীর উত্তোলনে সংরক্ষিত'),money(data.current.supplierHoldBDT)],[t('Separate supplier escrow','সরবরাহকারীর পৃথক এসক্রো'),measure(data.current.supplierEscrow)]].map(([a,b])=><div className="flex flex-wrap justify-between gap-2 border-b py-1" key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
 {data.current.walletState==='incompatible'&&<p>{t('Wallet currency is ','ওয়ালেটের মুদ্রা ')}{data.current.walletCurrency}{t('; no conversion was made.','; মুদ্রা রূপান্তর করা হয়নি।')}</p>}</section>
 <section className="space-y-2 rounded-lg border p-4" data-earnings-chart><h2 className="font-semibold">{t('Daily booked sales','প্রতিদিনের নথিভুক্ত বিক্রি')}</h2><p className="text-sm">{data.dailyBookedWindow.from} – {data.dailyBookedWindow.to} · {t('Dhaka','ঢাকা')}</p>
 <ul className="space-y-2">{data.dailyBooked.map(row=><li key={row.day} data-sales-day={row.day}><div className="flex flex-wrap justify-between gap-2"><span>{row.day}</span><span>{measure(row)}</span></div>
 {row.total!==null&&<div aria-hidden="true" className="h-2 rounded bg-muted"><div className="h-full rounded bg-primary" style={{width:100*row.total/Math.max(1,...data.dailyBooked.map(v=>v.total??0))+'%'}}/></div>}</li>)}</ul></section>
 {data.recentSales.length>0&&<section><h2 className="font-semibold">{t('Recent booked shipments in this period','এই সময়ের সাম্প্রতিক নথিভুক্ত চালান')}</h2><ul>{data.recentSales.map(s=><li key={s.shipmentId} className="break-all">{s.orderNumber} · {money(s.total)}</li>)}</ul></section>}
 <Button onClick={()=>nav('commission-history')}>{t('Open supplier statements','সরবরাহকারীর বিবরণী দেখুন')}</Button></div>
}
