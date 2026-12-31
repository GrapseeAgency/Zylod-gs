'use client'
import {useEffect,useState} from 'react'
import {ArrowLeft,Mail,Phone,ShieldCheck,FileText} from 'lucide-react'
import {AccountGate} from '@/components/shared/account-gate'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'

type Document={type:string;source:'not_recorded'|'ambiguous_latest'|'latest_record';status:string|null;recordedAt:string|null;reviewedAt:string|null;privateReferenceRecorded:boolean}
type Evidence={ownerId:string;role:string;source:string;contacts:{email:string;phone:string};supplierReview:{supplierId:string;status:string;approvalRecorded:boolean;approvedAt:string|null;documents:Document[]}|null}
const btn='min-h-12 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50'
export function AccountVerificationBadgePage(){
 const {user,token,isAuthenticated}=useAuthStore(),{language}=useWebLocale()
 if(!user||!isAuthenticated)return <AccountGate title={language==='bn'?'যাচাইয়ের রেকর্ড দেখতে সাইন ইন করুন':'Sign in to view verification records'} message={language==='bn'?'শুধু আপনার অ্যাকাউন্টের রেকর্ড দেখা যাবে।':'Only your own account records are shown here.'}/>
 return <Records key={user.id+':'+(token??'cookie')} owner={user.id} token={token}/>
}
function Records({owner,token}:{owner:string;token:string|null}){
 const {language}=useWebLocale(),{navigate,goBack}=useNavigationStore(),l=(a:string,b:string)=>language==='bn'?b:a
 const [data,setData]=useState<Evidence|null>(null),[busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[sequence,setSequence]=useState(0)
 useEffect(()=>{const ac=new AbortController();setBusy(true);setFailed(false);setData(null)
 fetch('/api/profile/verification',{signal:ac.signal,cache:'no-store',credentials:'include',headers:token?{Authorization:'Bearer '+token}:{}}).then(async r=>{
  const j=await r.json();if(!r.ok||j.data?.ownerId!==owner||j.data?.source!=='account_verification_records')throw Error('unconfirmed')
  if(!ac.signal.aborted)setData(j.data)
 }).catch(()=>{if(!ac.signal.aborted)setFailed(true)}).finally(()=>{if(!ac.signal.aborted)setBusy(false)})
 return()=>ac.abort()},[owner,token,sequence])
 const labels:Record<string,[string,string]>={not_recorded:['Not recorded','নথিভুক্ত নেই'],verified:['Verified','যাচাইকৃত'],unverified:['Not verified','যাচাই করা হয়নি'],approved:['Marketplace approval recorded','মার্কেটপ্লেসের অনুমোদন নথিভুক্ত'],under_review:['Under review','পর্যালোচনাধীন'],pending:['Pending review','পর্যালোচনার অপেক্ষায়'],rejected:['Rejected','প্রত্যাখ্যাত'],other_recorded:['Other recorded status','অন্য নথিভুক্ত অবস্থা'],trade_license:['Trade license','ট্রেড লাইসেন্স'],tin_certificate:['TIN certificate','টিআইএন সনদ'],nid_front:['National ID, front','জাতীয় পরিচয়পত্রের সামনের পৃষ্ঠা'],bank_statement:['Bank statement','ব্যাংকের বিবরণী']}
 const text=(s:string)=>labels[s]?.[language==='bn'?1:0]??s
 const date=(s:string|null)=>s&&Number.isFinite(Date.parse(s))?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(s)):null
 return <main data-testid="verification-records" lang={language} className="mx-auto min-h-screen max-w-2xl space-y-4 px-4 py-6 pb-24">
 <button className="min-h-12 inline-flex gap-2 items-center" onClick={goBack}><ArrowLeft size={17}/>{l('Back','ফিরুন')}</button><h1 className="text-2xl font-bold">{l('Account verification records','অ্যাকাউন্ট যাচাইয়ের রেকর্ড')}</h1>
 {busy&&<p role="status">{l('Reading your records…','আপনার রেকর্ড পড়া হচ্ছে…')}</p>}
 {failed&&<p role="alert" className="rounded-xl border p-3">{l('Your records could not be confirmed. No status is assumed.','আপনার রেকর্ড নিশ্চিত করা যায়নি। কোনো অবস্থা ধরে নেওয়া হয়নি।')}</p>}
 {data&&<><section className="space-y-3 rounded-2xl border p-4"><h2 className="font-bold inline-flex items-center gap-2"><ShieldCheck size={17}/>{l('Account contacts','অ্যাকাউন্টের যোগাযোগ')}</h2>
 {(['email','phone'] as const).map(k=><div className="rounded-xl bg-muted/50 p-3 space-y-2" key={k}><h3 className="inline-flex gap-2 items-center">{k==='email'?<Mail size={16}/>:<Phone size={16}/>} {k==='email'?l('Email','ইমেইল'):l('Phone','ফোন')}</h3><p data-testid={'contact-'+k} className="text-sm font-semibold">{text(data.contacts[k])}</p>
 {data.contacts[k]==='unverified'&&<button className={btn} onClick={()=>navigate(k==='email'?'email-verification':'phone-verification')}>{k==='email'?l('Open email verification','ইমেইল যাচাই খুলুন'):l('Open phone verification','ফোন যাচাই খুলুন')}</button>}</div>)}</section>
 {data.role==='supplier'?<section data-testid="supplier-review" className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">{l('Marketplace supplier review','মার্কেটপ্লেসে সরবরাহকারী পর্যালোচনা')}</h2>
 {data.supplierReview?<><p data-testid="supplier-decision" className="font-semibold">{text(data.supplierReview.status)}</p>{date(data.supplierReview.approvedAt)&&<p className="text-sm">{l('Approval recorded: ','অনুমোদন নথিভুক্ত: ')+date(data.supplierReview.approvedAt)+l(' (Dhaka)',' (ঢাকা)')}</p>}
 <p className="text-sm text-muted-foreground">{l('The account decision and individual document records are separate. No licensing authority or bank verification is implied.','অ্যাকাউন্টের সিদ্ধান্ত ও প্রতিটি নথির রেকর্ড আলাদা। এটি লাইসেন্স কর্তৃপক্ষ বা ব্যাংকের যাচাই নয়।')}</p>
 <ul className="space-y-2">{data.supplierReview.documents.map(d=><li data-testid={'doc-'+d.type} className="rounded-xl border p-3 text-sm" key={d.type}><h3 className="font-semibold inline-flex items-center gap-2"><FileText size={15}/>{text(d.type)}</h3>
 <p>{d.source==='ambiguous_latest'?l('Several records share the latest time. A single current decision cannot be identified.','একাধিক রেকর্ডের সর্বশেষ সময় একই। একটি বর্তমান সিদ্ধান্ত নির্ধারণ করা যায়নি।'):d.source==='not_recorded'?text('not_recorded'):text(d.status??'other_recorded')}</p>
 {d.source==='latest_record'&&<><p>{l('Privately stored file reference: ','ব্যক্তিগত ফাইলের রেফারেন্স: ')+ (d.privateReferenceRecorded?l('Recorded','নথিভুক্ত'):l('Not recorded','নথিভুক্ত নেই'))}</p>{date(d.recordedAt)&&<p>{l('Filed: ','দাখিল: ')+date(d.recordedAt)+l(' (Dhaka)',' (ঢাকা)')}</p>}{date(d.reviewedAt)&&<p>{l('Reviewed: ','পর্যালোচনা: ')+date(d.reviewedAt)+l(' (Dhaka)',' (ঢাকা)')}</p>}</>}
 </li>)}</ul><button className={btn} onClick={()=>navigate('seller-verification')}>{l('Manage my verification documents','আমার যাচাইয়ের নথি পরিচালনা করুন')}</button></>:<p>{l('No supplier review profile is recorded.','সরবরাহকারী পর্যালোচনার প্রোফাইল নথিভুক্ত নেই।')}</p>}</section>:<p className="text-sm">{l('Supplier review is separate; this account is not shown as a verified supplier.','সরবরাহকারীর পর্যালোচনা আলাদা; এই অ্যাকাউন্টকে যাচাইকৃত সরবরাহকারী হিসেবে দেখানো হয়নি।')}</p>}</>}
 <button className={btn} disabled={busy} onClick={()=>setSequence(i=>i+1)}>{l('Refresh records','রেকর্ড হালনাগাদ করুন')}</button></main>
}
export default AccountVerificationBadgePage
