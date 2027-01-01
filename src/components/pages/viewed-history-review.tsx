'use client'
import {useEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog'
export type ViewedSelection={id:string|null;name:string|null}
type Review={ownerId:string;kind:'viewed';scope:'all'|'one';itemId:string|null;recordCount:number;canClear:boolean;reviewKey:string}
const base='/api/buyer/history-review'
export function ViewedHistoryReview({owner,token,selection,select,changed}:{owner:string;token:string|null;selection:ViewedSelection|null;select:(s:ViewedSelection|null)=>void;changed:()=>void}){
 const bn=useWebLocale().language==='bn',t=(a:string,b:string)=>bn?b:a,n=(x:number)=>x.toLocaleString(bn?'bn-BD':'en-BD')
 const [preview,setPreview]=useState<Review|null>(null),[pending,pend]=useState<{key:string;id:string|null}|null>(null),[receipt,show]=useState<number|null>(null),[error,err]=useState(''),[busy,act]=useState(false),[tick,reload]=useState(0)
 const store='zylod:private-view-removal:'+owner,lock=useRef(false),live=useRef(false)
 useEffect(()=>{live.current=true;try{const p=JSON.parse(sessionStorage.getItem(store)||'null');if(p&&(p.id===null||typeof p.id==='string')&&typeof p.key==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(p.key)){pend(p);select({id:p.id,name:null});err('uncertain')}}catch{/* no pending original */}return()=>{live.current=false}},[select,store])
 const scope=selection?.id?'one':'all',itemId=selection?.id??null,open=Boolean(selection),q=new URLSearchParams({kind:'viewed',scope,...(itemId?{itemId}:{})}).toString()
 useEffect(()=>{if(!open||pending||receipt!==null)return
  const a=new AbortController();setPreview(null);err('');const headers:Record<string,string>=token?{Authorization:'Bearer '+token}:{}
  fetch(base+'?'+q,{credentials:'include',headers,signal:a.signal,cache:'no-store'}).then(async r=>{const j=await r.json();if(!r.ok||j.data?.ownerId!==owner||j.data.itemId!==itemId||j.data.kind!=='viewed'||j.data.scope!==scope)throw Error();if(!a.signal.aborted)setPreview(j.data)}).catch(()=>{if(!a.signal.aborted)err('changed')})
  return()=>a.abort()
 },[open,owner,token,q,itemId,scope,pending,receipt,tick])
 async function file(recover:boolean){if(lock.current||!selection||!recover&&!preview?.canClear||recover&&!pending)return;const p=pending??{id:itemId,key:crypto.randomUUID()}
  act(true);lock.current=true;err('')
  try{if(!recover){sessionStorage.setItem(store,JSON.stringify(p));pend(p)}const r=await fetch(recover?base+'?'+q:base,{method:recover?'GET':'POST',credentials:'include',cache:'no-store',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Idempotency-Key':p.key,'Content-Type':'application/json'},...(!recover?{body:JSON.stringify({ownerId:owner,kind:'viewed',scope,itemId,reviewKey:preview!.reviewKey})}:{})}),j=await r.json();if(!live.current)return
   if(!r.ok){if(recover&&r.status===404){err('missing');return}if((r.status===409||r.status===404)&&!recover){sessionStorage.removeItem(store);pend(null);setPreview(null);err('changed');return}throw Error()}
   if(j.data?.ownerId!==owner||j.data.kind!=='viewed'||j.data.scope!==scope||j.data.itemId!==itemId||!Number.isInteger(j.data.removedCount))throw Error()
   sessionStorage.removeItem(store);pend(null);show(j.data.removedCount);changed()
  }catch{if(live.current)err('uncertain')}finally{lock.current=false;if(live.current)act(false)}}
 function close(){if(pending||busy)return;show(null);setPreview(null);err('');select(null)}
 if(!selection)return null
 return <Dialog open onOpenChange={v=>{if(!v)close()}}><DialogContent data-viewed-review className="max-h-[85dvh] overflow-y-auto"><DialogTitle>{itemId?t('Remove this view?','এই দেখার রেকর্ড সরাবেন?'):t('Clear all account viewing history?','অ্যাকাউন্টের সব দেখার ইতিহাস মুছবেন?')}</DialogTitle><DialogDescription>{t('Only your private viewing records are removed. Saved products, cart and orders are unaffected. Clearing all includes records whose listings are no longer published.','শুধু আপনার ব্যক্তিগত দেখার রেকর্ড সরবে। সংরক্ষিত পণ্য, কার্ট বা অর্ডার বদলাবে না। সব মুছলে আর প্রকাশিত নয় এমন পণ্যের রেকর্ডও সরবে।')}</DialogDescription>
 {selection.name&&<strong className="break-words">{selection.name}</strong>}{receipt!==null?<p data-viewed-original role="status">{t('Removed at filing: ','তখন সরানো হয়েছে: ')}{n(receipt)}</p>:<>{preview&&<p>{t('Reviewed records: ','পর্যালোচনার রেকর্ড: ')}{n(preview.recordCount)}</p>}{preview?.canClear&&!pending&&<Button data-viewed-confirm disabled={busy} onClick={()=>void file(false)}>{t('Confirm removal','মোছা নিশ্চিত করুন')}</Button>}
 {error&&<p role="alert">{error==='missing'?t('No original is recorded. Nothing was resubmitted.','মূল রসিদ নেই। আবার জমা দেওয়া হয়নি।'):error==='changed'?t('The selected view changed. Review again.','নির্বাচিত রেকর্ড বদলেছে। আবার পর্যালোচনা করুন।'):t('Removal not confirmed. Check the original.','মোছা নিশ্চিত নয়। মূল রসিদ দেখুন।')}</p>}{pending&&<Button data-viewed-recover disabled={busy} onClick={()=>void file(true)}>{t('Check original removal','মোছার মূল রসিদ দেখুন')}</Button>}{(error==='missing'||error==='changed')&&<Button variant="outline" disabled={busy} onClick={()=>{if(error==='missing'){sessionStorage.removeItem(store);pend(null)}reload(v=>v+1)}}>{t('Review again','আবার পর্যালোচনা করুন')}</Button>}</>}
 <Button data-viewed-close variant="outline" disabled={busy||Boolean(pending)} onClick={close}>{t('Close','বন্ধ করুন')}</Button></DialogContent></Dialog>
}
