'use client'

import React,{useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Textarea} from '@/components/ui/textarea'
import {PageLoader} from '@/components/ui/page-loader'
import {AccountGate} from '@/components/shared/account-gate'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import type {SellerReviewRow} from '@/components/reviews/seller-review-view'
import {RecordedReviewReply,type RecordedReply} from '@/components/reviews/recorded-review-reply'
import {ArrowLeft,CheckCircle2,Star} from 'lucide-react'

type Draft={comment:string;retryKey:string;intent:string}
const empty=():Draft=>({comment:'',retryKey:'',intent:''})
const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
const action='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'
export function SellerReviewReplyPage({id,pageParams:props}:{id?:string;pageParams?:Record<string,string>}){
  const {navigate,goBack,pageParams:storeParams}=useNavigationStore(),{t}=useWebLocale()
  const {isAuthenticated,user}=useAuthStore()
  const allowed=Boolean(isAuthenticated&&(user?.userType==='supplier'||user?.userType==='admin'))
  const params=props??storeParams??{},reviewId=params.reviewId||params.id||id||'',productId=params.productId||''
  const [row,setRow]=useState<SellerReviewRow|null>(null),[rowKey,setRowKey]=useState(''),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState('')
  const [draft,setDraft]=useState<Draft>(empty),[storageError,setStorageError]=useState(false)
  const [submitting,setSubmitting]=useState(false),[error,setError]=useState('')
  const [receipt,setReceipt]=useState<{data:RecordedReply;replayed:boolean}|null>(null)
  const active=useRef(''),busy=useRef(false)
  const lookupKey=JSON.stringify([user?.id,reviewId,productId]);active.current=lookupKey
  const load=useCallback(async()=>{
    if(!allowed||!reviewId){setLoading(false);return}
    const key=lookupKey
    setLoading(true);setLoadError('');setRow(null);setRowKey('')
    try{
      const q=new URLSearchParams({reviewId})
      if(productId)q.set('productId',productId)
      const res=await fetch('/api/supplier/reviews?'+q,{credentials:'include'})
      const j=await res.json().catch(()=>null)
      if(active.current!==key)return
      if(!res.ok||!j?.success||!Array.isArray(j.data?.reviews))throw Error(j?.error||'Could not load the exact review.')
      const matches=j.data.reviews.filter((v:SellerReviewRow)=>v.id===reviewId&&(!productId||v.productId===productId))
      if(matches.length!==1)throw Error('Open the exact review from your seller review history.')
      setRow(matches[0]);setRowKey(key)
    }catch(e){if(active.current===key)setLoadError(e instanceof Error?e.message:'Could not load the exact review.')}
    finally{if(active.current===key)setLoading(false)}
  },[allowed,lookupKey,productId,reviewId])
  useEffect(()=>{setReceipt(null);setError('');setDraft(empty());setSubmitting(false);busy.current=false;void load()},[load])
  const scope=rowKey===lookupKey&&row?.kind==='product'&&!!row.productId&&!!user?.id?'zylod-seller-reply-v1:'+encodeURIComponent(user.id)+':'+encodeURIComponent(row.productId)+':'+encodeURIComponent(row.id):''
  const [readyScope,setReadyScope]=useState('')
  useEffect(()=>{
    setReadyScope('');setStorageError(false)
    if(!scope)return
    let saved=empty()
    try{
      const raw=sessionStorage.getItem(scope)
      if(raw){const value=JSON.parse(raw);if(typeof value.comment==='string')saved.comment=value.comment
        if(typeof value.intent==='string'&&typeof value.retryKey==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(value.retryKey)){saved.intent=value.intent;saved.retryKey=value.retryKey}
      }
    }catch{setStorageError(true)}
    setDraft(saved);setReadyScope(scope)
  },[scope])
  function save(next:Draft){
    setDraft(next)
    try{if(scope)sessionStorage.setItem(scope,JSON.stringify(next));setStorageError(false)}catch{setStorageError(true)}
  }
  function resetDraft(){
    setDraft(empty())
    try{if(scope)sessionStorage.removeItem(scope);setStorageError(false)}catch{setStorageError(true)}
  }
  function change(comment:string){
    const keep=comment.trim()===draft.intent
    save({comment,retryKey:keep?draft.retryKey:'',intent:keep?draft.intent:''})
  }
  async function submit(e:React.FormEvent){
    e.preventDefault()
    if(!row||row.kind!=='product'||!row.productId||row.id!==reviewId||!scope||readyScope!==scope||!draft.comment.trim()||busy.current)return
    const current=lookupKey,comment=draft.comment.trim()
    const key=draft.retryKey&&draft.intent===comment?draft.retryKey:crypto.randomUUID()
    save({comment:draft.comment,retryKey:key,intent:comment});busy.current=true;setSubmitting(true);setError('')
    try{
      const response=await fetch('/api/products/'+encodeURIComponent(row.productId)+'/reviews',{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':key},
        body:JSON.stringify({replyToId:row.id,comment}),
      })
      const j=await response.json().catch(()=>null)
      if(active.current!==current)return
      if(response.ok&&j?.success&&j.data?.id&&j.data?.replyToId===row.id){
        setReceipt({data:j.data,replayed:j.replayed===true});resetDraft()
      }else if(response.status===409&&j?.existingReplyId){
        setError(t('A prior reply reference was returned. No new reply is confirmed.')+' '+j.existingReplyId)
      }else setError(j?.error||t('Could not verify the reply response. Retry the same draft.'))
    }catch{if(active.current===current)setError(t('Could not verify the reply response. Retry the same draft.'))}
    finally{if(active.current===current){busy.current=false;setSubmitting(false)}}
  }
  if(!allowed)return <AccountGate title="Seller sign-in required" message="Review replies belong to your actual supplier profile."/>
  if(!reviewId||loadError)return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center"><section className={card}>
    <h1 className="font-bold text-lg">{t('Open the exact review from your seller review history.')}</h1>
    {loadError&&<p role="alert" className="text-sm text-muted-foreground break-words">{t(loadError)}</p>}
    {loadError&&<Button variant="outline" className={'w-full '+action} onClick={()=>void load()}>{t('Retry')}</Button>}
    <Button className={'w-full '+action} onClick={()=>navigate('seller-reviews')}>{t('Back to seller reviews')}</Button>
  </section></main>
  if(loading||!row||rowKey!==lookupKey)return <PageLoader className="min-h-[50vh]"/>
  const available=row.kind==='product'&&!!row.productId
  return <main className="w-full max-w-2xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start"><Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button><div><h1 className="text-xl sm:text-2xl font-black">{t('Reply to product review')}</h1><p className="text-sm text-muted-foreground">{t('Reply to the exact recorded review of your product.')}</p></div></div>
    <section data-seller-reply-target={row.id} className={card}>
      <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold break-words min-w-0">{row.productName||t('Store review')}</h2><span className="text-sm font-semibold flex items-center gap-1"><Star aria-hidden="true" className="w-4 h-4 text-primary fill-primary"/>{row.rating}/5</span></div>
      <p className="text-sm font-medium">{row.buyerName||t('Buyer')}</p>
      <p className="text-xs text-muted-foreground">{t(row.verifiedPurchase?'Verified purchase':'Purchase not verified')}</p>
      {row.comment&&<p className="text-sm whitespace-pre-wrap break-words">{row.comment}</p>}
      <p className="text-xs text-muted-foreground font-mono break-all">{t('Review reference')}: {row.id}</p>
      {typeof row.replyCount==='number'&&<p className="text-sm text-muted-foreground">{t('Recorded replies')}: {row.replyCount}</p>}
    </section>
    {!available?<section className={card}><p className="font-semibold">{t(row.kind==='store'?'Replies are unavailable for store reviews.':'The exact product reference is unavailable.')}</p></section>:receipt?<section role="status" className={card}>
      <h2 className="font-bold flex gap-2 items-center"><CheckCircle2 aria-hidden="true" className="w-5 h-5 text-emerald-600"/>{t(receipt.replayed?'Previous reply receipt retrieved':'Reply recorded')}</h2>
      <p className="text-xs text-muted-foreground font-mono break-all">{t('Reply reference')}: {receipt.data.id}</p>
      <RecordedReviewReply reply={receipt.data}/>
      <Button variant="outline" onClick={()=>{setReceipt(null);resetDraft()}} className={'w-full '+action}>{t('Write another reply')}</Button>
    </section>:readyScope===scope?<form className={card} onSubmit={submit}>
      <label htmlFor="seller-reply-comment" className="text-sm font-semibold">{t('Your public reply')}</label>
      <Textarea id="seller-reply-comment" value={draft.comment} onChange={e=>change(e.target.value)} rows={5} disabled={submitting} className="text-base rounded-xl"/>
      <p className="text-xs text-muted-foreground">{t('This reply will appear on the actual product review. It does not change the review rating.')}</p>
      {storageError&&<p role="alert" className="text-sm text-amber-800 dark:text-amber-200">{t('Draft storage is unavailable. Keep this page open to avoid losing changes.')}</p>}
      {error&&<p role="alert" className="text-sm p-3 rounded-xl bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 break-words">{error}</p>}
      <Button type="submit" className={'w-full '+action} disabled={submitting||!draft.comment.trim()}>{t(submitting?'Posting…':'Post public reply')}</Button>
    </form>:<PageLoader className="min-h-[20vh]"/>}
    <div className="grid sm:grid-cols-2 gap-2"><Button variant="outline" className={action} onClick={()=>navigate('seller-reviews')}>{t('Back to seller reviews')}</Button>{available&&<Button variant="outline" className={action} onClick={()=>navigate('product-reviews',{productId:row.productId!})}>{t('View product reviews')}</Button>}</div>
  </main>
}
export default SellerReviewReplyPage
