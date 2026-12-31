'use client'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {AlertTriangle,X} from 'lucide-react'
import {useEffect,useState} from 'react'
type Records={ownerId:string;role:string;source:string;contacts:{email:string;phone:string};supplierReview:{status:string}|null}
export function VerificationBanner(){const {user,isAuthenticated,token}=useAuthStore(),page=useNavigationStore(s=>s.currentPage)
 if(!isAuthenticated||!user||!['buyer','supplier'].includes(user.userType??'')||page==='account-verification-badge')return null
 return <RecordedNotice key={user.id+':'+(token??'cookie')} owner={user.id} token={token}/>}
function RecordedNotice({owner,token}:{owner:string;token:string|null}){
 const {language}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate),[data,setData]=useState<Records|null>(null),[closed,setClosed]=useState(false)
 useEffect(()=>{const c=new AbortController();fetch('/api/profile/verification',{signal:c.signal,cache:'no-store',credentials:'include',headers:token?{Authorization:'Bearer '+token}:{}}).then(async r=>{const j=await r.json();if(r.ok&&j.data?.ownerId===owner&&j.data?.source==='account_verification_records'&&!c.signal.aborted)setData(j.data)}).catch(()=>{});return()=>c.abort()},[owner,token])
 if(!data||closed)return null
 const l=(a:string,b:string)=>language==='bn'?b:a
 let message=''
 if(data.role==='buyer'&&data.contacts&&[data.contacts.email,data.contacts.phone].every(s=>s==='unverified'||s==='not_recorded'))message=l('Cash on Delivery needs a verified email or phone on this account. A completed business profile is not a substitute.','ক্যাশ অন ডেলিভারির জন্য এই অ্যাকাউন্টে যাচাইকৃত ইমেইল বা ফোন দরকার। ব্যবসায়িক প্রোফাইল পূরণ করলেই যোগাযোগ যাচাই হয় না।')
 else if(data.role==='supplier'&&data.supplierReview&&data.supplierReview.status!=='approved'){
  const v=data.supplierReview.status;message=v==='rejected'?l('The marketplace recorded your supplier review as rejected.','মার্কেটপ্লেসে আপনার সরবরাহকারী পর্যালোচনা প্রত্যাখ্যাত হিসেবে নথিভুক্ত।'):v==='pending'||v==='under_review'?l('Your marketplace supplier review is pending. This is separate from contact verification.','মার্কেটপ্লেসে আপনার সরবরাহকারী পর্যালোচনা অপেক্ষমাণ। এটি যোগাযোগ যাচাই থেকে আলাদা।'):l('Open your records to see the saved supplier-review status.','সরবরাহকারী পর্যালোচনার নথিভুক্ত অবস্থা দেখতে রেকর্ড খুলুন।')
 }
 if(!message)return null
 return <section data-testid="account-evidence-banner" aria-label={l('Account verification','অ্যাকাউন্ট যাচাই')} className="border-b border-warning/30 bg-warning/10 px-4 py-2"><div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3"><AlertTriangle aria-hidden className="size-5 shrink-0"/><p className="min-w-0 flex-1 basis-48 text-sm">{message}</p><button type="button" data-testid="account-evidence-open" className="min-h-12 rounded-xl border px-3 font-semibold text-sm" onClick={()=>navigate('account-verification-badge')}>{l('View verification records','যাচাইয়ের রেকর্ড দেখুন')}</button><button type="button" className="size-12 grid place-items-center" aria-label={l('Dismiss verification notice','যাচাইয়ের বার্তা সরান')} onClick={()=>setClosed(true)}><X size={17}/></button></div></section>
}
