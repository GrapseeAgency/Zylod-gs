'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {rfqSku} from '@/lib/rfq-offer'
import {isUsableReviewedPurchaseBasis} from '@/lib/purchase-basis-precondition'
import {sampleItem,type SampleItem} from '@/lib/sample-request-terms'

type Option={id:string;variantName:string;variantValue:string;sku:string|null}
export type ServiceListing={id:string;name:string;sku:string|null;supplierId:string;supplierName:string|null;unit:string;bundleSize:number|null;moq:number|null;variants:Option[]}
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const optionalText=(v:unknown):v is string|null=>v===null||typeof v==='string'
const nonempty=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0
export function parseServiceListing(v:unknown,id:string):ServiceListing|null{
 if(!obj(v)||v.id!==id||!nonempty(v.name)||!nonempty(v.supplierId)||!optionalText(v.sku)||!nonempty(v.unit)||
    !(v.bundleSize===null||typeof v.bundleSize==='number'&&Number.isFinite(v.bundleSize))||
    !isUsableReviewedPurchaseBasis({unit:v.unit,bundleSize:v.bundleSize})||!Array.isArray(v.variants))return null
 const variants:Option[]=[]
 for(const x of v.variants){
  if(!obj(x)||!nonempty(x.id)||!nonempty(x.variantName)||!nonempty(x.variantValue)||!optionalText(x.sku)||variants.some(p=>p.id===x.id))return null
  variants.push({id:x.id,variantName:x.variantName,variantValue:x.variantValue,sku:x.sku})
 }
 return {id,name:v.name,sku:v.sku,supplierId:v.supplierId,supplierName:obj(v.supplier)&&nonempty(v.supplier.companyName)?v.supplier.companyName:null,
  unit:v.unit,bundleSize:v.bundleSize,moq:typeof v.moq==='number'&&Number.isFinite(v.moq)&&v.moq>0?v.moq:null,variants}
}

/** A current, buyer-readable product is the only source of a NEW filing's
 * chosen SKU and pack. It is never used to reconstruct a previous attempt. */
export function useReviewedServiceListing(open:boolean,id:string){
 const [listing,setListing]=useState<ServiceListing|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(false)
 const [generation,setGeneration]=useState(0),seq=useRef(0)
 const reload=useCallback(()=>{seq.current++;setListing(null);setLoading(true);setError(false);setGeneration(x=>x+1)},[])
 useEffect(()=>{
  const token=++seq.current,controller=new AbortController()
  setListing(null);setError(false);setLoading(!!(open&&id))
  if(!open||!id)return
  void (async()=>{
   try{
    const response=await fetch('/api/products/'+encodeURIComponent(id),{credentials:'include',cache:'no-store',signal:controller.signal})
    const j=await response.json().catch(()=>null),current=response.ok&&j?.success?parseServiceListing(j.data,id):null
    if(!current)throw Error()
    if(!controller.signal.aborted&&seq.current===token)setListing(current)
   }catch{if(!controller.signal.aborted&&seq.current===token)setError(true)}
   finally{if(!controller.signal.aborted&&seq.current===token)setLoading(false)}
  })()
  return()=>controller.abort()
 },[open,id,generation])
 return {listing,loading,error,reload}
}
export function reviewedServiceItem(listing:ServiceListing|null,variantId:string):SampleItem|null{
 if(!listing)return null
 const selected=variantId?listing.variants.find(v=>v.id===variantId):null
 if(variantId&&!selected)return null
 const sku=rfqSku(listing,selected)
 return sku?sampleItem(sku,listing.variants.length>0):null
}
export function serviceUnitText(item:{baseUnit:string;unit:string;bundleSize:number|null},bn:boolean):string{
 if(item.bundleSize===null)return item.unit
 // Preserve the actual database quantity, including unusual historic pack digits.
 const count=String(item.bundleSize).replace(/[0-9]/g,c=>bn?'০১২৩৪৫৬৭৮৯'[Number(c)]:c)
 return (bn?'বান্ডিল':'bundle')+' ('+count+' '+item.baseUnit+')'
}
