'use client'
import React from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {ReviewMediaPreview} from './review-media-preview'
import {reviewMediaKind} from './review-draft'

export type PublicReviewAuthor={role:string;displayName:string|null;companyName:string|null}
export type RecordedReply={
  id:string;author?:PublicReviewAuthor|null;comment:string|null;images?:string[];createdAt:string
  buyer?:{name?:string|null;businessName?:string|null;buyerProfile?:{fullName?:string|null;businessName?:string|null}|null}
}
export function recordedAuthorName(author:PublicReviewAuthor|null|undefined,buyer:RecordedReply['buyer']):string|null {
  return author?.displayName||author?.companyName||buyer?.name||buyer?.buyerProfile?.fullName||buyer?.businessName||buyer?.buyerProfile?.businessName||null
}
export function RecordedReviewReply({reply}:{reply:RecordedReply}){
  const {t,language}=useWebLocale()
  const role=reply.author?.role
  const roleLabel=t(role==='supplier'?'Supplier reply':role==='buyer'?'Buyer reply':role==='admin'?'Admin reply':'Recorded reply')
  const name=recordedAuthorName(reply.author,reply.buyer)
  const company=reply.author?.companyName
  const date=Number.isFinite(Date.parse(reply.createdAt))?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{day:'numeric',month:'short',year:'numeric'}).format(new Date(reply.createdAt)):t('Date not recorded')
  const media=Array.isArray(reply.images)?reply.images.filter((v):v is string=>typeof v==='string'&&!!v.trim()):[]
  return <article data-recorded-reply-id={reply.id} className="space-y-1.5 border-t border-border first:border-t-0 first:pt-0 pt-3 break-words">
    <p className="text-xs font-semibold text-foreground">{roleLabel}{name?' · '+name:''}{company&&company!==name?' · '+company:''}</p>
    <p className="text-xs text-muted-foreground">{date}</p>
    {reply.comment&&<p className="text-sm whitespace-pre-wrap text-foreground break-words">{reply.comment}</p>}
    {!!media.length&&<div className="flex flex-wrap gap-2">{media.map((url,i)=><ReviewMediaPreview key={i} url={url} className={'rounded-xl border border-border '+(reviewMediaKind(url)==='video'?'w-40 h-28':'w-24 h-24')}/>)}</div>}
  </article>
}
