'use client'
import {useState} from 'react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {useTradeCreditDisclosure} from '@/hooks/use-trade-credit-disclosure'
type Kind='score'|'limit'
export function TradeCreditCapability({kind}:{kind:Kind}){
 const owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token)
 return <Panel key={JSON.stringify([owner,token,kind])} kind={kind}/>
}
function Panel({kind}:{kind:Kind}){
 const {navigate,goBack}=useNavigationStore(),bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en
 const {state,retry}=useTradeCreditDisclosure(kind),[view,choose]=useState<'root'|'source'|'terms'>('root')
 const score=kind==='score',title=score?t('Trade credit score','বাণিজ্যিক ক্রেডিট স্কোর'):t('Trade credit limit','বাণিজ্যিক ক্রেডিট সীমা')
 return <main className="mx-auto max-w-xl space-y-4 px-4 py-5" data-credit-capability={kind} data-credit-state={state}>
 <Button type="button" variant="outline" onClick={()=>view==='root'?goBack():choose('root')}>{t('Back','ফিরে যান')}</Button><h1 className="text-2xl font-bold">{title}</h1>
 {state==='checking'?<p role="status">{t('Checking your account…','আপনার অ্যাকাউন্ট দেখা হচ্ছে…')}</p>:state==='sign-in'?<><p>{t('Sign in to check this account.','এই অ্যাকাউন্টের তথ্য দেখতে সাইন ইন করুন।')}</p><Button onClick={()=>navigate('login')}>{t('Sign in','সাইন ইন')}</Button></>:state==='could-not-confirm'?<div role="alert"><p>{t('Could not confirm the service status. No previous score or limit is shown.','সেবার অবস্থা নিশ্চিত করা যায়নি। আগের কোনো স্কোর বা সীমা দেখানো হচ্ছে না।')}</p><Button onClick={retry}>{t('Try again','আবার চেষ্টা করুন')}</Button></div>:
 <section className="space-y-3 rounded-2xl border p-4" data-credit-view={view}>
 {view==='root'?<><h2 className="font-semibold">{t('Unavailable','অনুপলব্ধ')}</h2><p>{score?t('No lender-issued score or eligibility decision is available here.','এখানে কোনো ঋণদাতার দেওয়া স্কোর বা যোগ্যতার সিদ্ধান্ত নেই।'):t('No online credit facility is offered here. Nothing is available to draw or use at checkout.','এখানে অনলাইন ঋণসুবিধা দেওয়া হয় না। চেকআউটে বা উত্তোলনের জন্য কোনো ঋণসুবিধা নেই।')}</p>
 <div className="flex flex-wrap gap-2"><Button variant="outline" data-credit-source onClick={()=>choose('source')}>{score?t('Source and consent','উৎস ও সম্মতি'):t('Limit and usage','সীমা ও ব্যবহার')}</Button><Button variant="outline" data-credit-terms onClick={()=>choose('terms')}>{score?t('Eligibility','যোগ্যতা'):t('Facility terms','ঋণসুবিধার শর্ত')}</Button></div></>:
 view==='source'?<><h2 className="font-semibold">{score?t('Score source','স্কোরের উৎস'):t('Limit and usage','সীমা ও ব্যবহার')}</h2><p>{score?t('No provider, consent record, score or assessment date is available. A purchase or verified profile is not a credit assessment.','ঋণদাতা, সম্মতির রেকর্ড, স্কোর বা মূল্যায়নের তারিখ নেই। কেনাকাটা বা যাচাইকৃত প্রোফাইল ক্রেডিট মূল্যায়ন নয়।'):t('No approved limit, used amount, reserved amount or available credit is recorded by a financing provider. Your wallet balance is separate.','ঋণদাতার দেওয়া অনুমোদিত সীমা, ব্যবহৃত, সংরক্ষিত বা অবশিষ্ট ঋণের তথ্য নেই। ওয়ালেটের ব্যালেন্স আলাদা।')}</p></>:
 <><h2 className="font-semibold">{score?t('Eligibility','যোগ্যতা'):t('Facility terms','ঋণসুবিধার শর্ত')}</h2><p>{score?t('Eligibility has not been assessed here. No approval or rejection is implied.','এখানে যোগ্যতা মূল্যায়ন করা হয়নি। এটি অনুমোদন বা প্রত্যাখ্যান কোনোটিই নয়।'):t('No rate, term or repayment schedule is published. A new facility or limit increase cannot be requested here.','সুদের হার, মেয়াদ বা কিস্তির সময়সূচি প্রকাশিত নেই। এখানে নতুন ঋণ বা সীমা বৃদ্ধির আবেদন করা যায় না।')}</p></>}
 <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>navigate(score?'credit-limit':'credit-score')}>{score?t('Credit limit','ক্রেডিট সীমা'):t('Credit score','ক্রেডিট স্কোর')}</Button><Button data-credit-help onClick={()=>navigate('help-center')}>{t('Help for an existing arrangement','আগের চুক্তি নিয়ে সহায়তা')}</Button></div></section>}
 </main>
}
