'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useWebLocale } from '@/lib/web-locale'

export type SellerQuoteListing={
  id:string;supplierId:string;name:string;sku:string|null;unit:string;bundleSize:number|null;moq:number
  stockQuantity:number;isActive:boolean;isApproved:boolean
  variants:{id:string;variantName:string;variantValue:string;sku:string|null;stockQuantity:number}[]
}
export type PublicQuoteListing=SellerQuoteListing & {
  supplier:{companyName:string};category:{slug:string};basePrice:number;currency:string;thumbnailUrl:string|null
}
const empty=<T,>()=>({rows:[] as T[],ids:[] as string[],next:null as string|null})
export function useSellerQuoteCatalog(scope:string,selected:string[],onlySelected=false){
  return useQuoteCatalogPage<SellerQuoteListing>(scope,selected,onlySelected,null)
}
export function useBuyerQuoteCatalog(open:boolean,supplierId=''){
  return useQuoteCatalogPage<PublicQuoteListing>(open?'public':'',[],false,supplierId)
}
function useQuoteCatalogPage<T extends SellerQuoteListing>(scope:string,selected:string[],onlySelected:boolean,publicSupplier:string|null){
  const [query,setQuery]=useState(''),[retry,setRetry]=useState(0)
  const [history,setHistory]=useState({scope:'',trail:[] as string[]})
  const trailScope=JSON.stringify([scope,publicSupplier,query.trim()]),trail=history.scope===trailScope?history.trail:[]
  const setTrail=(entries:string[])=>setHistory({scope:trailScope,trail:entries})
  const [data,setData]=useState(()=>empty<T>()),[settled,setSettled]=useState(''),[failed,setFailed]=useState(false)
  const after=trail.at(-1)||'', pinned=JSON.stringify([...new Set(selected.filter(Boolean))].sort())
  const key=JSON.stringify([scope,publicSupplier,query.trim(),after,pinned,onlySelected,retry])
  useEffect(()=>{
    if(!scope)return
    const controller=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const params=new URLSearchParams()
        if(query.trim())params.set('q',query.trim())
        if(after)params.set('after',after)
        if(onlySelected)params.set('onlySelected','1')
        for(const id of JSON.parse(pinned) as string[])params.append('selected',id)
        if(publicSupplier)params.set('supplierId',publicSupplier)
        const endpoint=publicSupplier===null?'/api/supplier/rfqs/offer-catalog':'/api/rfq/catalog'
        const res=await fetch(endpoint+'?'+params,{signal:controller.signal,credentials:'include',cache:'no-store'})
        const j=await res.json(), d=j?.data
        if(!res.ok||!j?.success||!Array.isArray(d?.items)||!Array.isArray(d?.pinned)||(d.nextCursor!==null&&typeof d.nextCursor!=='string'))throw Error()
        if(controller.signal.aborted)return
        const rows=new Map<string,T>()
        for(const p of [...d.items,...d.pinned])rows.set(p.id,p)
        setData({rows:[...rows.values()],ids:d.items.map((p:SellerQuoteListing)=>p.id),next:d.nextCursor})
        setFailed(false)
      }catch{if(!controller.signal.aborted)setFailed(true)}
      finally{if(!controller.signal.aborted)setSettled(key)}
    },180)
    return()=>{clearTimeout(timer);controller.abort()}
  },[key,scope,query,after,pinned,onlySelected,publicSupplier])
  const loading=!!scope&&key!==settled
  return {
    rows:data.rows,ids:data.ids,query,page:trail.length+1,loading,error:!!scope&&!loading&&failed,
    next:!!data.next,previous:!!trail.length,
    search:(q:string)=>{setQuery(q);setTrail([])},
    forward:()=>{if(data.next&&!loading&&!failed)setTrail([...trail,data.next!])},
    back:()=>setTrail(trail.slice(0,-1)),retry:()=>setRetry(n=>n+1),
    reset:()=>{setQuery('');setTrail([]);setData(empty<T>());setFailed(false);setSettled('')},
    replace:(ids:string[],fresh:T[])=>setData(d=>({...d,rows:[...d.rows.filter(p=>!ids.includes(p.id)),...fresh]})),
  }
}

type SearchControls=Omit<ReturnType<typeof useSellerQuoteCatalog>,'rows'|'replace'>
export function SellerQuoteCatalogSearch({id,model,disabled,buyer=false}:{id:string;model:SearchControls;disabled:boolean;buyer?:boolean}){
  const {t,language}=useWebLocale(), n=(v:number)=>v.toLocaleString(language==='bn'?'bn-BD':'en-US')
  return <div className="space-y-2 min-w-0">
    <Label htmlFor={id}>{t(buyer?'Search catalog products':'Search your approved listings')}</Label>
    <Input id={id} value={model.query} maxLength={200} onChange={e=>model.search(e.target.value)} disabled={disabled} className="min-h-11" placeholder={t('Product name, listing SKU or variant SKU')}/>
    {model.loading?<p role="status" className="text-xs">{t(buyer?'Loading products…':'Loading your approved listings…')}</p>:model.error?
      <div role="alert"><p className="text-xs">{t(buyer?'Could not load the public catalog.':'Could not load your approved catalog.')}</p><Button type="button" variant="outline" disabled={disabled} className="min-h-11" onClick={model.retry}>{t('Retry')}</Button></div>:
      <p aria-live="polite" className="text-xs text-muted-foreground">{t('Catalog page')} {n(model.page)} · {t('Matching listings on this page')}: {n(model.ids.length)}</p>}
    {(model.previous||model.next)&&<div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="min-h-11" onClick={model.back} disabled={disabled||model.loading||!model.previous}>{t('Previous listings')}</Button>
      <Button type="button" variant="outline" className="min-h-11" onClick={model.forward} disabled={disabled||model.error||model.loading||!model.next}>{t('Next listings')}</Button>
    </div>}
  </div>
}
