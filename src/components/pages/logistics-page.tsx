'use client'

import React, { useEffect, useState } from 'react'
import { useNavigationStore } from '@/store/navigation-store'
import { ArrowLeft, Truck, PackageCheck, Warehouse, Globe, ChevronRight } from 'lucide-react'
import { ShippingQuoteForm } from '@/components/shared/shipping-quote-form'

type DeliveryMethod = { id: string; name: string; description: string | null }
type WarehouseRow = { id: string; name: string; city: string | null; district: string | null; addressLine1: string | null; addressLine2: string | null; supplierId: string; companyName: string }

export function LogisticsPage() {
  const navigate = useNavigationStore(s => s.navigate)
  const goBack = useNavigationStore(s => s.goBack)
  const [methods, setMethods] = useState<DeliveryMethod[] | null>(null)
  const [methodError, setMethodError] = useState('')
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([])
  const [warehouseTotal, setWarehouseTotal] = useState(0)
  const [warehouseQuery, setWarehouseQuery] = useState('')
  const [warehouseLoading, setWarehouseLoading] = useState(true)
  const [warehouseError, setWarehouseError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const res = await fetch('/api/delivery-methods', {signal:controller.signal})
        const json = await res.json().catch(() => null)
        if (controller.signal.aborted) return
        if (!res.ok || !json?.success || !Array.isArray(json.data)) throw Error('Unable to load configured method directory.')
        setMethods(json.data)
      } catch (e) { if (!controller.signal.aborted) setMethodError(e instanceof Error ? e.message : 'Unable to load method directory.') }
    })()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setWarehouseLoading(true); setWarehouseError(''); setWarehouses([]); setWarehouseTotal(0)
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/warehouses?q=' + encodeURIComponent(warehouseQuery.trim()), {signal:controller.signal})
        const json = await res.json().catch(() => null)
        if (controller.signal.aborted) return
        if (!res.ok || !json?.success || !Array.isArray(json.data)) throw Error('Unable to load listed warehouses.')
        setWarehouses(json.data); setWarehouseTotal(typeof json.total === 'number' ? json.total : json.data.length)
      } catch (e) { if (!controller.signal.aborted) setWarehouseError(e instanceof Error ? e.message : 'Unable to load listed warehouses.') }
      finally { if (!controller.signal.aborted) setWarehouseLoading(false) }
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [warehouseQuery])

  const links = [
    { title:'My orders', page:'orders', details:'Recorded order and shipment milestones', icon:PackageCheck },
    { title:'Domestic delivery', page:'domestic-shipping', details:'Configured rates and separate arrangements', icon:Truck },
    { title:'International inquiries', page:'international-shipping', details:'No verified cross-border booking or customs service', icon:Globe },
    { title:'Supplier collection points', page:'pickup-point', details:'Explicitly published public locations; not collection reservations', icon:Warehouse },
    { title:'Warehouse directory', page:'warehouse-locator', details:'Supplier-listed locations, not pickup reservations', icon:Warehouse },
  ]
  return <main className="min-h-screen bg-background px-4 md:px-6 py-4 pb-24 md:pb-10 max-w-6xl mx-auto space-y-6">
    <button onClick={goBack} className="min-h-11 px-2 inline-flex items-center gap-2 rounded-lg text-sm font-medium"><ArrowLeft size={18}/> Back</button>
    <header><h1 className="text-2xl md:text-3xl font-bold">Logistics &amp; freight</h1><p className="text-sm text-muted-foreground mt-2">Check configured rates for your destination and weight, view registered supplier locations and review recorded shipment updates. Carrier booking, universal coverage and physical pickup are not verified by these tools.</p></header>
    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Logistics tools">
      {links.map(l => <button key={l.page} onClick={() => navigate(l.page)} className="min-w-0 text-left p-4 rounded-xl border border-border bg-card space-y-2 focus-visible:outline-primary"><l.icon size={20} className="text-primary"/><p className="font-semibold text-sm">{l.title}</p><p className="text-xs text-muted-foreground">{l.details}</p></button>)}
    </section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Shipping rate calculator</h2><ShippingQuoteForm /></section>
    <section className="space-y-3"><div><h2 className="text-lg font-semibold">Configured method directory</h2><p className="text-sm text-muted-foreground">An operator-listed method is not a confirmed carrier booking. Use the quote calculator to see the applicable configured rate and estimate, if any.</p></div>
      {methodError ? <p role="alert" className="text-sm text-destructive">{methodError}</p> : methods === null ? <p role="status" className="text-sm text-muted-foreground">Loading listed methods…</p> : methods.length === 0 ? <p className="text-sm text-muted-foreground">No generic methods are published. The zone rate book is configured separately.</p> : <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {methods.map(m => <li key={m.id} className="min-w-0 bg-card border rounded-xl p-4"><p className="font-medium break-words">{m.name}</p>{m.description && <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap break-words">Listed details: {m.description}</p>}</li>)}
      </ul>}
    </section>
    <section className="space-y-3" aria-label="Listed supplier warehouse locations">
      <div><h2 className="text-lg font-semibold">Listed supplier warehouse locations</h2><p className="text-sm text-muted-foreground">These active locations belong to listed approved suppliers. Location-specific sellable stock, pickup availability and shipment assignment are not promised by this directory.</p></div>
      <label className="block text-sm font-medium">Search warehouse names, locations or company
        <input value={warehouseQuery} onChange={e => setWarehouseQuery(e.target.value)} maxLength={120} className="mt-1 block w-full min-h-11 px-3 bg-card border border-border rounded-lg" placeholder="Warehouse or district"/>
      </label>
      {warehouseLoading ? <p role="status" className="text-sm text-muted-foreground">Loading listed locations…</p> : warehouseError ? <p role="alert" className="text-sm text-destructive">{warehouseError}</p> : warehouses.length === 0 ? <p className="text-sm text-muted-foreground">No listed locations match this search.</p> : <>
        <p className="text-sm text-muted-foreground">Showing {warehouses.length} of {warehouseTotal} matching locations</p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">{warehouses.map(w => <li key={w.id} className="min-w-0 bg-card border border-border rounded-xl p-4 space-y-2"><p className="font-semibold break-words">{w.name}</p><p className="text-sm text-muted-foreground break-words">{[w.addressLine1,w.addressLine2,w.city,w.district].filter(Boolean).join(', ')}</p><button className="min-h-11 text-primary text-sm font-medium flex items-center gap-2 text-left break-words" onClick={() => navigate('supplier-storefront',{supplierId:w.supplierId})}>{w.companyName}<ChevronRight size={16} className="shrink-0"/></button></li>)}</ul>
      </>}
    </section>
  </main>
}

export default LogisticsPage
