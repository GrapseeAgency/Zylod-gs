'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowUpRight,Boxes,Columns2} from 'lucide-react'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {SuggestionPurchaseTerms,type SuggestionPurchaseQuote} from '@/components/shared/suggestion-purchase-terms'
import {reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'

type Mode='all'|'same'
type Source={id:string;name:string;category:{name:string};unit:string;bundleSize:number|null;currency:string;basisKnown:boolean}
type Row=SuggestionPurchaseQuote&{id:string;name:string;image:string|null;supplier:{id:string;companyName:string};basisMatch:'unknown'|'same_unit_pack_currency'|'different_unit_pack_currency'}
type Result={currentProduct:Source;similarProducts:Row[];categoryTotal:number;sameBasisTotal:number|null;nextCursor:string|null;total:number}
async function load(id:string,basis:Mode,cursor:string|null,signal:AbortSignal):Promise<Result>{
  const q=new URLSearchParams({basis,limit:'8'});if(cursor)q.set('cursor',cursor)
  const r=await fetch('/api/products/'+encodeURIComponent(id)+'/similar?'+q,{signal,cache:'no-store'}),j=await r.json()
  if(!r.ok||!j?.success||!Array.isArray(j.data?.similarProducts)){const e=new Error('Alternatives unavailable');Object.assign(e,{status:r.status});throw e}
  return j.data
}

export function SimilarProductsPage({pageParams}:{pageParams?:Record<string,string>}){
 const nav=useNavigationStore(),{language}=useWebLocale(),bn=language==='bn',params=pageParams??nav.pageParams
 const id=params.productId||params.id||''
 const [basis,setBasis]=useState<Mode>('all'),[retry,setRetry]=useState(0),[rows,setRows]=useState<Row[]>([]),[result,setResult]=useState<Result|null>(null)
 const [busy,setBusy]=useState(true),[more,setMore]=useState(false),[err,setErr]=useState(0),ctrl=useRef<AbortController|null>(null),pending=useRef(false)
 useEffect(()=>{
  const c=new AbortController();ctrl.current=c;pending.current=false;setBusy(true);setRows([]);setResult(null);setErr(0);setMore(false)
  if(!id){setBusy(false);return()=>c.abort()}
  load(id,basis,null,c.signal).then(j=>{if(!c.signal.aborted){setResult(j);setRows(j.similarProducts)}}).catch(e=>{if(!c.signal.aborted)setErr(e?.status||503)}).finally(()=>{if(!c.signal.aborted)setBusy(false)})
  return()=>c.abort()
 },[id,basis,retry])
 async function next(){
  const c=ctrl.current,token=result?.nextCursor;if(!c||c.signal.aborted||pending.current||!token)return
  pending.current=true;setMore(true);setErr(0)
  try{const chunk=await load(id,basis,token,c.signal);if(c.signal.aborted)return
   setRows(prev=>{const shown=new Set(prev.map(i=>i.id));return [...prev,...chunk.similarProducts.filter(i=>!shown.has(i.id))]});setResult(chunk)
  }catch(e){if(!c.signal.aborted){const status=(e as {status?:number})?.status??503;setErr(status);if(status===409||status===404){setRows([]);setResult(null)}}}
  finally{if(!c.signal.aborted){pending.current=false;setMore(false)}}
 }
 const n=(x:number)=>x.toLocaleString(bn?'bn-BD':'en-BD')
 const reason=(v:Row['basisMatch'])=>v==='same_unit_pack_currency'?bn?'একই একক, প্যাক ও মুদ্রা':'Same unit, pack and currency':v==='unknown'?bn?'প্যাকের তথ্য অসম্পূর্ণ':'Pack basis not confirmed':bn?'ভিন্ন একক, প্যাক বা মুদ্রা':'Different unit, pack or currency'
 return <main className="mx-auto min-h-screen max-w-5xl space-y-4 px-4 py-5 pb-20 md:px-7">
  <button className="inline-flex min-h-11 items-center gap-2 px-1 text-sm" onClick={nav.goBack}><ArrowLeft size={17}/>{bn?'ফিরে যান':'Back'}</button>
  <header className="rounded-2xl border border-border bg-card p-5 md:p-7">
   <h1 className="text-2xl font-bold">{bn?'ক্যাটালগের বিকল্প পণ্য':'Catalog alternatives'}</h1>
   {result&&<p className="mt-2 break-words text-sm">{result.currentProduct.name} · {result.currentProduct.category.name}{result.currentProduct.basisKnown?' · '+reviewedPurchaseUnitLabel(result.currentProduct):''}</p>}
   <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{bn?'একই বিভাগের পণ্য দেখানো হচ্ছে। প্যাক মিললেও গুণমান, ন্যূনতম অর্ডার বা নির্দিষ্ট বিকল্প এক হবে এমন নয়।':'These listings share a category. Matching packs do not imply matching quality, minimum quantities or specifications.'}</p>
  </header>
  {!id&&<p>{bn?'তুলনা করতে আগে একটি পণ্য খুলুন।':'Open a product first to find its alternatives.'}</p>}
  {busy&&id&&<p role="status">{bn?'লোড হচ্ছে…':'Loading alternatives…'}</p>}
  {err>0&&<div role="alert" className="rounded-xl border p-3 text-sm">{err===404?(bn?'পণ্যটি আর প্রকাশিত নেই।':'The source listing is no longer available.'):err===409?(bn?'মূল পণ্যের শর্ত বদলেছে। তালিকা আবার খুলুন।':'The source comparison changed. Reload the list.'):err===422?(bn?'মূল পণ্যের প্যাক নিশ্চিত নয়।':'Source pack basis is not confirmed.'):(bn?'বিকল্প পণ্য এখন লোড করা যায়নি।':'Could not load alternatives.')}
   {!rows.length&&err!==404&&<button className="ml-2 min-h-11 px-2 font-semibold text-primary" onClick={()=>{if(err===422)setBasis('all');setRetry(v=>v+1)}}>{bn?'আবার চেষ্টা করুন':'Try again'}</button>}</div>}
  {result&&<>
   <div className="flex flex-wrap gap-2" aria-label={bn?'তুলনার ধরন':'Comparison filters'}>
    {(['all','same'] as const).map(v=><button key={v} className={'min-h-11 rounded-full border px-4 text-sm '+(basis===v?'border-primary text-primary':'border-border')} aria-pressed={basis===v} disabled={v==='same'&&!result.currentProduct.basisKnown} onClick={()=>setBasis(v)}>{v==='all'?(bn?'একই বিভাগের সব':'All in category'):(bn?'একই প্যাক ও মুদ্রা':'Same pack and currency')} ({n((v==='all'?result.categoryTotal:result.sameBasisTotal)??0)})</button>)}
   </div>
   <p role="status" className="text-sm text-muted-foreground">{bn?`${n(result.total)}টির মধ্যে ${n(rows.length)}টি বিকল্প`:`Showing ${n(rows.length)} of ${n(result.total)} alternatives`}</p>
   <div className="grid gap-3 sm:grid-cols-2">
    {rows.map(p=><article key={p.id} data-testid="alternative-row" className="min-w-0 rounded-2xl border border-border p-4">
      <div className="flex items-start gap-3">{p.image?<img alt="" src={p.image} loading="lazy" className="size-12 shrink-0 rounded-md object-contain"/>:<Boxes className="size-7 shrink-0 text-muted-foreground" aria-hidden/>}
       <div className="min-w-0 flex-1"><h2 className="break-words font-bold">{p.name}</h2><p className="break-words text-xs text-muted-foreground">{p.supplier.companyName}</p></div><SuggestionPurchaseTerms quote={p}/></div>
      <p className="my-2 border-t border-border pt-2 text-xs text-muted-foreground">{reason(p.basisMatch)}</p>
      <div className="flex flex-wrap gap-2"><button className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-semibold text-primary" onClick={()=>nav.navigate('product-detail',{productId:p.id})}>{bn?'পণ্য দেখুন':'View listing'}<ArrowUpRight size={15}/></button>
        <button className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm" onClick={()=>nav.navigate('product-comparison',{productIds:[id,p.id].join(',')})}><Columns2 size={15}/>{bn?'পাশাপাশি তুলনা':'Compare side by side'}</button></div>
    </article>)}
   </div>
   {!rows.length&&<p>{bn?'এই শর্তে অন্য প্রকাশিত পণ্য নেই।':'No other published listing matches this filter.'}</p>}
   {result.nextCursor&&<button disabled={more} className="mx-auto block min-h-11 rounded-xl border px-5 text-sm font-semibold" onClick={next}>{bn?'আরও বিকল্প দেখুন':'Show more alternatives'}</button>}
  </>}
 </main>
}
export default SimilarProductsPage
