'use client'
import {StatementFreight,StatementFundsRecord,type StatementFunds} from '@/components/shared/statement-funds'
import {StatementLineItem,type StatementLine} from '@/components/shared/statement-line-item'
import { StatementAdjustments } from '@/components/shared/statement-adjustments'

import {statementOrderDate} from '@/lib/statement-order-date'
import React, { useCallback, useEffect, useState,useRef } from 'react'
import { Button } from '@/components/ui/button'
import { PageLoader } from '@/components/ui/page-loader'
import {useAuthStore} from '@/store/auth-store'
import { useNavigationStore } from '@/store/navigation-store'
import {formatSettlementBdt as formatPrice} from '@/lib/settlement-display'
import {StatementPrintLayout,StatementProcurement,type StatementProcurementReference} from '@/components/rfq/statement-procurement-reference'
import {
  Printer, Download, CheckCircle2, Clock, AlertTriangle, FileText, RefreshCw, XCircle
} from 'lucide-react'

// ── Real API types (GET /api/orders/[id]/invoice — the purpose-built invoice
//    document endpoint; Task 132 swapped the old order-detail fetch for it so
//    every number on this sheet is SERVER-computed: VAT, discount derivation,
//    platform billing identity, buyer of record) ────────────────────────────
interface InvoiceApiItem extends StatementLine {
  id: string
  productName: string
  productImage: string | null
  variant: string | null
  quantity: number
  unitPrice: number
  total: number
  supplier: string
}
interface InvoiceApiCompany {
  name: string
  address: string
  city: string
  country: string
  phone: string
  email: string
  taxId: string
}
interface InvoiceApiData extends StatementFunds {
  invoiceNumber: string
  orderNumber: string
  orderDate: string
  invoiceDate: string
  status: string
  company: InvoiceApiCompany
  buyer: {
    name: string
    businessName: string | null
    address: string
    city: string
    district: string
    country: string
  }
  items: InvoiceApiItem[]
  subtotal: number
  shipping: number
  tax: number
  lineRoundingAdjustment?: number | null
  otherCharge: number
  documentType: string
  currency: string
  procurementReference?: StatementProcurementReference | null
  discount: number
  grandTotal: number
  paymentMethod: string
  paymentStatus: string
}

