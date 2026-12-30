'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, RefreshCw, Server, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'

type Observation = { serviceName: string; status: string; responseTimeMs: number | null; checkedAt: string; source: string; freshness: 'recent' | 'stale' | 'legacy_unattributed' }
type Health = {
  success: boolean; status: string; timestamp?: string; latencyMs?: number
  technicalReadiness?: { status: 'ready' | 'not_ready'; checkedAt: string; privateKycStorage: string; publicCatalogStorage?: string
    database: { status: string; latencyMs: number | null; schema: string; fileAccess: string }
    release: { status: string; bundle: { commit: string; shortCommit: string; version: string; builtAt: string } }
  }
  metrics?: { databaseLatencyMs?: number | null; memoryUsageMB?: number | null; serverUptimeHours?: number | null }
  services?: Observation[]; error?: string
}
const show = (n: number | null | undefined, suffix: string) => n == null ? 'Unknown' : n + suffix
const time = (v: string | undefined) => v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString() : 'Unknown'
const readable = (s: string | undefined) => s?.replace(/_/g, ' ') ?? 'Unknown'

function OperatorObservation({ afterSave }: { afterSave: () => void }) {
  const token = useAuthStore(s => s.token)
  const [serviceName, setServiceName] = useState('')
  const [status, setStatus] = useState<'healthy'|'degraded'|'down'>('degraded')
  const [latency, setLatency] = useState('')
  const [observedAt, setObservedAt] = useState('')
  const [details, setDetails] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setSaving(true); setMessage(''); setFailed(false)
    try {
      const body = { serviceName: serviceName.trim(), status, details: details.trim(),
        ...(latency.trim() ? { responseTimeMs: Number(latency) } : {}),
        ...(observedAt ? { observedAt: new Date(observedAt).toISOString() } : {}) }
      const res = await fetch('/api/admin/diagnostics', { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => null)
      if (!res.ok || !j?.success) throw Error(j?.error || 'Could not record observation')
      setMessage('Observation recorded with your administrator identity and timestamp. It remains a manual observation.')
      setDetails(''); setLatency(''); setObservedAt(''); afterSave()
    } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : 'Could not record observation') }
    finally { setSaving(false) }
  }
  return <Card className="rounded-2xl">
    <CardHeader><CardTitle className="text-base">Administrator observation</CardTitle><p className="text-xs text-muted-foreground">Record what an authorized operator actually checked. The service label, result and observation time are public; the evidence note is administrator-only. This does not contact a provider or move traffic.</p></CardHeader>
    <CardContent>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs font-medium">Public service label<input required minLength={1} maxLength={60} value={serviceName} onChange={e=>setServiceName(e.target.value)} placeholder="e.g. Checkout API" disabled={saving} className="mt-1 w-full min-h-11 rounded-lg border bg-transparent px-3 text-sm"/></label>
          <label className="text-xs font-medium">Observed result<select value={status} onChange={e=>setStatus(e.target.value as typeof status)} disabled={saving} className="mt-1 w-full min-h-11 rounded-lg border bg-background px-3 text-sm"><option value="healthy">Healthy in the observed check</option><option value="degraded">Degraded</option><option value="down">Down</option></select></label>
          <label className="text-xs font-medium">Measured response time (ms, optional)<input type="number" min={0} max={600000} step={1} value={latency} onChange={e=>setLatency(e.target.value)} disabled={saving} placeholder="Leave blank if unmeasured" className="mt-1 w-full min-h-11 rounded-lg border bg-transparent px-3 text-sm"/></label>
          <label className="text-xs font-medium">Observation time (optional)<input type="datetime-local" value={observedAt} onChange={e=>setObservedAt(e.target.value)} disabled={saving} className="mt-1 w-full min-h-11 rounded-lg border bg-transparent px-3 text-sm"/><span className="text-muted-foreground">Blank records the current server time.</span></label>
        </div>
        <label className="block text-xs font-medium">Private observation basis (required)<textarea required minLength={5} maxLength={1000} rows={3} value={details} onChange={e=>setDetails(e.target.value)} disabled={saving} placeholder="What check was run, what was observed, and what follow-up is needed? Do not include credentials or customer data." className="mt-1 w-full rounded-lg border bg-transparent px-3 py-2 text-sm"/></label>
        {message && <p role={failed?'alert':'status'} className={failed?'text-sm text-red-700 dark:text-red-300':'text-sm text-emerald-700 dark:text-emerald-300'}>{message}</p>}
        <Button disabled={saving || serviceName.trim().length===0 || details.trim().length<5} className="min-h-11">{saving?'Recording…':'Record manual observation'}</Button>
      </form>
    </CardContent>
  </Card>
}

