'use client'
import {useState} from 'react'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
type Props={owner:string;token:string|null;itemId:string;categoryId:string;active:boolean;enabled:boolean;revision:number;refresh:()=>void}
export function CategoryNoticeChoice({owner,token,itemId,categoryId,active,enabled,revision,refresh}:Props){
 const bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en,storage='zylod:category-choice:'+JSON.stringify([owner,itemId])
 const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[receipt,setReceipt]=useState<{value:boolean;newRevision:number}|null>(null)
 const [held,setHeld]=useState(()=>{try{return sessionStorage.getItem(storage)||''}catch{return ''}}),[missing,setMissing]=useState(false)
 const base='/api/buyer/saved-register/category-notifications'
 const clear=()=>{try{sessionStorage.removeItem(storage)}catch{/* Receipt already visible. */}setHeld('')}
 async function file(recover:boolean){
  if(busy||(!recover&&(!review||held||receipt))||(recover&&!held))return
  setMessage('');setBusy(true);setMissing(false)
  try{
   const key=recover?held:crypto.randomUUID();if(!recover){try{sessionStorage.setItem(storage,key);if(sessionStorage.getItem(storage)!==key)throw Error()}catch{setMessage(t('Could not keep the recovery key. Nothing was sent.','পুনরুদ্ধার কী রাখা যায়নি। কিছু পাঠানো হয়নি।'));return}setHeld(key)}
   const r=await fetch(base+(recover?'?'+new URLSearchParams({itemId}):''),{credentials:'include',method:recover?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Idempotency-Key':key,...(!recover?{'Content-Type':'application/json'}:{})},...(!recover?{body:JSON.stringify({ownerId:owner,itemId,categoryId,expectedEnabled:enabled,revision,value:!enabled})}:{})}),j=await r.json()
   if(recover&&r.status===404){setMissing(true);setMessage(t('No original preference receipt found. Nothing was sent again.','মূল রসিদ মেলেনি। কিছু আবার পাঠানো হয়নি।'));return}
   if(!recover&&(r.status===409||r.status===404)){clear();setReview(false);setMessage(t('This follow changed. Review the current record.','অনুসরণের অবস্থা বদলেছে। বর্তমান রেকর্ড দেখুন।'));return}
   if(!r.ok||j.data?.ownerId!==owner||j.data?.itemId!==itemId||j.data?.categoryId!==categoryId||j.data?.source!=='buyer_category_notice_choice'||!Number.isInteger(j.data.newRevision)||typeof j.data.value!=='boolean'||j.data.notificationSent!==false||j.data.providerEnrolled!==false)throw Error()
   setReceipt(j.data);setReview(false);clear()
  }catch{setMessage(t('The result is unconfirmed. Check the original receipt.','ফল নিশ্চিত নয়। মূল রসিদ দেখুন।'))}finally{setBusy(false)}
 }
 const val=(v:boolean)=>v?t('On','চালু'):t('Off','বন্ধ')
 return <section className="rounded border p-3 space-y-2" data-category-notice-choice><h3 className="font-semibold">{t('New listing preference','নতুন পণ্যের পছন্দ')}</h3><p>{t('Preference only. This does not send a notification or enroll a device.','শুধু পছন্দের রেকর্ড। কোনো নোটিফিকেশন পাঠানো বা ডিভাইস নিবন্ধন হয় না।')}</p>
 {receipt?<><p data-category-choice-receipt>{t('Recorded choice: ','রেকর্ড করা পছন্দ: ')}{val(receipt.value)}</p><Button variant="outline" onClick={refresh}>{t('Read current setting','বর্তমান পছন্দ দেখুন')}</Button></>:<p>{t('Current: ','বর্তমান: ')}{val(enabled)}</p>}
 {!receipt&&!held&&(!review?<Button variant="outline" data-review-category-choice disabled={busy||(!active&&!enabled)} onClick={()=>setReview(true)}>{t('Review change','পরিবর্তন পর্যালোচনা')}</Button>:<><p>{val(enabled)} → {val(!enabled)}</p><Button data-file-category-choice disabled={busy} onClick={()=>void file(false)}>{t('Confirm choice','পছন্দ নিশ্চিত করুন')}</Button><Button variant="outline" disabled={busy} onClick={()=>setReview(false)}>{t('Cancel','বাতিল')}</Button></>)}
 {held&&<Button disabled={busy} data-recover-category-choice onClick={()=>void file(true)}>{t('Check original choice','মূল পছন্দের রসিদ দেখুন')}</Button>}
 {missing&&<Button disabled={busy} variant="outline" onClick={()=>{clear();refresh()}}>{t('Review again','আবার পর্যালোচনা করুন')}</Button>}
 {message&&<p role="alert">{message}</p>}</section>
}
