'use client'

import React, { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { ShippingInformationLayout, ShippingAvailabilityNotice } from '@/components/shared/shipping-information-layout'

interface LegalDoc { id: string; titleEn: string; contentEn: string; version: string; updatedAt: string }
interface LegalFaq { id: string; questionEn: string; answerEn: string }

export function ShippingPolicyPage() {
  const navigate = useNavigationStore(s => s.navigate)
  const [doc, setDoc] = useState<LegalDoc | null>(null)
  const [faqs, setFaqs] = useState<LegalFaq[]>([])
  const [docLoading, setDocLoading] = useState(true)
  const [faqLoading, setFaqLoading] = useState(true)
  const [docFailed, setDocFailed] = useState(false)
  const [faqFailed, setFaqFailed] = useState(false)
  const [openFaq, setOpenFaq] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/legal/shipping_policy', {signal:controller.signal}).then(async res => {
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !json.data?.document) throw Error('Cannot load the policy')
      if (!controller.signal.aborted) setDoc(json.data.document)
    }).catch(() => { if (!controller.signal.aborted) setDocFailed(true) }).finally(() => { if (!controller.signal.aborted) setDocLoading(false) })
    void fetch('/api/legal/faq?docType=shipping_policy', {signal:controller.signal}).then(async res => {
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !Array.isArray(json.data)) throw Error('Cannot load the FAQ')
      if (!controller.signal.aborted) setFaqs(json.data)
    }).catch(() => { if (!controller.signal.aborted) setFaqFailed(true) }).finally(() => { if (!controller.signal.aborted) setFaqLoading(false) })
    return () => controller.abort()
  }, [])

  const links = [
    { title:'Domestic delivery', page:'domestic-shipping' },
    { title:'International inquiries', page:'international-shipping' },
    { title:'Freight calculator', page:'shipping-calculator' },
    { title:'Shipping FAQs', page:'shipping-faq' },
    { title:'My orders', page:'orders' },
    { title:'Help center', page:'help-center' },
  ]

  return <ShippingInformationLayout title="Shipping policy">
    <ShippingAvailabilityNotice />
    <section className="bg-card rounded-xl border border-border p-4 space-y-3">
      <h2 className="font-semibold">Delivery information and tools</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{links.map(link => <button key={link.page} onClick={() => navigate(link.page)} className="min-h-11 px-3 flex items-center justify-between gap-2 rounded-lg border border-border bg-background text-left text-sm font-medium">{link.title}<ChevronRight size={16} className="shrink-0"/></button>)}</div>
    </section>
    <section className="bg-card rounded-xl border border-border p-4 space-y-3" aria-label="Published shipping policy">
      <h2 className="font-semibold">Published shipping policy document</h2>
      {docLoading ? <p role="status" className="text-sm text-muted-foreground">Loading the published policy…</p> : docFailed || !doc ? <p role="alert" className="text-sm">The published policy could not be loaded. There is no substitute policy or estimated rate on this page. Please contact support for the current published terms.</p> : <>
        <h3 className="text-base font-semibold break-words">{doc.titleEn}</h3>
        <p className="text-xs text-muted-foreground">Version {doc.version} · Updated {new Date(doc.updatedAt).toLocaleDateString('en-GB')}</p>
        <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">{doc.contentEn}</div>
      </>}
    </section>
    <section className="bg-card rounded-xl border border-border p-4 space-y-3" aria-label="Published shipping FAQs">
      <h2 className="font-semibold">Published shipping FAQs</h2>
      {faqLoading ? <p role="status" className="text-sm text-muted-foreground">Loading the published FAQ…</p> : faqFailed ? <p role="alert" className="text-sm">The published FAQ could not be loaded.</p> : faqs.length === 0 ? <p className="text-sm text-muted-foreground">No shipping FAQ entries are published.</p> : <ul className="divide-y divide-border">{faqs.map(faq => <li key={faq.id} className="py-2">
        <button aria-expanded={openFaq === faq.id} className="text-left w-full font-medium min-h-11 text-sm flex items-center justify-between gap-3" onClick={() => setOpenFaq(openFaq === faq.id ? null : faq.id)}><span className="break-words min-w-0">{faq.questionEn}</span><ChevronRight size={16} className={'shrink-0 ' + (openFaq === faq.id ? 'rotate-90' : '')}/></button>
        {openFaq === faq.id && <p className="text-sm whitespace-pre-wrap break-words leading-relaxed pb-2">{faq.answerEn}</p>}
      </li>)}</ul>}
    </section>
  </ShippingInformationLayout>
}
export default ShippingPolicyPage
