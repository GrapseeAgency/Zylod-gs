'use client'

import {Button} from '@/components/ui/button'
import {Badge} from '@/components/ui/badge'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {useReturnArchive} from './use-return-archive'
import {ReturnArchiveControls} from './return-archive-controls'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {Package,ChevronRight} from 'lucide-react'

interface ReturnRow {
 id:string;returnNumber:string;orderId:string;orderNumber:string|null;status:string;estimatedRefund:number;createdAt:string
 refunds:{id:string;amount:number;status:string}[]
}
const badges:Record<string,string>={pending:'bg-amber-100 text-amber-800',approved:'bg-emerald-100 text-emerald-800',rejected:'bg-rose-100 text-rose-800',refunded:'bg-emerald-100 text-emerald-800'}

export function BuyerReturnsArchive(){
 const archive=useReturnArchive<ReturnRow>('buyer'),{navigate}=useNavigationStore(),{t}=useWebLocale()
 return <section className="rounded-xl border bg-card p-4 space-y-4">
  <h2 className="font-semibold text-lg">{t('Your return requests')}</h2>
  <p className="text-sm text-muted-foreground">{t('Review your recorded return requests, decisions and recorded refunds. A request itself does not book collection or transfer money.')}</p>
  {!archive.owner?<div className="text-sm space-y-3"><p>{t('Sign in to see your return requests.')}</p><Button className="min-h-11" onClick={()=>navigate('login')}>{t('Sign In')}</Button></div>:<>
   <ReturnArchiveControls {...archive}/>
   {archive.error&&<p className="rounded-lg border bg-card p-3 text-sm text-destructive break-words" role="alert">{archive.error}</p>}
   {archive.loading&&!archive.rows.length?<p role="status" className="text-sm text-muted-foreground">{t('Loading return requests…')}</p>:
    archive.rows.length===0&&!archive.error?<div className="text-sm space-y-2"><p>{t('No matching return requests')}</p><Button variant="outline" onClick={()=>navigate('buyer-orders')}><Package size={16}/>{t('View My Orders')}</Button></div>:
    <ul className="space-y-2">
     {archive.rows.map(row=>{
      const processed=(row.refunds??[]).filter(f=>f.status==='processed'),refunded=processed.reduce((sum,f)=>sum+f.amount,0)
      return <li key={row.id} data-return-id={row.id}>
       <button type="button" className="w-full min-h-11 text-left border rounded-lg p-3 flex gap-3 items-start hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" onClick={()=>navigate('return-detail',{orderId:row.orderId,returnId:row.id})}>
        <span className="min-w-0 flex-1 space-y-1"><span className="block font-semibold text-sm break-words">{row.returnNumber}</span><span className="block text-xs text-muted-foreground break-words">{row.orderNumber?`Order ${row.orderNumber} · `:''}{new Date(row.createdAt).toLocaleDateString()}</span>
         <span className="block text-xs">{t('Estimated refund')}: {formatSettlementBdt(row.estimatedRefund)}</span>
         {processed.length>0&&<span className="block text-sm text-emerald-800 dark:text-emerald-300 font-medium">{t('Recorded processed refunds')}: {formatSettlementBdt(refunded)}</span>}</span>
        <span className="flex flex-col items-end gap-2 shrink-0"><Badge className={badges[row.status]??'bg-muted text-foreground'}>{t(row.status)}</Badge><ChevronRight size={16}/></span>
       </button>
      </li>
     })}
    </ul>}
   {archive.page?.hasMore&&<Button variant="outline" className="w-full min-h-11" disabled={archive.loading||archive.loadingMore} onClick={archive.loadMore}>{t(archive.loadingMore?'Loading…':'Load more return requests')}</Button>}
   <Button variant="outline" className="min-h-11" onClick={()=>navigate('buyer-orders')}><Package size={16}/>{t('View My Orders')}</Button>
  </>}
 </section>
}
