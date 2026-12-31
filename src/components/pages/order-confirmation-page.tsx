'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
import type {RecordedPurchaseBasis} from '@/lib/recorded-purchase-basis'
import { useWebLocale } from '@/lib/web-locale'
import { useAuthStore } from '@/store/auth-store'
import {
  Check, Truck, Package, AlertCircle, ShoppingBag
} from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'

/**
 * REAL order confirmation — renders the order that was actually created
 * server-side (GET /api/orders/[id]). No hardcoded items, totals or dates.
 * Without an orderId there is nothing to confirm — an honest empty state is
 * shown instead of demo content. Payment status is shown verbatim (orders
 * start UNPAID and are never shown as paid without a verified payment).
 */

interface ApiItem {
  id: string
  quantity: number
  unitPrice: number
  totalPrice: number
  pickingIdentity?:{evidence:string;productName:string;variantLabel:string|null;recordedSku:string|null}|null
  purchaseBasis?:RecordedPurchaseBasis|null
  product?: { id: string; name: string; thumbnailUrl?: string | null; unit?: string | null } | null
}

interface ApiSubOrder {
  id: string
  subtotal: number
  shippingCost: number|null
  shippingMethodName?:string|null
  status: string
  estimatedDelivery?: string | null
  supplier?: { companyName?: string } | null
  items: ApiItem[]
}

interface ApiOrder {
  id: string
  orderNumber: string
  totalAmount: number
  paymentStatus: string
  placedAt: string
  payments?: {id:string;method:string;amount:number;walletDebitEvidence?:{source:string;orderId:string;paymentId:string;walletTransactionId:string;amount:number;currency:string;recordedAt:string}|null}[]
  subOrders: ApiSubOrder[]
}

