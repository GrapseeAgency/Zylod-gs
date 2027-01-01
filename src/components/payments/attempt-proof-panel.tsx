'use client'
import {useEffect,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'

type Receipt={id:string;attemptId:string;orderId:string;reference:string;note:string|null;filedAt:string;image:null|{path:string;width:number;height:number;size:number};settlementConfirmed:false}
type Preview={ownerId:string;attemptId:string;orderId:string;orderNumber:string;reference:string|null;status:string;method:string;amount:number;currency:'BDT';audience:string;canFile:boolean;proof:Receipt|null}
const aud='buyer_and_marketplace_payment_reviewers'
function Evidence({r,bn}:{r:Receipt;bn:boolean}){
 return <article data-private-proof-receipt className="space-y-2 rounded border p-3"><strong>{bn?'ক্রেতার জমা দেওয়া প্রমাণ':'Evidence supplied by buyer'}</strong><p>{bn?'এটি টাকা পাওয়ার নিশ্চয়তা নয়।':'This is not confirmation of payment.'}</p>
 <p className="break-all">{r.reference}</p>{r.note&&<p className="whitespace-pre-wrap break-words">{r.note}</p>}
 {r.image&&<a className="inline-block min-h-11 underline" href={r.image.path} target="_blank" rel="noopener noreferrer">{bn?'ব্যক্তিগত ছবি খুলুন':'Open private image'} ({r.image.width} × {r.image.height})</a>}
 </article>
}
export function AttemptProofPanel({attempt,order,reviewer=false}:{attempt:string;order:string;reviewer?:boolean}){
 const bn=useWebLocale().language==='bn',owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token),[open,setOpen]=useState(false)
 if(!owner)return null
 return <div>{!open?<Button type="button" variant="outline" data-open-attempt-proof onClick={()=>setOpen(true)}>{bn?'ব্যক্তিগত পেমেন্ট প্রমাণ':'Private payment evidence'}</Button>:<Panel key={JSON.stringify([owner,attempt,order,reviewer])} owner={owner} token={token} attempt={attempt} order={order} reviewer={reviewer} bn={bn} close={()=>setOpen(false)}/>}</div>
}
function Panel({owner,token,attempt,order,reviewer,bn,close}:{owner:string;token:string|null;attempt:string;order:string;reviewer:boolean;bn:boolean;close:()=>void}){
 const t=(en:string,b:string)=>bn?b:en
 const root=reviewer?'/api/admin/payments/'+encodeURIComponent(attempt)+'/buyer-proof':'/api/payments/attempts/'+encodeURIComponent(attempt)+'/proof',url=root+'?'+new URLSearchParams({orderId:order}),storage='zylod:proof-key:'+JSON.stringify([owner,attempt,order])
 const [seq,refresh]=useState(0),[p,setP]=useState<Preview|null>(null),[proof,setProof]=useState<Receipt|null>(null),[busy,setBusy]=useState(false),[loadError,setLoadError]=useState(false),[err,setErr]=useState(''),[k,setK]=useState<string|null>(null),[notFound,setNotFound]=useState(false)
 const [note,setNote]=useState(''),[file,setFile]=useState<File|null>(null),[stage,setStage]=useState<0|1>(0),[consent,setConsent]=useState(false),[tmp,setTmp]=useState('')
 useEffect(()=>{if(!file){setTmp('');return}const o=URL.createObjectURL(file);setTmp(o);return ()=>URL.revokeObjectURL(o)},[file])
 useEffect(()=>{const c=new AbortController();fetch(url,{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:c.signal}).then(async r=>{const j=await r.json();if(!r.ok||j.data?.attemptId!==attempt||j.data?.orderId!==order||j.data?.audience!==aud)throw Error();if(c.signal.aborted)return;setP(j.data);setLoadError(false);if(!reviewer){try{setK(sessionStorage.getItem(storage))}catch{/* Block send if the key cannot be preserved. */}}}).catch(()=>{if(!c.signal.aborted)setLoadError(true)});return ()=>c.abort()},[url,attempt,order,token,reviewer,seq,storage])
 const headers=()=>token?{Authorization:'Bearer '+token}:{} as Record<string,string>
 const clear=()=>{try{sessionStorage.removeItem(storage)}catch{/* Current receipt remains visible. */}setK(null)}
 async function recover(){
  if(!k||busy)return;setBusy(true);setErr('')
  try{const r=await fetch(url,{credentials:'include',headers:{...headers(),'Idempotency-Key':k}}),j=await r.json()
   if(r.status===404){setNotFound(true);setErr(t('No original receipt is recorded for this key yet. Nothing was resubmitted.','এই কী দিয়ে এখনো মূল রসিদ পাওয়া যায়নি। কিছু আবার জমা দেওয়া হয়নি।'));return}
   if(!r.ok||j.data?.attemptId!==attempt||j.data?.orderId!==order)throw Error();setProof(j.data);clear();setFile(null);setNote('')
  }catch{setErr(t('Could not confirm the original. Do not send a second report.','মূল রসিদ নিশ্চিত নয়। দ্বিতীয় রিপোর্ট পাঠাবেন না।'))}finally{setBusy(false)}
 }
 async function submit(){
  if(!p?.canFile||stage!==1||!consent||busy||k||reviewer)return
  const key=crypto.randomUUID();try{sessionStorage.setItem(storage,key);if(sessionStorage.getItem(storage)!==key)throw Error()}catch{setErr(t('The private recovery key could not be kept. Nothing was sent.','ব্যক্তিগত পুনরুদ্ধার কী রাখা যায়নি। কিছু পাঠানো হয়নি।'));return}
  setK(key);setNotFound(false);setBusy(true);setErr('')
  const f=new FormData();f.set('expected',JSON.stringify({ownerId:owner,attemptId:attempt,orderId:order,status:p.status,reference:p.reference,method:p.method,amount:p.amount,currency:p.currency}));f.set('audienceConfirmed',aud);if(note.trim())f.set('note',note.trim());if(file)f.set('file',file)
  try{const r=await fetch(url,{method:'POST',credentials:'include',headers:{...headers(),'Idempotency-Key':key},body:f}),j=await r.json();if(!r.ok||j.data?.attemptId!==attempt||j.data?.orderId!==order)throw Error()
   setProof(j.data);clear();setFile(null);setNote('')
  }catch{setErr(t('The filing is not confirmed. Check the original receipt; do not pay again.','জমা নিশ্চিত নয়। মূল রসিদ দেখুন; আবার পরিশোধ করবেন না।'))}finally{setBusy(false)}
 }
 const receipt=proof||p?.proof
 return <section className="space-y-3 rounded-lg border p-3" data-private-proof-panel><h3 className="font-semibold">{t('Private payment evidence','ব্যক্তিগত পেমেন্ট প্রমাণ')}</h3>
 {loadError?<Button onClick={()=>refresh(v=>v+1)}>{t('Could not read evidence. Try again','প্রমাণ পড়া যায়নি। আবার চেষ্টা করুন')}</Button>:!p?<p role="status">{t('Checking this exact record…','এই রেকর্ডটি দেখা হচ্ছে…')}</p>:null}
 {p&&<p>{t('Visible to this buyer and marketplace payment reviewers only. Not sent to a bank or supplier.','শুধু এই ক্রেতা ও মার্কেটপ্লেসের পেমেন্ট পর্যালোচক দেখতে পাবেন। ব্যাংক বা সরবরাহকারীকে পাঠানো হয় না।')}</p>}
 {receipt&&<Evidence r={receipt} bn={bn}/>}
 {!receipt&&p&&(reviewer||!p.canFile)&&<p>{t('There is no private proof on file for this record.','এই রেকর্ডে কোনো ব্যক্তিগত প্রমাণ জমা নেই।')}</p>}
 {k&&!reviewer&&!proof&&<div><Button disabled={busy} data-recover-proof onClick={()=>void recover()}>{t('Check original receipt','মূল রসিদ দেখুন')}</Button>{notFound&&<Button disabled={busy} variant="outline" onClick={()=>{clear();setStage(0);setConsent(false);setNotFound(false);setErr('');refresh(v=>v+1)}}>{t('Review the current record again','বর্তমান রেকর্ড আবার পর্যালোচনা করুন')}</Button>}</div>}
 {p?.canFile&&!receipt&&!k&&!reviewer&&<div className="space-y-2">
 {stage===0?<><p>{t('Add a note or a redacted JPEG/PNG (up to 2 MiB). Leave out PINs, card details and account numbers.','বার্তা বা সংবেদনশীল অংশ ঢেকে JPEG/PNG ছবি দিন (সর্বোচ্চ ২ MiB)। পিন, কার্ডের তথ্য ও অ্যাকাউন্ট নম্বর দেবেন না।')}</p>
 <label className="block">{t('Note','বার্তা')}<textarea className="block w-full rounded border bg-background p-2" data-proof-note maxLength={600} value={note} onChange={e=>setNote(e.target.value)}/></label>
 <label className="block">{t('Optional image','ঐচ্ছিক ছবি')}<input className="block w-full min-w-0" data-proof-file type="file" accept="image/png,image/jpeg" onChange={e=>{const n=e.target.files?.[0];if(n&&(!['image/jpeg','image/png'].includes(n.type)||n.size>2*1024*1024)){e.target.value='';setFile(null);setErr(t('Choose a JPEG/PNG within 2 MiB.','২ MiB-এর মধ্যে JPEG/PNG বেছে নিন।'));return}setErr('');setFile(n??null)}}/></label>
 <Button type="button" data-preview-proof disabled={!file&&!note.trim()} onClick={()=>{setStage(1);setConsent(false)}}>{t('Review before sending','পাঠানোর আগে পর্যালোচনা করুন')}</Button></>:<>
 <p className="break-all">{p.orderNumber} · {p.reference} · {new Intl.NumberFormat(bn?'bn-BD':'en-BD',{style:'currency',currency:'BDT'}).format(p.amount)}</p>{note&&<p className="whitespace-pre-wrap break-words">{note}</p>}{tmp&&<img src={tmp} alt={t('Image you selected','আপনার নির্বাচিত ছবি')} className="max-h-48 max-w-full object-contain"/>}
 <label className="flex min-h-11 items-start gap-2"><input type="checkbox" data-proof-consent checked={consent} onChange={e=>setConsent(e.target.checked)}/>{t('Share this evidence with marketplace payment reviewers. It will not verify payment or change my balance.','মার্কেটপ্লেসের পেমেন্ট পর্যালোচকদের সঙ্গে এই প্রমাণ শেয়ার করছি। এটি পরিশোধ যাচাই বা ব্যালেন্স পরিবর্তন করবে না।')}</label>
 <div className="flex flex-wrap gap-2"><Button variant="outline" type="button" onClick={()=>setStage(0)}>{t('Edit','সম্পাদনা')}</Button><Button type="button" data-file-proof onClick={()=>void submit()} disabled={!consent||busy}>{t('File private evidence','ব্যক্তিগত প্রমাণ জমা দিন')}</Button></div></>}
 </div>}
 {err&&<p role="alert">{err}</p>}<Button type="button" disabled={busy} variant="outline" onClick={close}>{t('Close','বন্ধ করুন')}</Button>
 </section>
}
