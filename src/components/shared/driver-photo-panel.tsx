'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {ShipmentHttpError,ShipmentSessionFrame,dhakaDate,readShipment,useShipmentWords} from './shipment-session-frame'

type Filing={id:string;orderId:string;subOrderId:string;assignmentId:string;ordinal:number;note:string;uploadedAt:string;mimeType:'image/jpeg';byteLength:number;width:number;height:number;source:'assigned_driver_photo';signatureRecorded:false;buyerReceipt:false;carrierVerified:false}
type Asset=Filing&{access:{path:string;expiresAt:string;requiresSession:true}|null}
type Index={orderId:string;subOrderId:string;viewerRole:'buyer'|'driver';assignmentId:string|null;capabilities:{canUpload:boolean;reason:string;signatureCaptureAvailable:false};assets:Asset[]}
type Ref={key:string;assignmentId:string}
type Display={id:string;ordinal:number;url:string;expiresAt:number}
const imageTypes=['image/jpeg','image/png','image/webp']
function recorded(x:Filing,o:string,s:string,a?:string){return x?.source==='assigned_driver_photo'&&x.orderId===o&&x.subOrderId===s&&(!a||x.assignmentId===a)&&!!x.id&&x.signatureRecorded===false&&x.buyerReceipt===false&&x.carrierVerified===false&&x.mimeType==='image/jpeg'}
export function DriverPhotoPage({order,sub,expected}:{order:string;sub:string;expected:string}){
 const {w}=useShipmentWords();return <ShipmentSessionFrame {...{order,sub}} title={w('Private shipment photos','চালানের ব্যক্তিগত ছবি')}>{owner=><Photos key={JSON.stringify([owner,order,sub,expected])} {...{owner,order,sub,expected}}/>}</ShipmentSessionFrame>
}
function Photos({owner,order,sub,expected}:{owner:string;order:string;sub:string;expected:string}){
 const {w,language}=useShipmentWords(),base='/api/delivery/orders/'+encodeURIComponent(order)+'/proof',url=base+'?'+new URLSearchParams({subOrderId:sub}),storage='zylod.shipment.photos.v1:'+JSON.stringify([owner,order,sub])
 const [index,setIndex]=useState<Index|null>(null),[readError,setError]=useState(0),[status,say]=useState(''),[busy,wait]=useState(false),[pending,setPending]=useState<Ref|null>(null),[unfiled,setUnfiled]=useState(false),[original,setOriginal]=useState<Filing|null>(null)
 const [file,select]=useState<File|null>(null),[note,edit]=useState(''),[review,reviewing]=useState<string|null>(null),[localPreview,preview]=useState(''),[show,display]=useState<Display|null>(null),alive=useRef(true),lock=useRef(false),seq=useRef(0),lastAssignment=useRef<string|null>(null),field=useRef<HTMLInputElement>(null)
 const clearForm=useCallback(()=>{select(null);edit('');reviewing(null);if(field.current)field.current.value=''},[])
 const load=useCallback(async()=>{const n=++seq.current;display(null)
  try{const x=await readShipment<Index>(url);if(!alive.current||n!==seq.current)return
   if(x.orderId!==order||x.subOrderId!==sub||!Array.isArray(x.assets)||!x.capabilities||x.assets.some(a=>!recorded(a,order,sub)))throw Error()
   if(lastAssignment.current&&lastAssignment.current!==x.assignmentId)clearForm()
   lastAssignment.current=x.assignmentId;setIndex(x);setError(0)
  }catch(e){if(alive.current&&n===seq.current){setIndex(null);setError(e instanceof ShipmentHttpError?e.status:503)}}
 },[url,order,sub,clearForm])
 useEffect(()=>{alive.current=true;try{const p=JSON.parse(localStorage.getItem(storage)??'null');if(typeof p?.key==='string'&&/^[\w-]{16,100}$/.test(p.key)&&typeof p.assignmentId==='string')setPending(p)}catch{}void load();return()=>{alive.current=false;seq.current++}},[load,storage])
 useEffect(()=>{if(!file||!review){preview('');return}const u=URL.createObjectURL(file);preview(u);return()=>URL.revokeObjectURL(u)},[file,review])
 useEffect(()=>{if(!show)return;const timer=setTimeout(()=>{display(null);say('expired')},Math.max(0,show.expiresAt-Date.now()));return()=>{clearTimeout(timer);URL.revokeObjectURL(show.url)}},[show])
 const run=async(f:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;wait(true);try{await f()}finally{lock.current=false;if(alive.current)wait(false)}}
 const accept=(x:Filing)=>{try{localStorage.removeItem(storage)}catch{}setPending(null);setUnfiled(false);setOriginal(x);clearForm();say('recorded')}
 const recover=()=>run(async()=>{if(!pending)return;setUnfiled(false)
  try{const x=await readShipment<Filing>(url,{headers:{'Idempotency-Key':pending.key}});if(!alive.current)return;if(!recorded(x,order,sub,pending.assignmentId))throw Error();accept(x);await load()}
  catch(e){if(alive.current){const no=e instanceof ShipmentHttpError&&e.code==='DRIVER_PHOTO_FILING_NOT_FOUND';say(no?'absent':'unknown');setUnfiled(no)}}})
 const open=(asset:Asset)=>run(async()=>{display(null);say('');const a=asset.access
  if(!a?.requiresSession||!Number.isFinite(Date.parse(a.expiresAt))||Date.parse(a.expiresAt)<=Date.now()){say('expired');return}
  const target=new URL(a.path,location.origin),path=base+'/'+encodeURIComponent(asset.id)+'/content'
  if(target.origin!==location.origin||target.pathname!==path||target.searchParams.get('subOrderId')!==sub||!target.searchParams.get('grant')||target.username||target.password){say('unavailable');return}
  try{const r=await fetch(target,{credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'})
   if(!r.ok){if(alive.current)say([401,403].includes(r.status)?'expired':'unavailable');return}
   if(r.headers.get('content-type')?.split(';')[0]!=='image/jpeg')throw Error()
   const blob=await r.blob();if(!alive.current)return;if(blob.size!==asset.byteLength||Date.parse(a.expiresAt)<=Date.now()){say('expired');return}
   display({url:URL.createObjectURL(blob),id:asset.id,ordinal:asset.ordinal,expiresAt:Date.parse(a.expiresAt)})
  }catch{if(alive.current)say('unavailable')}})
 const can=!!index?.capabilities.canUpload&&(!expected||expected===index.assignmentId)&&(!pending||unfiled&&pending.assignmentId===index.assignmentId)
 const send=()=>run(async()=>{if(!can||!review||!file||!index?.assignmentId||review!==index.assignmentId)return
  const p=pending??{key:crypto.randomUUID(),assignmentId:review}
  try{const s=JSON.stringify(p);localStorage.setItem(storage,s);if(localStorage.getItem(storage)!==s)throw Error()}catch{say('storage');return}
  setPending(p);setUnfiled(false);say('');const form=new FormData();form.set('file',file);form.set('expectedAssignmentId',review);if(note.trim())form.set('note',note.trim())
  try{const x=await readShipment<Filing>(url,{method:'POST',headers:{'Idempotency-Key':p.key},body:form});if(!alive.current)return;if(!recorded(x,order,sub,review)||x.note!==note.trim())throw Error();accept(x);await load()}
  catch(e){if(!alive.current)return
   if(e instanceof ShipmentHttpError&&[400,403,409,413,415,422,429].includes(e.status)&&e.code!=='DRIVER_PHOTO_INTENT_CHANGED'){try{localStorage.removeItem(storage)}catch{}setPending(null);say(e.status===413||e.status===415||e.status===422?'invalid':'changed');reviewing(null)}else say('unknown');await load()}})
 const st:Record<string,string>={recorded:w('Original photo filing recorded.','ছবির মূল নথি সংরক্ষিত হয়েছে।'),unknown:w('Photo submission unconfirmed. Check the original filing before uploading again.','ছবি জমা নিশ্চিত নয়। আবার আপলোড করার আগে মূল নথি যাচাই করুন।'),absent:w('The original filing was not found. To try again, review the same file and note using the original reference.','মূল নথি পাওয়া যায়নি। একই রেফারেন্সে আবার জমা দিতে একই ছবি ও নোট পর্যালোচনা করুন।'),expired:w('Photo access expired or is no longer authorized. Refresh the photo list to request current access.','ছবি দেখার মেয়াদ বা অনুমতি নেই। বর্তমান অনুমতি পেতে তালিকা হালনাগাদ করুন।'),unavailable:w('Photo could not be opened. No image is being shown.','ছবি খোলা যায়নি। কোনো ছবি দেখানো হচ্ছে না।'),storage:w('Cannot keep a recovery reference; nothing was uploaded.','পুনরুদ্ধারের রেফারেন্স রাখা যায়নি। ছবি আপলোড হয়নি।'),invalid:w('Choose one still JPEG, PNG or WebP up to 2 MiB.','২ মেবিবাইটের মধ্যে একটি স্থির JPEG, PNG বা WebP ছবি বেছে নিন।'),changed:w('The filing was not accepted. Recheck current assignment and limits.','জমা গ্রহণ করা হয়নি। বর্তমান দায়িত্ব ও সীমা যাচাই করুন।')}
 return <section className="min-w-0 space-y-4"><p>{w('A driver-filed photo is not a recipient signature, buyer confirmation or verified handover.','চালকের জমা দেওয়া ছবি প্রাপকের স্বাক্ষর, ক্রেতার নিশ্চয়তা কিংবা যাচাইকৃত হস্তান্তর নয়।')}</p><Button className="min-h-11" variant="outline" disabled={busy} onClick={()=>void run(load)}>{w('Refresh photos','ছবি হালনাগাদ করুন')}</Button>
  {readError>0&&<p role="alert">{[401,403,404].includes(readError)?w('This account cannot open the selected shipment photo archive.','এই হিসাব থেকে নির্বাচিত চালানের ছবির আর্কাইভ খোলা যাচ্ছে না।'):w('Photo archive could not be loaded.','ছবির আর্কাইভ লোড হয়নি।')}</p>}
  {!index&&!readError&&<p role="status">{w('Loading photo archive…','ছবির আর্কাইভ লোড হচ্ছে…')}</p>}
  {index&&<section className="space-y-2 rounded-xl border p-4"><h2 className="font-semibold">{w('Filed photos','জমা দেওয়া ছবি')}</h2>{!index.assets.length&&<p>{w('No driver-filed photos are available to this account for this shipment.','এই চালানে এই হিসাবের জন্য চালকের জমা দেওয়া কোনো ছবি নেই।')}</p>}
   <ul className="space-y-3">{index.assets.map(a=><li key={a.id} className="space-y-1 border-t pt-2"><p>{w('Driver photo','চালকের ছবি')} {a.ordinal.toLocaleString(language==='bn'?'bn-BD':'en')} · {dhakaDate(a.uploadedAt,language)} · {w('Dhaka','ঢাকা')}</p>{a.note&&<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{a.note}</p>}
    {a.access?<Button variant="outline" disabled={busy} onClick={()=>void open(a)}>{w('Open private photo','ব্যক্তিগত ছবি খুলুন')}</Button>:<p>{w('Private viewing access is not currently configured.','ব্যক্তিগত ছবি দেখার ব্যবস্থা এখন সক্রিয় নেই।')}</p>}</li>)}</ul>
   {index.capabilities.reason==='operator_not_configured'&&<p>{w('The operator has not enabled private photo storage and viewing.','পরিচালক ব্যক্তিগত ছবি সংরক্ষণ ও দেখার ব্যবস্থা চালু করেননি।')}</p>}{index.capabilities.reason==='filing_limit_reached'&&<p>{w('This shipment has reached its five-photo limit.','এই চালানে পাঁচটি ছবির সীমা পূর্ণ হয়েছে।')}</p>}
  </section>}
  {show&&<figure className="space-y-2 rounded-xl border p-3 print:hidden"><img className="max-h-[70vh] max-w-full rounded-md object-contain" alt={w('Filed shipment photo','চালানের নথিভুক্ত ছবি')+' '+show.ordinal} src={show.url}/><figcaption>{w('Private driver-filed image.','চালকের জমা দেওয়া ব্যক্তিগত ছবি।')}</figcaption><Button onClick={()=>display(null)} variant="outline">{w('Close image','ছবি বন্ধ করুন')}</Button></figure>}
  <p role="status" aria-live="polite">{st[status]}</p>
  {pending&&<section className="space-y-2 rounded-lg border p-3"><p>{w('An earlier photo submission needs checking.','আগের ছবি জমার নথি যাচাই করুন।')}</p><Button disabled={busy} variant="outline" onClick={()=>void recover()}>{w('Check original photo filing','ছবির মূল নথি যাচাই করুন')}</Button></section>}
  {can&&<section className="space-y-3 rounded-xl border p-4"><h2 className="font-semibold">{w('File a shipment photo','চালানের ছবি জমা দিন')}</h2><label className="block">{w('Choose a photo','ছবি বেছে নিন')}<input ref={field} type="file" accept={imageTypes.join(',')} className="mt-1 block min-h-11 w-full max-w-full" disabled={busy} onChange={e=>{reviewing(null);say('');const f=e.target.files?.[0]??null;if(f&&(!imageTypes.includes(f.type)||f.size<=0||f.size>2*1024*1024)){select(null);say('invalid');e.target.value=''}else select(f)}}/></label><label className="block">{w('Optional photo note','ছবির নোট (ঐচ্ছিক)')}<textarea className="mt-1 block w-full rounded-md border p-2" maxLength={200} disabled={busy} value={note} onChange={e=>{edit(e.target.value);reviewing(null)}}/></label><Button className="min-h-11" disabled={busy||!file} onClick={()=>reviewing(index!.assignmentId)}>{w('Review selected photo','নির্বাচিত ছবি পর্যালোচনা')}</Button>
   {review&&file&&<section aria-label={w('Review photo upload','ছবি আপলোড পর্যালোচনা')} className="space-y-2 rounded-lg border p-3"><p>{w('Only the assigned shipment is selected. The service stores a normalized image without the original filename or EXIF.','শুধু নির্বাচিত চালানে জমা হবে। পরিষেবায় মূল ফাইলের নাম বা EXIF ছাড়া প্রক্রিয়াজাত ছবি সংরক্ষিত হয়।')}</p>{localPreview&&<img src={localPreview} alt={w('Local selected photo; not yet filed','ডিভাইসে নির্বাচিত ছবি; এখনও জমা হয়নি')} className="max-h-48 max-w-full object-contain"/>}<p className="whitespace-pre-wrap break-words">{note}</p><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>reviewing(null)}>{w('Cancel review','পর্যালোচনা বাতিল')}</Button><Button disabled={busy} onClick={()=>void send()}>{w('Confirm photo filing','ছবি জমা নিশ্চিত করুন')}</Button></div></section>}
  </section>}
  {original&&<article className="space-y-1 rounded-lg border p-3"><h2>{w('Original photo receipt','ছবির মূল রসিদ')}</h2><p className="break-all">{original.id}</p><p>{dhakaDate(original.uploadedAt,language)} · {w('Dhaka','ঢাকা')}</p><p className="whitespace-pre-wrap break-words">{original.note}</p></article>}
 </section>
}
