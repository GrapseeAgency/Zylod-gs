'use client'

import React,{useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {PageLoader} from '@/components/ui/page-loader'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {useReviewListing} from '@/components/reviews/use-review-listing'
import {ReviewMediaPreview} from '@/components/reviews/review-media-preview'
import {RecordedReviewReply,recordedAuthorName,type PublicReviewAuthor} from '@/components/reviews/recorded-review-reply'
import {reviewMediaKind} from '@/components/reviews/review-draft'
import {ArrowLeft,Flag,Package,Star} from 'lucide-react'

type Review={id:string;author?:PublicReviewAuthor|null;rating:number;comment:string|null;images?:string[];verifiedPurchase:boolean;createdAt:string;buyer?:{name?:string|null;businessName?:string|null;businessType?:string|null};replies?:Review[]}
type Summary={avgRating:number;totalReviews:number;ratingDistribution?:{rating:number;count:number;percentage:number}[]}
type Pagination={page:number;limit:number;total:number;totalPages:number;hasMore?:boolean;nextCursor?:string|null}
type Archive={key:string;rows:Review[];summary:Summary|null;pagination:Pagination|null;loading:boolean;loadingMore:boolean;error:string}
const empty=(key:string):Archive=>({key,rows:[],summary:null,pagination:null,loading:true,loadingMore:false,error:''})
const pageLimit=10
const dateLabel=(value:string,language:string)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{day:'numeric',month:'short',year:'numeric'}).format(new Date(value)):null

