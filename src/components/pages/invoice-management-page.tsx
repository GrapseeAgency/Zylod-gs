'use client'
import {statementOrderDate} from '@/lib/statement-order-date'
import {useStatementArchive} from '@/hooks/use-statement-archive'
import {StatementFreight,StatementFundsRecord,type StatementFunds} from '@/components/shared/statement-funds'
import {StatementLineItem,type StatementLine} from '@/components/shared/statement-line-item'
import { StatementAdjustments } from '@/components/shared/statement-adjustments'

import {useWebLocale} from '@/lib/web-locale'
import React, { useState, useCallback,useRef,useEffect } from 'react'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import {formatSettlementBdt as formatPrice} from '@/lib/settlement-display'
import {StatementProcurement,type StatementProcurementReference} from '@/components/rfq/statement-procurement-reference'
import { AccountGate } from '@/components/shared/account-gate'
import {
  ArrowLeft, FileText, Download, Printer,
  CheckCircle2, Clock, ChevronRight, Loader2,
  Building2, Receipt, ShieldCheck, X
} from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'

// Commercial document comes from the same authorized order statement as the printable view.
interface MushakDoc extends StatementFunds {
  invoiceNumber: string
  mushakNumber: string | null
  orderNumber: string
  date: string
  buyer: { name: string; email: string | null; phone: string | null; address: string; tin: string }
  seller: { name: string; tin: string; bin: string; address: string }
  items: Array<StatementLine & {totalPrice:number}>
  subtotal: number
  vatRate: string | null
  discount: number
  lineRoundingAdjustment?: number | null
  otherCharge: number
  vatAmount: number
  shippingCost: number
  grandTotal: number
  paymentStatus: string
  paymentMethod: string | null
  documentType: string
  procurementReference?: StatementProcurementReference | null
}

