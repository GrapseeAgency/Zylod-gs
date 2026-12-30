'use client'

import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useWebLocale } from '@/lib/web-locale'

const card = 'min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-3'
const control = 'inline-flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm font-medium hover:bg-muted'

/** Help is navigation to real order records, not an insurance or refund offer. */
export function BuyerProtectionPolicyPage() {
  const { currentPage, pageParams, navigate, goBack } = useNavigationStore()
  const signedIn = useAuthStore(s => !!s.user?.id && s.isAuthenticated)
  const { language } = useWebLocale()
  const pick = (english: string, bangla: string) => language === 'bn' ? bangla : english
  const orderId = signedIn ? pageParams?.orderId : undefined
  const inspectionEntry = currentPage === 'quality-check' || currentPage === 'quality-guarantee'
  const openOrder = () => orderId ? navigate('order-detail', {orderId}) : navigate('orders')
  const link = (label: string, press: () => void) => <button className={control} onClick={press}>{label}<ChevronRight size={16} aria-hidden="true"/></button>
  return <main lang={language} className="mx-auto w-full min-w-0 max-w-3xl space-y-4 px-4 py-5 pb-24 sm:px-6">
    <header className="flex items-center gap-3"><button className={control} onClick={goBack} aria-label={pick('Back','পেছনে যান')}><ArrowLeft size={18} aria-hidden="true"/></button>
      <h1 className="text-2xl font-semibold">{inspectionEntry ? pick('Order inspections','অর্ডার পরিদর্শন') : pick('Order help and buyer protection','অর্ডার সংক্রান্ত সাহায্য')}</h1>
    </header>
    <section className={card}>
      <h2 className="text-lg font-semibold">{inspectionEntry ? pick('Inspect a shipment','চালান পরিদর্শন') : pick('Find help for an order','অর্ডারের জন্য সাহায্য নিন')}</h2>
      <p className="text-sm leading-relaxed">{inspectionEntry ? pick('Open an order and use its inspection section to request a check or read a recorded report. A request alone is not a completed inspection.','অর্ডার খুলে পরিদর্শন বিভাগ থেকে অনুরোধ করুন বা নথিভুক্ত প্রতিবেদন দেখুন। শুধু অনুরোধ করলেই পরিদর্শন সম্পন্ন হয় না।') : pick('Open the order to review its shipments, report a problem, or see inspection and return records.','চালানের তথ্য দেখতে, সমস্যা জানাতে বা পরিদর্শন ও ফেরতের নথি দেখতে অর্ডারটি খুলুন।')}</p>
      <div className="flex flex-wrap gap-2">
        {link(orderId ? pick('Open this order','এই অর্ডার খুলুন') : pick('Choose an order','অর্ডার বেছে নিন'), openOrder)}
        {orderId && link(pick('View returns for this order','এই অর্ডারের ফেরতের নথি দেখুন'), () => navigate('return-detail',{orderId}))}
        {orderId && link(pick('Report a problem with this order','এই অর্ডারের সমস্যা জানান'), () => navigate('raise-complaint',{orderId}))}
      </div>
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">{pick('Returns and refunds','পণ্য ও অর্থ ফেরত')}</h2>
      <p className="text-sm leading-relaxed">{pick('Filing a request does not record a refund. Check the return record for the decision and any recorded transfer amount and reference.','অনুরোধ জমা দিলেই অর্থ ফেরতের লেনদেন নথিভুক্ত হয় না। সিদ্ধান্ত এবং নথিভুক্ত লেনদেনের পরিমাণ ও রেফারেন্স ফেরতের নথিতে দেখুন।')}</p>
      <div className="flex flex-wrap gap-2">{link(pick('Read the return policy','পণ্য ফেরত নীতি পড়ুন'),()=>navigate('return-policy'))}{link(pick('Read the refund policy','অর্থ ফেরত নীতি পড়ুন'),()=>navigate('refund-policy'))}</div>
    </section>
    <section className={card}><h2 className="text-lg font-semibold">{pick('Support','সহায়তা')}</h2>
      <div className="flex flex-wrap gap-2">
        {link(orderId ? pick('Support tickets for this order','এই অর্ডারের সহায়তা টিকিট') : pick('Help center','সহায়তা কেন্দ্র'),()=>orderId ? navigate('support-tickets',{relatedOrderId:orderId}) : navigate('help-center'))}
        {orderId && link(pick('Open an order support ticket','অর্ডারের জন্য সহায়তা টিকিট খুলুন'),()=>navigate('submit-ticket',{orderId}))}
      </div>
    </section>
  </main>
}
export default BuyerProtectionPolicyPage
