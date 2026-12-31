'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowLeft,MessageSquare,RefreshCw,Send} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {DriverAssignmentBook} from '@/components/shared/driver-assignment-book'
import {useWebLocale} from '@/lib/web-locale'
type Msg={id:string;conversationId:string;orderId:string;subOrderId:string;assignmentId:string;senderRole:'buyer'|'driver';text:string;sentAt:string;acknowledgement:'recorded';readAt:null}
type Thread={orderId:string;subOrderId:string;assignmentId:string|null;conversationId:string|null;viewerRole:'buyer'|'driver';capabilities:{canSend:boolean;reason:string};messages:Msg[];nextCursor:string|null}
type Archive={conversationId:string;assignmentId:string;startedAt:string}
type Pending={key:string;assignmentId:string}
class ResponseProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
async function call<T>(url:string,init?:RequestInit):Promise<T>{const r=await fetch(url,{credentials:'include',cache:'no-store',...init}),j=await r.json().catch(()=>null);if(!r.ok||!j?.data)throw new ResponseProblem(r.status,j?.code??'READ_FAILED');return j.data}
function useWords(){const {language}=useWebLocale();return {language,w:(en:string,bn:string)=>language==='bn'?bn:en}}
function formatTime(raw:string,l:string){const d=new Date(raw);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(l==='bn'?'bn-BD':'en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka'}).format(d):''}
function belongs(m:Msg,order:string,sub:string,assignment:string){return m?.orderId===order&&m?.subOrderId===sub&&m?.assignmentId===assignment&&m.acknowledgement==='recorded'&&typeof m.id==='string'&&typeof m.text==='string'&&!!m.conversationId}
export function DeliveryChatPage(){
 const {pageParams,navigate,goBack}=useNavigationStore(),actor=useAuthStore(s=>s.user?.id),role=useAuthStore(s=>s.user?.userType),token=useAuthStore(s=>s.token),{w,language}=useWords()
 const order=pageParams?.orderId??'',sub=pageParams?.subOrderId??'',initial=pageParams?.assignmentId??''
 return <main lang={language} className="mx-auto w-full max-w-2xl space-y-4 px-3 py-5 pb-24 sm:px-6 md:pb-10">
  <Button type="button" variant="ghost" onClick={goBack} className="min-h-11"><ArrowLeft aria-hidden="true"/>{w('Back','ফিরে যান')}</Button>
  <header className="space-y-1 border-b pb-4"><p className="flex items-center gap-2 text-sm text-muted-foreground"><MessageSquare aria-hidden="true" size={17}/>{w('Shipment messages','চালানের বার্তা')}</p><h1 className="text-2xl font-semibold">{w('Delivery chat','ডেলিভারি চ্যাট')}</h1><p className="text-sm">{w('Only the buyer and the assigned driver can use this conversation.','শুধু ক্রেতা ও এই চালানের দায়িত্বপ্রাপ্ত চালক এই কথোপকথন ব্যবহার করতে পারেন।')}</p></header>
  {(!order||!sub)&&role==='driver'?<DriverAssignmentBook key={actor}/>:!order||!sub?<section className="space-y-3 rounded-xl border p-4"><h2>{w('Choose a shipment first','আগে একটি চালান বেছে নিন')}</h2><p>{w('Open an order and select its shipment in tracking.','অর্ডারের ট্র্যাকিং থেকে নির্দিষ্ট চালান বেছে নিন।')}</p><Button onClick={()=>navigate(order?'shipping-tracker':'orders',order?{orderId:order}:{})}>{w('View orders and shipments','অর্ডার ও চালান দেখুন')}</Button></section>
  :<Scoped key={JSON.stringify([actor??'',token??'',order,sub,initial])} order={order} sub={sub} initial={initial} expected={actor}/>}
 </main>
}
function Scoped({order,sub,initial,expected}:{order:string;sub:string;initial:string;expected?:string}){
 const {w}=useWords(),{navigate}=useNavigationStore(),[owner,setOwner]=useState(''),[status,setStatus]=useState(0),[retry,setRetry]=useState(0)
 useEffect(()=>{let alive=true;call<{id:string}>('/api/profile/me').then(x=>{if(!alive)return;if(!x.id||expected&&expected!==x.id){setStatus(403);return}setOwner(x.id)}).catch(e=>{if(alive)setStatus(e instanceof ResponseProblem?e.status:503)});return()=>{alive=false}},[expected,retry])
 if(!owner)return <section aria-live="polite" className="space-y-3 rounded-xl border p-4"><p>{status===401?w('Sign in to open your shipment conversation.','চালানের কথোপকথন দেখতে সাইন ইন করুন।'):status===403?w('The current session does not match this account.','বর্তমান সেশন এই হিসাবের সঙ্গে মিলছে না।'):status?w('Could not check the signed-in account.','সাইন ইন করা হিসাব যাচাই করা যায়নি।'):w('Checking account…','হিসাব যাচাই হচ্ছে…')}</p>{status===401?<Button onClick={()=>navigate('login')}>{w('Sign in','সাইন ইন')}</Button>:status>0&&<Button onClick={()=>{setStatus(0);setRetry(v=>v+1)}}>{w('Retry','আবার চেষ্টা করুন')}</Button>}</section>
 return <Conversation key={owner} {...{owner,order,sub,initial}}/>
}
function Conversation({owner,order,sub,initial}:{owner:string;order:string;sub:string;initial:string}){
 const {w,language}=useWords()
 const base='/api/delivery/orders/'+encodeURIComponent(order)+'/messages',prefix='zylod.shipment-message.v1:'+JSON.stringify([owner,order,sub])
 const [assignment,select]=useState(initial),[thread,setThread]=useState<Thread|null>(null),[archive,setArchive]=useState<Archive[]>([]),[historyCursor,setHistoryCursor]=useState<string|null>(null)
 const [draft,setDraft]=useState(''),[pending,setPending]=useState<Pending|null>(null),[status,setStatus]=useState(''),[error,setError]=useState(0),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[notFound,setNotFound]=useState(false),[unresolved,setUnresolved]=useState<Pending[]>([])
 const alive=useRef(true),locked=useRef(false),seq=useRef(0),lastAssignment=useRef<string|null>(null)
 const query=useCallback((args:Record<string,string>={})=>base+'?'+new URLSearchParams({subOrderId:sub,...args}),[base,sub])
 useEffect(()=>{alive.current=true;try{const raw=localStorage.getItem(prefix),p=raw&&JSON.parse(raw);const older=JSON.parse(localStorage.getItem(prefix+'.earlier')??'[]');if(Array.isArray(older))setUnresolved(older.filter(v=>typeof v?.assignmentId==='string'&&typeof v?.key==='string'&&/^[\w-]{16,100}$/.test(v.key)));if(p&&typeof p.key==='string'&&typeof p.assignmentId==='string'&&/^[\w-]{16,100}$/.test(p.key))setPending(p)}catch{}return()=>{alive.current=false;seq.current++}},[prefix])
 const refresh=useCallback(async(selected=assignment)=>{
  const n=++seq.current;setLoading(true);setError(0)
  try{const t=await call<Thread>(query(selected?{assignmentId:selected}:{}))
   if(!alive.current||n!==seq.current)return
   if(t.orderId!==order||t.subOrderId!==sub||!Array.isArray(t.messages)||!t.capabilities||!['buyer','driver'].includes(t.viewerRole))throw Error()
   if(lastAssignment.current&&lastAssignment.current!==t.assignmentId){setDraft('');setStatus(s=>s==='recovered'?s:'assignment_changed')}
   lastAssignment.current=t.assignmentId;setThread(t)
   const h=await call<{items:Archive[];nextCursor:string|null}>(query({view:'history'}));if(alive.current&&n===seq.current){setArchive(h.items);setHistoryCursor(h.nextCursor)}
  }catch(e){if(alive.current&&n===seq.current){setError(e instanceof ResponseProblem?e.status:503);setThread(null)}}
  finally{if(alive.current&&n===seq.current)setLoading(false)}
 },[assignment,order,query,sub])
 useEffect(()=>{void refresh()},[refresh])
 const run=async(task:()=>Promise<void>)=>{if(locked.current)return;locked.current=true;setBusy(true);try{await task()}finally{locked.current=false;if(alive.current)setBusy(false)}}
 function retain(p:Pending){try{localStorage.setItem(prefix,JSON.stringify(p));if(localStorage.getItem(prefix)!==JSON.stringify(p))throw Error();setPending(p);return true}catch{setStatus('storage');return false}}
 function clear(){try{localStorage.removeItem(prefix)}catch{}setPending(null);setNotFound(false)}
 const recover=(previous?:Pending)=>run(async()=>{const original=previous??pending;if(!original)return;setStatus('');setNotFound(false);try{
  const m=await call<Msg>(query({assignmentId:original.assignmentId}),{headers:{'Idempotency-Key':original.key}});if(!alive.current)return
  if(!belongs(m,order,sub,original.assignmentId))throw Error()
  if(previous){const list=unresolved.filter(x=>x.key!==previous.key);localStorage.setItem(prefix+'.earlier',JSON.stringify(list));setUnresolved(list)}else clear();setDraft('');setStatus('recovered');if(assignment!==m.assignmentId)select(m.assignmentId);else await refresh()
 }catch(e){if(!alive.current)return;const absent=e instanceof ResponseProblem&&e.code==='DELIVERY_MESSAGE_NOT_FOUND';if(!previous)setNotFound(absent);setStatus(absent?(previous?'earlier_absent':'absent'):'unknown')}})
 function keepEarlier(){if(!pending||!notFound||!thread?.capabilities.canSend||thread.assignmentId===pending.assignmentId)return
  const list=[...unresolved.filter(x=>x.key!==pending.key),pending];try{localStorage.setItem(prefix+'.earlier',JSON.stringify(list));localStorage.removeItem(prefix);setUnresolved(list);setPending(null);setNotFound(false);setDraft('');setStatus('assignment_changed')}catch{setStatus('storage')}}
 const send=()=>run(async()=>{const text=draft.trim(),a=thread?.assignmentId;if(!thread?.capabilities.canSend||!a||!text||text.length>1600||pending&&(!notFound||pending.assignmentId!==a))return
  const p=pending??{key:crypto.randomUUID(),assignmentId:a};if(!retain(p))return;setStatus('');setNotFound(false)
  try{const m=await call<Msg>(base,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':p.key},body:JSON.stringify({subOrderId:sub,expectedAssignmentId:a,text})});if(!alive.current)return
   if(!belongs(m,order,sub,a)||m.text!==text||m.senderRole!==thread.viewerRole)throw Error()
   clear();setDraft('');setStatus('sent');await refresh()
  }catch(e){if(!alive.current)return;setStatus(e instanceof ResponseProblem&&e.code==='DELIVERY_ASSIGNMENT_CHANGED'?'stale':'unknown');await refresh()}})
 const more=(mode:'history'|'messages')=>run(async()=>{const cursor=mode==='history'?historyCursor:thread?.nextCursor;if(!cursor)return
  const n=seq.current;try{if(mode==='history'){const h=await call<{items:Archive[];nextCursor:string|null}>(query({view:'history',cursor}));if(!alive.current||n!==seq.current)return;setArchive(xs=>[...new Map([...xs,...h.items].map(x=>[x.conversationId,x])).values()]);setHistoryCursor(h.nextCursor)}
   else{const t=await call<Thread>(query({assignmentId:thread!.assignmentId!,cursor}));if(!alive.current||n!==seq.current||t.conversationId!==thread?.conversationId)return;setThread({...t,messages:[...new Map([...thread.messages,...t.messages].map(x=>[x.id,x])).values()]})}}
  catch{if(alive.current&&n===seq.current)setStatus('page_error')}})
 const message:Record<string,string>={earlier_absent:w('No recorded message was found for that earlier assignment. No message was sent.','আগের দায়িত্বে ওই বার্তা নথিভুক্ত নেই। কিছু পাঠানো হয়নি।'),sent:w('Message recorded. Read status is unknown.','বার্তা নথিভুক্ত হয়েছে। পড়া হয়েছে কি না জানা নেই।'),recovered:w('Original recorded message found. It was not sent again.','আগের নথিভুক্ত বার্তাটি পাওয়া গেছে। আবার পাঠানো হয়নি।'),absent:w('No original message found yet. Check again or explicitly retry the same message to the same driver.','মূল বার্তাটি এখনো পাওয়া যায়নি। আবার যাচাই করুন বা একই চালককে একই বার্তা পুনরায় পাঠান।'),unknown:w('Send not confirmed. Check the original before sending again.','পাঠানো নিশ্চিত নয়। আবার পাঠানোর আগে মূল বার্তাটি যাচাই করুন।'),stale:w('Assignment changed. This message was not confirmed for the new driver.','চালকের দায়িত্ব বদলেছে। নতুন চালকের জন্য এই বার্তা নিশ্চিত হয়নি।'),assignment_changed:w('The assignment changed. No draft was forwarded.','চালকের দায়িত্ব বদলেছে। খসড়া পাঠানো হয়নি।'),page_error:w('Could not load the next page. Your existing messages are still here.','পরের পৃষ্ঠা খোলা যায়নি। আগের বার্তাগুলো রয়েছে।'),storage:w('Cannot save a recovery reference on this device; nothing was sent.','ডিভাইসে পুনরুদ্ধার তথ্য রাখা যায়নি; কিছু পাঠানো হয়নি।')}
 return <div className="min-w-0 space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><p className="min-w-0 break-all text-sm">{w('Shipment','চালান')}: {sub}</p><Button variant="outline" disabled={busy||loading} onClick={()=>void refresh()} className="min-h-11"><RefreshCw size={16}/>{w('Refresh','হালনাগাদ করুন')}</Button></div>
  {archive.length>0&&<label className="block text-sm font-semibold">{w('Conversation','কথোপকথন')}<select value={assignment} disabled={busy||loading} className="mt-1 block min-h-11 w-full min-w-0 rounded-md border bg-background px-3" onChange={e=>{setThread(null);setDraft('');setStatus('');select(e.target.value)}}><option value="">{w('Current assignment','বর্তমান দায়িত্ব')}</option>{archive.map(a=><option key={a.conversationId} value={a.assignmentId}>{formatTime(a.startedAt,language)} · {a.assignmentId}</option>)}</select></label>}
  {historyCursor&&<Button variant="outline" disabled={busy||loading} onClick={()=>void more('history')}>{w('Older conversations','আগের কথোপকথন')}</Button>}
  {loading?<p role="status">{w('Loading shipment messages…','চালানের বার্তা লোড হচ্ছে…')}</p>:error?<p role="alert">{[403,404].includes(error)?w('This conversation is not available to this account.','এই হিসাব থেকে কথোপকথনটি দেখা যাচ্ছে না।'):error===401?w('Your session ended. Sign in again.','সেশনের মেয়াদ শেষ। আবার সাইন ইন করুন।'):w('Messages could not be loaded. Use Refresh to retry.','বার্তা লোড করা যায়নি। হালনাগাদ করে আবার চেষ্টা করুন।')}</p>:thread&&<section aria-label={w('Message history','বার্তার ইতিহাস')} className="space-y-3 rounded-xl border p-3 sm:p-5">
   {thread.nextCursor&&<Button variant="outline" disabled={busy} onClick={()=>void more('messages')}>{w('Older messages','পুরোনো বার্তা')}</Button>}
   {!thread.messages.length?<p>{w('No messages in this assignment.','এই দায়িত্বে কোনো বার্তা নেই।')}</p>:<ol className="space-y-3">{[...thread.messages].reverse().map(m=><li key={m.id} className={'w-fit max-w-[92%] rounded-xl px-3 py-2 '+(m.senderRole===thread.viewerRole?'ml-auto bg-muted':'border')}><strong className="text-xs">{m.senderRole==='driver'?w('Assigned driver','দায়িত্বপ্রাপ্ত চালক'):w('Buyer','ক্রেতা')}</strong><p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{m.text}</p><time className="text-xs text-muted-foreground" dateTime={m.sentAt}>{formatTime(m.sentAt,language)} · {w('Dhaka','ঢাকা')}</time></li>)}</ol>}
   {!thread.capabilities.canSend&&<p className="border-t pt-3 text-sm">{thread.capabilities.reason==='no_current_assignment'||thread.capabilities.reason==='assignment_ambiguous'?w('No single active driver is assigned. Sending is unavailable.','একজন সক্রিয় চালক নির্ধারিত নেই। বার্তা পাঠানো যাবে না।'):w('This assignment is closed. Its messages are read-only.','এই দায়িত্ব শেষ। বার্তাগুলো শুধু পড়া যাবে।')}</p>}
  </section>}
  <div role="status" aria-live="polite">{message[status]}</div>
  {pending&&<section className="space-y-2 rounded-lg border p-3"><p>{w('An earlier send needs checking.','আগের বার্তা পাঠানো হয়েছিল কি না যাচাই করুন।')}</p><Button variant="outline" disabled={busy} onClick={()=>void recover()}>{w('Check original message','মূল বার্তা যাচাই করুন')}</Button>{notFound&&thread?.capabilities.canSend&&pending.assignmentId!==thread.assignmentId&&<Button disabled={busy} onClick={keepEarlier}>{w('Keep old reference and start a new draft','আগের তথ্য রেখে নতুন খসড়া খুলুন')}</Button>}</section>}
  {unresolved.length>0&&<details className="rounded-lg border p-3"><summary>{w('Earlier unresolved sends','আগের অনিশ্চিত বার্তা')}</summary><ul>{unresolved.map(x=><li key={x.key} className="mt-2"><Button className="max-w-full whitespace-normal break-all" disabled={busy} variant="outline" onClick={()=>void recover(x)}>{w('Check original for assignment','দায়িত্বের মূল বার্তা যাচাই')}: {x.assignmentId}</Button></li>)}</ul></details>}
  {thread?.capabilities.canSend&&!loading&&<form onSubmit={e=>{e.preventDefault();void send()}} className="space-y-2"><label className="block font-semibold" htmlFor="shipment-draft">{w('Message','বার্তা')}</label><textarea id="shipment-draft" value={draft} disabled={busy||!!pending&&!notFound} maxLength={1600} onChange={e=>setDraft(e.target.value)} rows={3} className="w-full rounded-lg border bg-background p-3"/><Button className="min-h-11" disabled={!draft.trim()||busy||!!pending&&(!notFound||pending.assignmentId!==thread.assignmentId)} type="submit"><Send size={16}/>{pending?w('Retry original message','একই বার্তা আবার পাঠান'):w('Send message','বার্তা পাঠান')}</Button></form>}
  <p className="text-xs text-muted-foreground">{w('Text only. Refresh for replies. No read receipts or attachments.','শুধু লিখিত বার্তা। উত্তর দেখতে হালনাগাদ করুন। পড়ার রসিদ বা সংযুক্তি নেই।')}</p>
 </div>
}
export default DeliveryChatPage
