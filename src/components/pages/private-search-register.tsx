'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {useSearchHistory} from '@/hooks/use-search-history'
import {historySearchContext} from '@/lib/history-search-context'
import {Button} from '@/components/ui/button'
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog'

type R={id:string;query:string;searchType:string;createdAt:string;filters:string|null}
type Selection={kind:'search';scope:'one'|'all';itemId:string|null}
type Preview=Selection&{ownerId:string;recordCount:number;canClear:boolean;reviewKey:string}
type Pending={s:Selection;k:string}
const url=(s:Selection)=>'/api/buyer/history-review?'+new URLSearchParams({kind:'search',scope:s.scope,...(s.itemId?{itemId:s.itemId}:{})})
const choice=(id:string|null):Selection=>({kind:'search',scope:id?'one':'all',itemId:id})
const typeNames:Record<string,string>={text:'লিখিত',voice:'কণ্ঠ',image:'ছবি',qr:'কিউআর',barcode:'বারকোড'}
export function PrivateSearchRegister({voice=false}:{voice?:boolean}){
 const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token)
 return <Register key={JSON.stringify([owner,token,voice])} owner={owner??null} token={token} voice={voice}/>
}
function Register({owner,token,voice}:{owner:string|null;token:string|null;voice:boolean}){
 const {navigate,goBack,pageParams}=useNavigationStore(),bn=useWebLocale().language==='bn',t=(a:string,b:string)=>bn?b:a
 const n=(v:number)=>v.toLocaleString(bn?'bn-BD':'en-BD'),local=useSearchHistory(voice?'voice':'all')
 const [rows,setRows]=useState<R[]>([]),[total,count]=useState<number|null>(null),[next,setNext]=useState<string|null>(null),[state,setState]=useState('loading'),[selected,select]=useState<Selection|null>(null),[preview,setPreview]=useState<Preview|null>(null),[detail,setDetail]=useState<R|null>(null),[pending,pend]=useState<Pending|null>(null),[err,error]=useState(''),[removed,setRemoved]=useState<number|null>(null),[busy,act]=useState(false)
 const guestAtReview=useRef<string|null>(null)
 const listCtl=useRef<AbortController|null>(null),detailCtl=useRef<AbortController|null>(null),alive=useRef(false),lock=useRef(false)
 const heads=useCallback(()=>token?{Authorization:'Bearer '+token}:{} as Record<string,string>,[token])
 const storage='zylod:history-clear:'+JSON.stringify([owner,voice]),base='/api/search/history'
 const load=useCallback(async(after:string|null)=>{
  if(!owner)return
  listCtl.current?.abort();const c=new AbortController();listCtl.current=c;setState('loading')
  try{const q=new URLSearchParams({limit:'15',...(after?{after}:{}),...(voice?{type:'voice'}:{})}),r=await fetch(base+'?'+q,{cache:'no-store',credentials:'include',headers:heads(),signal:c.signal}),j=await r.json()
   if(c.signal.aborted)return;if(!r.ok||j.meta?.ownerId!==owner||!Array.isArray(j.data))throw Error()
   setRows(old=>after?[...old,...(j.data as R[]).filter(n=>!old.some(o=>o.id===n.id))]:j.data);count(j.meta.totalMatching);setNext(j.meta.next);setState('ready')
  }catch{if(!c.signal.aborted)setState('error')}
 },[owner,voice,heads])
 const open=useCallback(async(s:Selection)=>{
  if(lock.current)return
  select(s);setPreview(null);setDetail(null);setRemoved(null);error('');pend(null)
  if(!owner)return
  detailCtl.current?.abort();const c=new AbortController();detailCtl.current=c
  try{const opts={cache:'no-store' as const,credentials:'include' as const,headers:heads(),signal:c.signal},responses=await Promise.all([fetch(url(s),opts),...(s.itemId?[fetch(base+'?'+new URLSearchParams({itemId:s.itemId,...(voice?{type:'voice'}:{})}),opts)]:[])])
   if(c.signal.aborted)return;if(responses.some(r=>!r.ok))throw Error()
   const [p,row]=await Promise.all(responses.map(r=>r.json()));if(c.signal.aborted)return
   if(p.data?.ownerId!==owner||p.data.scope!==s.scope||p.data.itemId!==s.itemId||s.itemId&&(row?.meta?.ownerId!==owner||row.data?.[0]?.id!==s.itemId))throw Error()
   setPreview(p.data);setDetail(row?.data?.[0]??null)
  }catch{if(!c.signal.aborted)error('changed')}
 },[owner,voice,heads])
 useEffect(()=>{alive.current=true;void load(null)
  let restored=false
  if(owner){try{const p=JSON.parse(sessionStorage.getItem(storage)||'null');if(p?.s?.kind==='search'&&(p.s.scope==='one'&&typeof p.s.itemId==='string'||p.s.scope==='all'&&p.s.itemId===null)&&typeof p.k==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(p.k)){select(p.s);pend(p);error('uncertain');restored=true}}catch{/* storage unavailable */}}
  if(!restored&&owner&&pageParams.itemId)void open(choice(pageParams.itemId))
  return()=>{alive.current=false;listCtl.current?.abort();detailCtl.current?.abort()}
 },[owner,load,open,pageParams.itemId,storage])
 const displayed:R[]=owner?rows:local.items.map(x=>({id:x.id,query:x.query,createdAt:new Date(x.searchedAt).toISOString(),searchType:x.searchType,filters:null}))
 const selectedLocal=selected?.itemId?displayed.find(r=>r.id===selected.itemId):null,entry=owner?detail:selectedLocal
 async function submit(recover:boolean){
  if(!selected||lock.current)return
  if(!owner){const current=JSON.stringify(local.items.filter(x=>!selected.itemId||x.id===selected.itemId).map(x=>[x.id,x.searchedAt,x.query,x.searchType]));if(guestAtReview.current!==current){error('changed');return}if(selected.itemId){if(!selectedLocal)return;local.remove(selected.itemId);setRemoved(1)}else{const size=local.items.length;for(const x of local.items)local.remove(x.id);setRemoved(size)}return}
  if(!recover&&!preview?.canClear||recover&&!pending)return
  const p=pending??{s:selected,k:crypto.randomUUID()};lock.current=true;act(true);error('')
  try{if(!recover){sessionStorage.setItem(storage,JSON.stringify(p));pend(p)}
   const r=await fetch(recover?url(p.s):'/api/buyer/history-review',{method:recover?'GET':'POST',cache:'no-store',credentials:'include',headers:{...heads(),'Content-Type':'application/json','Idempotency-Key':p.k},...(!recover?{body:JSON.stringify({...p.s,ownerId:owner,reviewKey:preview!.reviewKey})}:{})}),j=await r.json()
   if(!alive.current)return
   if(!r.ok){if(r.status===409||r.status===404){error(recover&&r.status===404?'missing':'changed');if(!recover){sessionStorage.removeItem(storage);pend(null);setPreview(null)}}else error('uncertain');return}
   if(j.data?.ownerId!==owner||j.data?.kind!=='search'||j.data.scope!==p.s.scope||j.data.itemId!==p.s.itemId||!Number.isInteger(j.data.removedCount))throw Error()
   sessionStorage.removeItem(storage);setRemoved(j.data.removedCount);pend(null);setPreview(null);if(p.s.scope==='all'){setRows([]);count(0);setNext(null)}else{setRows(old=>old.filter(x=>x.id!==p.s.itemId));count(old=>old===null?null:Math.max(0,old-1))}
  }catch{if(alive.current)error('uncertain')}finally{lock.current=false;if(alive.current)act(false)}
 }
 function chooseForReview(s:Selection){if(!owner)guestAtReview.current=JSON.stringify(local.items.filter(x=>!s.itemId||x.id===s.itemId).map(x=>[x.id,x.searchedAt,x.query,x.searchType]));void open(s)}
 function close(){if(busy||pending&&removed===null)return;detailCtl.current?.abort();select(null);error('')}
 function revisit(r:R,onlyText=false){const f=historySearchContext(r.filters);if(f===null&&!onlyText)return;navigate('search-results',{query:r.query,type:r.searchType,...(!onlyText&&f?f:{})})}
 const title=voice?t('Voice search history','কণ্ঠ অনুসন্ধানের ইতিহাস'):t('Search history','অনুসন্ধানের ইতিহাস')
 return <main data-private-search className="mx-auto w-full max-w-3xl space-y-4 p-4 pb-24 md:p-6"><Button variant="ghost" onClick={goBack}>{t('Back','ফিরুন')}</Button><h1 className="text-2xl font-bold">{title}</h1>
 <p>{owner?t('Private to this account. These searches are not public trends.','শুধু এই অ্যাকাউন্টের জন্য। এগুলো প্রকাশ্য জনপ্রিয় অনুসন্ধান নয়।'):t('Saved on this device, not in an account.','এই ডিভাইসে সংরক্ষিত, কোনো অ্যাকাউন্টে নয়।')}</p>
 {owner&&total!==null&&<p data-history-total>{n(total)} {t('recorded searches','সংরক্ষিত অনুসন্ধান')}</p>}
 <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>navigate(voice?'voice-search':'search-home')}>{t('New search','নতুন অনুসন্ধান')}</Button><Button variant="outline" onClick={()=>navigate('popular-searches')}>{t('Browse public catalog','প্রকাশ্য ক্যাটালগ দেখুন')}</Button>{!voice&&displayed.length>0&&<Button data-history-all variant="outline" onClick={()=>chooseForReview(choice(null))}>{t('Review clearing all','সব মুছতে পর্যালোচনা করুন')}</Button>}</div>
 {displayed.map(r=><article key={r.id} data-history-row={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"><div className="min-w-0"><strong className="break-words [overflow-wrap:anywhere]">{r.query}</strong><p className="text-sm">{bn?typeNames[r.searchType]??r.searchType:r.searchType} · {new Date(r.createdAt).toLocaleString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p></div><Button data-open-history variant="outline" onClick={()=>chooseForReview(choice(r.id))}>{t('View','দেখুন')}</Button></article>)}
 {owner&&state==='error'&&<p role="alert">{t('Could not load your history.','আপনার ইতিহাস লোড করা যায়নি।')}</p>}{owner&&state==='loading'&&<p role="status">{t('Loading…','লোড হচ্ছে…')}</p>}{(owner&&state!=='loading'&&(next||state==='error'))&&<Button data-history-more onClick={()=>void load(next)}>{state==='error'?t('Retry','আবার চেষ্টা'):t('Load more','আরও দেখুন')}</Button>}{(!owner||state==='ready')&&!displayed.length&&<p>{t('No recorded searches.','কোনো অনুসন্ধান সংরক্ষিত নেই।')}</p>}
 {selected&&<Dialog open onOpenChange={v=>{if(!v)close()}}><DialogContent data-history-dialog className="max-h-[85dvh] overflow-y-auto"><DialogTitle>{selected.scope==='all'?t('Review clearing all searches','সব অনুসন্ধান মুছতে পর্যালোচনা'):t('Selected search','নির্বাচিত অনুসন্ধান')}</DialogTitle><DialogDescription>{owner?t('Only this account’s search history is affected.','শুধু এই অ্যাকাউন্টের অনুসন্ধান ইতিহাস বদলাবে।'):t('Only this device’s search history is affected.','শুধু এই ডিভাইসের অনুসন্ধান ইতিহাস বদলাবে।')}</DialogDescription>
 {removed!==null?<p role="status" data-history-receipt>{t('Records removed: ','মোছা রেকর্ড: ')}{n(removed)}</p>:<>
 {entry&&<><strong className="break-words [overflow-wrap:anywhere]">{entry.query}</strong><p>{bn?typeNames[entry.searchType]??entry.searchType:entry.searchType}</p>{historySearchContext(entry.filters)===null?<><p>{t('Saved filter settings cannot be reproduced.','সংরক্ষিত ফিল্টার পুনরায় প্রয়োগ করা যাচ্ছে না।')}</p><Button onClick={()=>revisit(entry,true)}>{t('Search with text only','শুধু লেখাটি দিয়ে খুঁজুন')}</Button></>:<Button onClick={()=>revisit(entry)}>{t('Repeat this search','আবার এই অনুসন্ধান করুন')}</Button>}</>}
 {preview&&<p data-history-review-count>{t('Records in this review: ','পর্যালোচনার রেকর্ড: ')}{n(preview.recordCount)}</p>}
 {!pending&&(owner?preview?.canClear:selected.scope==='all'||Boolean(entry))&&<Button data-history-confirm disabled={busy} onClick={()=>void submit(false)}>{t('Confirm removal','মোছা নিশ্চিত করুন')}</Button>}
 {err&&<p role="alert">{err==='changed'?t('This selection has changed or is unavailable. Review again.','নির্বাচনটি বদলেছে বা পাওয়া যাচ্ছে না। আবার পর্যালোচনা করুন।'):err==='missing'?t('No original removal is recorded. Nothing was resubmitted.','মূল রসিদ পাওয়া যায়নি। আবার কিছু জমা দেওয়া হয়নি।'):t('Removal not confirmed. Check the original receipt.','মোছা নিশ্চিত নয়। মূল রসিদ দেখুন।')}</p>}
 {pending&&<Button data-history-recover disabled={busy} onClick={()=>void submit(true)}>{t('Check original removal','মোছার মূল রসিদ দেখুন')}</Button>}
 {err==='missing'&&pending&&<Button variant="outline" disabled={busy} onClick={()=>{sessionStorage.removeItem(storage);pend(null);void open(selected)}}>{t('Review again','আবার পর্যালোচনা করুন')}</Button>}
 {err==='changed'&&!pending&&<Button variant="outline" onClick={()=>chooseForReview(selected)}>{t('Refresh review','পর্যালোচনা পুনরায় দেখুন')}</Button>}
 </>}<Button data-history-close disabled={busy||Boolean(pending)&&removed===null} variant="outline" onClick={close}>{t('Close','বন্ধ করুন')}</Button></DialogContent></Dialog>}</main>
}
