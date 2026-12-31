'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowLeft,Building2,ShieldCheck} from 'lucide-react'
import {AccountGate} from '@/components/shared/account-gate'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'

const fields=['fullName','businessName','businessType','companyName'] as const
type Field=typeof fields[number]
type Values=Partial<Record<Field,string|null>>
type Changes=Partial<Record<Field,{expected:string|null;value:string|null}>>
type Current={ownerId:string;role:'buyer'|'supplier';values:Values;editableFields:Field[];businessTypeChoices:string[];supplierVerificationStatus:string|null}
type Pending={key:string;digest:string}
type Receipt={id:string;ownerId:string;role:string;source:string;changes:Changes;acceptedSupplierVerificationReview:boolean;verificationBefore:string|null;verificationAfter:string|null}
type Commands={ownerId:string;changes:Changes;acceptSupplierVerificationReview:boolean}
const api='/api/profile/identity',btn='min-h-12 rounded-xl px-4 py-2 text-sm font-semibold border border-border disabled:opacity-50 focus-visible:outline-primary',primary=btn+' bg-primary text-white'
const displayNames={fullName:['Full name','পুরো নাম'],businessName:['Business name','ব্যবসার নাম'],businessType:['Business type','ব্যবসার ধরন'],companyName:['Company name','প্রতিষ্ঠানের নাম']}
const types:Record<string,string>={individual:'ব্যক্তি',retailer:'খুচরা বিক্রেতা',distributor:'পরিবেশক',wholesaler:'পাইকার',manufacturer:'উৎপাদনকারী'}
function normalized(x:Commands){return {ownerId:x.ownerId,changes:Object.fromEntries(fields.filter(f=>x.changes[f]).map(f=>[f,{expected:x.changes[f]!.expected,value:x.changes[f]!.value}])),acceptSupplierVerificationReview:x.acceptSupplierVerificationReview}}
async function digest(x:Commands){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(normalized(x))))),v=>v.toString(16).padStart(2,'0')).join('')}
function pendingFor(key:string):Pending|null{const s=localStorage.getItem(key);if(!s)return null;const x=JSON.parse(s);if(!/^[\w-]{16,100}$/.test(x?.key)||!/^\w{64}$/.test(x?.digest))throw Error('Invalid local recovery reference');return x}
export function EditProfilePage(){const {user,token,isAuthenticated}=useAuthStore();const {t}=useWebLocale()
 if(!isAuthenticated||!user)return <AccountGate title={t('Sign in to edit your profile')} message={t('Sign in to view and manage your profile.')}/>
 return <Editor key={user.id+':'+(token??'cookie')} owner={user.id} token={token}/>
}
function Editor({owner,token}:{owner:string;token:string|null}){
 const {language}=useWebLocale(),{goBack,navigate}=useNavigationStore();const l=(en:string,bn:string)=>language==='bn'?bn:en,label=(f:Field)=>displayNames[f][language==='bn'?1:0]
 const [current,setCurrent]=useState<Current|null>(null),[form,setForm]=useState<Values>({}),[contacts,setContacts]=useState<{email:string|null;phone:string|null;license:string|null}|null>(null),[review,setReview]=useState<Commands|null>(null),[allow,setAllow]=useState(false),[pending,setPending]=useState<Pending|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null),[missing,setMissing]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[conflicts,setConflicts]=useState<Field[]>([]),[reload,setReload]=useState(0)
 const slot='zylod:reviewed-identity:1:'+owner,mounted=useRef(true),lock=useRef(false),version=useRef(0)
 const active=()=>mounted.current&&useAuthStore.getState().user?.id===owner
 const request=useCallback((path:string,opts:RequestInit={})=>fetch(path,{credentials:'include',cache:'no-store',...opts,headers:{...token&&{Authorization:'Bearer '+token},...opts.headers}}),[token])
 async function loadCurrent(keepTargets?:Changes){const res=await request(api),j=await res.json();if(!res.ok||!j.data||j.data.ownerId!==owner)throw new Error(j.code??'read')
  const x:Current=j.data;if(!['buyer','supplier'].includes(x.role)||!Array.isArray(x.editableFields)||x.editableFields.some(f=>!fields.includes(f)))throw Error('read')
  if(active()){setCurrent(x);setForm(keepTargets?{...x.values,...Object.fromEntries(fields.filter(f=>keepTargets[f]).map(f=>[f,keepTargets[f]!.value]))}:x.values);useAuthStore.getState().updateUser(x.role==='buyer'?{fullName:x.values.fullName??null,businessName:x.values.businessName??null}:{companyName:x.values.companyName??undefined,businessName:x.values.companyName??null})}}
 function forget(p:Pending){if(pendingFor(slot)?.key===p.key)localStorage.removeItem(slot);setPending(null);setMissing(false)}
 async function accepted(r:Receipt,p:Pending){if(!r?.id||r.source!=='owner_reviewed_profile_identity'||r.ownerId!==owner||await digest({ownerId:r.ownerId,changes:r.changes,acceptSupplierVerificationReview:r.acceptedSupplierVerificationReview})!==p.digest)throw Error('receipt')
  if(active()){setReceipt(r);setReview(null);setAllow(false);setConflicts([]);forget(p);await loadCurrent()}}
 async function lookup(p:Pending){const res=await request(api,{headers:{'Idempotency-Key':p.key}}),j=await res.json();if(!active())return
  if(res.status===404&&j.code==='IDENTITY_FILING_NOT_FOUND'){setMissing(true);return}if(!res.ok)throw Error('read');await accepted(j.data,p)}
 useEffect(()=>{mounted.current=true;const n=++version.current;setBusy(true);setErr('');(async()=>{try{
  await loadCurrent();if(!active()||n!==version.current)return;const p=pendingFor(slot);setPending(p);if(p)await lookup(p)
  const r=await request('/api/profile/me'),j=await r.json();if(r.ok&&j.data?.id===owner&&active()&&n===version.current)setContacts({email:j.data.email,phone:j.data.phone,license:j.data.supplierProfile?.tradeLicenseNumber??null})
 }catch(e){if(active()&&n===version.current)setErr(e instanceof Error?e.message:'read')}finally{if(active()&&n===version.current)setBusy(false)}})()
 return()=>{mounted.current=false;version.current++}},[owner,token,reload]) // eslint-disable-line react-hooks/exhaustive-deps
 function assemble(){if(!current)return null;const changes:Changes={}
  for(const f of current.editableFields){const old=current.values[f]??null,value=(form[f]??'').trim()||null;if(value===old)continue;if(!value&&f!=='businessName')return null;changes[f]={expected:old,value}}
  return Object.keys(changes).length?{ownerId:owner,changes,acceptSupplierVerificationReview:current.role==='supplier'}:null}
 async function prepare(){if(!current||busy||lock.current)return;const cmd=assemble();if(!cmd){setErr('nochange');return}
  if(pending&&await digest(cmd)!==pending.digest){setErr('different');return}
  setErr('');setReview(cmd);setReceipt(null);setAllow(false);setConflicts([])}
 async function submit(){if(!review||busy||lock.current||(review.acceptSupplierVerificationReview&&!allow))return;lock.current=true;setBusy(true);setErr('');let p:Pending|null=null
  try{const seen=pendingFor(slot);if(seen&&seen.key!==pending?.key){setPending(seen);setReview(null);await lookup(seen);return}
   const d=await digest(review);if(pending&&d!==pending.digest){setErr('different');return}p=pending??{key:crypto.randomUUID(),digest:d}
   try{localStorage.setItem(slot,JSON.stringify(p))}catch{setErr('store');return}setPending(p);setMissing(false)
   const r=await request(api,{method:'PATCH',headers:{'Content-Type':'application/json','Idempotency-Key':p.key},body:JSON.stringify(review)}),j=await r.json();if(!active())return
   if(r.ok){await accepted(j.data,p);return}
   if(r.status===409&&j.code==='REVIEWED_IDENTITY_CHANGED'){forget(p);setReview(null);setAllow(false);setConflicts((j.fields??[]).filter((f:Field)=>fields.includes(f)));await loadCurrent(review.changes);setErr('stale');return}
   if(r.status===422||r.status===428||r.status===403){forget(p);setReview(null);setErr('invalid');return}
   throw Error('uncertain')
  }catch{if(active()){setReview(null);setAllow(false);setErr(p?'uncertain':'read')}}finally{lock.current=false;if(active())setBusy(false)}}
 const errText=({stale:l('A reviewed field changed on another device. Your draft is kept. Compare it with the current value, then review again.','অন্য ডিভাইসে একটি তথ্য বদলেছে। আপনার খসড়া আছে। বর্তমান মানের সাথে মিলিয়ে আবার পর্যালোচনা করুন।'),different:l('That is not the original set of changes. Nothing was sent.','এটি মূল পরিবর্তন নয়। কিছু পাঠানো হয়নি।'),uncertain:l('The change is unconfirmed. Check the original record before retrying.','পরিবর্তন নিশ্চিত নয়। আবার চেষ্টা করার আগে মূল রেকর্ড দেখুন।'),store:l('Cannot save a recovery reference. Nothing was sent.','পুনরুদ্ধার রেফারেন্স রাখা যায়নি। কিছু পাঠানো হয়নি।'),nochange:l('Change at least one editable field. Required names cannot be empty.','অন্তত একটি সম্পাদনাযোগ্য তথ্য পরিবর্তন করুন। আবশ্যিক নাম খালি রাখা যাবে না।'),invalid:l('The change was not accepted. Check the reviewed values.','পরিবর্তনটি গৃহীত হয়নি। মানগুলো দেখুন।'),NO_EDITABLE_BUSINESS_PROFILE:l('This role has no editable buyer or supplier identity here.','এই ভূমিকার ক্রেতা বা সরবরাহকারীর পরিচয় এখানে সম্পাদনাযোগ্য নয়।')} as Record<string,string>)[err]??l('Could not confirm the profile record. Retry the read.','প্রোফাইল রেকর্ড নিশ্চিত করা যায়নি। আবার দেখুন।')
 const shown=(f:Field,v:string|null|undefined)=>f==='businessType'&&v&&language==='bn'?(types[v]??v):v??l('Not recorded','নথিভুক্ত নেই')
 return <main data-testid="identity-editor" lang={language} className="mx-auto min-h-screen max-w-2xl px-4 py-6 pb-24 space-y-4">
  <button className="min-h-12 inline-flex items-center gap-2" onClick={goBack}><ArrowLeft size={17}/>{l('Back','ফিরুন')}</button><h1 className="text-2xl font-bold">{l('Edit profile','প্রোফাইল সম্পাদনা')}</h1>
  {err&&<p data-testid="identity-error" role="alert" className="rounded-xl border border-destructive p-3 text-sm text-destructive">{errText}</p>}
  {contacts&&<section className="rounded-2xl border p-4 space-y-2 text-sm"><h2 className="font-semibold inline-flex items-center gap-2"><ShieldCheck size={17}/>{l('Contact information','যোগাযোগের তথ্য')}</h2><p className="break-all">{l('Email: ','ইমেইল: ')}{contacts.email??l('Not recorded','নথিভুক্ত নেই')}</p><p>{l('Phone: ','ফোন: ')}{contacts.phone??l('Not recorded','নথিভুক্ত নেই')}</p><p>{l('Email and phone are read-only here. Editing your name does not verify a contact.','এখানে ইমেইল ও ফোন শুধু দেখা যায়। নাম পরিবর্তন কোনো যোগাযোগ যাচাই করে না।')}</p></section>}
  {pending&&!review&&<section data-testid="identity-pending" className="space-y-2 border rounded-xl p-4"><h2 className="font-bold">{l('Unconfirmed change','অনিশ্চিত পরিবর্তন')}</h2><p className="text-sm">{missing?l('No original was found. Re-enter the exact reviewed changes to retry, or forget this local reference.','মূল রেকর্ড পাওয়া যায়নি। একই পরিবর্তন আবার লিখুন অথবা স্থানীয় রেফারেন্সটি সরান।'):l('The original can be checked without sending names or edits again.','নাম বা পরিবর্তন আবার না পাঠিয়েও মূল রেকর্ড দেখা যায়।')}</p><button data-testid="identity-check" className={btn} disabled={busy} onClick={()=>setReload(v=>v+1)}>{l('Check original','মূল রেকর্ড দেখুন')}</button>{missing&&<button className={btn} disabled={busy} onClick={()=>{forget(pending);setErr('')}}>{l('Forget local reference','স্থানীয় রেফারেন্স সরান')}</button>}</section>}
  {current&&!review&&(!pending||missing)&&<form onSubmit={e=>{e.preventDefault();void prepare()}} className="rounded-2xl border p-4 space-y-4"><h2 className="font-semibold flex items-center gap-2"><Building2 size={17}/>{l('Business information','ব্যবসায়িক তথ্য')}</h2>
  {current.editableFields.map(f=><label key={f} className="block space-y-1 text-sm font-medium"><span>{label(f)}</span>
   {f==='businessType'?<select data-testid={'identity-'+f} className="min-h-12 w-full rounded-lg border bg-background px-2" value={form[f]??''} onChange={e=>setForm({...form,[f]:e.target.value})}>{Array.from(new Set([current.values[f]??'',...current.businessTypeChoices])).map(v=><option value={v} key={v}>{shown(f,v)}</option>)}</select>:
   <input data-testid={'identity-'+f} className="min-h-12 w-full rounded-lg border bg-background px-2" required={f!=='businessName'} maxLength={120} value={form[f]??''} onChange={e=>setForm({...form,[f]:e.target.value})}/>}
   {conflicts.includes(f)&&<span data-testid="identity-latest" className="block break-words text-muted-foreground">{l('Current: ','বর্তমান: ')+shown(f,current.values[f])}</span>}</label>)}
  <button data-testid="identity-review" className={primary} disabled={busy}>{l('Review changes','পরিবর্তন পর্যালোচনা করুন')}</button></form>}
  {review&&<section data-testid="identity-terms" className="rounded-2xl border border-primary p-4 space-y-4"><h2 className="font-bold">{l('Review changed fields','পরিবর্তিত তথ্য পর্যালোচনা')}</h2>
  {fields.map(f=>{const v=review.changes[f];return v?<div key={f} className="min-w-0 break-words text-sm"><strong>{label(f)}</strong><p>{l('Before: ','পূর্বে: ')+shown(f,v.expected)}</p><p>{l('After: ','পরে: ')+shown(f,v.value)}</p></div>:null})}
  {review.acceptSupplierVerificationReview&&<label className="flex min-h-12 gap-3 items-start text-sm"><input data-testid="identity-kyc" type="checkbox" checked={allow} onChange={e=>setAllow(e.target.checked)}/>{l('I understand a company-name change reopens an approved supplier profile and affected verified documents for review.','প্রতিষ্ঠানের নাম বদলালে অনুমোদিত সরবরাহকারী প্রোফাইল ও সংশ্লিষ্ট যাচাইকৃত নথি আবার পর্যালোচনায় যায়, আমি বুঝেছি।')}</label>}
  <div className="flex flex-wrap gap-2"><button data-testid="identity-submit" className={primary} disabled={busy||(review.acceptSupplierVerificationReview&&!allow)} onClick={()=>void submit()}>{l('Confirm changes','পরিবর্তন নিশ্চিত করুন')}</button><button data-testid="identity-cancel" className={btn} disabled={busy} onClick={()=>{setReview(null);setAllow(false)}}>{l('Back to draft','খসড়ায় ফিরুন')}</button></div></section>}
  {receipt&&<section data-testid="identity-receipt" role="status" className="border rounded-xl p-3 text-sm"><h2 className="font-semibold">{l('Original change recorded: ','মূল পরিবর্তন নথিভুক্ত: ')+fields.filter(f=>receipt.changes[f]).map(label).join(', ')}{receipt.verificationAfter==='under_review'?' · '+l('Under review at filing','দাখিলের সময় পর্যালোচনাধীন'):''}</h2>{fields.map(f=>receipt.changes[f]&&<p key={f} className="mt-2 break-words">{label(f)}: {shown(f,receipt.changes[f]!.expected)} → {shown(f,receipt.changes[f]!.value)}</p>)}</section>}
  {current?.role==='supplier'&&<section className="rounded-xl border p-4 space-y-2 text-sm"><p>{l('Trade license and tax details are separate from this identity edit.','ট্রেড লাইসেন্স ও করের তথ্য এই পরিচয় সম্পাদনা থেকে আলাদা।')}</p><div className="flex flex-wrap gap-2"><button className={btn} onClick={()=>navigate('business-profile')}>{l('Business registration details','ব্যবসার নিবন্ধন তথ্য')}</button><button className={btn} onClick={()=>navigate('seller-verification')}>{l('Verification documents','যাচাইয়ের নথি')}</button></div></section>}
  {!current&&!busy&&<button className={btn} onClick={()=>setReload(v=>v+1)}>{l('Retry','আবার চেষ্টা করুন')}</button>}
 </main>
}
export default EditProfilePage
