'use client'

import { useWebLocale } from '@/lib/web-locale'
import { platformDiscountsAvailable, COUPON_REASON } from '@/lib/merchandising-availability'
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
import { formatSettlementBdt as formatPrice } from '@/lib/settlement-display'
import {reviewedCartAmounts} from '@/lib/ordinary-settlement'
import { shipmentWeightKg, exactShippingGoodsSubtotal } from '@/lib/shipping'
import { isExactExpectedShippingPrice, isCurrentShippingQuote } from '@/lib/shipping-quote-precondition'
import { isReviewedOrdinaryUnitPrice } from '@/lib/ordinary-price-precondition'
import { isRecordedReviewedVariantIdentity } from '@/lib/variant-identity-precondition'
import { isUsableReviewedPurchaseBasis, reviewedPurchaseUnitLabel } from '@/lib/purchase-basis-precondition'
import { useCartStore, type CartItemData } from '@/store/cart-store'
import { useAuthStore } from '@/store/auth-store'
import {
  ArrowLeft, MapPin, CreditCard, Check, CheckCircle2, Package,
  Lock, AlertCircle, Loader2, Plus, Wallet, Truck, LogIn,
  Landmark, Smartphone, Banknote, ShieldAlert
} from 'lucide-react'

/**
 * REAL checkout — no fake success, no hardcoded products/addresses/fees.
 * - Cart items come from the real cart store (synced with the backend).
 * - Shipping address comes from the real /api/addresses endpoint.
 * - Order creation goes through POST /api/orders, which re-prices every item
 *   server-side from the database (client totals are display-only).
 * - Task 95: shipping is QUOTED live per supplier shipment through the real
 *   /api/shipping/quote rail (district + shipment weight + goods subtotal);
 *   the buyer picks a method per supplier or honestly ships un-quoted
 *   (settles with the supplier). The server re-quotes at order time — the
 *   client never sends a price.
 * - Backend errors are surfaced verbatim — never hidden, never faked.
 */

interface AddressData {
  id: string
  label: string
  companyName?: string | null
  contactName?: string | null
  contactPhone?: string | null
  addressLine1: string
  addressLine2?: string | null
  city: string
  district: string
  postalCode: string
  country: string
  isDefault: boolean
  is_default?: boolean
  address_line1?: string
}

/** One option from the real quote rail (GET /api/shipping/quote). */
interface ShippingOption {
  methodId: string
  methodName: string
  estimatedDays: string | null
  basePrice: number
  price: number
  freeShipping: boolean
  freeAbove: number | null
}

interface QuoteState {
  loading: boolean
  options: ShippingOption[]
  error: string
}

/** One supplier shipment — the unit the quote rail is asked about. */
interface SupplierGroup {
  supplierId: string
  supplierName: string
  items: CartItemData[]
  subtotal: number
  /** null = any line lacks a filed weight — honestly unquotable. */
  weightKg: number | null
}

