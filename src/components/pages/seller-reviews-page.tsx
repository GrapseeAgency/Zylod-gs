'use client'

import React,{useCallback,useEffect,useRef,useState} from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {AccountGate} from '@/components/shared/account-gate'
import {Button} from '@/components/ui/button'
import {PageLoader} from '@/components/ui/page-loader'
import {useRealtimeRoom} from '@/hooks/use-realtime-room'
import {ArrowLeft,MessageSquare,RefreshCw,Star} from 'lucide-react'
import type {SellerReviewRow,SellerReviewSummary,SellerReviewPagination} from '@/components/reviews/seller-review-view'

type Kind='all'|'product'|'store'
type View={owner:string|null;kind:Kind;rows:SellerReviewRow[];summary:SellerReviewSummary|null;pagination:SellerReviewPagination|null;loading:boolean;loadingMore:boolean;error:string}
const initial=(kind:Kind,owner:string|null=null):View=>({owner,kind,rows:[],summary:null,pagination:null,loading:true,loadingMore:false,error:''})
const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
const action='min-h-11 whitespace-normal text-sm font-semibold rounded-xl'

export function SellerReviewsPage(){
  const {navigate,goBack}=useNavigationStore(),{t,language}=useWebLocale()
  const {isAuthenticated,user}=useAuthStore()
  const allowed=Boolean(isAuthenticated&&(user?.userType==='supplier'||user?.userType==='admin'))
  const [kind,setKind]=useState<Kind>('all'),[view,setView]=useState<View>(()=>initial('all'))
  const [notice,setNotice]=useState(false)
  const seq=useRef(0),busy=useRef(false)
  const current=useRef({kind,owner:user?.id});current.current={kind,owner:user?.id}
  const load=useCallback(async(append=false,pagination?:SellerReviewPagination|null)=>{
    if(!allowed||!user?.id||(append&&busy.current))return
    const id=++seq.current,target=user.id
    busy.current=true
    if(append)setView(old=>({...old,loadingMore:true,error:''}))
    else{setView(initial(kind,target));setNotice(false)}
    try{
      const query=new URLSearchParams({kind,limit:'30'})
      if(append&&pagination?.nextCursor)query.set('cursor',pagination.nextCursor)
      else query.set('page',String(append?(pagination?.page??1)+1:1))
      const r=await fetch('/api/supplier/reviews?'+query,{credentials:'include'})
      const j=await r.json().catch(()=>null)
      if(id!==seq.current||current.current.owner!==target||current.current.kind!==kind)return
      if(!r.ok||!j?.success||!Array.isArray(j.data?.reviews))throw Error(j?.error||'Could not load seller reviews.')
      const next:SellerReviewRow[]=j.data.reviews
      // Before the additive filtered API, the bounded fallback is explicitly
      // recent only, never a claim to have searched the entire combined feed.
      const rows=j.pagination?next:kind==='all'?next:next.filter(row=>row.kind===kind)
      setView(old=>{
        const previous=append&&old.kind===kind&&old.owner===target?old.rows:[]
        const seen=new Set(previous.map(row=>row.kind+':'+row.id))
        const added=rows.filter(row=>{const k=row.kind+':'+row.id;if(seen.has(k))return false;seen.add(k);return true})
        return {owner:target,kind,rows:[...previous,...added],summary:j.data,pagination:j.pagination??null,loading:false,loadingMore:false,error:''}
      })
    }catch(e){if(id===seq.current&&current.current.owner===target&&current.current.kind===kind)setView(old=>({...old,owner:target,kind,loading:false,loadingMore:false,error:e instanceof Error?e.message:'Could not load seller reviews.'}))}
    finally{if(id===seq.current&&current.current.owner===target&&current.current.kind===kind)busy.current=false}
  },[allowed,user?.id,kind])
  useEffect(()=>{busy.current=false;setView(initial(kind,user?.id??null));void load();return()=>{seq.current++}},[load,kind])
  const state=view.kind===kind&&view.owner===(user?.id??null)?view:initial(kind,user?.id??null)
  // Preserve the existing actual seller review room; no fabricated live
  // state. A new event offers a refresh rather than replacing an older page.
  const room=allowed&&state.rows[0]?.supplierId?'seller:'+state.rows[0].supplierId:null
  useRealtimeRoom(room?[room]:[],{onEvent:message=>{if(message.event==='supplier:reviewed')setNotice(true)}})
  const hasMore=Boolean(state.pagination&&(state.pagination.hasMore??state.pagination.page<state.pagination.totalPages))
  const date=(value:string)=>Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{day:'numeric',month:'short',year:'numeric'}).format(new Date(value)):t('Date not recorded')
  if(!allowed)return <AccountGate title="Supplier account required" message="Seller reviews are linked to the supplier profile that received them."/>
  return <main className="w-full max-w-3xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 space-y-4 text-foreground">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" onClick={goBack} aria-label={t('Back')} className="min-w-11 min-h-11 rounded-xl shrink-0"><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div><h1 className="text-xl sm:text-2xl font-black">{t('Seller reviews')}</h1><p className="text-sm text-muted-foreground">{t('Actual product and store reviews of your supplier profile.')}</p></div>
    </div>
    {state.summary&&<section className="grid gap-3 sm:grid-cols-2" aria-label={t('All recorded review summaries')}>
      <div className={card}><h2 className="text-sm font-semibold text-muted-foreground">{t('Product review summary')}</h2><p className="text-2xl font-black text-primary">{state.summary.totalReviews?state.summary.averageRating.toFixed(1):'—'}<span className="text-sm text-muted-foreground"> /5</span></p><p className="text-sm">{t('Recorded product reviews')}: {state.summary.totalReviews}</p></div>
      <div className={card}><h2 className="text-sm font-semibold text-muted-foreground">{t('Store review summary')}</h2><p className="text-2xl font-black text-primary">{state.summary.storeTotalReviews?state.summary.storeAverageRating.toFixed(1):'—'}<span className="text-sm text-muted-foreground"> /5</span></p><p className="text-sm">{t('Recorded store reviews')}: {state.summary.storeTotalReviews}</p></div>
    </section>}
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2 justify-between"><h2 className="font-bold">{t('Review history')}</h2><Button variant="outline" onClick={()=>void load()} className={action}><RefreshCw aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Refresh reviews')}</Button></div>
      {notice&&<p role="status" className="text-sm text-primary font-medium">{t('A new supplier review event was received. Refresh to check the latest records.')}</p>}
      <div className="grid grid-cols-3 gap-2">
        {(['all','product','store'] as const).map(k=><Button key={k} variant={kind===k?'default':'outline'} onClick={()=>setKind(k)} aria-pressed={kind===k} className={action}>{t(k==='all'?'All reviews':k==='product'?'Product reviews':'Store reviews')}</Button>)}
      </div>
      {state.pagination?<p role="status" className="text-sm text-muted-foreground">{t('Loaded matching reviews')}: {state.rows.length} / {state.pagination.total}</p>:!state.loading&&<p className="text-sm text-muted-foreground">{t('Showing recorded recent reviews (up to 50).')}</p>}
    </section>
    {state.loading&&<PageLoader className="min-h-[20vh]"/>}
    {state.error&&<div role="alert" className="rounded-2xl p-4 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 space-y-2 text-sm"><p>{t(state.error)}</p><Button variant="outline" className={action} onClick={()=>void load(state.rows.length>0,state.pagination)}>{t('Retry')}</Button></div>}
    {!state.loading&&!state.error&&!state.rows.length&&<section className={card}><p className="font-semibold">{t('No matching seller reviews recorded.')}</p></section>}
    {state.rows.map(row=><article key={row.kind+':'+row.id} data-seller-review-id={row.id} className={card+' break-words'}>
      <div className="flex flex-wrap justify-between items-start gap-2"><div className="min-w-0"><h2 className="font-bold">{row.buyerName||t('Buyer')}</h2><p className="text-sm text-muted-foreground">{row.kind==='store'?t('Store review'):row.productName||t('Recorded product')}</p><p className="text-xs text-muted-foreground">{date(row.createdAt)}</p></div>
        <div className="space-y-1"><p className="text-sm font-semibold flex items-center gap-1"><Star aria-hidden="true" className="w-4 h-4 text-primary fill-primary"/>{row.rating}/5</p><p className={row.verifiedPurchase?'text-xs text-green-800 dark:text-green-300 font-semibold':'text-xs text-muted-foreground'}>{t(row.verifiedPurchase?'Verified purchase':'Purchase not verified')}</p></div>
      </div>
      {row.comment&&<p className="text-sm leading-relaxed whitespace-pre-wrap">{row.comment}</p>}
      {row.kind==='product'&&row.productId?<div className="border-t pt-3 flex flex-wrap gap-2 justify-between items-center">
        <span className="text-xs text-muted-foreground">{typeof row.replyCount==='number'?t('Recorded replies')+': '+row.replyCount:t('Reply count not recorded')}</span>
        <Button variant="outline" className={action} aria-label={t('Reply to product review')+' '+row.id} onClick={()=>navigate('seller-review-reply',{reviewId:row.id,productId:row.productId!,kind:'product'})}><MessageSquare aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Reply to product review')}</Button>
      </div>:<p className="border-t pt-3 text-xs text-muted-foreground">{t(row.kind==='store'?'Replies are unavailable for store reviews.':'The exact product reference is unavailable.')}</p>}
    </article>)}
    {hasMore&&<Button variant="outline" className={'w-full '+action} disabled={state.loadingMore} onClick={()=>void load(true,state.pagination)}>{t(state.loadingMore?'Loading more…':'Load more reviews')}</Button>}
  </main>
}
export default SellerReviewsPage