export function OrderConfirmationPage({ pageParams: _pageParams }: { pageParams?: Record<string, string> }) {
  const stored=useNavigationStore(s=>s.pageParams)
  const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null)
  const params=_pageParams||stored||{}
  const id=params.orderId||params.id||''
  return <Confirmed key={JSON.stringify([owner,id])} orderId={id}/>
}
function Confirmed({orderId}:{orderId:string}){
  const {navigate}=useNavigationStore(),{language}=useWebLocale()
  const w=(en:string,bn:string)=>language==='bn'?bn:en
  const bdt=new Intl.NumberFormat(language==='bn'?'bn-BD':'en-BD',{style:'currency',currency:'BDT',minimumFractionDigits:2,maximumFractionDigits:2})
  const formatPrice=(n:number)=>bdt.format(n)
  const [order, setOrder] = useState<ApiOrder | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadOrder = useCallback(async () => {
    if (!orderId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, { credentials: 'include', cache:'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || json.data?.id!==orderId) {
        setError(json?.error || `Could not load the order (HTTP ${res.status})`)
        setOrder(null)
        return
      }
      setOrder(json.data as ApiOrder)
    } catch {
      setError('Network error while loading the order. Check your connection and retry.')
      setOrder(null)
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    loadOrder()
  }, [loadOrder])

  // ─── No order reference — honest empty state, never demo content ───
  if (!orderId) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center text-slate-900 dark:text-neutral-100">
        <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-card flex items-center justify-center mb-4">
          <ShoppingBag className="h-8 w-8 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
        </div>
        <h1 className="text-lg font-black text-slate-900 dark:text-neutral-100">No order to confirm</h1>
        <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs leading-relaxed">
          This screen shows the details of an order you have placed. Place an order
          first and its real details will appear here.
        </p>
        <div className="mt-6 space-y-2 w-full max-w-xs">
          <Button
            onClick={() => navigate('orders')}
            className="w-full bg-primary hover:bg-primary/90 text-white font-bold text-xs h-12 rounded-2xl shadow-md"
          >
            View My Orders
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate('home')}
            className="w-full bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-11 rounded-2xl"
          >
            {w('Continue sourcing','কেনাকাটা চালিয়ে যান')}
          </Button>
        </div>
      </div>
    )
  }

  // ─── Loading — the standard page loader ───
  if (loading) {
    return <PageLoader />
  }

  // ─── Real error — surfaced verbatim ───
  if (error || !order) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center text-slate-900 dark:text-neutral-100">
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3 max-w-sm w-full text-left" role="alert">
          <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-red-700">{error || 'Order not found.'}</p>
            <Button
              onClick={loadOrder}
              className="mt-2.5 h-9 px-4 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl"
            >
              Retry
            </Button>
          </div>
        </div>
        <Button
          variant="outline"
          onClick={() => navigate('orders')}
          className="mt-4 bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold text-xs h-11 rounded-2xl"
        >
          Go to My Orders
        </Button>
      </div>
    )
  }

  const subOrders = Array.isArray(order.subOrders) ? order.subOrders : []
  const paymentStatus = (order.paymentStatus || '').toUpperCase()
  const isPaid=paymentStatus==='PAID'
  const payments=order.payments??[]
  const matched=payments.flatMap(p=>{
    const d=p.walletDebitEvidence
    return p.method==='wallet'&&d?.source==='wallet_ledger'&&d.orderId===order.id&&d.paymentId===p.id&&d.amount===p.amount&&d.currency==='BDT'&&d.walletTransactionId?[d]:[]
  })
  const hasWallet=payments.some(p=>p.method==='wallet')
  const number=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD',{maximumFractionDigits:6})
  const date=(raw:string|null|undefined)=>{
    if(!raw)return null
    const d=new Date(raw);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{dateStyle:'medium',timeZone:'Asia/Dhaka'}).format(d):null
  }
  function unit(value:string){
    const words:Record<string,[string,string]>={pcs:['pcs','পিস'],dozen:['dozen','ডজন'],kg:['kg','কেজি'],carton:['cartons','কার্টন'],box:['boxes','বাক্স'],set:['sets','সেট'],bundle:['bundles','বান্ডিল']}
    return words[value]?w(...words[value]):value
  }
  function statusLabel(s:string){
    const names:Record<string,[string,string]>={pending:['Pending','অপেক্ষমাণ'],confirmed:['Confirmed','নিশ্চিত'],processing:['Processing','প্রক্রিয়াধীন'],shipped:['Shipped','পাঠানো হয়েছে'],delivered:['Delivered','পৌঁছে দেওয়া হয়েছে'],cancelled:['Cancelled','বাতিল']}
    return names[s]?w(...names[s]):s||w('Not recorded','নথিভুক্ত নেই')
  }

  return (
    <div className="min-h-screen bg-background pb-20 md:pb-10 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs text-center md:hidden">
        <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
      </header>

      <main className="px-4 md:px-6 py-6 md:py-10 space-y-6 md:space-y-8 max-w-lg mx-auto lg:max-w-2xl">
        {/* Success Icon & Heading */}
        <div className="text-center space-y-3">
          <div className="w-20 h-20 rounded-full bg-primary text-white flex items-center justify-center mx-auto shadow-lg shadow-primary/20">
            <div className="w-12 h-12 rounded-full border-2 border-white flex items-center justify-center">
              <Check className="h-7 w-7 stroke-[3]" />
            </div>
          </div>

          <div>
            <h1 className="text-2xl md:text-3xl font-black text-slate-900 dark:text-neutral-100 tracking-tight">{w('Order recorded','অর্ডার নথিভুক্ত হয়েছে')}</h1>
            <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 max-w-xs mx-auto mt-1.5 leading-relaxed">
              {w('Order reference: ','অর্ডার রেফারেন্স: ')}<span className="font-bold text-slate-700 dark:text-neutral-300">#{order.orderNumber}</span>

            </p>
          </div>
        </div>

        {/* Order Details Card */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 shadow-2xs overflow-hidden divide-y divide-slate-100 dark:divide-neutral-800">
          {/* Header Strip */}
          <div className="p-4 bg-slate-50 dark:bg-background/70 flex justify-between items-center">
            <div>
              <span className="block text-xs text-muted-foreground">{w('Order number','অর্ডার নম্বর')}</span>
              <span className="break-all text-sm font-bold">{order.orderNumber}</span>
            </div>
            <div className="text-end"><span className="block text-xs text-muted-foreground">{w('Recorded shipments','নথিভুক্ত চালান')}</span><strong>{number(subOrders.length)}</strong></div>
          </div>

          {/* Payment Status — real, never faked as paid */}
          <div className="p-4 flex items-center gap-2.5">
            <Package className="h-4 w-4 text-slate-600 dark:text-neutral-400 dark:text-neutral-500 shrink-0" />
            <div>
              <span className="text-xs font-bold text-slate-900 dark:text-neutral-100 block">
                {w('Recorded payment status: ','নথিভুক্ত পেমেন্ট অবস্থা: ')}<span className={isPaid ? 'text-emerald-600 uppercase' : 'text-amber-600 uppercase'}>{paymentStatus || 'UNKNOWN'}</span>
              </span>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-0.5">
                {matched.length ? w('The original wallet debit is recorded below. It is not a bank transfer or proof of current net payment after refunds.','মূল ওয়ালেট কর্তনের নথি নিচে দেওয়া আছে। এটি ব্যাংক লেনদেন বা ফেরতের পর নিট পরিশোধের প্রমাণ নয়।')
                  : hasWallet ? w('No matching original wallet debit can be confirmed from the saved records. Do not pay again based on this page.','সংরক্ষিত নথি থেকে মূল ওয়ালেট কর্তন নিশ্চিত করা যাচ্ছে না। এই পাতার ভিত্তিতে আবার পরিশোধ করবেন না।')
                  : w('This is the order’s recorded payment status, not independent proof of a transfer. Check the payment record before taking action.','এটি অর্ডারের নথিভুক্ত পেমেন্ট অবস্থা, টাকা স্থানান্তরের আলাদা প্রমাণ নয়। পদক্ষেপের আগে পেমেন্টের নথি দেখুন।')}
              </p>
              {matched.map(d=><p key={d.paymentId} className="mt-2 break-all text-xs font-semibold">{w('Original wallet debit: ','মূল ওয়ালেট কর্তন: ')}{formatPrice(d.amount)} · {d.walletTransactionId}</p>)}
            </div>
          </div>

          <section className="min-w-0 space-y-3 p-4"><h2 className="font-semibold">{w('Shipments and original items','চালান ও অর্ডারকালীন পণ্য')}</h2>
            {!subOrders.length&&<p className="text-sm text-muted-foreground">{w('No shipment recorded.','কোনো চালান নথিভুক্ত নেই।')}</p>}
            {subOrders.map(so=><article key={so.id} className="grid min-w-0 gap-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-semibold">{so.supplier?.companyName||w('Supplier name unavailable','সরবরাহকারীর নাম পাওয়া যায়নি')}</h3>
              <p className="break-all text-xs text-muted-foreground">{w('Shipment: ','চালান: ')+so.id}</p></div>
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">{statusLabel(so.status)}</span></div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt>{w('Freight recorded','নথিভুক্ত পরিবহন ভাড়া')}</dt><dd>{typeof so.shippingCost==='number'?formatPrice(so.shippingCost):w('Not quoted separately on this record','এই নথিতে ভাড়া উল্লেখ নেই')}</dd>
                {so.shippingMethodName&&<><dt>{w('Method','পদ্ধতি')}</dt><dd className="break-words">{so.shippingMethodName}</dd></>}
                <dt>{w('Delivery estimate','পৌঁছানোর আনুমানিক তারিখ')}</dt><dd>{date(so.estimatedDelivery)||w('Not recorded','নথিভুক্ত নেই')}</dd>
              </dl>
              <ul className="grid gap-2">{(so.items??[]).map(item=>{
                const identity=item.pickingIdentity?.evidence==='order_time'?item.pickingIdentity:null,basis=item.purchaseBasis
                const qty=number(item.quantity)
                const units=!basis?null:(basis.bundleSize!==null&&basis.bundleSize>1
                  ?unit('bundle')+' ('+number(basis.bundleSize)+' '+unit(basis.baseUnit)+')':unit(basis.unit))
                return <li key={item.id} className="grid min-w-0 gap-1 border-t pt-2 text-sm">
                  <strong className="[overflow-wrap:anywhere]">{identity?.productName||w('Original product name not recorded','অর্ডারকালীন পণ্যের নাম নথিভুক্ত নেই')}</strong>
                  {identity?.variantLabel&&<span>{identity.variantLabel}</span>}{identity?.recordedSku&&<span className="break-all text-xs">SKU: {identity.recordedSku}</span>}
                  <span>{w('Quantity: ','পরিমাণ: ')+qty+(units?' '+units:' · '+w('Original unit not recorded','অর্ডারকালীন একক নথিভুক্ত নেই'))}</span>
                  <span>{w('Recorded line value: ','নথিভুক্ত সারিমূল্য: ')+formatPrice(item.totalPrice)}</span>
                </li>
              })}</ul>
            </article>)}
          </section>
          <div className="space-y-2 p-4"><div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-semibold">{w('Recorded order total','নথিভুক্ত অর্ডারের মোট')}</span><strong className="text-xl text-primary">{formatPrice(order.totalAmount)}</strong></div>
            <Button variant="link" onClick={()=>navigate('order-receipt',{orderId:order.id})}>{w('Open order statement','অর্ডারের হিসাব দেখুন')}</Button>
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-2.5 pt-2 md:flex md:justify-center md:gap-3 md:space-y-0">
          <Button
            onClick={() => navigate('track-order', { orderId: order.id })}
            className="w-full md:w-auto md:px-8 bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md flex items-center justify-center gap-2"
          >
            <Truck className="h-4 w-4" />
            {w('Track order','অর্ডার অনুসরণ করুন')}
          </Button>

          <Button
            variant="outline"
            onClick={() => navigate('home')}
            className="w-full md:w-auto md:px-8 bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 font-bold h-11 md:h-12 rounded-2xl text-xs"
          >
            {w('Continue sourcing','কেনাকাটা চালিয়ে যান')}
          </Button>
        </div>
      </main>
    </div>
  )
}

export default OrderConfirmationPage
