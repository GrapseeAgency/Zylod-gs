'use client'

import React, { useState, useEffect,useRef } from 'react'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import {formatSettlementBdt} from '@/lib/settlement-display'
import { AccountGate } from '@/components/shared/account-gate'
import { ArrowLeft, Percent, DollarSign, Receipt, CheckCircle2, Calendar, FileText, ShieldCheck, TrendingUp, AlertCircle } from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'
export function CommissionHistoryPage() {
  const { goBack, navigate } = useNavigationStore()
  const { token, isAuthenticated, user } = useAuthStore()
  const formatPrice=formatSettlementBdt

  const [data, setData] = useState<{
    totalGross: number
    totalCommissions: number
    commissionStatus:string
    totalOrderCount:number
    totalShipmentCount:number
    hasMore:boolean
    nextCursor:string|null
    items: Array<{
      id: string
      orderNumber: string
      subOrderNumber: string
      grossAmount: number
      ratePercent: string
      commissionAmount: number
      netPayout: number
      status: string
      date: string
    }>
  }|null>(null)

  const [loading, setLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [loadingMore,setLoadingMore]=useState(false),[moreError,setMoreError]=useState('')
  const generation=useRef(0)

  // Deep links can mount before the boot session probe settles — keep loading briefly.
  useEffect(() => {
    if (isAuthenticated) return
    const t = setTimeout(() => setLoading(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  const isSupplier=isAuthenticated&&user?.userType==='supplier'
  useEffect(()=>{
    if(!isSupplier)return
    const current=++generation.current,controller=new AbortController()
    setLoading(true);setData(null);setLoadError('');setSessionExpired(false);setMoreError('');setLoadingMore(false)
    async function load(){
      try{
        const res=await fetch('/api/finance/commissions',{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{},signal:controller.signal})
        if(current!==generation.current)return
        if(res.status===401||res.status===403){setSessionExpired(true);return}
        const json=await res.json()
        if(!res.ok||!json.data)throw new Error(json.error||'Could not load your recorded order statements.')
        setData(json.data)
      }catch(e){if(current===generation.current&&!controller.signal.aborted)setLoadError(e instanceof Error?e.message:'Could not reach statements.')}
      finally{if(current===generation.current)setLoading(false)}
    }
    load();return()=>{generation.current++;controller.abort()}
  },[isSupplier,user?.id,token])
  async function loadMore(){
    if(!data?.nextCursor||loadingMore)return
    const current=generation.current,cursor=data.nextCursor
    setLoadingMore(true);setMoreError('')
    try{
      const res=await fetch('/api/finance/commissions?cursor='+encodeURIComponent(cursor),{credentials:'include',headers:token?{Authorization:'Bearer '+token}:{}})
      if(current!==generation.current)return
      const json=await res.json()
      if(!res.ok||!json.data)throw new Error(json.error||'Could not load older statements.')
      setData(previous=>previous?{...json.data,items:[...previous.items,...json.data.items.filter((row:{id:string})=>!previous.items.some(p=>p.id===row.id))]}:json.data)
    }catch(e){if(current===generation.current)setMoreError(e instanceof Error?e.message:'Could not load older statements.')}
    finally{if(current===generation.current)setLoadingMore(false)}
  }

  if (sessionExpired) {
    return <AccountGate title="Session expired" message="Your session has ended. Sign in again to view your commission statements." />
  }
  if (!loading && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to view your commission statements"
        message="Recorded order statements show booked shipment values, wallet releases and whether commission evidence exists. Sign in to continue."
        showBecomeSupplier
      />
    )
  }
  if (isAuthenticated && user && user.userType !== 'supplier') {
    return (
      <AccountGate
        title="Supplier accounts only"
        message={`Commission statements belong to supplier accounts — you are signed in as a ${user.userType}.`}
        showBecomeSupplier
      />
    )
  }

  return (
    <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100 pb-24 md:pb-8">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900/95 backdrop-blur-md border-b border-slate-100 dark:border-neutral-800 px-4 md:px-6 py-3 shadow-xs flex items-center justify-between">
        <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100 md:hidden" title="Back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="text-base font-black tracking-tight text-primary">Commission Statements</span>
        <button
          onClick={() => navigate('earnings-dashboard')}
          className="w-8 h-8 rounded-full bg-slate-100 dark:bg-card flex items-center justify-center text-slate-700 dark:text-neutral-300 hover:bg-slate-200"
          title="Earnings"
        >
          <DollarSign className="h-4 w-4" />
        </button>
      </header>

      <main className="max-w-lg mx-auto px-4 py-5 space-y-4 md:space-y-6 lg:max-w-4xl lg:py-8">
        {/* Banner */}
        <div className="bg-gradient-to-br from-slate-100 to-rose-100 dark:from-neutral-900 dark:to-rose-950 rounded-3xl p-5 md:p-8 text-gray-900 dark:text-white shadow-xl space-y-2">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-black/5 dark:bg-gray-900/10 border border-black/10 dark:border-white/20 flex items-center justify-center">
              <Percent className="h-5 w-5 text-rose-600 dark:text-rose-300" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-rose-600 dark:text-rose-300">Recorded commission</span>
              <div className="text-2xl md:text-4xl font-black font-mono mt-0.5">
                {loading?"Loading…":data?.commissionStatus==="not_recorded"?"Not recorded":data?formatPrice(data.totalCommissions):"Unavailable"}
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-neutral-300 pt-1">
            Booked non-cancelled goods and quoted freight may include unpaid or returned shipments. Wallet release is recorded separately; no approved commission charge is recorded.
          </p>
        </div>

        {loadError && (
          <div className="bg-red-50 border border-red-200 rounded-3xl px-4 py-3 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />
            <p className="text-xs font-bold text-red-600">{loadError}</p>
          </div>
        )}

        {data&&<section className="text-sm text-muted-foreground space-y-1"><p>All {data.totalOrderCount} booked orders ({data.totalShipmentCount} non-cancelled shipments): <strong>{formatPrice(data.totalGross)}</strong> gross booked value.</p><p>Showing {data.items.length} of {data.totalOrderCount} recorded orders, dates UTC.</p></section>}
        {/* Ledger */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 shadow-2xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 dark:bg-background border-b border-slate-100 dark:border-neutral-800 flex items-center justify-between text-xs font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500 md:hidden">
            <span>Sub-Order / Date</span>
            <span>Fee / Released to wallet</span>
          </div>

          {loading ? (
            <PageLoader label="Loading Commission Statements…" />
          ) : loadError ? <div className="p-6 text-sm text-muted-foreground">Statement records could not be loaded.</div> : data&&data.items.length > 0 ? (
            <>
              {/* Mobile card list */}
              <div className="divide-y divide-slate-100 dark:divide-neutral-800 md:hidden">
                {data.items.map((item) => (
                  <div key={item.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-neutral-100 block">PO #{item.orderNumber}</span>
                      <span className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block mt-0.5">
                        Gross: {formatPrice(item.grossAmount)} • {new Date(item.date).toLocaleDateString(undefined,{timeZone:"UTC"})}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="font-black font-mono text-rose-600 block">
                        Not recorded
                      </span>
                      <span className="text-[10px] font-bold text-emerald-600 font-mono block">
                        Released: {formatPrice(item.netPayout)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-background text-left text-xs font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                      <th className="py-3 px-5 font-bold">Sub-Order</th>
                      <th className="py-3 px-3 font-bold">Date</th>
                      <th className="py-3 px-3 font-bold text-right">Gross</th>
                      <th className="py-3 px-3 font-bold text-right">Recorded fee</th>
                      <th className="py-3 px-5 font-bold text-right">Released to wallet</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
                    {data.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:bg-background dark:hover:bg-card">
                        <td className="py-3 px-5 font-bold text-slate-900 dark:text-neutral-100">PO #{item.orderNumber}</td>
                        <td className="py-3 px-3 text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{new Date(item.date).toLocaleDateString(undefined,{timeZone:"UTC"})}</td>
                        <td className="py-3 px-3 text-right text-slate-700 dark:text-neutral-300">{formatPrice(item.grossAmount)}</td>
                        <td className="py-3 px-3 text-right font-black font-mono text-rose-600">
                          Not recorded
                        </td>
                        <td className="py-3 px-5 text-right font-bold font-mono text-emerald-600">
                          {formatPrice(item.netPayout)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-slate-400 dark:text-neutral-500 dark:text-neutral-400 space-y-1">
              <Percent className="h-8 w-8 mx-auto text-slate-400 dark:text-neutral-300 stroke-[1.5]" />
              <span className="text-xs font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500 block">No booked order statements</span>
            </div>
          )}
        </div>
        {data?.hasMore&&<Button className="w-full min-h-11" variant="outline" onClick={loadMore} disabled={loadingMore}>{loadingMore?'Loading…':'Load older statements'}</Button>}
        {moreError&&<p role="alert" className="text-sm text-destructive">{moreError}</p>}
      </main>
    </div>
  )
}

export default CommissionHistoryPage
