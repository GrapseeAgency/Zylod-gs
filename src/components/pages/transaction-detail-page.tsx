'use client'
import {useEffect,useMemo,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {ledgerMoney,ledgerTime,ledgerType,type WalletRecord} from '@/components/wallet/ledger-display'
export function TransactionDetailPage(){
 const {language}=useWebLocale(),l=(b:string,e:string)=>language==='bn'?b:e
 const {goBack,navigate,pageParams}=useNavigationStore(),{user,token,isAuthenticated}=useAuthStore()
 const id=String(pageParams?.id||pageParams?.transactionId||'')
 const key=useMemo(()=>({id,owner:user?.id,token,isAuthenticated}),[id,user?.id,token,isAuthenticated])
 const [read,setRead]=useState<{key:object;data:WalletRecord|null;code:number}|null>(null),[attempt,setAttempt]=useState(0)
 useEffect(()=>{
  const signal=new AbortController()
  if(key.id&&key.isAuthenticated)(async()=>{
   try{
    const r=await fetch('/api/wallet/transactions/'+encodeURIComponent(key.id),{signal:signal.signal,credentials:'include',headers:key.token?{Authorization:'Bearer '+key.token}:{}})
    const json=await r.json(),d=json.data
    if(!signal.signal.aborted)setRead({key,code:r.ok&&(!json.success||d?.id!==key.id)?502:r.status,data:r.ok&&json.success&&d?.id===key.id?d:null})
   }catch{if(!signal.signal.aborted)setRead({key,code:0,data:null})}
  })()
  return()=>signal.abort()
 },[key,attempt])
 const hit=read?.key===key?read:null,d=hit?.data
 const facts: Array<[string,string]>=d?[
  [l('স্থায়ী রেফারেন্স','Permanent reference'),d.id],
  [l('ওয়ালেটের অবস্থা','Wallet record'),l('নথিভুক্ত','Recorded')],
  [l('ধরন','Type'),ledgerType(d.type,language)],
  [l('সময় (ঢাকা)','Time (Dhaka)'),ledgerTime(d.createdAt,language)],
  [l('লেনদেনের পর ব্যালান্স','Balance after entry'),ledgerMoney(d.balanceAfter,d.currency,language)],
  [l('পদ্ধতি','Method'),d.paymentMethod??l('নথিভুক্ত নেই','Not recorded')],
  [l('ফি','Fee'),ledgerMoney(d.fee,d.currency,language)],
  [l('বাহ্যিক নিষ্পত্তি','External settlement'),d.evidence?.basis==='operator_attested_payout'?l('অপারেটরের নথিতে নিশ্চিত','Operator-attested payout'):l('এই নথি থেকে নিশ্চিত নয়','Not established by this entry')],
 ]:[]
 if(d?.evidence?.maskedBeneficiary)facts.push([l('প্রাপক (আংশিক গোপন)','Beneficiary (masked)'),d.evidence.maskedBeneficiary])
 if(d?.evidence?.settledAt)facts.push([l('নথিভুক্ত নিষ্পত্তির সময়','Recorded settlement time'),ledgerTime(d.evidence.settledAt,language)])
 return <main lang={language} className="mx-auto min-h-screen max-w-xl space-y-4 px-4 py-5 pb-24">
  <header className="flex items-center justify-between gap-2"><Button className="print:hidden" variant="ghost" onClick={goBack}>{l('ফিরুন','Back')}</Button><h1 className="text-xl font-bold">{l('লেনদেনের বিস্তারিত','Transaction details')}</h1>{d&&<Button className="print:hidden" variant="outline" onClick={()=>window.print()}>{l('প্রিন্ট','Print')}</Button>}</header>
  {!key.isAuthenticated||hit?.code===401?<Button onClick={()=>navigate('login')}>{l('প্রবেশ করুন','Sign in')}</Button>:!id?<p>{l('নির্দিষ্ট লেনদেন বেছে নিন।','Select a specific entry.')}</p>:!hit?<p role="status">{l('নথি পড়া হচ্ছে…','Reading record…')}</p>:!d?<div role="alert">{hit.code===404?l('লেনদেনটি পাওয়া যায়নি।','Entry not found.'):l('এই নথি পড়া যায়নি।','Could not read this entry.')} {hit.code!==404&&<Button onClick={()=>{setRead(null);setAttempt(n=>n+1)}}>{l('আবার চেষ্টা করুন','Retry')}</Button>}</div>:<>
   <p data-wallet-record={d.id} className="rounded-xl border p-4 text-2xl font-bold">{ledgerMoney(d.amount,d.currency,language,true)}</p>
   <dl className="divide-y rounded-xl border px-3">{facts.map(([k,v])=><div key={k} className="grid grid-cols-2 gap-3 py-3"><dt>{k}</dt><dd className="break-all text-right font-medium">{v}</dd></div>)}</dl>
   {d.description&&<p className="break-words text-sm">{l('নথিভুক্ত বিবরণ','Recorded description')}: {d.description}</p>}
   <p className="text-sm">{l('নথিভুক্ত ব্যালান্স পরিবর্তন নিজে থেকে ব্যাংকে টাকা পৌঁছানোর প্রমাণ নয়।','A wallet posting is not, on its own, proof that a bank transfer arrived.')}</p>
  </>}
  <Button className="print:hidden" variant="outline" onClick={()=>navigate('transaction-history')}>{l('লেনদেনের ইতিহাস','Transaction history')}</Button>
 </main>
}

export default TransactionDetailPage
