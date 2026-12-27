'use client'

import React from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {AccountGate} from '@/components/shared/account-gate'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
import {PageLoader} from '@/components/ui/page-loader'
import {InquiryProductContext,type InquiryProductEvidence} from '@/components/inquiry/inquiry-evidence'
import {usePrivateInquiryArchive} from '@/components/inquiry/use-private-inquiry-archive'
import {InquiryArchiveControls} from '@/components/inquiry/archive-controls'

interface SellerInquiry extends InquiryProductEvidence{
 id:string;buyerName:string;subject:string;lastMessage:string;queryType:string
 productName:string|null;status:string;createdAt:string;replyMessage:string|null
}

export function CustomerQueriesPage(){
 const {navigate,goBack}=useNavigationStore(),{t}=useWebLocale()
 const user=useAuthStore(s=>s.user)
 const archive=usePrivateInquiryArchive<SellerInquiry>('supplier')
 if(user&&user.userType!=='supplier'&&user.userType!=='admin')return <AccountGate title={t('Supplier accounts only')} message={t('Private customer inquiries belong to supplier accounts.')} showBecomeSupplier/>
 if(archive.needsAuth)return <AccountGate title={t('Sign in to view customer queries')} message={t('Customer queries are the private questions buyers sent your store.')} showBecomeSupplier/>
 return <div className="min-h-screen bg-background">
  <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-4 pb-24 md:pb-8">
   <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="flex items-start gap-2">
     <Button variant="ghost" size="icon" onClick={goBack} className="min-h-11 min-w-11 md:hidden" aria-label={t('Go back')}>←</Button>
     <div><h1 className="text-xl sm:text-2xl font-bold">{t('Private customer inquiries')}</h1><p className="text-sm text-muted-foreground">{t('Review your store’s own buyer questions and recorded responses.')}</p></div>
    </div>
    <Button variant="outline" className="min-h-11" onClick={()=>navigate('customer-rfq-inbox')}>{t('View RFQ Inbox')}</Button>
   </div>
   <InquiryArchiveControls {...archive} loaded={archive.rows.length} onRefresh={()=>void archive.load()}/>
   {archive.loading?<PageLoader label={t('Loading private inquiries…')}/>:archive.error?<div className="rounded-xl border p-4 space-y-2" role="alert"><p className="text-sm text-destructive break-words">{archive.error}</p><Button variant="outline" onClick={()=>void archive.load()}>{t('Retry')}</Button></div>:!archive.rows.length?<div className="rounded-xl border bg-card text-center p-6 space-y-2"><h2 className="font-bold">{t('No matching private inquiries')}</h2><p className="text-sm text-muted-foreground">{t('Try a different search or status.')}</p></div>:<div className="space-y-3">
   {archive.rows.map(q=><article key={q.id} data-testid="seller-inquiry-row" data-query-id={q.id} className="rounded-xl border bg-card p-4 sm:p-5 min-w-0 space-y-2">
     <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex-1 min-w-0"><h2 className="font-bold break-words">{q.subject}</h2><p className="text-xs text-muted-foreground break-words">{q.buyerName} · {t(q.queryType.replaceAll('_',' '))} · {new Date(q.createdAt).toLocaleString()}</p></div>
      <span className="rounded-full border bg-muted px-3 py-1 text-xs font-bold">{t(q.status)}</span>
     </div>
     <p className="text-xs font-mono text-muted-foreground break-all">{t('Inquiry reference')}: {q.id}</p>
     <InquiryProductContext data={q} liveName={q.productName}/>
     <p className="text-sm break-words line-clamp-3">{q.lastMessage}</p>
     <a href={'/?page=customer-query-detail&id='+encodeURIComponent(q.id)} onClick={e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();navigate('customer-query-detail',{id:q.id})}}} className="inline-flex min-h-11 items-center rounded-lg border border-primary/40 px-3 text-primary font-semibold text-sm">{t('Open inquiry')}</a>
   </article>)}
   </div>}
   {archive.cursor&&!archive.loading&&<div className="text-center space-y-2">
    {archive.moreError&&<p className="text-sm text-destructive break-words" role="alert">{archive.moreError}</p>}
    <Button variant="outline" className="min-h-11" disabled={archive.loadingMore} onClick={()=>void archive.load(archive.cursor)}>{t(archive.loadingMore?'Loading more…':'Load more inquiries')}</Button>
   </div>}
  </div>
 </div>
}
export default CustomerQueriesPage
