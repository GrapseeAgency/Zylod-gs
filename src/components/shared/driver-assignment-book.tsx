'use client'
import {useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
type Assignment={assignmentId:string;assignmentStatus:string;assignedAt:string;completedAt:string|null;orderId:string;orderNumber:string;subOrderId:string;shipmentStatus:string}
export function DriverAssignmentBook(){
 const {language}=useWebLocale(),w=(e:string,b:string)=>language==='bn'?b:e,navigate=useNavigationStore(s=>s.navigate)
 const [view,choose]=useState<'current'|'history'>('current'),[items,setItems]=useState<Assignment[]>([]),[cursor,setCursor]=useState<string|null>(null),[error,setError]=useState(''),[busy,wait]=useState(true),[version,bump]=useState(0),seq=useRef(0)
 async function page(mode:string,c:string|null,n:number){
  wait(true);setError('');try{const q=new URLSearchParams({view:mode,...c&&{cursor:c}}),r=await fetch('/api/delivery/assignments?'+q,{credentials:'include',cache:'no-store'});const j=await r.json().catch(()=>null);if(seq.current!==n)return
   if(!r.ok||j?.data?.view!==mode||!Array.isArray(j.data.items)){setError(r.status===401||r.status===403?'denied':'read');return}
   const rows=j.data.items as Assignment[];setItems(old=>c?[...new Map([...old,...rows].map(x=>[x.assignmentId,x])).values()]:rows);setCursor(j.data.nextCursor)
  }catch{if(seq.current===n)setError('read')}finally{if(seq.current===n)wait(false)}
 }
 useEffect(()=>{const n=++seq.current;setItems([]);setCursor(null);void page(view,null,n);return()=>{seq.current++}},[view,version])
 return <section aria-label={w('My driver assignments','আমার চালকের দায়িত্ব')} className="space-y-4 rounded-xl border p-3 sm:p-5"><h2 className="text-lg font-semibold">{w('My driver assignments','আমার চালকের দায়িত্ব')}</h2><p className="text-sm">{w('Choose a shipment you were assigned. A past assignment opens its own read-only conversation.','আপনাকে দেওয়া চালান বেছে নিন। আগের দায়িত্বের কথোপকথন শুধু পড়া যায়।')}</p><div className="flex flex-wrap gap-2">{(['current','history'] as const).map(v=><Button key={v} className="min-h-11" aria-pressed={view===v} variant={view===v?'default':'outline'} onClick={()=>choose(v)}>{v==='current'?w('Current assignments','বর্তমান দায়িত্ব'):w('Assignment history','দায়িত্বের ইতিহাস')}</Button>)}</div>
  {error&&<p role="alert">{error==='denied'?w('Sign in as the assigned driver.','দায়িত্বপ্রাপ্ত চালক হিসেবে সাইন ইন করুন।'):w('Could not load assignments.','দায়িত্ব লোড করা যায়নি।')} <Button variant="outline" onClick={()=>cursor&&items.length?void page(view,cursor,++seq.current):bump(v=>v+1)}>{w('Retry','আবার চেষ্টা করুন')}</Button></p>}
  {!busy&&!error&&!items.length&&<p>{w('No recorded assignments here.','এখানে কোনো দায়িত্ব নথিভুক্ত নেই।')}</p>}
  <ul className="space-y-3">{items.map(a=><li key={a.assignmentId} className="min-w-0 space-y-1 rounded-lg border p-3"><p className="break-all font-semibold">{a.orderNumber||a.orderId}</p><p className="break-all text-sm">{w('Shipment','চালান')}: {a.subOrderId}</p><time dateTime={a.assignedAt} className="block text-sm">{new Date(a.assignedAt).toLocaleString(language==='bn'?'bn-BD':'en-GB',{timeZone:'Asia/Dhaka'})} · {w('Dhaka','ঢাকা')}</time><Button className="min-h-11" onClick={()=>navigate('delivery-chat',{orderId:a.orderId,subOrderId:a.subOrderId,assignmentId:a.assignmentId})}>{w('Open conversation','কথোপকথন খুলুন')}</Button> <Button variant="outline" className="min-h-11" onClick={()=>navigate('reschedule-delivery',{orderId:a.orderId,subOrderId:a.subOrderId,assignmentId:a.assignmentId})}>{w('Shipment appointments','চালানের নির্ধারিত সময়')}</Button> <Button variant="outline" className="min-h-11" onClick={()=>navigate('delivery-proof',{orderId:a.orderId,subOrderId:a.subOrderId,assignmentId:a.assignmentId})}>{w('Private shipment photos','চালানের ব্যক্তিগত ছবি')}</Button> <Button variant="outline" className="min-h-11" onClick={()=>navigate('missed-delivery',{orderId:a.orderId,subOrderId:a.subOrderId,assignmentId:a.assignmentId})}>{w('Attempt reports','চেষ্টার প্রতিবেদন')}</Button></li>)}</ul>
  {busy&&<p role="status">{w('Loading assignments…','দায়িত্ব লোড হচ্ছে…')}</p>}{cursor&&!error&&<Button disabled={busy} onClick={()=>void page(view,cursor,++seq.current)}>{w('More assignments','আরও দায়িত্ব')}</Button>}</section>
}
