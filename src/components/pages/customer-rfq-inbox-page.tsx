'use client'

/**
 * Customer RFQ Inbox — the SELLER's view of buyer quote requests (Task 51-d,
 * quote responding added Task 52-a).
 *
 * Wired to the real seller RFQ APIs:
 *   - GET /api/supplier/rfqs      (list: ?status=<open|quoted|awarded|closed|expired|all>,
 *                                  ?q= title search, ?page/?limit, admin ?all=true)
 *   - GET /api/supplier/rfqs/[id] (full detail incl. myQuote, fetched on expand)
 *   - POST /api/supplier/rfqs/[id]/quote (respond/update — Task 52-a; the
 *     first rfqQuotes writer on the platform. Admins do NOT quote.)
 *
 * Linkage truth (prisma/schema.prisma): rfqRequests has NO supplierId column —
 * RFQs are marketplace-open, so every seller sees the same open requests.
 * Buyer identity is LIMITED to buyerProfiles.fullName (privacy rule from
 * Task 50) — no email/phone crosses this boundary.
 *
 * Respond dialog: pre-fills from the detail's myQuote when the seller already
 * quoted (edit mode). Submit posts the real API with credentials:'include',
 * shows the verbatim server error on any failure, and NEVER writes
 * optimistically — on success it toasts and refetches, so the open→quoted
 * status chip always comes from the server's refetched data.
 *
 * Live (Task 51-a backbone): the page joins the token-gated seller room
 * (seller:<supplierProfile.id> from /api/profile/me) via useRealtimeRoom —
 * the same wiring as seller-order-management-page. 'rfq:quote-accepted'
 * (broadcast by the buyer side, Task 52-b) → toast + refetch.
 * 'rfq:new-quote' is this seller's own action echoed back — ignored.
 *
 * Status tabs are built ONLY from the real rfqRequests.status values
 * (open | quoted | awarded | closed | expired) and filter server-side.
 * All fetches use credentials:'include'; auth-first 401 → sign-in gate,
 * 403 (no supplier profile) → access gate with the verbatim server message.
 */

import { useWebLocale } from '@/lib/web-locale'
import {SupplierQuoteArchive} from '@/components/rfq/supplier-quote-archive'
import {RfqFulfillmentReference,type ConvertedFulfillment} from '@/components/rfq/fulfillment-reference'
import {SubmittedQuoteHistory} from '@/components/rfq/submitted-quote-history'
import {SellerRevisionRequest,RevisionSummary,type RevisionRequest} from '@/components/rfq/revision-request'
import {BasketOfferDetails,BasketRequestLineDetails,BasketQuoteEditor,reviewFromBasketOffer,basketQuotePayload,hasWholeBasket,isBasketRequest,bdt,type BasketDraftPrices,type BasketOfferLine,type BasketRequestedItem} from '@/components/rfq/whole-basket'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {supplierQuotePrice} from '@/lib/supplier-quote-input'
import {sampleItem} from '@/lib/sample-request-terms'
import {serviceUnitText} from '@/components/product/use-reviewed-service-item'
import { offerUnitLabel, rfqSku, negotiatedLineTotal, orderableRequestQuantity, type RfqOffer, type RfqSku } from '@/lib/rfq-offer'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import {formatSettlementBdt as formatPrice} from '@/lib/settlement-display'
import { useRealtimeRoom, type RealtimeRoomMessage } from '@/hooks/use-realtime-room'
import {
  FileText, Search, RefreshCw, AlertTriangle, ChevronDown, ChevronUp,
  Inbox, X, CalendarClock, Layers, Quote, Lock, LogIn, SendHorizonal,
} from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'

/* ─── Real API types (GET /api/supplier/rfqs + [id]) ───────────────────── */

interface ApiRfqItem extends BasketRequestedItem {
  id: string
  productName: string
  specifications: string | null
  quantity: number
  unit: string
  targetPrice: number | null
}

interface ApiMyQuote {
  id: string
  rfqId: string
  supplierId: string
  revision:number
  offer?:RfqOffer|null
  pricePerUnit: number|null
  offerMode?:string|null
  lines?:BasketOfferLine[]|null
  revisionRequest?:RevisionRequest|null
  totalPrice: number
  deliveryDays: number | null
  message: string | null
  status: string
  createdAt: string
}

interface ApiRfq {
  id: string
  title: string
  description: string
  categorySlug: string | null
  productId?:string|null
  requestedVariantId?:string|null
  requestedSku?:RfqSku|null
  requestMode?:string|null
  submissionWindow?:string|null
  quantity: number | null
  unit: string
  targetPrice: number | null
  deliveryCity: string | null
  deadline: string | null
  status: string
  itemCount: number
  quoteCount: number
  buyer: { displayName: string | null }
  items: ApiRfqItem[]
  myQuote?: ApiMyQuote | null
  convertedFulfillment?:ConvertedFulfillment|null
  createdAt: string
  updatedAt: string
}

interface OfferProduct {
  id:string;supplierId:string;name:string;sku:string|null;unit:string;bundleSize:number|null;stockQuantity:number;isActive:boolean;isApproved:boolean
  variants:{id:string;variantName:string;variantValue:string;sku:string|null;stockQuantity:number}[]
}
const effectiveUnit=(p:OfferProduct)=>p.bundleSize&&p.bundleSize>1?'bundle':p.unit

/** REAL rfqRequests.status values (prisma/schema.prisma) — no invented states. */
const RFQ_STATUS_TABS: { key: string; label: string }[] = [
  {key:'accepting',label:'Accepting offers'},
  { key: 'open', label: 'Open' },
  { key: 'quoted', label: 'Quoted' },
  { key: 'awarded', label: 'Awarded' },
  { key: 'closed', label: 'Closed' },
  { key: 'expired', label: 'Expired' },
  { key: 'all', label: 'All' },
  { key: 'needs-revision', label: 'Needs revision' },
]

/** Statuses that still accept quotes — mirrors the POST quote route's guard. */
const QUOTABLE_STATUSES = ['open', 'quoted']

const statusChipClass: Record<string, string> = {
  open: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-400 dark:border-emerald-900',
  quoted: 'bg-primary/5 text-primary border-primary/30 dark:bg-primary/10 dark:text-primary/70 dark:border-primary/30',
  awarded: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950 dark:text-violet-400 dark:border-violet-900',
  closed: 'bg-slate-100 text-slate-600 dark:text-neutral-400 border-slate-200 dark:bg-card dark:text-neutral-300 dark:border-neutral-800',
  expired: 'bg-red-50 text-red-600 border-red-200 dark:bg-red-950 dark:text-red-400 dark:border-red-900',
}