export function ServiceStatusPage({ backPage = 'maintenance-mode', backLabel = 'Back to maintenance announcements' }: { backPage?: string; backLabel?: string } = {}) {
  const { navigate } = useNavigationStore()
  const isAdmin = useAuthStore(s => s.user?.userType === 'admin')
  const [data,setData] = useState<Health|null>(null)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const refresh = useCallback(async () => {
    setLoading(true); setError(''); setData(null)
    try {
      const res = await fetch('/api/app/diagnostics', { cache: 'no-store' })
      const j = await res.json().catch(() => null)
      if (!j) throw Error('Technical health observations unavailable')
      setData(j)
      if (!res.ok || !j.success) setError(j.error ?? 'Technical health not confirmed')
    } catch (e) { setError(e instanceof Error ? e.message : 'Technical health observations unavailable') }
    finally { setLoading(false) }
  },[])
  useEffect(() => { void refresh() },[refresh])
  const check = data?.technicalReadiness
  return (
    <div className="container mx-auto px-4 py-8 max-w-3xl space-y-6 md:py-12">
      <Button variant="ghost" size="sm" onClick={() => navigate(backPage)} className="gap-2 text-xs font-semibold min-h-11"><ArrowLeft className="h-4 w-4" /> {backLabel}</Button>
      <header className="flex flex-wrap items-center justify-between border-b pb-4 gap-3">
        <div className="min-w-0"><h1 className="text-2xl font-semibold">Technical service health</h1><p className="text-xs text-muted-foreground mt-1">Local database, process and deployment identity observations. External providers are not monitored here.</p></div>
        <Button variant="outline" size="sm" disabled={loading} onClick={refresh} className="text-xs gap-1.5 min-h-11"><RefreshCw className="h-4 w-4" /> Re-probe</Button>
      </header>
      {error && <p role="alert" className="text-sm flex gap-2 items-start text-amber-700 dark:text-amber-300"><AlertTriangle className="h-4 w-4 shrink-0 mt-0.5"/>{error}</p>}
      <Card className="rounded-xl">
        <CardContent className="p-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {check?.status==='ready' && <CheckCircle2 className="h-5 w-5 text-emerald-600"/>}
            <h2 className="font-semibold">{loading?'Checking technical readiness':check?.status==='ready'?'Technical readiness checks passed':check?.status==='not_ready'?'Technical readiness not confirmed':'Technical readiness unknown'}</h2>
          </div>
          <p className="text-xs text-muted-foreground">Checked {time(check?.checkedAt)}. A technical pass does not certify live stock, provider settlement, delivery, storage durability, operational recovery or a marketplace SLA.</p>
          {check && <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div><dt className="text-muted-foreground">Database schema</dt><dd className="font-medium">{readable(check.database.schema)}</dd></div>
            <div><dt className="text-muted-foreground">Database file process access</dt><dd className="font-medium">{readable(check.database.fileAccess)} (not a write test)</dd></div>
            <div><dt className="text-muted-foreground">Catalog photo and video storage access</dt><dd className="font-medium">{readable(check.publicCatalogStorage)}</dd></div>
            <div><dt className="text-muted-foreground">Private document directory access</dt><dd className="font-medium">{readable(check.privateKycStorage)}</dd></div>
            <div><dt className="text-muted-foreground">Release identity</dt><dd className="font-mono font-medium break-all">{check.release.bundle.shortCommit} · {readable(check.release.status)}</dd></div>
          </dl>}
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="rounded-xl border p-3 text-center space-y-1"><div className="text-xs text-muted-foreground">Local diagnostic request</div><div className="text-sm font-mono font-semibold">{show(data?.latencyMs,' ms')}</div></Card>
        <Card className="rounded-xl border p-3 text-center space-y-1"><div className="text-xs text-muted-foreground">Database ping</div><div className="text-sm font-mono font-semibold">{show(data?.metrics?.databaseLatencyMs ?? check?.database.latencyMs,' ms')}</div></Card>
        <Card className="rounded-xl border p-3 text-center space-y-1"><div className="text-xs text-muted-foreground">This process heap</div><div className="text-sm font-mono font-semibold">{show(data?.metrics?.memoryUsageMB,' MB')}</div></Card>
        <Card className="rounded-xl border p-3 text-center space-y-1"><div className="text-xs text-muted-foreground">This process uptime</div><div className="text-sm font-mono font-semibold">{show(data?.metrics?.serverUptimeHours,' h')}</div></Card>
      </div>
      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><Server className="h-5 w-5 text-primary"/> Dated operator observations</CardTitle>
          <p className="text-xs text-muted-foreground">Manual reports, not live provider probes or measured uptime. Reports older than one hour are marked stale; older unattributed records are not current evidence.</p></CardHeader>
        <CardContent className="space-y-3">
          {!loading && !data?.services?.length && <p className="text-sm text-muted-foreground">{error?'Observations unavailable.':'No recorded service observations.'}</p>}
          {data?.services?.map(s => <div key={s.serviceName+'-'+s.checkedAt} className="flex flex-wrap items-start justify-between gap-2 p-3 bg-muted/20 rounded-xl border">
            <div className="min-w-0"><p className="font-semibold text-sm break-words">{s.serviceName}</p><p className="text-xs text-muted-foreground">Observed {time(s.checkedAt)} · {show(s.responseTimeMs,' ms') === 'Unknown' ? 'Latency unmeasured' : show(s.responseTimeMs,' ms')}</p></div>
            <Badge variant="outline" className={s.freshness==='recent' && s.status==='healthy'?'text-emerald-700 dark:text-emerald-300':'text-amber-700 dark:text-amber-300'}>{s.freshness==='recent'?'Recorded: '+s.status:s.freshness==='legacy_unattributed'?'Legacy, not current': 'Stale: '+s.status}</Badge>
          </div>)}
        </CardContent>
      </Card>
      {isAdmin && <OperatorObservation afterSave={refresh} />}
    </div>
  )
}
export default ServiceStatusPage
