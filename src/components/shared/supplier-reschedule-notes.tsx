'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
type Row={requestId:string;filedAt:string;requestedCalendarDate:string;window:string;instructions:string|null;source:'buyer_preference_at_filing';appointmentBooked:false}
export function SupplierRescheduleNotes({order,token}:{order:string;token?:string|null}){
 const {language}=useWebLocale(),w=(e:string,b:string)=>language==='bn'?b:e
 const [items,setItems]=useState<Row[]>([]),[cursor,setCursor]=useState<string|null>(null),[bad,setBad]=useState(false),[loading,setLoading]=useState(false),seq=useRef(0)
 const load=useCallback(async(c:string|null)=>{const n=++seq.current;setBad(false);setLoading(true)
  try{const url='/api/orders/'+encodeURIComponent(order)+'/reschedule/supplier-notices'+(c?'?'+new URLSearchParams({cursor:c}):''),r=await fetch(url,{credentials:'include',cache:'no-store',headers:token?{Authorization:'Bearer '+token}:{}}),j=await r.json().catch(()=>null)
   if(n!==seq.current)return;if(!r.ok||j?.data?.orderId!==order||!Array.isArray(j.data.items))throw Error()
   setItems(xs=>c?[...new Map([...xs,...j.data.items as Row[]].map(x=>[x.requestId,x])).values()]:j.data.items);setCursor(j.data.nextCursor)
  }catch{if(n===seq.current)setBad(true)}finally{if(n===seq.current)setLoading(false)}},[order,token])
 useEffect(()=>{setItems([]);setCursor(null);void load(null);return()=>{seq.current++}},[load])
 return <section className="space-y-2 rounded-xl border bg-card p-4"><h2 className="font-semibold">{w('Buyer delivery preferences','ক্রেতার ডেলিভারি পছন্দ')}</h2>
  {bad?<p role="alert">{w('Could not read the delivery preferences addressed to this supplier.','এই সরবরাহকারীকে পাঠানো পছন্দ পড়া যায়নি।')} <Button variant="outline" className="min-h-11" onClick={()=>void load(items.length?cursor:null)}>{w('Retry','আবার চেষ্টা করুন')}</Button></p>:!items.length&&!loading?<p className="text-sm">{w('No recorded preference filings addressed to you here.','এখানে আপনাকে পাঠানো কোনো পছন্দের নথি নেই।')}</p>:null}
  <ul className="space-y-2">{items.map(x=><li className="min-w-0 border-t pt-2" key={x.requestId}><p className="font-medium">{x.requestedCalendarDate} · {x.window==='morning'?w('Morning','সকাল'):w('Afternoon','বিকেল')}</p><p className="text-xs">{w('Buyer request as originally filed; not a booked appointment.','ক্রেতার মূল অনুরোধ; এটি বুক করা সময় নয়।')}</p>{x.instructions&&<p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{x.instructions}</p>}</li>)}</ul>
  {loading&&<p role="status">{w('Loading preferences…','পছন্দ লোড হচ্ছে…')}</p>}{cursor&&!bad&&<Button disabled={loading} variant="outline" onClick={()=>void load(cursor)}>{w('Earlier preferences','আগের পছন্দ')}</Button>}</section>
}
