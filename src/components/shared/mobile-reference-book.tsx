'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useReferenceWords} from '@/components/shared/card-reference-availability'
import {AccountGate} from '@/components/shared/account-gate'

const path='/api/payment-methods/mobile-banking'
function MobileNotice(){
  const w=useReferenceWords()
  return <p className="rounded-xl border bg-muted/40 p-4 text-sm">{w('Saving a mobile number does not link a wallet, enroll you in UPI or authorize a transfer. Check the individual order for available payment instructions.','মোবাইল নম্বর সংরক্ষণ করলে ওয়ালেট যুক্ত হয় না, ইউপিআই চালু হয় না এবং টাকা স্থানান্তরের অনুমোদন দেওয়া হয় না। পেমেন্টের নির্দেশনা সংশ্লিষ্ট অর্ডারে দেখুন।')}</p>
}
type Row={id:string;provider:string;accountNumber:string|null;accountType:string|null;verified:false;isDefault:boolean}
type Manual={bank:boolean;bKash:boolean;Nagad:boolean}
function Gate(){const w=useReferenceWords();return <AccountGate title={w('Sign in for saved mobile references','সংরক্ষিত মোবাইল তথ্য দেখতে সাইন ইন করুন')} message={w('These references belong to your account.','এই তথ্য আপনার অ্যাকাউন্টের।')}/>}
export function MobileReferenceForm({onSaved}:{onSaved?:()=>void}){
  const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null)
  return owner?<MobileEditor key={owner} onSaved={onSaved}/>:<Gate/>
}
function MobileEditor({onSaved}:{onSaved?:()=>void}){
  const w=useReferenceWords(),{navigate}=useNavigationStore()
  const [provider,setProvider]=useState(''),[phone,setPhone]=useState(''),[kind,setKind]=useState(''),[prefer,setPrefer]=useState(false),[err,setErr]=useState(''),[busy,setBusy]=useState(false)
  const active=useRef(true),sent=useRef(false);useEffect(()=>{active.current=true;return()=>{active.current=false}},[])
  async function save(e:FormEvent){
    e.preventDefault();if(sent.current)return;sent.current=true;setBusy(true);setErr('')
    try{
      const r=await fetch(path,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider,accountNumber:phone,accountType:kind||null,isDefault:prefer})})
      const j=await r.json();if(!active.current)return
      if(r.status===400){setErr('invalid');return}
      if(!r.ok||j.success!==true||!j.data?.id||j.data?.verified!==false||j.data?.usableForCheckout!==false)throw Error()
      if(onSaved)onSaved();else navigate('payment-method')
    }catch{if(active.current)setErr('unknown')}
    finally{if(active.current){setBusy(false);sent.current=false}}
  }
  return <form onSubmit={save} className="grid min-w-0 gap-3 rounded-xl border bg-card p-4">
    <h2 className="font-semibold">{w('Save a mobile reference','মোবাইল হিসাবের তথ্য সংরক্ষণ করুন')}</h2><MobileNotice/>
    <fieldset disabled={busy} className="grid gap-3">
      <label className="grid gap-1">{w('Provider','সেবাদাতা')}<select className="h-11 rounded border bg-background px-2" required value={provider} onChange={e=>setProvider(e.target.value)}>
        <option value="">{w('Select a provider','সেবাদাতা বেছে নিন')}</option>{['bKash','Nagad','Rocket','Upay'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label className="grid gap-1">{w('Mobile account number','মোবাইল হিসাবের নম্বর')}<Input type="tel" required maxLength={40} autoComplete="off" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
      <label className="grid gap-1">{w('Reported account type (optional)','হিসাবের ধরন (ঐচ্ছিক)')}<select className="h-11 rounded border bg-background px-2" value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="">{w('Not specified','উল্লেখ নেই')}</option>{[['Merchant','মার্চেন্ট'],['Personal','ব্যক্তিগত'],['Agent','এজেন্ট']].map(([en,bn])=><option key={en} value={en}>{w(en,bn)}</option>)}</select></label>
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={prefer} onChange={e=>setPrefer(e.target.checked)}/>{w('Prefer this saved reference','এই তথ্য পছন্দের হিসেবে রাখুন')}</label>
    </fieldset>
    {err&&<p role="alert">{err==='invalid'?w('Check the provider and Bangladeshi mobile number.','সেবাদাতা ও বাংলাদেশের মোবাইল নম্বর যাচাই করুন।'):w('Save was not confirmed. Check the list before submitting again.','সংরক্ষণ নিশ্চিত হয়নি। আবার জমা দেওয়ার আগে তালিকা দেখুন।')}</p>}
    <Button type="submit" disabled={busy}>{w('Save reference','তথ্য সংরক্ষণ করুন')}</Button>
  </form>
}
export function MobileReferenceBook(){const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null);return owner?<Book key={owner}/>:<Gate/>}
function Book(){
  const w=useReferenceWords(),{navigate,goBack}=useNavigationStore(),buyer=useAuthStore(s=>s.user?.userType==='buyer')
  const [refresh,setRefresh]=useState(0),[rows,setRows]=useState<Row[]|null>(null),[manual,setManual]=useState<Manual|null>(null)
  const [error,setError]=useState(false),[expired,setExpired]=useState(false),[remove,setRemove]=useState<string|null>(null),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false)
  const [adding,setAdding]=useState(false)
  useEffect(()=>{
    const ctl=new AbortController(),opts:RequestInit={signal:ctl.signal,credentials:'include',cache:'no-store'}
    setRows(null);setError(false);setManual(null)
    fetch(path,opts).then(async r=>{if(r.status===401){if(!ctl.signal.aborted)setExpired(true);return}
      const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data))throw Error()
      if(!ctl.signal.aborted)setRows(j.data)
    }).catch(()=>{if(!ctl.signal.aborted)setError(true)})
    if(buyer)fetch('/api/orders/payment-options',opts).then(async r=>{const j=await r.json(),m=j.data?.manual
      if(r.ok&&j.success&&typeof m?.bKash==='boolean'&&typeof m?.Nagad==='boolean'&&!ctl.signal.aborted)setManual(m)
    }).catch(()=>{})
    return()=>ctl.abort()
  },[refresh,buyer])
  async function confirm(){
    if(!remove||busy)return
    setBusy(true);setUncertain(false)
    try{const r=await fetch('/api/payment-methods/'+encodeURIComponent(remove),{method:'DELETE'});if(!r.ok||!(await r.json()).success)throw Error()}
    catch{setUncertain(true)}finally{setBusy(false);setRemove(null);setRefresh(n=>n+1)}
  }
  if(expired)return <Gate/>
  return <main className="mx-auto grid min-w-0 max-w-2xl gap-4 px-4 py-6 pb-28"><div><Button onClick={goBack} variant="ghost">{w('Back','ফিরে যান')}</Button></div>
    <h1 className="text-xl font-semibold">{w('Saved mobile references','সংরক্ষিত মোবাইল হিসাবের তথ্য')}</h1><MobileNotice/>
    {buyer&&<section className="space-y-2 rounded-xl border p-4"><h2 className="font-semibold">{w('Manual receiving instructions','ম্যানুয়াল পেমেন্টের নির্দেশনা')}</h2>
      {manual?(['bKash','Nagad'] as const).map(k=><p key={k}>{k}: {manual[k]?w('Receiving instructions configured','পেমেন্ট গ্রহণের নির্দেশনা রয়েছে'):w('Not configured','কনফিগার করা নেই')}</p>):<p>{w('Availability not confirmed. Check your order.','প্রাপ্যতা নিশ্চিত নয়। আপনার অর্ডার দেখুন।')}</p>}
      <Button variant="outline" onClick={()=>navigate('orders')}>{w('Open my orders','আমার অর্ডার খুলুন')}</Button></section>}
    <div><Button variant="outline" onClick={()=>setAdding(v=>!v)}>{adding?w('Close form','ফর্ম বন্ধ করুন'):w('Add mobile reference','মোবাইল হিসাবের তথ্য যোগ করুন')}</Button></div>
    {adding&&<MobileReferenceForm onSaved={()=>{setAdding(false);setRefresh(n=>n+1)}}/>}
    {uncertain&&<p role="alert">{w('Removal was not confirmed. Check the refreshed list.','মুছে ফেলা নিশ্চিত হয়নি। হালনাগাদ তালিকা দেখুন।')}</p>}
    {error?<div role="alert">{w('Could not load mobile references.','মোবাইল হিসাবের তথ্য লোড করা যায়নি।')} <Button variant="outline" onClick={()=>setRefresh(n=>n+1)}>{w('Retry','আবার চেষ্টা করুন')}</Button></div>
      :rows===null?<p role="status">{w('Loading records…','তথ্য লোড হচ্ছে…')}</p>:rows.length===0?<p role="status">{w('No mobile references saved.','কোনো মোবাইল হিসাবের তথ্য সংরক্ষিত নেই।')}</p>
      :<ul className="grid gap-3 sm:grid-cols-2">{rows.map(r=><li key={r.id} className="min-w-0 space-y-2 rounded-xl border p-4 [overflow-wrap:anywhere]">
        <h2 className="font-semibold">{r.provider}</h2><p>{r.accountNumber||w('Suffix unavailable','নম্বরের শেষাংশ নেই')}</p>
        <p>{r.accountType||w('Account type not recorded','হিসাবের ধরন নথিভুক্ত নেই')}</p>
        {r.isDefault&&<p>{w('Preferred saved reference','পছন্দের সংরক্ষিত তথ্য')}</p>}
        {remove===r.id?<div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={confirm}>{w('Confirm removal','মুছে ফেলা নিশ্চিত করুন')}</Button><Button disabled={busy} variant="outline" onClick={()=>setRemove(null)}>{w('Cancel','বাতিল')}</Button></div>:<Button disabled={busy} variant="ghost" onClick={()=>setRemove(r.id)}>{w('Remove','মুছুন')}</Button>}
      </li>)}</ul>}
  </main>
}