export function ProductReviewsPage({pageParams:props}:{pageParams?:Record<string,string>}){
  const {navigate,goBack,pageParams:storeParams}=useNavigationStore()
  const {t,language}=useWebLocale()
  const params=props??storeParams??{},productId=params.productId||params.id||''
  const {listing,loading:listingLoading,error:listingError,retry:retryListing}=useReviewListing(productId)
  const [verified,setVerified]=useState(false),[withMedia,setWithMedia]=useState(false)
  const [rating,setRating]=useState(''),[sort,setSort]=useState('newest')
  const key=JSON.stringify([productId,verified,withMedia,rating,sort])
  const current=useRef(key);current.current=key
  const [archive,setArchive]=useState<Archive>(()=>empty(key))
  const sequence=useRef(0),busy=useRef(false)
  const view=archive.key===key?archive:empty(key)
  const requestPage=useCallback(async(append=false,pagination?:Pagination|null)=>{
    if(!productId)return
    if(append&&busy.current)return
    const seq=++sequence.current
    busy.current=true
    if(append)setArchive(old=>({...old,loadingMore:true,error:''}))
    else setArchive(empty(key))
    try{
      const query=new URLSearchParams({limit:String(pageLimit),sortBy:sort})
      if(verified)query.set('verified','true')
      if(withMedia)query.set('withMedia','true')
      if(rating)query.set('rating',rating)
      if(append&&pagination?.nextCursor)query.set('cursor',pagination.nextCursor)
      else query.set('page',String(append?(pagination?.page??1)+1:1))
      const r=await fetch('/api/products/'+encodeURIComponent(productId)+'/reviews?'+query,{credentials:'include'})
      const j=await r.json().catch(()=>null)
      if(seq!==sequence.current||current.current!==key)return
      if(!r.ok||!j?.success||!Array.isArray(j.data?.reviews)||!j.data?.summary||!j.pagination)throw Error(j?.error||'Could not load product reviews.')
      const next:Review[]=j.data.reviews.filter((row:Review)=>row&&typeof row.id==='string'&&row.id)
      setArchive(old=>{
        const previous=append&&old.key===key?old.rows:[]
        const known=new Set(previous.map(row=>row.id))
        return {key,rows:[...previous,...next.filter(row=>{if(known.has(row.id))return false;known.add(row.id);return true})],summary:j.data.summary,pagination:j.pagination,loading:false,loadingMore:false,error:''}
      })
    }catch(e){if(seq===sequence.current&&current.current===key)setArchive(old=>({...old,key,loading:false,loadingMore:false,error:e instanceof Error?e.message:'Could not load product reviews.'}))}
    finally{if(seq===sequence.current&&current.current===key)busy.current=false}
  },[key,productId,rating,sort,verified,withMedia])
  useEffect(()=>{busy.current=false;if(listing?.id===productId)void requestPage();return()=>{sequence.current++}},[requestPage,listing?.id,productId])

  const action='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'
  const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
  const hasMore=Boolean(view.pagination&&(view.pagination.hasMore??view.pagination.page<view.pagination.totalPages))
  const total=view.pagination?.total
  function reset(){setRating('');setVerified(false);setWithMedia(false);setSort('newest')}
  if(!productId||listingError)return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center"><section className={card}>
    <h1 className="font-bold text-lg">{t(productId?'Could not verify this product listing.':'Open this from a product')}</h1>
    <p className="text-sm text-muted-foreground">{listingError||t('Choose an actual product to view its reviews.')}</p>
    {listingError&&<Button onClick={()=>void retryListing()} className={'w-full '+action}>{t('Retry')}</Button>}
    <Button variant="outline" className={'w-full '+action} onClick={()=>navigate('home')}>{t('Browse Products')}</Button>
  </section></main>
  if(listingLoading||!listing)return <PageLoader className="min-h-[50vh]"/>
  return <main className="w-full max-w-3xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0"><h1 className="text-xl sm:text-2xl font-black">{t('Product reviews')}</h1><p className="text-sm text-muted-foreground">{t('All recorded reviews and their actual purchase evidence.')}</p></div>
    </div>
    <section className={card}>
      <div className="flex gap-3 items-start">
        <div className="w-14 h-14 shrink-0 rounded-xl bg-muted flex items-center justify-center overflow-hidden">{listing.thumbnailUrl?<img src={listing.thumbnailUrl} alt="" className="w-full h-full object-cover"/>:<Package aria-hidden="true" className="w-5 h-5 text-muted-foreground"/>}</div>
        <div className="min-w-0 break-words"><h2 className="font-bold">{listing.name}</h2>{listing.supplier?.companyName&&<p className="text-sm text-muted-foreground">{listing.supplier.companyName}</p>}{listing.sku&&<p className="text-xs text-muted-foreground">SKU: {listing.sku}</p>}</div>
      </div>
      {view.summary&&<div className="border-t pt-3 space-y-2">
        <div className="flex flex-wrap items-baseline gap-2"><p className="font-black text-3xl text-primary">{view.summary.totalReviews?view.summary.avgRating.toFixed(1):'—'}<span className="text-sm font-medium text-muted-foreground"> /5</span></p><p className="text-sm text-muted-foreground">{t('Total recorded reviews')}: {view.summary.totalReviews}</p></div>
        {(view.summary.ratingDistribution??[]).slice().sort((a,b)=>b.rating-a.rating).map(row=><div key={row.rating} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs">
          <span>{row.rating} <Star aria-hidden="true" className="inline w-3 h-3 text-primary fill-primary"/></span>
          <div className="h-2 rounded-full bg-muted overflow-hidden"><div className="bg-primary h-full rounded-full" style={{width:Math.max(0,Math.min(100,row.percentage))+'%'}}/></div><span className="tabular-nums">{row.count}</span>
        </div>)}
        <p className="text-xs text-muted-foreground">{t('Rating summary covers all recorded product reviews, not just the current filter.')}</p>
      </div>}
      <div className="grid gap-2 sm:grid-cols-2"><Button variant="outline" onClick={()=>navigate('product-detail',{productId})} className={action}>{t('Back to Product')}</Button><Button onClick={()=>navigate('write-review',{productId})} className={action}>{t('Write a product review')}</Button></div>
    </section>
    <section className={card}>
      <div className="flex flex-wrap gap-2 items-center justify-between"><h2 className="font-bold">{t('Filter reviews')}</h2><Button variant="outline" onClick={reset} className={action}>{t('Reset filters')}</Button></div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="min-h-11 flex gap-2 items-center rounded-xl border border-border px-3 py-2 text-sm"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>{t('Verified purchases only')}</label>
        <label className="min-h-11 flex gap-2 items-center rounded-xl border border-border px-3 py-2 text-sm"><input type="checkbox" checked={withMedia} onChange={e=>setWithMedia(e.target.checked)}/>{t('With media')}</label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><label htmlFor="review-filter-rating" className="font-semibold text-sm">{t('Rating filter')}</label><select id="review-filter-rating" value={rating} onChange={e=>setRating(e.target.value)} className="min-h-11 w-full rounded-xl bg-background border border-input px-3 text-sm">
          <option value="">{t('All ratings')}</option>{[5,4,3,2,1].map(n=><option key={n} value={n}>{t(n===1?'1 star':n+' stars')}</option>)}
        </select></div>
        <div className="space-y-1.5"><label htmlFor="review-sort" className="font-semibold text-sm">{t('Sort reviews')}</label><select id="review-sort" value={sort} onChange={e=>setSort(e.target.value)} className="min-h-11 w-full rounded-xl bg-background border border-input px-3 text-sm">
          <option value="newest">{t('Newest first')}</option><option value="highest">{t('Highest rating first')}</option><option value="lowest">{t('Lowest rating first')}</option>
        </select></div>
      </div>
      <p className="text-xs text-muted-foreground">{t('With media means the review contains a recorded attachment reference. Individual attachments may be unavailable.')}</p>
    </section>
    <section className="space-y-3" aria-label={t('Matching product reviews')}>
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="font-bold">{t('Matching product reviews')}</h2>
        {total!==undefined&&<p role="status" className="text-sm text-muted-foreground">{t('Loaded matching reviews')}: {view.rows.length} / {total}</p>}
      </div>
      {view.loading?<PageLoader className="min-h-[20vh]"/>:null}
      {view.error&&<div role="alert" className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900 dark:bg-red-950 dark:text-red-200 space-y-2 text-sm break-words">
        <p>{t(view.error)}</p><Button variant="outline" onClick={()=>void requestPage(view.rows.length>0,view.pagination)} className={action}>{t('Retry')}</Button>
      </div>}
      {!view.loading&&!view.error&&!view.rows.length&&<div className={card}><p className="font-semibold">{t(view.summary?.totalReviews?'No reviews match these filters':'No reviews recorded for this product')}</p><p className="text-sm text-muted-foreground">{t(view.summary?.totalReviews?'Change or reset the filters to see other reviews.':'You can write an honest review of this listing.')}</p></div>}
      {view.rows.map(row=>{
        const media=Array.isArray(row.images)?row.images.filter((url):url is string=>typeof url==='string'&&!!url.trim()):[]
        return <article key={row.id} data-public-review-id={row.id} className={card+' break-words'}>
          <div className="flex flex-wrap justify-between items-start gap-2">
            <div className="min-w-0"><p className="font-bold">{recordedAuthorName(row.author,row.buyer)||t('Buyer')}</p>{(row.author?.companyName||row.buyer?.businessName)&&(row.author?.companyName||row.buyer?.businessName)!==recordedAuthorName(row.author,row.buyer)&&<p className="text-sm text-muted-foreground">{row.author?.companyName||row.buyer?.businessName}</p>}
              <p className="text-xs text-muted-foreground">{dateLabel(row.createdAt,language)||t('Date not recorded')}</p>
            </div>
            <div className="space-y-1 flex flex-col items-start sm:items-end text-sm"><span className="font-semibold flex items-center gap-1"><Star aria-hidden="true" className="w-4 h-4 text-primary fill-primary"/>{row.rating}/5</span>
              <span className={row.verifiedPurchase?'text-green-800 dark:text-green-300 text-xs font-semibold':'text-xs text-muted-foreground'}>{t(row.verifiedPurchase?'Verified purchase':'Purchase not verified')}</span>
            </div>
          </div>
          {row.comment&&<p className="text-sm leading-relaxed whitespace-pre-wrap">{row.comment}</p>}
          {!!media.length&&<div className="flex flex-wrap gap-2">
            {media.map((url,i)=><ReviewMediaPreview key={i} url={url} className={'rounded-xl border border-border '+(reviewMediaKind(url)==='video'?'w-40 h-28':'w-24 h-24')}/>)}
          </div>}
          {Array.isArray(row.replies)&&row.replies.length>0&&<div className="rounded-xl border border-border bg-muted/40 p-3 space-y-3">
            <h3 className="text-sm font-semibold">{t('Recorded replies')}</h3>
            {row.replies.map(reply=><RecordedReviewReply key={reply.id} reply={reply}/>)}
          </div>}
          <div className="pt-2 border-t border-border flex flex-wrap items-center gap-2">
            <Button variant="outline" className={action} aria-label={t('Report issue to support for review')+' '+row.id} onClick={()=>navigate('submit-ticket',{reviewId:row.id,productId})}><Flag aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Report issue to support')}</Button>
            <span className="text-xs text-muted-foreground">{t('Opens a ticket form. Nothing is submitted yet.')}</span>
          </div>
        </article>
      })}
      {hasMore&&<Button variant="outline" className={'w-full '+action} disabled={view.loadingMore} onClick={()=>void requestPage(true,view.pagination)}>{t(view.loadingMore?'Loading more…':'Load more reviews')}</Button>}
      <p className="text-xs text-muted-foreground text-center">{t('Helpful voting is not available.')}</p>
    </section>
  </main>
}
export default ProductReviewsPage
