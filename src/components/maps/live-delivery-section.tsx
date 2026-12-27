'use client'

import dynamic from 'next/dynamic'
import { AlertTriangle, RefreshCw, Satellite } from 'lucide-react'
import { useLiveDelivery } from '@/hooks/use-live-delivery'

const LiveDeliveryMap = dynamic(() => import('@/components/maps/live-delivery-map'), {
  ssr: false,
  loading: () => <p className="text-xs text-slate-600 dark:text-neutral-300" role="status">Loading map…</p>,
})

interface Props {
  orderId: string
  orderInTransit: boolean
}

export default function LiveDeliverySection({ orderId, orderInTransit }: Props) {
  const { data, loading, error, lastUpdated, socketConnected, liveFeed, refresh } =
    useLiveDelivery(orderId, orderInTransit)
  if (!orderInTransit) return null

  const realtime = socketConnected && liveFeed === 'live'
  const snapshot = data?.live ? data : null
  const position = snapshot?.legs.find(leg => leg.subOrderId === snapshot.positionSubOrderId)
  const lastKnown = !!error || snapshot?.trackingStatus === 'stale'
  const state = !snapshot
    ? data?.live === false ? 'No active driver tracking' : 'Awaiting tracking records'
    : snapshot.trackingStatus === 'waiting_for_position' ? 'Waiting for recorded driver position'
    : lastKnown ? 'Last known driver position' : 'Recent recorded driver position'

  return (
    <section className="space-y-3 min-w-0" aria-label="Live delivery tracking" aria-busy={loading && !data}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-slate-900 dark:text-neutral-100 flex items-center gap-2">
          <Satellite className="h-4 w-4 shrink-0 text-primary" /> Live Delivery Tracking
        </h3>
        <button type="button" onClick={refresh} disabled={loading}
          className="min-h-11 inline-flex items-center gap-1.5 px-2 text-xs font-semibold rounded-lg text-slate-700 dark:text-neutral-200 hover:underline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh tracking
        </button>
      </div>
      <div role="status" className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-card p-3 space-y-1">
        <p className="text-sm font-bold text-slate-900 dark:text-neutral-100">{state}</p>
        <p className="text-xs text-slate-700 dark:text-neutral-300">
          {realtime ? 'Realtime channel connected' : 'Polling for recorded updates every 20 seconds when this page is visible'}
        </p>
        {lastUpdated && <p className="text-xs text-slate-600 dark:text-neutral-300">
          Last successful refresh: <time dateTime={lastUpdated.toISOString()}>{lastUpdated.toLocaleTimeString()}</time>
        </p>}
        {data?.live === false && <p className="text-xs text-slate-700 dark:text-neutral-300">{data.message}</p>}
        {loading && !data && <p className="text-xs">Checking recorded tracking…</p>}
      </div>
      {error && <div role="alert" className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 flex gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
        <div className="text-xs text-amber-900 dark:text-amber-200">
          <p>{error}</p>
          {data && <p className="mt-1 font-semibold">Showing the last successful tracking record, not a current confirmation.</p>}
        </div>
      </div>}
      {snapshot && <>
        {(position?.latestPing || snapshot.destination) && <LiveDeliveryMap data={snapshot} lastKnown={lastKnown} />}
        {position && <p className="text-xs text-slate-600 dark:text-neutral-300 break-all">
          Map position: shipment {position.subOrderId}
        </p>}
        <ul className="space-y-2" aria-label="Assigned shipments">
          {snapshot.legs.map(leg => <li key={leg.assignmentId} className="text-xs text-slate-700 dark:text-neutral-300 border border-slate-200 dark:border-neutral-700 rounded-lg p-3 space-y-1">
            <p className="font-semibold break-all">Shipment {leg.subOrderId}</p>
            <p className="break-words">Assigned driver: {leg.driver.name}</p>
            <p>Shipment status: {leg.status}</p>
            <p>{leg.positionState === 'waiting_for_position' ? 'No position recorded for this assignment'
              : (leg.positionState === 'stale' || error) ? 'Last known position (not current)' : 'Recent recorded position'}</p>
            {leg.latestPing && <p>Position recorded: <time dateTime={leg.latestPing.recordedAt}>{new Date(leg.latestPing.recordedAt).toLocaleString()}</time></p>}
          </li>)}
        </ul>
        {snapshot.notes.length > 0 && <ul className="space-y-1">
          {snapshot.notes.map((note, i) => <li key={i} className="text-xs leading-snug text-slate-600 dark:text-neutral-300 flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />{note}
          </li>)}
        </ul>}
      </>}
    </section>
  )
}
