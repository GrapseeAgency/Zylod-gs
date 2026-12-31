'use client'
import {hasVerifiedContact} from '@/lib/account-contact-evidence'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { OriginalCheckoutReceipt, CheckoutRecovery, isCheckoutReceipt, usePendingCheckout, type CheckoutReceipt } from '@/components/shared/checkout-recovery'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
import { formatSettlementBdt as formatPrice } from '@/lib/settlement-display'
import {exactOrdinaryAmounts} from '@/lib/ordinary-settlement'
import { shipmentWeightKg as calculateShipmentWeightKg, exactShippingGoodsSubtotal } from '@/lib/shipping'
import { isExactExpectedShippingPrice, isCurrentShippingQuote } from '@/lib/shipping-quote-precondition'
import { isReviewedOrdinaryUnitPrice } from '@/lib/ordinary-price-precondition'
import { isRecordedReviewedVariantIdentity } from '@/lib/variant-identity-precondition'
import { isUsableReviewedPurchaseBasis, reviewedPurchaseUnitLabel } from '@/lib/purchase-basis-precondition'
import { explicitWholesaleHundredths } from '@/lib/explicit-wholesale-decimal'
import { resolveClientUnitPrice } from '@/store/cart-store'
import { useAuthStore } from '@/store/auth-store'
import {
  ArrowLeft, Truck, CreditCard, CheckCircle2,
  MapPin, Package, AlertCircle, RefreshCw, LogIn, Minus, Plus, Wallet, Landmark, Smartphone, Banknote, ShieldAlert
} from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'

interface ProductData {
  id: string
  name: string
  slug?: string
  basePrice?: number
  unit?: string
  bundleSize?: number | null
  moq?: number
  stockQuantity?: number
  maxOrderQty?: number | null
  priceTiers?: {minQty:number;maxQty:number|null;pricePerUnit:number}[]
  variants?: {id:string;variantName:string;variantValue:string;sku?:string|null;stockQuantity:number;priceOverride:number|null}[]
  weightKg?: number | null
  thumbnailUrl?: string | null
  images?: Array<{ imageUrl?: string; url?: string }>
  supplier?: { id: string; companyName: string } | null
}

interface AddressData {
  revision?: string
  id: string
  label: string
  addressLine1: string
  addressLine2?: string | null
  city: string
  district?: string | null
  postalCode?: string | null
  isDefault: boolean
}

interface PlacedOrder {
  orderId: string
  orderNumber: string
  totalAmount: number
  shippingFee?: number
  paymentStatus: string
  paymentMethod?: string
  walletPaymentId?: string | null
  manualPaymentId?: string | null
  groupPoolDiscount?: {amount:number} | null
}

/** t194: the explicit payment methods the buyer must pick between. */
const PAYMENT_OPTIONS = [
  { value: 'wallet', label: 'Wallet Balance', hint: 'Debited now — order confirmed instantly', icon: Wallet },
  { value: 'bank_transfer', label: 'Bank Transfer', hint: 'Pay by bank — verified by the seller before dispatch', icon: Landmark },
  { value: 'mobile_banking', label: 'Mobile Banking', hint: 'bKash / Nagad — verified by the seller before dispatch', icon: Smartphone },
  { value: 'cod', label: 'Cash on Delivery', hint: 'Pay the supplier in cash when the goods arrive', icon: Banknote },
] as const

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

