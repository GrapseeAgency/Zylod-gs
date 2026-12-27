'use client'

import React,{useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {PageLoader} from '@/components/ui/page-loader'
import {AccountGate} from '@/components/shared/account-gate'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {RatingPicker} from '@/components/reviews/rating-picker'
import {useReviewDraft,REVIEW_MEDIA_LIMIT,type ReviewDraft} from '@/components/reviews/review-draft'
import {useReviewListing} from '@/components/reviews/use-review-listing'
import {ReviewMediaPreview} from '@/components/reviews/review-media-preview'
import {ArrowLeft,Camera,CheckCircle2,Package,X} from 'lucide-react'

export function WriteReviewPage({pageParams:props}:{pageParams?:Record<string,string>}){
  const {navigate,goBack,pageParams:storeParams}=useNavigationStore()
  const {isAuthenticated,user}=useAuthStore()
  const {t}=useWebLocale()
  const params=props??storeParams??{},productId=params.productId||params.id||''
  const {listing,loading,error:listingError,retry}=useReviewListing(productId)
  const draftState=useReviewDraft(isAuthenticated&&user?.userType==='buyer'?user.id:null,productId)
  const {draft,update,ready,storageError}=draftState
  const [submitting,setSubmitting]=useState(false),[error,setError]=useState('')
  const [receipt,setReceipt]=useState<{key:string;id:string;verifiedPurchase:boolean|null;existing:boolean}|null>(null)
  const busy=useRef(false)
  const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
  const action='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'
  const canSubmit=ready&&!!listing&&draft.rating>=1&&Boolean(draft.title.trim()||draft.comment.trim())&&!submitting
  async function submit(e:React.FormEvent){
    e.preventDefault();if(!canSubmit||busy.current||!draftState.key)return
    const key=draftState.key
    busy.current=true;setSubmitting(true);setError('')
    try{
      const response=await fetch('/api/reviews',{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({productId,rating:draft.rating,title:draft.title.trim(),comment:draft.comment.trim(),...(draft.durability?{durability:draft.durability}:{}),images:draft.media.map(m=>m.url)}),
      })
      const json=await response.json().catch(()=>null)
      if(!draftState.isCurrent())return
      if(response.ok&&json?.success&&json.data?.id){
        setReceipt({key,id:json.data.id,verifiedPurchase:typeof json.data.verifiedPurchase==='boolean'?json.data.verifiedPurchase:null,existing:false});draftState.clear()
      }else if(response.status===409&&json?.existingReviewId){
        // The existing ID does not prove this draft was published or establish
        // its verified-purchase flag. Keep the draft for the buyer's records.
        setReceipt({key,id:json.existingReviewId,verifiedPurchase:null,existing:true})
      }else setError(json?.error||'Could not verify the review response. Check the product reviews before submitting again.')
    }catch{if(draftState.isCurrent())setError('Could not verify the review response. Check the product reviews before submitting again.')}
    finally{busy.current=false;setSubmitting(false)}
  }
  if(!isAuthenticated||user?.userType!=='buyer')return <AccountGate title="Sign in as a buyer to write a review" message="Product reviews belong to the buyer account that submits them."/>
  if(!productId||listingError)return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center"><section className={card}>
    <h1 className="font-bold text-lg">{t(productId?'Could not verify this product listing.':'Open this from a product')}</h1>
    <p className="text-sm text-muted-foreground break-words">{listingError||t('Choose an actual product before writing a review.')}</p>
    {listingError&&<Button onClick={()=>void retry()} className={'w-full '+action}>{t('Retry')}</Button>}
    <Button variant="outline" className={'w-full '+action} onClick={()=>navigate('home')}>{t('Browse Products')}</Button>
  </section></main>
  if(loading||!listing||!ready)return <PageLoader className="min-h-[50vh]"/>
  const result=receipt?.key===draftState.key?receipt:null
  return <main className="w-full max-w-2xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div><h1 className="text-xl sm:text-2xl font-black">{t('Write a product review')}</h1><p className="text-sm text-muted-foreground">{t('Share an honest experience with this exact listing.')}</p></div>
    </div>
    <section className={card+' flex gap-3 items-start'}>
      <div className="w-14 h-14 shrink-0 rounded-xl bg-muted flex items-center justify-center overflow-hidden">{listing.thumbnailUrl?<img src={listing.thumbnailUrl} alt="" className="w-full h-full object-cover"/>:<Package aria-hidden="true" className="w-5 h-5 text-muted-foreground"/>}</div>
      <div className="min-w-0 break-words"><h2 className="font-bold">{listing.name}</h2>{listing.supplier?.companyName&&<p className="text-sm text-muted-foreground">{listing.supplier.companyName}</p>}{listing.sku&&<p className="text-xs text-muted-foreground">SKU: {listing.sku}</p>}</div>
    </section>
    {result?<section className={card} role="status">
      <h2 className="font-bold flex gap-2 items-center">{!result.existing&&<CheckCircle2 aria-hidden="true" className="w-5 h-5 text-emerald-600"/>}{t(result.existing?'Existing product review found':'Review recorded')}</h2>
      <p className="text-sm text-muted-foreground">{result.existing?t('An earlier review is recorded for this product. This response does not establish that the current draft was published.'):t(result.verifiedPurchase===true?'Verified purchase':result.verifiedPurchase===false?'Purchase not verified':'Purchase evidence not returned')}</p>
      <p className="text-xs font-mono break-all">{t('Review reference')}: {result.id}</p>
      <Button className={'w-full '+action} onClick={()=>navigate('product-reviews',{productId})}>{t('View product reviews')}</Button>
      {result.existing&&<Button variant="outline" className={'w-full '+action} onClick={()=>setReceipt(null)}>{t('Return to draft')}</Button>}
    </section>:<form className="space-y-4" onSubmit={submit}>
      <section className={card}>
        <RatingPicker name="review-rating" label={t('Overall product rating')} value={draft.rating} disabled={submitting} onChange={rating=>update({rating})}/>
        <p className="text-xs text-muted-foreground">{t('Choose a rating before submitting. Purchase verification is determined by the recorded order history, not by this form.')}</p>
      </section>
      <section className={card}>
        <div className="space-y-1.5"><label htmlFor="review-headline" className="text-sm font-semibold">{t('Review headline (optional)')}</label><Input id="review-headline" value={draft.title} onChange={e=>update({title:e.target.value})} disabled={submitting} className="min-h-11 text-base rounded-xl"/></div>
        <div className="space-y-1.5"><label htmlFor="review-comment" className="text-sm font-semibold">{t('Review details (optional if headline provided)')}</label><Textarea id="review-comment" value={draft.comment} onChange={e=>update({comment:e.target.value})} disabled={submitting} rows={4} className="text-base rounded-xl"/></div>
        <div className="space-y-1.5"><label htmlFor="review-durability" className="text-sm font-semibold">{t('Durability (optional)')}</label>
          <select id="review-durability" value={draft.durability} onChange={e=>update({durability:e.target.value as ReviewDraft['durability']})} disabled={submitting} className="w-full min-h-11 rounded-xl border border-input bg-background px-3 text-sm">
            <option value="">{t('Not specified')}</option><option value="high">{t('High')}</option><option value="medium">{t('Medium')}</option><option value="low">{t('Low')}</option>
          </select>
        </div>
      </section>
      <section className={card}>
        <h2 className="font-bold">{t('Review attachments')} ({draft.media.length}/{REVIEW_MEDIA_LIMIT})</h2>
        {draft.media.length>0&&<div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">{draft.media.map(m=><div key={m.url} className="rounded-xl border border-border overflow-hidden min-w-0">
          <ReviewMediaPreview url={m.url} kind={m.kind} className="w-full aspect-square max-h-40"/>
          <Button type="button" variant="ghost" disabled={submitting} className={'w-full '+action} onClick={()=>update(old=>({...old,media:old.media.filter(x=>x.url!==m.url)}))}><X aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Remove from draft')}</Button>
        </div>)}</div>}
        <Button type="button" variant="outline" disabled={submitting||storageError||draft.media.length>=REVIEW_MEDIA_LIMIT} className={'w-full '+action} onClick={()=>navigate('upload-review-photos',{productId})}><Camera aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Add photos or video')}</Button>
        <p className="text-xs text-muted-foreground">{t('Uploaded files are attachments to your draft, not published reviews.')}</p>
      </section>
      {storageError&&<div role="alert" className="rounded-xl p-3 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 text-sm space-y-2"><p>{t('Draft storage is unavailable. Keep this page open to avoid losing changes.')}</p><Button type="button" variant="outline" className={action} onClick={()=>update(old=>old)}>{t('Retry saving draft')}</Button></div>}
      {error&&<p role="alert" className="rounded-xl p-3 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 text-sm break-words" >{t(error)}</p>}
      <Button type="submit" disabled={!canSubmit} className={'w-full '+action}>{t(submitting?'Submitting…':'Publish product review')}</Button>
      <p className="text-xs text-muted-foreground">{t('Provide a rating and a headline or written details. Your draft is kept on this browser for this product until a review is confirmed.')}</p>
    </form>}
  </main>
}
export default WriteReviewPage
