'use client'

import React, { useState, useEffect } from 'react'
import { useWebLocale } from '@/lib/web-locale'
import { CheckoutPaymentMethods } from '@/components/payments/checkout-guidance'
import { useNavigationStore } from '@/store/navigation-store'
import { Button } from '@/components/ui/button'
import {
  ArrowLeft, CreditCard, ChevronDown, ChevronRight, AlertCircle
} from 'lucide-react'

interface LegalDoc { id: string; titleEn: string; contentEn: string; contentBn?: string|null; version: string; updatedAt: string }
interface LegalFaq { id: string; questionEn: string; answerEn: string; questionBn?:string|null;answerBn?:string|null }

export function PaymentTermsPage() {
  const { navigate, goBack } = useNavigationStore()
  const {language}=useWebLocale(),bn=language==='bn'
  const [unpublished,setUnpublished]=useState(false)
  const [doc, setDoc] = useState<LegalDoc | null>(null)
  const [faqs, setFaqs] = useState<LegalFaq[]>([])
  const [loading, setLoading] = useState(true)
  const [openFaq, setOpenFaq] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      fetch('/api/legal/payment_terms').then(async r=>({status:r.status,body:await r.json()})),
      fetch('/api/legal/faq?docType=payment_terms').then(r => r.json()).catch(()=>null),
    ]).then(([docData, faqData]) => {
      if (docData.body.success) setDoc(docData.body.data.document)
      if (faqData?.success) setFaqs(faqData.data)
      else if (Array.isArray(docData.body?.data?.faqs)) setFaqs(docData.body.data.faqs)
      if (docData.status===404) setUnpublished(true)
      else if (!docData.body.success) setLoadError('The payment terms document could not be loaded.')
    }).catch(() => {
      setLoadError('Could not reach the server to load the payment terms. Check your connection and refresh.')
    }).finally(() => setLoading(false))
  }, [])

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center gap-3 shadow-sm md:hidden">
        <button onClick={goBack} className="p-1.5 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition">
          <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
        </button>
        <div>
          <h1 className="font-bold text-gray-900 dark:text-gray-100 text-base">Payment Terms</h1>
          {doc && <p className="text-xs text-gray-400 dark:text-gray-500 dark:text-gray-400">Updated {new Date(doc.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
        </div>
      </div>

      <div className="flex-1 max-w-2xl mx-auto w-full px-4 py-5 space-y-5 pb-24 md:pb-8 md:px-6 md:py-6 lg:max-w-4xl">
        {/* Hero */}
        <div className="bg-violet-600 rounded-3xl p-5 text-white space-y-2">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5" />
            <span className="font-bold text-sm">Flexible Wholesale Payment Options</span>
          </div>
          <p className="text-xs text-violet-100 leading-relaxed">
            Checkout availability depends on the order, account and available wallet balance. The published payment terms appear separately below.
          </p>
        </div>

        {/* Sub-page links */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-4 border border-gray-100 dark:border-gray-800 shadow-sm">
          <h3 className="text-xs font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">Payment Resources</h3>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {[
              { label: 'All Payment Methods', id: 'payment-methods-detail' },
              { label: 'Credit & Installment Terms', id: 'credit-terms' },
              { label: 'Payment FAQs', id: 'payment-faq' },
              { label: 'My Payment Methods', id: 'payment-method' },
              { label: 'Wallet Balance', id: 'wallet' },
              { label: 'Invoice List', id: 'invoice-list' },
            ].map(link => (
              <button key={link.id} onClick={() => navigate(link.id)} className="flex items-center justify-between px-3 py-2.5 bg-slate-50 dark:bg-background rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-violet-50 hover:text-violet-700 transition">
                {link.label}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </div>

        <CheckoutPaymentMethods/>

        {/* Preserve the actual operator-published text; guidance above is not a substitute. */}
        {loading && <p role="status" className="text-sm text-muted-foreground">Loading published payment terms…</p>}
        {!loading && unpublished && <p role="status" className="rounded-xl border p-3 text-sm">No payment terms document has been published.</p>}
        {loadError && (
          <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-2xl p-4 text-xs text-red-800 dark:text-red-300 flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
            <span>{loadError}</span>
          </div>
        )}
        {doc && (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-gray-100 dark:border-gray-800 shadow-sm">
            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-3">Full Payment Terms</h3>
            <div className="text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500 leading-relaxed whitespace-pre-wrap" lang={bn&&doc.contentBn?.trim()?'bn':'en'}>{bn&&doc.contentBn?.trim()?doc.contentBn:doc.contentEn}</div>
          </div>
        )}

        {/* FAQs */}
        {faqs.length > 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800"><h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Payment FAQs</h3></div>
            {faqs.map(faq => (
              <div key={faq.id} className="border-b border-gray-50 last:border-b-0">
                <button onClick={() => setOpenFaq(openFaq === faq.id ? null : faq.id)} className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-slate-50 dark:bg-background dark:hover:bg-card transition">
                  <span className="text-sm font-semibold text-gray-800 dark:text-gray-200 pr-3">{bn&&faq.questionBn?.trim()&&faq.answerBn?.trim()?faq.questionBn:faq.questionEn}</span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 dark:text-gray-500 flex-shrink-0 transition-transform ${openFaq === faq.id ? 'rotate-180' : ''}`} />
                </button>
                {openFaq === faq.id && <div className="px-4 pb-4 text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500 leading-relaxed">{bn&&faq.questionBn?.trim()&&faq.answerBn?.trim()?faq.answerBn:faq.answerEn}</div>}
              </div>
            ))}
          </div>
        )}

        <Button onClick={() => navigate('payment-method')} className="w-full bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-sm font-bold py-3 md:w-auto md:max-w-xs md:mx-auto md:flex md:px-8">
          <CreditCard className="w-4 h-4 mr-2" />
          Manage Payment Methods
        </Button>
      </div>
    </div>
  )
}

export default PaymentTermsPage
