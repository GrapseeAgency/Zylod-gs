'use client'
import type {OrderPickingIdentity} from '@/lib/order-picking-identity'
import {SellerPickingLabel} from '@/components/shared/seller-picking-label'
import { recordedPurchaseBasisLabel, type RecordedPurchaseBasis } from '@/lib/recorded-purchase-basis'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { useNavigationStore } from '@/store/navigation-store'
import {overallOrderStatus} from '@/lib/order-overall-status'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import { formatSettlementBdt } from '@/lib/settlement-display'
import {StatementProcurement,type StatementProcurementReference} from '@/components/rfq/statement-procurement-reference'
import { useAuthStore } from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import { useRealtimeRoom, type RealtimeRoomMessage } from '@/hooks/use-realtime-room'
import { toast } from 'sonner'
import { InspectionCard } from '@/components/shared/inspection-card'
import { ManualDeliveryAgreement } from '@/components/shared/manual-delivery-agreement'
import {agreedOrderOffer,OrderProcurementDetails,type NegotiatedOrderSource} from '@/components/rfq/order-provenance'
import {offerUnitLabel} from '@/lib/rfq-offer'
import {
  ArrowLeft, HelpCircle, Check, Package, Truck, Home,
  Download, AlertTriangle, MapPin, CreditCard, FileText, RefreshCw, XCircle,
  Wallet, Hourglass, Loader2, ReceiptText, Landmark, Info, CalendarClock
} from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'

// ── Real API types (GET /api/orders/[id]) ──────────────────────────────
interface ApiProduct { id: string; name: string; thumbnailUrl: string | null; unit: string | null; slug: string }

// Task 69-c: the order-room events that mean "refetch this order NOW". Every
// one of these is broadcast by a real write path: payment:submitted/verified/
// rejected (all four money paths), order:status (seller PATCH), order:cancelled
// (buyer + admin force-cancel), return:received (seller confirms receipt).
const LIVE_ORDER_EVENTS = new Set([
  'payment:submitted',
  'payment:verified',
  'payment:rejected',
  'order:status',
  'order:cancelled',
  'return:received',
])
interface ApiVariant { id: string; variantName: string; variantValue: string }
interface ApiItem {
  id: string
  productId: string
  quantity: number
  unitPrice: number
  totalPrice: number
  product: ApiProduct
  pickingIdentity?: OrderPickingIdentity|null
  purchaseBasis?: RecordedPurchaseBasis|null
  variant: ApiVariant | null
}
interface ApiTracking { id: string; status: string; location: string | null; note: string | null; lat: number | null; lng: number | null; trackedAt: string }
interface ApiSubOrder {
  id: string
  supplierId: string
  supplier: { companyName: string; slug: string; ratingAvg: number; ratingCount: number } | null
  subtotal: number
  shippingCost: number | null
  // Task 95: which courier the buyer picked for this shipment (null = none).
  shippingMethodName: string | null
  status: string
  trackingNumber: string | null
  receiptConfirmed?: boolean
  settlementReleased?:boolean
  estimatedDelivery: string | null
  createdAt: string
  updatedAt: string
  items: ApiItem[]
  tracking: ApiTracking[]
}
interface ApiPayment { id: string; method: string; amount: number; status: string; transactionId: string | null; paidAt: string | null }

/** Real shape of GET /api/orders/[id]/receipt (Task 128-c). */
interface ReceiptData {
  orderNumber: string
  orderDate: string
  paymentMethod: string
  paymentStatus: string
  items: { id: string; productName: string; sku: string; quantity: number; unitPrice: number; total: number }[]
  subtotal: number
  shipping: number
  tax: number
  discount: number
  otherCharge: number
  total: number
  currency: string
  procurementReference?: StatementProcurementReference | null
  buyer: { name: string; businessName: string | null }
  shippingAddress: { address: string; city: string; district: string; country: string } | null
}
interface ApiOrderDetail {
  id: string
  orderNumber: string
  buyerId: string
  totalAmount: number
  /** Task 100: the platform campaign stamp (snapshot survives promotion deletion). */
  promotionName: string | null
  promotionDiscount: number
  paymentStatus: string
  placedAt: string
  updatedAt: string
  shippingAddress: {
    id: string; label: string | null; addressLine1: string; addressLine2: string | null
    city: string; district: string | null; postalCode: string | null
  } | null
  payments: ApiPayment[]
  subOrders: ApiSubOrder[]
  procurement?:NegotiatedOrderSource|null
}

