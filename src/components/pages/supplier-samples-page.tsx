'use client'

/**
 * SupplierSamplesPage — the seller side of the sample rail (Task 90):
 * incoming sample requests for THIS supplier's products, with the real
 * state machine actions (record shipment with its declared value; cancel while
 * unshipped), the buyer's real display name, and the immutable creation-time
 * address snapshot. The seller console joins its token-gated seller:<id>
 * room — a new request lands a 'sample:new' tap that refreshes the queue
 * live; otherwise the 30s poll degrades honestly.
 */

import {SampleEvidence,sampleAddressEvidenceText,sampleQuantityLabel,type SampleEvidenceData} from '@/components/shared/sample-evidence'
import {useWebLocale} from '@/lib/web-locale'
import {useServiceHistory,ServiceHistoryControls,ServiceHistoryPageControls,serviceHistoryFilters,type ServiceHistoryFilters} from '@/components/shared/use-service-history'
import {exactNonNegativePurchaseQuantity} from '@/lib/purchase-quantity'
import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import { useRealtimeRoom } from '@/hooks/use-realtime-room'
import { toast } from 'sonner'
import { ArrowRight, PackageOpen, RefreshCw, Truck, Trash2, MapPin } from 'lucide-react'

interface SupplierSampleRow extends SampleEvidenceData {
  id: string
  quantity: number
  status: 'requested' | 'shipped' | 'delivered' | 'cancelled'
  samplePrice: number
  createdAt: string
  updatedAt: string
  product: { id: string; name: string; slug: string; thumbnail: string | null; unit: string; basePrice: number } | null
  buyerName: string | null
  shippingAddress: Record<string, string | null> | null
  fromSnapshot: boolean
}

interface SampleStats {
  total: number
  requested: number
  shipped: number
  delivered: number
  cancelled: number
}

