'use client'
import {BuyerOrderPicker} from '@/components/orders/buyer-order-picker'
import {useWebLocale} from '@/lib/web-locale'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import {
  ArrowLeft, Send, AlertTriangle, Package, Paperclip,
  CheckCircle2, AlertCircle, ShieldAlert
} from 'lucide-react'



export function SubmitTicketPage() {
  const { navigate, goBack, pageParams } = useNavigationStore()
  const { isAuthenticated } = useAuthStore()
  const {t}=useWebLocale()
  const reviewRef=typeof pageParams.reviewId==='string'&&pageParams.reviewId? pageParams.reviewId : ''
  const productRef=reviewRef&&typeof pageParams.productId==='string'?pageParams.productId:''
  const initialOrderId = pageParams.orderId || pageParams.id || ''
  const [formData, setFormData] = useState({
    category: reviewRef?'general':'order_issue',
    priority: 'medium',
    subject: reviewRef?'Product review issue':'',
    description: '',
    relatedOrderId: initialOrderId,
  })
  const [relatedOrderValid,setRelatedOrderValid]=useState(!initialOrderId)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const categories = [
    { value: 'order_issue', label: 'Order & Consignment Issue' },
    { value: 'payment_issue', label: 'Payments & Verification' },
    { value: 'account_issue', label: 'Account, 2FA & Login' },
    { value: 'product_issue', label: 'Product Quality & Counterfeit' },
    { value: 'seller_issue', label: 'Supplier Dispute & Breach' },
    { value: 'general', label: 'General Commercial Support' },
  ]

  const priorities = [
    { value: 'low', label: 'Low', color: 'text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-900' },
    { value: 'medium', label: 'Medium', color: 'text-primary bg-primary/5' },
    { value: 'high', label: 'High', color: 'text-orange-600 bg-orange-50' },
    { value: 'urgent', label: 'Urgent', color: 'text-red-600 bg-red-50' },
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrorMsg('')
    if(reviewRef&&formData.description.trim().length<20){setErrorMsg(t('Describe the review issue in at least 20 characters.'));return}
    if(formData.relatedOrderId&&!relatedOrderValid){setErrorMsg('Choose a verified related order or remove the attachment.');return}
    setLoading(true)

    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({...formData,description:reviewRef?['Review reference: '+reviewRef,...(productRef?['Product reference: '+productRef]:[]),'',formData.description.trim()].join('\n'):formData.description}),
      })
      const json = await res.json()
      if (res.ok && json.data) {
        navigate('ticket-detail', { id: json.data.id })
      } else {
        setErrorMsg(json.error || 'Failed to submit ticket')
      }
    } catch {
      setErrorMsg('Network error. Please try again.')
    }
    setLoading(false)
  }

  if (!isAuthenticated) {
    return <AccountGate title="Sign in to open a ticket" message="Support tickets are tied to your account so our team can follow up. Sign in to continue." />
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Header */}
      <div className="md:hidden sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={goBack} aria-label={t('Back')} className="min-h-11 min-w-11 flex items-center justify-center rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <span className="font-bold text-gray-900 dark:text-gray-100 text-base">Open Support Ticket</span>
        </div>
      </div>
      <h1 className="hidden md:block text-2xl font-bold text-slate-900 dark:text-neutral-100">Open Support Ticket</h1>

      <div className="flex-1 px-4 py-6 max-w-2xl mx-auto w-full pb-24">
        <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-100 dark:border-gray-800 shadow-sm space-y-5">
          <div>
            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">Ticket Information</h2>
            <p className="text-xs text-gray-400 dark:text-gray-500 dark:text-gray-400 mt-0.5">Submit an official claim or inquiry to the Zylod Support & Dispute Resolution team.</p>
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Category */}
          <div className="space-y-1.5">
            <label htmlFor="ticket-category" className="text-sm font-semibold text-gray-700 dark:text-gray-300">Category *</label>
            <select id="ticket-category"
              value={formData.category}
              onChange={e => setFormData({ ...formData, category: e.target.value })}
              className="w-full min-h-11 border border-gray-200 dark:border-gray-800 rounded-xl px-3.5 py-2.5 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:border-red-500"
            >
              {categories.map(c => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>

          {/* Priority Pills */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Priority Level *</label>
            <div className="grid grid-cols-4 gap-2">
              {priorities.map(p => (
                <button
                  type="button"
                  key={p.value} aria-pressed={formData.priority===p.value}
                  onClick={() => setFormData({ ...formData, priority: p.value })}
                  className={`min-h-11 py-2 text-xs font-semibold rounded-xl border transition ${
                    formData.priority === p.value
                      ? 'border-red-600 bg-red-50 text-red-600 shadow-sm'
                      : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <BuyerOrderPicker value={formData.relatedOrderId} onChange={id=>setFormData(old=>({...old,relatedOrderId:id}))}
            onValidityChange={setRelatedOrderValid} disabled={loading} label="Related order (optional)" />

          {reviewRef&&<section className="rounded-xl border border-border bg-muted/40 p-3 space-y-1 text-sm break-words">
            <h2 className="font-semibold">{t('Product review issue')}</h2>
            <p className="text-muted-foreground">{t('Provided review reference')}: <span data-support-review-ref={reviewRef} className="font-mono break-all">{reviewRef}</span></p>
            {productRef&&<p className="text-muted-foreground">{t('Product reference')}: <span className="font-mono break-all">{productRef}</span></p>}
            <p className="text-xs text-muted-foreground">{t('The reference will be included in the ticket description when you submit. This is a support request, not an automatic review moderation action.')}</p>
          </section>}

          {/* Subject */}
          <div className="space-y-1.5">
            <label htmlFor="ticket-subject" className="text-sm font-semibold text-gray-700 dark:text-gray-300">Ticket Subject *</label>
            <input id="ticket-subject"
              type="text"
              required
              placeholder="e.g. Broken angle grinder shipment in batch #8491"
              value={formData.subject}
              onChange={e => setFormData({ ...formData, subject: e.target.value })}
              className="w-full min-h-11 border border-gray-200 dark:border-gray-800 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-red-500"
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label htmlFor="ticket-description" className="text-sm font-semibold text-gray-700 dark:text-gray-300">Detailed Description *</label>
            <textarea id="ticket-description"
              required
              rows={5}
              placeholder="Provide complete breakdown of the issue, item count, serial numbers, or supplier breach..."
              value={formData.description}
              onChange={e => setFormData({ ...formData, description: e.target.value })}
              className="w-full border border-gray-200 dark:border-gray-800 rounded-xl p-3 text-xs focus:outline-none focus:border-red-500 leading-relaxed"
            />
            <p className="text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400">Minimum 20 characters.</p>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading||Boolean(formData.relatedOrderId&&!relatedOrderValid)}
            className="w-full min-h-11 py-3.5 bg-primary hover:bg-primary/90 text-white font-bold rounded-xl text-xs shadow-md transition disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? (
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                <Send className="w-4 h-4" /> Open Official Ticket
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  )
}

export default SubmitTicketPage
