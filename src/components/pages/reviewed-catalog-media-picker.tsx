'use client'
import {useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {PRODUCT_IMAGE_TYPES,PRODUCT_VIDEO_TYPES,PRODUCT_IMAGE_MAX_MB,PRODUCT_VIDEO_MAX_MB} from '@/lib/product-media-contract'
type Asset={ownerId:string;supplierProfileId:string;assetId:string;url:string;type:'image'|'video';mime:string;sizeBytes:number;inputSizeBytes:number;filedAt:string;listingAttached:false;source:string;processing:string}
const family=(type:string)=>type==='video'?'videos':'products'
export function ReviewedCatalogMediaPicker({onReady,videoLimit}:{onReady:(v:Asset)=>void;videoLimit:boolean}){
 const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token)
 const bn=useWebLocale().language==='bn',t=(a:string,b:string)=>bn?b:a
 const [file,choose]=useState<File|null>(null),[consent,agree]=useState(false),[key,pending]=useState<string|null>(null),[receipt,original]=useState<Asset|null>(null)
 const [busy,setBusy]=useState(false),[missing,notFound]=useState(false),[err,fail]=useState(''),live=useRef(true),lock=useRef(false),input=useRef<HTMLInputElement>(null)
 const slot='zylod:product-media-original:'+owner
 useEffect(()=>{live.current=true;try{pending(sessionStorage.getItem(slot))}catch{fail('ORIGINAL_STORAGE_UNAVAILABLE')}return()=>{live.current=false}},[slot])
 const valid=(x:Asset|undefined):x is Asset=>!!x&&x.ownerId===owner&&!!x.supplierProfileId&&['image','video'].includes(x.type)&&x.source==='reviewed_public_asset'&&x.listingAttached===false&&x.url==='/uploads/'+family(x.type)+'/'+x.assetId&&!!x.sizeBytes&&!!x.filedAt
 async function act(read:boolean){
  if(!owner||!token||lock.current||(!read&&(!file||!consent||!!key))||(read&&!key))return
  if(!read&&file&&(![...PRODUCT_IMAGE_TYPES,...PRODUCT_VIDEO_TYPES].includes(file.type)||file.size<1||file.size>(file.type.startsWith('video/')?PRODUCT_VIDEO_MAX_MB:PRODUCT_IMAGE_MAX_MB)*1024*1024)){fail('CATALOG_FILE_TYPE_OR_SIZE');return}
  if(!read&&file?.type.startsWith('video/')&&videoLimit){fail('CATALOG_VIDEO_LIMIT');return}
  const k=key??crypto.randomUUID();lock.current=true;setBusy(true);fail('');notFound(false)
  try{
   if(!read){sessionStorage.setItem(slot,k);if(sessionStorage.getItem(slot)!==k)throw Error('ORIGINAL_STORAGE_UNAVAILABLE');pending(k)}
   const body=new FormData();if(!read&&file)body.append('file',file)
   const r=await fetch('/api/uploads/product-media/'+(read?'receipt':'file'),{method:read?'GET':'POST',credentials:'include',cache:'no-store',headers:{Authorization:'Bearer '+token,'Idempotency-Key':k,...read?{}:{'X-Confirm-Public-Asset':'true'}},...read?{}:{body}}),j=await r.json()
   if(!live.current||useAuthStore.getState().user?.id!==owner)return
   if(!r.ok||!valid(j.data)){
    if(read&&r.status===404&&j.code==='PUBLIC_ASSET_ORIGINAL_NOT_FOUND')notFound(true)
    if(!read&&[400,403,413,415,422,428].includes(r.status)){sessionStorage.removeItem(slot);pending(null)}
    throw Error(j.code||'PUBLIC_ASSET_UNCONFIRMED')
   }
   // Retain the key until the seller explicitly chooses what to do with the
   // asset. Reading/reloading does not insert it into a different listing.
   original(j.data);choose(null);agree(false);if(input.current)input.current.value=''
  }catch(e){if(live.current)fail((e as Error).message)}finally{if(live.current)setBusy(false);lock.current=false}
 }
 function finish(use:boolean){if(use&&(!receipt||receipt.type==='video'&&videoLimit))return;if(use&&receipt)onReady(receipt);sessionStorage.removeItem(slot);pending(null);original(null);notFound(false);fail('');choose(null);agree(false);if(input.current)input.current.value=''}
 const btn='min-h-11 max-w-full rounded-lg border px-3 py-2 text-start disabled:opacity-50'
 return <section data-reviewed-public-media className="rounded-xl border p-3 space-y-3 [overflow-wrap:anywhere]">
  <strong>{t('Public product photos and videos','পণ্যের প্রকাশ্য ছবি ও ভিডিও')}</strong>
  <p className="text-sm">{t('A public file upload is separate from putting the file on this listing. Anyone with the link may open it while your shop is eligible.','প্রকাশ্য ফাইল আপলোড আর পণ্যে ফাইল যোগ করা আলাদা ধাপ। দোকানের অনুমোদন বহাল থাকলে লিংকধারী যে কেউ ফাইল দেখতে পারবেন।')}</p>
  {!key&&<><label className="block">{t('Choose one file','একটি ফাইল বাছুন')}<input data-choose-public-asset ref={input} aria-label={t('Choose product media','পণ্যের ছবি বা ভিডিও বাছুন')} type="file" accept={[...PRODUCT_IMAGE_TYPES,...PRODUCT_VIDEO_TYPES].join(',')} className="block w-full min-h-11 text-sm" disabled={busy} onChange={e=>{choose(e.target.files?.[0]??null);agree(false);fail('')}}/></label>
   <p className="text-xs">{t('JPEG, PNG or WebP up to 5 MiB; MP4 or WebM up to 50 MiB. Photos are normalized without metadata. Original video metadata may be public.','JPEG, PNG বা WebP সর্বোচ্চ ৫ MiB; MP4 বা WebM সর্বোচ্চ ৫০ MiB। ছবির মেটাডেটা বাদ যায়। ভিডিওর মূল মেটাডেটা প্রকাশিত হতে পারে।')}</p>
   {file&&<div data-public-asset-review className="space-y-2 rounded-lg bg-muted p-2"><p>{file.name} · {file.type} · {file.size.toLocaleString(bn?'bn-BD':'en-BD')} {t('bytes','বাইট')}</p><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)} disabled={busy}/>{t('I choose to make this file public.','আমি এই ফাইলটি প্রকাশ্য করতে চাই।')}</label><button data-file-public-asset className={btn} type="button" disabled={busy||!consent} onClick={()=>void act(false)}>{t('Upload public file','প্রকাশ্য ফাইল আপলোড করুন')}</button></div>}</>}
  {key&&!receipt&&<><button data-read-public-asset className={btn} type="button" disabled={busy} onClick={()=>void act(true)}>{t('Read original upload','মূল আপলোডের রেকর্ড দেখুন')}</button>{missing&&<button type="button" className={btn} onClick={()=>finish(false)}>{t('No original found; review another file','মূল রেকর্ড নেই; অন্য ফাইল পর্যালোচনা করুন')}</button>}</>}
  {receipt&&<div data-public-asset-original={receipt.assetId} className="space-y-2"><p>{t('Original public upload. This receipt does not show which listings use it now.','প্রকাশ্য আপলোডের মূল রেকর্ড। ফাইলটি এখন কোন পণ্যে ব্যবহৃত হচ্ছে তা এই রেকর্ড দেখায় না।')}</p><a className="block underline" href={receipt.url} target="_blank" rel="noreferrer">{t('Open this public file','প্রকাশ্য ফাইলটি দেখুন')}</a><p>{receipt.mime} · {receipt.sizeBytes.toLocaleString(bn?'bn-BD':'en-BD')} {t('bytes','বাইট')}</p>
   <button data-use-public-asset className={btn} type="button" disabled={receipt.type==='video'&&videoLimit} onClick={()=>finish(true)}>{t('Use in this draft','এই খসড়ায় ব্যবহার করুন')}</button><button className={btn} type="button" onClick={()=>finish(false)}>{t('Leave unattached','পণ্যে যুক্ত না করেই রাখুন')}</button></div>}
  {err&&<p role="alert" className="text-sm">{err}</p>}
 </section>
}