export function OrderInvoicePage({ pageParams: _pageParams }: { pageParams?: Record<string, string> }) {
  const params=useNavigationStore(s=>s.pageParams),owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token)
  const selected=_pageParams||params||{},book=selected.statementScope??'',id=selected.orderId||selected.id||''
  return <InvoiceDocument key={JSON.stringify([owner,token,id,book])} orderId={id} book={book} token={token}/>
}
function InvoiceDocument({orderId,book,token}:{orderId:string;book:string;token:string|null}){
  const {navigate,goBack}=useNavigationStore()
  const controller=useRef<AbortController|null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [needsAuth, setNeedsAuth] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [forbidden, setForbidden] = useState(false)
  const [invoice, setInvoice] = useState<InvoiceApiData | null>(null)

  const loadInvoice = useCallback(async () => {
    if (!orderId) { setLoading(false); return }
    controller.current?.abort();const c=new AbortController();controller.current=c
    setLoading(true)
    setError('')
    setNeedsAuth(false)
    setNotFound(false)
    setForbidden(false)
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/invoice${book?'?scope='+encodeURIComponent(book):''}`, { credentials: 'include',signal:c.signal,headers:token?{Authorization:'Bearer '+token}:{} })
      if(c.signal.aborted)return
      if (res.status === 401) { setNeedsAuth(true); setInvoice(null); return }
      if (res.status === 404) { setNotFound(true); setInvoice(null); return }
      if (res.status === 403) { setForbidden(true); setInvoice(null); return }
      const json = await res.json().catch(() => null)
      if(c.signal.aborted)return
      if (!res.ok || !json?.success) {
        setError(json?.error || `Failed to load invoice (HTTP ${res.status})`)
        setInvoice(null)
        return
      }
      setInvoice(json.data as InvoiceApiData)
    } catch {
      if(c.signal.aborted)return
      setError('Network error while loading the invoice. Check your connection and retry.')
      setInvoice(null)
    } finally {
      if(!c.signal.aborted)setLoading(false)
    }
  }, [orderId,book,token])

  useEffect(() => { void loadInvoice();return ()=>controller.current?.abort() }, [loadInvoice])

  const handlePrint = () => { window.print() }

  // ── Honest guard states ───────────────────────────────────────────────
  if (!loading && !orderId) {
    return (
      <div className="min-h-screen bg-background pb-20 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <FileText className="h-10 w-10 text-slate-300 mx-auto" />
          <h1 className="text-base font-black">No order selected</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Open an order from your order history to view its invoice.</p>
          <Button onClick={() => navigate('my-orders')} className="h-10 px-5 rounded-xl text-xs font-bold">View My Orders</Button>
        </div>
      </div>
    )
  }

  if (!loading && needsAuth) {
    return (
      <div className="min-h-screen bg-background pb-20 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <AlertTriangle className="h-10 w-10 text-amber-500 mx-auto" />
          <h1 className="text-base font-black">Sign in required</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">You need to be signed in to view invoices.</p>
          <Button onClick={() => navigate('login')} className="h-10 px-5 rounded-xl text-xs font-bold">Sign In</Button>
        </div>
      </div>
    )
  }

  if (!loading && notFound) {
    return (
      <div className="min-h-screen bg-background pb-20 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <XCircle className="h-10 w-10 text-slate-300 mx-auto" />
          <h1 className="text-base font-black">Invoice not found</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">This order does not exist or has no invoice.</p>
          <Button onClick={() => navigate('my-orders')} className="h-10 px-5 rounded-xl text-xs font-bold">View My Orders</Button>
        </div>
      </div>
    )
  }

  if (!loading && forbidden) {
    return (
      <div className="min-h-screen bg-background pb-20 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <XCircle className="h-10 w-10 text-red-400 mx-auto" />
          <h1 className="text-base font-black">Not authorized</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Only the order's buyer, a supplier on the order, or an admin can view this invoice.</p>
        </div>
      </div>
    )
  }

  if (!loading && error) {
    return (
      <div className="min-h-screen bg-background pb-20 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <AlertTriangle className="h-10 w-10 text-red-500 mx-auto" />
          <h1 className="text-base font-black">Could not load invoice</h1>
          <p className="text-xs text-red-600 dark:text-red-400 break-words">{error}</p>
          <Button onClick={loadInvoice} variant="outline" className="h-10 px-5 rounded-xl text-xs font-bold gap-2">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </Button>
        </div>
      </div>
    )
  }

  if (loading) {
    return <PageLoader />
  }

  if (!invoice) return null

  const isPaid = invoice.paymentStatus === 'paid'
  const documentLabel = invoice.documentType === 'supplier_order_statement' ? 'Supplier shipment statement' : 'Order statement'
  const recordedDate = statementOrderDate(invoice.orderDate)

  return (
    <div className="min-h-screen bg-background pb-20 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs print:hidden md:hidden">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={goBack} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-2xl leading-none text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100 active:scale-95 transition-transform" aria-label="Go back">
              ←
            </button>
            <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
          </div>
        </div>
      </header>

      <div className="px-4 py-5 md:px-6 md:py-8 space-y-4 md:space-y-6 max-w-lg mx-auto md:max-w-2xl">
        {/* Top Invoice Actions Card */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-4 border border-slate-200 dark:border-neutral-800 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div className="min-w-0">
            <p className="text-sm md:text-base font-black break-words">
              {documentLabel} — Order #{invoice.orderNumber || '--'}
            </p>
            <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
              Order date (Dhaka): {recordedDate} · {invoice.invoiceNumber}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              onClick={handlePrint}
              className="h-11 px-3 rounded-xl text-xs font-bold text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 dark:border-neutral-700 flex items-center gap-1.5"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </Button>
            <Button
              onClick={handlePrint}
              className="h-11 px-3 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-white flex items-center gap-1.5 shadow-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Save PDF
            </Button>
          </div>
        </div>

        {/* Main Invoice Sheet */}
        <div data-commercial-statement-print className="bg-white dark:bg-gray-900 rounded-3xl p-3 sm:p-6 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-6">
          <StatementPrintLayout/>
          {/* Document Header — company identity from the endpoint, not hardcoded */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <div>
              <h1 className="text-base font-black tracking-wider uppercase">{documentLabel}</h1>
              <p className="text-xs font-semibold break-words">Order #{invoice.orderNumber}</p>
              <p className="text-xs break-all">{invoice.invoiceNumber}</p>
              <p className="text-xs">Order date (Dhaka): {recordedDate}</p>
              <div className="mt-1">
                {isPaid ? (
                  <span className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400 text-[10px] font-black px-2.5 py-0.5 rounded-full border border-emerald-100 dark:border-emerald-900 flex items-center gap-1 inline-flex">
                    <CheckCircle2 className="h-3 w-3" />
                    ORDER PAYMENT: PAID
                  </span>
                ) : (
                  <span className="bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400 text-[10px] font-black px-2.5 py-0.5 rounded-full border border-amber-100 dark:border-amber-900 flex items-center gap-1 inline-flex">
                    <Clock className="h-3 w-3" />
                    ORDER PAYMENT: {(invoice.paymentStatus || 'unpaid').toUpperCase()}
                  </span>
                )}
              </div>
            </div>

            <div className="sm:text-right break-words">
              <span className="text-sm font-black text-primary block">{invoice.company.name}</span>
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 leading-tight mt-0.5">
                {invoice.company.address}<br />
                {[invoice.company.city, invoice.company.country].filter(Boolean).join(", ")}<br />
                {invoice.company.taxId}
              </p>
            </div>
          </div>

          <StatementProcurement reference={invoice.procurementReference}/>

          {/* BILLED TO (real buyer of record from the endpoint) / SHIPPED TO */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-slate-50/80 dark:bg-background/50 rounded-2xl p-4 border border-slate-100 dark:border-neutral-800 space-y-1 text-xs">
              <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block mb-1">
                BILLED TO
              </span>
              <p className="font-bold">{invoice.buyer.businessName || invoice.buyer.name}</p>
              <p className="text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{invoice.buyer.address}</p>
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 pt-1">Buyer of record on this order.</p>
            </div>

            <div className="bg-slate-50/80 dark:bg-background/50 rounded-2xl p-4 border border-slate-100 dark:border-neutral-800 space-y-1 text-xs">
              <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block mb-1">
                SHIP TO
              </span>
              <p className="font-bold">{invoice.buyer.city}{invoice.buyer.district ? `, ${invoice.buyer.district}` : ''}</p>
              <p className="text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{invoice.buyer.address}</p>
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 pt-1">{invoice.buyer.country}</p>
            </div>
          </div>

          {/* Items Table — per-line supplier from the endpoint */}
          <div className="space-y-2">
            <div className="flex text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 border-b border-slate-100 dark:border-neutral-800 pb-2">
              <span className="w-6 sm:w-8">#</span>
              <span className="flex-1">Item Description</span>
              <span className="w-10 sm:w-14 text-right">Qty</span>
              <span className="w-20 sm:w-24 text-right">Amount</span>
            </div>

            {invoice.items.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400 py-4 text-center">No items recorded on this order.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-neutral-800 space-y-2">
                {invoice.items.map((item, idx) => (
                  <div key={item.id} className="flex pt-2 text-xs">
                    <span className="w-6 sm:w-8 font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{idx + 1}</span>
                    <div className="flex-1 min-w-0 pr-2">
                      <StatementLineItem line={item}/>
                      {item.supplier && <p className="text-xs text-muted-foreground">{item.supplier}</p>}
                    </div>
                    <span className="w-10 sm:w-14 text-right font-semibold">{item.quantity}</span>
                    <span className="w-20 sm:w-24 text-right font-bold">{formatPrice(item.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recorded statement amounts, not a separately assessed tax. */}
          <div className="pt-4 border-t border-slate-100 dark:border-neutral-800 space-y-2 text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="font-semibold text-slate-900 dark:text-neutral-100">{formatPrice(invoice.subtotal)}</span>
            </div>
            <StatementFreight statement={invoice}/>
            <StatementAdjustments statement={invoice}/>

            <div className="pt-2 border-t border-slate-200 dark:border-neutral-800 dark:border-neutral-700 flex justify-between items-baseline">
              <span className="text-sm font-bold text-slate-900 dark:text-neutral-100">{invoice.documentType === "supplier_order_statement" ? "Supplier shipment statement total (BDT)" : "Total recorded charge (BDT)"}</span>
              <span className="text-xl font-black text-primary">{formatPrice(invoice.grandTotal)}</span>
            </div>
            <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Order statement only. Separately charged VAT is not recorded. A statutory tax invoice requires verified issuer and tax details.
            </p>
          </div>

          {/* Payment info footnote — from the endpoint's real payment records */}
          <StatementFundsRecord statement={invoice}/>
          <div className="pt-4 border-t border-slate-100 dark:border-neutral-800 text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 leading-relaxed space-y-2">
            <span className="font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500 dark:text-neutral-300 uppercase tracking-wider block mb-0.5">Order Payment Information</span>
            <p>
              Method: <span className="font-bold uppercase">{invoice.paymentMethod || '—'}</span> · Status:{' '}
              <span className="font-bold uppercase">{invoice.paymentStatus || '--'}</span> · Reference: Order #{invoice.orderNumber || '--'}
            </p>
            <p>For discrepancies, contact {invoice.company.email || "Zylod support"}.</p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default OrderInvoicePage
