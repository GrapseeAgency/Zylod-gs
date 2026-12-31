'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, FileSpreadsheet, Loader2, RefreshCw } from 'lucide-react'
import { AccountGate } from '@/components/shared/account-gate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useWebLocale } from '@/lib/web-locale'
import type { ImportOutcome, ImportIssue } from '@/lib/supplier-import-archive'
import { useAuthStore } from '@/store/auth-store'
import { useNavigationStore } from '@/store/navigation-store'

type Row={id:string;fileName:string;status:string;totalRows:number;successCount:number;failureCount:number;createdAt:string;outcome:ImportOutcome;detailComplete:boolean;errors:ImportIssue[]}
type Page={rows:Row[];next:string|null;matching:number}
type Filters={q:string;status:string}
const initial:Filters={q:'',status:'all'}
function useWords(){
  const {language}=useWebLocale()
  return {word:(en:string,bn:string)=>language==='bn'?bn:en,locale:language==='bn'?'bn-BD':'en-GB'}
}
function Gate(){
  const {word:w}=useWords()
  return <AccountGate title={w('Supplier upload history','সরবরাহকারীর আপলোডের ইতিহাস')} message={w('Sign in with the supplier account that filed these imports.','যে সরবরাহকারী অ্যাকাউন্ট থেকে আমদানির ফাইল জমা হয়েছে, সেটিতে সাইন ইন করুন।')} showBecomeSupplier/>
}
export function BulkUploadHistoryPage(){
  const owner=useAuthStore(s=>s.isAuthenticated ? s.user : null)
  return owner && ['supplier','admin'].includes(owner.userType ?? '') ? <Archive key={owner.id}/> : <Gate/>
}
function Archive(){
  const {word:w,locale}=useWords(),{goBack}=useNavigationStore(),token=useAuthStore(s=>s.token)
  const [query,setQuery]=useState(''),[filter,apply]=useState<Filters>(initial),[refresh,bump]=useState(0)
  const [page,setPage]=useState<Page|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false),[locked,setLocked]=useState(false)
  const [opened,open]=useState<string|null>(null),current=useRef<AbortController|null>(null)
  function change(next:Filters){
    current.current?.abort();setPage(null);open(null);setError(false);setBusy(true);apply(next)
  }
  async function fetchPage(next:string|null,filters:Filters,ctl:AbortController){
    const params=new URLSearchParams({limit:'20',q:filters.q,status:filters.status})
    if(next)params.set('cursor',next)
    try {
      const r=await fetch('/api/supplier/bulk-upload?'+params,{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:ctl.signal,cache:'no-store'})
      if(r.status===401||r.status===403){if(!ctl.signal.aborted){setPage(null);setLocked(true)};return}
      const v=await r.json()
      if(!r.ok||!v?.success||!Array.isArray(v.data)||!Number.isInteger(v.page?.matching)||v.page.q!==filters.q||v.page.status!==filters.status)throw Error()
      if(!ctl.signal.aborted)setPage(old=>{
        const known=new Set(next?old?.rows.map(x=>x.id):[])
        return {rows:[...(next?old?.rows??[]:[]),...(v.data as Row[]).filter(x=>!known.has(x.id))],next:v.page.nextCursor,matching:v.page.matching}
      })
    } catch{if(!ctl.signal.aborted)setError(true)}
    finally{if(!ctl.signal.aborted)setBusy(false)}
  }
  useEffect(()=>{
    const ctl=new AbortController();current.current=ctl;setPage(null);setBusy(true);setError(false);setLocked(false);open(null)
    void fetchPage(null,filter,ctl)
    return ()=>{ctl.abort();current.current?.abort()}
    // fetchPage reads only the token besides its explicit arguments.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[filter,refresh,token])
  function more(){
    if(!page?.next||busy)return
    const ctl=new AbortController();current.current=ctl;setBusy(true);setError(false);void fetchPage(page.next,filter,ctl)
  }
  if(locked)return <Gate/>
  const n=(v:number)=>v.toLocaleString(locale)
  const date=new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka'})
  const labels:Record<ImportOutcome,string>={processing:w('Processing','প্রক্রিয়াধীন'),created:w('All rows created','সব সারি তৈরি হয়েছে'),partial:w('Some rows created','কিছু সারি তৈরি হয়েছে'),failed:w('No rows created','কোনো সারি তৈরি হয়নি'),unconfirmed:w('Outcome not confirmed','ফল নিশ্চিত নয়')}
  return <main className="min-h-[65vh] bg-background px-3 py-5 sm:p-6"><div className="mx-auto max-w-3xl space-y-4">
    <div className="flex items-center justify-between"><Button variant="ghost" onClick={goBack}><ArrowLeft/>{w('Back','ফিরুন')}</Button><Button variant="outline" disabled={busy} onClick={()=>bump(x=>x+1)}><RefreshCw/>{w('Refresh','রিফ্রেশ করুন')}</Button></div>
    <header><p className="text-sm text-muted-foreground">{w('Supplier inventory','সরবরাহকারীর মজুত')}</p><h1 className="text-2xl font-bold">{w('Upload history','আপলোডের ইতিহাস')}</h1><p className="mt-1 text-sm text-muted-foreground">{w('Review CSV imports and their recorded row results. Created listings still need catalog approval.','সিএসভি আমদানি ও প্রতিটি সারির নথিভুক্ত ফল দেখুন। তৈরি হওয়া পণ্য তালিকা প্রকাশের জন্য অনুমোদন প্রয়োজন।')}</p></header>
    <form className="flex flex-wrap items-end gap-2 rounded-xl border p-3" onSubmit={e=>{e.preventDefault();change({...filter,q:query.trim()})}}>
      <label className="min-w-0 flex-1 basis-44 text-sm">{w('File name','ফাইলের নাম')}<Input value={query} onChange={e=>setQuery(e.target.value)} maxLength={160}/></label>
      <label className="grid gap-1 text-sm">{w('Recorded status','নথিভুক্ত অবস্থা')}<select value={filter.status} onChange={e=>change({q:query.trim(),status:e.target.value})} className="h-10 max-w-full rounded-md border bg-background px-2">
        {[['all','All','সব'],['processing','Processing','প্রক্রিয়াধীন'],['completed','Completed','সম্পন্ন'],['failed','Failed','ব্যর্থ'],['other','Other recorded status','অন্য নথিভুক্ত অবস্থা']].map(([key,en,bn])=><option key={key} value={key}>{w(en,bn)}</option>)}
      </select></label><Button type="submit">{w('Search','খুঁজুন')}</Button>
      {(filter.q||filter.status!=='all')&&<Button variant="ghost" type="button" onClick={()=>{setQuery('');change({...initial})}}>{w('Clear filters','ফিল্টার মুছুন')}</Button>}
    </form>
    {page&&<p className="text-sm text-muted-foreground">{w('Matching files: ','মেলা ফাইল: ')+n(page.matching)}</p>}
    {page&&!page.rows.length&&<p className="rounded-xl border p-5">{w('No imports match this view.','এই শর্তে কোনো আমদানি পাওয়া যায়নি।')}</p>}
    {page&&!!page.rows.length&&<ul className="grid gap-3">{page.rows.map(x=><li key={x.id} className="min-w-0 rounded-xl border bg-card">
      <button className="grid w-full min-w-0 gap-2 p-4 text-start sm:grid-cols-[1fr_auto]" onClick={()=>open(opened===x.id?null:x.id)} aria-expanded={opened===x.id}>
        <div className="min-w-0"><span className="flex items-start gap-2 font-semibold"><FileSpreadsheet aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground"/><span className="[overflow-wrap:anywhere]">{x.fileName}</span></span><time dateTime={x.createdAt} className="text-xs text-muted-foreground">{date.format(new Date(x.createdAt))} · {w('Dhaka','ঢাকা')}</time></div>
        <span className="self-start justify-self-start rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">{labels[x.outcome]??labels.unconfirmed}</span>
      </button>
      {opened===x.id&&<div className="space-y-2 border-t p-4 text-sm">
        <p>{w('Recorded counts: ','নথিভুক্ত সংখ্যা: ')}{w('total ','মোট ')+n(x.totalRows)+' · '+w('created ','তৈরি ')+n(x.successCount)+' · '+w('failed ','ব্যর্থ ')+n(x.failureCount)}</p>
        {x.outcome==='processing'&&<p>{w('No final result has been recorded.','চূড়ান্ত ফল এখনো নথিভুক্ত হয়নি।')}</p>}
        {x.outcome==='unconfirmed'&&<p>{w('The stored status and counts do not confirm a final result.','নথিভুক্ত অবস্থা ও সংখ্যা থেকে চূড়ান্ত ফল নিশ্চিত করা যায় না।')}</p>}
        {!x.detailComplete&&<p>{w('Complete row-error details are unavailable.','সারির ত্রুটির সম্পূর্ণ বিবরণ পাওয়া যাচ্ছে না।')}</p>}
        {x.outcome==='created'&&<p>{w('All recorded rows were created for moderation; publication is not confirmed.','নথিভুক্ত সব সারি অনুমোদনের জন্য তৈরি হয়েছে; প্রকাশ নিশ্চিত নয়।')}</p>}
        {x.errors.length>0&&<ul className="grid gap-1">{x.errors.map(e=><li key={e.row} className="[overflow-wrap:anywhere]"><b>{w('Row ','সারি ')+n(e.row)+': '}</b>{e.error}</li>)}</ul>}
      </div>}
    </li>)}</ul>}
    <div aria-live="polite" className="space-y-2">{busy&&<p className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin"/>{w('Loading imports…','আমদানি লোড হচ্ছে…')}</p>}
    {error&&<p>{w('Could not read this page of import history.','ইতিহাসের এই পাতাটি পড়া যায়নি।')}</p>}
    {!busy&&(page?.next||error)&&<Button variant="outline" onClick={page?.next?more:()=>bump(x=>x+1)}>{error?w('Retry','আবার চেষ্টা করুন'):w('Load older imports','পুরোনো আমদানি দেখুন')}</Button>}</div>
  </div></main>
}
export default BulkUploadHistoryPage
