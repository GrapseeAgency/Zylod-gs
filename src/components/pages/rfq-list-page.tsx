'use client'

import { useWebLocale } from '@/lib/web-locale'
import {RfqFulfillmentReference,type ConvertedFulfillment} from '@/components/rfq/fulfillment-reference'
import {SubmittedQuoteHistory} from '@/components/rfq/submitted-quote-history'
import {BuyerRevisionRequest,type RevisionRequest} from '@/components/rfq/revision-request'
import {BasketOfferDetails,BasketRequestLineDetails,BasketSkuDetails,hasWholeBasket,isBasketRequest,bdt,type BasketOfferLine,type BasketRequestedItem} from '@/components/rfq/whole-basket'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useRealtimeRoom } from '@/hooks/use-realtime-room'
import { toast } from 'sonner'
import { offerUnitLabel, type RfqOffer, type RfqSku } from '@/lib/rfq-offer'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  ArrowLeft,
  HelpCircle,
  FileText,
  Loader2,
  AlertTriangle,
  Clock,
  CheckCircle2,
  XCircle,
  LogIn,
  Plus,
  ChevronDown,
  Truck,
  MessageSquareText,
  RadioTower,
  ShoppingBag,
  PackageCheck,
} from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'

/* ── Real API types (GET /api/rfq · GET /api/rfq/[id] · PATCH /api/rfq/[id]/quotes/[quoteId]) ── */

interface RfqItem extends BasketRequestedItem {
  id: string
  productName: string
  specifications: string | null
  quantity: number
  unit: string
  targetPrice: number | null
}

/** List rows (GET /api/rfq?role=buyer). Quotes on rows are a take-5 preview —
 * the FULL quote list always comes from GET /api/rfq/[id] on expand.
 * Task 55-b: productId + conversion state arrive additively on the same rows —
 * convertedOrderId gates 'Convert to order' and convertedOrderNumber feeds
 * the 'Order placed' chip. */
interface RfqListItem {
  id: string
  title?: string
  status: string
  description?: string
  categorySlug?: string | null
  quantity?: number | null
  unit?: string
  targetPrice?: number | null
  deliveryCity?: string | null
  deadline?: string | null
  quoteCount?: number
  productId?: string | null
  requestedSku?:RfqSku|null
  requestMode?:string|null
  submissionWindow?:string|null
  convertedOrderId?: string | null
  convertedOrderNumber?: string | null
  convertedFulfillment?:ConvertedFulfillment|null
  createdAt: string
  items?: RfqItem[]
}

/** Detail quote (GET /api/rfq/[id]) — supplier is display-name-only by the
 * buyer privacy rule (supplierProfiles.companyName; never email/phone/address). */
interface RfqQuote {
  id: string
  rfqId?: string
  supplierId?: string
  revision:number
  offer?:RfqOffer|null
  legacyOffer?:RfqOffer|null
  pricePerUnit: number|null
  offerMode?:string|null
  lines?:BasketOfferLine[]|null
  revisionRequest?:RevisionRequest|null
  totalPrice: number
  deliveryDays: number | null
  message: string | null
  status: string
  createdAt: string
  supplier: { displayName: string | null }
}

interface RfqDetail extends RfqListItem {
  quotes: RfqQuote[]
  buyerName?: string | null
  lineComparison?: {requestItemId:string;requested:{productName:string;specifications:string|null;quantity:number;unit:string;baseUnit:string;bundleSize:number|null};offers:{quoteId:string;revision:number;status:string;supplierId:string;supplierName:string|null;quoteTotal:number;deliveryDays:number|null;offer:BasketOfferLine}[]}[]
}

/** Real rfqRequests.status values (prisma/schema.prisma: open | quoted | awarded | closed | expired). */
const STATUS_META: Record<string, { color: string; bg: string; border: string; icon: typeof Clock }> = {
  open: { color: '#C8102E', bg: '#FFF1F2', border: '#FECDD3', icon: Clock },
  quoted: { color: '#00897B', bg: '#E0F2F1', border: '#B2DFDB', icon: FileText },
  awarded: { color: '#7C3AED', bg: '#F3E8FD', border: '#DDD6FE', icon: CheckCircle2 },
  closed: { color: '#059669', bg: '#ECFDF5', border: '#A7F3D0', icon: CheckCircle2 },
  expired: { color: '#6B7280', bg: '#F3F4F6', border: '#E5E7EB', icon: XCircle },
}

/** Real rfqQuotes.status values (prisma/schema.prisma: pending | accepted | rejected). */
const QUOTE_STATUS_META: Record<string, { color: string; bg: string }> = {
  pending: { color: '#B45309', bg: '#FFFBEB' },
  accepted: { color: '#047857', bg: '#ECFDF5' },
  rejected: { color: '#6B7280', bg: '#F3F4F6' },
}

type AwardAction = 'accept' | 'reject'

function formatBDT(value: number|null|undefined): string { return bdt(value) }

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString()
}

