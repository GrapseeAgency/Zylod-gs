'use client'
import {useEffect,useState} from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
type Case={id:string,kind:'own_support_ticket'|'delivered_case_notice',title:string,recordedStatus:string|null,recordedAt:string,openAs:'seller_ticket'|'own_notification'}
export function SellerOrderDisputesPage(){
 const {pageParams}=useNavigationStore(),a=useAuthStore(s=>s.isAuthenticated?s.user:null),token=useAuthStore(s=>s.token)
 return <Cases key={JSON.stringify([a?.id,token,pageParams?.orderId,pageParams?.subOrderId])} owner={a?.userType==='supplier'?a.id:null} token={token??null} oid={pageParams?.orderId??''} sid={pageParams?.subOrderId??''}/>
}
function Cases({owner,token,oid,sid}:{owner:string|null,token:string|null,oid:string,sid:string}){
 const {language}=useWebLocale(),bn=language==='bn',t=(a:string,b:string)=>bn?b:a,{navigate,goBack}=useNavigationStore()
 const [rows,set]=useState<Case[]>([]),[cursor,page]=useState(''),[next,more]=useState<string|null>(null),[count,total]=useState<number|null>(null),[error,fail]=useState(''),[busy,wait]=useState(false),[retry,again]=useState(0)
 useEffect(()=>{if(!owner||!token||!oid||!sid)return;const c=new AbortController();wait(true);fail('');const p=new URLSearchParams({orderId:oid,shipmentId:sid,limit:'15'});if(cursor)p.set('after',cursor);fetch('/api/supplier/fulfillment/cases?'+p,{signal:c.signal,credentials:'include',cache:'no-store',headers:{Authorization:'Bearer '+token}}).then(async r=>{const j=await r.json(),v=j.data;if(c.signal.aborted)return;if(!r.ok||v?.ownerId!==owner||v?.orderId!==oid||v?.shipmentId!==sid)throw Error(j.code||'CASES_UNAVAILABLE');set(old=>cursor?[...new Map([...old,...v.rows].map(x=>[x.id+':'+x.kind,x])).values()]:v.rows);total(v.totalMatching);more(v.next)}).catch(e=>{if(!c.signal.aborted)fail(e.message)}).finally(()=>{if(!c.signal.aborted)wait(false)});return()=>c.abort()},[cursor,oid,owner,retry,sid,token])
 const cls='min-h-11 rounded border px-3 py-2 text-start'
 return <main className="mx-auto max-w-2xl min-w-0 p-4 pb-32 space-y-4 [overflow-wrap:anywhere]"><button className={cls} onClick={goBack}>{t('Back','ফিরে যান')}</button><h1 className="text-xl font-bold">{t('Shipment cases and evidence','চালানের বিরোধ ও প্রমাণ')}</h1><p>{t('Only tickets your shop filed and notices sent to your account are shown. Buyer-private evidence is not shared here.','আপনার দোকানের টিকিট এবং আপনার অ্যাকাউন্টে পাঠানো নোটিশ এখানে দেখা যায়। ক্রেতার ব্যক্তিগত প্রমাণ দেখানো হয় না।')}</p>
 {!owner||!oid||!sid?<button className={cls} onClick={()=>navigate('seller-order-management')}>{t('Choose your shipment','নিজের চালান বাছুন')}</button>:<>{count!==null&&<p data-case-count={count}>{t('Records','রেকর্ড')}: {count.toLocaleString(bn?'bn-BD':'en-BD')}</p>}
 {rows.map(x=><button data-ship-case={x.id} key={x.id+':'+x.kind} className={'block w-full '+cls} onClick={()=>navigate(x.openAs==='seller_ticket'?'seller-ticket-detail':'notification-detail',{id:x.id})}><span className="block text-xs">{x.kind==='own_support_ticket'?t('Your support ticket','নিজের সহায়তা টিকিট'):t('Notice sent to you','আপনাকে পাঠানো নোটিশ')}</span>{x.title} {x.recordedStatus?' · '+x.recordedStatus:''}</button>)}
 {busy&&<p role="status">{t('Loading…','লোড হচ্ছে…')}</p>}{error&&<p role="alert">{t('Could not read shipment records.','চালানের রেকর্ড পড়া যায়নি।')} {error} <button className={cls} onClick={()=>again(n=>n+1)}>{t('Try again','আবার চেষ্টা করুন')}</button></p>}{next&&<button className={cls} disabled={busy} onClick={()=>page(next)}>{t('Load more','আরও দেখুন')}</button>}
 {count!==null&&!error&&<button className={cls} onClick={()=>navigate('seller-create-ticket',{shipmentId:sid})}>{t('File an order support ticket','চালানের সহায়তা টিকিট করুন')}</button>}</>}</main>
}
export default SellerOrderDisputesPage
