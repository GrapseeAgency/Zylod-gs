'use client'

import React from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
import {PageLoader} from '@/components/ui/page-loader'
import {MessageCircleQuestion} from 'lucide-react'
import {InquiryProductContext,InquiryReplyHistory,type InquiryProductEvidence,type InquiryHistory} from '@/components/inquiry/inquiry-evidence'
import {usePrivateInquiryArchive} from '@/components/inquiry/use-private-inquiry-archive'
import {InquiryArchiveControls} from '@/components/inquiry/archive-controls'

interface BuyerInquiry extends InquiryProductEvidence,InquiryHistory{
 id:string;queryType:string;subject:string;message:string;status:string
 replyMessage:string|null;repliedAt:string|null;createdAt:string
 supplierName:string|null;product?:{id:string;name:string}|null
}

export function BuyerQueriesPage(){
 const {navigate,goBack}=useNavigationStore(),{t}=useWebLocale()
 const archive=usePrivateInquiryArchive<BuyerInquiry>('buyer')
 return <div className="min-h-screen bg-background">
  <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 space-y-4 pb-24 md:pb-8">
   <div className="flex items-start gap-3">
    <Button variant="ghost" size="icon" onClick={goBack} className="min-h-11 min-w-11 md:hidden" aria-label={t('Go back')}>←</Button>
    <div className="min-w-0"><h1 className="font-bold text-xl sm:text-2xl">{t('My private inquiries')}</h1><p className="text-sm text-muted-foreground">{t('Your questions to sellers and their recorded replies. These are separate from public product Q&A and binding orders.')}</p></div>
   </div>
   {!archive.needsAuth&&<InquiryArchiveControls {...archive} loaded={archive.rows.length} onRefresh={()=>void archive.load()}/>}
   {archive.loading?<PageLoader label={t('Loading private inquiries…')}/>:archive.needsAuth?<div className="rounded-xl border bg-card p-6 text-center space-y-3"><p>{t('Sign in to see your private inquiries.')}</p><Button onClick={()=>navigate('login')}>{t('Sign In')}</Button></div>:archive.error?<div className="rounded-xl border bg-card p-4 space-y-2" role="alert"><p className="text-destructive text-sm break-words">{archive.error}</p><Button variant="outline" onClick={()=>void archive.load()}>{t('Retry')}</Button></div>:!archive.rows.length?<div className="rounded-xl border bg-card p-6 text-center space-y-2"><MessageCircleQuestion className="size-8 mx-auto text-muted-foreground"/><h2 className="font-bold">{t('No matching private inquiries')}</h2><p className="text-sm text-muted-foreground">{t('Try another search or use Ask the seller on a store or product page.')}</p></div>:<div className="space-y-3">
   {archive.rows.map(q=><article key={q.id} data-testid="buyer-inquiry-row" data-query-id={q.id} className="rounded-xl border bg-card p-4 sm:p-5 space-y-3 min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-2">
     <div className="min-w-0 flex-1"><h2 className="font-bold text-base break-words">{q.subject}</h2><p className="text-xs text-muted-foreground break-words">{q.supplierName??t('Seller name not recorded')} · {t(q.queryType.replaceAll('_',' '))} · {new Date(q.createdAt).toLocaleString()}</p></div>
     <span className="rounded-full bg-muted border px-3 py-1 text-xs font-semibold">{t(q.status)}</span>
    </div>
    <p className="text-xs text-muted-foreground font-mono break-all">{t('Inquiry reference')}: {q.id}</p>
    <InquiryProductContext data={q} liveName={q.product?.name}/>
    <p className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{q.message}</p>
    {q.replyMessage&&<div className="rounded-lg bg-muted/50 border p-3 space-y-1"><p className="text-xs font-semibold">{t('Latest recorded reply')}</p><p className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{q.replyMessage}</p></div>}
    <InquiryReplyHistory queryId={q.id} role="buyer" initial={q}/>
   </article>)}
   </div>}
   {archive.cursor&&!archive.loading&&<div className="text-center space-y-2">
    {archive.moreError&&<p role="alert" className="text-sm text-destructive break-words">{archive.moreError}</p>}
    <Button variant="outline" className="min-h-11" disabled={archive.loadingMore} onClick={()=>void archive.load(archive.cursor)}>{t(archive.loadingMore?'Loading more…':'Load more inquiries')}</Button>
   </div>}
  </div>
 </div>
}
export default BuyerQueriesPage
