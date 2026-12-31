'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { useWebLocale } from '@/lib/web-locale'

export type PolicyType = 'shipping_policy' | 'return_policy' | 'refund_policy' | 'wholesale_terms' | 'buyer_terms' | 'supplier_terms' | 'wholesale_agreement'
type Doc = { docType: PolicyType; titleEn: string; titleBn?: string | null; contentEn: string; contentBn?: string | null; version: string; effectiveDate: string }
type Faq = { id: string; category: string; questionEn: string; answerEn: string; questionBn?: string | null; answerBn?: string | null }
type Read<T> = { state: 'loading' | 'failed' | 'missing' } | { state: 'ready'; data: T }
const card = 'min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-3'
const button = 'min-h-11 rounded-lg border border-border px-3 py-2 text-left text-sm font-medium hover:bg-muted focus-visible:outline-2'
const content = 'whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed'
function hasText(value: unknown): value is string { return typeof value === 'string' && !!value.trim() }

function DocumentText({ doc, bn }: { doc: Doc; bn: boolean }) {
  const inBangla = bn && hasText(doc.contentBn)
  const bnTitle = bn && hasText(doc.titleBn)
  const date = new Date(doc.effectiveDate)
  return <article className="space-y-3">
    <h2 lang={bnTitle ? 'bn' : 'en'} className="text-xl font-semibold [overflow-wrap:anywhere]">{bnTitle ? doc.titleBn : doc.titleEn}</h2>
    <p className="text-xs text-muted-foreground">{bn ? 'সংস্করণ' : 'Version'} {doc.version}{Number.isFinite(date.getTime()) && <> · {bn ? 'কার্যকর হওয়ার তারিখ' : 'Effective date'}: <time dateTime={doc.effectiveDate}>{date.toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric', timeZone:doc.docType==='return_policy'||doc.docType==='refund_policy'?'UTC':'Asia/Dhaka' })}</time></>}</p>
    {bn && !inBangla && <p className="text-xs text-muted-foreground">প্রকাশিত বিবরণটি ইংরেজিতে দেওয়া আছে।</p>}
    <div lang={inBangla ? 'bn' : 'en'} className={content}>{inBangla ? doc.contentBn : doc.contentEn}</div>
    {inBangla && hasText(doc.contentEn) && <details><summary className={button}>প্রকাশিত ইংরেজি সংস্করণ দেখুন</summary><div lang="en" className={content + ' mt-3'}>{doc.contentEn}</div></details>}
  </article>
}

export function PublishedPolicy({ type, focusFaq=false }: { type: PolicyType; focusFaq?: boolean }) {
  const { language } = useWebLocale()
  const bn = language === 'bn', refund = type === 'refund_policy', returns=refund||type==='return_policy'
  const pick = (en: string, bangla: string) => bn ? bangla : en
  const navigate = useNavigationStore(s => s.navigate)
  const goBack = useNavigationStore(s => s.goBack)
  const [doc, setDoc] = useState<Read<Doc>>({ state: 'loading' })
  const [faq, setFaq] = useState<Read<Faq[]>>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const control = new AbortController(), signal = control.signal
    const read = async () => {
      setDoc({ state: 'loading' })
      try {
        const res = await fetch('/api/legal/' + type, { cache: 'no-store', signal })
        if (res.status === 404) { if (!signal.aborted) setDoc({state: 'missing'}); return }
        if (!res.ok) throw Error('Policy unavailable')
        const json = await res.json(), d = json?.data?.document as Doc | undefined
        if (!json?.success || !d || d.docType !== type || !hasText(d.titleEn) || !hasText(d.contentEn)) throw Error('Policy unavailable')
        if (!signal.aborted) setDoc({state: 'ready', data: d})
      } catch { if (!signal.aborted) setDoc({ state: 'failed' }) }
    }
    const questions = async () => {
      setFaq({ state: 'loading' })
      try {
        const res = await fetch('/api/legal/faq?docType=' + type, { cache: 'no-store', signal })
        if (!res.ok) throw Error('FAQs unavailable')
        const json = await res.json(), rows = json?.data
        if (!json?.success || !Array.isArray(rows) || !rows.every((q: Faq) => q && q.category === type && hasText(q.id) && hasText(q.questionEn) && hasText(q.answerEn))) throw Error('FAQs unavailable')
        if (!signal.aborted) setFaq({state: 'ready', data: rows})
      } catch { if (!signal.aborted) setFaq({ state: 'failed' }) }
    }
    if(!focusFaq)void read(); void questions()
    return () => control.abort()
  }, [type, attempt, focusFaq])

  const labels:Record<PolicyType,[string,string]>={
    shipping_policy:['Shipping policy','পরিবহন নীতি'], return_policy:['Return policy','পণ্য ফেরত নীতি'],refund_policy:['Refund policy','অর্থ ফেরত নীতি'],
    wholesale_terms:['Wholesale terms','পাইকারি বাণিজ্যের শর্ত'],buyer_terms:['Buyer terms','ক্রেতার শর্ত'],
    supplier_terms:['Supplier terms','সরবরাহকারীর শর্ত'],wholesale_agreement:['Wholesale agreement','পাইকারি বাণিজ্যের চুক্তিপত্র']
  }
  const title=focusFaq ? pick('Shipping questions','পরিবহন বিষয়ে প্রশ্ন') : pick(...labels[type])
  const missing:Record<PolicyType,[string,string]>={
    shipping_policy:['No shipping policy document is published here.','এখানে কোনো পরিবহন নীতির নথি প্রকাশিত নেই।'], return_policy:['No return policy document is published here.','এখানে কোনো পণ্য ফেরত নীতির নথি প্রকাশিত নেই।'],
    refund_policy:['No refund policy document is published here.','এখানে কোনো অর্থ ফেরত নীতির নথি প্রকাশিত নেই।'],
    wholesale_terms:['No wholesale terms document is published here.','এখানে পাইকারি বাণিজ্যের কোনো শর্ত প্রকাশিত নেই।'],
    buyer_terms:['No separate buyer terms are published here.','এখানে ক্রেতার জন্য পৃথক কোনো শর্ত প্রকাশিত নেই।'],
    supplier_terms:['No separate supplier terms are published here.','এখানে সরবরাহকারীর জন্য পৃথক কোনো শর্ত প্রকাশিত নেই।'],
    wholesale_agreement:['No wholesale agreement document is published here.','এখানে পাইকারি বাণিজ্যের কোনো চুক্তিপত্র প্রকাশিত নেই।']
  }
  const links=type==='shipping_policy'?[
    [focusFaq?'shipping-policy':'shipping-faq',focusFaq?pick('Read the shipping policy','পরিবহন নীতি পড়ুন'):pick('Shipping questions','পরিবহন বিষয়ে প্রশ্ন')],
    ['domestic-shipping',pick('Domestic delivery','দেশের ভেতরে ডেলিভারি')],['international-shipping',pick('International inquiries','আন্তর্জাতিক পরিবহন সম্পর্কে জিজ্ঞাসা')],
    ['shipping-calculator',pick('Freight calculator','পরিবহন খরচের হিসাব')],['orders',pick('View my orders','আমার অর্ডার দেখুন')],['help-center',pick('Help center','সহায়তা কেন্দ্র')]
  ]:returns?[
    [refund?'return-policy':'refund-policy',refund?pick('Read the return policy','পণ্য ফেরত নীতি পড়ুন'):pick('Read the refund policy','অর্থ ফেরত নীতি পড়ুন')],
    ['orders',pick('View my orders','আমার অর্ডার দেখুন')],['help-center',pick('Help center','সহায়তা কেন্দ্র')]
  ]:[
    ...(['wholesale_terms','buyer_terms','supplier_terms','wholesale_agreement'] as const).filter(x=>x!==type)
      .map(x=>[x==='supplier_terms'?'seller-terms':x.replaceAll('_','-'),pick(...labels[x])]),
    ['terms-of-service',pick('General terms of service','সেবার সাধারণ শর্ত')],['orders',pick('View my orders','আমার অর্ডার দেখুন')]
  ]
  const retry = <button className={button} onClick={() => setAttempt(n => n + 1)}>{pick('Try again', 'আবার চেষ্টা করুন')}</button>
  return <main lang={language} className="mx-auto w-full min-w-0 max-w-3xl space-y-4 px-4 py-5 pb-24 sm:px-6">
    <header className="flex items-center gap-3">
      <button className={button} aria-label={pick('Back', 'পেছনে যান')} onClick={goBack}><ArrowLeft size={18} aria-hidden="true"/></button>
      <h1 className="text-2xl font-semibold">{title}</h1>
    </header>
    {type==='shipping_policy'&&<p className="text-sm text-muted-foreground">{pick('This page shows published information. It does not select a carrier, quote freight, confirm insurance or file a claim.','এখানে প্রকাশিত তথ্য দেখানো হয়। এটি পরিবহনকারী নির্বাচন, ভাড়া নির্ধারণ, বিমা নিশ্চিত বা দাবি দাখিল করে না।')}</p>}
    {!returns&&type!=='shipping_policy'&&<p className="text-sm text-muted-foreground">{pick('Reading this published information does not sign an agreement or record your acceptance.','প্রকাশিত তথ্য পড়লে কোনো চুক্তিতে স্বাক্ষর বা আপনার সম্মতি নথিভুক্ত হয় না।')}</p>}
    {!focusFaq&&<section className={card} aria-label={pick('Published document', 'প্রকাশিত নথি')}>
      {doc.state === 'loading' ? <p role="status">{pick('Loading published terms…', 'প্রকাশিত শর্ত লোড হচ্ছে…')}</p>
       : doc.state === 'missing' ? <p role="status">{pick(...missing[type])}</p>
       : doc.state === 'ready' ? <DocumentText doc={doc.data} bn={bn}/>
       : <><p role="alert">{pick('The policy could not be loaded.', 'নীতির নথি লোড করা যায়নি।')}</p>{retry}</>}
    </section>}
    <section className={card}>
      <h2 className="font-semibold">{pick('Published questions and answers', 'প্রকাশিত প্রশ্ন ও উত্তর')}</h2>
      {faq.state === 'loading' ? <p role="status">{pick('Loading questions…', 'প্রশ্ন লোড হচ্ছে…')}</p>
       : faq.state !== 'ready' ? <><p role="alert">{pick('The questions could not be loaded.', 'প্রশ্ন ও উত্তর লোড করা যায়নি।')}</p>{retry}</>
       : faq.data.length === 0 ? <p className="text-sm text-muted-foreground">{pick('No questions have been published for this policy.', 'এই নীতি সম্পর্কে কোনো প্রশ্ন প্রকাশিত নেই।')}</p>
       : faq.data.map(q => {
         const translated = bn && hasText(q.questionBn) && hasText(q.answerBn)
         return <details key={q.id}><summary className={button}><span lang={translated ? 'bn' : 'en'}>{translated ? q.questionBn : q.questionEn}</span>{bn && !translated && ' (ইংরেজি)'}</summary>
           <p lang={translated ? 'bn' : 'en'} className={content + ' pt-2'}>{translated ? q.answerBn : q.answerEn}</p>
           {translated && <details className="mt-2"><summary className={button}>ইংরেজি প্রশ্ন ও উত্তর দেখুন</summary><div lang="en" className={content}><p>{q.questionEn}</p><p>{q.answerEn}</p></div></details>}
         </details>
       })}
    </section>
    <nav className="flex flex-wrap gap-2" aria-label={pick('Related pages', 'সংশ্লিষ্ট পৃষ্ঠা')}>
      {links.map(([page, label]) => <button key={page} className={button + ' inline-flex items-center gap-2'} onClick={() => navigate(page)}>{label}<ChevronRight size={15} aria-hidden="true"/></button>)}
    </nav>
  </main>
}