export function BuyNowPage({ pageParams: _pageParams }: { pageParams?: Record<string, string> }) {
  const { navigate, goBack, pageParams: storeParams } = useNavigationStore()
  const { user } = useAuthStore()
  const pageParams = _pageParams || storeParams || {}
  const productId = pageParams.productId || pageParams.id || ''
  const [variantId,setVariantId] = useState(pageParams.variantId || '')
  const [acceptSeparateShipping,setAcceptSeparateShipping] = useState(false)
  const [basisReviewRequired,setBasisReviewRequired]=useState(false)
  const [basisReviewAccepted,setBasisReviewAccepted]=useState(false)
  const [variantReviewRequired,setVariantReviewRequired]=useState(false)
  const [variantReviewAccepted,setVariantReviewAccepted]=useState(false)
  const posting = useRef(false)
  const pendingKey = user?.id && productId ? 'zylod-direct-pending:'+user.id+':'+productId : ''
  const {pending,save:setPending}=usePendingCheckout(pendingKey)
  const clearPending=()=>setPending(null)
  const [addressTick,setAddressTick]=useState(0)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [product, setProduct] = useState<ProductData | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [needsAuth, setNeedsAuth] = useState(false)
  // t191: GUEST WALL — the product API is public so `needsAuth` above never
  // fired for logged-out visitors; they only saw a silently-disabled Place
  // Order button. The /api/addresses 401 is the definitive server verdict
  // (no hydration race) — a confirmed guest gets the explicit sign-in state.
  const [guestConfirmed, setGuestConfirmed] = useState(false)

  const [quantity, setQuantity] = useState<number | null>(null)
  const [addresses, setAddresses] = useState<AddressData[]>([])
  const [selectedAddressId, setSelectedAddressId] = useState<string>('')
  const [addressesLoaded, setAddressesLoaded] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [recovered,setRecovered]=useState<{owner:string;record:CheckoutReceipt}|null>(null)
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null)

  // t194: payment intent — the buyer MUST explicitly pick a method; there is
  // no default, so a zero-decision order can never be placed by accident.
  const [paymentMethod, setPaymentMethod] = useState<string>('')
  const [walletBalance, setWalletBalance] = useState<number | null>(null)

  // t196 ZERO-PAYMENT GATE (UI half): Cash on Delivery ships goods before any
  // money arrives, so it is locked until the account is verified (email or
  // phone). The server enforces the identical rule (403) — this only keeps
  // the UI honest instead of letting the buyer hit a wall after submitting.
  const codLocked = user?.userType === 'buyer' && !hasVerifiedContact(user)

  // Task 95: live shipping quote for THIS shipment + the buyer's pick.
  const [quote, setQuote] = useState<{ loading: boolean; options: ShippingOption[]; error: string } | null>(null)
  const [shippingMethodId, setShippingMethodId] = useState<string>('')
  const [quoteTick, setQuoteTick] = useState(0)

  const fetchData = useCallback(async (preserveQuantity?:number) => {
    if (!productId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    setNotFound(false)
    setSubmitError(null)
    try {
      const res = await fetch(`/api/products/${productId}`,{cache:'no-store'})
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        if (res.status === 404) {
          setNotFound(true)
        } else if (res.status === 401) {
          setNeedsAuth(true)
        } else {
          setError(data?.error || `Failed to load product (${res.status})`)
        }
        setProduct(null)
        return
      }
      const p: ProductData = data?.data
      setProduct(p || null)
      const moq = p?.moq || 1
      const suppliedQuantity=preserveQuantity===undefined?pageParams.quantity:String(preserveQuantity)
      const ticks=suppliedQuantity===undefined ? null : explicitWholesaleHundredths(suppliedQuantity,10000)
      if(suppliedQuantity!==undefined&&(ticks===null||ticks<=0)){setProduct(null);setError('The requested quantity is not an exact valid amount. Open the product to choose the quantity again.');return}
      // The provided quantity is the buyer's purchase intent, not a stock
      // estimate. Keep it exact even if today's MOQ/stock requires review.
      setQuantity(ticks===null?moq:ticks/100)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Network error while loading product')
      setProduct(null)
    } finally {
      setLoading(false)
    }
  }, [productId, pageParams.quantity])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  /* Load the buyer's real saved addresses */
  useEffect(() => {
    let mounted = true
    const loadAddresses = async () => {
      try {
        const res = await fetch('/api/addresses')
        const data = await res.json().catch(() => null)
        if (!mounted) return
        if (res.ok) {
          const list: AddressData[] = Array.isArray(data?.data) ? data.data : []
          setAddresses(list)
          const requested = pageParams.shippingAddressId
          const chosen = requested ? list.find(a=>a.id===requested) : list.find(a=>a.isDefault) || list[0]
          setSelectedAddressId(chosen?.id || '')
        } else if (res.status === 401) {
          // Server verdict: no valid session — show the explicit guest wall
          // (t191) instead of a silently-disabled Place Order button.
          setGuestConfirmed(true)
        }
        // other address fetch failures are non-fatal; user sees "no saved address" state
      } catch {
        // address fetch failure is non-fatal; user sees "no saved address" state
      } finally {
        if (mounted) setAddressesLoaded(true)
      }
    }
    loadAddresses()
    return () => { mounted = false }
  }, [pageParams.shippingAddressId,addressTick,user?.id])

  // t194: fetch the REAL wallet balance so the wallet option can be shown
  // with the actual spendable amount (and honestly disabled when short).
  useEffect(() => {
    let mounted = true
    const loadWallet = async () => {
      try {
        const res = await fetch('/api/wallet')
        if (!mounted) return
        if (res.ok) {
          const data = await res.json().catch(() => null)
          const bal = data?.data?.balance
          if (typeof bal === 'number') setWalletBalance(bal)
        }
        // 401 (guest) or other failures → wallet stays null; the wallet
        // option renders its honest unavailable state.
      } catch {
        /* non-fatal */
      }
    }
    loadWallet()
    return () => { mounted = false }
  }, [])

  const selectedVariant = product?.variants?.find(v=>v.id===variantId)
  const reviewedVariant=selectedVariant?{variantName:selectedVariant.variantName,variantValue:selectedVariant.variantValue,sku:selectedVariant.sku}:null
  const usableReviewedVariant=!selectedVariant||isRecordedReviewedVariantIdentity(reviewedVariant)
  const requiresVariant = Boolean(product?.variants?.length)
  const validVariant = !requiresVariant || Boolean(selectedVariant)
  const moq = product?.moq || 1
  const reviewedBasis=product?{unit:product.unit,bundleSize:product.bundleSize}:null
  const usableReviewedBasis=isUsableReviewedPurchaseBasis(reviewedBasis)
  const orderUnit = reviewedPurchaseUnitLabel(reviewedBasis)
  const stock = Math.min(product?.stockQuantity ?? 0, selectedVariant?.stockQuantity ?? product?.stockQuantity ?? 0, product?.maxOrderQty ?? 10000, 10000)
  const unitPrice = resolveClientUnitPrice({basePrice:product?.basePrice,variantPriceOverride:selectedVariant?.priceOverride,priceTiers:product?.priceTiers || [],quantity:quantity || moq})
  const exactQuoteGoods = quantity===null ? null : exactShippingGoodsSubtotal([{unitPrice,quantity}])
  const subtotal = exactQuoteGoods ?? unitPrice*(quantity||0)
  const quoteSubtotal = exactQuoteGoods ?? subtotal
  const validQuantity=quantity!==null&&quantity>=moq&&quantity<=stock
  // Do not mutate requested quantity when a product/variant/address resolves.
  // Initial default stock is zero and would clamp a real handoff to MOQ.
  useEffect(()=>{setAcceptSeparateShipping(false)},[variantId,stock,moq,selectedAddressId,quantity])
  // Task 95: this shipment's weight — null when the supplier never filed one.
  const shipmentWeightKg =
    usableReviewedBasis && usableReviewedVariant && product && quantity != null ? calculateShipmentWeightKg([{quantity, weightKg:product.weightKg}]) : null
  const selectedAddress = addresses.find((a) => a.id === selectedAddressId) || null
  const quotedOption = useMemo(
    () => quote?.options.find((o) => o.methodId === shippingMethodId) ?? null,
    [quote, shippingMethodId]
  )
  const orderTotal = (quantity!==null ? exactOrdinaryAmounts([{unitPrice,quantity}],[quotedOption?.price??0])?.payable : null) ?? subtotal+(quotedOption?.price??0)
  const productImage = product
    ? product.images?.[0]?.imageUrl || product.images?.[0]?.url || product.thumbnailUrl || null
    : null

  // Task 95: quote the shipment through the REAL public rail whenever the
  // district, the product or the quantity changes. A pick the fresh quote
  // no longer offers is pruned, never silently kept.
  useEffect(() => {
    setShippingMethodId('')
    setAcceptSeparateShipping(false)
    if (!selectedAddress || shipmentWeightKg === null || !validQuantity || !validVariant) {
      setQuote(null)
      return
    }
    let cancelled = false
    setQuote({ loading: true, options: [], error: '' })
    const run = async () => {
      try {
        const res = await fetch(
          `/api/shipping/quote?district=${encodeURIComponent(selectedAddress.district || '')}&weightKg=${encodeURIComponent(String(shipmentWeightKg))}&subtotal=${encodeURIComponent(String(quoteSubtotal))}`,
          { credentials: 'include',cache:'no-store' }
        )
        const data = await res.json().catch(() => null)
        if (cancelled) return
        if(useAuthStore.getState().user?.id!==user?.id)return
      if (!res.ok || !data?.success || !isCheckoutReceipt(data.data)) {
          setQuote({ loading: false, options: [], error: data?.error || `Could not quote shipping (HTTP ${res.status})` })
          return
        }
        const options: ShippingOption[] = data.data ?? []
        setQuote({ loading: false, options, error: '' })
        setShippingMethodId((prev) => (options.some((o) => o.methodId === prev) ? prev : ''))
      } catch {
        if (!cancelled) setQuote({ loading: false, options: [], error: 'Network error while quoting shipping.' })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [selectedAddress, shipmentWeightKg, quoteSubtotal, quoteTick, validQuantity, validVariant])

  const handleQtyChange = (delta: number) => {
    setQuantity((prev) => {
      const base = prev ?? moq
      // kg lines move in 0.5 kg steps; discrete units in whole-unit steps.
      const step = product?.unit === 'kg' ? 0.5 : 1
      let next = Math.round((base + delta * step) * 100) / 100
      if (next < moq) next = moq
      if (stock > 0 && next > stock) next = stock
      return next
    })
  }

  const handlePlaceOrder = async () => {
    if (posting.current) return
    if (!pending && (!product || !product.supplier?.id || !validVariant || (quantity ?? 0)<moq || (quantity??0)>stock)) {
      setSubmitError('Choose an available product variant and a valid wholesale quantity first.');return
    }
    if (!pending && (!selectedAddress?.revision || !paymentMethod)) {
      setSubmitError('Choose a delivery address and payment method.');return
    }
    if (!pending && paymentMethod==='cod' && codLocked) {
      setSubmitError('Cash on Delivery requires a verified account.');return
    }
    if (!pending && (quote?.loading || (!shippingMethodId && !acceptSeparateShipping))) {
      setSubmitError('Review the shipping quote and accept any separately arranged shipping.');return
    }
    if(!pending&&shippingMethodId&&!isExactExpectedShippingPrice(quotedOption?.price)){
      setShippingMethodId('');setAcceptSeparateShipping(false);setQuoteTick(t=>t+1)
      setSubmitError('Review and select a current shipping quote before placing this order.');return
    }
    if(!pending&&!isReviewedOrdinaryUnitPrice(unitPrice)){
      setSubmitError('A current ordinary product price is unavailable. Refresh the item before placing an order.');return
    }
    if(!pending&&!usableReviewedBasis){
      setSubmitError('The recorded purchasing unit or pack is unavailable. Ask the supplier to correct the listing before ordering.');return
    }
    if(!pending&&basisReviewRequired&&!basisReviewAccepted){
      setSubmitError('Review and acknowledge the changed purchase basis and requested quantity.');return
    }
    if(!pending&&!usableReviewedVariant){
      setSubmitError('The exact selected option identity is unavailable. Refresh the product and choose its current variant.');return
    }
    if(!pending&&variantReviewRequired&&!variantReviewAccepted){
      setSubmitError('Review and acknowledge the updated selected product option.');return
    }
    const intent = pending || {
      key:crypto.randomUUID(),
      body:JSON.stringify({productId,quantity,variantId:selectedVariant?.id || null,expectedUnitPrice:unitPrice,expectedPurchaseBasis:reviewedBasis,...(selectedVariant?{expectedVariantIdentity:reviewedVariant}:{}),shippingAddressId:selectedAddressId,expectedShippingAddressRevision:selectedAddress?.revision,paymentMethod,
        ...(shippingMethodId ? {shippingMethodId,expectedShippingPrice:quotedOption?.price} : {}),acceptSeparateShipping})
    }
    setPending(intent)
    posting.current = true
    setSubmitting(true);setSubmitError(null)
    try {
      const res = await fetch('/api/orders/create-direct/reviewed-address',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':intent.key},body:intent.body})
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        if(res.status>=400&&res.status<500&&![401,429].includes(res.status)&&!(/retry key.*different order intent/i.test(data?.error??''))) clearPending()
        if (res.status === 401) {
          setNeedsAuth(true)
          setSubmitError('Your session has expired. Please sign in to place this order.')
        } else if(data?.code==='shipping_address_changed'){
          setAddressTick(x=>x+1);setShippingMethodId('');setAcceptSeparateShipping(false);setSubmitError(data.error)
        } else if (res.status === 402) {
          // The server re-checked the REAL balance at write time — trust it.
          setPaymentMethod('')
          setSubmitError(data?.error || 'Insufficient wallet balance — pick another payment method.')
        } else if(res.status===409&&(data?.code==='PRODUCT_PRICE_CHANGED'||data?.code==='PURCHASE_BASIS_CHANGED'||data?.code==='VARIANT_IDENTITY_CHANGED')){
          if(data.code==='PURCHASE_BASIS_CHANGED'){setBasisReviewRequired(true);setBasisReviewAccepted(false)}
          if(data.code==='VARIANT_IDENTITY_CHANGED'){setVariantReviewRequired(true);setVariantReviewAccepted(false)}
          setShippingMethodId('');setAcceptSeparateShipping(false)
          // The definitive rejection created nothing. Preserve the same
          // requested qty/option while refreshing its actual current price.
          let requestedQuantity=quantity??undefined
          try{
            const requested=JSON.parse(intent.body)
            if(requested.productId===productId){
              if(typeof requested.quantity==='number')requestedQuantity=requested.quantity
              setVariantId(typeof requested.variantId==='string'?requested.variantId:'')
            }
          }catch{}
          await fetchData(requestedQuantity)
          setQuoteTick(t=>t+1)
          setSubmitError(data?.error||'The product price changed. Review the current goods price and delivery options.')
        } else if(res.status===409&&data?.code==='SHIPPING_QUOTE_CHANGED'){
          const mid=data.methodId,current=data.currentQuote
          setShippingMethodId('');setAcceptSeparateShipping(false)
          if(typeof mid==='string'&&data.supplierId===product?.supplier?.id&&isCurrentShippingQuote(current,mid)){
            setQuote(prev=>({loading:false,error:'',options:[...(prev?.options??[]).filter(o=>o.methodId!==mid),current]}))
          }else setQuoteTick(t=>t+1)
          setSubmitError(data?.error||'Shipping quote changed. Select the current delivery option.')
        } else if ((res.status === 409 || res.status === 400) && /shipping|method/i.test(data?.error ?? '')) {
          setQuoteTick((t) => t + 1)
          setSubmitError(data?.error || 'Shipping options changed — pick a method again.')
        } else {
          setSubmitError(data?.error || `Order could not be placed (${res.status})`)
        }
        return
      }
      clearPending()
      if(res.status===200&&user?.id)setRecovered({owner:user.id,record:data.data});else setPlacedOrder(data.data)
    } catch (e) {
      setSubmitError('No order confirmation was received. Check the original receipt before submitting anything else.')
    } finally {
      posting.current=false
      setSubmitting(false)
    }
  }

  if(recovered&&user?.id===recovered.owner)return <OriginalCheckoutReceipt receipt={recovered.record} onOpen={()=>navigate('order-detail',{orderId:recovered.record.orderId})}/>
  if(pending&&user)return <CheckoutRecovery key={pendingKey+':'+pending.key} intent={pending} direct owner={user.id} sending={submitting} error={submitError}
    onReceipt={r=>{clearPending();setSubmitError(null);setRecovered({owner:user.id,record:r})}} onResubmit={handlePlaceOrder} onOrders={()=>navigate('orders')}/>

  /* ─── No product id — honest state ─── */
  if (!productId) {
    return (
      <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
        <main className="px-4 py-16 max-w-lg mx-auto text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 flex items-center justify-center mb-4">
            <Package className="h-9 w-9 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
          </div>
          <h1 className="text-base font-black text-slate-900 dark:text-neutral-100">No product selected</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs mx-auto leading-relaxed">
            Open a product and choose “Buy Now” to place a direct order.
          </p>
          <Button
            onClick={() => navigate('explore')}
            className="mt-6 bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 px-6 rounded-2xl shadow-md"
          >
            Explore Products
          </Button>
        </main>
      </div>
    )
  }

  /* ─── Success — real order data from the API ─── */
  if (placedOrder) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900 flex flex-col items-center justify-center p-6 text-center text-slate-900 dark:text-neutral-100">
        <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mb-4">
          <CheckCircle2 className="h-10 w-10" />
        </div>
        <h1 className="text-xl font-black text-slate-900 dark:text-neutral-100">Order Placed</h1>
        <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs leading-relaxed">
          Order <strong className="text-slate-800 dark:text-neutral-200">{placedOrder.orderNumber}</strong> was created with{' '}
          {product?.supplier?.companyName || 'the supplier'}.
        </p>
        <div className="mt-4 w-full max-w-xs bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-2xl p-4 text-xs space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Order total</span>
            <span className="font-black text-slate-900 dark:text-neutral-100">{formatPrice(placedOrder.totalAmount)}</span>
          </div>
          {placedOrder.groupPoolDiscount&&placedOrder.groupPoolDiscount.amount>0&&<div className="flex justify-between gap-2 text-emerald-700 dark:text-emerald-300"><span>Historical group price savings</span><span className="font-bold">{formatPrice(placedOrder.groupPoolDiscount.amount)}</span></div>}
          {typeof placedOrder.shippingFee === 'number' && placedOrder.shippingFee > 0 && (
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Incl. shipping</span>
              <span className="font-bold text-slate-900 dark:text-neutral-100">{formatPrice(placedOrder.shippingFee)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Payment status</span>
            <span className={`font-bold capitalize ${placedOrder.paymentStatus === 'paid' ? 'text-emerald-600' : 'text-amber-600'}`}>
              {placedOrder.paymentStatus || 'unpaid'}
            </span>
          </div>
          {placedOrder.paymentMethod && (
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Payment method</span>
              <span className="font-bold text-slate-900 dark:text-neutral-100">
                {PAYMENT_OPTIONS.find((o) => o.value === placedOrder.paymentMethod)?.label ?? placedOrder.paymentMethod}
              </span>
            </div>
          )}
        </div>
        {placedOrder.paymentStatus === 'paid' ? (
          <p className="text-[10px] text-emerald-600 font-bold mt-3 max-w-xs leading-relaxed">
            Paid from your wallet — the supplier can confirm and start packing right away.
          </p>
        ) : placedOrder.paymentMethod === 'cod' ? (
          <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-3 max-w-xs leading-relaxed">
            Cash on delivery — payment is settled with the supplier on receipt. Track progress from your orders.
          </p>
        ) : (
          <p className="text-[10px] text-amber-600 font-bold mt-3 max-w-xs leading-relaxed">
            The order is NOT confirmed until your payment is verified — submit your payment reference from My Orders so the seller can dispatch.
          </p>
        )}
        <div className="mt-6 space-y-2 w-full max-w-xs">
          <Button
            onClick={() => navigate('orders')}
            className="w-full bg-primary hover:bg-primary/90 text-white font-bold text-xs h-12 rounded-2xl shadow-md"
          >
            Track Order
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate('home')}
            className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-11 rounded-2xl"
          >
            Back to Home
          </Button>
        </div>
      </div>
    )
  }

  /* ─── Product not found / auth / error — honest states ─── */
  if (notFound || needsAuth || guestConfirmed || error) {
    return (
      <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
        <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
          <div className="flex items-center gap-3">
            <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title="Back">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <h1 className="text-base font-bold text-slate-900 dark:text-neutral-100">Checkout</h1>
          </div>
        </header>
        <main className="px-4 py-16 max-w-lg mx-auto text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 flex items-center justify-center mb-4">
            {needsAuth || guestConfirmed ? <LogIn className="h-9 w-9 text-gray-400 dark:text-gray-500 dark:text-gray-400" /> : <AlertCircle className="h-9 w-9 text-gray-400 dark:text-gray-500 dark:text-gray-400" />}
          </div>
          <h1 className="text-base font-black text-slate-900 dark:text-neutral-100">
            {notFound ? 'Product not found' : needsAuth || guestConfirmed ? 'Sign in required' : 'Couldn\u2019t load this product'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs mx-auto leading-relaxed">
            {notFound
              ? 'This product doesn\u2019t exist or is no longer available on the marketplace.'
              : needsAuth || guestConfirmed
                ? 'You need a buyer account to place an order.'
                : error}
          </p>
          <div className="mt-6 flex flex-col gap-2 max-w-xs mx-auto">
            {needsAuth || guestConfirmed ? (
              <Button
                onClick={() => navigate('login')}
                className="w-full bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 rounded-2xl shadow-md"
              >
                Sign In
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={()=>void fetchData()}
                className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-11 rounded-2xl flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Try Again
              </Button>
            )}
            <Button
              variant="outline"
              onClick={goBack}
              className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-10 rounded-2xl"
            >
              Go Back
            </Button>
          </div>
        </main>
      </div>
    )
  }

  /* ─── Loading — the standard page loader while the quote loads ─── */
  if (loading || !product) {
    return <PageLoader />
  }

  const outOfStock = stock < moq

  return (
    <div className="min-h-screen bg-background pb-[calc(var(--bottom-nav-h)+150px)] lg:pb-10 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title="Back">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <h1 className="text-base font-bold text-slate-900 dark:text-neutral-100">Checkout</h1>
          </div>
          <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
        </div>
      </header>

      <main className="px-4 py-4 md:px-6 md:py-6 space-y-4 max-w-lg mx-auto lg:max-w-5xl lg:grid lg:grid-cols-3 lg:gap-6 lg:space-y-0 lg:items-start">
        <div className="space-y-4 lg:col-span-2">
          {/* Order Summary Card */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
            <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">Order Summary</h2>
            <p className="text-xs text-muted-foreground">Settlement amounts are in BDT (Bangladeshi taka).</p>

            <div className="flex gap-3.5 items-center pt-1">
              <div className="w-16 h-16 rounded-2xl overflow-hidden shrink-0 border border-slate-200 dark:border-neutral-800">
                {productImage ? (
                  <img src={productImage} alt={product.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="flex items-center justify-center bg-gray-100 dark:bg-gray-900 dark:bg-gray-800 w-full h-full">
                    <Package className="h-5 w-5 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-xs font-bold text-slate-900 dark:text-neutral-100 line-clamp-1 leading-snug">
                  {product.name}
                </h3>
                {product.supplier?.companyName && (
                  <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">Sold by {product.supplier.companyName}</p>
                )}
                <div className="flex items-baseline justify-between mt-2">
                  <span className="text-xs font-bold text-primary">
                    {formatPrice(unitPrice)} / {orderUnit}
                    {isReviewedOrdinaryUnitPrice(unitPrice)&&Number(unitPrice.toFixed(2))!==unitPrice&&(
                      <span className="block text-[11px] font-normal text-slate-600 dark:text-neutral-300 break-words">
                        Recorded ordinary unit price before settlement rounding: ৳{String(unitPrice)}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-medium">
                    {outOfStock ? 'Out of stock' : stock > 0 ? `${stock.toLocaleString()} ${orderUnit} in stock` : null}
                  </span>
                </div>
              </div>
            </div>

            {/* Quantity stepper — MOQ enforced from real product data */}
            {requiresVariant && <label className="block text-sm font-medium space-y-2">Choose product option
              <select className="w-full min-h-11 rounded-xl border border-border bg-background px-3" value={variantId} onChange={e=>setVariantId(e.target.value)}>
                <option value="">Select a variant</option>
                {product.variants?.map(v=><option value={v.id} key={v.id}>{v.variantName}: {v.variantValue}{v.sku?.trim()? ' · SKU: '+v.sku.trim():''} ({v.stockQuantity} {orderUnit} available)</option>)}
              </select>
            </label>}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-background/70 border border-slate-100 dark:border-neutral-800 rounded-2xl p-3">
              <div>
                <span className="text-[10px] font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400 uppercase block">Quantity · {orderUnit}</span>
                <span className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">MOQ: {moq} {orderUnit}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleQtyChange(-1)}
                  aria-label="Decrease quantity"
                  disabled={outOfStock || (quantity ?? moq) <= moq}
                  className="w-11 h-11 shrink-0 rounded-lg bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 flex items-center justify-center text-slate-600 dark:text-neutral-400 dark:text-neutral-500 disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-12 text-center text-sm font-black text-slate-900 dark:text-neutral-100">
                  {(quantity ?? moq).toLocaleString()}
                </span>
                <button
                  onClick={() => handleQtyChange(1)}
                  aria-label="Increase quantity"
                  disabled={outOfStock || (stock > 0 && (quantity ?? moq) >= stock)}
                  className="w-11 h-11 shrink-0 rounded-lg bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 flex items-center justify-center text-slate-600 dark:text-neutral-400 dark:text-neutral-500 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
            {!outOfStock && quantity!==null && !validQuantity && <p role="alert" className="text-sm text-destructive">The requested quantity is outside the current MOQ or available stock. Adjust the quantity explicitly before placing the order.</p>}
          </div>

          {!usableReviewedBasis&&(
            <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">The recorded purchasing unit or pack is unavailable. Ask the supplier to correct the listing before ordering.</p>
          )}
          {!usableReviewedVariant&&(
            <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">The exact selected option identity is unavailable. Refresh the product and choose its current variant.</p>
          )}
          {variantReviewRequired&&(
            <section className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2">
              <p className="text-sm font-medium">The selected product option changed. Review the current option name, value and SKU.</p>
              {selectedVariant&&<p className="text-sm font-semibold">{selectedVariant.variantName}: {selectedVariant.variantValue}{selectedVariant.sku?.trim()?' · SKU: '+selectedVariant.sku.trim():''}</p>}
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={variantReviewAccepted} onChange={e=>setVariantReviewAccepted(e.target.checked)}/>
                I reviewed the updated selected product option.
              </label>
            </section>
          )}

          {basisReviewRequired&&(
            <section className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2">
              <p className="text-sm font-medium">The purchasable unit or pack changed. Review the current purchased unit and requested quantity.</p>
              <p className="text-sm font-semibold">{quantity??moq} × {orderUnit}</p>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={basisReviewAccepted} onChange={e=>setBasisReviewAccepted(e.target.checked)}/>
                I reviewed the updated purchase basis and quantity.
              </label>
            </section>
          )}

          {/* Shipping Details Card — real saved addresses only */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">Delivery Address</h2>
            </div>

            {!addressesLoaded ? (
              <div className="h-16 rounded-2xl bg-gray-100 dark:bg-gray-900 dark:bg-gray-800 animate-pulse" />
            ) : addresses.length === 0 ? (
              <div className="p-4 border border-dashed border-slate-200 dark:border-neutral-800 rounded-2xl text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">No saved delivery address found.</p>
                <Button
                  variant="outline"
                  onClick={() => navigate('add-address',pageParams)}
                  className="h-9 px-4 rounded-xl text-xs font-bold bg-white dark:bg-gray-900 text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800"
                >
                  Add an Address
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {addresses.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => setSelectedAddressId(a.id)}
                    className={`w-full text-left p-3 rounded-2xl border transition-all flex items-start gap-2.5 ${
                      selectedAddressId === a.id
                        ? 'border-primary ring-1 ring-primary/20 bg-rose-50/30'
                        : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-gray-900 hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full border-4 mt-0.5 shrink-0 ${
                        selectedAddressId === a.id ? 'border-primary bg-white dark:bg-gray-900' : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-gray-900'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-neutral-100">
                        {a.label}
                        {a.isDefault && (
                          <span className="ml-1.5 text-[9px] font-black uppercase text-primary">Default</span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 leading-relaxed">
                        {a.addressLine1}
                        {a.addressLine2 ? `, ${a.addressLine2}` : ''}, {a.city}
                        {a.postalCode ? ` ${a.postalCode}` : ''}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Task 95: Shipping method — quoted live for THIS shipment */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-primary" />
                <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">Configured delivery options</h2>
              </div>
              {selectedAddress?.district && (
                <span className="text-[10px] font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400 uppercase tracking-wide">to {selectedAddress.district}</span>
              )}
            </div>

            {!validQuantity || !validVariant ? (
              <p className="text-xs text-muted-foreground">Choose an available product option and quantity to quote shipping.</p>
            ) : !selectedAddress ? (
              <p className="text-xs text-muted-foreground">Choose a current delivery address for a configured quote.</p>
            ) : shipmentWeightKg === null ? (
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 leading-relaxed">
                A usable measured shipment weight is unavailable. Shipping must be arranged separately with the supplier.
              </p>
            ) : !quote || quote.loading ? (
              <p className="flex items-center gap-2 text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                <RefreshCw className="h-3 w-3 animate-spin" /> Quoting couriers for {shipmentWeightKg} kg…
              </p>
            ) : quote.error ? (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-red-600" role="alert">{quote.error}</p>
                <button
                  type="button"
                  onClick={() => setQuoteTick((t) => t + 1)}
                  className="text-[10px] font-bold text-primary hover:underline"
                >
                  Retry quote
                </button>
              </div>
            ) : quote.options.length === 0 ? (
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 leading-relaxed">
                No configured rate matches {shipmentWeightKg} kg to {selectedAddress?.district ?? 'this district'} — review separate supplier delivery terms.
              </p>
            ) : (
              <div className="space-y-1.5" role="radiogroup" aria-label="Shipping method">
                {quote.options.map((opt) => {
                  const active = shippingMethodId === opt.methodId
                  return (
                    <label
                      key={opt.methodId}
                      className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 cursor-pointer transition-colors ${
                        active ? 'border-primary bg-primary/5' : 'border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card'
                      }`}
                    >
                      <input
                        type="radio"
                        name="buy-now-ship"
                        className="sr-only"
                        checked={active}
                        onChange={() => setShippingMethodId(opt.methodId)}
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
                            <span className="text-[9px] font-black text-emerald-600 uppercase bg-emerald-50 border border-emerald-200 rounded-full px-1.5 py-0.5">Free</span>
                          )}
                        </span>
                        <span className="block text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                          {opt.estimatedDays ? `Est. ${opt.estimatedDays}` : 'Est. delivery not stated'} · {shipmentWeightKg} kg
                          {opt.freeShipping && opt.basePrice > 0 && <s className="ml-1">{formatPrice(opt.basePrice)}</s>}
                        </span>
                        {opt.freeAbove!==null && exactQuoteGoods!==null && Number(exactQuoteGoods.toFixed(2))!==exactQuoteGoods && (
                          <span className="block text-[11px] text-slate-600 dark:text-neutral-300 break-words">
                            Free shipping threshold: {formatPrice(opt.freeAbove)}. Exact goods value used for this estimate: ৳{exactQuoteGoods.toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:4})}.
                          </span>
                        )}
                      </span>
                      <span className={`text-xs font-black shrink-0 ${opt.freeShipping ? 'text-emerald-600' : 'text-slate-900 dark:text-neutral-100'}`}>
                        {opt.freeShipping ? 'Free' : formatPrice(opt.price)}
                      </span>
                    </label>
                  )
                })}
                {shippingMethodId && (
                  <button
                    type="button"
                    onClick={() => setShippingMethodId('')}
                    className="text-[10px] font-bold text-slate-400 dark:text-neutral-500 hover:text-slate-600 dark:text-neutral-400 underline"
                  >
                    No shipping method — settle with the supplier
                  </button>
                )}
              </div>
            )}
            <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Configured estimates are recalculated from the actual shipment weight and destination. These do not book a carrier.
            </p>
          </div>

          {!shippingMethodId && <label className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm leading-relaxed">
            <input type="checkbox" checked={acceptSeparateShipping} onChange={e=>setAcceptSeparateShipping(e.target.checked)} className="h-5 w-5 mt-0.5 accent-primary shrink-0"/>
            I understand this total excludes shipping and agree to arrange and pay shipping separately with the supplier.
          </label>}
          {/* Payment Method Card — t194: explicit choice, no silent default.
              The buyer MUST actively pick one of the real methods. */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">Payment Method</h2>
            </div>

            <div className="space-y-1.5" role="radiogroup" aria-label="Payment method">
              {PAYMENT_OPTIONS.map((opt) => {
                const active = paymentMethod === opt.value
                const Icon = opt.icon
                const isWallet = opt.value === 'wallet'
                const isCod = opt.value === 'cod'
                const locked = isCod && codLocked
                const walletShort = isWallet && walletBalance !== null && walletBalance < orderTotal
                return (
                  <label
                    key={opt.value}
                    className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 transition-colors ${
                      locked
                        ? 'border-slate-100 dark:border-neutral-800 opacity-60 cursor-not-allowed'
                        : active
                          ? 'border-primary bg-primary/5 cursor-pointer'
                          : 'border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card cursor-pointer'
                    }`}
                  >
                    <input
                      type="radio"
                      name="buy-now-pay"
                      className="sr-only"
                      checked={active}
                      disabled={locked}
                      onChange={() => setPaymentMethod(opt.value)}
                    />
                    <span
                      aria-hidden
                      className={`flex h-4 w-4 items-center justify-center rounded-full border shrink-0 ${
                        active ? 'border-primary' : 'border-slate-300'
                      }`}
                    >
                      {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                    </span>
                    <span
                      aria-hidden
                      className="flex h-8 w-8 rounded-xl bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 items-center justify-center shrink-0"
                    >
                      <Icon className={`h-4 w-4 ${active ? 'text-primary' : 'text-slate-500 dark:text-neutral-400'}`} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="text-xs font-bold text-slate-900 dark:text-neutral-100 flex items-center gap-1.5">
                        {opt.label}
                        {isWallet && walletBalance !== null && (
                          <span className={`text-[9px] font-black uppercase rounded-full px-1.5 py-0.5 border ${
                            walletShort
                              ? 'text-amber-600 bg-amber-50 border-amber-200'
                              : 'text-emerald-600 bg-emerald-50 border-emerald-200'
                          }`}>
                            {formatPrice(walletBalance)}
                          </span>
                        )}
                      </span>
                      <span className="block text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                        {locked ? 'Locked — verify your email or phone in your profile first' : opt.hint}
                      </span>
                    </span>
                    {locked && <ShieldAlert aria-hidden className="h-4 w-4 shrink-0 text-amber-500" />}
                  </label>
                )
              })}
            </div>

            {!paymentMethod && (
              <p className="text-[10px] font-bold text-amber-600" role="note">
                Select a payment method to enable the order button.
              </p>
            )}
          </div>
        </div>

        {/* Desktop Order Summary */}
        <aside className="hidden lg:block lg:sticky lg:top-24 lg:self-start">
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-2.5">
            <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">Order Summary</h2>
            <div className="space-y-1 text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
              <div className="flex justify-between">
                <span>
                  {(quantity ?? moq).toLocaleString()} {orderUnit} × {formatPrice(unitPrice)}
                </span>
                <span className="font-semibold text-slate-800 dark:text-neutral-200">{formatPrice(subtotal)}</span>
              </div>
              {quotedOption && (
                <div className="flex justify-between">
                  <span>Shipping · {quotedOption.methodName}</span>
                  <span className={`font-semibold ${quotedOption.freeShipping ? 'text-emerald-600' : 'text-slate-800 dark:text-neutral-200'}`}>
                    {quotedOption.freeShipping ? 'Free' : formatPrice(quotedOption.price)}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 flex justify-between items-baseline">
              <span className="text-xs font-bold text-slate-800 dark:text-neutral-200">{quotedOption ? 'Total (goods + shipping)' : 'Total excluding separate shipping'}</span>
              <div className="text-xl font-black text-primary">
                {formatPrice(orderTotal)}
              </div>
            </div>

            <Button
              onClick={handlePlaceOrder}
              disabled={submitting || outOfStock || !validQuantity || !selectedAddressId || !validVariant || !paymentMethod || !!quote?.loading || (!shippingMethodId && !acceptSeparateShipping) || (basisReviewRequired&&!basisReviewAccepted) || !usableReviewedBasis || !usableReviewedVariant || (variantReviewRequired&&!variantReviewAccepted)}
              className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md disabled:opacity-50"
            >
              {submitting ? 'Placing Order…' : outOfStock ? 'Out of Stock' : 'Place Order'}
            </Button>

            {submitError && (
              <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-100 rounded-xl p-2.5 leading-relaxed">
                {submitError}
              </p>
            )}

            <p className="text-[10px] text-center text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
              Final total is confirmed by the server when the order is created.
            </p>
          </div>
        </aside>
      </main>

      {/* Sticky Bottom Order Bar */}
      <div className="fixed bottom-[var(--bottom-nav-h)] left-0 right-0 bg-white dark:bg-gray-900 border-t border-slate-100 dark:border-neutral-800 p-4 shadow-xl z-30 lg:hidden">
        <div className="max-w-lg mx-auto space-y-2.5">
          <div className="space-y-1 text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
            <div className="flex justify-between">
              <span>
                {(quantity ?? moq).toLocaleString()} {orderUnit} × {formatPrice(unitPrice)}
              </span>
              <span className="font-semibold text-slate-800 dark:text-neutral-200">{formatPrice(subtotal)}</span>
            </div>
            {quotedOption && (
              <div className="flex justify-between">
                <span>Shipping · {quotedOption.methodName}</span>
                <span className={`font-semibold ${quotedOption.freeShipping ? 'text-emerald-600' : 'text-slate-800 dark:text-neutral-200'}`}>
                  {quotedOption.freeShipping ? 'Free' : formatPrice(quotedOption.price)}
                </span>
              </div>
            )}
            <div className="pt-1 border-t border-slate-100 dark:border-neutral-800 flex justify-between items-baseline">
              <span className="text-xs font-bold text-slate-800 dark:text-neutral-200">{quotedOption ? 'Total (goods + shipping)' : 'Total excluding separate shipping'}</span>
              <span className="text-lg font-black text-primary">{formatPrice(orderTotal)}</span>
            </div>
          </div>

          <Button
            onClick={handlePlaceOrder}
            disabled={submitting || outOfStock || !validQuantity || !selectedAddressId || !validVariant || !paymentMethod || !!quote?.loading || (!shippingMethodId && !acceptSeparateShipping) || (basisReviewRequired&&!basisReviewAccepted) || !usableReviewedBasis || !usableReviewedVariant || (variantReviewRequired&&!variantReviewAccepted)}
            className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md disabled:opacity-50"
          >
            {submitting ? 'Placing Order…' : outOfStock ? 'Out of Stock' : 'Place Order'}
          </Button>

          {submitError && (
            <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-100 rounded-xl p-2.5 leading-relaxed">
              {submitError}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

export default BuyNowPage
