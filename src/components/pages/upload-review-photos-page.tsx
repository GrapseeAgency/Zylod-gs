'use client'

import React,{useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {PageLoader} from '@/components/ui/page-loader'
import {AccountGate} from '@/components/shared/account-gate'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {useReviewListing} from '@/components/reviews/use-review-listing'
import {useReviewDraft,validateReviewMediaFile,REVIEW_MEDIA_LIMIT,REVIEW_MEDIA_ACCEPT,isDraftMedia,type ReviewMedia} from '@/components/reviews/review-draft'
import {ReviewMediaPreview} from '@/components/reviews/review-media-preview'
import {ArrowLeft,UploadCloud,X} from 'lucide-react'

export function UploadReviewPhotosPage({pageParams:props}:{pageParams?:Record<string,string>}){
  const {navigate,pageParams:storeParams}=useNavigationStore()
  const {isAuthenticated,user}=useAuthStore()
  const {t}=useWebLocale()
  const params=props??storeParams??{},productId=params.productId||params.id||''
  const {listing,loading,error:listingError,retry}=useReviewListing(productId)
  const state=useReviewDraft(isAuthenticated&&user?.userType==='buyer'?user.id:null,productId)
  const [uploading,setUploading]=useState(false),[error,setError]=useState('')
  const busy=useRef(false),input=useRef<HTMLInputElement>(null)
  const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
  const action='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'
  async function upload(files:File[]){
    if(!listing||!state.ready||state.storageError||busy.current||!files.length)return
    const room=REVIEW_MEDIA_LIMIT-state.draft.media.length
    if(files.length>room){setError('Choose only the remaining attachment slots.');return}
    const invalid=files.map(validateReviewMediaFile).find(Boolean)
    if(invalid){setError(invalid);return}
    busy.current=true;setUploading(true);setError('')
    try{
      for(const file of files){
        if(!state.isCurrent())return
        const form=new FormData();form.append('file',file);form.append('productId',productId)
        const r=await fetch('/api/uploads/review-media',{method:'POST',credentials:'include',body:form})
        const j=await r.json().catch(()=>null)
        if(!state.isCurrent())return
        if(!r.ok||!j?.success){setError(j?.error||'Media upload failed. Retry the file.');break}
        const m:ReviewMedia={url:j.data?.url,kind:file.type.startsWith('video/')?'video':'image'}
        if(!isDraftMedia(m)){setError('The upload response did not contain a supported attachment.');break}
        if(!state.update(old=>({...old,media:[...old.media,m].slice(0,REVIEW_MEDIA_LIMIT)}))){
          setError('Could not save the uploaded attachment to this browser draft.');break
        }
      }
    }catch{if(state.isCurrent())setError('Could not verify the upload response. Retry only files not shown in the draft.')}
    finally{busy.current=false;setUploading(false)}
  }
  if(!isAuthenticated||user?.userType!=='buyer')return <AccountGate title="Sign in as a buyer to upload review attachments" message="Media attachments are stored in your exact product review draft in this browser."/>
  if(!productId||listingError)return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center"><section className={card}><h1 className="font-bold text-lg">{t(productId?'Could not verify this product listing.':'Open this from a product')}</h1><p className="text-sm text-muted-foreground">{listingError||t('Choose an actual product before attaching media.')}</p>{listingError&&<Button className={'w-full '+action} onClick={()=>void retry()}>{t('Retry')}</Button>}<Button className={'w-full '+action} variant="outline" onClick={()=>navigate('home')}>{t('Browse Products')}</Button></section></main>
  if(loading||!listing||!state.ready)return <PageLoader className="min-h-[50vh]"/>
  const media=state.draft.media
  return <main className="w-full max-w-2xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={()=>navigate('write-review',{productId})} disabled={uploading||state.storageError} aria-label={t('Back to review draft')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0"><h1 className="text-xl sm:text-2xl font-black">{t('Add review attachments')}</h1><p className="text-sm text-muted-foreground break-words">{listing.name}</p></div>
    </div>
    <section className={card}>
      <h2 className="font-bold">{t('Upload actual photos or videos')}</h2>
      <p className="text-sm text-muted-foreground">{t('Up to five files per review. JPEG, PNG, WebP and GIF images up to 5 MB; MP4, WebM and MOV videos up to 50 MB.')}</p>
      <input type="file" ref={input} multiple accept={REVIEW_MEDIA_ACCEPT} aria-label={t('Choose review attachment files')} className="sr-only" tabIndex={-1} disabled={uploading||state.storageError||media.length>=REVIEW_MEDIA_LIMIT} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void upload(files)}}/>
      <Button type="button" variant="outline" onClick={()=>input.current?.click()} disabled={uploading||state.storageError||media.length>=REVIEW_MEDIA_LIMIT} className={'w-full '+action}><UploadCloud aria-hidden="true" className="w-5 h-5 mr-1"/>{t(uploading?'Uploading…':'Choose files')}</Button>
      <p role="status" className="text-sm text-muted-foreground">{t(uploading?'Uploading files. The draft changes only after an actual upload response.':'Uploaded files are saved in this product draft. Nothing is published as a review until you submit it.')}</p>
      {media.length>=REVIEW_MEDIA_LIMIT&&<p className="text-sm font-medium">{t('Five attachment slots are filled.')}</p>}
      {state.storageError&&<div role="alert" className="rounded-xl p-3 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 text-sm space-y-2"><p>{t('Draft storage is unavailable. Keep this page open to avoid losing changes.')}</p><Button type="button" variant="outline" className={action} onClick={()=>state.update(old=>old)}>{t('Retry saving draft')}</Button></div>}
      {error&&<p role="alert" className="rounded-xl p-3 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 text-sm break-words">{t(error)}</p>}
    </section>
    <section className={card}>
      <h2 className="font-bold">{t('Review attachments')} ({media.length}/{REVIEW_MEDIA_LIMIT})</h2>
      {media.length?<div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">{media.map(m=><div key={m.url} className="rounded-xl border border-border overflow-hidden min-w-0">
        <ReviewMediaPreview url={m.url} kind={m.kind} className="w-full aspect-square max-h-48"/>
        <Button variant="ghost" disabled={uploading} className={'w-full '+action} onClick={()=>state.update(old=>({...old,media:old.media.filter(x=>x.url!==m.url)}))}><X aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Remove from draft')}</Button>
      </div>)}</div>:<p className="text-sm text-muted-foreground">{t('No uploaded attachments in this draft.')}</p>}
    </section>
    <Button className={'w-full '+action} onClick={()=>navigate('write-review',{productId})} disabled={uploading||state.storageError}>{t('Back to review draft')}</Button>
  </main>
}
export default UploadReviewPhotosPage