export function RfqListPage() {
  const actor=useAuthStore(s=>s.user?.id)
  const params=useNavigationStore(s=>s.pageParams)
  const key=[actor,params?.rfqId,params?.quoteId,params?.quoteRevision,params?.revisionEvent,params?.revisionRequestId].join(':')
  return <BuyerRfqHistory key={key}/>
}
function BuyerRfqHistory() {
  const {t,language}=useWebLocale()
  const { navigate, goBack,pageParams } = useNavigationStore()
  const directRfqId=pageParams?.rfqId??'',directQuoteId=pageParams?.quoteId??'',directRevision=pageParams?.quoteRevision??''
  const highlightRevision=directRevision&&/^[0-9]+$/.test(directRevision)&&Number.isSafeInteger(Number(directRevision))?Number(directRevision):undefined
  const { isAuthenticated,user } = useAuthStore()
  const accountId=user?.id

  const [rfqs, setRfqs] = useState<RfqListItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [needsAuth, setNeedsAuth] = useState(false)
  const [query,setQuery]=useState('')
  const [appliedQuery,setAppliedQuery]=useState('')
  const [statusFilter,setStatusFilter]=useState('all')
  const [nextCursor,setNextCursor]=useState<string|null>(null)
  const [matchingTotal,setMatchingTotal]=useState<number|null>(null)
  const [loadingMore,setLoadingMore]=useState(false)
  const [moreError,setMoreError]=useState('')
  const listSequence=useRef(0)
  const detailSequence=useRef(0)

  // Expandable detail — one RFQ open at a time; quotes always refetched on expand.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<RfqDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // Award rail: arm-to-confirm (first tap arms, second tap within 4s executes).
  const [armed, setArmed] = useState<{ quoteId: string; action: AwardAction; revision:number } | null>(null)
  const [actingQuoteId, setActingQuoteId] = useState<string | null>(null)

  // Convert rail (Task 55-b): the confirm dialog carries the accepted quote
  // exactly as the server will consume it — qty × negotiated unit price.
  const [convertTarget, setConvertTarget] = useState<{
    rfqId: string
    quote: RfqQuote
    offer:RfqOffer|null
    basket:boolean
    items:BasketRequestedItem[]
    quantity: number|null
    unit: string|null
  } | null>(null)
  const [convertError, setConvertError] = useState<string | null>(null)
  const [convertAvailable, setConvertAvailable] = useState<number | null>(null)
  const [converting, setConverting] = useState(false)
  const [addresses, setAddresses] = useState<Array<{id:string;label:string;addressLine1?:string;address_line1?:string;city:string}>>([])
  const [deliveryAddressId, setDeliveryAddressId] = useState('')
  const [shippingConsent, setShippingConsent] = useState(false)
  const [addressLoading,setAddressLoading] = useState(false)


  // Latest loaders for the realtime onEvent callback (no resubscribe churn).
  const refreshRef = useRef<() => void>(() => {})

  /* ── List loader — cookie session, real res.ok, verbatim errors ── */
  const loadList=useCallback(async (cursor?:string|null) => {
    const seq=++listSequence.current
    const append=!!cursor
    if(!isAuthenticated){setNeedsAuth(true);setIsLoading(false);setRfqs([]);return}
    setNeedsAuth(false)
    if(append){setLoadingMore(true);setMoreError('')}else{setIsLoading(true);setLoadError(null);setMoreError('')}
    const params=new URLSearchParams({role:'buyer',limit:'30'})
    if(appliedQuery)params.set('q',appliedQuery)
    if(statusFilter!=='all')params.set('status',statusFilter)
    if(cursor)params.set('cursor',cursor)
    try{
      const res=await fetch(directRfqId?'/api/rfq/'+encodeURIComponent(directRfqId):'/api/rfq?'+params.toString(),{credentials:'include',cache:'no-store'})
      const data=await res.json().catch(()=>null)
      if(seq!==listSequence.current)return
      if(directRfqId&&res.ok&&data?.success&&data.data?.id===directRfqId&&Array.isArray(data.data.quotes)){
        const row=data.data as RfqDetail
        setRfqs([{...row,quoteCount:row.quotes.length}]);setMatchingTotal(1);setNextCursor(null)
        setExpandedId(row.id);setDetail(row);setDetailError(null);setDetailLoading(false);setArmed(null)
        return
      }
      if(!res.ok||!data?.success||!Array.isArray(data.data)||directRfqId){
        if(res.status===401)setNeedsAuth(true)
        throw Error(data?.error||'Could not load your quote requests.')
      }
      const rows=data.data as RfqListItem[]
      setRfqs(prev=>append?[...prev,...rows.filter(x=>!prev.some(y=>y.id===x.id))]:rows)
      setMatchingTotal(typeof data.pagination?.total==='number'?data.pagination.total:null)
      setNextCursor(data.pagination?.hasMore&&typeof data.pagination?.nextCursor==='string'?data.pagination.nextCursor:null)
    }catch(e){
      if(seq!==listSequence.current)return
      const msg=e instanceof Error?e.message:'Network error. Please try again.'
      if(append)setMoreError(msg)
      else{setRfqs([]);setNextCursor(null);setLoadError(msg)}
    }finally{
      if(seq===listSequence.current){setIsLoading(false);setLoadingMore(false)}
    }
  },[isAuthenticated,accountId,appliedQuery,statusFilter,directRfqId])

  const loadDetail=useCallback(async (rfqId:string)=>{
    const seq=++detailSequence.current
    setDetailLoading(true);setDetailError(null)
    try{
      const res=await fetch('/api/rfq/'+encodeURIComponent(rfqId),{credentials:'include',cache:'no-store'})
      const data=await res.json().catch(()=>null)
      if(seq!==detailSequence.current)return
      if(!res.ok||!data?.success||data.data?.id!==rfqId){
        if(res.status===401)setNeedsAuth(true)
        throw Error(data?.error||'Could not load the quotes.')
      }
      const row=data.data as RfqDetail
      // Respect an explicit stored-status filter when an actual mutation changes it.
      if(statusFilter!=="all"&&row.status!==statusFilter){
        setRfqs(prev=>prev.filter(r=>r.id!==rfqId));setMatchingTotal(n=>n===null?null:Math.max(0,n-1));setExpandedId(null);setDetail(null);return
      }
      setDetail(row)
      // Refresh this exact expanded row rather than reset an older loaded cursor
      // page to the first 30 requests when an offer is accepted or updated.
      setRfqs(prev=>prev.map(r=>r.id===rfqId?{...r,...row,quoteCount:row.quotes.length}:r))
    }catch(e){
      if(seq===detailSequence.current)setDetailError(e instanceof Error?e.message:'Network error. Please try again.')
    }finally{
      if(seq===detailSequence.current)setDetailLoading(false)
    }
  },[statusFilter])

  useEffect(()=>{
    detailSequence.current++
    setExpandedId(null);setDetail(null);setDetailLoading(false);setArmed(null)
    setRfqs([]);setNextCursor(null);setMatchingTotal(null)
    void loadList()
    return()=>{listSequence.current++;detailSequence.current++}
  },[loadList])

  const toggleExpand = (rfqId: string) => {
    if (expandedId === rfqId) {
      detailSequence.current++
      setDetailLoading(false)
      setExpandedId(null)
      setDetail(null)
      setDetailError(null)
      setArmed(null)
      return
    }
    setExpandedId(rfqId)
    setDetail(null)
    setDetailError(null)
    setArmed(null)
    void loadDetail(rfqId)
  }

  /* ── Award rail action — PATCH, confirm-on-second-tap, verbatim errors ── */
  const executeAction = async (quoteId: string, action: AwardAction, revision:number) => {
    if (!expandedId) return
    setActingQuoteId(quoteId)
    setArmed(null)
    try {
      const res = await fetch(`/api/rfq/${expandedId}/quotes/${quoteId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, expectedRevision:revision }),
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success && json.data) {
        // Toast reflects ONLY the real server outcome (quote.status + rfqStatus).
        toast.success(
          `Quote ${json.data.quote.status} — RFQ is now "${json.data.rfqStatus}".`,
        )
        // Refresh actual expanded detail and its list row without discarding older cursor pages.
        await loadDetail(expandedId)
      } else if (res.status === 401) {
        setNeedsAuth(true)
        toast.error('Authentication required')
      } else {
        toast.error(
          typeof json?.error === 'string' && json.error
            ? json.error
            : `Could not ${action} the quote (HTTP ${res.status}).`
        )
        if(res.status===409)await loadDetail(expandedId)
      }
    } catch {
      toast.error('Network error. Please try again.')
    } finally {
      setActingQuoteId(null)
    }
  }

  // Arm timeout: a confirmation that is never completed resets itself.
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(null), 4_000)
    return () => clearTimeout(t)
  }, [armed])

  /* ── Convert rail (Task 55-b) ──
   * Open the confirm dialog with the accepted quote's real numbers. The
   * quantity mirrors the server's formula exactly (rfq.quantity ?? Σ items
   * ?? 1, 2-dp normalized) so the dialog can never promise different math
   * than the order that will be written. */
  const openConvertDialog = (rfqId:string, quote:RfqQuote, items:BasketRequestedItem[]) => {
    const offer=quote.offer??quote.legacyOffer??null
    const basket=hasWholeBasket(quote,items)
    if(!offer&&!basket)return
    setConvertError(null)
    setConvertAvailable(null)
    setConvertTarget({rfqId,quote,offer,basket,items,quantity:offer?.quantity??null,unit:offer?offerUnitLabel(offer):null})
    setDeliveryAddressId('')
    setShippingConsent(false)
    setAddresses([])
    setAddressLoading(true)
    void fetch('/api/addresses',{credentials:'include'}).then(async res=>{
      const body=await res.json()
      if (!res.ok || !Array.isArray(body.data)) throw Error('Unable to load addresses')
      setAddresses(body.data)
    }).catch(()=>setConvertError('Could not load your delivery addresses. Reopen this dialog to retry.')).finally(()=>setAddressLoading(false))

  }

  const executeConvert = async () => {
    if (!convertTarget || !deliveryAddressId || !shippingConsent) return
    setConverting(true)
    setConvertError(null)
    setConvertAvailable(null)
    const { rfqId } = convertTarget
    try {
      const res = await fetch(`/api/rfq/${rfqId}/convert-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({shippingAddressId:deliveryAddressId,shippingAgreedSeparately:shippingConsent}),
      })
      const json = await res.json().catch(() => null)
      if (res.status === 201 && json?.success && json.data) {
        // Real success only — the server's real order number and total.
        toast.success(`Order ${json.data.orderNumber} placed`, {
          description: convertTarget.basket ? t("Goods subtotal (excludes delivery)")+": "+formatBDT(json.data.totalAmount) : `${json.data.quantity} ${convertTarget.unit} × ${formatBDT(json.data.unitPrice)} — total ${formatBDT(json.data.totalAmount)}.`,
        })
        setConvertTarget(null)
        // Refresh actual linked fulfillment and row without losing the current cursor page.
        await loadDetail(rfqId)
      } else if (res.status === 401) {
        setNeedsAuth(true)
        setConvertError('Authentication required')
      } else {
        // Verbatim server errors in-dialog (409 guards etc.).
        setConvertError(
          typeof json?.error === 'string' && json.error
            ? json.error
            : `Could not convert to an order (HTTP ${res.status}).`
        )
        if (typeof json?.available === 'number') setConvertAvailable(json.available)
      }
    } catch {
      setConvertError('Network error. Please try again.')
    } finally {
      setConverting(false)
    }
  }

  const refreshAll = useCallback(() => {
    if (expandedId) void loadDetail(expandedId)
    else void loadList()
  }, [loadList, loadDetail, expandedId])
  refreshRef.current = refreshAll

  /* ── Live: join rfq:<expandedId> via the shared hook ──
   * Token comes from GET /api/realtime/room-token?room=rfq:<id> (rfq rooms are
   * token-gated: buyer-owner / quoting suppliers / admin). If the token request
   * fails or the room is denied, the hook reports denied and this page degrades
   * honestly to refetch-on-action — a live connection is never faked. */
  const { connected, denied } = useRealtimeRoom(expandedId ? [`rfq:${expandedId}`] : [], {
    onEvent: (message) => {
      if (message.event === 'rfq:new-quote') {
        // A seller's new quote landed on the open RFQ — toast + refetch it.
        toast.message('New quote received', {
          description: 'A supplier responded to this request.',
        })
        refreshRef.current()
      } else if (message.event === 'rfq:quote-accepted' || message.event === 'rfq:quote-rejected') {
        // Another tab/device decided a quote — resync silently.
        refreshRef.current()
      } else if (message.event === 'rfq:converted') {
        // Task 55-b: this (or another) tab converted the RFQ to a real order —
        // resync so the 'Order placed' chip and gating reflect server truth.
        toast.success('Order placed', {
          description: 'This quote request was converted to a real order.',
        })
        refreshRef.current()
      } else if (message.event === 'rfq:status') {
        // Cohesion: an admin closed the RFQ (PATCH /api/admin/rfqs/[id] emits
        // rfq:status into this token-gated room). Resync so the status chip
        // and further quoting/acting gates reflect the closure immediately.
        toast.message('Quote request closed', {
          description: 'This request was closed by the platform — it no longer accepts quotes.',
        })
        refreshRef.current()
      }
    },
  })

  /* ── Sign-in gate ── */
  if (!isAuthenticated || needsAuth) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] dark:bg-gray-950 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-[#E0E0E0] dark:border-gray-800 p-8 flex flex-col items-center gap-3 text-center shadow-sm max-w-sm w-full">
          <LogIn className="w-8 h-8 text-primary" />
          <p className="text-sm font-semibold text-[#1A1A1A] dark:text-white">{t("Sign in to view your quote requests")}</p>
          <p className="text-xs text-[#6B7280] dark:text-gray-400 max-w-[260px]">
            {t("Your RFQ history and supplier quotes are tied to your account.")}
          </p>
          <button
            onClick={() => navigate('login')}
            className="mt-1 px-6 min-h-11 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-lg"
          >
            {t("Sign In")}
          </button>
        </div>
      </div>
    )
  }

  /* ── Honest reason when the award rail is unavailable ──
   * Mirrors the API contract verbatim (PATCH guards). */
  const awardBlockReason = (rfqStatus: string, quoteStatus: string): string | null => {
    if (quoteStatus !== 'pending') return `Quote already ${quoteStatus}`
    if (rfqStatus !== 'open' && rfqStatus !== 'quoted') {
      return `Cannot accept quotes on an RFQ with status "${rfqStatus}"`
    }
    return null
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-gray-950 pb-[calc(64px+env(safe-area-inset-bottom)+24px)]">
      {/* ─── Top Nav Bar (mobile) ─── */}
      <header className="md:hidden sticky top-0 z-40 bg-white dark:bg-gray-900 border-b border-[#E0E0E0] dark:border-gray-800 h-14 flex items-center justify-between px-4">
        <button
          onClick={goBack}
          className="p-2 -ml-2 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition-colors"
          aria-label={t("Go back")}
        >
          <ArrowLeft className="h-5 w-5 text-primary" />
        </button>
        <span className="text-lg font-bold text-primary">Zylod</span>
        <div className="flex items-center">
          <button
            onClick={() => navigate('help-center')}
            className="p-2 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition-colors"
            aria-label={t("Help")}
          >
            <HelpCircle className="h-5 w-5 text-[#6B7280] dark:text-gray-400" />
          </button>
          <button
            onClick={() => navigate('quote-request')}
            className="p-2 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition-colors"
            aria-label={t("New quote request")}
          >
            <Plus className="h-5 w-5 text-primary" />
          </button>
        </div>
      </header>

      <div className="max-w-md mx-auto px-4 pt-4 space-y-4 md:max-w-4xl md:px-6 md:py-6">
        <div className="hidden md:flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-[#1A1A1A] dark:text-white tracking-tight">{t("My Quote Requests")}</h1>
            <p className="text-xs text-[#6B7280] dark:text-gray-400 mt-1">{t("Track RFQs and supplier responses in one place.")}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('quote-request')}
              className="inline-flex items-center gap-1.5 min-h-11 px-4 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-lg"
            >
              <Plus className="h-4 w-4" />
              {t("New RFQ")}
            </button>
            <button
              onClick={() => navigate('help-center')}
              className="p-2 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition-colors"
              aria-label={t("Help")}
            >
              <HelpCircle className="h-5 w-5 text-[#6B7280] dark:text-gray-400" />
            </button>
          </div>
        </div>
        <div className="text-center md:hidden">
          <h1 className="text-xl font-black text-[#1A1A1A] dark:text-white tracking-tight">{t("My Quote Requests")}</h1>
          <p className="text-xs text-[#6B7280] dark:text-gray-400 mt-1">{t("Track RFQs and supplier responses in one place.")}</p>
        </div>

        {directRfqId?<section className="rounded-xl border bg-card p-3 space-y-2" aria-label={t('RFQ linked from your notification')}>
          <p className="font-semibold text-sm">{t('RFQ linked from your notification')}</p>
          {directQuoteId&&<p className="text-xs break-all">{t('Notification quote reference')}: {directQuoteId}</p>}
          {highlightRevision!==undefined&&<p className="text-xs">{t('Notification quote revision')}: {highlightRevision}</p>}
          {pageParams?.revisionEvent&&['requested','declined','revised'].includes(pageParams.revisionEvent)&&<p className="text-xs">{t('Recorded revision event')}: {t(pageParams.revisionEvent)}</p>}
          {!detailLoading&&detail&&directQuoteId&&!detail.quotes.some(q=>q.id===directQuoteId)&&<p role="alert" className="text-xs text-destructive">{t('This recorded quote reference is no longer available.')}</p>}
          <div className="flex flex-wrap items-center gap-2"><button type="button" className="min-h-11 rounded-lg border px-3 text-sm" onClick={()=>navigate('rfq-list',{})}>{t('View all RFQs')}</button><button type="button" className="min-h-11 rounded-lg border px-3 text-sm" onClick={()=>void loadList()}>{t('Refresh')}</button></div>
        </section>:<form className="rounded-xl border border-border bg-card p-3 space-y-3" onSubmit={e=>{e.preventDefault();setAppliedQuery(query.trim())}}>
          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <label className="flex-1 min-w-0 text-xs font-semibold">{t('Search request history')}
              <input value={query} onChange={e=>setQuery(e.target.value)} className="mt-1 h-11 w-full rounded-lg border bg-background px-3 text-sm" placeholder={t('Title, RFQ ID or order reference')}/>
            </label>
            <button className="min-h-11 px-4 rounded-lg bg-primary text-white font-semibold text-sm" type="submit">{t('Search')}</button>
            {(query||appliedQuery)&&<button className="min-h-11 px-4 rounded-lg border text-sm" type="button" onClick={()=>{setQuery('');setAppliedQuery('')}}>{t('Clear search')}</button>}
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-xs font-semibold" htmlFor="buyer-rfq-history-status">{t('Request status')}</label>
            <select id="buyer-rfq-history-status" className="min-h-11 rounded-lg border bg-background px-3 text-sm" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
              {['all','open','quoted','awarded','closed','expired'].map(x=><option key={x} value={x}>{t(x)}</option>)}
            </select>
            <button className="min-h-11 rounded-lg border px-3 text-sm ml-auto" type="button" onClick={()=>void loadList()}>{t('Refresh')}</button>
          </div>
          {!isLoading&&matchingTotal!==null&&<p className="text-xs text-muted-foreground" role="status">{t('Loaded requests')}: {rfqs.length} / {matchingTotal}</p>}
        </form>}

        {/* ─── Loading / Error States ─── */}
        {isLoading && (
          <PageLoader label={t("Loading requests…")} />
        )}
        {!isLoading && loadError && (
          <div className="flex flex-col items-center gap-3 py-8">
            <AlertTriangle className="w-8 h-8 text-primary" />
            <p className="text-sm text-[#4B5563] dark:text-gray-300">{loadError}</p>
            <button
              onClick={() => { setIsLoading(true); setLoadError(null); void loadList() }}
              className="mt-1 px-6 min-h-11 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-lg"
            >
              {t("Retry")}
            </button>
          </div>
        )}
        {!isLoading && !loadError && rfqs.length === 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-2xl border border-[#E0E0E0] dark:border-gray-800 p-8 flex flex-col items-center gap-3 text-center shadow-sm">
            <FileText className="w-8 h-8 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
            <p className="text-sm font-semibold text-[#1A1A1A] dark:text-white">{t(appliedQuery||statusFilter!=="all"?"No matching quote requests":"No quote requests yet")}</p>
            <p className="text-xs text-[#6B7280] dark:text-gray-400 max-w-[260px]">
              {t(appliedQuery||statusFilter!=="all"?"Try another request title, reference or status.":"Start a new RFQ, or open any product and tap “Request Quote”.")}
            </p>
            <button
              onClick={() => navigate('quote-request')}
              className="mt-1 inline-flex items-center gap-1.5 px-6 min-h-11 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-lg"
            >
              <Plus className="h-4 w-4" />
              {t("New RFQ")}
            </button>
          </div>
        )}

        {/* ─── RFQ Cards (expandable) ─── */}
        <div className="space-y-3">
          {rfqs.map((rfq, idx) => {
            const meta = STATUS_META[rfq.status] || STATUS_META.open
            const StatusIcon = meta.icon
            const isExpanded = expandedId === rfq.id
            const awarded = rfq.status === 'awarded'
            // Task 55-b: the accepted quote from the loaded detail (only when
            // THIS row is the expanded one) — the candidate for conversion.
            const acceptedQuote = isExpanded && detail ? detail.quotes.find((q) => q.status === 'accepted') ?? null : null
            return (
              <motion.div
                key={rfq.id}
                data-testid="buyer-rfq-request-card" data-rfq-id={rfq.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.04, 0.3) }}
                className={`bg-white dark:bg-gray-900 rounded-2xl border shadow-sm overflow-hidden ${
                  awarded ? 'border-[#DDD6FE] ring-1 ring-[#DDD6FE]' : 'border-[#E0E0E0] dark:border-gray-800'
                }`}
              >
                {/* Row header — 44px+ target, aria-expanded */}
                <button
                  onClick={() => toggleExpand(rfq.id)}
                  aria-expanded={isExpanded}
                  className="w-full text-left p-4 hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-sm text-[#1A1A1A] dark:text-white leading-snug line-clamp-2 flex-1">
                      {rfq.title || 'Quote Request'}
                    </h3>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        awarded ? 'ring-1' : ''
                      }`}
                      style={{ color: meta.color, backgroundColor: meta.bg, borderColor: meta.border }}
                    >
                      <StatusIcon className="h-3 w-3" />
                      {t(rfq.status)}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#9CA3AF] dark:text-gray-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-gray-400 mt-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                    <span>
                      {isBasketRequest(rfq.requestMode) ? (rfq.items?.length??0)+' '+t('requested lines') : typeof rfq.quantity === 'number'
                        ? `${rfq.quantity.toLocaleString()} ${rfq.unit || 'units'}`
                        : 'Custom quantity'}
                      {typeof rfq.targetPrice === 'number' ? ` · target ${formatBDT(rfq.targetPrice)}` : ''}
                      {typeof rfq.quoteCount === 'number' ? ` · ${rfq.quoteCount} quote${rfq.quoteCount === 1 ? '' : 's'}` : ''}
                    </span>
                    <span>{formatDate(rfq.createdAt)}</span>
                  </div>

                  {rfq.convertedFulfillment&&<div className="mt-2"><RfqFulfillmentReference fulfillment={rfq.convertedFulfillment}/></div>}
                </button>

                {/* ─── Expanded detail ─── */}
                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      key="detail"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                    >
                      <div className="px-4 pb-4 pt-1 border-t border-gray-100 dark:border-gray-800 space-y-4">
                        {/* Description */}
                        {rfq.description && (
                          <p className="text-xs text-[#4B5563] dark:text-gray-300 leading-relaxed whitespace-pre-line">
                            {rfq.description}
                          </p>
                        )}

                        {((detail?.submissionWindow??rfq.submissionWindow)==='deadline_passed')&&<p className="text-xs rounded-lg bg-muted p-2 text-muted-foreground">{t('Submission deadline passed. New supplier quotes are closed; an existing valid offer can still be reviewed and accepted.')}</p>}
                        {/* Meta */}
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#6B7280] dark:text-gray-400">
                          {rfq.deliveryCity && <span>{t("Deliver to:")}{" "}{rfq.deliveryCity}</span>}
                          {rfq.deadline && <span>{t("Deadline:")}{" "}{formatDate(rfq.deadline)}</span>}
                          {rfq.categorySlug && <span>{t("Category:")}{" "}{rfq.categorySlug}</span>}
                        </div>

                        {/* Items */}
                        {rfq.items && rfq.items.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[10px] font-bold uppercase tracking-wide text-[#9CA3AF] dark:text-gray-500">{t("Items")}</p>
                            {rfq.items.map((item) => (
                              <div
                                key={item.id}
                                className="flex items-start justify-between gap-3 text-xs bg-[#F8F9FA] dark:bg-gray-950 rounded-lg px-3 py-2"
                              >
                                <div className="min-w-0">
                                  {isBasketRequest(rfq.requestMode)?<BasketRequestLineDetails item={item}/>:<p className="font-semibold text-[#1A1A1A] dark:text-white break-words">{item.productName}</p>}
                                  {!isBasketRequest(rfq.requestMode)&&item.specifications && (
                                    <p className="text-[11px] text-[#6B7280] dark:text-gray-400 mt-0.5 whitespace-pre-line">{item.specifications}</p>
                                  )}
                                </div>
                                <div className="shrink-0 text-right text-[#4B5563] dark:text-gray-300">
                                  {!isBasketRequest(rfq.requestMode)&&<p>{item.quantity.toLocaleString()} {item.unit}</p>}
                                  {typeof item.targetPrice === 'number' && (
                                    <p className="text-[11px] text-[#6B7280] dark:text-gray-400">{t("target")}{" "}{formatBDT(item.targetPrice)}</p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {detail?.requestMode==='sourcing-basket'&&Array.isArray(detail.lineComparison)&&detail.lineComparison.length>0&&<section className="rounded-xl border p-3 space-y-3" data-testid="rfq-sourcing-comparison">
                          <h3 className="font-bold text-sm">{t('Compare exact offers by requested line')}</h3>
                          <p className="text-xs text-muted-foreground">{t('Compare suppliers here, then review and accept one entire quote below. Individual lines cannot be awarded separately.')}</p>
                          {detail.lineComparison.map((row,i)=><div className="space-y-2 border-b pb-3" key={row.requestItemId}>
                            <p className="font-semibold text-sm">{t('Requested line')} {i+1}: {row.requested.productName}</p>
                            {row.requested.specifications&&<p className="text-xs text-muted-foreground break-words whitespace-pre-wrap">{row.requested.specifications}</p>}
                            <p className="text-xs">{row.requested.quantity} {row.requested.unit==='bundle'&&row.requested.bundleSize?`bundle (${row.requested.bundleSize} ${row.requested.baseUnit})`:row.requested.unit}</p>
                            {!row.offers.length&&<p className="text-xs text-muted-foreground">{t('No complete quotes yet')}</p>}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{row.offers.map(o=><article key={o.quoteId} className="rounded-lg border bg-muted/30 p-2 space-y-1 min-w-0"><p className="text-xs font-bold break-words">{o.supplierName||t('Supplier')} · {t('revision')} {o.revision} · {t(o.status)}</p>
                              <BasketSkuDetails sku={o.offer}/><p className="text-xs">{formatBDT(o.offer.pricePerUnit)} / {offerUnitLabel(o.offer)} · {t('Line subtotal')}: {formatBDT(o.offer.totalPrice)}</p>
                              <p className="text-xs text-muted-foreground">{t('Complete quote subtotal')}: {formatBDT(o.quoteTotal)}</p>
                            </article>)}</div>
                          </div>)}
                        </section>}
                        {/* ─── Quote rail ─── */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-[10px] font-bold uppercase tracking-wide text-[#9CA3AF] dark:text-gray-500">
                              {t("Quotes")}{typeof detail?.quoteCount === 'number' ? ` (${detail.quoteCount})` : ''}
                            </p>
                            {/* Live indicator — only claims a live connection that actually exists */}
                            {isExpanded && (connected || denied) && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#6B7280] dark:text-gray-400">
                                <RadioTower className={`h-3 w-3 ${denied ? 'text-gray-400 dark:text-gray-500' : 'text-emerald-600'}`} />
                                {denied ? 'Live unavailable' : connected ? 'Live' : ''}
                              </span>
                            )}
                          </div>

                          {detailLoading && (
                            <div className="flex items-center gap-2 py-6 justify-center">
                              <Loader2 className="w-4 h-4 text-primary animate-spin" />
                              <p className="text-xs text-[#6B7280] dark:text-gray-400">{t("Loading quotes...")}</p>
                            </div>
                          )}

                          {!detailLoading && detailError && (
                            <div className="flex items-center gap-2 text-xs text-[#B45309] bg-amber-50 rounded-lg px-3 py-2">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>{detailError}</span>
                            </div>
                          )}

                          {!detailLoading && !detailError && detail && detail.quotes.length === 0 && (
                            <div className="bg-[#F8F9FA] dark:bg-gray-950 rounded-lg px-3 py-4 text-center">
                              <p className="text-xs font-semibold text-[#1A1A1A] dark:text-white">{t("No quotes yet — sellers see this RFQ in their inbox.")}</p>
                            </div>
                          )}

                          {!detailLoading && !detailError && detail && detail.quotes.length > 0 && (
                            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                              {(directQuoteId?[...detail.quotes].sort((a,b)=>Number(b.id===directQuoteId)-Number(a.id===directQuoteId)):detail.quotes).map((quote) => {
                                const qMeta = QUOTE_STATUS_META[quote.status] || QUOTE_STATUS_META.pending
                                const blockReason = awardBlockReason(detail.status, quote.status)
                                const isActing = actingQuoteId === quote.id
                                const isArmed = armed?.quoteId === quote.id && armed.revision===quote.revision
                                const skuOffer=quote.offer??quote.legacyOffer
                                const basketMode=isBasketRequest(detail.requestMode)
                                const basketReady=basketMode&&hasWholeBasket(quote,detail.items??[])
                                return (
                                  <div
                                    key={quote.id}
                                    data-notification-quote={directQuoteId===quote.id?'true':undefined}
                                    className={`border rounded-xl p-3 space-y-2 ${directQuoteId===quote.id?'border-primary ring-1 ring-primary':'border-[#E0E0E0] dark:border-gray-800'}`}
                                  >
                                    {directQuoteId===quote.id&&<div className="text-xs space-y-1"><p className="font-semibold text-primary">{t('Quote linked from your notification')}</p><p>{t('Current quote revision')}: {quote.revision}</p>{highlightRevision!==undefined&&highlightRevision!==quote.revision&&<p className="text-muted-foreground">{t('The notification refers to an earlier or different revision. Review recorded history separately.')}</p>}</div>}
                                    <div className="flex items-start justify-between gap-2">
                                      <p className="text-xs font-bold text-[#1A1A1A] dark:text-white truncate">
                                        {quote.supplier?.displayName || 'Supplier'}
                                      </p>
                                      <span
                                        className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full"
                                        style={{ color: qMeta.color, backgroundColor: qMeta.bg }}
                                      >
                                        {t(quote.status)}
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-[#4B5563] dark:text-gray-300">
                                      {basketMode ? <span className="font-semibold">{basketReady ? t('Complete quote subtotal')+': '+formatBDT(quote.totalPrice) : t('Exact basket terms unavailable')}</span>:<>
                                      <span className="font-semibold text-[#1A1A1A] dark:text-white">
                                        {formatBDT(quote.pricePerUnit)} <span className="font-normal text-[#6B7280] dark:text-gray-400">/ {skuOffer?offerUnitLabel(skuOffer):rfq.unit||'unit'}</span>
                                      </span>
                                      {skuOffer?<span>{formatBDT(skuOffer.totalPrice)} <span className="text-[#6B7280] dark:text-gray-400">{t("Goods subtotal (excludes delivery)")}</span></span>:<span>{t("Inquiry-only price; no orderable total")}</span>}</>}
                                      <span className="inline-flex items-center gap-1">
                                        <Truck className="h-3 w-3 text-[#9CA3AF] dark:text-gray-500" />
                                        {typeof quote.deliveryDays === 'number' ? `${quote.deliveryDays} day${quote.deliveryDays === 1 ? '' : 's'}` : 'Delivery time not given'}
                                      </span>
                                      <span>{formatDate(quote.createdAt)}</span>
                                    </div>

                                    {basketMode ? basketReady ? <BasketOfferDetails lines={quote.lines!} items={detail.items??[]} revision={quote.revision} total={quote.totalPrice}/> : <p role="alert" className="text-xs text-destructive">{t("Exact basket terms unavailable")}</p> : skuOffer ? <div className="space-y-1 rounded-lg border bg-muted/40 p-2.5 text-xs" data-testid="rfq-agreed-sku">
                                      <p className="font-bold">{t(quote.offer?'Specific marketplace SKU offer':'Linked listing quote')}{" "}{t("· revision")}{" "}{quote.revision}</p>
                                      <p className="break-words font-semibold">{skuOffer.productName}{skuOffer.productSku?` · ${skuOffer.productSku}`:''}</p>
                                      {skuOffer.variantId&&<p>{skuOffer.variantName}: {skuOffer.variantValue}{skuOffer.variantSku?` · ${skuOffer.variantSku}`:''}</p>}
                                      <p>{skuOffer.quantity} {offerUnitLabel(skuOffer)} · {formatBDT(skuOffer.pricePerUnit)}{" "}{t("per")}{" "}{offerUnitLabel(skuOffer)}{" "}{t("· goods")}{" "}{formatBDT(skuOffer.totalPrice)}</p>
                                      <p className="text-muted-foreground">{t("Delivery is arranged separately. Accept only these exact product and price terms.")}</p>
                                    </div> : <p className="rounded-lg bg-muted p-2 text-xs text-muted-foreground">{t("Inquiry only · This quote does not include an agreed orderable marketplace SKU. Acceptance cannot create a marketplace order.")}</p>}

                                    {quote.message && (
                                      <div className="flex gap-1.5 text-[11px] text-[#4B5563] dark:text-gray-300 bg-[#F8F9FA] dark:bg-gray-950 rounded-lg px-2.5 py-1.5">
                                        <MessageSquareText className="h-3 w-3 shrink-0 mt-0.5 text-[#9CA3AF] dark:text-gray-500" />
                                        <span className="whitespace-pre-line">{quote.message}</span>
                                      </div>
                                    )}

                                    {basketMode&&<BuyerRevisionRequest key={quote.id+':'+quote.revision} rfqId={rfq.id} quote={quote} canRequest={basketReady&&!blockReason&&(detail.submissionWindow?detail.submissionWindow==='open':!detail.deadline||Date.parse(detail.deadline)>=Date.now())} onRefresh={async()=>{await loadDetail(rfq.id)}}/>}
                                    <SubmittedQuoteHistory rfqId={rfq.id} quoteId={quote.id} highlightRevision={directQuoteId===quote.id?highlightRevision:undefined}/>
                                    {/* Award rail — Accept/Reject ONLY while pending AND rfq open|quoted */}
                                    {!blockReason ? (
                                      <div className="flex items-center gap-2 pt-1">
                                        <button
                                          onClick={() =>
                                            isArmed && armed?.action === 'accept'
                                              ? void executeAction(quote.id, 'accept', armed.revision)
                                              : setArmed({ quoteId: quote.id, action: 'accept', revision:quote.revision })
                                          }
                                          disabled={isActing||(basketMode&&!basketReady)}
                                          className={`flex-1 min-h-11 rounded-lg text-xs font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                                            isArmed && armed?.action === 'accept'
                                              ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                          }`}
                                          aria-label={t(isArmed && armed?.action === 'accept' ? 'Confirm accept quote' : 'Accept quote')}
                                        >
                                          {isActing ? (
                                            <Loader2 className="h-4 w-4 animate-spin mx-auto" />
                                          ) : isArmed && armed?.action === 'accept' ? (
                                            t(basketMode?'Confirm whole basket':'Confirm accept')
                                          ) : (
                                            t(basketMode?'Accept whole basket':'Accept')
                                          )}
                                        </button>
                                        <button
                                          onClick={() =>
                                            isArmed && armed?.action === 'reject'
                                              ? void executeAction(quote.id, 'reject', armed.revision)
                                              : setArmed({ quoteId: quote.id, action: 'reject', revision:quote.revision })
                                          }
                                          disabled={isActing}
                                          className={`flex-1 min-h-11 rounded-lg text-xs font-bold border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                                            isArmed && armed?.action === 'reject'
                                              ? 'bg-primary text-white border-primary hover:bg-primary/90'
                                              : 'bg-white dark:bg-gray-900 text-primary border-[#FECDD3] hover:bg-[#FFF1F2] dark:bg-rose-950/30'
                                          }`}
                                          aria-label={t(isArmed && armed?.action === 'reject' ? 'Confirm reject quote' : 'Reject quote')}
                                        >
                                          {t(isArmed && armed?.action === 'reject' ? 'Confirm reject' : 'Reject')}
                                        </button>
                                      </div>
                                    ) : (
                                      <p className="text-[11px] text-[#6B7280] dark:text-gray-400 pt-0.5">{blockReason}</p>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>

                        {/* ─── Convert rail (Task 55-b): accepted quote → real order ───
                         * Mirrors the server guards honestly: converted → banner;
                         * no linked product → truthful explanation instead of a
                         * button that could only ever 409. */}
                        {detail?.status === 'awarded' && (
                          rfq.convertedOrderNumber || rfq.convertedOrderId ? (
                            <div className="space-y-2">
                              <RfqFulfillmentReference fulfillment={detail.convertedFulfillment??{evidence:'unknown',orderId:null,orderNumber:null,shipmentId:null,status:null}}/>
                              {detail.convertedFulfillment?.evidence==='verified_shipment'&&<button className="min-h-11 rounded-lg px-3 border text-xs text-primary font-semibold" onClick={()=>navigate('order-detail',{orderId:detail.convertedFulfillment!.orderId!})}>{t('View linked order')}</button>}
                            </div>
                          ) : acceptedQuote && (isBasketRequest(detail.requestMode)?hasWholeBasket(acceptedQuote,detail.items??[]):acceptedQuote.offer||acceptedQuote.legacyOffer) ? (
                            <button
                              onClick={() => openConvertDialog(rfq.id, acceptedQuote, detail.items??[])}
                              className="w-full inline-flex items-center justify-center gap-1.5 min-h-11 px-4 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-lg transition-colors"
                              aria-label={t("Convert accepted quote to order")}
                            >
                              <ShoppingBag className="h-4 w-4" />
                              {t("Convert to order")}
                            </button>
                          ) : acceptedQuote ? (
                            <p className="text-[11px] text-[#6B7280] dark:text-gray-400 bg-[#F8F9FA] dark:bg-gray-950 rounded-lg px-3 py-2">
                              {isBasketRequest(detail.requestMode)?t('Exact basket terms unavailable'):t('This accepted inquiry does not contain an agreed orderable SKU/variant. To place an order, ask for a new explicit SKU-linked quote; no product or stock will be guessed.')}
                            </p>
                          ) : null
                        )}

                        {/* Row data fallback while detail loads keeps meta honest */}
                        {!detailLoading && !detailError && !detail && (
                          <p className="text-[11px] text-[#6B7280] dark:text-gray-400">{t("Quotes will load here.")}</p>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )
          })}
        </div>

        {!isLoading&&nextCursor&&<div className="text-center space-y-2">
          {moreError&&<p role="alert" className="text-xs text-destructive break-words">{moreError}</p>}
          <button type="button" onClick={()=>void loadList(nextCursor)} disabled={loadingMore} className="min-h-11 px-5 rounded-xl border bg-card text-sm font-semibold">{t(loadingMore?'Loading more…':'Load more requests')}</button>
        </div>}

        {/* ─── Convert confirm dialog (Task 55-b) — states EXACTLY what will
             happen: qty × negotiated unit price = total, delivery days. ─── */}
        <Dialog
          open={!!convertTarget}
          onOpenChange={(open) => {
            if (!open && !converting) setConvertTarget(null)
          }}
        >
          <DialogContent className="max-w-sm rounded-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-sm font-black text-[#1A1A1A] dark:text-white">
                <ShoppingBag className="h-4 w-4 text-primary" />
                {t("Convert to order")}
              </DialogTitle>
              <DialogDescription className="text-xs text-[#6B7280] dark:text-gray-400">
                {t("This places a real order from the accepted quote.")}
              </DialogDescription>
            </DialogHeader>

            {convertTarget && (
              <div className="space-y-2 text-xs">
                <div className="bg-[#F8F9FA] dark:bg-gray-950 rounded-xl px-3 py-2.5 space-y-1.5">
                  <>{convertTarget.basket ? <BasketOfferDetails lines={convertTarget.quote.lines!} items={convertTarget.items} revision={convertTarget.quote.revision} total={convertTarget.quote.totalPrice}/> : convertTarget.offer&&<>
                  <div className="space-y-1 border-b pb-2">
                    <p className="font-bold break-words">{convertTarget.offer.productName}{convertTarget.offer.productSku?` · ${convertTarget.offer.productSku}`:''}</p>
                    {convertTarget.offer.variantId&&<p>{convertTarget.offer.variantName}: {convertTarget.offer.variantValue}{convertTarget.offer.variantSku?` · ${convertTarget.offer.variantSku}`:''}</p>}
                    <p className="text-muted-foreground">{t("Accepted quote revision")}{" "}{convertTarget.quote.revision}</p>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#6B7280] dark:text-gray-400">{t("Quantity")}</span>
                    <span className="font-bold text-[#1A1A1A] dark:text-white">
                      {convertTarget.quantity?.toLocaleString()} {convertTarget.unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#6B7280] dark:text-gray-400">{t("Negotiated price")}</span>
                    <span className="font-bold text-[#1A1A1A] dark:text-white">
                      {formatBDT(convertTarget.quote.pricePerUnit)} / {convertTarget.unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-gray-200 dark:border-gray-800 pt-1.5">
                    <span className="text-[#6B7280] dark:text-gray-400">{t("Goods subtotal (excludes delivery)")}</span>
                    <span className="font-black text-primary">
                      {formatBDT(convertTarget.offer.totalPrice)}
                    </span>
                  </div>
                  </>}</>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#6B7280] dark:text-gray-400">{t('Delivery')}</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1A1A1A] dark:text-white">
                      <Truck className="h-3 w-3 text-[#9CA3AF] dark:text-gray-500" />
                      {typeof convertTarget.quote.deliveryDays === 'number'
                        ? `${convertTarget.quote.deliveryDays} day${convertTarget.quote.deliveryDays === 1 ? '' : 's'}`
                        : 'time not given'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#6B7280] dark:text-gray-400">{t("Supplier")}</span>
                    <span className="max-w-[60%] truncate text-right font-semibold text-[#1A1A1A] dark:text-white">
                      {convertTarget.quote.supplier?.displayName || 'Quoted supplier'}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-[#6B7280] dark:text-gray-400">
                  {t("The order uses the negotiated quote price, not the list price. Stock is reserved immediately and this request is marked converted — this cannot be undone.")}
                </p>
                <label className="block font-semibold" htmlFor="rfq-address">{t('Delivery address')}</label>
                <select id="rfq-address" className="w-full rounded-lg border bg-background p-2 min-h-11" value={deliveryAddressId} onChange={e=>setDeliveryAddressId(e.target.value)}>
                  <option value="">{t(addressLoading?'Loading addresses…':'Choose a saved address')}</option>
                  {addresses.map(a=><option key={a.id} value={a.id}>{a.label} · {a.addressLine1 || a.address_line1} · {a.city}</option>)}
                </select>
                {!addressLoading && addresses.length===0 && <p>{t("No saved address. Add one from your account before placing the order.")}</p>}
                <label className="flex items-start gap-2 leading-relaxed"><input type="checkbox" className="mt-1 h-4 w-4" checked={shippingConsent} onChange={e=>setShippingConsent(e.target.checked)} />{t("I understand delivery costs are not included and will agree the amount with the supplier separately.")}</label>
                {convertError && (
                  <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] dark:bg-rose-950/30 px-3 py-2 space-y-0.5">
                    <p className="text-[11px] font-semibold text-primary">{convertError}</p>
                    {convertAvailable != null && (
                      <p className="text-[11px] text-primary">
                        {t("Only")}{" "}{convertAvailable.toLocaleString()} {convertTarget.unit}{" "}{t("available right now.")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <DialogFooter className="gap-2">
              <button
                onClick={() => setConvertTarget(null)}
                disabled={converting}
                className="min-h-11 px-4 rounded-lg border border-[#E0E0E0] dark:border-gray-800 bg-white dark:bg-gray-900 text-xs font-bold text-[#4B5563] dark:text-gray-300 hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {t("Cancel")}
              </button>
              <button
                onClick={() => void executeConvert()}
                disabled={converting || !deliveryAddressId || !shippingConsent}
                className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {converting ? <Loader2 className="h-4 w-4 animate-spin" /> : t('Place order')}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}

export default RfqListPage