const STATUS_STYLES: Record<string, string> = {
  requested: 'bg-amber-100 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-900/60',
  shipped: 'bg-primary/5 text-primary border-primary/30',
  delivered: 'bg-green-100 text-green-800 dark:text-green-200 border-green-200 dark:border-green-900/60',
  cancelled: 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700',
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function SupplierSamplesPage(){
  const params=useNavigationStore(s=>s.pageParams)
  const {user,isAuthenticated}=useAuthStore()
  const owner=user?.userType==='supplier'?user.id:null
  const seed=serviceHistoryFilters(params.sampleId??'',params.productId??'')
  return <SellerSampleHistory key={JSON.stringify([owner,seed])} owner={owner} authenticated={isAuthenticated} seed={seed}/>
}
function SellerSampleHistory({owner,authenticated:isAuthenticated,seed}:{owner:string|null;authenticated:boolean;seed:ServiceHistoryFilters}){
  const {t}=useWebLocale()
  const navigate=useNavigationStore(s=>s.navigate)
  const [sellerId,setSellerId]=useState('')
  const history=useServiceHistory<SupplierSampleRow,SampleStats>('/api/supplier/samples',owner,seed)
  const {rows:samples,stats,loading,refreshing,error,needsAuth:needsProfile}=history
  const [busyId,setBusyId]=useState<string|null>(null)
  const selectedRef=useRef<HTMLDivElement|null>(null)
  useEffect(()=>{if(seed.recordId&&!loading&&selectedRef.current){selectedRef.current.scrollIntoView({block:'center'});selectedRef.current.focus()}},[seed.recordId,loading])
  const [shipDialog,setShipDialog]=useState<SupplierSampleRow|null>(null)
  const [shipPrice,setShipPrice]=useState('')
  const [shipError,setShipError]=useState('')
  const [shipping,setShipping]=useState(false)

  // Session seller room id — from the real profile projection (no fabrication;
  // the same projection the seller order console uses).
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        if(!owner)return
        const res = await fetch('/api/profile/me', { credentials: 'include' })
        if (!res.ok) return // signed out → no live feed, honest
        const data = await res.json()
        const id = data?.data?.supplierProfile?.id
        if (!cancelled && typeof id === 'string' && id.length > 0) setSellerId(id)
      } catch {
        /* profile fetch failed — live feed stays off, list still works */
      }
    })()
    return () => { cancelled = true }
  },[owner])

  // Live taps on the supplier's own token-gated seller room (Task 90):
  // a buyer's new request ('sample:new') or a status change ('sample:status')
  // refreshes this queue instantly — polling is only the degradation path.
  const lastEventRef = useRef('')
  useRealtimeRoom(sellerId ? [`seller:${sellerId}`] : [], {
    onEvent: (message) => {
      const key = `${message.event}:${message.receivedAt.getTime()}`
      if (key === lastEventRef.current) return
      lastEventRef.current = key
      if (message.event === 'sample:new') {
        toast(t('New sample request'),{description:t(history.loadedPages>1?'Refresh the latest page to review new requests.':'The latest page is refreshing.')})
        void history.refreshLatest()
      } else if (message.event === 'sample:status') {
        void history.refreshLatest()
      }
    },
  })

  const cancel = async (s: SupplierSampleRow) => {
    setBusyId(s.id)
    try {
      const res = await fetch(`/api/samples/${s.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        toast.error(json?.error || `Failed to cancel (HTTP ${res.status})`)
        return
      }
      toast.success('Sample request cancelled — the buyer has been notified')
      void history.reloadRecord(s.id)
    } catch {
      toast.error('Network error while cancelling')
    } finally {
      setBusyId(null)
    }
  }

  const openShip = (s: SupplierSampleRow) => {
    setShipDialog(s)
    setShipPrice("")
    setShipError('')
  }

  const submitShip = async () => {
    if (!shipDialog) return
    const entered=shipPrice.trim().length>0
    const price=entered?exactNonNegativePurchaseQuantity(shipPrice):null
    if(entered&&(price===null||price>100000)){
      setShipError(t('Enter an exact non-negative BDT declared value, up to 100000.'))
      return
    }
    setShipping(true)
    setShipError('')
    try {
      const body: Record<string, unknown> = { action: 'ship' }
      if(price!==null)body.samplePrice=price
      const res = await fetch(`/api/samples/${shipDialog.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        setShipError(json?.error || `Failed to ship (HTTP ${res.status})`)
        return
      }
      toast.success('Marked shipped — the buyer has been notified')
      setShipDialog(null)
      void history.reloadRecord(shipDialog.id)
    } catch {
      setShipError('Network error while shipping')
    } finally {
      setShipping(false)
    }
  }

  if(!owner||(!loading&&!isAuthenticated)) {
    return <AccountGate title="Sign in as a supplier to view sample requests" message="Sample requests are tied to your supplier account. Sign in to continue." showBecomeSupplier />
  }

  return (
    <div className="max-w-[1280px] mx-auto space-y-4 px-4 py-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('supplier-dashboard')} className="text-muted-foreground hover:text-primary">
            <ArrowRight className="h-4 w-4 mr-1 rotate-180" /> Dashboard
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{t("Sample Requests")}</h1>
            <p className="text-muted-foreground text-sm">Buyers trying your products before bulk cartons</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={()=>void history.refresh()} disabled={refreshing} className="text-muted-foreground min-h-11">
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="sr-only">Refresh</span>
        </Button>
      </div>

      {needsProfile ? (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 p-6 text-center">
          <p className="font-semibold text-amber-900 dark:text-amber-100">Seller sign-in required</p>
          <p className="text-sm text-amber-800 dark:text-amber-200 mt-1">Sample requests are tied to your supplier account.</p>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{t('Counts cover your full recorded sample history before filters.')}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs" data-sample-global-stats>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Total</span><span className="font-semibold tabular-nums">{stats?.total ?? '…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Awaiting shipment</span><span className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">{stats?.requested ?? '…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Shipped</span><span className="font-semibold tabular-nums text-primary">{stats?.shipped ?? '…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Delivered</span><span className="font-semibold tabular-nums text-green-700 dark:text-green-300">{stats?.delivered ?? '…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Cancelled</span><span className="font-semibold tabular-nums">{stats?.cancelled ?? '…'}</span></span>
          </div>

          <ServiceHistoryControls kind="sample" filters={history.filters} onApply={history.setFilters} statuses={['requested','shipped','delivered','cancelled']}/>
          {error && <div role="alert" className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</div>}

          {loading ? (
            <div className="space-y-3">
              {[0, 1].map((i) => <div key={i} className="h-24 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : samples.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <div className="flex justify-center mb-2"><PackageOpen className="h-8 w-8 text-muted-foreground/40" /></div>
              <p className="font-medium">{t(history.filters.recordId||history.filters.parentId||history.filters.status?"No matching sample requests":"No sample requests yet")}</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
                {t("Review actual buyer sample requests and recorded delivery details.")}
              </p>
            </div>
          ) : (
            <div className="rounded-lg border divide-y">
              {samples.map((s) => (
                <div key={s.id} data-testid="sample-request-row" data-sample-id={s.id} ref={seed.recordId===s.id?selectedRef:undefined} tabIndex={seed.recordId===s.id?-1:undefined} className={`p-3 ${seed.recordId===s.id?"bg-muted/40":""}`}>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="h-14 w-14 rounded-md overflow-hidden bg-muted shrink-0 flex items-center justify-center">
                        {s.product?.thumbnail ? (
                          <img src={s.product.thumbnail} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <PackageOpen className="h-5 w-5 text-muted-foreground/40" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-sm break-words">{s.requestedItem?.productName??s.product?.name??t('Product unavailable')}</p>
                          <Badge variant="outline" className={`text-[10px] capitalize ${STATUS_STYLES[s.status]}`}>{s.status}</Badge>

                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {s.buyerName || 'A buyer'} · {fmtDate(s.createdAt)}
                        </p>
                        <p className="text-xs text-muted-foreground break-all">{t('Sample reference')}: {s.id}</p>
                        {(s.requestedItem?.productId??s.product?.id)&&<p className="text-xs text-muted-foreground break-all">{t('Product reference')}: {s.requestedItem?.productId??s.product?.id}</p>}
                        <SampleEvidence sample={s}/>
                        {s.shippingAddress ? (
                          <p className="text-[11px] text-muted-foreground mt-1 flex items-start gap-1">
                            <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                            <span>
                              {s.shippingAddress.contactName ? `${s.shippingAddress.contactName} — ` : ''}
                              {s.shippingAddress.addressLine1}
                              {s.shippingAddress.city ? `, ${s.shippingAddress.city}` : ''}
                              {s.shippingAddress.contactPhone ? ` · ${s.shippingAddress.contactPhone}` : ''}
                              <span className="block">{t(sampleAddressEvidenceText(s.addressEvidence))}</span>
                            </span>
                          </p>
                        ) : (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">No address attached — agree delivery with the buyer.</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {s.status === 'requested' && (
                        <>
                          <Button size="sm" className="min-h-11 text-xs" disabled={busyId === s.id} onClick={() => openShip(s)}>
                            <Truck className="h-3.5 w-3.5 mr-1" /> Ship
                          </Button>
                          <Button variant="outline" size="sm" className="min-h-11 text-xs text-red-600 hover:text-red-700" disabled={busyId === s.id} onClick={() => void cancel(s)}>
                            <Trash2 className="h-3.5 w-3.5 mr-1" /> Cancel
                          </Button>
                        </>
                      )}
                      {s.status === 'shipped' && (
                        <span className="inline-flex items-center text-[11px] text-primary"><Truck className="h-3.5 w-3.5 mr-1" />awaiting buyer confirmation</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <ServiceHistoryPageControls kind="sample" loaded={samples.length} page={history.page} loadingMore={history.loadingMore} refreshing={history.refreshing} onMore={()=>void history.loadMore()} loadedPages={history.loadedPages} lastUpdated={history.lastUpdated}/>

        </>
      )}

      <Dialog open={shipDialog !== null} onOpenChange={(v) => { if (!v) setShipDialog(null) }}>
        <DialogContent className="sm:max-w-sm max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Record sample shipment")}</DialogTitle>
            <DialogDescription>
              {shipDialog?.product?.name ? `${shipDialog.product.name} — ${sampleQuantityLabel(shipDialog)}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ship-price">{t("Declared value (BDT, optional)")}</Label>
              <Input id="ship-price" inputMode="decimal" value={shipPrice} onChange={(e) => setShipPrice(e.target.value)} placeholder={t("Leave blank if not declared")} aria-describedby="sample-ship-value-help" aria-invalid={Boolean(shipPrice.trim()) && (exactNonNegativePurchaseQuantity(shipPrice)===null || (exactNonNegativePurchaseQuantity(shipPrice)??0)>100000)} />
              <p id="sample-ship-value-help" className="text-xs text-muted-foreground">{t("Leave blank if no value was declared. Enter zero only for an actual declared zero. This does not record payment, mean a free sample or book a courier.")}</p>
            </div>
            {shipError && <p className="text-sm text-red-600" role="alert">{shipError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShipDialog(null)}>Back</Button>
            <Button onClick={() => void submitShip()} disabled={shipping}>{shipping ? 'Shipping…' : 'Record shipped'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
