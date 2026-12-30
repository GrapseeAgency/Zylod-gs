'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { BellRing, Check } from 'lucide-react'
import { useWebLocale } from '@/lib/web-locale'
import { useAuthStore } from '@/store/auth-store'

interface BackInStockButtonProps {
  productId:string; productName:string; stockQuantity:number
  variantId?:string|null; variantLabel?:string|null; variantStock?:number|null
  className?:string; onRequireLogin?:()=>void; onSubscribed?:()=>void
}
export function BackInStockButton(props:BackInStockButtonProps) {
  const owner=useAuthStore(s=>s.user?.id)
  const quantity=props.variantId?props.variantStock:props.stockQuantity
  if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity>0)return null
  return <WatchAction key={JSON.stringify([owner,props.productId,props.variantId??null])} {...props}/>
}
function WatchAction({productId,productName,variantId,variantLabel,className,onRequireLogin,onSubscribed}:BackInStockButtonProps){
  const {t}=useWebLocale()
  const token=useAuthStore(s=>s.token)
  const [state,setState]=useState<'idle'|'busy'|'watching'>('idle')
  const [error,setError]=useState('')
  const label=variantId?(variantLabel||t('Selected variant')):productName
  async function subscribe() {
    if(state!=='idle')return
    setState('busy');setError('')
    try {
      const res=await fetch('/api/stock-alerts',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({productId,...(variantId?{variantId}:{})})})
      const data=await res.json().catch(()=>null)
      if((res.status===201&&data?.success&&data.data?.productId===productId&&(data.data.variantId??null)===(variantId??null))||(res.status===409&&data?.code==='watch_already_active')){
        setState('watching');onSubscribed?.();return
      }
      if(res.status===401){onRequireLogin?.()}
      else setError(res.status===409&&data?.code==='already_in_stock'?'Stock has changed. Reopen the listing to see current availability.':'The watch was not confirmed. Check your watches or retry.')
    }catch{setError('The watch was not confirmed. Check your watches or retry.')}
    setState('idle')
  }
  return <div><Button variant="outline" className={className} disabled={state!=='idle'} onClick={()=>void subscribe()}>
    {state==='watching'?<Check aria-hidden className="w-4 h-4 mr-2"/>:<BellRing aria-hidden className="w-4 h-4 mr-2"/>}
    {t(state==='watching'?'Restock watch active':state==='busy'?'Setting watch…':'Watch for restock')}: {label}
  </Button>{error&&<p role="alert" className="mt-1 text-sm text-destructive">{t(error)}</p>}</div>
}
