'use client'
import React,{useEffect,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {reviewMediaKind} from './review-draft'

/** Uploaded videos remain video controls rather than broken image tags. */
export function ReviewMediaPreview({url,kind,className=''}:{url:string;kind?:'image'|'video';className?:string}){
  const {t}=useWebLocale()
  const [failed,setFailed]=useState(false)
  useEffect(()=>setFailed(false),[url])
  if(failed)return <div className={'bg-muted flex items-center justify-center text-xs text-muted-foreground text-center p-2 '+className} role="status">{t('Attachment unavailable')}</div>
  return (kind??reviewMediaKind(url))==='video'
    ? <video src={url} controls preload="metadata" playsInline onError={()=>setFailed(true)} aria-label={t('Review video')} className={'object-contain bg-muted '+className}/>
    : <img src={url} alt={t('Review attachment')} loading="lazy" onError={()=>setFailed(true)} className={'object-cover bg-muted '+className}/>
}
