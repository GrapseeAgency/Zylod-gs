'use client'
import {useEffect,useMemo,useState} from 'react'
import {ArrowLeft,Download,FileSpreadsheet} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {PRODUCT_UNITS} from '@/lib/product-contract'
import {useNavigationStore} from '@/store/navigation-store'

type Category={id:string;name:string;children?:Category[]}
const baseHeader='name,categoryId,unit,moq,basePrice,stockQuantity'
function directory(roots:Category[]){
  const rows:{id:string;path:string}[]=[],seen=new Set<string>()
  const stack=roots.map(v=>({v,parent:''})).reverse()
  while(stack.length){
    const entry=stack.pop()!,{v,parent}=entry
    if(!v||typeof v.id!=='string'||typeof v.name!=='string'||seen.has(v.id))continue
    const path=parent?parent+' › '+v.name:v.name;seen.add(v.id);rows.push({id:v.id,path})
    if(Array.isArray(v.children))for(let i=v.children.length-1;i>=0;i--)stack.push({v:v.children[i],parent:path})
  }
  return rows
}
export function BulkUploadTemplatePage(){
  const {goBack,navigate}=useNavigationStore(),{language}=useWebLocale(),w=(en:string,bn:string)=>language==='bn'?bn:en
  const [roots,setRoots]=useState<Category[]>([]),[status,setStatus]=useState<'loading'|'ready'|'stale'|'error'>('loading'),[refresh,retry]=useState(0)
  const [q,search]=useState(''),[id,choose]=useState(''),[unit,setUnit]=useState(''),[pack,withPack]=useState(false)
  useEffect(()=>{
    const ctl=new AbortController()
    setStatus('loading');setRoots([]);choose('')
    fetch('/api/categories',{signal:ctl.signal,cache:'no-store'}).then(async r=>{
      const v=await r.json();if(!r.ok||!v.success||!Array.isArray(v.data))throw Error()
      if(!ctl.signal.aborted){setRoots(v.data);setStatus(v.meta?.snapshot==='stale'?'stale':'ready')}
    }).catch(()=>{if(!ctl.signal.aborted)setStatus('error')})
    return ()=>ctl.abort()
  },[refresh])
  const rows=useMemo(()=>directory(roots),[roots]),selected=rows.find(x=>x.id===id)
  const matches=useMemo(()=>{
    const term=q.trim().toLocaleLowerCase()
    return rows.filter(v=>!term||v.path.toLocaleLowerCase().includes(term)||v.id.toLocaleLowerCase().includes(term))
  },[q,rows])
  const header=baseHeader+(pack?',bundleSize':'')
  // The upload sample never supplies a product, MOQ, stock or price. An unedited file cannot produce any listing.
  const eligible=selected&&status==='ready'&&/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,199}$/u.test(selected.id)
  const sample=eligible&&unit?[['',selected.id,unit,'','','',...(pack?['']:[])].join(',')]:[]
  const csv=[header,...sample].join('\r\n')+'\r\n'
  function download(){
    const objectUrl=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}))
    const a=document.createElement('a');a.href=objectUrl;a.download='zylod-bulk-upload-template.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)
  }
  return <main className="mx-auto min-h-[65vh] max-w-3xl space-y-5 p-4 sm:p-6">
    <Button variant="ghost" onClick={goBack}><ArrowLeft/>{w('Back','ফিরুন')}</Button>
    <header className="space-y-1"><p className="text-sm text-muted-foreground">{w('Supplier inventory','সরবরাহকারীর মজুত')}</p><h1 className="text-2xl font-bold">{w('Build a CSV template','সিএসভি টেমপ্লেট তৈরি করুন')}</h1>
      <p className="text-sm text-muted-foreground">{w('Start with a blank file, or choose a category and unit for one unfinished row. Enter your own product, BDT price, MOQ and stock before upload. No sample goods are included.','খালি ফাইল দিয়ে শুরু করুন, অথবা একটি অসম্পূর্ণ সারির জন্য বিভাগ ও একক বেছে নিন। আপলোডের আগে নিজের পণ্য, টাকায় দাম, ন্যূনতম পরিমাণ ও মজুত লিখুন। কোনো নমুনা পণ্য যোগ করা হয় না।')}</p></header>
    <section className="grid gap-3 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">{w('Optional category and unit','ঐচ্ছিক বিভাগ ও একক')}</h2>
      {status==='loading'&&<p role="status">{w('Reading the category directory…','বিভাগের তালিকা পড়া হচ্ছে…')}</p>}
      {(status==='error'||status==='stale')&&<div role="status" className="space-y-2"><p>{status==='error'?w('The category directory could not be read. A blank template is still available.','বিভাগের তালিকা পড়া যায়নি। খালি টেমপ্লেট ডাউনলোড করতে পারেন।'):w('These categories are cached, not a confirmed current list. Refresh before adding a category to the file.','বিভাগগুলো পুরোনো সংরক্ষিত তালিকা থেকে এসেছে। ফাইলে বিভাগ যোগ করার আগে রিফ্রেশ করুন।')}</p>
        <Button variant="outline" onClick={()=>retry(x=>x+1)}>{w('Retry category directory','বিভাগের তালিকা আবার দেখুন')}</Button></div>}
      {(status==='ready'||status==='stale')&&<>
        <label className="grid gap-1 text-sm">{w('Search category path or ID','বিভাগের পথ বা আইডি খুঁজুন')}<Input value={q} onChange={e=>search(e.target.value)}/></label>
        <label className="grid min-w-0 gap-1 text-sm">{w('Category','বিভাগ')}<select className="h-11 w-full min-w-0 rounded-md border bg-background px-2" value={id} onChange={e=>choose(e.target.value)} disabled={status==='stale'}>
          <option value="">{w('Choose a category','একটি বিভাগ বাছুন')}</option>
          {selected&&!matches.some(v=>v.id===id)&&<option value={id}>{selected.path}</option>}
          {matches.map(v=><option key={v.id} value={v.id}>{v.path}</option>)}
        </select></label>
        {!matches.length&&<p className="text-sm">{q?w('No matching category paths.','কোনো মিল পাওয়া যায়নি।'):w('No active categories are listed.','কোনো সক্রিয় বিভাগ তালিকাভুক্ত নেই।')}</p>}
        {selected&&<p className="break-words text-xs">{selected.path} · <code className="break-all">{selected.id}</code></p>}
      </>}
      <label className="grid gap-1 text-sm">{w('Base unit','মূল একক')}<select className="h-11 rounded-md border bg-background px-2" value={unit} onChange={e=>setUnit(e.target.value)}>
        <option value="">{w('Choose a unit','একটি একক বাছুন')}</option>{PRODUCT_UNITS.filter(x=>!pack||x!=='bundle').map(x=><option key={x} value={x}>{x}</option>)}
      </select></label>
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={pack} onChange={e=>{withPack(e.target.checked);if(e.target.checked&&unit==='bundle')setUnit('')}}/>{w('Include a measured pack size','প্রতি প্যাকে মূল এককের পরিমাণ যোগ করুন')}</label>
      {pack&&<p className="text-xs text-muted-foreground">{w('Use bundleSize for the number of base units in one purchasable pack (for example 12 pcs or 1.125 kg). Price, MOQ and stock are in packs. Do not put a per-piece price in the pack price column.','একটি ক্রয়যোগ্য প্যাকে মূল এককের সংখ্যা bundleSize-এ লিখুন (যেমন ১২টি বা ১.১২৫ কেজি)। দাম, ন্যূনতম পরিমাণ ও মজুত প্যাক হিসেবে লিখুন; প্যাকের দামের জায়গায় প্রতি পিসের দাম লিখবেন না।')}</p>}
    </section>
    <section className="grid min-w-0 gap-3 rounded-xl border bg-card p-4"><h2 className="flex items-center gap-2 font-semibold"><FileSpreadsheet className="size-4"/>{w('CSV preview','সিএসভি প্রিভিউ')}</h2>
      <pre className="min-w-0 overflow-x-auto rounded-lg bg-muted p-3 text-xs">{csv}</pre>
      {selected&&!eligible&&<p className="text-xs">{w('This category ID must be entered manually. Only the header will download.','এই বিভাগ আইডি নিজে লিখতে হবে। শুধু শিরোনাম ডাউনলোড হবে।')}</p>}
      <div className="flex flex-wrap gap-2"><Button onClick={download}><Download/>{w('Download CSV','সিএসভি ডাউনলোড করুন')}</Button><Button variant="outline" onClick={()=>navigate('bulk-upload-products')}>{w('Go to upload','আপলোডে যান')}</Button></div>
    </section>
  </main>
}
export default BulkUploadTemplatePage