function StatusChip({ status }: { status: string }) {
  const {t}=useWebLocale()
  const cls = statusChipClass[status] ?? statusChipClass.closed
  return (
    <span className={`shrink-0 text-[10px] font-bold border rounded-lg px-2 py-1 uppercase tracking-wide ${cls}`}>
      {t(status)}
    </span>
  )
}

function ageOf(iso: string | Date): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return `${Math.floor(days / 30)}mo ago`
}

function fmtDate(iso: string | Date): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const PAGE_SIZE = 20

export function CustomerRfqInboxPage() {
  const pageParams=useNavigationStore(s=>s.pageParams)
  const role=useAuthStore(s=>s.user?.userType)
  const actor=useAuthStore(s=>s.user?.id)
  if(pageParams?.view==='submitted-quotes'&&role==='supplier')return <SupplierQuoteArchive/>
  return <RfqOpportunityInbox key={[actor,pageParams?.rfqId,pageParams?.quoteId,pageParams?.quoteRevision,pageParams?.revisionRequestId,pageParams?.revisionEvent].join(':')}/>
}
function RfqOpportunityInbox() {
  const {t,language}=useWebLocale()
  const { navigate,pageParams } = useNavigationStore()
  const directRfqId=pageParams?.rfqId??'',directQuoteId=pageParams?.quoteId??'',directQuoteRevision=pageParams?.quoteRevision??''
  const fromArchive=pageParams?.source==='archive'
  const highlightRevision=directQuoteRevision&&/^[0-9]+$/.test(directQuoteRevision)&&Number.isSafeInteger(Number(directQuoteRevision))?Number(directQuoteRevision):undefined
  const { user } = useAuthStore()
  const isAdmin = user?.userType === 'admin'

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [needsAuth, setNeedsAuth] = useState(false)
  const [accessDenied, setAccessDenied] = useState('')
  const [rfqs, setRfqs] = useState<ApiRfq[]>([])
  const [statusTab, setStatusTab] = useState(isAdmin?'open':'accepting')
  const [q, setQ] = useState('')
  const [appliedQ, setAppliedQ] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(0)
  const [total, setTotal] = useState(0)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  // Mirrors expandedId for async checks (state would be stale inside the fetch closure)
  const expandedIdRef = useRef<string | null>(null)

  // Detail fetch state per expanded id (real GET /api/supplier/rfqs/[id])
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null)
  const [detailError, setDetailError] = useState<{ id: string; message: string } | null>(null)
  const [detail, setDetail] = useState<ApiRfq | null>(null)
  const seqRef = useRef(0)

  /* ── List fetch — GET /api/supplier/rfqs ───────────────────────────── */
  const loadRfqs = useCallback(async (opts?: { status?: string; q?: string; page?: number }) => {
    const useStatus = opts?.status ?? statusTab
    const useQ = opts?.q ?? appliedQ
    const usePage = opts?.page ?? page
    const seq = ++seqRef.current
    setLoading(true)
    setError('')
    setNeedsAuth(false)
    setAccessDenied('')
    try {
      if(directRfqId){
        const res=await fetch('/api/supplier/rfqs/'+encodeURIComponent(directRfqId),{credentials:'include',cache:'no-store'}),j=await res.json().catch(()=>null)
        if(seq!==seqRef.current)return
        if(res.status===401){setNeedsAuth(true);setRfqs([]);return}
        if(res.status===403){setAccessDenied(j?.error||'Access denied');setRfqs([]);return}
        if(!res.ok||!j?.success||j.data?.id!==directRfqId){setError(j?.error||'Quote request unavailable');setRfqs([]);return}
        if(directQuoteId&&j.data.myQuote?.id!==directQuoteId){setError('This recorded quote reference is no longer available.');setRfqs([]);return}
        setRfqs([j.data]);setDetail(j.data);expandedIdRef.current=directRfqId;setExpandedId(directRfqId);setTotal(1);setTotalPages(1);return
      }
      const params = new URLSearchParams({
        page: String(usePage),
        limit: String(PAGE_SIZE),
      })
      if(useStatus==='needs-revision'&&!isAdmin){params.set('needsRevision','true')}
      else if (useStatus === 'all') {
        // Admins get everything via ?all=true; suppliers use the real status=all filter.
        if (isAdmin) params.set('all', 'true')
        else params.set('status', 'all')
      } else {
        params.set('status', isAdmin&&useStatus==='accepting'?'open':useStatus)
      }
      if (useQ) params.set('q', useQ)
      const res = await fetch(`/api/supplier/rfqs?${params.toString()}`, { credentials: 'include' })
      if (seq !== seqRef.current) return // a newer request superseded this one
      if (res.status === 401) { setNeedsAuth(true); setRfqs([]); return }
      const json = await res.json().catch(() => null)
      if (res.status === 403) {
        setAccessDenied(json?.error || `Access denied (HTTP 403)`)
        setRfqs([])
        return
      }
      if (!res.ok || !json?.success) {
        setError(json?.error || `Failed to load quote requests (HTTP ${res.status})`)
        setRfqs([])
        return
      }
      setRfqs(Array.isArray(json.data) ? json.data : [])
      setTotalPages(json.pagination?.totalPages || 0)
      setTotal(json.pagination?.total || 0)
    } catch {
      if (seq === seqRef.current) {
        setError('Network error while loading quote requests. Check your connection and retry.')
        setRfqs([])
      }
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [statusTab, appliedQ, page, isAdmin,directRfqId,directQuoteId])

  useEffect(() => { loadRfqs() }, [loadRfqs])
  useEffect(()=>{if(isAdmin&&statusTab==='accepting')setStatusTab('open')},[isAdmin,statusTab])

  /** Quietly re-fetch the expanded RFQ's detail (keeps expansion state). */
  const refreshDetail = useCallback(async (rfqId: string) => {
    try {
      const res = await fetch(`/api/supplier/rfqs/${rfqId}`, { credentials: 'include' })
      const json = await res.json().catch(() => null)
      if (expandedIdRef.current !== rfqId) return // collapsed/switched away mid-flight
      if (res.ok && json?.success) setDetail(json.data as ApiRfq)
    } catch {
      /* detail refresh is best-effort; the next manual expand refetches */
    }
  }, [])

  /* ── Live seller room (Task 51-a backbone; rfq events: Task 52) ────── */
  const [sellerRoom, setSellerRoom] = useState<string | null>(null)
  useEffect(() => {
    if (isAdmin) return // admins do not quote — no seller room for them
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/profile/me', { credentials: 'include' })
        if (!res.ok) return // signed out → no live feed, honest
        const json = await res.json()
        // REAL shape (verified live in Task 52-a E2E): { success, data: { supplierProfile: { id } } }
        const id = json?.data?.supplierProfile?.id
        if (!cancelled && typeof id === 'string' && id.length > 0) setSellerRoom(`seller:${id}`)
      } catch {
        /* profile fetch failed — live feed stays off, list still works */
      }
    })()
    return () => { cancelled = true }
  }, [isAdmin])

  const onLiveEvent = useCallback((message: RealtimeRoomMessage) => {
    // 'rfq:new-quote' arriving on the seller room would be this seller's own
    // action echoed back — ignored (the submit path already refetches).
    if (message.event === 'rfq:quote-accepted') {
      toast.success('Your quote was accepted', { description: 'The list has been refreshed.' })
      void loadRfqs()
      const id = expandedIdRef.current
      if (id) void refreshDetail(id)
    }
  }, [loadRfqs, refreshDetail])

  const { connected, denied } = useRealtimeRoom(sellerRoom ? [sellerRoom] : [], {
    onEvent: onLiveEvent,
  })

  /* ── Respond dialog state (Task 52-a) ──────────────────────────────── */
  const [respondRfq, setRespondRfq] = useState<ApiRfq | null>(null)
  const [pricePerUnit, setPricePerUnit] = useState('')
  const [basketDraft,setBasketDraft]=useState<BasketDraftPrices>({})
  const [deliveryDays, setDeliveryDays] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [offerProducts,setOfferProducts]=useState<OfferProduct[]>([])
  const [offerProductId,setOfferProductId]=useState('')
  const [offerVariantId,setOfferVariantId]=useState('')
  const [offerQuery,setOfferQuery]=useState('')
  const [offerLoading,setOfferLoading]=useState(false)
  const [offerError,setOfferError]=useState('')
  const basketMode=respondRfq&&isBasketRequest(respondRfq.requestMode)?respondRfq.requestMode:null
  const basketPayload=basketMode&&respondRfq?basketQuotePayload(basketMode,respondRfq.items,basketDraft):null
  const offerQuantity=respondRfq&&!basketMode?orderableRequestQuantity(respondRfq):null
  const offerProduct=offerProducts.find(p=>p.id===offerProductId)
  const offerVariant=offerProduct?.variants.find(v=>v.id===offerVariantId)
  const [offerStale,setOfferStale]=useState(false)
  const reviewScope=JSON.stringify([respondRfq?.id,offerProductId,user?.id]),activeReview=useRef('')
  useEffect(()=>{activeReview.current=reviewScope;return()=>{if(activeReview.current===reviewScope)activeReview.current=''}},[reviewScope])
  const sku=offerProduct&&typeof offerProduct.supplierId==='string'?rfqSku(offerProduct,offerVariant):null
  const review=sku&&(!offerProduct!.variants.length||offerVariant)?sampleItem(sku,offerProduct!.variants.length>0):null
  const newPrice=supplierQuotePrice(pricePerUnit,!!offerProductId),newGoodsTotal=offerProductId&&offerQuantity!==null&&newPrice!==null?negotiatedLineTotal(offerQuantity,newPrice):null
  const offerBlocked=!!offerProductId && (offerStale || !review || offerLoading || !offerProduct || offerQuantity===null || effectiveUnit(offerProduct)!==respondRfq?.unit || (offerProduct.variants.length>0&&!offerVariant) || offerQuantity>Math.min(offerProduct.stockQuantity,offerVariant?.stockQuantity??offerProduct.stockQuantity))

  useEffect(()=>{
    if(!respondRfq||offerQuantity===null)return
    const controller=new AbortController()
    const pinned=respondRfq.productId||respondRfq.myQuote?.offer?.productId||''
    const search=new URLSearchParams({status:'approved',limit:'30',page:'1',...(offerQuery.trim()?{search:offerQuery.trim()}:{})})
    setOfferLoading(true);setOfferError('')
    const timer=setTimeout(async()=>{
      try{
        const res=await fetch(respondRfq.productId?`/api/supplier/products/${encodeURIComponent(respondRfq.productId)}`:`/api/supplier/products?${search}`,{credentials:'include',signal:controller.signal})
        const json=await res.json().catch(()=>null)
        if(!res.ok||!json?.success)throw new Error(json?.error||'Could not load your approved catalog.')
        let list:OfferProduct[]=respondRfq.productId?[json.data]:(json.data?.items??[])
        if(pinned&&!list.some(p=>p.id===pinned)){
          const one=await fetch(`/api/supplier/products/${encodeURIComponent(pinned)}`,{credentials:'include',signal:controller.signal});const data=await one.json().catch(()=>null)
          if(one.ok&&data?.data)list=[data.data,...list]
        }
        if(controller.signal.aborted)return
        setOfferProducts(prev=>{const actual=list.filter(p=>p?.isActive&&p?.isApproved&&Array.isArray(p.variants));const chosen=prev.find(p=>p.id===offerProductId);return chosen&&!actual.some(p=>p.id===chosen.id)?[chosen,...actual]:actual})
      }catch(e){if(!controller.signal.aborted)setOfferError(e instanceof Error?e.message:'Could not load your approved catalog.')}
      finally{if(!controller.signal.aborted)setOfferLoading(false)}
    },200)
    return()=>{clearTimeout(timer);controller.abort()}
  },[respondRfq,offerQuery,offerQuantity])

  const openRespond = (rfq: ApiRfq) => {
    const my = rfq.myQuote ?? null
    setRespondRfq(rfq)
    setPricePerUnit(my?.pricePerUnit!=null ? String(my.pricePerUnit) : '')
    setBasketDraft(Object.fromEntries(rfq.items.map(item=>{const l=my?.lines?.find(l=>l.requestItemId===item.id);return [item.id,{price:l?String(l.pricePerUnit):'',productId:l?.productId??'',variantId:l?.variantId??'',ready:false,review:l?reviewFromBasketOffer(l):null}]})))
    setDeliveryDays(my && my.deliveryDays != null ? String(my.deliveryDays) : '')
    setMessage(my?.message ?? '')
    const eligible=!isBasketRequest(rfq.requestMode)&&orderableRequestQuantity(rfq)!==null
    setOfferProducts([]);setOfferQuery('');setOfferError('');setOfferLoading(false)
    setOfferProductId(eligible?(my?.offer?.productId??(my?'':rfq.productId??'')):'')
    setOfferVariantId(eligible?(my?.offer?.variantId??rfq.requestedVariantId??''):'')
    setFormError('');setOfferStale(false)
  }

  const closeRespond = () => {
    if (submitting) return
    setRespondRfq(null)
    setFormError('')
  }

  const reviewCurrentOffer=async()=>{
    if(!respondRfq||!offerProductId||submitting||offerLoading)return
    const id=offerProductId,scope=reviewScope
    setOfferLoading(true);setOfferError('')
    try{
      const response=await fetch('/api/supplier/products/'+encodeURIComponent(id),{credentials:'include',cache:'no-store'}),j=await response.json().catch(()=>null)
      if(activeReview.current!==scope)return
      const current=j?.data as OfferProduct|undefined
      if(!response.ok||!j?.success||!current||current.id!==id||!current.isActive||!current.isApproved||!Array.isArray(current.variants))throw Error()
      setOfferProducts(prev=>[current,...prev.filter(p=>p.id!==id)])
      if(offerVariantId&&!current.variants.some(v=>v.id===offerVariantId))setOfferVariantId('')
      setOfferStale(false);setFormError('')
    }catch{if(activeReview.current===scope)setOfferError(t('The selected listing could not be verified. Choose another listing or an inquiry-only quote.'))}
    finally{if(activeReview.current===scope)setOfferLoading(false)}
  }
  const submitQuote = async () => {
    if (!respondRfq || submitting) return
    setFormError('')
    if(basketMode&&(!basketPayload||offerStale)){setFormError(t('Price every exact requested line before sending.'));return}
    if(!basketMode&&offerBlocked){setFormError('Choose an eligible owned listing and its exact available variant, or send an inquiry-only quote.');return}

    const price=newPrice
    if(!basketMode&&(price===null||!!offerProductId&&newGoodsTotal===null)){
      setFormError(t(offerProductId?'Enter an exact positive BDT unit price with no more than two meaningful decimal places.':'Enter a positive price without changing its digits.'))
      return
    }
    let days: number | undefined
    if (deliveryDays.trim()) {
      days = Number(deliveryDays)
      if (!Number.isInteger(days) || days < 0 || days > 365) {
        setFormError('Delivery days must be a whole number between 0 and 365.')
        return
      }
    }
    const note = message.trim()
    if (note.length > 2000) {
      setFormError('Message must be 2000 characters or fewer.')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch(`/api/supplier/rfqs/${respondRfq.id}/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...(basketMode?{lines:basketPayload!.lines}:{pricePerUnit:price,...(offerProductId&&review?{expectedItem:review}:{}),offeredProductId:offerProductId||null,offeredVariantId:offerProductId?(offerVariantId||null):null}),
          ...(respondRfq.myQuote?{expectedRevision:respondRfq.myQuote.revision}:{}),
          ...(days !== undefined ? { deliveryDays: days } : {}),
          ...(note ? { message: note } : {}),
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        // VERBATIM server error — never paraphrased, never invented.
        if(json?.code==='supplier_offer_item_changed')setOfferStale(true)
        const msg = json?.code==='supplier_offer_item_changed'?t('The offered item changed. Review its current SKU, option and pack before sending.'):json?.error || `Quote failed (HTTP ${res.status})`
        setFormError(msg)
        toast.error(msg)
        return
      }
      toast.success(respondRfq.myQuote ? 'Quote updated' : 'Quote submitted')
      setRespondRfq(null)
      // No optimistic writes — the status chip comes from the refetched data.
      void loadRfqs()
      if (expandedIdRef.current === respondRfq.id) void refreshDetail(respondRfq.id)
    } catch {
      const msg = 'Network error while submitting your quote. Check your connection and retry.'
      setFormError(msg)
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const switchTab = (key: string) => {
    setStatusTab(key)
    setPage(1)
    setExpandedId(null)
    expandedIdRef.current = null
    setDetail(null)
    setDetailError(null)
    loadRfqs({ status: key, page: 1 })
  }

  const submitSearch = () => {
    setPage(1)
    setAppliedQ(q.trim())
    setExpandedId(null)
    expandedIdRef.current = null
    setDetail(null)
    setDetailError(null)
    loadRfqs({ q: q.trim(), page: 1 })
  }

  const clearSearch = () => {
    setQ('')
    setAppliedQ('')
    setPage(1)
    setExpandedId(null)
    expandedIdRef.current = null
    setDetail(null)
    setDetailError(null)
    loadRfqs({ q: '', page: 1 })
  }

  const toggleExpand = async (rfq: ApiRfq) => {
    if (expandedIdRef.current === rfq.id) {
      expandedIdRef.current = null
      setExpandedId(null)
      setDetail(null)
      setDetailError(null)
      return
    }
    expandedIdRef.current = rfq.id
    setExpandedId(rfq.id)
    setDetailError(null)
    setDetailLoadingId(rfq.id)
    try {
      const res = await fetch(`/api/supplier/rfqs/${rfq.id}`, { credentials: 'include' })
      const json = await res.json().catch(() => null)
      if (expandedIdRef.current !== rfq.id) return // user collapsed/switched away mid-flight
      if (!res.ok || !json?.success) {
        setDetailError({ id: rfq.id, message: json?.error || `Failed to load details (HTTP ${res.status})` })
        setDetail(null)
      } else {
        setDetail(json.data as ApiRfq)
      }
    } catch {
      setDetailError({ id: rfq.id, message: 'Network error while loading details.' })
      setDetail(null)
    } finally {
      setDetailLoadingId(null)
    }
  }

  const fmtQty = (qty: number | null, unit: string) =>
    typeof qty === 'number' ? `${qty.toLocaleString()} ${unit}` : null

  const totalUnitsFromItems = (items: ApiRfqItem[]): number =>
    items.reduce((sum, it) => sum + (Number.isFinite(it.quantity) ? it.quantity : 0), 0)

  /* ─── Guard states ─────────────────────────────────────────────────── */
  if (needsAuth) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 py-16 text-center space-y-3">
        <LogIn className="h-10 w-10 text-amber-500 mx-auto" />
        <h1 className="text-base font-black">{t("Seller sign-in required")}</h1>
        <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 max-w-sm mx-auto">Sign in with a seller account to see buyers&apos; quote requests and respond with quotes. Admin accounts can review all requests too.</p>
        <Button onClick={() => navigate('login')} className="min-h-11 px-5 rounded-xl text-xs font-bold">{t("Sign In")}</Button>
      </div>
    )
  }

  if (accessDenied) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 py-16 text-center space-y-3">
        <Lock className="h-10 w-10 text-amber-500 mx-auto" />
        <h1 className="text-base font-black">Seller access required</h1>
        <p className="text-xs text-red-600 dark:text-red-400 max-w-md mx-auto break-words">{accessDenied}</p>
        <Button onClick={() => navigate('login')} variant="outline" className="min-h-11 px-5 rounded-xl text-xs font-bold border-slate-200 dark:border-neutral-800 dark:border-neutral-700">{t("Switch Account")}</Button>
      </div>
    )
  }

  return (
    <div className="max-w-[1280px] mx-auto space-y-4 px-4 py-4">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950 border border-rose-100 dark:border-rose-900 flex items-center justify-center">
            <Inbox className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-lg md:text-xl font-black tracking-tight">{t("Quote Requests — RFQ Inbox")}</h1>
            <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t("Review eligible buyer sourcing requests and submit exact offered terms. Linked catalog requests belong to the selected supplier.")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {sellerRoom && connected && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-900 rounded-lg px-2 py-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />{" "}{t("Live")}
            </span>
          )}
          {sellerRoom && denied && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-900 rounded-lg px-2 py-1.5">
              {t("Live updates unavailable")}
            </span>
          )}
          {!isAdmin&&<Button variant="outline" className="min-h-11" onClick={()=>navigate('customer-rfq-inbox',{view:'submitted-quotes'})}>{t("My submitted quotes")}</Button>}
          <Button variant="outline" onClick={() => loadRfqs()} className="min-h-11 px-3 rounded-xl text-xs font-bold gap-1.5 border-slate-200 dark:border-neutral-800 dark:border-neutral-700">
            <RefreshCw className="h-3.5 w-3.5" />{" "}{t("Refresh")}
          </Button>
        </div>
      </div>

      {/* Status tabs (REAL rfqRequests.status values) + title search */}
      {directRfqId?<div className="rounded-xl border bg-card p-3 flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{t(fromArchive?'Quote linked from your archive':'RFQ linked from your notification')}</p>{directQuoteRevision&&<p className="text-xs text-muted-foreground">{t(fromArchive?'Archived quote revision':'Notification quote revision')}: {directQuoteRevision}</p>}{pageParams?.revisionEvent&&['requested','declined','revised'].includes(pageParams.revisionEvent)&&<p className="text-xs">{t('Recorded revision event')}: {t(pageParams.revisionEvent)}</p>}</div><Button variant="outline" className="min-h-11" onClick={()=>navigate('customer-rfq-inbox',fromArchive?{view:'submitted-quotes',archiveQ:pageParams?.archiveQ??'',archiveOutcome:pageParams?.archiveOutcome??'all'}:{})}>{t(fromArchive?'Back to submitted quotes':'View all RFQ opportunities')}</Button></div>:<>
      <p className="text-xs text-muted-foreground">{t("Accepting offers shows live opportunities for you, including sourcing requests with another supplier’s quote. Open and Quoted are stored request statuses.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        {RFQ_STATUS_TABS.filter(tab=>!isAdmin||!['needs-revision','accepting'].includes(tab.key)).map((tab) => (
          <button
            key={tab.key}
            onClick={() => switchTab(tab.key)}
            aria-pressed={statusTab===tab.key}
            className={`min-h-11 px-4 rounded-xl text-xs font-bold transition ${statusTab === tab.key ? 'bg-primary text-white shadow-md' : 'bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 dark:border-neutral-700 text-slate-600 dark:text-neutral-400 dark:text-neutral-300'}`}
          >
            {t(tab.label)}
          </button>
        ))}
        <div className="relative flex-1 min-w-[200px] max-w-sm ml-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitSearch() }}
            placeholder={t("Search by title…")}
            className="h-11 pl-9 pr-8 rounded-xl text-xs"
            aria-label={t("Search quote requests by title")}
          />
          {q && (
            <button
              onClick={clearSearch}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-slate-100 dark:bg-card dark:hover:bg-card"
              aria-label={t("Clear search")}
            >
              <X className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
            </button>
          )}
        </div>
      </div>

      {/* States */}
      </>}
      {loading ? (
        <PageLoader className="min-h-0 py-10" />
      ) : error ? (
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 text-center space-y-3">
          <AlertTriangle className="h-8 w-8 text-red-500 mx-auto" />
          <h2 className="text-sm font-black">{t("Could not load quote requests")}</h2>
          <p className="text-xs text-red-600 dark:text-red-400 break-words">{error}</p>
          <Button onClick={() => loadRfqs()} variant="outline" className="min-h-11 px-5 rounded-xl text-xs font-bold gap-2">
            <RefreshCw className="h-3.5 w-3.5" />{" "}{t("Retry")}
          </Button>
        </div>
      ) : rfqs.length === 0 ? (
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-10 border border-slate-200 dark:border-neutral-800 text-center space-y-2">
          {appliedQ ? (
            <>
              <Search className="h-10 w-10 text-slate-300 mx-auto" />
              <h2 className="text-sm font-black">No requests match &quot;{appliedQ}&quot;</h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 max-w-sm mx-auto">{t("Search matches the request title. Try a different term or clear the search.")}</p>
            </>
          ) : statusTab !== 'all' ? (
            <>
              <Inbox className="h-10 w-10 text-slate-300 mx-auto" />
              <h2 className="text-sm font-black">{statusTab==='accepting'?t('No accepting opportunities right now'):statusTab === 'open' ? 'No open quote requests right now' : `No ${statusTab} requests`}</h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 max-w-sm mx-auto">
                {t(statusTab==='accepting'?'No live opportunities match your seller account right now.':statusTab==='needs-revision'?'There are no outstanding buyer revision requests.':'No requests match this status filter.')}
              </p>
            </>
          ) : (
            <>
              <FileText className="h-10 w-10 text-slate-300 mx-auto" />
              <h2 className="text-sm font-black">{t("No quote requests yet")}</h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 max-w-sm mx-auto">{t("Buyers have not posted any RFQs platform-wide yet. Requests appear here the moment they are submitted via Request a Quote.")}</p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2 max-h-[70vh] overflow-y-auto scrollbar-thin pr-1">
          {rfqs.map((rfq) => {
            const isExpanded = expandedId === rfq.id
            const shown = isExpanded && detail && detail.id === rfq.id ? detail : rfq
            const qtyLabel = fmtQty(shown.quantity, shown.unit)
            const items = Array.isArray(shown.items) ? shown.items : []
            const deadline = shown.deadline ? new Date(shown.deadline) : null
            const overdue = shown.submissionWindow?shown.submissionWindow==='deadline_passed':deadline!=null&&deadline.getTime()<Date.now()&&QUOTABLE_STATUSES.includes(shown.status)
            const myQuote = shown.myQuote ?? null
            const ownSupplier=sellerRoom?.slice('seller:'.length)
            const targetSupplier=shown.requestedSku?.supplierId??items.find(i=>i.requestedSku)?.requestedSku?.supplierId
            const targeted=shown.requestMode==='basket'||!!shown.productId
            const allowedTarget=!targeted||(statusTab==='accepting'&&!directRfqId)||(targetSupplier?ownSupplier===targetSupplier||myQuote?.supplierId===targetSupplier:!!myQuote)
            const canQuote=!isAdmin&&QUOTABLE_STATUSES.includes(shown.status)&&!overdue&&(!shown.submissionWindow||shown.submissionWindow==='open')&&(!myQuote||myQuote.status==='pending')&&allowedTarget
            return (
              <div key={rfq.id} className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 overflow-hidden">
                {/* Row */}
                <div className="p-4 flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[200px]">
                    <div className="flex items-start gap-2">
                      <span className="text-xs font-black leading-snug line-clamp-2 flex-1">{shown.title}</span>
                      <StatusChip status={shown.status} />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1">
                      {shown.buyer?.displayName || 'Buyer name unavailable'}
                      <span className="mx-1.5">·</span>
                      {ageOf(shown.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 min-w-[150px]">
                    <span className="text-[10px] font-bold bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-lg px-2 py-1 text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                      {shown.itemCount}{" "}{t("item")}{shown.itemCount === 1 ? '' : 's'}
                    </span>
                    <span className="text-[10px] font-bold bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-lg px-2 py-1 text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                      {isBasketRequest(shown.requestMode)||items.length>1?items.length+' '+t("requested lines"):qtyLabel || (items.length===1?items[0].quantity+' '+items[0].unit:t("Custom quantity"))}
                    </span>
                    {typeof shown.targetPrice === 'number' && (
                      <span className="text-[10px] font-bold bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-900 rounded-lg px-2 py-1 text-amber-700 dark:text-amber-400">
                        {t("target")}{" "}{formatPrice(shown.targetPrice)}
                      </span>
                    )}
                    {deadline && (
                      <span className={`text-[10px] font-bold border rounded-lg px-2 py-1 inline-flex items-center gap-1 ${overdue ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-900 text-red-600 dark:text-red-400' : 'bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 text-slate-500 dark:text-neutral-400'}`}>
                        <CalendarClock className="h-3 w-3" />
                        {overdue ? 'overdue' : 'due'} {fmtDate(deadline)}
                      </span>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => toggleExpand(rfq)}
                    className="min-h-11 px-4 rounded-xl text-xs font-bold gap-1.5 border-slate-200 dark:border-neutral-800 dark:border-neutral-700"
                    aria-expanded={isExpanded}
                  >
                    {isExpanded ? <><ChevronUp className="h-3.5 w-3.5" />{" "}{t("Hide")}</> : <><ChevronDown className="h-3.5 w-3.5" />{" "}{t("Details")}</>}
                  </Button>
                </div>

                {/* Expanded detail — real GET /api/supplier/rfqs/[id] */}
                {isExpanded && (
                  <div className="border-t border-slate-100 dark:border-neutral-800 bg-slate-50/60 dark:bg-background/40 p-4 space-y-3">
                    {detailLoadingId === rfq.id ? (
                      <div className="space-y-2" role="status" aria-label={t("Loading details")}>
                        <div className="h-4 w-2/3 bg-slate-200 dark:bg-card rounded animate-pulse" />
                        <div className="h-4 w-1/2 bg-slate-200 dark:bg-card rounded animate-pulse" />
                        <div className="h-4 w-1/3 bg-slate-200 dark:bg-card rounded animate-pulse" />
                      </div>
                    ) : detailError && detailError.id === rfq.id ? (
                      <div className="text-xs text-red-600 dark:text-red-400 space-y-2">
                        <p className="break-words">{detailError.message}</p>
                        <Button variant="outline" onClick={() => toggleExpand(rfq)} className="min-h-11 px-4 rounded-xl text-xs font-bold gap-2">
                          <RefreshCw className="h-3.5 w-3.5" />{" "}{t("Retry")}
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                          <span>{t("Buyer:")}{" "}<span className="font-bold text-slate-700 dark:text-neutral-300">{shown.buyer?.displayName || 'Buyer name unavailable'}</span></span>
                          {shown.deliveryCity && <span>{t("Delivery city:")}{" "}<span className="font-bold text-slate-700 dark:text-neutral-300">{shown.deliveryCity}</span></span>}
                          {shown.categorySlug && <span>{t("Category:")}{" "}<span className="font-bold text-slate-700 dark:text-neutral-300">{shown.categorySlug}</span></span>}
                          <span>{t("Quotes so far:")}{" "}<span className="font-bold text-slate-700 dark:text-neutral-300">{shown.quoteCount}</span></span>
                        </div>
                        {shown.submissionWindow==='deadline_passed'&&<p className="text-xs rounded-lg bg-muted p-2 text-muted-foreground">{t('Submission deadline passed. New or revised supplier offers are not available.')}</p>}
                        {shown.description && (
                          <p className="text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500 dark:text-neutral-300 whitespace-pre-line break-words">{shown.description}</p>
                        )}

                        <div>
                          <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 mb-2">
                            <Layers className="h-3 w-3" /> Requested items ({items.length})
                          </p>
                          {items.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("No line items on this request — the buyer described the need in the summary only.")}</p>
                          ) : (
                            <div className="space-y-1.5">
                              {items.map((it) => (
                                <div key={it.id} className="bg-white dark:bg-gray-900 border border-slate-100 dark:border-neutral-800 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2">
                                  {isBasketRequest(shown.requestMode)?<div className="w-full min-w-0"><BasketRequestLineDetails item={it}/></div>:<span className="text-xs font-bold text-slate-800 dark:text-neutral-200 flex-1 min-w-[140px]">{it.productName}</span>}
                                  {!isBasketRequest(shown.requestMode)&&it.specifications && <span className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 flex-1 min-w-[140px] break-words">{it.specifications}</span>}
                                  {!isBasketRequest(shown.requestMode)&&<span className="text-xs font-bold bg-muted rounded-lg px-2 py-1 text-muted-foreground">{it.quantity.toLocaleString()} {it.unit}</span>}
                                  {typeof it.targetPrice === 'number' && (
                                    <span className="text-[10px] font-bold bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-900 rounded-lg px-2 py-1 text-amber-700 dark:text-amber-400">
                                      {t("target")}{" "}{formatPrice(it.targetPrice)}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {!isAdmin&&shown.convertedFulfillment&&<div className="space-y-2">
                          <RfqFulfillmentReference fulfillment={shown.convertedFulfillment}/>
                          {shown.convertedFulfillment.evidence==='verified_shipment'&&<Button variant="outline" className="min-h-11" onClick={()=>navigate('seller-order-detail',{orderId:shown.convertedFulfillment!.orderId!})}>{t('View linked order')}</Button>}
                        </div>}
                        {/* Your quote — real myQuote from the detail API */}
                        {myQuote && (
                          <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-3 space-y-1.5">
                            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                              <Quote className="h-3 w-3" />{" "}{t("Your quote")}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="text-xs text-muted-foreground">{t("Current submitted revision")}: {myQuote.revision}</span>
                              {directQuoteId===myQuote.id&&highlightRevision!==undefined&&highlightRevision!==myQuote.revision&&<p className="text-xs text-muted-foreground">{t('The notification refers to an earlier or different revision. Review recorded history separately.')}</p>}
                              {isBasketRequest(shown.requestMode)?<span className="font-bold">{hasWholeBasket(myQuote,items)?t('Complete quote subtotal')+': '+bdt(myQuote.totalPrice):t('Exact basket terms unavailable')}</span>:<>
                              <span className="font-bold text-slate-800 dark:text-neutral-200">{myQuote.pricePerUnit===null?'—':formatPrice(myQuote.pricePerUnit)} / {shown.unit}</span>
                              <span className="text-slate-400 dark:text-neutral-500 dark:text-neutral-400">·</span>
                              <span className="font-bold text-slate-800 dark:text-neutral-200">{myQuote.offer?<>{t("Goods subtotal (excludes delivery)")}{" "}{formatPrice(myQuote.offer.totalPrice)}</>:t("Inquiry-only price; no orderable total")}</span></>}
                              {myQuote.deliveryDays != null && (
                                <>
                                  <span className="text-slate-400 dark:text-neutral-500 dark:text-neutral-400">·</span>
                                  <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{myQuote.deliveryDays} day{myQuote.deliveryDays === 1 ? '' : 's'}{" "}{t("delivery")}</span>
                                </>
                              )}
                              <span className={`text-[10px] font-bold border rounded-lg px-2 py-0.5 uppercase ${myQuote.status === 'accepted' ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-400 dark:border-emerald-900' : myQuote.status === 'rejected' ? 'bg-red-50 text-red-600 border-red-200 dark:bg-red-950 dark:text-red-400 dark:border-red-900' : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-background dark:text-neutral-400 dark:border-neutral-800'}`}>
                                {t(myQuote.status)}
                              </span>
                            </div>
                            {isBasketRequest(shown.requestMode)&&hasWholeBasket(myQuote,items)&&<BasketOfferDetails lines={myQuote.lines!} items={items} revision={myQuote.revision} total={myQuote.totalPrice}/>}
                            {!isAdmin&&<SubmittedQuoteHistory rfqId={shown.id} quoteId={myQuote.id} highlightRevision={directQuoteId===myQuote.id?highlightRevision:undefined}/>}
                            {!isAdmin&&isBasketRequest(shown.requestMode)&&myQuote.revisionRequest&&<SellerRevisionRequest key={myQuote.id+':'+myQuote.revision} quote={myQuote} rfqId={shown.id} onRefresh={async()=>{await Promise.all([loadRfqs(),refreshDetail(shown.id)])}}/>}
                            {myQuote.message && (
                              <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 break-words">{myQuote.message}</p>
                            )}
                          </div>
                        )}

                        {/* Respond / honest state per status + role */}
                        {canQuote ? (
                          <Button
                            onClick={() => openRespond(shown)}
                            className="min-h-11 px-5 rounded-xl text-xs font-bold gap-2"
                          >
                            <SendHorizonal className="h-3.5 w-3.5" />
                            {t(myQuote && myQuote.status === 'pending' ? 'Update quote' : 'Respond with a quote')}
                          </Button>
                        ) : isAdmin ? (
                          <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 flex items-start gap-1.5">
                            <Quote className="h-3 w-3 mt-0.5 shrink-0" />
                            {t("Admins review quote activity but do not submit quotes — responding is the seller's action.")}
                          </p>
                        ) : myQuote && myQuote.status === 'accepted' ? (
                          <p className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-start gap-1.5">
                            <Quote className="h-3 w-3 mt-0.5 shrink-0" />
                            {t("Your quote was accepted. An award does not itself create a placed or paid order.")}
                          </p>
                        ) : myQuote && myQuote.status === 'rejected' ? (
                          <p className="text-[10px] text-red-500 dark:text-red-400 flex items-start gap-1.5">
                            <Quote className="h-3 w-3 mt-0.5 shrink-0" />
                            {t("This quote is no longer selectable. Review the recorded decision in My submitted quotes.")}
                          </p>
                        ) : (
                          <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 flex items-start gap-1.5">
                            <Quote className="h-3 w-3 mt-0.5 shrink-0" />
                            {t("Quoting is closed for this request (status:")}{" "}{t(shown.status)}).
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{total}{" "}{t("request")}{total === 1 ? '' : 's'}{" "}{t("· page")}{" "}{page}/{totalPages}</span>
              <div className="flex gap-2">
                <Button variant="outline" disabled={page <= 1} onClick={() => { const np = page - 1; setPage(np); loadRfqs({ page: np }) }} className="min-h-11 px-4 rounded-xl text-xs font-bold">{t("Previous")}</Button>
                <Button variant="outline" disabled={page >= totalPages} onClick={() => { const np = page + 1; setPage(np); loadRfqs({ page: np }) }} className="min-h-11 px-4 rounded-xl text-xs font-bold">{t("Next")}</Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Respond dialog — POST /api/supplier/rfqs/[id]/quote (Task 52-a) */}
      <Dialog open={respondRfq !== null} onOpenChange={(open) => { if (!open) closeRespond() }}>
        <DialogContent className="max-w-md rounded-3xl p-6 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-black">
              {t(respondRfq?.myQuote ? 'Update your quote' : 'Respond with a quote')}
            </DialogTitle>
            <DialogDescription className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
              {respondRfq?.title ? `For: ${respondRfq.title}` : ''}
              {respondRfq && typeof respondRfq.quantity === 'number' && ` — ${respondRfq.quantity.toLocaleString()} ${respondRfq.unit}`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5">
            {basketMode&&respondRfq?.myQuote?.revisionRequest?.status==='pending'&&<><RevisionSummary request={respondRfq.myQuote.revisionRequest}/><p className="text-xs text-muted-foreground">{t('Enter your own new unit prices. Buyer targets are proposals only.')}</p></>}
            {basketMode&&respondRfq?<BasketQuoteEditor stale={offerStale} onRefreshed={()=>{setOfferStale(false);setFormError('')}} mode={basketMode} items={respondRfq.items} draft={basketDraft} onDraft={setBasketDraft} disabled={submitting}/>:<>
            <div className="rounded-xl border p-3 space-y-2">
              <Label htmlFor="quote-offer-product" className="text-xs font-bold">{t("Specific marketplace SKU (optional)")}</Label>
              {offerQuantity===null ? <p className="text-xs text-muted-foreground">{t("This request has no one unambiguous quantity and unit. You can send an inquiry-only quote; it cannot be converted to a marketplace order.")}</p> : <>
                {!respondRfq?.productId && <Input value={offerQuery} onChange={e=>setOfferQuery(e.target.value)} placeholder={t("Search your approved listings")} className="h-11 text-xs" aria-label={t("Search your approved listings")} />}
                <select id="quote-offer-product" value={offerProductId} onChange={e=>{setOfferStale(false);setFormError('');setOfferProductId(e.target.value);setOfferVariantId(respondRfq?.requestedVariantId??'')}} disabled={submitting} className="w-full min-h-11 rounded-lg border bg-background p-2 text-xs">
                  <option value="">{t("Inquiry only — no orderable SKU")}</option>
                  {offerProducts.filter(p=>!respondRfq?.productId||p.id===respondRfq.productId).filter(p=>effectiveUnit(p)===respondRfq?.unit || p.id===offerProductId).map(p=><option key={p.id} value={p.id}>{p.name}{p.sku?` · ${p.sku}`:''} · {p.bundleSize&&p.bundleSize>1?`bundle of ${p.bundleSize} ${p.unit}`:p.unit}</option>)}
                </select>
                {offerLoading&&<p className="text-xs text-muted-foreground">{t("Loading your approved listings…")}</p>}
                {offerError&&<p className="text-xs text-destructive" role="alert">{offerError}</p>}
                {!!offerProduct?.variants.length&&<>
                  <Label htmlFor="quote-offer-variant" className="text-xs font-bold">{t("Exact offered variant *")}</Label>
                  <select id="quote-offer-variant" value={offerVariantId} onChange={e=>setOfferVariantId(e.target.value)} className="w-full min-h-11 rounded-lg border bg-background p-2 text-xs" disabled={submitting}>
                    <option value="">{t("Choose the exact SKU")}</option>
                    {offerProduct.variants.filter(v=>!respondRfq?.requestedVariantId||v.id===respondRfq.requestedVariantId).map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue}{v.sku?` · ${v.sku}`:''} ({v.stockQuantity} available)</option>)}
                  </select>
                </>}
                {offerProductId ? <p className="text-xs text-muted-foreground">{t("Offer")}{" "}{offerQuantity} {offerProduct?.bundleSize&&offerProduct.bundleSize>1?`bundles (${offerProduct.bundleSize} ${offerProduct.unit} each)`:respondRfq?.unit}{" "}{t("at your negotiated unit price. The buyer reviews this exact product and variant before accepting. Stock is checked again at order placement.")}</p> : <p className="text-xs text-muted-foreground">{t("An inquiry-only quote can be accepted, but it does not authorize an order for an unspecified SKU.")}</p>}
              </>}
            </div>
            <div className="space-y-1.5">
              {offerStale&&<Button variant="outline" className="min-h-11 w-full" onClick={()=>void reviewCurrentOffer()} disabled={offerLoading||submitting}>{t('Review the current offered item')}</Button>}
              <Label htmlFor="quote-price" className="text-[11px] font-bold">{t('Price per unit')} (BDT / {review?serviceUnitText(review,language==='bn'):respondRfq?.unit||t('Not recorded')}) *</Label>
              <Input
                id="quote-price"
                type="text"
                inputMode="decimal"
                value={pricePerUnit}
                onChange={(e) => setPricePerUnit(e.target.value)}
                placeholder="e.g. 145.50"
                className="h-11 rounded-xl text-xs"
                disabled={submitting}
                aria-required="true"
              />
              {pricePerUnit.trim()&&newPrice===null&&<p role="alert" className="text-xs text-destructive">{t(offerProductId?'Enter an exact positive BDT unit price with no more than two meaningful decimal places.':'Enter a positive price without changing its digits.')}</p>}
              {!!offerProductId&&review&&<p role="status" className="text-sm break-words" data-testid="seller-quote-total">{t('New negotiated goods subtotal')}: <strong>{newGoodsTotal!==null&&!offerBlocked?formatPrice(newGoodsTotal):'—'}</strong> · {t('Excludes freight; this is not an order.')}</p>}
            </div>
            </>}
            <div className="space-y-1.5">
              <Label htmlFor="quote-days" className="text-[11px] font-bold">{t("Delivery days (optional)")}</Label>
              <Input
                id="quote-days"
                type="number"
                inputMode="numeric"
                min="0"
                max="365"
                step="1"
                value={deliveryDays}
                onChange={(e) => setDeliveryDays(e.target.value)}
                placeholder="e.g. 7"
                className="h-11 rounded-xl text-xs"
                disabled={submitting}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quote-message" className="text-[11px] font-bold">{t("Message to the buyer (optional)")}</Label>
              <Textarea
                id="quote-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t("Payment terms, packaging, lead time details…")}
                className="min-h-20 rounded-xl text-xs"
                maxLength={2000}
                disabled={submitting}
              />
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 text-right">{message.length}/2000</p>
            </div>

            {respondRfq?.myQuote && (
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                {t("Current quote:")}{" "}{basketMode?t('Complete quote subtotal')+': '+bdt(respondRfq.myQuote.totalPrice):<>{respondRfq.myQuote.pricePerUnit===null?'—':formatPrice(respondRfq.myQuote.pricePerUnit)} / {respondRfq.unit}{" "}{respondRfq.myQuote.offer?<>{t("· total")}{" "}{formatPrice(respondRfq.myQuote.offer.totalPrice)}</>:t("Inquiry-only price; no orderable total")}</>}{t(". Submitting replaces it.")}
              </p>
            )}

            {formError && (
              <p className="text-xs text-red-600 dark:text-red-400 break-words" role="alert">{formError}</p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closeRespond} disabled={submitting} className="min-h-11 px-5 rounded-xl text-xs font-bold border-slate-200 dark:border-neutral-800 dark:border-neutral-700">
              {t("Cancel")}
            </Button>
            <Button onClick={() => void submitQuote()} disabled={submitting || (basketMode?!basketPayload||offerStale:offerBlocked||newPrice===null||!!offerProductId&&newGoodsTotal===null)} className="min-h-11 px-5 rounded-xl text-xs font-bold gap-1.5">
              {submitting ? t('Submitting…') : <><SendHorizonal className="h-3.5 w-3.5" /> {t(respondRfq?.myQuote ? 'Update quote' : 'Send quote')}</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default CustomerRfqInboxPage
