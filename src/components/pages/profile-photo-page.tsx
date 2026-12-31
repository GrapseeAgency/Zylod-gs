'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,UserRound,Upload,Trash2} from 'lucide-react'
import {AccountGate} from '@/components/shared/account-gate'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'

type Current={ownerId:string;revision:number;avatarUrl:string|null;source:'none'|'managed_public_avatar'|'legacy_reference'}
type Action='replace'|'remove'
type Draft={op:Action;basis:Current;file:File|null;digest:string|null;preview:string|null}
type Pending={key:string;op:Action;revision:number;basisHash:string;digest:string|null}
type Receipt={id:string;ownerId:string;operation:Action;previous:{revision:number;avatarUrl:string|null};result:{revision:number;avatarUrl:string|null};submittedSha256:string|null;source:string}
const api='/api/profile/photo'
const button='w-full min-h-12 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary'
const primary=button+' bg-primary text-white'
const hash=async(v:ArrayBuffer|string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof v==='string'?new TextEncoder().encode(v):v)),x=>x.toString(16).padStart(2,'0')).join('')
const sig=(v:string|null)=>hash(JSON.stringify(v))
function readPending(slot:string):Pending|null{const data=localStorage.getItem(slot);if(!data)return null
 const x=JSON.parse(data);if(!/^[\w-]{16,100}$/.test(x?.key)||!['replace','remove'].includes(x.op)||!Number.isSafeInteger(x.revision)||x.revision<0||!/^\w{64}$/.test(x.basisHash)||(x.op==='replace'?!/^[0-9a-f]{64}$/.test(x.digest):x.digest!==null))throw Error('Invalid saved review');return x}
