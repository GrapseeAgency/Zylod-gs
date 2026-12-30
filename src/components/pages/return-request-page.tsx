'use client'
import type {OrderPickingIdentity} from '@/lib/order-picking-identity'
import {SellerPickingLabel} from '@/components/shared/seller-picking-label'
import { recordedPurchaseBasisLabel, type RecordedPurchaseBasis } from '@/lib/recorded-purchase-basis'
import { formatSettlementBdt } from '@/lib/settlement-display'

import { useWebLocale } from '@/lib/web-locale'
import { useAuthStore } from '@/store/auth-store'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useNavigationStore } from '@/store/navigation-store'
import {
  ArrowLeft, Minus, Plus,
  Package, ChevronRight, AlertCircle, RefreshCw, LogIn, Box
} from 'lucide-react'

interface OrderItem {
  id: string
  productId: string
  quantity: number
  unitPrice: number
  totalPrice: number
  pickingIdentity?: OrderPickingIdentity|null
  purchaseBasis?: RecordedPurchaseBasis|null
  product: { id: string; name: string; thumbnailUrl: string | null; unit: string; slug: string } | null
  variant: { id: string; variantName: string; variantValue: string } | null
}

interface SubOrder {
  id: string
  status: string
  supplier: { companyName: string } | null
  items: OrderItem[]
}

interface OrderData {
  id: string
  orderNumber: string
  totalAmount: number
  paymentStatus: string
  placedAt: string
  subOrders: SubOrder[]
}

type PendingReturn = { key: string; hash: string }

async function returnFingerprint(body: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)))
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,'0')).join('')
}

const REASONS = [
  { value: 'damaged', label: 'Damaged on arrival' },
  { value: 'wrong', label: 'Wrong item received' },
  { value: 'defect', label: 'Manufacturing defect' },
  { value: 'specs', label: 'Not as specified in catalog' },
]

