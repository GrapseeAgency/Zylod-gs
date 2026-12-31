'use client'
import {useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {type TaxBasis,taxRef,putTaxRef,clearTaxRef,sameTaxRef} from '@/lib/private-tax-draft'
type Ref=NonNullable<Awaited<ReturnType<typeof taxRef>>>
type Effects={privateMarketplaceEvidence:boolean;previousEvidencePreserved:boolean;issuerVerified:boolean;automaticApproval:boolean;documentDownloadAvailable:boolean}
type View={ownerId:string;supplierProfileId:string;available:boolean;expected:TaxBasis;acceptedMimeTypes:string[];maxBytes:number;source:string;effects:Effects}
type Original={id:string;ownerId:string;supplierProfileId:string;documentId:string;documentType:string;statusAtFiling:string;source:string;byteLength:number;mimeType:string;filedAt:string;effects:Effects}
const scope=(e:Effects)=>e?.privateMarketplaceEvidence===true&&e.previousEvidencePreserved===true&&e.issuerVerified===false&&e.automaticApproval===false&&e.documentDownloadAvailable===false
const endpoint='/api/profile/tax/documents/filings',btn='min-h-12 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50'
const valid=(x:View,o:string,s:string)=>x?.ownerId===o&&x.supplierProfileId===s&&x.source==='tax_certificate_submission'&&typeof x.available==='boolean'&&x.expected&&Number.isSafeInteger(x.expected.revision)&&/^[a-f0-9]{64}$/.test(x.expected.reviewSnapshot)&&Array.isArray(x.acceptedMimeTypes)&&x.maxBytes===5242880&&scope(x.effects)
export function TaxCertificateSubmission({owner,supplier,token,onFiled}:{owner:string;supplier:string;token:string|null;onFiled:()=>Promise<void>}){
 const {language}=useWebLocale(),bn=language==='bn',l=(e:string,b:string)=>bn?b:e,slot='certificate:'+owner,guard=useRef(false),mounted=useRef(false)
 const [view,S]=useState<View|null>(null),[ref,R]=useState<Ref|null>(null),[missing,M]=useState(false),[file,F]=useState<File|null>(null),[ack,A]=useState(false),[review,V]=useState(false),[orig,O]=useState<Original|null>(null),[err,E]=useState(''),[busy,B]=useState(false),[seq,Q]=useState(0),[picker,P]=useState(0)
 const active=()=>mounted.current&&useAuthStore.getState().user?.id===owner&&useAuthStore.getState().token===token
 const req=(o:RequestInit={})=>fetch(endpoint,{credentials:'same-origin',cache:'no-store',...o,headers:{...(token?{Authorization:'Bearer '+token}:{}),...o.headers}})
 function reset(){F(null);A(false);V(false);P(i=>i+1)}
 async function finish(r:Ref,d:Original){if(d?.ownerId!==owner||d.supplierProfileId!==supplier||d.source!=='owner_private_tax_certificate_filing'||d.statusAtFiling!=='pending'||d.documentType!=='tin_certificate'||!d.documentId||!d.id||!Number.isFinite(Date.parse(d.filedAt))||!scope(d.effects))throw Error();await clearTaxRef(slot,r.key);if(active()){R(null);M(false);O(d);reset();await onFiled();Q(i=>i+1)}}
 async function recover(p:Ref){const r=await req({headers:{'Idempotency-Key':p.key}}),j=await r.json();if(!active())return;if(r.status===404&&j.code==='TAX_CERTIFICATE_ORIGINAL_NOT_FOUND'){M(true);return}if(!r.ok)throw Error();await finish(p,j.data)}
 useEffect(()=>{mounted.current=true;let here=true;B(true);E('');(async()=>{const p=await taxRef(slot);if(!here||!active())return;R(p);if(p)await recover(p);const r=await req(),j=await r.json();if(!r.ok||!valid(j.data,owner,supplier))throw Error();if(here&&active())S(j.data)})().catch(()=>{if(here&&active())E('read')}).finally(()=>{if(here&&active())B(false)});return()=>{here=false;mounted.current=false}},[seq,owner,supplier,token])
 async function submit(){
  if(guard.current||busy||!review||!ack||!file||!view?.available)return;guard.current=true;B(true);E('');let saved=false
  try{const identity={ownerId:owner,supplierProfileId:supplier,expected:ref?.expected??view.expected},digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join(''),proof=file.type+':'+file.size+':'+digest
   const {ref:p,created}=await putTaxRef(identity,proof,slot);if(!active())return
   if(!created&&(p.key!==ref?.key||!missing)){R(p);reset();await recover(p);return}
   if(!await sameTaxRef(p,identity,proof)){E('different');reset();return}
   saved=true;R(p);M(false);const form=new FormData();form.append('review',JSON.stringify({...identity,documentType:'tin_certificate',acceptPrivateMarketplaceReview:true,preservePreviousEvidence:true}));form.append('file',file,'certificate')
   const r=await req({method:'POST',headers:{'Idempotency-Key':p.key},body:form}),j=await r.json();if(!active())return
   if(r.status===409&&j.code==='TAX_CERTIFICATE_READ_ORIGINAL'){reset();await recover(p);return}
   if([409,413,415,422].includes(r.status)&&['TAX_PROFILE_CHANGED','REVIEWED_TAX_CONTEXT_CHANGED','TAX_CERTIFICATE_IMAGE_UNREADABLE','TAX_CERTIFICATE_IMAGE_REQUIRED','TAX_CERTIFICATE_TOO_LARGE'].includes(j.code)){await clearTaxRef(slot,p.key);R(null);reset();S(null);E('rejected');return}
   if(!r.ok)throw Error();await finish(p,j.data)
  }catch{if(active()){reset();E(saved?'unconfirmed':'read')}}finally{guard.current=false;if(active())B(false)}
 }
 const canPick=!!view?.available&&(!ref||missing)
 return <section data-testid="cert-desk" className="space-y-3 rounded-2xl border p-4"><h2 className="font-bold">{l('Submit a private TIN certificate','ব্যক্তিগত টিআইএন সনদ জমা')}</h2><p>{l('Earlier evidence is kept. A new image is pending marketplace review; it is not a tax authority verification. An approved supplier returns to review.','আগের নথি সংরক্ষিত থাকবে। নতুন ছবিটি মার্কেটপ্লেসে পর্যালোচনার অপেক্ষায় থাকবে; এটি কর কর্তৃপক্ষের যাচাই নয়। অনুমোদিত সরবরাহকারী আবার পর্যালোচনায় যাবেন।')}</p>
 {err&&<p data-testid="cert-error" role="alert">{err==='different'?l('Not the originally reviewed image. Nothing was sent.','মূল পর্যালোচিত ছবি নয়। কিছু পাঠানো হয়নি।'):err==='rejected'?l('The image or reviewed context was refused. Refresh and review again.','ছবি বা পর্যালোচিত তথ্য গৃহীত হয়নি। হালনাগাদ করে আবার দেখুন।'):err==='unconfirmed'?l('Upload unconfirmed. Check the original without sending the image again.','জমা নিশ্চিত নয়। ছবি না পাঠিয়ে মূল রেকর্ড দেখুন।'):l('Private records unavailable. Retry the read.','ব্যক্তিগত রেকর্ড পাওয়া যায়নি। আবার দেখুন।')}</p>}
 {view&&!view.available&&<p>{l('Private evidence storage is unavailable. No image will be sent.','ব্যক্তিগত সংরক্ষণ ব্যবস্থা নেই। ছবি পাঠানো হবে না।')}</p>}
 {ref&&<p data-testid="cert-pending">{missing?l('Original not recorded. Reselect only the exact reviewed image.','মূল রেকর্ড পাওয়া যায়নি। কেবল আগে পর্যালোচিত একই ছবি বেছে নিন।'):l('Check the saved original before making another submission.','আবার জমা দেওয়ার আগে মূল রেকর্ড দেখুন।')}</p>}
 {canPick&&!review&&<><label className="block">{l('Private image: JPEG, PNG or WebP. Maximum 5 MiB.','ব্যক্তিগত ছবি: JPEG, PNG বা WebP। সর্বোচ্চ ৫ মিবি।')}<input data-testid="cert-file" key={picker} className="block min-h-12 w-full max-w-full" type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.currentTarget.files?.[0];O(null);E('');A(false);if(f&&view.acceptedMimeTypes.includes(f.type)&&f.size>0&&f.size<=view.maxBytes){F(f)}else{reset();E('rejected')}}}/></label><button data-testid="cert-review" className={btn} disabled={!file||busy} onClick={()=>{V(true);A(false)}}>{l('Review selected image','নির্বাচিত ছবি পর্যালোচনা')}</button></>}
 {canPick&&review&&file&&<div className="space-y-2"><p className="break-all">{file.name} · {file.size.toLocaleString(bn?'bn-BD':'en-GB')} {l('bytes','বাইট')}</p><label className="flex min-h-12 items-center gap-2"><input data-testid="cert-ack" type="checkbox" checked={ack} onChange={e=>A(e.target.checked)}/>{l('I accept private marketplace review and keeping earlier records.','ব্যক্তিগত মার্কেটপ্লেস পর্যালোচনা ও আগের নথি রাখায় সম্মত।')}</label><button className={btn} data-testid="cert-send" disabled={busy||!ack} onClick={()=>void submit()}>{l('File this certificate','এই সনদ জমা দিন')}</button><button className={btn} data-testid="cert-cancel" disabled={busy} onClick={reset}>{l('Cancel','বাতিল')}</button></div>}
 {orig&&<p data-testid="cert-original" className="break-all">{l('Original filing: pending at submission','মূল রেকর্ড: জমার সময় অপেক্ষমাণ')} · {orig.documentId} · {new Intl.DateTimeFormat(bn?'bn-BD':'en-GB',{timeZone:'Asia/Dhaka'}).format(new Date(orig.filedAt))}</p>}
 <button data-testid="cert-refresh" className={btn} disabled={busy||review} onClick={()=>Q(i=>i+1)}>{l('Check private record','ব্যক্তিগত রেকর্ড দেখুন')}</button></section>
}