export function CheckoutPage({ pageParams: _pageParams }: { pageParams?: Record<string, string> }) {
  const { language, t } = useWebLocale()
  const { navigate, goBack, pageParams: storeParams } = useNavigationStore()
  const params = _pageParams || storeParams || {}
  const { items: allItems, syncing, isSynced, syncError } = useCartStore()
  const ids = useMemo(() => (params.cartItems || '').split(',').filter(Boolean), [params.cartItems])
  const items = useMemo(() => allItems.filter(item => ids.includes(item.id)), [allItems, ids])
  const selectionValid = ids.length > 0 && items.length === ids.length
  const unavailableReviewedBasis = items.some(i=>!isUsableReviewedPurchaseBasis({unit:i.unit,bundleSize:i.bundleSize}))
  const unavailableReviewedVariant = items.some(i=>i.variantId&&!isRecordedReviewedVariantIdentity({variantName:i.variantName,variantValue:i.variantValue,sku:i.variantSku}))
  const attempt = params.attempt || ''
  const submittingRef = useRef(false)
  const [separateShippingAccepted, setSeparateShippingAccepted] = useState(false)
  const [basisReviewRequired,setBasisReviewRequired]=useState(false)
  const [basisReviewAccepted,setBasisReviewAccepted]=useState(false)
  const [variantReviewRequired,setVariantReviewRequired]=useState(false)
  const [variantReviewAccepted,setVariantReviewAccepted]=useState(false)
  const [pendingIntent, setPendingIntent] = useState<{ key: string; body: string } | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [orderPlaced, setOrderPlaced] = useState(false)
  const [placedOrder, setPlacedOrder] = useState<{ orderNumber: string; paymentStatus: string; paymentMethod?: string } | null>(null)
  const [placedCoupon, setPlacedCoupon] = useState<{ code: string; discount: number } | null>(null)
  // Task 100: the platform campaign the server applied (automatic, before the coupon).
  const [placedPoolSavings,setPlacedPoolSavings]=useState<number|null>(null)
  const [placedPromotion, setPlacedPromotion] = useState<{ name: string; discount: number } | null>(null)
  const [placedReceipt, setPlacedReceipt] = useState<{ totalAmount: number; shippingFee: number } | null>(null)
  const [error, setError] = useState<string>('')
  const [needsAuth, setNeedsAuth] = useState(false)

  const [addresses, setAddresses] = useState<AddressData[]>([])
  const [addressesLoading, setAddressesLoading] = useState(true)
  const [addressesError, setAddressesError] = useState('')
  const [selectedAddressId, setSelectedAddressId] = useState<string>('')

  // Task 70: WALLET-PAY — the buyer's REAL balance, fetched from the wallet
  // API. A funded wallet can pay the order at checkout (order lands PAID in
  // the same transaction that debits the balance); an unfunded one shows the
  // honest state instead of a dead toggle.
  const [walletBalance, setWalletBalance] = useState<number | null>(null)
  // t194: EXPLICIT payment intent — replaces the old boolean wallet toggle.
  // No default: the buyer must actively pick wallet / bank / mobile / COD,
  // so a zero-decision unpaid order can never be placed.
  const [paymentMethod, setPaymentMethod] = useState<'' | 'wallet' | 'bank_transfer' | 'mobile_banking' | 'cod'>('')
  const payWithWallet = paymentMethod === 'wallet'

  // t196 ZERO-PAYMENT GATE (UI half): Cash on Delivery ships goods before any
  // money arrives, so it is locked until the account is verified (email or
  // phone). The server enforces the identical rule (403) — this only keeps
  // the UI honest instead of letting the buyer hit a wall after submitting.
  const { user } = useAuthStore()
  const pendingStorageKey = user?.id && attempt ? 'zylod-checkout-pending:' + user.id + ':' + attempt : ''
  useEffect(() => {
    if (!user?.id) return
    void useCartStore.getState().syncWithApi(user.id)
    if (pendingStorageKey) {
      try { setPendingIntent(JSON.parse(sessionStorage.getItem(pendingStorageKey) || 'null')) }
      catch { setPendingIntent(null) }
    }
  }, [user?.id, pendingStorageKey])
  useEffect(() => {
    setSeparateShippingAccepted(false)
  }, [ids, selectedAddressId])
  const forgetIntent = () => {
    if (pendingStorageKey) try { sessionStorage.removeItem(pendingStorageKey) } catch {}
    setPendingIntent(null)
  }
  const codLocked = user?.userType === 'buyer' && !user.isEmailVerified && !user.isPhoneVerified

  // Task 74: coupon application — the API honors couponCode and now refuses
  // invalid ones with the real reason; this input is the half that was
  // missing on the buyer side.
  // Task 131: Apply now validates against the LIVE endpoint
  // (/api/coupons/validate — formula mirrors the order write, fixed +
  // percentage), previews the REAL ৳ and re-validates when the cart changes.
  const [couponInput, setCouponInput] = useState('')
  const [couponApplied, setCouponApplied] = useState<{ code: string; discount: number; discountType: string } | null>(null)
  const [couponError, setCouponError] = useState('')
  const [couponChecking, setCouponChecking] = useState(false)

  // Task 95: live shipping quotes per supplier shipment + the buyer's picks.
  const [quotes, setQuotes] = useState<Record<string, QuoteState>>({})
  const [shippingChoices, setShippingChoices] = useState<Record<string, string>>({})
  const [quoteTick, setQuoteTick] = useState(0)

  const selectedAddress = addresses.find((a) => a.id === selectedAddressId) || null

  const loadAddresses = useCallback(async (signal:AbortSignal) => {
    setAddressesLoading(true)
    setAddressesError('')
    setAddresses([])
    setSelectedAddressId('')
    try {
      const res = await fetch('/api/addresses', { credentials: 'include', signal, cache: 'no-store' })
      if (signal.aborted) return
      if (res.status === 401) {
        setNeedsAuth(true)
        setAddressesError('You must be signed in as a buyer before checking out.')
        setAddresses([])
        return
      }
      const data = await res.json().catch(() => null)
      if (signal.aborted) return
      if (!res.ok || !data?.success) {
        setAddressesError(data?.error || `Could not load addresses (HTTP ${res.status})`)
        setAddresses([])
        return
      }
      const list: AddressData[] = Array.isArray(data.data) ? data.data : []
      setNeedsAuth(false)
      setAddresses(list)
      const requested = params.shippingAddressId
      const def = requested ? list.find(a => a.id === requested) : list.find(a => a.isDefault || a.is_default) || list[0]
      setSelectedAddressId(def?.id || '')
      if (!def) setAddressesError(requested ? 'The selected address is unavailable. Edit to choose a current address before checking out.' : 'No shipping address on file. Add a real delivery address to continue.')
    } catch {
      if (!signal.aborted) setAddressesError('Network error while loading your addresses. Check your connection and retry.')
    } finally {
      if (!signal.aborted) setAddressesLoading(false)
    }
  }, [params.shippingAddressId])

  useEffect(() => {
    const controller = new AbortController()
    void loadAddresses(controller.signal)
    return () => controller.abort()
  }, [loadAddresses])

  // Task 70: courtesy fetch — a failing wallet read NEVER blocks checkout
  // (the toggle simply stays hidden and the manual payment leg applies).
  useEffect(() => {
    let cancelled = false
    const loadWallet = async () => {
      try {
        const res = await fetch('/api/wallet/balance', { credentials: 'include' })
        if (!res.ok || cancelled) return
        const data = await res.json().catch(() => null)
        if (!cancelled && data?.success && typeof data.data?.availableBalance === 'number') {
          setWalletBalance(data.data.availableBalance)
        }
      } catch {
        /* courtesy rail — silent, honest fallback is the manual leg */
      }
    }
    void loadWallet()
    return () => { cancelled = true }
  }, [])

  const subtotal = useMemo(() => reviewedCartAmounts(items)?.raw ?? items.reduce((sum, i) => sum + (i.totalPrice || i.unitPrice * i.quantity), 0), [items])

  // Task 95: group the cart into supplier shipments and weigh each one
  // (Σ quantity × weightKg; any unweighed line makes the group honestly
  // unquotable — never priced as 0 kg).
  const supplierGroups = useMemo<SupplierGroup[]>(() => {
    const map = new Map<string, SupplierGroup>()
    for (const item of items) {
      const g = map.get(item.supplierId) ?? {
        supplierId: item.supplierId,
        supplierName: item.supplierName || 'Supplier',
        items: [],
        subtotal: 0,
        weightKg: null,
      }
      g.items.push(item)
      g.subtotal += item.totalPrice || item.unitPrice * item.quantity
      map.set(item.supplierId, g)
    }
    const groups = Array.from(map.values())
    for (const g of groups) {
      g.subtotal=reviewedCartAmounts(g.items)?.raw??g.subtotal
      g.weightKg = g.items.every(i=>isUsableReviewedPurchaseBasis({unit:i.unit,bundleSize:i.bundleSize})&&(!i.variantId||isRecordedReviewedVariantIdentity({variantName:i.variantName,variantValue:i.variantValue,sku:i.variantSku}))) ? shipmentWeightKg(g.items) : null
    }
    return groups
  }, [items])

  // Task 95: quote each shipment through the REAL public rail whenever the
  // delivery district or the shipment contents change. Choices that the
  // fresh quote no longer offers are pruned (never silently kept).
  useEffect(() => {
    // An edited address must not retain a previous lane's configured rate
    // or the buyer's selection. Require review of the current quote.
    setShippingChoices({})
    setSeparateShippingAccepted(false)
    if (!selectedAddress || supplierGroups.length === 0) { setQuotes({}); return }
    let cancelled = false
    const district = selectedAddress.district
    setQuotes(
      Object.fromEntries(
        supplierGroups.map((g) => [g.supplierId, { loading: true, options: [], error: '' }])
      )
    )
    const run = async () => {
      const results: Record<string, QuoteState> = {}
      await Promise.all(
        supplierGroups.map(async (g) => {
          if (g.weightKg === null) {
            results[g.supplierId] = { loading: false, options: [], error: '' }
            return
          }
          try {
            const res = await fetch(
              `/api/shipping/quote?district=${encodeURIComponent(district)}&weightKg=${encodeURIComponent(String(g.weightKg))}&subtotal=${encodeURIComponent(String(exactShippingGoodsSubtotal(g.items) ?? g.subtotal))}`,
              { credentials: 'include',cache:'no-store' }
            )
            const data = await res.json().catch(() => null)
            if (cancelled) return
            if (!res.ok || !data?.success) {
              results[g.supplierId] = {
                loading: false,
                options: [],
                error: data?.error || `Could not quote shipping (HTTP ${res.status})`,
              }
              return
            }
            results[g.supplierId] = { loading: false, options: data.data ?? [], error: '' }
          } catch {
            if (!cancelled) {
              results[g.supplierId] = { loading: false, options: [], error: 'Network error while quoting shipping.' }
            }
          }
        })
      )
      if (cancelled) return
      setQuotes(results)
      // Prune choices the fresh book no longer offers.
      setShippingChoices((prev) => {
        const next: Record<string, string> = {}
        for (const [sid, mid] of Object.entries(prev)) {
          if (results[sid]?.options.some((o) => o.methodId === mid)) next[sid] = mid
        }
        return next
      })
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [selectedAddress, supplierGroups, quoteTick])

  // Task 95: the display-only shipping fee (the server re-quotes at order time).
  const shippingFee = useMemo(
    () =>
      supplierGroups.reduce((sum, g) => {
        const methodId = shippingChoices[g.supplierId]
        if (!methodId) return sum
        const opt = quotes[g.supplierId]?.options.find((o) => o.methodId === methodId)
        return sum + (opt ? opt.price : 0)
      }, 0),
    [supplierGroups, quotes, shippingChoices]
  )
  const hasShippingChoice = supplierGroups.some((g) => !!shippingChoices[g.supplierId])
  const hasOpenShipping = supplierGroups.some(g => !shippingChoices[g.supplierId])
  const waitingForQuotes = supplierGroups.some(g => g.weightKg != null &&
    (!quotes[g.supplierId] || quotes[g.supplierId].loading))
  const orderTotal = subtotal + shippingFee
  // Task 131: the ONE payable number every money label on this page quotes —
  // goods + shipping − the validated coupon discount (server re-confirms at
  // the write; Task 74 remains the source of truth).
  const chosenFees=supplierGroups.flatMap(g=>{const price=quotes[g.supplierId]?.options.find(o=>o.methodId===shippingChoices[g.supplierId])?.price;return price===undefined?[]:[price]})
  const payableTotal = reviewedCartAmounts(items,chosenFees,[couponApplied?.discount??0])?.payable ?? Math.max(0,orderTotal-(couponApplied?.discount??0))

  const walletCanCover = walletBalance !== null && walletBalance >= payableTotal

  // Tracks the goods subtotal the current coupon was validated against.
  const couponSubtotalRef = useRef(subtotal)

  const applyCoupon = async (codeArg?: string) => {
    if (!platformDiscountsAvailable()) { setCouponApplied(null);setCouponError(COUPON_REASON);return }
    const code = (codeArg ?? couponInput).trim().toUpperCase()
    if (!code) {
      setCouponError('Enter a coupon code first.')
      return
    }
    // Task 131: LIVE validation — the route mirrors the order write's rules
    // (existence, window, minimum, usage limit) AND its exact discount
    // formula. The preview is honest; the server still re-confirms at the
    // write (Task 74) — the receipt stays the source of truth.
    setCouponChecking(true)
    setCouponError('')
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ code, orderAmount: subtotal }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.valid) {
        setCouponApplied(null)
        setCouponError(data?.error || `Coupon could not be validated (HTTP ${res.status}).`)
        return
      }
      setCouponApplied({
        code: data.data.code,
        discount: typeof data.data.discountAmount === 'number' ? data.data.discountAmount : 0,
        discountType: data.data.discountType || 'percentage',
      })
      couponSubtotalRef.current = subtotal
    } catch {
      setCouponError('Network error while validating the coupon. Check your connection and retry.')
    } finally {
      setCouponChecking(false)
    }
  }

  // Task 131: the cart is alive — qty changes, shipping choices, promotions —
  // so a validated coupon is re-checked whenever the goods subtotal moves.
  // A stale preview would be a fake number; a now-invalid coupon clears
  // itself with the endpoint's real reason.
  useEffect(() => {
    if (!couponApplied) return
    if (couponSubtotalRef.current === subtotal) return
    couponSubtotalRef.current = subtotal
    void applyCoupon(couponApplied.code)
  }, [subtotal, couponApplied?.code])

  const handlePlaceOrder = async () => {
    setError('')
    if (submittingRef.current) return
    if (!pendingIntent && (!selectionValid || !isSynced || syncing || !attempt)) {
      setError('Your selected cart lines need to be reviewed again.')
      return
    }
    if (!pendingIntent && !selectedAddress) {
      setError('Select a real shipping address before placing the order.')
      return
    }
    // t194: a payment method is MANDATORY — the zero-decision unpaid order
    // path is closed at the UI exactly as it is at the API.
    if (!pendingIntent && !paymentMethod) {
      setError('Select a payment method — wallet, bank transfer, mobile banking or cash on delivery.')
      return
    }
    // t196: COD is verification-gated — the UI mirrors the server's 403.
    if (!pendingIntent && paymentMethod === 'cod' && codLocked) {
      setError('Cash on Delivery requires a verified account — verify your email or phone in your profile first.')
      return
    }
    if (!pendingIntent && (waitingForQuotes || (hasOpenShipping && !separateShippingAccepted))) {
      setError('Review shipping and explicitly accept any shipping that is to be arranged separately.')
      return
    }
    if (!pendingIntent && items.some(item => item.pricingIssue)) {
      setError('One or more selected products are unavailable. Return to the cart.')
      return
    }
    if(!pendingIntent&&items.some(item=>!isReviewedOrdinaryUnitPrice(item.unitPrice))){
      setError('A current ordinary product price is unavailable. Refresh the selected cart before placing an order.');return
    }
    if(!pendingIntent&&unavailableReviewedBasis){
      setError('The recorded purchasing unit or pack is unavailable. Ask the supplier to correct the listing before ordering.');return
    }
    if(!pendingIntent&&basisReviewRequired&&!basisReviewAccepted){
      setError('Review and acknowledge the changed purchase basis and requested quantity.');return
    }
    if(!pendingIntent&&unavailableReviewedVariant){
      setError('The exact selected option identity is unavailable. Refresh the selected cart lines.');return
    }
    if(!pendingIntent&&variantReviewRequired&&!variantReviewAccepted){
      setError('Review and acknowledge the updated selected product option.');return
    }
    const reviewedChoices = Object.entries(shippingChoices)
      .filter(([sid])=>supplierGroups.some(g=>g.supplierId===sid))
      .map(([supplierId,methodId])=>({
        supplierId,methodId,expectedPrice:quotes[supplierId]?.options.find(o=>o.methodId===methodId)?.price
      }))
    if(!pendingIntent&&reviewedChoices.some(c=>!isExactExpectedShippingPrice(c.expectedPrice))){
      setShippingChoices({});setSeparateShippingAccepted(false);setQuoteTick(t=>t+1)
      setError('Review and select a current shipping quote before placing this order.');return
    }
    const intent = pendingIntent ?? {
      key: crypto.randomUUID(),
      body: JSON.stringify({
        shippingAddressId: selectedAddress?.id,
        paymentMethod,
        couponCode: couponApplied?.code,
        shippingChoices: reviewedChoices,
        acceptSeparateShipping: separateShippingAccepted,
        cartItemIds: items.map(i => i.id),
        items: items.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity,expectedUnitPrice:i.unitPrice,expectedPurchaseBasis:{unit:i.unit,bundleSize:i.bundleSize},...(i.variantId?{expectedVariantIdentity:{variantName:i.variantName,variantValue:i.variantValue,sku:i.variantSku}}:{}) })),
      })
    }
    // Retain the exact request across a network error/reload. A retry never
    // submits a changed basket, which could otherwise create two orders.
    setPendingIntent(intent)
    if (pendingStorageKey) try { sessionStorage.setItem(pendingStorageKey, JSON.stringify(intent)) } catch {}
    submittingRef.current = true
    setSubmitting(true)
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': intent.key },
        credentials: 'include',
        body: intent.body,
      })
      const data = await res.json().catch(() => null)

      // Definitive domain rejection permits a new order attempt. Network
      // failures/5xx/429 may have an ambiguous outcome; retain exact intent.
      if (res.status >= 400 && res.status < 500 && ![401, 429].includes(res.status)) forgetIntent()
      if (res.status === 401) {
        setNeedsAuth(true)
        setError(data?.error || 'Your session has expired. Sign in again to place this order.')
        return
      }
      if (res.status === 402) {
        // The server re-checked the REAL balance at write time — trust it.
        setPaymentMethod('')
        setError(data?.error || 'Insufficient wallet balance.')
        return
      }
      if(res.status===409&&(data?.code==='PRODUCT_PRICE_CHANGED'||data?.code==='PURCHASE_BASIS_CHANGED'||data?.code==='VARIANT_IDENTITY_CHANGED')){
        if(data.code==='PURCHASE_BASIS_CHANGED'){setBasisReviewRequired(true);setBasisReviewAccepted(false)}
        if(data.code==='VARIANT_IDENTITY_CHANGED'){setVariantReviewRequired(true);setVariantReviewAccepted(false)}
        setShippingChoices({});setSeparateShippingAccepted(false)
        if(user?.id)await useCartStore.getState().syncWithApi(user.id)
        setQuoteTick(t=>t+1)
        setError(data?.error||'The product price changed. Review the current goods price and delivery options.');return
      }
      if (res.status===409 && data?.code==='SHIPPING_QUOTE_CHANGED') {
        const sid=data.supplierId,mid=data.methodId,current=data.currentQuote
        setSeparateShippingAccepted(false)
        if(typeof sid==='string'&&typeof mid==='string'&&supplierGroups.some(g=>g.supplierId===sid)&&isCurrentShippingQuote(current,mid)){
          // Use the actual authenticated re-quote, especially when an
          // existing historical entitlement changes the ordinary estimate.
          // Update the visible offer, never the buyer's selected method.
          setShippingChoices(prev=>{const next={...prev};delete next[sid];return next})
          setQuotes(prev=>{
            const old=prev[sid]?.options??[]
            return {...prev,[sid]:{loading:false,error:'',options:[...old.filter(o=>o.methodId!==mid),current]}}
          })
        }else{setShippingChoices({});setQuoteTick(t=>t+1)}
        setError(data?.error||'Shipping quote changed. Review and select the current delivery option.');return
      }
      if (res.status === 409 && /coupon/i.test(data?.error ?? '')) {
        // The coupon could not be honored — the error names the real reason.
        setCouponApplied(null)
        setCouponError(data?.error || 'Coupon could not be applied.')
        return
      }
      if (res.status === 409 && /promotion/i.test(data?.error ?? '')) {
        // Task 100: the campaign hit its usage limit between pricing and the
        // write — the order was refused, never repriced behind the buyer's
        // back. Re-placing prices without the promotion.
        setError(data?.error || 'A promotion just reached its limit — place the order again to price it without it.')
        return
      }
      if ((res.status === 409 || res.status === 400) && /shipping|method/i.test(data?.error ?? '')) {
        // Task 95: the quoted book changed under the buyer (rate edited,
        // method deactivated…). Re-quote live and surface the real reason.
        setQuoteTick((t) => t + 1)
        setError(data?.error || 'Shipping options changed — pick a method again.')
        return
      }
      if (!res.ok || !data?.success) {
        // Surface the REAL backend error (stock, MOQ, address, product availability…)
        setError(data?.error || `Order failed (HTTP ${res.status}). Please try again.`)
        return
      }

      // Real order created server-side — wallet-paid orders land PAID.
      forgetIntent()
      if (user?.id) await useCartStore.getState().syncWithApi(user.id)
      setPlacedOrder({
        orderNumber: data.data.orderNumber,
        paymentStatus: data.data.paymentStatus,
        paymentMethod: data.data.paymentMethod ?? paymentMethod,
      })
      setPlacedCoupon(data.data.couponApplied ?? null)
      setPlacedPromotion(data.data.promotionApplied ?? null)
      setPlacedPoolSavings(typeof data.data.groupPoolDiscount?.amount==='number'?data.data.groupPoolDiscount.amount:null)
      setPlacedReceipt({
        totalAmount: typeof data.data.totalAmount === 'number' ? data.data.totalAmount : 0,
        shippingFee: typeof data.data.shippingFee === 'number' ? data.data.shippingFee : 0,
      })
      setOrderPlaced(true)
    } catch {
      setError('No order confirmation was received. Retry the same checkout attempt to avoid duplicate orders.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // ─── Success screen (real order number, honest unpaid status) ───
  if (orderPlaced && placedOrder) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900 flex flex-col items-center justify-center p-6 md:p-10 text-center text-slate-900 dark:text-neutral-100">
        <div className="w-16 h-16 md:w-20 md:h-20 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mb-4">
          <CheckCircle2 className="h-10 w-10 md:h-12 w-12" />
        </div>
        <h1 className="text-xl md:text-2xl font-black text-slate-900 dark:text-neutral-100">{t("Order")}{" "}{placedOrder.orderNumber}{" "}{t("Created")}</h1>
        <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs leading-relaxed">
          {placedPromotion && (
            <span className="block text-emerald-600 font-bold mb-1">
              Promotion “{placedPromotion.name}” saved you {formatPrice(placedPromotion.discount)}.
            </span>
          )}
          {placedPoolSavings!=null&&placedPoolSavings>0&&<span className="block text-emerald-600 font-bold mb-1">Historical group price savings: {formatPrice(placedPoolSavings)}.</span>}
          {placedCoupon && (
            <span className="block text-emerald-600 font-bold mb-1">
              {t("Coupon")}{" "}{placedCoupon.code} saved you {formatPrice(placedCoupon.discount)}.
            </span>
          )}
          {placedReceipt && placedReceipt.shippingFee > 0 && (
            <span className="block text-slate-600 dark:text-neutral-400 dark:text-neutral-500 font-bold mb-1">
              {t("Goods")}{" "}{formatPrice(placedReceipt.totalAmount - placedReceipt.shippingFee)}{" "}{t("+ Shipping")}{" "}{formatPrice(placedReceipt.shippingFee)} = {formatPrice(placedReceipt.totalAmount)}
            </span>
          )}
          {placedOrder.paymentStatus === 'paid' ? (
            <>
              {t("Status:")}{" "}<span className="font-bold text-emerald-600 uppercase">{t("PAID")}</span> — settled from your wallet
              balance. The supplier can confirm and start packing right away.
            </>
          ) : placedOrder.paymentMethod === 'cod' ? (
            <>
              {t("Status:")}{" "}<span className="font-bold text-amber-600 uppercase">{t("Cash on Delivery")}</span>.
              The supplier collects the cash when the goods arrive.
            </>
          ) : (
            <>
              {t("Status:")}{" "}<span className="font-bold text-amber-600 uppercase">{placedOrder.paymentStatus}</span>.
              The order is NOT confirmed until payment is verified — submit your payment reference from My Orders.
            </>
          )}
        </p>
        <div className="mt-6 space-y-2 w-full max-w-xs">
          <Button
            onClick={() => navigate('orders')}
            className="w-full bg-primary hover:bg-primary/90 text-white font-bold text-xs h-12 rounded-2xl shadow-md"
          >
            {t("View My Orders")}
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate('home')}
            className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-11 rounded-2xl"
          >
            {t("Continue Shopping")}
          </Button>
        </div>
      </div>
    )
  }

  // ─── t191 GUEST WALL — before the empty-cart state ───
  // A logged-out visitor can never load a cart: /api/cart 401s, items stays
  // empty, and the empty-cart branch below would lie to them ("Your cart is
  // empty — browse products") when the truth is "you need an account to check
  // out at all". The addresses-401 already set needsAuth — surface it FIRST.
  if (needsAuth) {
    return (
      <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100">
        <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
          <div className="flex items-center justify-between">
            <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title={t("Back")}>
              <ArrowLeft className="h-5 w-5" />
            </button>
            <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
            <div className="w-5" />
          </div>
        </header>
        <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-card flex items-center justify-center mb-4">
            <LogIn className="h-8 w-8 text-slate-600 dark:text-neutral-300" />
          </div>
          <h1 className="text-lg font-black text-slate-900 dark:text-neutral-100">{t("Sign in required")}</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs">
            {t("You need a buyer account to check out — your cart, addresses and payment methods live in your account.")}
          </p>
          <Button
            onClick={() => navigate('login')}
            className="mt-5 bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 rounded-2xl"
          >
            {t("Sign In")}
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate('home')}
            className="mt-2 bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-10 rounded-2xl"
          >
            {t("Browse Products")}
          </Button>
        </div>
      </div>
    )
  }

  if (pendingIntent) {
    return <main className="max-w-lg mx-auto p-6 space-y-4 text-center" aria-live="polite">
      <h1 className="text-xl font-bold">{t("Confirm your last checkout attempt")}</h1>
      <p>{t("The exact order request is saved in this browser. Retry it to recover the original receipt or finish that same order, without placing it twice.")}</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button disabled={submitting} onClick={handlePlaceOrder}>{submitting ? 'Checking order…' : 'Retry same order'}</Button>
      <Button variant="outline" onClick={() => navigate('orders')}>{t("View my orders")}</Button>
    </main>
  }
  if (!isSynced || syncing) {
    return <main className="max-w-lg mx-auto p-6 text-center space-y-4"><p>{syncError || 'Checking your selected cart lines…'}</p>
      <Button disabled={syncing} onClick={() => user?.id && void useCartStore.getState().syncWithApi(user.id)}>{t("Refresh selection")}</Button>
      <Button variant="outline" onClick={() => navigate('cart')}>{t("Back to cart")}</Button></main>
  }
  if (!selectionValid || !attempt) {
    return <main className="max-w-lg mx-auto p-6 text-center space-y-4"><h1 className="text-xl font-bold">{t("Choose the items to order")}</h1><p>{t("Your selection is missing or changed. Review the latest cart before checking out.")}</p><Button onClick={() => navigate('cart')}>{t("Back to cart")}</Button></main>
  }

  // ─── Empty cart — honest state, no fake product ───
  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100">
        <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
          <div className="flex items-center justify-between">
            <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title={t("Back")}>
              <ArrowLeft className="h-5 w-5" />
            </button>
            <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
            <div className="w-5" />
          </div>
        </header>
        <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-card flex items-center justify-center mb-4">
            <Package className="h-8 w-8 text-slate-600 dark:text-neutral-300" />
          </div>
          <h1 className="text-lg font-black text-slate-900 dark:text-neutral-100">{t("Your cart is empty")}</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs">
            {t("Nothing to check out. Browse the catalog and add products first.")}
          </p>
          <Button
            onClick={() => navigate('home')}
            className="mt-5 bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 rounded-2xl"
          >
            {t("Browse Products")}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background pb-28 md:pb-10 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
        <div className="flex items-center justify-between">
          <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title={t("Back")}>
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
          <div className="w-5" />
        </div>
      </header>

      <main className="px-4 py-4 md:px-6 md:py-6 space-y-4 max-w-lg mx-auto lg:max-w-5xl lg:grid lg:grid-cols-3 lg:gap-6 lg:space-y-0 lg:items-start">
        <div className="space-y-4 lg:col-span-2">
        {/* Page Title */}
        <h1 className="text-xl md:text-2xl font-black text-slate-900 dark:text-neutral-100 tracking-tight">
          {t("Review Order (")}{items.length}{" "}{t("item")}{language === 'en' && items.length > 1 ? 's' : ''})
        </h1>
        <p className="text-xs text-muted-foreground">{t("Settlement amounts are in BDT (Bangladeshi taka).")}</p>

        {/* Error banner — real backend errors shown verbatim */}
        {(error || needsAuth) && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3" role="alert">
            <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-red-700">{error || 'Sign in required.'}</p>
              {needsAuth && (
                <Button
                  onClick={() => navigate('login')}
                  className="mt-2 h-9 px-4 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl"
                >
                  {t("Sign In")}
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Card 1: Shipping Address (real, from /api/addresses) */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Shipping Address")}</h2>
            </div>
            <button
              onClick={() => navigate('shipping-address', {...params,...(selectedAddressId ? {shippingAddressId:selectedAddressId} : {})})}
              className="text-xs font-bold text-primary hover:underline"
            >
              {t("Edit")}
            </button>
          </div>

          <div className="text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500 space-y-0.5 pt-1 pl-6">
            {addressesLoading ? (
              <p className="flex items-center gap-2 text-slate-600 dark:text-neutral-300">
                <Loader2 className="h-3 w-3 animate-spin" />{" "}{t("Loading your addresses…")}
              </p>
            ) : selectedAddress ? (
              <>
                <p className="font-bold text-slate-900 dark:text-neutral-100">
                  {selectedAddress.label}
                  {(selectedAddress.isDefault || selectedAddress.is_default) && (
                    <span className="ml-2 text-[10px] font-black text-primary uppercase">{t("Default")}</span>
                  )}
                </p>
                {selectedAddress.contactName && <p>{selectedAddress.contactName}</p>}
                <p>{selectedAddress.addressLine1}{selectedAddress.addressLine2 ? `, ${selectedAddress.addressLine2}` : ''}</p>
                <p>{selectedAddress.city}, {selectedAddress.district} {selectedAddress.postalCode}, {selectedAddress.country}</p>
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{addressesError ? t(addressesError) : t('No shipping address on file.')}</p>
                <Button
                  onClick={() => navigate('add-address', params)}
                  className="h-9 px-4 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-xl"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />{" "}{t("Add Address")}
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Items (real cart contents) */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
          <h2 className="text-xs md:text-sm font-bold text-slate-900 dark:text-neutral-100">{t("Items")}</h2>
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-neutral-800 overflow-hidden shrink-0 flex items-center justify-center">
                  {item.productImage ? (
                    <img src={item.productImage} alt={item.productName} className="w-full h-full object-cover" />
                  ) : (
                    <Package className="h-5 w-5 text-slate-600 dark:text-neutral-300" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-neutral-100 line-clamp-1">{item.productName}</h3>
                  <p className="text-[10px] text-slate-600 dark:text-neutral-300 mt-0.5">
                    {t("Qty:")}{" "}{item.quantity} {reviewedPurchaseUnitLabel({unit:item.unit,bundleSize:item.bundleSize})} · {item.supplierName}
                    {item.variantName ? ` · ${item.variantName}: ${item.variantValue}` : ''}{item.variantSku?.trim()?' · SKU: '+item.variantSku.trim():''}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-neutral-300 break-words">
                    {t("Ordinary unit price:")} {formatPrice(item.unitPrice)}
                    {isReviewedOrdinaryUnitPrice(item.unitPrice)&&Number(item.unitPrice.toFixed(2))!==item.unitPrice&&(
                      <span className="block">{t("Recorded price before settlement rounding:")} ৳{String(item.unitPrice)}</span>
                    )}
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-slate-900 dark:text-neutral-100 shrink-0">
                {formatPrice(item.totalPrice || item.unitPrice * item.quantity)}
              </span>
            </div>
          ))}
        </div>

        {unavailableReviewedBasis&&(
          <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">{t("The recorded purchasing unit or pack is unavailable. Ask the supplier to correct the listing before ordering.")}</p>
        )}
        {unavailableReviewedVariant&&(
          <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">{t("The exact selected option identity is unavailable. Refresh the selected cart lines.")}</p>
        )}
        {variantReviewRequired&&(
          <section className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2">
            <p className="text-sm font-medium">{t("The selected product option changed. Review the current option name, value and SKU.")}</p>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={variantReviewAccepted} onChange={e=>setVariantReviewAccepted(e.target.checked)}/>
              {t("I reviewed the updated selected product option.")}
            </label>
          </section>
        )}

        {basisReviewRequired&&(
          <section className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2">
            <p className="text-sm font-medium">{t("The purchasable unit or pack changed. Review the current purchased unit and requested quantity.")}</p>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={basisReviewAccepted} onChange={e=>setBasisReviewAccepted(e.target.checked)}/>
              {t("I reviewed the updated purchase basis and quantity.")}
            </label>
          </section>
        )}

        {/* Card 2.5: Shipping — quoted live per supplier shipment (Task 95) */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Shipping")}</h2>
            </div>
            {selectedAddress && (
              <span className="text-[10px] font-bold text-slate-600 dark:text-neutral-300 uppercase tracking-wide">{t("to")}{" "}{selectedAddress.district}</span>
            )}
          </div>

          {supplierGroups.map((g) => {
            const q = quotes[g.supplierId]
            const picked = shippingChoices[g.supplierId]
            const exactQuoteGoods = exactShippingGoodsSubtotal(g.items)
            return (
              <div key={g.supplierId} className="border-t border-slate-100 dark:border-neutral-800 first:border-t-0 first:pt-0 pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800 dark:text-neutral-200 truncate">{g.supplierName}</p>
                  <p className="text-[10px] text-slate-600 dark:text-neutral-300 shrink-0">
                    {g.weightKg === null ? t("No usable weight") : `${g.weightKg} kg · ships separately`}
                  </p>
                </div>

                {!selectedAddress ? (
                  <p className="text-xs text-muted-foreground">{t("Choose a current delivery address for a configured quote.")}</p>
                ) : g.weightKg === null ? (
                  <p className="text-[10px] text-slate-600 dark:text-neutral-300 leading-relaxed">
                    {t("A usable measured shipment weight is unavailable. Shipping must be arranged separately with the supplier.")}
                  </p>
                ) : !q || q.loading ? (
                  <p className="flex items-center gap-2 text-[10px] text-slate-600 dark:text-neutral-300">
                    <Loader2 className="h-3 w-3 animate-spin" />{" "}{t("Quoting couriers for")}{" "}{selectedAddress?.district ?? 'your district'}…
                  </p>
                ) : q.error ? (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold text-red-600" role="alert">{q.error}</p>
                    <button
                      type="button"
                      onClick={() => setQuoteTick((t) => t + 1)}
                      className="text-[10px] font-bold text-primary hover:underline"
                    >
                      {t("Retry quote")}
                    </button>
                  </div>
                ) : q.options.length === 0 ? (
                  <p className="text-[10px] text-slate-600 dark:text-neutral-300 leading-relaxed">
                    No configured rate matches {g.weightKg} kg to {selectedAddress?.district ?? 'this district'} — review separate supplier delivery terms.
                  </p>
                ) : (
                  <div className="space-y-1.5" role="radiogroup" aria-label={`Shipping method for ${g.supplierName}`}>
                    {q.options.map((opt) => {
                      const active = picked === opt.methodId
                      return (
                        <label
                          key={opt.methodId}
                          className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 cursor-pointer transition-colors ${
                            active ? 'border-primary bg-primary/5' : 'border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`ship-${g.supplierId}`}
                            className="sr-only"
                            checked={active}
                            onChange={() => setShippingChoices((prev) => ({ ...prev, [g.supplierId]: opt.methodId }))}
                          />
                          <span
                            aria-hidden
                            className={`flex h-4 w-4 items-center justify-center rounded-full border shrink-0 ${
                              active ? 'border-primary' : 'border-slate-300'
                            }`}
                          >
                            {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-neutral-100 truncate">{opt.methodName}</span>
                              {opt.freeShipping && (
                                <span className="text-[9px] font-black text-emerald-600 uppercase bg-emerald-50 border border-emerald-200 rounded-full px-1.5 py-0.5">{t("Free")}</span>
                              )}
                            </span>
                            <span className="block text-[10px] text-slate-600 dark:text-neutral-300">
                              {opt.estimatedDays ? `Est. ${opt.estimatedDays}` : 'Est. delivery not stated'}
                              {opt.freeShipping && opt.basePrice > 0 && (
                                <s className="ml-1">{formatPrice(opt.basePrice)}</s>
                              )}
                            </span>
                            {opt.freeAbove!==null && exactQuoteGoods!==null && Number(exactQuoteGoods.toFixed(2))!==exactQuoteGoods && (
                              <span className="block text-[11px] text-slate-600 dark:text-neutral-300 break-words">
                                {t("Free shipping threshold:")} {formatPrice(opt.freeAbove)}. {t("Exact goods value used for this estimate:")} ৳{exactQuoteGoods.toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:4})}.
                              </span>
                            )}
                          </span>
                          <span className={`text-xs font-black shrink-0 ${opt.freeShipping ? 'text-emerald-600' : 'text-slate-900 dark:text-neutral-100'}`}>
                            {opt.freeShipping ? 'Free' : formatPrice(opt.price)}
                          </span>
                        </label>
                      )
                    })}
                    {picked && (
                      <button
                        type="button"
                        onClick={() =>
                          setShippingChoices((prev) => {
                            const next = { ...prev }
                            delete next[g.supplierId]
                            return next
                          })
                        }
                        className="text-[10px] font-bold text-slate-600 dark:text-neutral-300 hover:text-slate-600 dark:text-neutral-400 underline"
                      >
                        {t("No shipping method — settle with the supplier")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          <p className="text-[10px] text-slate-600 dark:text-neutral-300 leading-relaxed">
            {t("Configured estimates are recalculated for actual shipment weight and destination at checkout; they do not prove carrier booking or arrival.")}
          </p>
        </div>

        {/* Card 3: Payment — t194: explicit radio choice, NO silent default.
            Wallet (real balance) · Bank transfer · Mobile banking · COD. */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Payment")}</h2>
          </div>

          <div className="space-y-1.5" role="radiogroup" aria-label={t("Payment method")}>
            {/* Wallet option — only when the balance is known; honest states. */}
            {walletBalance !== null && (
              <label
                className={`flex items-center gap-3 rounded-2xl border px-4 py-3 cursor-pointer transition-colors ${
                  paymentMethod === 'wallet'
                    ? 'border-primary bg-primary/5'
                    : walletCanCover
                      ? 'border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card'
                      : 'border-slate-100 dark:border-neutral-800 bg-slate-50 dark:bg-background opacity-70 cursor-not-allowed'
                }`}
              >
                <input
                  type="radio"
                  name="checkout-pay"
                  className="sr-only"
                  checked={paymentMethod === 'wallet'}
                  onChange={() => walletCanCover && setPaymentMethod('wallet')}
                  disabled={!walletCanCover}
                />
                <span
                  aria-hidden
                  className={`flex h-4 w-4 items-center justify-center rounded-full border shrink-0 ${
                    paymentMethod === 'wallet' ? 'border-primary' : 'border-slate-300'
                  }`}
                >
                  {paymentMethod === 'wallet' && <span className="h-2 w-2 rounded-full bg-primary" />}
                </span>
                <Wallet className={`h-4 w-4 shrink-0 ${paymentMethod === 'wallet' ? 'text-primary' : 'text-slate-600 dark:text-neutral-300'}`} />
                <span className="text-xs">
                  {walletCanCover ? (
                    <>
                      {/* Task 131: the wallet label quotes the SAME payable the summary
                          shows (orderTotal − validated coupon discount) — never a
                          different number on one screen. */}
                      <span className="font-bold text-slate-900 dark:text-neutral-100">{t("Pay")}{" "}{formatPrice(payableTotal)}{" "}{t("from wallet balance")}</span>
                      <span className="block text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                        {t("Balance")}{" "}{formatPrice(walletBalance)} — the order is marked PAID instantly, no verification wait.
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Wallet balance")}{" "}{formatPrice(walletBalance)}</span>
                      <span className="block text-[10px] text-slate-600 dark:text-neutral-300">
                        Not enough for this order ({formatPrice(payableTotal)}) — top up from the wallet page.
                      </span>
                    </>
                  )}
                </span>
              </label>
            )}

            {/* Bank transfer */}
            <label
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3 cursor-pointer transition-colors ${
                paymentMethod === 'bank_transfer' ? 'border-primary bg-primary/5' : 'border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card'
              }`}
            >
              <input type="radio" name="checkout-pay" className="sr-only" checked={paymentMethod === 'bank_transfer'} onChange={() => setPaymentMethod('bank_transfer')} />
              <span aria-hidden className={`flex h-4 w-4 items-center justify-center rounded-full border shrink-0 ${paymentMethod === 'bank_transfer' ? 'border-primary' : 'border-slate-300'}`}>
                {paymentMethod === 'bank_transfer' && <span className="h-2 w-2 rounded-full bg-primary" />}
              </span>
              <Landmark className={`h-4 w-4 shrink-0 ${paymentMethod === 'bank_transfer' ? 'text-primary' : 'text-slate-600 dark:text-neutral-300'}`} />
              <span className="text-xs">
                <span className="font-bold text-slate-900 dark:text-neutral-100">{t("Bank Transfer")}</span>
                <span className="block text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Transfer the total, then submit the payment reference for verification.")}</span>
              </span>
            </label>

            {/* Mobile banking */}
            <label
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3 cursor-pointer transition-colors ${
                paymentMethod === 'mobile_banking' ? 'border-primary bg-primary/5' : 'border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card'
              }`}
            >
              <input type="radio" name="checkout-pay" className="sr-only" checked={paymentMethod === 'mobile_banking'} onChange={() => setPaymentMethod('mobile_banking')} />
              <span aria-hidden className={`flex h-4 w-4 items-center justify-center rounded-full border shrink-0 ${paymentMethod === 'mobile_banking' ? 'border-primary' : 'border-slate-300'}`}>
                {paymentMethod === 'mobile_banking' && <span className="h-2 w-2 rounded-full bg-primary" />}
              </span>
              <Smartphone className={`h-4 w-4 shrink-0 ${paymentMethod === 'mobile_banking' ? 'text-primary' : 'text-slate-600 dark:text-neutral-300'}`} />
              <span className="text-xs">
                <span className="font-bold text-slate-900 dark:text-neutral-100">{t("Mobile Banking")}</span>
                <span className="block text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("bKash / Nagad — submit the transaction ID after sending.")}</span>
              </span>
            </label>

            {/* Cash on delivery — an EXPLICIT choice, never a silent default.
                t196: locked until the account is verified (server 403 parity). */}
            <label
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3 transition-colors ${
                codLocked
                  ? 'border-slate-100 dark:border-neutral-800 opacity-60 cursor-not-allowed'
                  : paymentMethod === 'cod'
                    ? 'border-primary bg-primary/5 cursor-pointer'
                    : 'border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card cursor-pointer'
              }`}
            >
              <input
                type="radio"
                name="checkout-pay"
                className="sr-only"
                checked={paymentMethod === 'cod'}
                disabled={codLocked}
                onChange={() => setPaymentMethod('cod')}
              />
              <span aria-hidden className={`flex h-4 w-4 items-center justify-center rounded-full border shrink-0 ${paymentMethod === 'cod' ? 'border-primary' : 'border-slate-300'}`}>
                {paymentMethod === 'cod' && <span className="h-2 w-2 rounded-full bg-primary" />}
              </span>
              <Banknote className={`h-4 w-4 shrink-0 ${paymentMethod === 'cod' ? 'text-primary' : 'text-slate-600 dark:text-neutral-300'}`} />
              <span className="text-xs flex-1 min-w-0">
                <span className="font-bold text-slate-900 dark:text-neutral-100">{t("Cash on Delivery")}</span>
                <span className="block text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                  {codLocked ? 'Locked — verify your email or phone in your profile first' : 'Pay the supplier in cash when the goods arrive.'}
                </span>
              </span>
              {codLocked && <ShieldAlert aria-hidden className="h-4 w-4 shrink-0 text-amber-500" />}
            </label>
          </div>

          {!paymentMethod && (
            <p className="text-xs font-bold text-amber-800 dark:text-amber-300" role="note">
              {t("Select a payment method to enable the order button.")}
            </p>
          )}

          <div className="flex items-start gap-2 pt-1 pl-6 text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
            <Lock className="h-3.5 w-3.5 text-slate-600 dark:text-neutral-300 mt-0.5 shrink-0" />
            <p>
              {paymentMethod === 'wallet' && walletCanCover ? (
                <>
                  {t("The total is re-verified server-side from live catalog prices and debited from your wallet in the same transaction that reserves the stock.")}
                </>
              ) : paymentMethod === 'cod' ? (
                <>
                  {t("The order is created as cash-on-delivery — the supplier collects the cash on arrival. The total is re-verified server-side from live catalog prices.")}
                </>
              ) : (
                <>
                  {t('The order is created with status UNPAID and a pending payment — submit your payment reference from My Orders; the supplier confirms only after the payment is verified. The total is re-verified server-side from live catalog prices.')}
                </>
              )}
            </p>
          </div>
        </div>

        </div>

        {/* Card 4: Order Summary (sticky sidebar on desktop) */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
          <h2 className="text-xs md:text-sm font-bold text-slate-900 dark:text-neutral-100">{t("Order Summary")}</h2>

          <div className="space-y-1.5 text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 pt-1">
            <div className="flex justify-between">
              <span>{t("Items (")}{items.length})</span>
              <span className="font-semibold text-slate-800 dark:text-neutral-200">{formatPrice(subtotal)}</span>
            </div>
            {/* Task 95: the honest shipping line — real quoted fee, or the
                truthful "settles with the supplier" when nothing is picked. */}
            <div className="flex justify-between">
              <span>{t("Shipping")}</span>
              <span className={`font-semibold ${hasShippingChoice && shippingFee === 0 ? 'text-emerald-600' : 'text-slate-800 dark:text-neutral-200'}`}>
                {hasOpenShipping ? (hasShippingChoice ? formatPrice(shippingFee) + t(' + separate shipping') : t('To arrange separately')) : (shippingFee === 0 ? t('Free') : formatPrice(shippingFee))}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-1.5">
            <div className="flex justify-between items-baseline">
              <span className="text-xs font-bold text-slate-800 dark:text-neutral-200">{t(hasOpenShipping ? 'Total excluding separate shipping' : 'Total (goods + shipping)')}</span>
              <div className="text-xl md:text-2xl font-black text-primary">
                {formatPrice(payableTotal)}
              </div>
            </div>
            {couponApplied && couponApplied.discount > 0 && (
              <div className="flex justify-between text-[10px] font-bold text-emerald-600">
                <span>{t("Coupon")}{" "}{couponApplied.code}</span>
                <span>− {formatPrice(couponApplied.discount)}</span>
              </div>
            )}
          </div>

          {/* Task 74: coupon attach — validated and discounted server-side. */}
          <div className="pt-2 space-y-1.5">
            {/* Task 100: platform promotions are automatic — stated, never precomputed. */}
            <p className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-1.5 leading-relaxed">
              {t("Eligible seller-funded promotions may apply automatically. Platform promotions and coupon use are paused until funding is verified.")}
            </p>
            {couponApplied ? (
              <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                <span className="text-xs font-bold text-emerald-700 truncate">
                  {t("Coupon")}{" "}{couponApplied.code}
                  <span className="block text-[10px] font-medium text-emerald-600 normal-case">
                    {couponApplied.discount > 0
                      ? `Validated — ${formatPrice(couponApplied.discount)} off this cart. The server re-confirms the exact ৳ on the receipt.`
                      : 'Validated — the server confirms the exact ৳ on the receipt.'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => { setCouponApplied(null); setCouponInput(''); setCouponError('') }}
                  className="text-emerald-600 hover:text-emerald-800 text-xs font-black px-1"
                  aria-label={t("Remove coupon")}
                >
                  ✕
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  disabled={!platformDiscountsAvailable()}
                  value={couponInput}
                  onChange={(e) => { setCouponInput(e.target.value); setCouponError('') }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void applyCoupon() } }}
                  placeholder={t("Coupon code")}
                  aria-label={t("Coupon code")}
                  maxLength={24}
                  className="min-w-0 flex-1 h-9 rounded-xl border border-slate-200 dark:border-neutral-800 px-3 text-xs uppercase tracking-wide placeholder:normal-case placeholder:text-slate-600 dark:text-neutral-300 focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void applyCoupon()}
                  disabled={couponChecking || !platformDiscountsAvailable()}
                  className="h-9 px-4 rounded-xl text-xs font-bold border-slate-200 dark:border-neutral-800 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:bg-background dark:hover:bg-card"
                >
                  {t(couponChecking ? 'Checking…' : 'Apply')}
                </Button>
              </div>
            )}
            {couponError && (
              <p className="text-[10px] font-bold text-red-600 leading-relaxed" role="alert">{couponError}</p>
            )}
          </div>
          {hasOpenShipping && (
            <label className="flex gap-3 items-start text-sm leading-relaxed py-2 border-t border-border">
              <input type="checkbox" className="h-5 w-5 mt-0.5 accent-primary shrink-0" checked={separateShippingAccepted} onChange={e => setSeparateShippingAccepted(e.target.checked)} />
              {t("I understand the total excludes some shipping charges. I agree to arrange and pay those shipping charges separately with the relevant suppliers.")}
            </label>
          )}
          <p className="text-[10px] text-slate-600 dark:text-neutral-300 leading-relaxed">
            {t("Prices are recalculated from the live database when the order is placed. Stock and MOQ are enforced server-side.")}
          </p>
        </div>
        </aside>

        {/* Place Order CTA */}
        <div className="lg:col-span-2">
        <Button
          onClick={handlePlaceOrder}
          disabled={submitting || addressesLoading || !selectedAddress || waitingForQuotes || (hasOpenShipping && !separateShippingAccepted) || items.some(i => i.pricingIssue) || (basisReviewRequired&&!basisReviewAccepted) || unavailableReviewedBasis || unavailableReviewedVariant || (variantReviewRequired&&!variantReviewAccepted)}
          className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md mt-2 lg:mt-0"
        >
          {submitting ? (
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />{" "}{t("Placing Order…")}
            </span>
          ) : (
            t('Place Order')
          )}
        </Button>
        </div>
      </main>
    </div>
  )
}

export default CheckoutPage
