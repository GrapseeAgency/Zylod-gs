'use client'

import { useWebLocale } from '@/lib/web-locale'
import { ORDINARY_CHECKOUT_METHODS, type OrdinaryCheckoutMethod } from '@/lib/ordinary-checkout-methods'
import { useNavigationStore } from '@/store/navigation-store'

type Guide = Record<OrdinaryCheckoutMethod,[string,string]>
const guides:Record<'en'|'bn',Guide>={
  en:{
    wallet:['Zylod wallet','Your available wallet balance must cover the total. A successful wallet checkout records the debit and the paid order together.'],
    bank_transfer:['Bank transfer','Confirm the recipient and amount for your order before sending money. After transferring, submit the transaction reference. A pending reference is not a confirmed payment.'],
    mobile_banking:['Mobile banking','Confirm the recipient and amount before sending money through your mobile banking service. Submit your actual transaction reference for review.'],
    cod:['Cash on delivery','This choice requires a verified email address or phone number. Choosing it at checkout does not record a collection. Payment is recorded separately after delivery.'],
  },
  bn:{
    wallet:['জাইলোড ওয়ালেট','অর্ডারের পুরো টাকা আপনার ওয়ালেটে থাকতে হবে। ওয়ালেটে পেমেন্ট সফল হলে টাকা কাটার রেকর্ড ও অর্ডারের পরিশোধিত অবস্থা একসঙ্গে সংরক্ষিত হয়।'],
    bank_transfer:['ব্যাংক ট্রান্সফার','টাকা পাঠানোর আগে অর্ডারের প্রাপক ও টাকার পরিমাণ নিশ্চিত করুন। পাঠানোর পর লেনদেনের রেফারেন্স জমা দিন। রেফারেন্স যাচাইয়ের অপেক্ষায় থাকলে পেমেন্ট এখনো নিশ্চিত হয়নি।'],
    mobile_banking:['মোবাইল ব্যাংকিং','মোবাইল ব্যাংকিংয়ে টাকা পাঠানোর আগে প্রাপক ও পরিমাণ নিশ্চিত করুন। তারপর যাচাইয়ের জন্য লেনদেনের আসল রেফারেন্স জমা দিন।'],
    cod:['ক্যাশ অন ডেলিভারি','এটি বেছে নিতে যাচাই করা ইমেইল বা ফোন নম্বর প্রয়োজন। চেকআউটে অপশনটি বেছে নিলেই টাকা আদায় হয়েছে বলে রেকর্ড হয় না। ডেলিভারির পর পেমেন্ট আলাদাভাবে রেকর্ড করা হয়।'],
  },
}
export function CheckoutPaymentMethods(){
  const {language}=useWebLocale(),guide=guides[language]
  return <section lang={language} aria-label={language==='bn'?'চেকআউটের পেমেন্ট পদ্ধতি':'Checkout payment methods'} className="grid gap-3 sm:grid-cols-2">
    {ORDINARY_CHECKOUT_METHODS.map(method=><div key={method} className="min-w-0 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold text-foreground">{guide[method][0]}</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{guide[method][1]}</p>
    </div>)}
  </section>
}
export function PaymentGuide({detail=false}:{detail?:boolean}){
  const {language}=useWebLocale(),bn=language==='bn'
  const {navigate,goBack}=useNavigationStore()
  return <main lang={language} className="mx-auto max-w-3xl space-y-5 px-4 py-5 pb-24">
    <button type="button" onClick={goBack} className="min-h-11 font-medium text-primary">{bn?'ফিরে যান':'Back'}</button>
    <h1 className="text-2xl font-bold">{bn?(detail?'চেকআউটের পেমেন্ট পদ্ধতি':'অর্ডারের পেমেন্ট কীভাবে কাজ করে'):(detail?'Checkout payment methods':'How order payments work')}</h1>
    <p className="text-sm leading-relaxed">{bn?'চেকআউটে আপনার অর্ডারের জন্য যে পদ্ধতিগুলো দেখানো হয়, সেগুলোর মধ্যে থেকে বেছে নিন। সরাসরি কার্ড দিয়ে অর্ডার পরিশোধের অপশন নেই।':'Choose from the methods shown for your order at checkout. Direct card payment is not offered at order checkout.'}</p>
    <CheckoutPaymentMethods/>
    <h2 className="font-semibold">{bn?'কত টাকা বাকি আছে?':'How much is still due?'}</h2>
    <p className="text-sm leading-relaxed">{bn?'আমার অর্ডারে পরিশোধিত ও বাকি টাকার রেকর্ড দেখুন। আংশিক পেমেন্ট পুরো অর্ডার পরিশোধ করে না। প্রাপকের তথ্য নিশ্চিত না হলে টাকা পাঠাবেন না।':'Open My Orders to see the recorded payment status and outstanding amount. A partial payment does not settle the full order. If you cannot confirm the recipient, do not transfer money.'}</p>
    <div className="flex flex-wrap gap-3">
      <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-primary-foreground" onClick={()=>navigate('orders')}>{bn?'আমার অর্ডার':'My Orders'}</button>
      <button type="button" className="min-h-11 rounded-lg border px-4" onClick={()=>navigate('payment-terms')}>{bn?'প্রকাশিত পেমেন্ট শর্ত':'Published payment terms'}</button>
    </div>
  </main>
}
