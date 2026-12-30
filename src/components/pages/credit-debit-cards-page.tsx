'use client'

import {useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {AccountGate} from '@/components/shared/account-gate'
import {CardReferenceAvailability,useReferenceWords} from '@/components/shared/card-reference-availability'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
type Reference={id:string;last4:string|null;cardType:string;brand:string|null}
function readRow(x:unknown):Reference[]{
  if(!x||typeof x!=='object')return []
  const r=x as Record<string,unknown>;if(typeof r.id!=='string'||!r.id)return []
  // Older responses supplied placeholder network, holder and expiry. They are not evidence.
  const supported=r.verification==='not_recorded'&&r.usableForCheckout===false
  return [{id:r.id,last4:typeof r.last4==='string'&&/^\d{4}$/.test(r.last4)?r.last4:null,
    brand:supported&&typeof r.brand==='string'&&r.brand.trim()?r.brand:null,
    cardType:supported&&['Credit Card','Debit Card'].includes(String(r.cardType))?String(r.cardType):'Card'}]
}
export function CreditDebitCardsPage(){
  const {isAuthenticated,user,token}=useAuthStore(),{goBack}=useNavigationStore(),w=useReferenceWords()
  const [window,setWindow]=useState<{owner:string;rows:Reference[]}|null>(null),[retry,refresh]=useState(0),[failed,setFailed]=useState(false),[expired,setExpired]=useState(false)
  const [confirm,setConfirm]=useState<string|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState<'removed'|'recheck'|null>(null)
  const owner=isAuthenticated?user?.id??'':'',current=useRef(owner);current.current=owner
  useEffect(()=>{setConfirm(null);setBusy(false);setNotice(null)},[owner])
  useEffect(()=>{
    setWindow(null);setFailed(false);setExpired(false);if(!owner)return
    const ctrl=new AbortController()
    fetch('/api/cards',{signal:ctrl.signal,credentials:'include',cache:'no-store',headers:token?{Authorization:'Bearer '+token}:{}})
      .then(async r=>{if(ctrl.signal.aborted)return
        if(r.status===401||r.status===403){setExpired(true);return}
        const json=await r.json();if(ctrl.signal.aborted)return
        if(!r.ok||json.success!==true||!Array.isArray(json.data))throw Error()
        setWindow({owner,rows:json.data.flatMap(readRow)})})
      .catch(()=>{if(!ctrl.signal.aborted)setFailed(true)})
    return ()=>ctrl.abort()
  },[owner,token,retry])
  async function remove(id:string){
    if(!owner||busy||confirm!==id)return
    setBusy(true);setNotice(null);const expectedOwner=owner
    try{const r=await fetch('/api/cards/'+encodeURIComponent(id),{method:'DELETE',credentials:'include',headers:token?{Authorization:'Bearer '+token}:{}})
      const json=await r.json();if(current.current!==expectedOwner)return
      if(r.status===401||r.status===403){setExpired(true);return}
      setNotice(r.ok&&json.success===true?'removed':'recheck')
    }catch{if(current.current===expectedOwner)setNotice('recheck')}
    finally{if(current.current===expectedOwner){setBusy(false);setConfirm(null);refresh(v=>v+1)}}
  }
  if(!owner||expired)return <AccountGate title={w('Sign in to view saved card references','সংরক্ষিত কার্ডের তথ্য দেখতে সাইন ইন করুন')} message={w('Only you can manage your saved reference records.','আপনার সংরক্ষিত তথ্য পরিচালনা করতে নিজের অ্যাকাউন্টে সাইন ইন করুন।')} />
  const rows=window?.owner===owner?window.rows:null
  return <div className="mx-auto max-w-2xl px-4 py-5 space-y-4">
    <Button type="button" variant="ghost" className="min-h-11" onClick={goBack}>{w('Back','ফিরে যান')}</Button>
    <h1 className="text-2xl font-semibold">{w('Saved card references','সংরক্ষিত কার্ডের তথ্য')}</h1>
    <CardReferenceAvailability showArchive={false} />
    {notice&&<p role="status">{notice==='removed'?w('Reference removed. No payment was changed.','সংরক্ষিত তথ্য সরানো হয়েছে। কোনো পেমেন্ট বদলায়নি।'):w('Removal was not confirmed. Check the refreshed list before trying again.','তথ্য সরানো নিশ্চিত হয়নি। আবার চেষ্টা করার আগে হালনাগাদ তালিকা দেখুন।')}</p>}
    {failed?<div role="alert" className="space-y-2"><p>{w('Saved references could not be loaded.','সংরক্ষিত তথ্য লোড করা যায়নি।')}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>refresh(v=>v+1)}>{w('Retry','আবার চেষ্টা করুন')}</Button></div>:
      !rows?<p role="status">{w('Loading saved references…','সংরক্ষিত তথ্য লোড হচ্ছে…')}</p>:!rows.length?<p>{w('No saved card references.','কার্ডের কোনো সংরক্ষিত তথ্য নেই।')}</p>:
      <ul className="space-y-3">{rows.map(r=><li key={r.id} className="rounded-xl border p-4 space-y-2">
        <p className="font-semibold">{r.cardType==='Credit Card'?w('Credit card reference','ক্রেডিট কার্ডের তথ্য'):r.cardType==='Debit Card'?w('Debit card reference','ডেবিট কার্ডের তথ্য'):w('Card reference','কার্ডের তথ্য')}{r.brand?' · '+r.brand:''}{r.last4?' · ••'+r.last4:''}</p>
        <p className="text-sm text-muted-foreground">{w('Verification not recorded · not usable at checkout','যাচাই নথিভুক্ত নেই · চেকআউটে ব্যবহারযোগ্য নয়')}</p>
        {confirm===r.id?<div className="space-y-2"><p>{w('Remove only this saved reference?','শুধু এই সংরক্ষিত তথ্য সরাবেন?')}</p>
          <div className="flex flex-wrap gap-2"><Button type="button" className="min-h-11" disabled={busy} onClick={()=>void remove(r.id)}>{w('Confirm removal','সরানো নিশ্চিত করুন')}</Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={()=>setConfirm(null)}>{w('Keep reference','তথ্য রাখুন')}</Button></div></div>:
          <Button type="button" className="min-h-11" variant="outline" disabled={busy} onClick={()=>{setNotice(null);setConfirm(r.id)}}>{w('Remove reference','সংরক্ষিত তথ্য সরান')}</Button>}
      </li>)}</ul>}
  </div>
}
export default CreditDebitCardsPage
