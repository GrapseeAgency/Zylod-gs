'use client'
import {useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useCartStore,type CartItemData} from '@/store/cart-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'

type Review={cartItemId:string;productId:string;variantId:string|null;variantName:string|null;variantValue:string|null;variantSku:string|null;productSku:string|null;
  purchasingUnit:string;cartQuantity:number;previousSavedQuantity:number;resultingSavedQuantity:number|null;ready:boolean;reason:string|null;reviewKey:string|null}
const bnReason:Record<string,string>={
  'This listing is no longer available. Your cart was not changed.':'এই পণ্যটি এখন পাওয়া যাচ্ছে না। আপনার কার্ট বদলায়নি।',
  'The current purchasing unit or pack is unavailable. Your cart was not changed.':'বর্তমান ক্রয় একক বা প্যাকের তথ্য নেই। আপনার কার্ট বদলায়নি।',
  'The supplier or exact option for this cart line is unavailable. Your cart was not changed.':'এই কার্ট লাইনের সরবরাহকারী বা নির্দিষ্ট বিকল্পটি এখন পাওয়া যাচ্ছে না। আপনার কার্ট বদলায়নি।',
  'A different option is already saved for this listing. Neither selection was changed.':'এই পণ্যের আরেকটি বিকল্প ইতিমধ্যে সংরক্ষিত। কোনো নির্বাচন বদলায়নি।',
  'The quantities cannot be combined exactly. Neither selection was changed.':'পরিমাণগুলো নির্ভুলভাবে যোগ করা যাচ্ছে না। কোনো নির্বাচন বদলায়নি।',
}
export function CartToShelfControl({item,disabled,locked,onLock,onSaved}:{item:CartItemData;disabled:boolean;locked:boolean;onLock:(b:boolean)=>void;onSaved:()=>void}){
  const {language}=useWebLocale(),t=(e:string,b:string)=>language==='bn'?b:e
  const [review,setReview]=useState<Review|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
  const working=useRef(false)
  const go=async(action:'preview'|'confirm')=>{
    if(working.current||disabled||(action==='confirm'&&!review?.reviewKey))return
    const buyerId=useAuthStore.getState().user?.id;if(!buyerId)return
    working.current=true;setBusy(true);setMessage('')
    if(action==='confirm')onLock(true)
    try{
      const res=await fetch('/api/cart/'+encodeURIComponent(item.id)+'/save-for-later',{method:'POST',credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(action==='preview'?{action}:{action,reviewKey:review!.reviewKey})})
      const j=await res.json().catch(()=>null)
      if(useAuthStore.getState().user?.id!==buyerId)return
      if(action==='preview'){
        if(!res.ok||!j?.success||j.data?.cartItemId!==item.id)throw Error('preview')
        const v=j.data as Review;setReview(v.ready?v:null)
        if(!v.ready)setMessage((language==='bn'&&v.reason&&bnReason[v.reason])||v.reason||t('This line cannot be saved.','এই লাইনটি সংরক্ষণ করা যাচ্ছে না।'))
        return
      }
      if(res.status===409||res.status===404){
        setReview(null);onLock(false);setMessage(t('The cart or saved selection changed. Review the current line before saving.','কার্ট বা সংরক্ষিত নির্বাচন বদলেছে। সংরক্ষণের আগে বর্তমান লাইনটি আবার দেখুন।'))
        await useCartStore.getState().syncWithApi(buyerId);return
      }
      const receipt=j?.data
      if(!res.ok||!j?.success||!receipt?.savedItemId||receipt.cartItemId!==item.id||receipt.productId!==review!.productId||receipt.variantId!==review!.variantId||
        receipt.movedQuantity!==review!.cartQuantity||receipt.resultingSavedQuantity!==review!.resultingSavedQuantity||receipt.reviewKey!==review!.reviewKey)throw Error('confirm')
      onSaved();await useCartStore.getState().syncWithApi(buyerId);onLock(false)
    }catch{
      if(action==='confirm')setMessage(t('Save not confirmed. Retry this same confirmation to recover its receipt without adding the quantity twice.','সংরক্ষণ নিশ্চিত নয়। পরিমাণ দুবার যোগ না করে রসিদ ফিরে পেতে একই নিশ্চিতকরণ আবার চেষ্টা করুন।'))
      else{setReview(null);setMessage(t('Could not review this cart line. Please retry.','এই কার্ট লাইনটি পর্যালোচনা করা যায়নি। আবার চেষ্টা করুন।'))}
    }finally{working.current=false;setBusy(false)}
  }
  return <div className="space-y-2">
    {!locked&&<Button type="button" variant="ghost" className="min-h-11 whitespace-normal" disabled={busy||disabled} onClick={()=>void go('preview')}>{t('Save for later','পরে কেনার জন্য রাখুন')}</Button>}
    {review?.ready&&<div className="space-y-2 rounded-lg border p-3 text-sm"><strong>{t('Move this cart line to saved items?','এই কার্ট লাইনটি সংরক্ষিত পণ্যে সরাবেন?')}</strong>
      {(review.variantId||review.productSku)&&<p className="break-words">{[review.variantName,review.variantValue,review.variantSku??review.productSku].filter(Boolean).join(' · ')}</p>}
      <p>{review.previousSavedQuantity} {t('already saved','আগে সংরক্ষিত')} + {review.cartQuantity} {t('from cart','কার্ট থেকে')} = {review.resultingSavedQuantity} {review.purchasingUnit}</p>
      <p>{t('Only this cart line will be removed. No stock or price is reserved.','শুধু এই কার্ট লাইনটি সরবে। মজুত বা দাম সংরক্ষিত হবে না।')}</p>
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy||disabled} onClick={()=>void go('confirm')}>{t('Confirm save','সংরক্ষণ নিশ্চিত করুন')}</Button>
      {!locked&&<Button type="button" variant="outline" disabled={busy} onClick={()=>{setReview(null);setMessage('')}}>{t('Keep in cart','কার্টে রাখুন')}</Button>}</div>
    </div>}{message&&<p role="status" className="text-sm">{message}</p>}
  </div>
}