// ── Manual payment submission (Task 56-b) ────────────────────────────
// Method dropdown entries map to the REAL payments.method enum
// (prisma/schema.prisma: cod | bank_transfer | card | mobile_banking | wallet).
// bKash/Nagad/Rocket are mobile_banking + a brand — the brand rides in the
// submit payload exactly as POST /api/orders/[id]/payment-submit stores it.
const PAYMENT_METHOD_OPTIONS: { value: string; brand?: string; label: string }[] = [
  { value: 'mobile_banking', brand: 'bKash', label: 'bKash (mobile banking)' },
  { value: 'mobile_banking', brand: 'Nagad', label: 'Nagad (mobile banking)' },
  { value: 'mobile_banking', brand: 'Rocket', label: 'Rocket (mobile banking)' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cod', label: 'Cash on Delivery' },
]

const TRXID_PATTERN = /^[A-Za-z0-9\-_]{6,64}$/
const SENDER_PATTERN = /^\+?[0-9]{6,20}$/

function PlaceholderImage() {
  return (
    <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-gray-900 dark:bg-gray-800">
      <Package className="h-5 w-5 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
    </div>
  )
}

/**
 * Task 80: timeline styles for the REAL orderTracking rows — seller
 * transitions (pending→confirmed→packed→shipped→delivered/cancelled/returned)
 * and the driver-GPS milestones (picked_up/in_transit/out_for_delivery) share
 * the table, so both families get honest colors here.
 */
const TIMELINE_STYLES: Record<string, { dot: string; chip: string }> = {
  pending: { dot: 'bg-slate-400', chip: 'bg-slate-100 dark:bg-card text-slate-600 dark:text-neutral-400 dark:bg-card dark:text-neutral-300' },
  confirmed: { dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400' },
  packed: { dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400' },
  picked_up: { dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-400' },
  shipped: { dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-400' },
  in_transit: { dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-400' },
  out_for_delivery: { dot: 'bg-sky-600', chip: 'bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-400' },
  delivered: { dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400' },
  cancelled: { dot: 'bg-red-500', chip: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-400' },
  returned: { dot: 'bg-red-500', chip: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-400' },
}

function timelineStyle(status: string) {
  return TIMELINE_STYLES[status] ?? TIMELINE_STYLES.pending
}

function timelineTime(iso: string) {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** One REAL orderTracking row (seller transition, driver milestone, or creation). */
function TimelineRow({ row, isLast }: { row: ApiTracking; isLast?: boolean }) {
  const st = timelineStyle(row.status)
  return (
    <li className="relative flex gap-2.5 pb-2.5 last:pb-0">
      {/* Task 85: a real timeline look — the connector line runs dot to dot */}
      {!isLast && (
        <span
          aria-hidden
          className="absolute left-[4.5px] top-4 bottom-0 w-px bg-slate-200 dark:bg-gray-700"
        />
      )}
      <span aria-hidden className={`relative z-10 mt-1 h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white dark:ring-neutral-900 ${st.dot}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${st.chip}`}>
            {row.status.replace(/_/g, ' ')}
          </span>
          {row.location && <span className="text-[11px] font-bold text-slate-700 dark:text-neutral-300">{row.location}</span>}
          <span className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{timelineTime(row.trackedAt)}</span>
        </div>
        {row.note && <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-0.5 break-words">{row.note}</p>}
      </div>
    </li>
  )
}

/**
 * Task 80: the buyer-facing tracking timeline for ONE shipment — the REAL
 * orderTracking rows this order already accumulated (creation row, every
 * seller transition, driver milestones). Collapsed shows the latest event;
 * expanding shows the full history, newest first.
 */
function ShipmentTimeline({ rows }: { rows: ApiTracking[] }) {
  const [open, setOpen] = useState(false)
  const ordered = [...rows].sort(
    (a, b) => new Date(b.trackedAt).getTime() - new Date(a.trackedAt).getTime()
  )
  if (ordered.length === 0) return null
  return (
    <div className="rounded-xl border border-slate-100 dark:border-neutral-800 bg-slate-50/60 dark:bg-background/40 p-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 text-left min-h-11"
      >
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
          <Truck className="h-3.5 w-3.5" aria-hidden />
          Tracking timeline ({ordered.length} event{ordered.length === 1 ? '' : 's'})
        </span>
        <span className="text-[10px] font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{open ? 'Hide' : 'Show all'}</span>
      </button>
      <ul className="mt-2 space-y-0">
        {(open ? ordered : ordered.slice(0, 1)).map((row, i) => (
          <TimelineRow key={row.id} row={row} isLast={open ? i === ordered.length - 1 : true} />
        ))}
      </ul>
    </div>
  )
}

export function OrderDetailPage({pageParams:given}:{pageParams?:Record<string,string>}){
  const stored=useNavigationStore(s=>s.pageParams),owner=useAuthStore(s=>s.user?.id)
  const pageParams=given??stored??{}
  return <OrderDetailBody key={JSON.stringify([owner,pageParams.orderId||pageParams.id||''])} pageParams={pageParams}/>
}
function OrderDetailBody({pageParams}:{pageParams:Record<string,string>}) {
  const {t,language}=useWebLocale()
  const {navigate,goBack}=useNavigationStore()
  const user=useAuthStore(s=>s.user)
  const orderId=pageParams.orderId||pageParams.id||''
  // Task 68-c: a payment notification deep-link carries the exact payments
  // row (?page=order-detail&orderId=X&payment=Y) — the matching chip is
  // highlighted and scrolled into view when the order loads.
  const highlightPaymentId = pageParams.payment || ''
  const highlightShipmentId = pageParams.subOrderId || ''

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmingReceipt, setConfirmingReceipt] = useState<string | null>(null)
  const [needsAuth, setNeedsAuth] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [order, setOrder] = useState<ApiOrderDetail | null>(null)

  // ── Submit-payment dialog state (Task 56-b) ──────────────────────────
  const [payDialogOpen, setPayDialogOpen] = useState(false)
  const [payMethodIdx, setPayMethodIdx] = useState(0)
  const [payAmount,setPayAmount]=useState('')
  const [payTrxId, setPayTrxId] = useState('')
  const [paySender, setPaySender] = useState('')
  const [payNote, setPayNote] = useState('')
  const [paySubmitting, setPaySubmitting] = useState(false)
  const [payError, setPayError] = useState('')
  // Task 128-a: real receiving-account instructions (POST payments/initiate)
  // fetched for the selected transfer method — where the money actually goes.
  const [payInstructions, setPayInstructions] = useState<Record<string, string> | null>(null)
  const [payInstructionsLoading, setPayInstructionsLoading] = useState(false)
  const [payInstructionsError, setPayInstructionsError] = useState('')
  const instructionRequest=useRef(0)
  // Task 128-c: real receipt (GET orders/[id]/receipt) rendered in a dialog.
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [receiptLoading, setReceiptLoading] = useState(false)
  const [receiptError, setReceiptError] = useState('')
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)

  // ── Cancel-order state (Task 57-a/58) ────────────────────────────────
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  // Task 58: when set, the confirm dialog targets ONE shipment only.
  const [scopedShipment, setScopedShipment] = useState<{ id: string; label: string } | null>(null)

  // Task 68-c: the deep-linked payment chip scrolls into view once loaded.
  const highlightedShipmentRef = useRef<HTMLDivElement | null>(null)
  const highlightedPaymentRef = useRef<HTMLDivElement | null>(null)

  const loadOrder = useCallback(async () => {
    if (!orderId) { setLoading(false); return }
    setLoading(true)
    setError('')
    setNeedsAuth(false)
    setNotFound(false)
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, { credentials: 'include' })
      if (res.status === 401) { setNeedsAuth(true); setOrder(null); return }
      if (res.status === 404) { setNotFound(true); setOrder(null); return }
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        setError(json?.error || `Failed to load order (HTTP ${res.status})`)
        setOrder(null)
        return
      }
      setOrder(json.data as ApiOrderDetail)
    } catch {
      setError('Network error while loading this order. Check your connection and retry.')
      setOrder(null)
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => { loadOrder() }, [loadOrder])

  // ── Task 69-c: LIVE order room ────────────────────────────────────────────
  // The buyer's order page joins order:<id> (token minted by the delivery
  // room-token endpoint, which authorizes the order's buyer). Every real
  // event on that room — payment submitted/verified/rejected (all FOUR money
  // paths broadcast here), seller status changes, cancels, return receipts —
  // triggers ONE honest refetch: the fetch is the truth, the socket only says
  // WHEN. Before this, a buyer staring at the page saw nothing until they
  // reloaded, even while the decision they were waiting for landed.
  const loadOrderRef = useRef(loadOrder)
  useEffect(() => { loadOrderRef.current = loadOrder }, [loadOrder])

  const { connected: orderRoomConnected } = useRealtimeRoom(orderId ? [`order:${orderId}`] : [], {
    getToken: useCallback(async (room: string) => {
      try {
        const oid = room.slice('order:'.length)
        const res = await fetch(`/api/delivery/orders/${encodeURIComponent(oid)}/room-token`, {
          credentials: 'include',
        })
        if (!res.ok) return null
        const json = (await res.json()) as { success?: boolean; token?: unknown }
        return typeof json.token === 'string' && json.token.length > 0 ? json.token : null
      } catch {
        return null
      }
    }, []),
    onEvent: useCallback((msg: RealtimeRoomMessage) => {
      if (!LIVE_ORDER_EVENTS.has(msg.event)) return
      void loadOrderRef.current()
    }, []),
  })

  // Task 68-c: once the order (and its payments) is on screen, bring the
  // deep-linked payment chip into view. A stale/foreign payment id simply
  // has no chip — nothing scrolls, nothing highlights (honest no-op).
  useEffect(() => {
    if (!loading && order && highlightPaymentId && highlightedPaymentRef.current) {
      highlightedPaymentRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [loading, order, highlightPaymentId])
  useEffect(()=>{
    if(!loading && order?.id===orderId && highlightShipmentId && !highlightPaymentId && highlightedShipmentRef.current){
      highlightedShipmentRef.current.focus({preventScroll:true})
      highlightedShipmentRef.current.scrollIntoView({block:'center'})
    }
  },[loading,order,orderId,highlightShipmentId,highlightPaymentId])

  const openPayDialog = () => {
    setPayAmount('');setPayMethodIdx(0)
    setPayTrxId('')
    setPaySender('')
    setPayNote('')
    setPayError('')
    setPayInstructions(null)
    setPayInstructionsError('')
    setPayDialogOpen(true)
  }

  // Task 128-a: fetch the REAL payment instructions for the selected method.
  // The initiate route reuses an existing pending payment for the same method,
  // so repeated opens never stack rows. Unset env accounts produce an honest
  // 503 — shown verbatim, never papered over.
  const fetchPayInstructions=async()=>{
    const selected=PAYMENT_METHOD_OPTIONS[payMethodIdx]
    if(!order||!selected||!['bank_transfer','mobile_banking'].includes(selected.value))return
    const seq=++instructionRequest.current
    setPayInstructions(null);setPayInstructionsLoading(true);setPayInstructionsError('')
    try{
      const r=await fetch('/api/orders/'+encodeURIComponent(order.id)+'/payments/initiate',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify({method:selected.value})})
      const j=await r.json()
      if(seq!==instructionRequest.current)return
      if(!r.ok||!j.success||j.data?.orderId!==order.id){setPayInstructionsError(j.error||t('Receiving details are unavailable.'));return}
      const key=selected.value==='bank_transfer'?'bank':selected.brand
      const channel=typeof key==='string'?j.data?.instructions?.[key]:null
      if(!key||typeof channel!=='string'||!channel.trim()){setPayInstructionsError(t('No receiving account is configured for this method.'));return}
      setPayInstructions({[key]:channel})
    }catch{if(seq===instructionRequest.current)setPayInstructionsError(t('Receiving details are unavailable.'))}
    finally{if(seq===instructionRequest.current)setPayInstructionsLoading(false)}
  }
  useEffect(()=>{
    instructionRequest.current++;setPayInstructions(null);setPayInstructionsLoading(false);setPayInstructionsError('')
    return ()=>{instructionRequest.current++}
  },[payDialogOpen,payMethodIdx,orderId])

  // Task 128-c: load the real receipt document for paid / partially-paid orders.
  const openReceipt = async () => {
    if (!order) return
    setReceiptOpen(true)
    setReceiptLoading(true)
    setReceiptError('')
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/receipt`, { credentials: 'include' })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setReceiptError(json?.error || `Could not load the receipt (HTTP ${res.status})`)
        return
      }
      setReceipt((json?.data as ReceiptData) ?? null)
    } catch {
      setReceiptError('Network error while loading the receipt. Check your connection and retry.')
    } finally {
      setReceiptLoading(false)
    }
  }

  const submitPayment = async () => {
    if (!order) return
    const amount=exactPurchaseQuantity(payAmount)
    if(amount===null||amount>remainingDue){setPayError(t('Enter the amount actually paid in BDT, up to the verified remaining balance, using at most two decimal places.'));return}
    const trimmedTrx = payTrxId.trim()
    if (!TRXID_PATTERN.test(trimmedTrx)) {
      setPayError('Transaction ID must be 6-64 characters (letters, numbers, dash or underscore).')
      return
    }
    const trimmedSender = paySender.trim()
    if (trimmedSender && !SENDER_PATTERN.test(trimmedSender)) {
      setPayError('Sender number must be 6-20 digits, optionally starting with +.')
      return
    }
    const method = PAYMENT_METHOD_OPTIONS[payMethodIdx]
    setPaySubmitting(true)
    setPayError('')
    try {
      const body: Record<string, unknown> = {
        method: method.value,
        transactionId: trimmedTrx,
        amount,
      }
      if (method.brand) body.brand = method.brand
      if (trimmedSender) body.senderNumber = trimmedSender
      if (payNote.trim()) body.note = payNote.trim()
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/payment-submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => null)
      if (res.status!==201||!json?.success||!json.data?.paymentId||json.data?.status!=='pending') {
        setPayError(json?.error || `Submission failed (HTTP ${res.status})`)
        return
      }
      toast.success('Payment submitted for verification', {
        description: `${trimmedTrx} · ${t('Awaiting verification. This is not a confirmed payment.')}`,
      })
      setPayDialogOpen(false)
      loadOrder()
    } catch {
      setPayError('Network error while submitting your payment. Check your connection and retry.')
    } finally {
      setPaySubmitting(false)
    }
  }

  // ── Task 57-a: buyer self-service cancellation (whole order) ────────
  const cancelOrder = () => {
    setScopedShipment(null)
    setCancelDialogOpen(true)
  }

  // ── Task 58: cancel ONE shipment on a multi-supplier order ─────────
  const cancelShipment = (subOrderId: string, label: string) => {
    setScopedShipment({ id: subOrderId, label })
    setCancelDialogOpen(true)
  }

  const confirmCancel = async () => {
    if (!order) return
    setCancelling(true)
    try {
      const body = scopedShipment ? { subOrderIds: [scopedShipment.id] } : undefined
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: 'POST',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        credentials: 'include',
        body: body ? JSON.stringify(body) : undefined,
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(json?.error || `Cancellation failed (HTTP ${res.status})`)
        setCancelDialogOpen(false)
        setScopedShipment(null)
        return
      }
      const d = json?.data ?? {}
      const remaining = typeof d.remainingActive === 'number' ? d.remainingActive : null
      toast.success(scopedShipment ? 'Shipment cancelled' : 'Order cancelled', {
        description:
          `${d.subOrdersCancelled ?? 0} shipment(s) cancelled · stock restored` +
          (typeof d.totalAmount === 'number' && typeof d.totalBefore === 'number' && d.totalAmount !== d.totalBefore
            ? ` · order total now ${formatSettlementBdt(d.totalAmount)}`
            : '') +
          (d.paymentsVoided ? ` · ${d.paymentsVoided} pending payment reference voided` : '') +
          (remaining !== null && remaining > 0 ? ` · ${remaining} shipment(s) remain active` : ''),
      })
      setCancelDialogOpen(false)
      setScopedShipment(null)
      loadOrder()
    } catch {
      toast.error('Network error while cancelling. Check your connection and retry.')
    } finally {
      setCancelling(false)
    }
  }

  // ── Honest empty / guard states ───────────────────────────────────────
  if (!loading && !orderId) {
    return (
      <div className="min-h-screen bg-background pb-20 md:pb-8 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <FileText className="h-10 w-10 text-slate-300 mx-auto" />
          <h1 className="text-base font-black">No order selected</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Pick an order from your order history to see its details.</p>
          <Button onClick={() => navigate('my-orders')} className="h-10 px-5 rounded-xl text-xs font-bold">View My Orders</Button>
        </div>
      </div>
    )
  }

  if (!loading && needsAuth) {
    return (
      <div className="min-h-screen bg-background pb-20 md:pb-8 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <AlertTriangle className="h-10 w-10 text-amber-500 mx-auto" />
          <h1 className="text-base font-black">Sign in required</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">You need to be signed in to view this order.</p>
          <Button onClick={() => navigate('login')} className="h-10 px-5 rounded-xl text-xs font-bold">Sign In</Button>
        </div>
      </div>
    )
  }

  if (!loading && notFound) {
    return (
      <div className="min-h-screen bg-background pb-20 md:pb-8 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <XCircle className="h-10 w-10 text-slate-300 mx-auto" />
          <h1 className="text-base font-black">Order not found</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">This order does not exist or is not visible to your account.</p>
          <Button onClick={() => navigate('my-orders')} className="h-10 px-5 rounded-xl text-xs font-bold">View My Orders</Button>
        </div>
      </div>
    )
  }

  if (!loading && error) {
    return (
      <div className="min-h-screen bg-background pb-20 md:pb-8 text-slate-900 dark:text-neutral-100 flex items-center justify-center px-4">
        <div className="text-center max-w-xs space-y-3">
          <AlertTriangle className="h-10 w-10 text-red-500 mx-auto" />
          <h1 className="text-base font-black">Could not load order</h1>
          <p className="text-xs text-red-600 dark:text-red-400 break-words">{error}</p>
          <Button onClick={loadOrder} variant="outline" className="h-10 px-5 rounded-xl text-xs font-bold gap-2">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </Button>
        </div>
      </div>
    )
  }

  // ── Loading — the standard page loader (never fake rows) ──────────────
  if (loading) {
    return <PageLoader />
  }

  // order is non-null here (all other paths returned above)
  if (!order) return null

  // ── Real derived values ───────────────────────────────────────────────
  const isBuyerOwner = !!user && user.id === order.buyerId
  // Honest remaining due: total minus what verification has actually accepted.
  const receipts=order.payments.filter(p=>p.status==='success')
  const amountsKnown=Number.isFinite(order.totalAmount)&&(order.paymentStatus!=='partial'||receipts.length>0)&&receipts.every(p=>typeof p.amount==='number'&&Number.isFinite(p.amount)&&p.amount>0)
  const remainingDue=amountsKnown?Math.max(0,Math.round(order.totalAmount*100)-receipts.reduce((sum,p)=>sum+Math.round(p.amount*100),0))/100:0
  const canRecordCod=order.payments.some(p=>p.method==='cod'&&p.status==='pending')&&order.subOrders.some(s=>s.status==='delivered')&&order.subOrders.every(s=>['delivered','cancelled'].includes(s.status))
  const canSubmitPayment=isBuyerOwner&&['unpaid','partial'].includes(order.paymentStatus)&&remainingDue>0&&order.subOrders.some(s=>s.status&&s.status!=='cancelled')
  // Task 57-a: mirror of the API guards — money not verified yet AND nothing
  // has moved past confirmed. A cancelled order shows no cancel button.
  const canCancelOrder =
    isBuyerOwner && order.paymentStatus==='unpaid' &&
    order.subOrders.length > 0 &&
    order.subOrders.every((so) => ['pending', 'confirmed'].includes((so.status || 'pending').toLowerCase()))
  const hasPendingVerification = order.payments.some((p) => p.status === 'pending' && !!p.transactionId)
  const confirmReceipt = async (shipmentId: string) => {
    if (!window.confirm('Confirm that this shipment has arrived and you accept it? Eligible verified funds will be released to the supplier. Report any problems before confirming.')) return
    setConfirmingReceipt(shipmentId)
    try {
      const response = await fetch('/api/orders/' + encodeURIComponent(order.id) + '/confirm-receipt', { method:'POST', headers:{ 'Content-Type':'application/json' }, credentials:'include', body:JSON.stringify({subOrderId:shipmentId}) })
      const data=await response.json()
      if(!response.ok || !data.success) { toast.error(data.error || 'Could not confirm receipt'); return }
      toast.success(data.data.message || 'Receipt confirmed')
      await loadOrder()
    } catch { toast.error('Could not confirm receipt. Try again.') }
    finally { setConfirmingReceipt(null) }
  }
  const status = order.subOrders.length&&order.subOrders.every(s=>['pending','confirmed','packed','shipped','delivered','cancelled','returned'].includes(s.status))?overallOrderStatus(order.subOrders.map(s=>s.status)):'unknown'
  const subtotal = order.subOrders.reduce((sum, so) => sum + (typeof so.subtotal === 'number' ? so.subtotal : 0), 0)
  const shipping = order.subOrders.reduce((sum, so) => sum + (typeof so.shippingCost === 'number' ? so.shippingCost : 0), 0)
  const separateShippingCount = order.subOrders.filter(so => so.shippingCost === null && so.status !== 'cancelled').length
  // Task 95: the couriers the buyer picked, for the receipt's shipping row.
  const shippingMethodNames = Array.from(
    new Set(order.subOrders.map((so) => so.shippingMethodName).filter((n): n is string => typeof n === 'string' && n.length > 0))
  )
  const allItems = order.subOrders.flatMap((so) => so.items || [])
  const statusLabel=t(status==='partial'?'Partial fulfillment':status.charAt(0).toUpperCase()+status.slice(1))
  const paymentStatusLabel = (order.paymentStatus || 'unpaid').toUpperCase()

  // Stepper progress from real statuses only
  const statuses = order.subOrders.map((s) => (s.status || 'pending').toLowerCase())
  const stepPacked = statuses.some((s) => ['processing', 'packed', 'shipped', 'delivered'].includes(s))
  const stepShipped = statuses.some((s) => ['shipped', 'delivered'].includes(s))
  const stepDelivered = statuses.length > 0 && statuses.every((s) => s === 'delivered')

  return (
    <div className="min-h-screen bg-background pb-20 md:pb-8 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title="Back">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <h1 className="text-sm font-bold truncate max-w-[180px]">Order #{order.orderNumber || '--'}</h1>
          </div>
          <button onClick={() => navigate('help-center')} className="p-1 text-slate-400 dark:text-neutral-500 dark:text-neutral-400 hover:text-slate-700 dark:text-neutral-300" title="Help">
            <HelpCircle className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main className="px-4 py-4 space-y-4 max-w-lg mx-auto md:px-6 md:py-6 md:max-w-2xl lg:max-w-6xl lg:grid lg:grid-cols-3 lg:gap-6 lg:space-y-0">
        {/* Status Card & 4-Step Progress */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-5 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm md:text-base font-black">
                Order #{order.orderNumber || '--'}
              </h2>
              <p className="text-xs md:text-sm text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                Placed {new Date(order.placedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
              </p>
            </div>
            <Button
              onClick={() => navigate('track-order', { orderId })}
              className="bg-primary hover:bg-primary/90 text-white font-bold h-9 px-4 rounded-xl text-xs shadow-xs shrink-0"
            >
              Track Order
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span data-order-status={status} className="bg-slate-100 dark:bg-card dark:bg-card text-slate-700 dark:text-neutral-300 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider">
              {statusLabel}
            </span>
            <span data-payment-status={order.paymentStatus} className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider ${
              order.paymentStatus === 'paid'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
                : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400'
            }`}>
              {paymentStatusLabel}
            </span>
            {hasPendingVerification && (
              <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-400">
                <Hourglass className="h-3 w-3" /> Payment verification pending
              </span>
            )}
          </div>

          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
            {t('Delivery estimates are shown on individual shipments when recorded.')}
          </p>

          {/* The summary is the order's aggregate state; mixed progress stays in the individual shipment cards. */}
          {['partial','cancelled','returned','unknown'].includes(status)?null:(
          <div className="flex items-center justify-between px-2 pt-2">
            {/* Step 1: Placed */}
            <div className="flex flex-col items-center">
              <div className="w-8 h-8 rounded-full bg-primary text-white flex items-center justify-center text-xs font-black shadow-xs">
                <Check className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-bold text-primary mt-1">Placed</span>
            </div>

            <div className="flex-1 h-0.5 bg-primary mx-1" />

            {/* Step 2: Packed */}
            <div className="flex flex-col items-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black shadow-xs ${stepPacked ? 'bg-primary text-white' : 'bg-slate-100 dark:bg-card dark:bg-card text-slate-400 dark:text-neutral-500'}`}>
                <Package className="h-4 w-4" />
              </div>
              <span className={`text-[10px] font-bold mt-1 ${stepPacked ? 'text-primary' : 'text-slate-400 dark:text-neutral-500'}`}>Packed</span>
            </div>

            <div className={`flex-1 h-0.5 mx-1 ${stepPacked ? 'bg-primary' : 'bg-slate-200 dark:bg-card'}`} />

            {/* Step 3: Shipped */}
            <div className="flex flex-col items-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black shadow-xs ${stepShipped ? 'bg-primary text-white' : 'bg-slate-100 dark:bg-card dark:bg-card text-slate-400 dark:text-neutral-500'}`}>
                <Truck className="h-4 w-4" />
              </div>
              <span className={`text-[10px] font-bold mt-1 ${stepShipped ? 'text-primary' : 'text-slate-400 dark:text-neutral-500'}`}>Shipped</span>
            </div>

            <div className={`flex-1 h-0.5 mx-1 ${stepShipped ? 'bg-primary' : 'bg-slate-200 dark:bg-card'}`} />

            {/* Step 4: Delivered */}
            <div className="flex flex-col items-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black ${stepDelivered ? 'bg-primary text-white' : 'bg-slate-100 dark:bg-card dark:bg-card text-slate-400 dark:text-neutral-500'}`}>
                <Home className="h-4 w-4" />
              </div>
              <span className={`text-[10px] font-bold mt-1 ${stepDelivered ? 'text-primary' : 'text-slate-400 dark:text-neutral-500'}`}>Delivered</span>
            </div>
          </div>)}
        </div>

        {!!order.procurement&&<div className="lg:col-span-2 min-w-0"><OrderProcurementDetails source={order.procurement}/></div>}
        {isBuyerOwner&&<div className="lg:col-span-2"><Button variant="outline" className="w-full min-h-11" onClick={()=>navigate('reorder',{orderId:order.id})}>{t('Repeat items')}</Button></div>}
        {/* Items in Order Card — grouped by shipment (Task 58) */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3 lg:col-span-2">
          <h2 className="text-xs md:text-sm font-bold">
            Items in Order ({allItems.length})
          </h2>

          {highlightShipmentId&&!order.subOrders.some(s=>s.id===highlightShipmentId)&&<p role="status" className="rounded-lg border p-3 text-sm">{t('The linked shipment is not present on this order.')}</p>}
          {order.subOrders.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400 py-4 text-center">No items recorded on this order.</p>
          ) : (
            <div className="space-y-4 pt-1">
              {order.subOrders.map((so) => {
                const soStatus = (so.status || 'pending').toLowerCase()
                const soCancellable =
                  canCancelOrder &&
                  ['pending', 'confirmed'].includes(soStatus)
                return (
                  <div key={so.id} ref={so.id===highlightShipmentId?highlightedShipmentRef:undefined}
                    tabIndex={so.id===highlightShipmentId?-1:undefined} data-linked-shipment={so.id===highlightShipmentId?so.id:undefined}
                    className={'rounded-2xl border border-slate-100 dark:border-neutral-800 p-3 space-y-3'+(so.id===highlightShipmentId?' ring-2 ring-primary':'')}>
                    {so.id===highlightShipmentId&&<p className="text-sm font-semibold text-primary">{t('Shipment linked from your notice')}</p>}
                    {!so.items?.length&&<p className="text-xs text-muted-foreground">{t('No items recorded for this shipment.')}</p>}
                    {so.estimatedDelivery&&!['cancelled','returned','delivered'].includes(soStatus)&&Number.isFinite(new Date(so.estimatedDelivery).getTime())&&<p className="text-sm">{t('Shipment delivery estimate')}: {new Date(so.estimatedDelivery).toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{year:'numeric',month:'short',day:'numeric'})}</p>}
                    {/* Shipment header: supplier + real status + per-shipment cancel */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                          Shipment · {so.supplier?.companyName || 'Supplier'}
                        </p>
                        <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 capitalize">{soStatus}</p>
                      </div>
                      {soCancellable && order.subOrders.length > 1 && (
                        <button
                          onClick={() => cancelShipment(so.id, so.supplier?.companyName || 'Supplier')}
                          disabled={cancelling}
                          className="text-[10px] font-bold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 border border-red-200 dark:border-red-900 rounded-lg px-2 py-1 hover:bg-red-50 dark:hover:bg-red-950 disabled:opacity-50"
                        >
                          Cancel this shipment
                        </button>
                      )}
                    </div>
                    {isBuyerOwner&&<Button variant="outline" className="min-h-11 w-full sm:w-auto h-auto whitespace-normal" onClick={()=>navigate('raise-complaint',{orderId:order.id,subOrderId:so.id})}>{t('File complaint about this shipment')}</Button>}
                    {isBuyerOwner && ['delivered','returned'].includes(soStatus) && order.paymentStatus === 'paid' && (so.receiptConfirmed&&so.settlementReleased ? <p className="text-xs text-emerald-600">Receipt confirmed</p> : <Button variant="outline" size="sm" disabled={confirmingReceipt !== null} onClick={() => confirmReceipt(so.id)}>{so.receiptConfirmed?'Retry confirmed settlement':soStatus==='returned'?'Confirm resolved return':'Confirm goods received'}</Button>)}
                    <div className="divide-y divide-slate-100 dark:divide-neutral-800">
                      {(so.items || []).map((item) => {
                        const historical=agreedOrderOffer(order.procurement,item.id)
                        const originalUnit=historical?offerUnitLabel(historical):recordedPurchaseBasisLabel(item.purchaseBasis)
                        return <div key={item.id} data-order-line={item.id} className="flex gap-3 items-start py-2">
                          <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-card dark:bg-card border border-slate-200 dark:border-neutral-800 dark:border-neutral-700 overflow-hidden shrink-0">
                            {item.product?.thumbnailUrl ? (
                              <img src={item.product.thumbnailUrl} alt={item.product?.name || 'Product'} className="w-full h-full object-cover" />
                            ) : (
                              <PlaceholderImage />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <h3 className="text-sm font-semibold break-words leading-snug">
                              {historical?.productName||item.pickingIdentity?.productName||item.product?.name||'--'}
                            </h3>
                            <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                              {historical?.variantId?`${historical.variantName}: ${historical.variantValue} · `:''}
                              {originalUnit?`Original purchasing unit: ${originalUnit}`:'Original purchasing unit not recorded'}
                            </p>
                            {!historical&&<SellerPickingLabel identity={item.pickingIdentity}/>}
                            <div className="flex flex-wrap items-baseline justify-between gap-1.5 mt-1.5">
                              <span className="text-xs font-black text-primary">
                                {formatSettlementBdt(item.totalPrice)}{' '}
                                <span className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-normal">
                                  ({formatSettlementBdt(item.unitPrice)}{originalUnit?'/'+originalUnit:' per recorded quantity'})
                                </span>
                              </span>
                              <span className="bg-slate-100 dark:bg-card dark:bg-card text-slate-700 dark:text-neutral-300 text-[10px] font-bold px-2 py-0.5 rounded-md">
                                Qty: {item.quantity}{originalUnit?' '+originalUnit:''}
                              </span>
                            </div>
                          </div>
                        </div>
                      })}
                    </div>
                    {so.shippingCost === null && <ManualDeliveryAgreement orderId={order.id} shipmentId={so.id} />}
                    {/* Task 80: the REAL tracking timeline for THIS shipment */}
                    {(so.tracking?.length ?? 0) > 0 && <ShipmentTimeline rows={so.tracking} />}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Payment Summary Card */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3 lg:col-start-3 lg:row-start-1 lg:row-span-2">
          <h2 className="text-xs md:text-sm font-bold flex items-center gap-2">
            Payment Summary
            {orderRoomConnected && (
              <span
                className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400"
                aria-label="Live updates active — this page refreshes itself when payment or shipment state changes"
              >
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                </span>
                Live
              </span>
            )}
          </h2>

          <div className="space-y-1.5 text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 pt-1">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="font-semibold text-slate-900 dark:text-neutral-100">{formatSettlementBdt(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>
                Shipping
                {shippingMethodNames.length > 0 && (
                  <span className="block text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{shippingMethodNames.join(' · ')}</span>
                )}
              </span>
              <span className={`font-semibold ${shipping === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-neutral-100'}`}>
                {separateShippingCount > 0 && shipping === 0 ? 'Separate, not included' : formatSettlementBdt(shipping)}
              </span>
            </div>
            {separateShippingCount > 0 && <p className="text-[11px] text-muted-foreground">Separate delivery terms for {separateShippingCount} shipment{separateShippingCount===1?'':'s'} are shown with the shipment. An accepted agreement does not change the marketplace payment total or record payment.</p>}

            {/* Task 100: the platform campaign's real ৳ — server-computed at order time. */}
            {(order.promotionDiscount ?? 0) > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>
                  Promotion{order.promotionName ? ` · ${order.promotionName}` : ''}
                </span>
                <span className="font-semibold">−{formatSettlementBdt(order.promotionDiscount)}</span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 flex justify-between items-baseline">
              <span className="text-sm font-bold text-slate-900 dark:text-neutral-100">Total</span>
              <span className="text-xl md:text-2xl font-black text-primary">
                {formatSettlementBdt(order.totalAmount)}
              </span>
            </div>
          </div>

          {/* Manual payment submission (Task 56-b) — buyer's own open orders */}
          {isBuyerOwner&&order.paymentStatus==='partial'&&!amountsKnown&&<p role="status" className="text-sm">{t('The outstanding balance cannot be verified from the recorded receipts.')}</p>}
          {canSubmitPayment && (
            <div className="pt-3">
              <Button
                onClick={openPayDialog}
                className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-11 rounded-2xl text-xs gap-2"
              >
                <Wallet className="h-4 w-4" />
                {order.paymentStatus === 'partial'
                  ? `Submit payment for remaining ${formatSettlementBdt(remainingDue)}`
                  : 'Submit payment'}
              </Button>
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
                {t('Record an existing payment reference. Only verified receipts reduce the outstanding balance.')}
              </p>
            </div>
          )}

          {/* Task 57-a: buyer self-service cancellation — pre-payment, pre-pack only */}
          {canCancelOrder && (
            <div className="pt-3">
              <Button
                variant="outline"
                onClick={() => setCancelDialogOpen(true)}
                disabled={cancelling}
                className="w-full h-11 rounded-2xl text-xs font-bold text-red-600 dark:text-red-400 border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-700 dark:hover:text-red-300 gap-2"
              >
                <XCircle className="h-4 w-4" />
                Cancel order
              </Button>
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
                Cancelling restores the stock and voids any pending payment reference. Once the seller packs or ships, contact the supplier instead.
              </p>
            </div>
          )}

          {/* Real payment records */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 space-y-2">
            {order.payments.length === 0 ? (
              <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 leading-relaxed">
                No payments recorded yet. Orders start <span className="font-bold text-amber-600">UNPAID</span> — payment is confirmed only after verification.
              </p>
            ) : (
              order.payments.map((p) => {
                const highlighted = p.id === highlightPaymentId
                return (
                  <div
                    key={p.id}
                    ref={highlighted ? highlightedPaymentRef : undefined}
                    aria-label={highlighted ? 'The payment this notification is about' : undefined}
                    className={`flex items-center justify-between text-[11px] rounded-xl px-2 py-1.5 -mx-2 transition-colors ${
                      highlighted
                        ? 'bg-amber-50 dark:bg-amber-950/40 ring-1 ring-amber-300 dark:ring-amber-700'
                        : ''
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-slate-600 dark:text-neutral-400 dark:text-neutral-500 capitalize">
                      <CreditCard className="h-3.5 w-3.5" /> {p.method || '--'}
                      {highlighted && (
                        <span className="text-[9px] font-bold uppercase text-amber-600 dark:text-amber-400 ml-1">
                          ← from your notification
                        </span>
                      )}
                    </span>
                    <span className="text-right">
                      <span className="font-bold text-slate-900 dark:text-neutral-100 block">{formatSettlementBdt(p.amount)}</span>
                      <span className={`text-[10px] uppercase ${p.status === 'pending' ? 'text-sky-600 dark:text-sky-400 font-bold' : 'text-slate-400 dark:text-neutral-500'}`}>
                        {p.status === 'pending' ? t(p.transactionId?'Verification pending':'Payment intent; no reference submitted') : (p.status || '--')}
                      </span>
                    </span>
                  </div>
                )
              })
            )}
          </div>

          <div className="pt-3 border-t border-slate-50 dark:border-neutral-800 space-y-2">
            <Button
              variant="outline"
              onClick={() => navigate('order-invoice', { orderId })}
              className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-800 dark:text-neutral-200 border-slate-200 dark:border-neutral-800 dark:border-neutral-700 font-bold h-11 rounded-2xl text-xs flex items-center justify-center gap-2"
            >
              <Download className="h-4 w-4" />
              View Invoice
            </Button>

            {/* Audit unit 20: the real reschedule circuit — buyer-owned
                requests land in orderReschedules + the seller's feed. Hidden
                once every slice is delivered/closed (nothing to reschedule). */}
            {!statuses.every((s) => ['delivered', 'cancelled', 'returned'].includes(s)) && (
              <Button
                variant="outline"
                onClick={() => navigate('reschedule-delivery', { orderId })}
                className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-800 dark:text-neutral-200 border-slate-200 dark:border-neutral-800 dark:border-neutral-700 font-bold h-11 rounded-2xl text-xs flex items-center justify-center gap-2"
              >
                <CalendarClock className="h-4 w-4" />
                Reschedule Delivery
              </Button>
            )}

            {order.subOrders.some(so=>so.status==='delivered'&&so.items.length>0) && (
              <Button variant="outline" onClick={()=>navigate('order-feedback',{orderId})}
                className="w-full min-h-11 rounded-2xl text-sm font-semibold whitespace-normal">
                {t('Review delivered products')}
              </Button>
            )}

            {/* Task 128-c: real receipt from GET orders/[id]/receipt — shown
                once money has actually moved (paid / partial). */}
            {(order?.paymentStatus === 'paid' || order?.paymentStatus === 'partial') && (
              <Button
                variant="outline"
                onClick={openReceipt}
                className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-800 dark:text-neutral-200 border-slate-200 dark:border-neutral-800 dark:border-neutral-700 font-bold h-11 rounded-2xl text-xs flex items-center justify-center gap-2"
              >
                <ReceiptText className="h-4 w-4" />
                View Receipt
              </Button>
            )}

            {isBuyerOwner&&<><Button variant="outline" className="w-full min-h-11 rounded-2xl text-sm font-semibold whitespace-normal" onClick={()=>navigate('buyer-complaints',{orderId:order.id})}>{t('Recorded complaints for this order')}</Button>
            <Button variant="outline" className="w-full min-h-11 rounded-2xl text-sm font-semibold whitespace-normal" onClick={()=>navigate('raise-complaint',{orderId:order.id})}>{t('File complaint about this order')}</Button></>}
            <Button variant="outline" className="w-full min-h-11 rounded-2xl text-sm font-semibold whitespace-normal"
              onClick={()=>navigate('support-tickets',{relatedOrderId:orderId})}>
              {t('Support tickets for this order')}
            </Button>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                onClick={() => navigate('submit-ticket', { orderId })}
                className="py-2 px-3 bg-red-50 hover:bg-red-100 dark:bg-red-950 dark:hover:bg-red-900 text-red-700 dark:text-red-400 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {t('Submit support ticket')}
              </button>

              <button
                onClick={() => navigate('report-user', { orderId })}
                className="py-2 px-3 bg-slate-100 dark:bg-card hover:bg-slate-200 dark:bg-card dark:hover:bg-slate-700 text-slate-700 dark:text-neutral-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
              >
                <FileText className="h-3.5 w-3.5" />
                Report Seller
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] md:text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 pt-2 px-1 border-t border-slate-100 dark:border-neutral-800">
              <button
                onClick={() => navigate('escrow-protection-guide')}
                className="hover:text-red-600 hover:underline"
              >
                Payment Verification Rules
              </button>
              <button
                onClick={() => navigate('buyer-protection-policy', isBuyerOwner ? { orderId: order.id } : {})}
                className="min-h-11 px-1 hover:text-red-600 hover:underline"
              >
                {language === 'bn' ? 'অর্ডার সংক্রান্ত সাহায্য' : 'Order help and buyer protection'}
              </button>
            </div>
          </div>
        </div>

        {/* Shipping & Payment Info Card */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-4 lg:col-span-3 lg:grid lg:grid-cols-2 lg:gap-6 lg:space-y-0">
          {/* Shipping */}
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold">
              <Truck className="h-4 w-4 text-slate-600 dark:text-neutral-400 dark:text-neutral-500" />
              <span>Shipping Address</span>
            </div>
            {order.shippingAddress ? (
              <div className="text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500 pl-6 space-y-0.5">
                {order.shippingAddress.label && <p className="font-bold text-slate-800 dark:text-neutral-200">{order.shippingAddress.label}</p>}
                <p>{order.shippingAddress.addressLine1}</p>
                {order.shippingAddress.addressLine2 && <p>{order.shippingAddress.addressLine2}</p>}
                <p>{order.shippingAddress.city}{order.shippingAddress.district ? `, ${order.shippingAddress.district}` : ''}{order.shippingAddress.postalCode ? ` ${order.shippingAddress.postalCode}` : ''}</p>
              </div>
            ) : (
              <div className="text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400 pl-6 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" /> No shipping address on file for this order.
              </div>
            )}
          </div>

          {/* Billing */}
          <div className="space-y-1 pt-3 border-t border-slate-100 dark:border-neutral-800 lg:border-t-0 lg:pt-0">
            <div className="flex items-center gap-2 text-xs font-bold">
              <CreditCard className="h-4 w-4 text-slate-600 dark:text-neutral-400 dark:text-neutral-500" />
              <span>Billed To</span>
            </div>
            <div className="text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500 pl-6 space-y-0.5">
              <p className="font-bold text-slate-800 dark:text-neutral-200">
                {user?.businessName || user?.fullName || 'Your account'}
              </p>
              {user?.email && <p>{user.email}</p>}
              <p className="text-slate-400 dark:text-neutral-500 dark:text-neutral-400 text-[11px] capitalize">
                Payment status: {paymentStatusLabel.toLowerCase()}
                {order.paymentStatus!=='paid'&&order.payments.some(p=>p.method==='cod'&&p.status==='pending')&&' · '+t('Cash-on-delivery intent recorded; collection is not confirmed.')}
              </p>
            </div>
          </div>
        </div>

        {/* Task 91: the inspection rail — "check it before you accept it".
            Buyer-side block: request an inspection of THIS order (self or
            third party) and follow it pending → scheduled → completed/failed
            with the REAL report link only when an admin recorded one. */}
        {orderId && (
          <InspectionCard orderId={orderId} orderNumber={order?.orderNumber || ''} />
        )}
      </main>

      {/* Submit-payment dialog (Task 56-b manual leg) */}
      <Dialog open={payDialogOpen} onOpenChange={(open) => { if (!paySubmitting) { setPayDialogOpen(open); if (!open) setPayError('') } }}>
        <DialogContent className="max-w-md rounded-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-black">Submit payment for order #{order?.orderNumber || '--'}</DialogTitle>
            <DialogDescription className="text-xs">
              {t('Record the amount actually paid and its reference. A submitted reference is not a confirmed payment.')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-2xl px-4 py-3 flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                {order?.paymentStatus === 'partial' ? 'Remaining due' : 'Order total'}
              </span>
              <span className="text-lg font-black text-primary">{formatSettlementBdt(order?.paymentStatus === 'partial' ? remainingDue : (order?.totalAmount ?? 0))}</span>
            </div>

            <label className="block space-y-1 text-sm font-semibold">{t('Amount actually paid (BDT)')}<Input required inputMode="decimal" className="min-h-11" value={payAmount} onChange={e=>setPayAmount(e.target.value)}/></label>
            <div className="space-y-1">
              <label htmlFor="buyer-payment-method" className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block">{t('Method')} *</label>
              <select
                id="buyer-payment-method" value={payMethodIdx}
                onChange={(e) => setPayMethodIdx(Number(e.target.value))}
                className="h-10 w-full rounded-xl border border-input bg-white dark:bg-gray-900 px-3 text-xs font-bold"
              >
                {PAYMENT_METHOD_OPTIONS.map((m, idx) => m.value==='cod'&&!canRecordCod?null:(
                  <option key={`${m.value}-${m.brand ?? ''}`} value={idx}>{m.label}</option>
                ))}
              </select>
            </div>

            {/* Task 128-a: REAL receiving-account details for the selected
                transfer method — from POST payments/initiate (env-built).
                COD / wallet / card legs show nothing: they need no transfer. */}
            {(PAYMENT_METHOD_OPTIONS[payMethodIdx]?.value === 'bank_transfer' || PAYMENT_METHOD_OPTIONS[payMethodIdx]?.value === 'mobile_banking') && (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 px-3 py-2.5 space-y-1.5">
                <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <Landmark className="h-3.5 w-3.5" /> Where to send the money
                </span>
                <Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal" disabled={payInstructionsLoading} onClick={()=>void fetchPayInstructions()}>{t('Show receiving details for this method')}</Button>
                {payInstructionsLoading && (
                  <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500 font-bold py-1">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading payment details…
                  </span>
                )}
                {!payInstructionsLoading && payInstructionsError && (
                  <span className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400 font-bold">
                    <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" /> {payInstructionsError}
                  </span>
                )}
                {!payInstructionsLoading && payInstructions && (
                  <div className="space-y-1">
                    {Object.entries(payInstructions).map(([channel, detail]) => (
                      <div key={channel} className="flex items-start justify-between gap-2 text-[11px]">
                        <span className="font-black text-slate-700 dark:text-neutral-300 shrink-0">{channel}</span>
                        <span className="text-right text-slate-600 dark:text-neutral-400 dark:text-neutral-500 font-bold break-all">{detail}</span>
                      </div>
                    ))}
                    <p className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-bold pt-1 border-t border-emerald-100 dark:border-emerald-900">
                      {t('A submitted reference does not change the verified balance.')}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block" htmlFor="buyer-transfer-reference">{t('Transaction / reference ID')} *</label>
              <Input
                id="buyer-transfer-reference" value={payTrxId}
                onChange={(e) => setPayTrxId(e.target.value)}
                placeholder="e.g. bKash TrxID or bank reference (6-64)"
                className="h-10 rounded-xl text-xs"
                maxLength={64}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block">Sender number (optional)</label>
                <Input
                  value={paySender}
                  onChange={(e) => setPaySender(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="h-10 rounded-xl text-xs"
                  maxLength={21}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block">Note (optional)</label>
                <Input
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. paid from 017… via bKash app"
                  className="h-10 rounded-xl text-xs"
                  maxLength={500}
                />
              </div>
            </div>

            {payError && (
              <div role="alert" className="flex items-start gap-2 text-xs text-red-600 dark:text-red-400 font-bold bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-900 rounded-xl px-3 py-2">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" /> {payError}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setPayDialogOpen(false); setPayError('') }} disabled={paySubmitting} className="h-10 px-4 rounded-xl text-xs font-bold">
              Cancel
            </Button>
            <Button
              onClick={submitPayment}
              disabled={paySubmitting || !payTrxId.trim() || !payAmount.trim()}
              className="h-10 px-5 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-white"
            >
              {paySubmitting ? 'Submitting…' : 'Submit payment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Task 128-c: real receipt dialog — every number from GET orders/[id]/receipt */}
      <Dialog open={receiptOpen} onOpenChange={(open) => { if (!open) { setReceiptOpen(false); setReceiptError('') } }}>
        <DialogContent className="max-w-lg rounded-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-black flex items-center gap-2">
              <ReceiptText className="h-4 w-4 text-primary" /> Receipt — order #{receipt?.orderNumber || order?.orderNumber || '--'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Payment receipt with the real items, totals and payment status of this order.
            </DialogDescription>
          </DialogHeader>

          {receiptLoading && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading receipt…
            </div>
          )}

          {!receiptLoading && receiptError && (
            <div role="alert" className="flex items-start gap-2 text-xs text-red-600 dark:text-red-400 font-bold bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-900 rounded-xl px-3 py-2">
              <XCircle className="h-4 w-4 shrink-0 mt-0.5" /> {receiptError}
            </div>
          )}

          {!receiptLoading && !receiptError && receipt && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-xl px-3 py-2">
                  <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">Buyer</span>
                  <span className="font-bold text-slate-800 dark:text-neutral-200">{receipt.buyer.name}</span>
                  {receipt.buyer.businessName && (
                    <span className="block text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{receipt.buyer.businessName}</span>
                  )}
                </div>
                <div className="bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-xl px-3 py-2">
                  <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">Payment</span>
                  <span className="font-bold text-slate-800 dark:text-neutral-200 capitalize">{(receipt.paymentMethod || "Unknown").replace(/_/g, ' ')}</span>
                  <span className={`block font-black uppercase ${receipt.paymentStatus === 'paid' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {receipt.paymentStatus}
                  </span>
                </div>
              </div>

              {receipt.shippingAddress && (
                <div className="text-[11px] text-slate-600 dark:text-neutral-400 dark:text-neutral-500 bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-xl px-3 py-2">
                  <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mb-0.5">Ship to</span>
                  <span className="font-bold">{receipt.shippingAddress.address}, {receipt.shippingAddress.city}, {receipt.shippingAddress.district}, {receipt.shippingAddress.country}</span>
                </div>
              )}

              <StatementProcurement reference={receipt.procurementReference}/>

              <div className="border border-slate-100 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 dark:bg-background sticky top-0">
                      <tr className="text-left text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                        <th className="px-3 py-2">Item</th>
                        <th className="px-2 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {receipt.items.map((it) => (
                        <tr key={it.id} className="border-t border-slate-50 dark:border-neutral-800">
                          <td className="px-3 py-2 font-bold text-slate-700 dark:text-neutral-300">
                            {it.productName}
                            <span className="block text-[9px] font-normal text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{it.sku}</span>
                          </td>
                          <td className="px-2 py-2 text-right text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{it.quantity}</td>
                          <td className="px-3 py-2 text-right font-bold text-slate-800 dark:text-neutral-200">{formatSettlementBdt(it.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="bg-slate-50 dark:bg-background border-t border-slate-100 dark:border-neutral-800 px-3 py-2 space-y-1 text-[11px]">
                  <div className="flex justify-between text-slate-500 dark:text-neutral-400 dark:text-neutral-500"><span>Subtotal</span><span className="font-bold">{formatSettlementBdt(receipt.subtotal)}</span></div>
                  <div className="flex justify-between text-slate-500 dark:text-neutral-400 dark:text-neutral-500"><span>Shipping</span><span className="font-bold">{formatSettlementBdt(receipt.shipping)}</span></div>
                  <div className="flex justify-between text-slate-500 dark:text-neutral-400 dark:text-neutral-500"><span>VAT</span><span>Not separately recorded</span></div>
                  {receipt.discount > 0 && <div className="flex justify-between"><span>Discounts</span><span>− {formatSettlementBdt(receipt.discount)}</span></div>}
                  {receipt.otherCharge > 0 && <div className="flex justify-between"><span>Other charge</span><span>{formatSettlementBdt(receipt.otherCharge)}</span></div>}
                  <div className="flex justify-between text-slate-900 dark:text-neutral-100 font-black pt-1 border-t border-slate-200 dark:border-neutral-800">
                    <span>Recorded charge (BDT)</span><span>{formatSettlementBdt(receipt.total)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Task 57-a/58: cancel confirmation — states the real consequences verbatim */}
      <Dialog open={cancelDialogOpen} onOpenChange={(open) => { setCancelDialogOpen(open); if (!open) setScopedShipment(null) }}>
        <DialogContent className="max-w-md rounded-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-black">
              {scopedShipment
                ? `Cancel the ${scopedShipment.label} shipment?`
                : `Cancel order #${order?.orderNumber || '--'}?`}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {scopedShipment
                ? 'This cancels only this supplier\u2019s shipment, restores its stock, and reduces the order total by what that shipment owed. The rest of the order stays active. This cannot be undone.'
                : 'This cancels every shipment on the order, restores the stock to the supplier, and voids any pending payment reference so it can never be verified later. This cannot be undone.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setCancelDialogOpen(false); setScopedShipment(null) }} disabled={cancelling} className="h-10 px-4 rounded-xl text-xs font-bold">
              {scopedShipment ? 'Keep shipment' : 'Keep order'}
            </Button>
            <Button
              onClick={confirmCancel}
              disabled={cancelling}
              className="h-10 px-5 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white"
            >
              {cancelling ? 'Cancelling…' : scopedShipment ? 'Yes, cancel shipment' : 'Yes, cancel order'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default OrderDetailPage
