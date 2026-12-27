'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'

export type SupportShipment={id:string;orderId:string;orderNumber:string;status:string}
type Page={hasMore:boolean;nextCursor:string|null;total:number}
function actualShipment(v:unknown):v is SupportShipment{
  if(!v||typeof v!=='object')return false
  const row=v as SupportShipment
  return typeof row.id==='string'&&!!row.id&&typeof row.orderId==='string'&&!!row.orderId&&typeof row.orderNumber==='string'&&!!row.orderNumber&&typeof row.status==='string'
}
const endpoint='/api/supplier/orders'
export function SellerShipmentPicker({owner,value,onChange,onVerified,disabled}:{owner:string;value:string;onChange:(row:SupportShipment|null)=>void;onVerified:(row:SupportShipment|null)=>void;disabled?:boolean}){
  const {t}=useWebLocale()
  const [search,setSearch]=useState(''),[query,setQuery]=useState('')
  const [rows,setRows]=useState<SupportShipment[]>([])
  const [page,setPage]=useState<Page|null>(null)
  const [loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[error,setError]=useState('')
  const [looked,setLooked]=useState<{owner:string;row:SupportShipment}|null>(null),[lookupError,setLookupError]=useState(''),[looking,setLooking]=useState(false)
  const seq=useRef(0)
  const list=useCallback(async(cursor?:string|null)=>{
    const request=++seq.current
    if(cursor)setLoadingMore(true);else{setLoading(true);setRows([])}
    setError('')
    try{
      const params=new URLSearchParams({limit:'10'});if(query)params.set('q',query);if(cursor)params.set('cursor',cursor)
      const res=await fetch(endpoint+'?'+params,{credentials:'include'})
      const j=await res.json().catch(()=>null)
      if(request!==seq.current)return
      if(!res.ok||!j?.success||!Array.isArray(j.orders)||!j.pagination)throw Error(j?.error||'Could not load your shipment list.')
      const actual=j.orders.filter(actualShipment) as SupportShipment[]
      setRows(old=>cursor?[...new Map([...old,...actual].map(r=>[r.id,r])).values()]:actual)
      setPage(j.pagination)
    }catch(e){if(request===seq.current)setError(e instanceof Error?e.message:'Could not load your shipment list.')}
    finally{if(request===seq.current){setLoading(false);setLoadingMore(false)}}
  },[query,owner])
  useEffect(()=>{void list();return()=>{seq.current++}},[list])
  const selected=rows.find(r=>r.id===value)??(looked?.owner===owner&&looked.row.id===value?looked.row:null)
  const resolved=!!selected
  useEffect(()=>{
    setLookupError('')
    if(!value||!owner||resolved){setLooking(false);return}
    const c=new AbortController();setLooking(true)
    fetch(endpoint+'?'+new URLSearchParams({q:value,limit:'100'}),{credentials:'include',signal:c.signal})
      .then(async res=>{
        const j=await res.json().catch(()=>null)
        if(c.signal.aborted)return
        const actual=Array.isArray(j?.orders)?j.orders.find((r:unknown)=>actualShipment(r)&&r.id===value):null
        if(!res.ok||!actual)throw Error(j?.error||'The selected shipment could not be verified. Choose your actual shipment or remove the attachment.')
        setLooked({owner,row:actual})
      })
      .catch(e=>{if(!c.signal.aborted)setLookupError(e instanceof Error?e.message:'Could not verify the selected shipment.')})
      .finally(()=>{if(!c.signal.aborted)setLooking(false)})
    return()=>c.abort()
  },[owner,value,resolved])
  useEffect(()=>{onVerified(selected)},[selected,onVerified])
  const options=[...new Map([...(selected?[selected]:[]),...rows].map(r=>[r.id,r])).values()]
  return <fieldset disabled={disabled} className="min-w-0 rounded-xl border border-border p-3 space-y-3">
    <legend className="px-1 text-sm font-semibold">{t('Related seller shipment (optional)')}</legend>
    <p className="text-xs text-muted-foreground">{t('Choose one of your actual shipments. The ticket records that shipment and its parent order; no delivery or payment status is changed.')}</p>
    <div className="space-y-1"><label htmlFor="seller-shipment-search" className="text-sm font-medium">{t('Find your shipment')}</label>
      <div className="flex flex-wrap gap-2">
        <Input id="seller-shipment-search" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();setQuery(search.trim())}}} placeholder={t('Order number or shipment reference')} className="min-w-0 flex-1 min-h-11"/>
        <Button type="button" variant="outline" className="min-h-11" onClick={()=>setQuery(search.trim())}>{t('Search')}</Button>
      </div>
    </div>
    {loading&&<p role="status" className="text-xs text-muted-foreground">{t('Loading your shipments…')}</p>}
    {error&&<div role="alert" className="text-sm text-destructive space-y-2"><p>{t(error)}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>void list()}>{t('Retry')}</Button></div>}
    {looking&&<p role="status" className="text-xs text-muted-foreground">{t('Verifying selected shipment…')}</p>}
    {lookupError&&<p role="alert" className="text-sm text-destructive">{t(lookupError)}</p>}
    <label className="block space-y-1 text-sm"><span>{t('Choose related shipment')}</span>
      <select value={selected?.id??''} className="w-full min-w-0 max-w-full min-h-11 rounded-lg border border-input bg-background text-sm px-2" onChange={e=>{const row=options.find(r=>r.id===e.target.value)??null;if(row)setLooked({owner,row});onChange(row)}}>
        <option value="">{t('No specific shipment attached')}</option>
        {options.map(r=><option key={r.id} value={r.id}>{r.orderNumber} · {r.id} ({t(r.status)})</option>)}
      </select>
    </label>
    {selected&&<div className="rounded-lg border bg-muted/40 p-3 space-y-1 text-xs break-words" data-selected-shipment-id={selected.id}>
      <p>{t('Recorded order number')}: <strong>{selected.orderNumber}</strong></p>
      <p className="break-all">{t('Related order reference')}: {selected.orderId}</p>
      <p className="break-all">{t('Related shipment reference')}: {selected.id}</p>
    </div>}
    {value&&<Button type="button" variant="outline" className="min-h-11" onClick={()=>onChange(null)}>{t('Remove shipment attachment')}</Button>}
    {page?.hasMore&&<Button type="button" variant="outline" className="min-h-11 w-full" disabled={loading||loadingMore} onClick={()=>void list(page.nextCursor)}>{t(loadingMore?'Loading…':'Load more shipments')}</Button>}
    {!loading&&!error&&!rows.length&&<p className="text-sm text-muted-foreground">{t('No matching shipments')}</p>}
  </fieldset>
}
