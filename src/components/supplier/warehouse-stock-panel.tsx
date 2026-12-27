'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, RefreshCw, Search, ChevronLeft, ChevronRight } from 'lucide-react'

type Warehouse = { id: string; name: string; isActive: boolean }
type Sku = {
  productId: string; variantId: string | null; productName: string; variantLabel: string | null; sku: string | null
  unit: string; bundleSize: number | null; listingActive: boolean; listingApproved: boolean
  aggregateQuantity: number; inventoryRevision: number; allocationRevision: number | null
  status: 'current' | 'unrecorded' | 'needs_reconciliation' | 'aggregate_mismatch'
  lastReconciledAt: string | null; lastReconciledQuantity: number | null
  lastRecordedUnallocated: number | null; currentUnallocatedQuantity: number | null
  varianceFromLastCount: number | null
  locations: Array<{ warehouseId: string; name: string; active: boolean; lastRecordedQuantity: number | null; currentQuantity: number | null }>
}
type Page = { items: Sku[]; warehouses: Warehouse[]; nextCursor: string | null; locationScope: string }
const keyOf = (row: Sku) => row.productId + ':' + (row.variantId ?? 'base')
const labels = { current: 'Reconciled', unrecorded: 'Not counted', needs_reconciliation: 'Recount required', aggregate_mismatch: 'Aggregate mismatch' }
const color = { current: 'text-emerald-700 bg-emerald-50 dark:text-emerald-200 dark:bg-emerald-950/30',
  unrecorded: 'text-slate-600 bg-slate-100 dark:text-slate-300 dark:bg-slate-800',
  needs_reconciliation: 'text-amber-800 bg-amber-50 dark:text-amber-200 dark:bg-amber-950/30',
  aggregate_mismatch: 'text-red-700 bg-red-50 dark:text-red-200 dark:bg-red-950/30' }
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const qty = (value: string) => {
  if (value.trim() === '' || !/^\d+(?:\.\d{0,2})?$/.test(value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? Math.round(n * 100) : null
}

export function WarehouseStockPanel({ token }: { token: string | null }) {
  const [page, setPage] = useState<Page | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [draftQuery, setDraftQuery] = useState('')
  const [query, setQuery] = useState('')
  const [cursors, setCursors] = useState<Array<string | null>>([null])
  const [selected, setSelected] = useState<Sku | null>(null)
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [unallocated, setUnallocated] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [scopeAtSelection, setScopeAtSelection] = useState('')
  const currentCursor = cursors[cursors.length - 1]
  const load = useCallback(async (after: string | null, search: string, signal?: AbortSignal) => {
    setLoading(true); setError('')
    try {
      if (!token) throw new Error('Sign in as a supplier to reconcile stock.')
      const params = new URLSearchParams({ limit: '15' })
      if (search) params.set('q', search)
      if (after) params.set('after', after)
      const res = await fetch('/api/supplier/warehouse-stock?' + params, {
        credentials: 'include', headers: { Authorization: 'Bearer ' + token }, signal,
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !Array.isArray(json.data?.items)) throw new Error(json?.error || 'Could not load warehouse SKU counts.')
      if (!signal?.aborted) setPage(json.data)
    } catch (e) {
      if (!signal?.aborted) { setError(e instanceof Error ? e.message : 'Could not load warehouse SKU counts.'); setPage(null) }
    } finally { if (!signal?.aborted) setLoading(false) }
  }, [token])
  useEffect(() => {
    const controller = new AbortController()
    setSelected(null); setFormError('')
    void load(currentCursor, query, controller.signal)
    return () => controller.abort()
  }, [currentCursor, query, load])

  const active = page?.warehouses.filter(w => w.isActive) ?? []
  const choose = (row: Sku) => {
    setSelected(row); setScopeAtSelection(page?.locationScope ?? '')
    // Do not pre-fill guesses from stale stock or infer new warehouse counts.
    // A current declaration may be edited; stale/unrecorded fields are blank.
    const current = row.status === 'current'
    setCounts(Object.fromEntries(active.map(w => {
      const n = row.locations.find(l => l.warehouseId === w.id)?.currentQuantity
      return [w.id, current && n !== null && n !== undefined ? String(n) : '']
    })))
    setUnallocated(current && row.currentUnallocatedQuantity != null ? String(row.currentUnallocatedQuantity) : '')
    setReason(''); setFormError(''); setNotice('')
  }
  const units = active.map(w => qty(counts[w.id] ?? ''))
  const unallocatedTicks = qty(unallocated)
  const complete = units.every(n => n != null) && unallocatedTicks != null
  const enteredTicks = units.reduce<number>((sum, n) => sum + (n ?? 0), unallocatedTicks ?? 0)
  const requiredTicks = Math.round((selected?.aggregateQuantity ?? 0) * 100)
  const exact = complete && enteredTicks === requiredTicks
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected || !page || !token || saving || !exact || reason.trim().length < 5) return
    if (scopeAtSelection !== page.locationScope) { setFormError('Warehouse locations changed. Refresh and select the SKU again.'); return }
    setSaving(true); setFormError(''); setNotice('')
    try {
      const res = await fetch('/api/supplier/warehouse-stock', { method: 'PATCH', credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ reason: reason.trim(), updates: [{
          productId: selected.productId, variantId: selected.variantId, inventoryRevision: selected.inventoryRevision,
          allocationRevision: selected.allocationRevision, locationScope: scopeAtSelection,
          unallocatedQuantity: (unallocatedTicks ?? 0) / 100,
          locations: active.map((w, i) => ({ warehouseId: w.id, quantity: (units[i] ?? 0) / 100 })),
        }] }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        setFormError(json?.error ?? 'Unable to save these counts. Refresh and review the current stock.')
        // A conflict is never resubmitted automatically using a new version.
        return
      }
      setSelected(null); setNotice('Counts saved against the current marketplace stock. No warehouse shipment or pickup was reserved.')
      await load(currentCursor, query)
    } catch { setFormError('Network error. Refresh to check whether your count was saved before trying again.') }
    finally { setSaving(false) }
  }
  const refresh = () => { setSelected(null); setFormError(''); setNotice(''); void load(currentCursor, query) }

  return <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 md:p-5 space-y-4" aria-label="Warehouse SKU stock reconciliation">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">Reconcile SKU stock by location</h2>
        <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">Record how current sellable units are distributed. Counts plus explicitly unallocated stock must equal the SKU's marketplace total. A stock change requires a new count; this is not a pickup reservation or shipment assignment.</p>
      </div>
      <button type="button" disabled={loading || saving} onClick={refresh} className="min-h-11 inline-flex items-center gap-1 rounded-lg px-3 text-sm border border-gray-200 dark:border-gray-700 disabled:opacity-50"><RefreshCw size={15} /> Refresh counts</button>
    </header>
    <form className="flex flex-col sm:flex-row gap-2" onSubmit={e => { e.preventDefault(); setQuery(draftQuery.trim()); setCursors([null]); setSelected(null); if (draftQuery.trim() === query && currentCursor === null) void load(null, query) }}>
      <label className="sr-only" htmlFor="warehouse-stock-search">Search products or SKUs</label>
      <input id="warehouse-stock-search" value={draftQuery} maxLength={100} onChange={e => setDraftQuery(e.target.value)} placeholder="Search product or SKU" className="min-h-11 rounded-lg border dark:border-gray-700 bg-transparent px-3 min-w-0 flex-1 text-sm" />
      <button disabled={saving} className="min-h-11 rounded-lg border dark:border-gray-700 px-3 inline-flex gap-1 items-center justify-center text-sm"><Search size={15} /> Search</button>
    </form>
    {notice && <p role="status" className="flex items-start gap-2 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="shrink-0" size={16} />{notice}</p>}
    {error && <p role="alert" className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300"><AlertTriangle className="shrink-0" size={16} />{error}</p>}
    {loading ? <p role="status" className="text-sm text-gray-500 py-4">Loading inventory…</p> : page && <>
      {page.items.length === 0 ? <p className="text-sm text-gray-500 py-2">No matching SKUs. Add a listing first or change the search.</p> :
        <ul className="divide-y divide-gray-100 dark:divide-gray-800 border rounded-xl dark:border-gray-800">
          {page.items.map(row => <li key={keyOf(row)} className="p-3 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium break-words">{row.productName}{row.variantLabel ? ' · ' + row.variantLabel : ''}</p>
              {row.sku && <p className="text-xs text-gray-500 break-all">SKU {row.sku}</p>}
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">Marketplace stock: <strong>{fmt(row.aggregateQuantity)} {row.bundleSize && row.bundleSize > 1 ? 'bundles' : row.unit}</strong> {!row.listingActive || !row.listingApproved ? '· not published' : ''}</p>
              <span className={'inline-block mt-1 rounded px-2 py-0.5 text-xs ' + color[row.status]}>{labels[row.status]}</span>
              {row.lastReconciledAt && <p className="text-[11px] text-gray-500 mt-1">Last count {new Date(row.lastReconciledAt).toLocaleString()} · {fmt(row.lastReconciledQuantity ?? 0)} recorded{row.status !== 'current' && row.varianceFromLastCount != null ? ' · variance ' + fmt(row.varianceFromLastCount) : ''}</p>}
            </div>
            <button disabled={saving || row.status === 'aggregate_mismatch'} type="button" onClick={() => choose(row)} className="min-h-11 rounded-lg border dark:border-gray-700 px-3 text-sm text-primary disabled:text-gray-400 disabled:opacity-70 shrink-0">
              {row.status === 'aggregate_mismatch' ? 'Correct SKU stock first' : 'Enter counts'}
            </button>
          </li>)}
        </ul>}
      <div className="flex justify-between gap-2">
        <button disabled={cursors.length === 1 || saving || loading} onClick={() => setCursors(c => c.slice(0, -1))} className="min-h-11 inline-flex gap-1 items-center text-sm border dark:border-gray-700 rounded-lg px-3 disabled:opacity-40"><ChevronLeft size={15} /> Previous</button>
        <button disabled={!page.nextCursor || saving || loading} onClick={() => page.nextCursor && setCursors(c => [...c, page.nextCursor])} className="min-h-11 inline-flex gap-1 items-center text-sm border dark:border-gray-700 rounded-lg px-3 disabled:opacity-40">Next <ChevronRight size={15} /></button>
      </div>
    </>}
    {selected && page && <form onSubmit={submit} className="rounded-xl border border-primary/30 bg-gray-50 dark:bg-gray-950 p-3 md:p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-sm font-semibold break-words">Count {selected.productName}{selected.variantLabel ? ' · ' + selected.variantLabel : ''}</h3>
          <p className="text-xs text-gray-600 dark:text-gray-400">Current marketplace total: {fmt(selected.aggregateQuantity)} {selected.bundleSize && selected.bundleSize > 1 ? 'bundles' : selected.unit}. Enter actual available counts, including zero for empty active locations.</p></div>
        <button type="button" disabled={saving} className="min-h-11 px-2 text-sm" onClick={() => setSelected(null)}>Close</button>
      </div>
      {active.length === 0 && <p className="text-xs text-gray-500">No active warehouse locations. Record the entire count as unallocated until you have an active physical location.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {active.map(w => {
          const prior = selected.locations.find(l => l.warehouseId === w.id)?.lastRecordedQuantity
          return <label key={w.id} className="space-y-1 text-sm min-w-0">
            <span className="block break-words">{w.name}</span>
            <input type="text" inputMode="decimal" required disabled={saving} value={counts[w.id] ?? ''} onChange={e => setCounts(c => ({ ...c, [w.id]: e.target.value }))} placeholder="Enter actual count" className="w-full min-h-11 rounded-lg border dark:border-gray-700 bg-white dark:bg-gray-900 px-3 min-w-0" />
            {prior != null && <span className="text-xs text-gray-500 block">Last recorded: {fmt(prior)} (not a new count)</span>}
          </label>
        })}
        <label className="space-y-1 text-sm">
          <span className="block">Unallocated quantity</span>
          <input type="text" inputMode="decimal" required disabled={saving} value={unallocated} onChange={e => setUnallocated(e.target.value)} placeholder="Enter actual count" className="w-full min-h-11 rounded-lg border dark:border-gray-700 bg-white dark:bg-gray-900 px-3" />
          <span className="text-xs text-gray-500 block">Stock not assigned to one of these locations. {selected.lastRecordedUnallocated != null ? 'Last recorded: ' + fmt(selected.lastRecordedUnallocated) : ''}</span>
        </label>
      </div>
      <p aria-live="polite" className={'text-sm ' + (exact ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-200')}>Entered {fmt(enteredTicks / 100)} of {fmt(requiredTicks / 100)}. {exact ? 'Counts balance.' : complete ? 'Counts must match exactly.' : 'Enter a two-decimal-or-less count in every field.'}</p>
      <label className="block text-sm">Reconciliation reason
        <textarea required minLength={5} maxLength={500} rows={2} value={reason} disabled={saving} onChange={e => setReason(e.target.value)} className="w-full mt-1 rounded-lg border dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2" placeholder="e.g. counted after today's stock movement" />
      </label>
      {formError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{formError} <button type="button" onClick={refresh} className="underline">Reload stock</button></p>}
      <button type="submit" disabled={!exact || reason.trim().length < 5 || saving} className="w-full sm:w-auto min-h-11 px-4 rounded-lg bg-primary text-white font-medium text-sm disabled:opacity-50">{saving ? 'Saving…' : 'Save reconciled counts'}</button>
    </form>}
  </section>
}
