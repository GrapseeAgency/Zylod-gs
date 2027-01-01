'use client'
import {useEffect,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {Button} from '@/components/ui/button'
export function PopularSearchesPage(){
 const {navigate,goBack}=useNavigationStore(),bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en
 const [rows,setRows]=useState<{id:string;name:string;slug:string}[]>([]),[state,setState]=useState('loading'),[retry,attempt]=useState(0)
 useEffect(()=>{const c=new AbortController();setState('loading');fetch('/api/search/popular',{signal:c.signal,cache:'no-store'}).then(async r=>{const j=await r.json();if(!r.ok||j.trendStatus!=='no_approved_public_source'||j.discovery?.source!=='published_catalog_categories'||!Array.isArray(j.discovery?.items))throw Error();if(!c.signal.aborted){setRows(j.discovery.items);setState('ready')}}).catch(()=>{if(!c.signal.aborted)setState('error')});return()=>c.abort()},[retry])
 return <main data-public-discovery className="mx-auto w-full max-w-3xl space-y-4 p-4 pb-24 md:p-6"><Button variant="ghost" onClick={goBack}>{t('Back','ফিরুন')}</Button><h1 className="text-2xl font-bold">{t('Discover the catalog','ক্যাটালগ দেখুন')}</h1><p>{t('There is no verified public search ranking. Browse published categories instead.','যাচাইকৃত প্রকাশ্য অনুসন্ধান র‍্যাংকিং নেই। প্রকাশিত বিভাগগুলো দেখুন।')}</p><h2 className="text-lg font-semibold">{t('Published categories','প্রকাশিত বিভাগ')}</h2>{state==='loading'?<p role="status">{t('Loading…','লোড হচ্ছে…')}</p>:state==='error'?<div role="alert">{t('Catalog unavailable.','ক্যাটালগ পাওয়া যাচ্ছে না।')} <Button onClick={()=>attempt(v=>v+1)}>{t('Retry','আবার চেষ্টা করুন')}</Button></div>:!rows.length?<p>{t('No published categories.','কোনো প্রকাশিত বিভাগ নেই।')}</p>:<ul className="grid gap-2 sm:grid-cols-2">{rows.map(r=><li key={r.id}><button data-public-category={r.id} className="w-full rounded-lg border p-3 text-start font-medium" onClick={()=>navigate('category-products',{category:r.slug,categoryId:r.id})}>{r.name}</button></li>)}</ul>}</main>
}
export default PopularSearchesPage
