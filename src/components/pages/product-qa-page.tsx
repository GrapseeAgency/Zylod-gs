'use client'

import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowUpRight,MessageSquareText,Search} from 'lucide-react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'

type Status='all'|'answered'|'unanswered'
type Row={id:string;question:string;askedBy:string;askedAt:string;answer:string|null;answeredAt:string|null;answeredByRole:'supplier'|'admin'|null;helpful:number}
type Result={success:true;product:{id:string;name:string};data:Row[];count:number;total:number;matching:number;counts:Record<Status,number>;nextCursor:string|null}
async function read(id:string,status:Status,search:string,cursor:string|null,signal:AbortSignal):Promise<Result>{
 const q=new URLSearchParams({view:'archive',status,limit:'20',search});if(cursor)q.set('cursor',cursor)
 const r=await fetch('/api/products/'+encodeURIComponent(id)+'/qa?'+q,{signal,credentials:'include',cache:'no-store'})
 const result=await r.json().catch(()=>null)
 if(!r.ok || !result?.success || result.product?.id!==id || !Array.isArray(result.data) || !result.counts || !Number.isInteger(result.matching))throw Object.assign(new Error('Question archive unavailable'),{status:r.status||503})
 return result
}

export function ProductQaPage({pageParams}:{pageParams?:Record<string,string>}){
 const params=useNavigationStore(s=>s.pageParams),actor=useAuthStore(s=>s.user?.id)
 const id=(pageParams??params).productId||(pageParams??params).id||''
 return <QuestionArchive key={(actor??'guest')+':'+id} id={id}/>
}
function QuestionArchive({id}:{id:string}){
 const {navigate,goBack}=useNavigationStore(),{language}=useWebLocale(),bn=language==='bn'
 const t=(en:string,bengali:string)=>bn?bengali:en
 const [status,setStatus]=useState<Status>('all'),[search,setSearch]=useState(''),[retry,setRetry]=useState(0)
 const [result,setResult]=useState<Result|null>(null),[rows,setRows]=useState<Row[]>([]),[busy,setBusy]=useState(true),[more,setMore]=useState(false),[err,setErr]=useState(0)
 const controller=useRef<AbortController|null>(null),paging=useRef(false)
 const query=search.trim()
 useEffect(()=>{
  const c=new AbortController();controller.current=c;paging.current=false;setMore(false);setBusy(!!id);setErr(0);setRows([]);setResult(null)
  if(!id)return ()=>c.abort()
  const timer=setTimeout(()=>read(id,status,query,null,c.signal).then(value=>{
    if(!c.signal.aborted){setResult(value);setRows(value.data)}
  }).catch(e=>{if(!c.signal.aborted)setErr(e.status||503)}).finally(()=>{if(!c.signal.aborted)setBusy(false)}),query?160:0)
  return ()=>{clearTimeout(timer);c.abort()}
 },[id,status,query,retry])
 const next=async()=>{
  const c=controller.current,token=result?.nextCursor
  if(!c || c.signal.aborted || !token || paging.current)return
  paging.current=true;setMore(true);setErr(0)
  try{const value=await read(id,status,query,token,c.signal);if(c.signal.aborted)return
   setRows(old=>{const ids=new Set(old.map(r=>r.id));return [...old,...value.data.filter(r=>!ids.has(r.id))]});setResult(value)
  }catch(e){if(!c.signal.aborted){const error=(e as {status?:number}).status??503;setErr(error);if(error===400 || error===404){setResult(null);setRows([])}}}
  finally{if(!c.signal.aborted){paging.current=false;setMore(false)}}
 }
 const number=(n:number)=>n.toLocaleString(bn?'bn-BD':'en-BD')
 const date=(s:string)=>new Date(s).toLocaleDateString(bn?'bn-BD':'en-BD',{day:'numeric',month:'short',year:'numeric'})
 const filters:{id:Status;label:string}[]=[{id:'all',label:t('All','সব')},{id:'answered',label:t('Answered','উত্তর দেওয়া হয়েছে')},{id:'unanswered',label:t('Awaiting an answer','উত্তরের অপেক্ষায়')}]
 return <main lang={bn?'bn':'en'} className="mx-auto max-w-3xl space-y-5 px-4 py-5 pb-20 sm:px-6">
  <button onClick={goBack} className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground"><ArrowLeft size={16}/>{t('Back','ফিরুন')}</button>
  <header className="space-y-2 border-b border-border pb-5">
   <p className="flex items-center gap-2 text-sm font-semibold text-primary"><MessageSquareText size={17}/>{t('Product questions','পণ্য সম্পর্কে প্রশ্ন')}</p>
   <h1 className="break-words text-2xl font-semibold">{result?.product.name || t('Questions and answers','প্রশ্ন ও উত্তর')}</h1>
   {result && <p className="text-sm text-muted-foreground">{bn?`এই পণ্য নিয়ে মোট ${number(result.total)}টি প্রশ্ন`:`${number(result.total)} questions on this product`}</p>}
   {result && <button type="button" onClick={()=>navigate('product-detail',{productId:id,tab:'qa'})} className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary">{t('Open product Q&A','পণ্যের প্রশ্নোত্তরে যান')}<ArrowUpRight size={16}/></button>}
  </header>
  {!id ? <div><p>{t('Choose a product to see its questions.','প্রশ্ন দেখতে একটি পণ্য বাছুন।')}</p><button className="mt-2 min-h-11 font-semibold text-primary" onClick={()=>navigate('product-list')}>{t('Browse products','পণ্য দেখুন')}</button></div> : <>
   <div className="space-y-3">
    <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3"><Search size={16} className="shrink-0 text-muted-foreground"/>
     <input aria-label={t('Search questions and answers','প্রশ্ন ও উত্তর খুঁজুন')} type="search" maxLength={160} className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" placeholder={t('Search questions, answers or names','প্রশ্ন, উত্তর বা নাম খুঁজুন')} value={search} onChange={e=>setSearch(e.target.value)}/>
    </label>
    <div role="group" aria-label={t('Question status','প্রশ্নের অবস্থা')} className="flex flex-wrap gap-2">{filters.map(f=><button type="button" key={f.id} aria-pressed={status===f.id} onClick={()=>setStatus(f.id)} className={'min-h-11 rounded-full border px-3 text-sm '+(status===f.id?'border-primary bg-primary text-primary-foreground':'border-border')}>{f.label}{result?' · '+number(result.counts[f.id]):''}</button>)}</div>
   </div>
   {busy && <p role="status" className="py-3 text-sm">{t('Loading questions…','প্রশ্ন লোড হচ্ছে…')}</p>}
   {!!err && <div role="alert" className="rounded-lg border border-border p-4"><p>{err===404?t('This product is not available.','এই পণ্যটি এখন দেখা যাচ্ছে না।'):result?t('The next page could not be loaded. Your current questions are still here.','পরের পাতা লোড হয়নি। আগের প্রশ্নগুলো নিচে আছে।'):t('Questions could not be loaded.','প্রশ্নগুলো লোড হয়নি।')}</p>{!result && <button className="min-h-11 font-semibold text-primary" onClick={()=>setRetry(n=>n+1)}>{t('Retry','আবার চেষ্টা করুন')}</button>}</div>}
   {result && <p aria-live="polite" className="text-sm text-muted-foreground">{bn?`${number(result.matching)}টি মিলের মধ্যে ${number(rows.length)}টি দেখানো হচ্ছে`:`Showing ${number(rows.length)} of ${number(result.matching)} matching questions`}</p>}
   {result && !rows.length && <p className="rounded-lg border border-border p-4">{result.total?t('No questions match these filters.','এই বাছাইয়ে কোনো প্রশ্ন মেলেনি।'):t('No questions have been posted for this product.','এই পণ্য নিয়ে এখনও কোনো প্রশ্ন করা হয়নি।')}</p>}
   <div className="divide-y divide-border">{rows.map(r=><article key={r.id} data-testid="product-question" className="space-y-2 py-4">
    <p className="break-words text-xs text-muted-foreground">{r.askedBy} · <time dateTime={r.askedAt}>{date(r.askedAt)}</time></p>
    <h2 className="whitespace-pre-wrap break-words text-base font-semibold">{r.question}</h2>
    {r.answer?<div className="space-y-1 border-l-2 border-primary/40 pl-3">
     <p className="text-xs font-semibold">{r.answeredByRole==='supplier'?t('Supplier answer','সরবরাহকারীর উত্তর'):r.answeredByRole==='admin'?t('Platform administrator answer','প্ল্যাটফর্ম প্রশাসকের উত্তর'):t('Recorded answer','নথিভুক্ত উত্তর')}{r.answeredAt?' · '+date(r.answeredAt):''}</p>
     <p className="whitespace-pre-wrap break-words text-sm">{r.answer}</p></div>:<p className="text-xs text-muted-foreground">{t('Awaiting an answer','উত্তরের অপেক্ষায়')}</p>}
    {r.helpful>0 && <p className="text-xs text-muted-foreground">{bn?`${number(r.helpful)} জন সহায়ক বলেছেন`:`${number(r.helpful)} marked helpful`}</p>}
   </article>)}</div>
   {result?.nextCursor && <button disabled={more} className="min-h-11 w-full rounded-lg border border-border px-4 font-semibold disabled:opacity-50" onClick={next}>{more?t('Loading…','লোড হচ্ছে…'):t('Show more questions','আরও প্রশ্ন দেখুন')}</button>}
  </>}
 </main>
}
export default ProductQaPage
