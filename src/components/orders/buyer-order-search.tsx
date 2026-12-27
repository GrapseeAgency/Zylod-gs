'use client'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {Search} from 'lucide-react'

/** Not a nested form: used inside support and report submission forms too. */
export function BuyerOrderSearch({query,setQuery,applied,search,clear,loading,loadingMore,rows,page,label='Search order history'}:{
  query:string;setQuery:(s:string)=>void;applied:string;search:()=>void;clear:()=>void;loading:boolean;loadingMore:boolean
  rows:{id:string}[];page:{total:number}|null;label?:string
}) {
 const {t}=useWebLocale()
 return <div className="space-y-2 min-w-0">
  <div className="flex flex-wrap gap-2">
   <label className="block flex-1 min-w-[10rem]"><span className="sr-only">{t(label)}</span><Input type="text" value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();search()}}} placeholder={t('Order number or supplier')} className="min-h-11 text-sm"/></label>
   <Button type="button" className="min-h-11" onClick={search}><Search size={16}/>{t('Search')}</Button>
   {(query||applied)&&<Button type="button" variant="outline" className="min-h-11" onClick={clear}>{t('Clear search')}</Button>}
  </div>
  {!loading&&<p className="text-xs text-muted-foreground" aria-live="polite">{t('Loaded matching orders')}: {rows.length}{page?` / ${page.total}`:''}{loadingMore?' · '+t('Loading…'):''}</p>}
 </div>
}
