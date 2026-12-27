'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
type Listing={id:string;name:string;thumbnailUrl?:string|null;sku?:string|null;supplier?:{companyName?:string|null}|null}
export function useReviewListing(productId:string) {
  const active=useRef(productId);active.current=productId
  const [listing,setListing]=useState<Listing|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('')
  const load=useCallback(async()=>{
    setLoading(true);setError('')
    try{
      if(!productId){setListing(null);return}
      const r=await fetch('/api/products/'+encodeURIComponent(productId),{credentials:'include'})
      const j=await r.json().catch(()=>null)
      if(active.current!==productId)return
      if(!r.ok||!j?.success||j.data?.id!==productId)throw Error(j?.error||'Could not verify this product listing.')
      setListing(j.data)
    }catch(e){if(active.current===productId){setError(e instanceof Error?e.message:'Could not verify this product listing.');setListing(null)}}
    finally{if(active.current===productId)setLoading(false)}
  },[productId])
  useEffect(()=>{setListing(null);void load()},[load])
  return {listing:listing?.id===productId?listing:null,loading,error,retry:load}
}
