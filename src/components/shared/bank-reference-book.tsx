'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {AccountGate} from '@/components/shared/account-gate'
import {referenceLimits,type bankReference} from '@/lib/saved-bank-reference'

type Row=ReturnType<typeof bankReference>
type Destination='bank-accounts'|'seller-payout-methods'|'payment-method'
const empty={bankName:'',accountNumber:'',accountHolderName:'',branchName:'',routingNumber:''}
function useWords(){const {language}=useWebLocale();return (en:string,bn:string)=>language==='bn'?bn:en}
function Notice(){
  const w=useWords()
  return <p className="rounded-xl border bg-muted/40 p-4 text-sm">{w('These are saved account details. Zylod has not verified the bank account. Saving or preferring a reference does not authorize payment, change a filed withdrawal or move money.','এখানে শুধু হিসাবের তথ্য সংরক্ষিত থাকে। ব্যাংক হিসাবটি জাইলোড যাচাই করেনি। তথ্য সংরক্ষণ বা পছন্দের তালিকায় রাখলে পেমেন্ট অনুমোদিত হয় না, জমা দেওয়া উত্তোলনের আবেদন বদলায় না এবং টাকা স্থানান্তর হয় না।')}</p>
}
function Gate(){const w=useWords();return <AccountGate title={w('Sign in to view bank references','ব্যাংক হিসাবের তথ্য দেখতে সাইন ইন করুন')} message={w('These saved records belong to your account.','এই সংরক্ষিত তথ্য আপনার অ্যাকাউন্টের।')}/>}
export function BankReferenceBook({seller=false}:{seller?:boolean}){
  const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null)
  return owner?<Book key={owner} seller={seller}/>:<Gate/>
}
function Book({seller}:{seller:boolean}){
  const w=useWords(),{navigate,goBack}=useNavigationStore()
  const [rows,setRows]=useState<Row[]|null>(null),[retry,refresh]=useState(0),[unread,setUnread]=useState(false),[expired,setExpired]=useState(false)
  const [pending,setPending]=useState<string|null>(null),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false)
  useEffect(()=>{
    const ctl=new AbortController()
    setUnread(false);setRows(null)
    fetch('/api/bank-accounts',{cache:'no-store',credentials:'include',signal:ctl.signal}).then(async r=>{
      if(r.status===401){if(!ctl.signal.aborted)setExpired(true);return}
      const j=await r.json()
      if(!r.ok||!j.success||!Array.isArray(j.data))throw Error()
      if(!ctl.signal.aborted)setRows(j.data)
    }).catch(()=>{if(!ctl.signal.aborted)setUnread(true)})
    return ()=>ctl.abort()
  },[retry])
  async function change(id:string,remove:boolean){
    if(busy)return
    setBusy(true);setUncertain(false)
    try{
      const r=await fetch('/api/bank-accounts/'+encodeURIComponent(id),remove?{method:'DELETE'}:
        {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({isDefault:true})})
      if(r.status===401){setExpired(true);return}
      if(!r.ok||!(await r.json()).success)throw Error()
    }catch{setUncertain(true)}
    finally{setBusy(false);setPending(null);refresh(n=>n+1)}
  }
  if(expired)return <Gate/>
  return <main className="mx-auto grid w-full max-w-3xl min-w-0 gap-4 px-4 py-6 pb-28">
    <div><Button variant="ghost" onClick={goBack}>{w('Back','ফিরে যান')}</Button></div>
    <h1 className="text-xl font-semibold">{seller?w('Seller bank references','বিক্রেতার ব্যাংক হিসাবের তথ্য'):w('Saved bank references','সংরক্ষিত ব্যাংক হিসাবের তথ্য')}</h1>
    <Notice/>
    <div><Button onClick={()=>navigate('add-bank-account',{from:seller?'seller-payout-methods':'bank-accounts'})}>{w('Add bank reference','ব্যাংক হিসাবের তথ্য যোগ করুন')}</Button></div>
    {uncertain&&<p role="alert">{w('The change was not confirmed. Check the reloaded records before trying again.','পরিবর্তন নিশ্চিত হয়নি। আবার চেষ্টা করার আগে হালনাগাদ তালিকা দেখুন।')}</p>}
    {unread?<div role="alert">{w('Saved records could not be loaded.','সংরক্ষিত তথ্য লোড করা যায়নি।')} <Button variant="outline" onClick={()=>refresh(n=>n+1)}>{w('Retry','আবার চেষ্টা করুন')}</Button></div>
      :rows===null?<p role="status">{w('Loading saved records…','সংরক্ষিত তথ্য লোড হচ্ছে…')}</p>
      :rows.length===0?<p role="status">{w('No bank references saved.','কোনো ব্যাংক হিসাবের তথ্য সংরক্ষিত নেই।')}</p>
      :<ul className="grid min-w-0 gap-3 sm:grid-cols-2">{rows.map(row=><li key={row.id} className="min-w-0 space-y-3 rounded-xl border bg-card p-4 [overflow-wrap:anywhere]">
        <h2 className="font-semibold">{row.bankName||w('Bank name not recorded','ব্যাংকের নাম নথিভুক্ত নেই')}</h2>
        <p className="font-mono">{row.accountNumber||w('Account suffix unavailable','হিসাব নম্বরের শেষাংশ নেই')}</p>
        <dl className="space-y-2 text-sm">{[[w('Account holder','হিসাবধারী'),row.accountHolderName],[w('Recorded branch','নথিভুক্ত শাখা'),row.branchName],[w('Recorded routing number','নথিভুক্ত রাউটিং নম্বর'),row.routingNumber]].map(([label,value])=><div key={label}><dt className="text-muted-foreground">{label}</dt><dd>{value||w('Not recorded','নথিভুক্ত নেই')}</dd></div>)}</dl>
        {row.isDefault?<p>{w('Preferred saved reference','পছন্দের সংরক্ষিত তথ্য')}</p>:<Button disabled={busy} variant="outline" onClick={()=>change(row.id,false)}>{w('Prefer this reference','পছন্দের তথ্য হিসেবে রাখুন')}</Button>}
        {pending===row.id?<div className="space-y-2"><p>{w('Remove only this saved reference?','শুধু এই সংরক্ষিত তথ্য মুছবেন?')}</p><div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={()=>change(row.id,true)}>{w('Confirm removal','মুছে ফেলা নিশ্চিত করুন')}</Button><Button variant="outline" disabled={busy} onClick={()=>setPending(null)}>{w('Cancel','বাতিল')}</Button></div></div>
          :<div><Button variant="ghost" disabled={busy} onClick={()=>setPending(row.id)}>{w('Remove','মুছুন')}</Button></div>}
      </li>)}</ul>}
  </main>
}
export function BankReferenceForm({destination='bank-accounts'}:{destination?:Destination}){
  const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null)
  return owner?<Editor key={owner} destination={destination}/>:<Gate/>
}
function Editor({destination}:{destination:Destination}){
  const w=useWords(),{navigate}=useNavigationStore()
  const [fields,setFields]=useState(empty),[prefer,setPrefer]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState<'invalid'|'unknown'|null>(null)
  const sent=useRef(false),mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  const labels={bankName:w('Bank name','ব্যাংকের নাম'),accountNumber:w('Account number','হিসাব নম্বর'),accountHolderName:w('Account holder','হিসাবধারী'),branchName:w('Branch (optional)','শাখা (ঐচ্ছিক)'),routingNumber:w('Routing number (optional)','রাউটিং নম্বর (ঐচ্ছিক)')}
  async function save(e:FormEvent){
    e.preventDefault();if(sent.current)return;sent.current=true;setBusy(true);setError(null)
    try{
      const r=await fetch('/api/bank-accounts',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,isDefault:prefer})})
      const j=await r.json()
      if(!mounted.current)return
      if(r.status===400){setError('invalid');return}
      if(!r.ok||j.success!==true||!j.data?.id||j.data?.verified!==false)throw Error()
      navigate(destination)
    }catch{if(mounted.current)setError('unknown')}
    finally{if(mounted.current){sent.current=false;setBusy(false)}}
  }
  return <form onSubmit={save} className="mx-auto grid w-full min-w-0 max-w-2xl gap-4 px-4 py-6 pb-24">
    <h1 className="text-xl font-semibold">{w('Save a bank reference','ব্যাংক হিসাবের তথ্য সংরক্ষণ করুন')}</h1><Notice/>
    <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={busy}>
      {(Object.keys(empty) as (keyof typeof empty)[]).map(k=><label key={k} className="grid gap-1 text-sm">{labels[k]}
        <Input value={fields[k]} maxLength={referenceLimits[k]} required={['bankName','accountNumber','accountHolderName'].includes(k)} autoComplete="off" onChange={e=>setFields(old=>({...old,[k]:e.target.value}))}/></label>)}
      <label className="flex min-h-11 items-center gap-2 sm:col-span-2"><input type="checkbox" checked={prefer} onChange={e=>setPrefer(e.target.checked)}/>{w('Prefer this saved reference','এই তথ্য পছন্দের হিসেবে রাখুন')}</label>
    </fieldset>
    {error&&<p role="alert">{error==='invalid'?w('Check the bank name, account number and holder.','ব্যাংকের নাম, হিসাব নম্বর ও হিসাবধারীর নাম যাচাই করুন।'):w('Save was not confirmed. Check your saved records before submitting again.','সংরক্ষণ নিশ্চিত হয়নি। আবার জমা দেওয়ার আগে সংরক্ষিত তালিকা দেখুন।')}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy} type="submit">{w('Save reference','তথ্য সংরক্ষণ করুন')}</Button>
      <Button type="button" variant="outline" onClick={()=>navigate(destination)}>{w('View saved records','সংরক্ষিত তথ্য দেখুন')}</Button></div>
  </form>
}