export function ProfilePhotoPage(){const {user,isAuthenticated,token}=useAuthStore();const {language}=useWebLocale();const l=(en:string,bn:string)=>language==='bn'?bn:en
 if(!isAuthenticated||!user)return <AccountGate title={l('Sign in to manage your photo','ছবি পরিচালনা করতে সাইন ইন করুন')} message={l('Only the account owner can change this public photo.','শুধু অ্যাকাউন্টের মালিকই এই প্রকাশ্য ছবি পরিবর্তন করতে পারেন।')}/>
 return <Editor key={user.id+':'+(token??'cookie')} owner={user.id} token={token}/>
}
function Editor({owner,token}:{owner:string;token:string|null}){
 const {language}=useWebLocale(),{navigate}=useNavigationStore(),l=(en:string,bn:string)=>language==='bn'?bn:en
 const [current,setCurrent]=useState<Current|null>(null),[draft,setDraft]=useState<Draft|null>(null),[pending,setPending]=useState<Pending|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null),[checked,setChecked]=useState(false),[missing,setMissing]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[revision,setRevision]=useState(0)
 const slot='zylod:public-avatar:1:'+owner,alive=useRef(true),lock=useRef(false),picker=useRef<HTMLInputElement>(null)
 const active=()=>alive.current&&useAuthStore.getState().user?.id===owner
 const headers=(extra:Record<string,string>={})=>({...token&&{Authorization:'Bearer '+token},'X-Profile-Owner':owner,...extra})
 const request=(opts:RequestInit={})=>fetch(api,{...opts,cache:'no-store',credentials:'include',headers:headers(opts.headers as Record<string,string>|undefined)})
 const isCurrent=(x:Current)=>x?.ownerId===owner&&Number.isSafeInteger(x.revision)&&x.revision>=0&&(typeof x.avatarUrl==='string'||x.avatarUrl===null)
 async function fresh(){const r=await request(),x=(await r.json()).data as Current;if(!r.ok||!isCurrent(x))throw Error();if(active()){setCurrent(x);useAuthStore.getState().updateUser({avatarUrl:x.avatarUrl})}return x}
 async function matches(x:Receipt,p:Pending){return !!(x?.id&&x.ownerId===owner&&x.source==='owner_reviewed_avatar_change'&&x.operation===p.op&&x.previous?.revision===p.revision&&x.result?.revision===p.revision+1&&x.submittedSha256===p.digest&&await sig(x.previous.avatarUrl)===p.basisHash)}
 function clearPending(p:Pending){if(readPending(slot)?.key===p.key)localStorage.removeItem(slot);setPending(null);setMissing(false)}
 async function accepted(x:Receipt,p:Pending){if(!await matches(x,p))throw Error();if(!active())return;setReceipt(x);clearPending(p);setChecked(false);setDraft(null);await fresh()}
 async function lookup(p:Pending){const r=await request({headers:{'Idempotency-Key':p.key}}),j=await r.json();if(!active())return
  if(r.status===404&&j.code==='AVATAR_FILING_NOT_FOUND'){setMissing(true);return}if(!r.ok)throw Error();await accepted(j.data,p)}
 const message=(key:string)=>({
  read:l('Could not confirm the current photo. Retry the read.','বর্তমান ছবি নিশ্চিত করা যায়নি। আবার দেখুন।'),
  uncertain:l('No change is confirmed. Check the original record before doing anything else.','পরিবর্তন নিশ্চিত নয়। অন্য কিছু করার আগে মূল রেকর্ডটি দেখুন।'),
  stale:l('The reviewed photo changed. Review the current version before making a new change.','পর্যালোচিত ছবিটি পরিবর্তিত হয়েছে। নতুন পরিবর্তনের আগে বর্তমান সংস্করণ দেখুন।'),
  mismatch:l('This is not the original photo or version. No request was sent.','এটি মূল ছবি বা সংস্করণ নয়। কোনো অনুরোধ পাঠানো হয়নি।'),
  image:l('Choose a static JPEG, PNG, WebP or GIF, up to 10 MiB.','১০ মিবি পর্যন্ত স্থির JPEG, PNG, WebP বা GIF বেছে নিন।'),
  store:l('This browser could not save a recovery reference. No change was sent.','এই ব্রাউজার রেফারেন্সটি সংরক্ষণ করতে পারেনি। পরিবর্তন পাঠানো হয়নি।'),
  rejected:l('This photo change was not accepted. Review the image and current version.','পরিবর্তনটি গৃহীত হয়নি। ছবি ও বর্তমান সংস্করণ দেখুন।')
 }[key]??'')
 useEffect(()=>{alive.current=true;let canceled=false;(async()=>{setBusy(true);setErr('');try{await fresh();if(canceled)return;const p=readPending(slot);setPending(p);if(p)await lookup(p)}catch{if(!canceled)setErr('read')}finally{if(!canceled)setBusy(false)}})();return()=>{canceled=true;alive.current=false}},[owner,token,revision]) // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>()=>{if(draft?.preview)URL.revokeObjectURL(draft.preview)},[draft?.preview])
 async function review(op:Action,file:File|null){if(!current||lock.current||busy)return;lock.current=true;setBusy(true);setErr('');try{
  if(op==='replace'&&(!file||file.size<1||file.size>10*1024*1024||!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type))){setErr('image');return}
  const digest=file?await hash(await file.arrayBuffer()):null;if(!active())return
  if(pending&&(pending.op!==op||pending.revision!==current.revision||pending.basisHash!==await sig(current.avatarUrl)||pending.digest!==digest)){setErr('mismatch');return}
  setDraft({op,basis:current,file,digest,preview:file?URL.createObjectURL(file):null});setChecked(false);setReceipt(null)
 }catch{if(active())setErr('image')}finally{lock.current=false;if(active())setBusy(false)}}
 async function submit(){if(!draft||!checked||busy||lock.current)return;lock.current=true;setBusy(true);setErr('');let p:Pending
  try{const stored=readPending(slot);if(stored&&stored.key!==pending?.key){setPending(stored);setDraft(null);setChecked(false);setMissing(false);await lookup(stored);lock.current=false;if(active())setBusy(false);return}
   p=pending??{key:crypto.randomUUID(),op:draft.op,revision:draft.basis.revision,basisHash:await sig(draft.basis.avatarUrl),digest:draft.digest}
   localStorage.setItem(slot,JSON.stringify(p));setPending(p);setMissing(false)
  }catch{setErr('store');lock.current=false;setBusy(false);return}
  try{const extra:Record<string,string>={'Idempotency-Key':p.key};let body:BodyInit
   if(draft.op==='replace'&&draft.file){const f=new FormData();f.set('photo',draft.file);f.set('expectedRevision',String(p.revision));f.set('expectedAvatarUrl',draft.basis.avatarUrl??'');f.set('publishAsPublicAvatar','true');body=f}
   else{extra['Content-Type']='application/json';body=JSON.stringify({expectedRevision:p.revision,expectedAvatarUrl:draft.basis.avatarUrl,removeReviewedPhoto:true})}
   const r=await request({method:draft.op==='replace'?'POST':'DELETE',headers:extra,body}),j=await r.json();if(!active())return
   if(r.ok){await accepted(j.data,p);return}
   if(r.status===409&&j.code==='AVATAR_CHANGED'){clearPending(p);setDraft(null);setChecked(false);await fresh();setErr('stale');return}
   if([413,415,422].includes(r.status)){clearPending(p);setDraft(null);setChecked(false);setErr('rejected');return}
   setErr('uncertain');setDraft(null);setChecked(false)
  }catch{if(active()){setErr('uncertain');setDraft(null);setChecked(false)}}finally{lock.current=false;if(active())setBusy(false)}
 }
 const digits=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en')
 return <main data-testid="avatar-manager" lang={language} className="mx-auto min-h-screen max-w-xl space-y-5 px-4 py-6 pb-24 text-foreground">
  <button className="min-h-12 inline-flex items-center gap-2 text-sm" onClick={()=>navigate('profile')}><ArrowLeft size={17}/>{l('Back to profile','প্রোফাইলে ফিরুন')}</button>
  <h1 className="text-2xl font-bold">{l('Public profile photo','প্রকাশ্য প্রোফাইল ছবি')}</h1>
  <section className="rounded-2xl border border-border p-4 space-y-3" aria-busy={busy}><div className="flex min-w-0 items-center gap-3">{current?.avatarUrl&&current.source==='managed_public_avatar'?<img alt={l('Current public photo','বর্তমান প্রকাশ্য ছবি')} src={current.avatarUrl} className="size-16 shrink-0 rounded-full object-cover"/>:<UserRound className="size-12 shrink-0 text-muted-foreground"/>}
  <div><h2 className="font-semibold">{l('Current photo','বর্তমান ছবি')}</h2><p data-testid="avatar-current" className="text-sm">{!current?l('Not yet confirmed','এখনও নিশ্চিত নয়'):current.source==='none'?l('No photo','ছবি নেই'):current.source==='legacy_reference'?l('Older photo reference','আগের ছবির রেফারেন্স'):l('Public JPEG','প্রকাশ্য JPEG')}{current&&' · '+l('Version ','সংস্করণ ')+digits(current.revision)}</p></div></div>
  <p className="text-sm text-muted-foreground">{l('A new photo is public, not a private ID or delivery document. We keep one resized JPEG without the original metadata.','নতুন ছবি প্রকাশ্য, ব্যক্তিগত পরিচয়পত্র বা ডেলিভারি নথি নয়। মূল মেটাডেটা ছাড়া ছোট আকারের একটি JPEG রাখা হয়।')}</p>
  {current?.source==='legacy_reference'&&<p className="text-sm">{l('Changing this photo unlinks the older reference. Copies stored elsewhere cannot be deleted here.','পরিবর্তনে আগের ছবির সংযোগ সরবে। অন্যত্র থাকা কপি এখানে মুছতে পারবেন না।')}</p>}</section>
  {pending&&!draft&&<section className="space-y-3 rounded-2xl border p-4" data-testid="avatar-pending"><h2 className="font-bold">{l('Unconfirmed change','অনিশ্চিত পরিবর্তন')}</h2><p className="text-sm">{missing?l('No original record was found. To retry, review the same version and the same file.','মূল রেকর্ড পাওয়া যায়নি। আবার চেষ্টা করতে একই সংস্করণ ও ফাইল পর্যালোচনা করুন।'):l('Checking needs only the saved reference, not the file.','যাচাই করতে শুধু সংরক্ষিত রেফারেন্স লাগে, ফাইল নয়।')}</p><button data-testid="avatar-check" className={button} disabled={busy} onClick={()=>{setMissing(false);setRevision(x=>x+1)}}>{l('Check original record','মূল রেকর্ড দেখুন')}</button>
  {missing&&<button className={button} data-testid="avatar-discard" disabled={busy} onClick={()=>{clearPending(pending);setErr('')}}>{l('Forget this local unconfirmed reference','এই স্থানীয় অনিশ্চিত রেফারেন্সটি সরান')}</button>}</section>}
  {current&&!draft&&(!pending||missing)&&<div className="space-y-2"><input type="file" hidden ref={picker} data-testid="avatar-file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void review('replace',f)}}/>
  {(!pending||pending.op==='replace')&&<button disabled={busy} className={button} onClick={()=>picker.current?.click()}><Upload size={17} className="inline me-2"/>{l('Choose a photo to review','পর্যালোচনার জন্য ছবি বেছে নিন')}</button>}
  {current.avatarUrl&&(!pending||pending.op==='remove')&&<button data-testid="avatar-remove" disabled={busy} className={button} onClick={()=>void review('remove',null)}><Trash2 size={17} className="inline me-2"/>{l('Review removal','অপসারণ পর্যালোচনা করুন')}</button>}</div>}
  {draft&&<section data-testid="avatar-review" className="rounded-2xl border border-primary p-4 space-y-3"><h2 className="font-bold">{draft.op==='replace'?l('Review new public photo','নতুন প্রকাশ্য ছবি পর্যালোচনা'):l('Review removal','অপসারণ পর্যালোচনা করুন')}</h2>
  {draft.preview&&<img src={draft.preview} alt={l('Unpublished local preview','অপ্রকাশিত স্থানীয় প্রিভিউ')} className="mx-auto max-h-52 max-w-full object-contain"/>}
  <p className="text-sm">{l('Reviewed version: ','পর্যালোচিত সংস্করণ: ')+digits(draft.basis.revision)}</p>
  <label className="flex min-h-12 items-center gap-3 text-sm"><input type="checkbox" data-testid="avatar-agree" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/>{draft.op==='replace'?l('Publish this photo to my profile.','এই ছবি আমার প্রোফাইলে প্রকাশ করুন।'):l('Remove the reviewed photo from my profile.','পর্যালোচিত ছবিটি আমার প্রোফাইল থেকে সরান।')}</label>
  <button data-testid="avatar-submit" className={primary} disabled={!checked||busy} onClick={()=>void submit()}>{draft.op==='replace'?l('Publish photo','ছবি প্রকাশ করুন'):l('Confirm removal','অপসারণ নিশ্চিত করুন')}</button><button data-testid="avatar-cancel" disabled={busy} className={button} onClick={()=>{setDraft(null);setChecked(false)}}>{l('Cancel','বাতিল')}</button></section>}
  {receipt&&<p data-testid="avatar-receipt" role="status" className="rounded-xl border p-3 text-sm">{l('Original change recorded at version ','মূল পরিবর্তন নথিভুক্ত হয়েছে সংস্করণ ')+digits(receipt.result.revision)+l('. Current photo is shown separately.','। বর্তমান ছবি আলাদাভাবে দেখানো হয়েছে।')}</p>}
  {err&&<p role="alert" data-testid="avatar-error" className="text-sm text-destructive">{message(err)}</p>}{!current&&!busy&&<button className={button} onClick={()=>setRevision(x=>x+1)}>{l('Retry','আবার চেষ্টা করুন')}</button>}
 </main>
}