export function ReturnRequestPage({ pageParams: _pageParams }: { pageParams?: Record<string, string> }) {
  const {t,language}=useWebLocale()
  const { navigate, goBack, pageParams: storeParams } = useNavigationStore()
  const pageParams = _pageParams || storeParams || {}
  const orderId = pageParams.orderId || pageParams.id || ''
  const buyer = useAuthStore(s=>s.isAuthenticated && s.user?.userType==='buyer' ? s.user : null)
  const scope = buyer?.id && orderId ? `zylod-return-retry:${buyer.id}:${orderId}` : null
  const scopeRef=useRef(scope);scopeRef.current=scope
  const [pending,setPending] = useState<PendingReturn|null>(null)
  const submittingRef=useRef(false)
  useEffect(()=>{
    submittingRef.current=false
    setSubmitting(false)
    try {
      const saved=scope?JSON.parse(sessionStorage.getItem(scope)||'null'):null
      setPending(saved?.key && saved?.hash ? saved : null)
    }catch{setPending(null)}
  },[scope])
  const clearPending=()=>{
    if(scope)try{sessionStorage.removeItem(scope)}catch{/* in-memory retry only */}
    setPending(null)
  }


  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [needsAuth, setNeedsAuth] = useState(false)
  const [order, setOrder] = useState<OrderData | null>(null)

  const [selectedItems, setSelectedItems] = useState<Record<string, boolean>>({})
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [comments, setComments] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const fetchOrder = useCallback(async () => {
    if (!orderId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    setNotFound(false)
    setNeedsAuth(false)
    setSubmitError(null)
    try {
      const res = await fetch(`/api/orders/${orderId}`)
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        if (res.status === 404) setNotFound(true)
        else if (res.status === 401) setNeedsAuth(true)
        else setError(data?.error || `Failed to load order (${res.status})`)
        setOrder(null)
        return
      }
      setOrder(data?.data || null)
      // start with nothing pre-selected — the buyer picks what to return
      setSelectedItems({})
      setQuantities({})
      setReasons({})
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Network error while loading order')
      setOrder(null)
    } finally {
      setLoading(false)
    }
  }, [orderId, buyer?.id])

  useEffect(() => {
    fetchOrder()
  }, [fetchOrder])

  const items = useMemo<OrderItem[]>(() => {
    if (!order) return []
    return order.subOrders.filter(so=>so.status==='delivered').flatMap((so) => so.items || [])
  }, [order])

  const toggleItem = (id: string) => {
    setSelectedItems((prev) => ({ ...prev, [id]: !prev[id] }))
    setQuantities((prev) => ({ ...prev, [id]: prev[id] ?? String(Math.min(1, items.find(item => item.id === id)?.quantity ?? 1)) }))
  }

  const quantityFor = (id: string) => {
    const value = exactPurchaseQuantity(quantities[id])
    const ordered = items.find(item => item.id === id)?.quantity
    return value !== null && ordered !== undefined && value <= ordered ? value : null
  }

  const handleQtyChange = (id: string, delta: number, max: number) => {
    // An explicit button press changes a valid quantity. A typed invalid
    // value stays visible; never correct or round it behind the buyer's back.
    const current = quantityFor(id)
    if(current===null)return
    const next = Math.max(0.01, Math.min(max, (Math.round(current * 100) + delta * 100) / 100))
    if(exactPurchaseQuantity(next)!==null) setQuantities(prev=>({...prev,[id]:String(next)}))
  }

  const selectedIds = Object.keys(selectedItems).filter(k=>selectedItems[k])
  const selectedCount = selectedIds.length
  const invalidQuantity = selectedIds.some(id=>quantityFor(id)===null)
  const totalRefund = invalidQuantity ? null : items.reduce((sum,item)=>selectedItems[item.id]?sum+item.unitPrice*quantityFor(item.id)!:sum,0)
  const missingReason = selectedIds.some(id=>!reasons[id])
  const paid = order?.paymentStatus==='paid'

  const handleContinue = async () => {
    if (!scope || !orderId || !paid || submittingRef.current || !selectedCount || invalidQuantity) return
    if (missingReason) {
      setSubmitError('Please choose a reason for every selected item.')
      return
    }
    submittingRef.current=true
    setSubmitting(true)
    setSubmitError(null)
    const body = {
      items: [...selectedIds].sort().map(id=>({
        itemId:id, reason:reasons[id], quantity:quantityFor(id)!, comments:comments.trim()||undefined
      })),
    }
    try {
      const hash=await returnFingerprint(body)
      if(scopeRef.current!==scope)return
      if(pending && pending.hash!==hash) {
        setSubmitError(t('The previous return result is not confirmed. Re-enter the same request to retry, or review your recorded returns before starting a different request.'))
        return
      }
      const operation=pending??{key:crypto.randomUUID(),hash}
      setPending(operation)
      try{sessionStorage.setItem(scope,JSON.stringify(operation))}catch{/* in-memory retry only */}
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/return`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key':operation.key },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => null)
      if(scopeRef.current!==scope)return
      if(res.ok&&data?.success&&typeof data.data?.id==='string'){
        clearPending()
        navigate('return-detail', { orderId, returnId:data.data.id })
        return
      }
      // A conflict, expiry or uncertain response can still concern a recorded
      // earlier filing. Retain the exact key until consciously reviewed.
      if (res.status === 401) {
        setNeedsAuth(true)
        setSubmitError(t('Your session has expired. Sign in and retry the same return request.'))
      } else {
        if(res.status>=400 && res.status<500 && ![408,409,429].includes(res.status))clearPending()
        setSubmitError(data?.error || t('Could not confirm this return request. Retry the same request.'))
      }
    } catch {
      if(scopeRef.current===scope)setSubmitError(t('Could not confirm this return request. Retry the same request.'))
    } finally {
      if(scopeRef.current===scope){submittingRef.current=false;setSubmitting(false)}
    }
  }

  /* ─── No order id — honest state ─── */
  if (!orderId) {
    return (
      <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
        <main className="px-4 py-16 max-w-lg mx-auto text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 flex items-center justify-center mb-4">
            <Box className="h-9 w-9 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
          </div>
          <h1 className="text-base font-black text-slate-900 dark:text-neutral-100">{t("No order selected")}</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs mx-auto leading-relaxed">
            {t("Returns are started from a specific order. Open one of your delivered orders and choose “Return”.")}
          </p>
          <Button
            onClick={() => navigate('orders')}
            className="mt-6 bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 px-6 rounded-2xl shadow-md"
          >
            {t("View My Orders")}
          </Button>
        </main>
      </div>
    )
  }

  /* ─── Auth / not found / load error — honest states ─── */
  if (notFound || needsAuth || error) {
    return (
      <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
        <header className="md:hidden sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs">
          <div className="flex items-center gap-3">
            <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title={t("Back")}>
              <ArrowLeft className="h-5 w-5 text-primary" />
            </button>
            <h1 className="text-base font-bold text-primary">{t("Return Request")}</h1>
          </div>
        </header>
        <main className="px-4 py-16 max-w-lg mx-auto text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 flex items-center justify-center mb-4">
            {needsAuth ? <LogIn className="h-9 w-9 text-gray-400 dark:text-gray-500 dark:text-gray-400" /> : <AlertCircle className="h-9 w-9 text-gray-400 dark:text-gray-500 dark:text-gray-400" />}
          </div>
          <h1 className="text-base font-black text-slate-900 dark:text-neutral-100">
            {notFound ? 'Order not found' : needsAuth ? 'Sign in required' : 'Couldn\u2019t load this order'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs mx-auto leading-relaxed">
            {notFound
              ? 'We couldn\u2019t find this order. It may belong to a different account.'
              : needsAuth
                ? 'Sign in with the buyer account that placed this order to request a return.'
                : error}
          </p>
          <div className="mt-6 flex flex-col gap-2 max-w-xs mx-auto">
            {needsAuth ? (
              <Button
                onClick={() => navigate('login')}
                className="w-full bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 rounded-2xl shadow-md"
              >
                {t("Sign In")}
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={fetchOrder}
                className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-11 rounded-2xl flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t("Try Again")}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={goBack}
              className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-10 rounded-2xl"
            >
              {t("Go Back")}
            </Button>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background pb-[calc(var(--bottom-nav-h)+140px)] md:pb-10 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="md:hidden sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title={t("Back")}>
            <ArrowLeft className="h-5 w-5 text-primary" />
          </button>
          <h1 className="text-base font-bold text-primary">{t("Return Request")}</h1>
        </div>
      </header>

      <main className="px-4 py-4 space-y-4 max-w-lg mx-auto md:max-w-2xl md:px-6 md:py-8 md:space-y-6">
        <h1 className="hidden md:block text-2xl font-bold text-primary">{t("Return Request")}</h1>

        {/* Progress Card — real order identity */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">Order #{order?.orderNumber}</h2>
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                {order?.placedAt
                  ? `Placed ${new Date(order.placedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
                  : null}
              </p>
            </div>
            <span className="bg-slate-100 dark:bg-card text-slate-600 dark:text-neutral-400 dark:text-neutral-500 text-[10px] font-black px-2.5 py-1 rounded-md capitalize">
              {order?.paymentStatus || ''}
            </span>
          </div>

          <div className="w-full bg-slate-100 dark:bg-card h-1.5 rounded-full overflow-hidden">
            <div className="bg-primary h-full rounded-full w-1/3" />
          </div>

          <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-medium">{t("Select items to return")}</p>
          <p className="text-xs text-muted-foreground leading-relaxed">{t('Submitting a return requests review only. It does not schedule collection, approve a refund or transfer money.')}</p>
        </div>

        {pending && <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/20 p-4 text-sm space-y-2 text-amber-900 dark:text-amber-200">
          <p>{t('A previous return request is not confirmed. Retry the same details, or review your recorded returns before starting a different request.')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={submitting} onClick={()=>navigate('return-detail',{orderId})}>{t('Review recorded returns')}</Button>
            <Button variant="outline" disabled={submitting} onClick={()=>{clearPending();setSubmitError(null)}}>{t('Start a different return request')}</Button>
          </div>
        </div>}

        {/* Section: Select Items */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Select Items")}</h2>

          {items.map((item) => {
            const isSelected = !!selectedItems[item.id]
            const qty = quantities[item.id] ?? String(Math.min(1, item.quantity))
            const exact = quantityFor(item.id)
            const identity=item.pickingIdentity, name=identity?.productName??item.product?.name??item.id
            const basis=item.purchaseBasis
            const unit=recordedPurchaseBasisLabel(basis)??t('Original purchasing unit not recorded')
            const orderedQty = item.quantity
            const image = item.product?.thumbnailUrl || null

            return (
              <div
                key={item.id} data-return-order-item={item.id}
                className={`bg-white dark:bg-gray-900 rounded-3xl border transition-all overflow-hidden shadow-2xs ${
                  isSelected ? 'border-primary ring-1 ring-primary/20 border-l-4 border-l-primary' : 'border-slate-200 dark:border-neutral-800'
                }`}
              >
                {/* Item Header */}
                <div className="p-4 flex gap-3 items-start">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleItem(item.id)}
                    aria-label={`${t("Select item")}: ${[name,identity?.variantLabel,identity?.variantSku].filter(Boolean).join(' · ')}`}
                    disabled={!paid || submitting}
                    className="size-6 rounded text-primary accent-primary mt-1 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                  />

                  <div className="w-16 h-16 rounded-2xl overflow-hidden shrink-0 border border-slate-200 dark:border-neutral-800">
                    {image ? (
                      <img src={image} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="flex items-center justify-center bg-gray-100 dark:bg-gray-900 dark:bg-gray-800 w-full h-full">
                        <Package className="h-5 w-5 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-neutral-100 line-clamp-2 leading-snug">
                      {name}
                    </h3>
                    <SellerPickingLabel identity={identity}/>
                    <div className="flex justify-between items-baseline mt-2">
                      <span className="text-xs font-black text-primary">
                        {formatSettlementBdt(item.unitPrice)}{' '}
                        <span className="text-[10px] font-normal text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                          / {unit}
                        </span>
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-medium">
                        {t("Qty:")}{" "}{orderedQty}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Return Details Form (Shown if item is checked) */}
                {isSelected && (
                  <div className="p-4 bg-slate-50 dark:bg-background/70 border-t border-slate-100 dark:border-neutral-800 space-y-4">
                    {/* Reason */}
                    <div className="space-y-1">
                      <label htmlFor={`return-reason-${item.id}`} className="text-sm font-semibold text-slate-800 dark:text-neutral-200">
                        {t("Reason for Return *")}
                      </label>
                      <select id={`return-reason-${item.id}`} disabled={submitting}
                        value={reasons[item.id] || ''}
                        onChange={(e) => setReasons((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        className="w-full h-11 rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 text-xs font-medium px-3 text-slate-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-primary/20"
                      >
                        <option value="">{t("Select a reason…")}</option>
                        {REASONS.map((r) => (
                          <option key={r.value} value={r.value}>{t(r.label)}</option>
                        ))}
                      </select>
                    </div>

                    {/* Quantity Stepper */}
                    <div className="space-y-1">
                      <label htmlFor={`return-qty-${item.id}`} className="text-sm font-semibold text-slate-800 dark:text-neutral-200">
                        {t("Quantity to Return")}
                      </label>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center border border-slate-200 dark:border-neutral-800 rounded-xl bg-white dark:bg-gray-900 p-1">
                          <button
                            onClick={() => handleQtyChange(item.id, -1, orderedQty)} aria-label={t("Decrease return quantity")} disabled={submitting||exact===null||exact<=0.01}
                            className="size-11 rounded-lg bg-slate-50 dark:bg-background hover:bg-slate-100 dark:bg-card dark:hover:bg-card flex items-center justify-center text-slate-600 dark:text-neutral-400 dark:text-neutral-500"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input id={`return-qty-${item.id}`} aria-label={t("Return quantity")} type="text" inputMode="decimal" autoComplete="off" value={qty}
                            disabled={submitting} aria-invalid={exact===null} aria-describedby={`return-qty-help-${item.id}`}
                            onChange={e => setQuantities(prev=>({...prev,[item.id]:e.target.value}))}
                            className="w-20 min-h-11 text-center text-base font-bold text-slate-900 dark:text-neutral-100 bg-transparent focus-visible:outline-2 focus-visible:outline-primary" />
                          <button
                            onClick={() => handleQtyChange(item.id, 1, orderedQty)} aria-label={t("Increase return quantity")} disabled={submitting||exact===null||exact>=orderedQty}
                            className="size-11 rounded-lg bg-slate-50 dark:bg-background hover:bg-slate-100 dark:bg-card dark:hover:bg-card flex items-center justify-center text-slate-600 dark:text-neutral-400 dark:text-neutral-500"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <span className="text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400">of {orderedQty} {unit}{" "}{t("ordered")}</span>
                      </div>
                      <p id={`return-qty-help-${item.id}`} className={exact===null?'text-xs text-destructive':'text-xs text-muted-foreground'}>
                        {t('Enter a positive exact quantity with up to two decimal places, no more than ordered.')}
                      </p>
                    </div>

                  </div>
                )}
              </div>
            )
          })}
        </div>

        {selectedCount>0 && <div className="bg-card rounded-2xl border p-4 space-y-2">
          <label htmlFor="return-comments" className="text-sm font-semibold">{t("Additional Comments")}</label>
          <Textarea id="return-comments" disabled={submitting} value={comments} onChange={e=>setComments(e.target.value)} placeholder={t("Describe the issue in detail...")} rows={3} className="text-sm"/>
          <p className="text-xs text-muted-foreground">{t('This note applies to the selected return lines.')}</p>
        </div>}
        {!paid && <p role="status" className="rounded-lg border bg-card p-3 text-sm">{t('Only paid orders may be returned. No request can be submitted for this order yet.')}</p>}

        {/* Empty order items — honest */}
        {items.length === 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 shadow-2xs text-center">
            <div className="w-16 h-16 mx-auto rounded-full bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 flex items-center justify-center mb-4">
              <Package className="h-7 w-7 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
            </div>
            <h2 className="text-sm font-black text-slate-900 dark:text-neutral-100">{t("Nothing to return")}</h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-sm mx-auto leading-relaxed">
              {t("There are no delivered order lines available to request a return.")}
            </p>
          </div>
        )}
      </main>

      {/* Sticky Bottom Bar */}
      {items.length > 0 && (
        <div className="fixed bottom-[var(--bottom-nav-h)] left-0 right-0 bg-white dark:bg-gray-900 border-t border-slate-100 dark:border-neutral-800 p-4 shadow-xl z-30 md:static md:bottom-auto md:border-0 md:bg-transparent md:p-0 md:shadow-none">
          <div className="max-w-lg md:max-w-2xl mx-auto space-y-2">
            {submitError && (
              <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-100 rounded-xl p-2.5 leading-relaxed flex items-start gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                {submitError}
              </p>
            )}

            <div className="flex justify-between items-baseline text-xs">
              <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                {t("Selected:")}{" "}<strong>{selectedCount}</strong> {t("order line(s)")}
              </span>
              <div className="text-right">
                <span className="text-slate-400 dark:text-neutral-500 dark:text-neutral-400 text-[10px] block">{t("Estimated Refund:")}</span>
                <span className="text-sm font-black text-primary">{totalRefund===null ? t("Check quantities") : formatSettlementBdt(totalRefund)}</span>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">{t('The estimate uses the selected line prices; the final eligible amount is checked by the server.')}</p>
            <Button
              onClick={handleContinue}
              disabled={!scope || !paid || selectedCount === 0 || submitting || missingReason || invalidQuantity}
              className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {t(submitting ? 'Submitting Request…' : pending ? 'Retry same return request' : 'Submit Return Request')}
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export default ReturnRequestPage
