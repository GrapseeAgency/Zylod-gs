'use client'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'

export type ReviewMedia={url:string;kind:'image'|'video'}
export type ReviewDraft={rating:number;title:string;comment:string;durability:''|'high'|'medium'|'low';media:ReviewMedia[]}
export const REVIEW_MEDIA_LIMIT=5
export const REVIEW_MEDIA_ACCEPT='image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime'
export const emptyReviewDraft=():ReviewDraft=>({rating:0,title:'',comment:'',durability:'',media:[]})

export function reviewMediaKind(url:string):ReviewMedia['kind']|null {
  const path=url.split(/[?#]/,1)[0]
  if(/\.(mp4|webm|mov)$/i.test(path))return 'video'
  if(/\.(jpe?g|png|webp|gif)$/i.test(path))return 'image'
  return null
}
export function isDraftMedia(value:unknown):value is ReviewMedia {
  if(!value||typeof value!=='object')return false
  const m=value as Partial<ReviewMedia>
  return typeof m.url==='string'&&/^\/uploads\/review-media\/[a-zA-Z0-9._-]+$/.test(m.url)&&reviewMediaKind(m.url)===m.kind
}
export function reviewDraftKey(owner:string|null|undefined,productId:string):string|null {
  return owner&&productId?'zylod-review-draft-v2:'+encodeURIComponent(owner)+':'+encodeURIComponent(productId):null
}
function parseDraft(raw:string|null):ReviewDraft {
  const empty=emptyReviewDraft()
  if(!raw)return empty
  try{
    const row=JSON.parse(raw)
    return {
      rating:Number.isInteger(row.rating)&&row.rating>=0&&row.rating<=5?row.rating:0,
      title:typeof row.title==='string'?row.title:'',
      comment:typeof row.comment==='string'?row.comment:'',
      durability:['high','medium','low'].includes(row.durability)?row.durability:'',
      media:Array.isArray(row.media)?row.media.filter(isDraftMedia).slice(0,REVIEW_MEDIA_LIMIT):[],
    }
  }catch{return empty}
}
export function validateReviewMediaFile(file:Pick<File,'type'|'size'>):string|null {
  if(!REVIEW_MEDIA_ACCEPT.split(',').includes(file.type))return 'Unsupported media type.'
  if(file.size<=0)return 'Choose a non-empty file.'
  const megabytes=file.type.startsWith('video/')?50:5
  return file.size>megabytes*1024*1024?file.type.startsWith('video/')?'Videos must be 50 MB or smaller.':'Images must be 5 MB or smaller.':null
}

/** Text and fully returned attachment URLs are scoped to this browser session,
 * explicit buyer and exact listing. Never read the old shared media key.
 * A late upload from another product/account cannot write the current draft. */
export function useReviewDraft(owner:string|null|undefined,productId:string) {
  const key=reviewDraftKey(owner,productId)
  const current=useRef<string|null>(null)
  const entry=useRef<{key:string|null;draft:ReviewDraft}>({key:null,draft:emptyReviewDraft()})
  const [view,setView]=useState<{key:string|null;draft:ReviewDraft}>(()=>({key:null,draft:emptyReviewDraft()}))
  const [storageError,setStorageError]=useState(false)
  useLayoutEffect(()=>{
    current.current=key
    return()=>{if(current.current===key)current.current=null}
  },[key])
  useEffect(()=>{
    let draft=emptyReviewDraft(),error=false
    try{if(key)draft=parseDraft(sessionStorage.getItem(key))}catch{error=true}
    entry.current={key,draft};setView(entry.current);setStorageError(error)
  },[key])
  function update(value:Partial<ReviewDraft>|((old:ReviewDraft)=>ReviewDraft)):boolean {
    if(!key||current.current!==key||entry.current.key!==key)return false
    const draft=typeof value==='function'?value(entry.current.draft):{...entry.current.draft,...value}
    entry.current={key,draft};setView(entry.current)
    try{sessionStorage.setItem(key,JSON.stringify(draft));setStorageError(false);return true}
    catch{setStorageError(true);return false}
  }
  function clear(){
    if(!key||current.current!==key)return
    entry.current={key,draft:emptyReviewDraft()};setView(entry.current)
    try{sessionStorage.removeItem(key);setStorageError(false)}catch{setStorageError(true)}
  }
  return {key,ready:!!key&&view.key===key,draft:view.key===key?view.draft:emptyReviewDraft(),storageError,update,clear,isCurrent:()=>current.current===key}
}