export function InvoiceManagementPage() {
  const auth=useAuthStore()
  return <ProcurementRegister key={JSON.stringify([auth.isAuthenticated,auth.user?.id,auth.token])}/>
}
function ProcurementRegister() {
  const { goBack, navigate } = useNavigationStore()
  const { token, isAuthenticated, user } = useAuthStore()

  const [filter, setFilter] = useState('all')
  const bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en
  const [draft,setDraft]=useState({from:'',to:'',number:''}),[applied,setApplied]=useState(draft)
  const [operator,setOperator]=useState(false)
  const book=operator&&user?.userType==='admin'?'operator':'purchases'
  const archive=useStatementArchive(filter,false,applied.from,applied.to,applied.number,book==='operator')
  const controller=useRef<AbortController|null>(null)
  useEffect(()=>()=>controller.current?.abort(),[])
  const invoices=archive.rows
  const loading=archive.loading && !invoices.length
  const sessionExpired=archive.status===401 || archive.status===403
  const loadError=archive.failed && !sessionExpired?'Could not load statements. Retry to load this page.':''

  // Commercial statement dialog.
  const [mushakDoc, setMushakDoc] = useState<MushakDoc | null>(null)
  const [mushakLoading, setMushakLoading] = useState(false)
  const [mushakError, setMushakError] = useState('')

  const openMushak = useCallback(async (orderId: string) => {
    controller.current?.abort();const c=new AbortController();controller.current=c
    setMushakDoc(null)
    setMushakError('')
    setMushakLoading(true)
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/invoice?scope=${book}`, {signal:c.signal,
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const json = await res.json().catch(() => null)
      if(c.signal.aborted)return
      if (!res.ok || !json?.success) {
        setMushakError(json?.error || `Could not load the order statement (HTTP ${res.status}).`)
        return
      }
      setMushakDoc(json.data as MushakDoc)
    } catch {
      if(!c.signal.aborted)setMushakError('Network error while loading the order statement. Check your connection and retry.')
    } finally {
      if(!c.signal.aborted)setMushakLoading(false)
    }
  }, [token,book])

  if (sessionExpired) {
    return (
      <AccountGate
        title="Session expired"
        message="Your session has expired. Sign in again to view your real commercial invoices."
      />
    )
  }
  if (!loading && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to view invoices"
        message="Order statements reflect recorded purchases. Sign in to continue."
      />
    )
  }

  return (
    <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100 pb-24 md:pb-8">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900/95 backdrop-blur-md border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs flex items-center justify-between md:hidden">
        <button onClick={goBack} className="h-11 w-11 grid place-items-center text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title="Back" aria-label="Go back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="text-base font-black tracking-tight text-primary">Commercial Invoices</span>
        <div className="w-8" />
      </header>

      <div className="max-w-lg mx-auto px-4 py-5 space-y-4 md:max-w-4xl md:px-6 md:py-6 md:space-y-6 lg:max-w-5xl">
        {/* Banner */}
        <div className="bg-gradient-to-br from-slate-100 to-rose-100 dark:from-neutral-900 dark:to-rose-950 rounded-3xl p-5 md:p-6 text-gray-900 dark:text-white shadow-xl space-y-2">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-black/5 dark:bg-gray-900/10 border border-black/10 dark:border-white/20 flex items-center justify-center">
              <FileText className="h-5 w-5 text-rose-600 dark:text-rose-300" />
            </div>
            <div>
              <h1 className="text-base md:text-lg font-black">Order Statements</h1>
              <p className="text-xs text-slate-600 dark:text-neutral-300">
                {user?.userType==='supplier'?'Your purchases, not your seller shipments. ':''}Actual order charges; statutory VAT documents are not issued here.
              </p>
            </div>
          </div>
        </div>

        {user?.userType==='admin'&&<Button type="button" variant="outline" aria-pressed={operator} onClick={()=>{controller.current?.abort();setMushakDoc(null);setMushakLoading(false);setMushakError('');setOperator(v=>!v)}}>{operator?t('View my purchases','আমার কেনাকাটা দেখুন'):t('Open operator register','অপারেটরের রেজিস্টার দেখুন')}</Button>}
        <form data-purchase-statement-filters className="flex flex-wrap items-end gap-2 rounded-lg border p-3" onSubmit={e=>{e.preventDefault();setApplied({...draft,number:draft.number.trim()})}}>
          <label>{t('From (Dhaka)','শুরু (ঢাকা)')}<input className="block min-h-11 rounded border bg-background p-2" data-statement-from type="date" value={draft.from} max={draft.to||undefined} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>
          <label>{t('Through (Dhaka)','শেষ (ঢাকা)')}<input className="block min-h-11 rounded border bg-background p-2" data-statement-to type="date" value={draft.to} min={draft.from||undefined} onChange={e=>setDraft({...draft,to:e.target.value})}/></label>
          <label>{t('Exact order number','সঠিক অর্ডার নম্বর')}<input className="block min-h-11 w-full rounded border bg-background p-2" data-statement-number value={draft.number} maxLength={190} onChange={e=>setDraft({...draft,number:e.target.value})}/></label>
          <Button type="submit" data-statement-filter-apply disabled={Boolean(draft.from)!==Boolean(draft.to)||Boolean(draft.from&&draft.from>draft.to)}>{t('Apply filters','ফিল্টার প্রয়োগ করুন')}</Button>
          <Button type="button" variant="outline" onClick={()=>{const reset={from:'',to:'',number:''};setDraft(reset);setApplied(reset);setFilter('all')}}>{t('Clear filters','ফিল্টার সরান')}</Button>
          {archive.totalMatching!==null&&<p aria-live="polite" data-matching-statements>{book==='operator'?t('Matching orders: ','মিল পাওয়া অর্ডার: '):t('Matching purchases: ','মিল পাওয়া কেনাকাটা: ')}{archive.totalMatching.toLocaleString(bn?'bn-BD':'en-BD')}</p>}
        </form>
        {/* Filter Chips */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {[
            { id: 'all', label: 'All Invoices' },
            { id: 'paid', label: 'Payment recorded paid' },
            { id: 'awaiting_payment', label: 'Unpaid' },
            { id: 'partial', label: 'Partially paid' },
            { id: 'refunded', label: 'Refunded' },
          ].map(({ id, label }) => {
            const isSelected = filter === id
            return (
              <button
                key={id}
                aria-pressed={isSelected}
                onClick={() => setFilter(id)}
                className={`min-h-11 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  isSelected
                    ? 'bg-primary text-white shadow-xs'
                    : 'bg-white dark:bg-gray-900 text-slate-600 dark:text-neutral-400 border border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>

        {/* Invoice List */}
        <div>
          {!loading && loadError && (
            <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl p-3 text-xs text-red-700 dark:text-red-300 mb-3" role="alert">
              {loadError} <Button variant="outline" onClick={archive.retry}>Retry</Button>
            </div>
          )}
          {loading ? (
            <PageLoader label="Loading order statements…" />
          ) : invoices.length > 0 ? (
            <>
              {/* Mobile card list */}
              <div className="space-y-3 md:hidden">
                {invoices.map((inv) => (
                  <div
                    key={inv.id} data-statement-order={inv.id}
                    className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3 relative"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-xs font-black text-slate-900 dark:text-neutral-100">{inv.invoiceNumber}</h3>
                          <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100 uppercase">
                            {inv.paymentStatus}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-mono block mt-0.5">
                          Order #{inv.orderNumber}
                        </span>
                      </div>

                      <span className="text-sm font-black font-mono text-slate-900 dark:text-neutral-100">
                        {formatPrice(inv.grandTotal)}
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-background rounded-2xl p-3 text-xs flex justify-between text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                      <span>Client: <strong className="text-slate-800 dark:text-neutral-200">{inv.buyerName}</strong></span>
                      <span>Order date (Dhaka): <strong className="text-slate-800 dark:text-neutral-200">{statementOrderDate(inv.date)}</strong></span>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        onClick={() => openMushak(inv.id)}
                        className="flex-1 bg-primary hover:bg-primary/90 text-white font-bold h-11 rounded-xl text-xs flex items-center justify-center gap-1.5"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        View statement
                      </Button>
                      <Button
                        onClick={() => navigate('order-invoice', { orderId: inv.id,statementScope:book })}
                        variant="outline"
                        className="h-11 w-11 rounded-xl border-slate-200 dark:border-neutral-800 text-xs font-bold text-slate-700 dark:text-neutral-300"
                        title="View printable order statement" aria-label="View printable order statement"
                      >
                        <FileText className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-red-50/50 text-left text-xs uppercase tracking-wider text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                      <th className="px-4 py-3 font-semibold">Invoice</th>
                      <th className="px-4 py-3 font-semibold">Order</th>
                      <th className="px-4 py-3 font-semibold">Client</th>
                      <th className="px-4 py-3 font-semibold">Order date (Dhaka)</th>
                      <th className="px-4 py-3 font-semibold">Total</th>
                      <th className="px-4 py-3 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.id} data-statement-order={inv.id} className="hover:bg-red-50/30">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-black text-slate-900 dark:text-neutral-100">{inv.invoiceNumber}</span>
                            <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100 uppercase">
                              {inv.paymentStatus}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-mono">
                          Order #{inv.orderNumber}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{inv.buyerName}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{statementOrderDate(inv.date)}</td>
                        <td className="px-4 py-3 font-black font-mono text-slate-900 dark:text-neutral-100">{formatPrice(inv.grandTotal)}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Button
                              onClick={() => openMushak(inv.id)}
                              className="bg-primary hover:bg-primary/90 text-white font-bold h-11 px-3 rounded-xl text-xs flex items-center gap-1.5"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              View statement
                            </Button>
                            <Button
                              onClick={() => navigate('order-invoice', { orderId: inv.id,statementScope:book })}
                              variant="outline"
                              className="h-11 w-11 rounded-xl border-slate-200 dark:border-neutral-800 text-slate-700 dark:text-neutral-300"
                              title="View printable order statement" aria-label="View printable order statement"
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {archive.next && !archive.failed && <Button className="min-h-11 mt-3" variant="outline" disabled={archive.loading} onClick={archive.more}>{archive.loading?'Loading…':'Load older statements'}</Button>}
            </>
          ) : loadError ? null : (
            <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 text-center space-y-3">
              <FileText className="h-10 w-10 mx-auto text-slate-400 dark:text-neutral-300 stroke-[1.5]" />
              <span className="text-xs font-bold text-slate-700 dark:text-neutral-300 block">No commercial invoices found</span>
            </div>
          )}
        </div>
      </div>

      {/* Authorized commercial order statement dialog */}
      <Dialog open={mushakLoading || !!mushakDoc || !!mushakError} onOpenChange={(o) => { if (!o) { setMushakDoc(null); setMushakError('') } }}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" data-testid="mushak-dialog">
          <DialogHeader>
            <DialogTitle className="text-sm font-black flex items-center gap-2">
              <Receipt className="h-4 w-4 text-primary" /> Order charge statement
            </DialogTitle>
            <DialogDescription className="text-xs">
              Commercial order statement, not a statutory tax invoice.
            </DialogDescription>
          </DialogHeader>

          {mushakLoading && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading document…
            </div>
          )}

          {!mushakLoading && mushakError && (
            <div className="text-xs text-red-600 font-bold bg-red-50 border border-red-200 rounded-xl px-3 py-2" role="alert">
              {mushakError}
            </div>
          )}

          {!mushakLoading && mushakDoc && (
            <div className="space-y-4 text-xs" data-testid="mushak-doc">
              <div className="flex items-start justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
                <div>
                  <p className="font-black text-sm">{mushakDoc.invoiceNumber}</p>
                  <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-mono">Order #{mushakDoc.orderNumber}</p>
                  <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">Order date (Dhaka): {statementOrderDate(mushakDoc.date)}</p>
                </div>
                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border uppercase ${mushakDoc.paymentStatus === 'paid' ? 'text-emerald-700 bg-emerald-50 border-emerald-100' : 'text-amber-700 bg-amber-50 border-amber-100'}`}>
                  {mushakDoc.paymentStatus}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 dark:bg-background rounded-xl p-3 space-y-0.5">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-neutral-500 dark:text-neutral-400">Seller</p>
                  <p className="font-bold">{mushakDoc.seller.name}</p>
                  <p className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{mushakDoc.seller.address}</p>
                  <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">TIN/BIN not verified for statutory invoicing</p>
                </div>
                <div className="bg-slate-50 dark:bg-background rounded-xl p-3 space-y-0.5">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-neutral-500 dark:text-neutral-400">Buyer</p>
                  <p className="font-bold">{mushakDoc.buyer.name}</p>
                  <p className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{mushakDoc.buyer.address}</p>
                  <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400"></p>
                </div>
              </div>

              <StatementProcurement reference={mushakDoc.procurementReference}/>

              <table className="w-full">
                <thead>
                  <tr className="text-left text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 border-b border-slate-100 dark:border-neutral-800">
                    <th className="py-1.5">Item</th>
                    <th className="py-1.5 text-right">Qty</th>
                    <th className="py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {mushakDoc.items.map((it, i) => (
                    <tr key={i} className="border-b border-slate-50">
                      <td className="py-1.5"><StatementLineItem line={it}/></td>
                      <td className="py-1.5 text-right font-semibold">{it.quantity}</td>
                      <td className="py-1.5 text-right font-bold">{formatPrice(it.totalPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-neutral-800 text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                <div className="flex justify-between"><span>Subtotal</span><span className="font-semibold text-slate-900 dark:text-neutral-100">{formatPrice(mushakDoc.subtotal)}</span></div>
                <StatementFreight statement={mushakDoc}/>
                <div className="flex justify-between"><span>VAT</span><span>Not separately recorded</span></div>
                <StatementAdjustments statement={mushakDoc}/>
                <div className="flex justify-between items-baseline pt-1.5 border-t border-slate-200 dark:border-neutral-800">
                  <span className="font-bold text-slate-900 dark:text-neutral-100">{mushakDoc.documentType === "supplier_order_statement" ? "Shipment statement total (BDT)" : "Recorded charge (BDT)"}</span>
                  <span className="text-lg font-black text-primary">{formatPrice(mushakDoc.grandTotal)}</span>
                </div>
                <StatementFundsRecord statement={mushakDoc}/>
                <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 pt-1">Payment method: {mushakDoc.paymentMethod || '—'} · status {mushakDoc.paymentStatus}.</p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default InvoiceManagementPage
