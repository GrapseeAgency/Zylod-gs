'use client'

import {useEffect,useMemo,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {useBuyerOrderHistory,isCompactBuyerOrder,type CompactBuyerOrder} from './use-buyer-order-history'
import {BuyerOrderSearch} from './buyer-order-search'

/** A selected old order remains attached when search or page changes. Verify
 * a pre-filled exact reference against the real buyer archive rather than
 * guessing a current listing/order shape or silently removing it. */
export function BuyerOrderPicker({value,onChange,onValidityChange,disabled,label='Related order (optional)'}:{
 value:string;onChange:(id:string)=>void;onValidityChange:(valid:boolean)=>void;disabled?:boolean;label?:string
}){
 const archive=useBuyerOrderHistory({limit:10}),{t}=useWebLocale()
 const owner=archive.owner
 const [saved,setSaved]=useState<{owner:string;row:CompactBuyerOrder}|null>(null),[lookupError,setLookupError]=useState(''),[looking,setLooking]=useState(false)
 const selected=archive.rows.find(order=>order.id===value)??(saved?.owner===owner&&saved.row.id===value?saved.row:null)
 const hasSelection=Boolean(selected)
 useEffect(()=>{
  setLookupError('')
  if(!value||!owner||hasSelection){setLooking(false);return}
  const c=new AbortController()
  setLooking(true)
  fetch('/api/orders/my-orders?'+new URLSearchParams({orderId:value,limit:'1',page:'1'}),{credentials:'include',signal:c.signal,cache:'no-store'})
   .then(async r=>{const j=await r.json().catch(()=>null);if(c.signal.aborted)return;const row=Array.isArray(j?.data)?j.data.find((x:unknown)=>isCompactBuyerOrder(x)&&x.id===value):null;if(!r.ok||!row)throw Error(j?.error||t('The selected order could not be verified. Choose another order or clear the attachment.'));setSaved({owner,row})})
   .catch(e=>{if(!c.signal.aborted)setLookupError(e instanceof Error?e.message:t('Could not verify the selected order.'))})
   .finally(()=>{if(!c.signal.aborted)setLooking(false)})
  return()=>c.abort()
 },[value,owner,hasSelection,t])
 useEffect(()=>{onValidityChange(!value||Boolean(owner&&hasSelection))},[value,owner,hasSelection,onValidityChange])
 const options=useMemo(()=>Array.from(new Map([...(selected?[selected]:[]),...archive.rows].map(row=>[row.id,row])).values()),[selected,archive.rows])
 if(!owner)return value?<div className="rounded-lg border p-3 space-y-2 text-sm"><p>{t('Buyer order attachments are not available for this account. Clear the unverified order reference to continue.')}</p><Button type="button" variant="outline" disabled={disabled} onClick={()=>onChange('')}>{t('Remove order attachment')}</Button></div>:null
 return <fieldset disabled={disabled} className="rounded-xl border bg-card p-3 space-y-3 min-w-0">
  <legend className="font-semibold px-1 text-sm">{t(label)}</legend>
  <BuyerOrderSearch {...archive} label="Find a related order"/>
  {archive.error&&<p role="alert" className="text-sm text-destructive">{archive.error}</p>}
  {looking&&<p role="status" className="text-xs text-muted-foreground">{t('Verifying selected order…')}</p>}
  {lookupError&&<p role="alert" className="text-sm text-destructive">{lookupError}</p>}
  <label className="block text-sm space-y-1"><span>{t('Choose related order')}</span>
   <select value={hasSelection?value:''} onChange={e=>{const id=e.target.value,row=options.find(o=>o.id===id);if(row)setSaved({owner,row});onChange(id)}} className="w-full min-h-11 text-sm rounded-md border bg-background px-2">
    <option value="">{t('No specific order attached')}</option>
    {options.map(row=><option key={row.id} value={row.id}>{row.order_number} — {formatSettlementBdt(row.total_amount)} ({t(row.status)})</option>)}
   </select>
  </label>
  {selected&&<div className="rounded-md bg-muted/50 p-2 text-sm break-words" data-selected-order-id={selected.id}>
   {t('Attached order')}: <span className="font-medium">{selected.order_number}</span> · {formatSettlementBdt(selected.total_amount)}
  </div>}
  {value&&<Button type="button" variant="outline" className="min-h-11" onClick={()=>onChange('')}>{t('Remove order attachment')}</Button>}
  {archive.page?.hasMore&&<Button type="button" variant="outline" className="min-h-11 w-full" disabled={archive.loading||archive.loadingMore} onClick={archive.loadMore}>{t(archive.loadingMore?'Loading…':'Load more orders')}</Button>}
  {!archive.loading&&!archive.error&&!archive.rows.length&&<p className="text-sm text-muted-foreground">{t('No matching orders')}</p>}
 </fieldset>
}
