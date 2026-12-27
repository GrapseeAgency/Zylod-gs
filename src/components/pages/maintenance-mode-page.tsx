'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Wrench, Clock, RefreshCw, Server, AlertTriangle } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useNavigationStore } from '@/store/navigation-store'

type Window = { title: string; messageEn: string; scheduledStart: string; scheduledEnd: string; affectedServices: string }
type Announcements = { isMaintenanceActive: boolean; activeSchedule: Window | null; activeSchedules: Window[]; upcomingSchedule: Window | null; checkedAt: string; trafficControlEnforced: boolean }
const date = (value: string) => new Date(value).toLocaleString()
export function MaintenanceModePage() {
  const { navigate } = useNavigationStore()
  const [data, setData] = useState<Announcements | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setLoading(true); setError(''); setData(null)
    try {
      const r = await fetch('/api/app/maintenance', { cache: 'no-store' })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j?.success) throw Error(j?.error || 'Maintenance announcements unavailable')
      setData(j.data)
    } catch (e) { setError(e instanceof Error ? e.message : 'Maintenance announcements unavailable') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const active = Array.isArray(data?.activeSchedules) ? data!.activeSchedules : data?.activeSchedule ? [data.activeSchedule] : []
  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div className="flex items-start gap-3 min-w-0"><div className="h-11 w-11 rounded-xl bg-purple-100 dark:bg-purple-950/50 flex items-center justify-center text-purple-600 shrink-0"><Wrench className="h-5 w-5" /></div>
          <div><h1 className="text-xl md:text-3xl font-semibold">Platform maintenance</h1><p className="text-sm text-muted-foreground">Published operator announcements, not a live service or uptime guarantee.</p></div>
        </div>
        <Button variant="outline" size="sm" disabled={loading} onClick={load} className="min-h-11 gap-2"><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </header>
      {loading ? <p role="status" className="text-sm text-muted-foreground">Checking announcements…</p> : error ? (
        <p role="alert" className="flex gap-2 text-sm text-amber-700 dark:text-amber-300"><AlertTriangle className="h-4 w-4 shrink-0" />{error}. Service availability is unknown.</p>
      ) : data && (
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base flex flex-wrap items-center gap-2"><Server className="h-5 w-5 text-primary" /> Current announcements <Badge variant="outline">{active.length ? 'Published window in progress' : 'No active published window'}</Badge></CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {active.map((w,i) => <div key={w.scheduledStart + i} className="rounded-xl border border-amber-300/50 bg-amber-50 dark:bg-amber-950/20 p-3 space-y-1">
              <h2 className="font-semibold text-sm break-words">{w.title}</h2><p className="text-sm break-words">{w.messageEn}</p>
              <p className="text-xs text-muted-foreground">Affected services: {w.affectedServices} · {date(w.scheduledStart)} to {date(w.scheduledEnd)}</p>
            </div>)}
            {!active.length && <p className="text-sm text-muted-foreground">No published maintenance window is currently in progress. This does not confirm that every service is healthy.</p>}
            {data.upcomingSchedule ? <div className="rounded-xl border p-3 space-y-1">
              <Badge variant="outline">Next published window</Badge><h2 className="text-sm font-semibold break-words">{data.upcomingSchedule.title}</h2>
              <p className="text-sm text-muted-foreground break-words">{data.upcomingSchedule.messageEn}</p><p className="flex flex-wrap items-center gap-1 text-xs"><Clock className="h-4 w-4" /> {date(data.upcomingSchedule.scheduledStart)} to {date(data.upcomingSchedule.scheduledEnd)}</p>
            </div> : <p className="text-xs text-muted-foreground">No upcoming published window was returned by the operator schedule.</p>}
            <p className="text-xs text-muted-foreground">Checked {date(data.checkedAt)}. These announcements do not themselves stop writes, drain servers or authorize downtime.</p>
          </CardContent>
        </Card>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => navigate('maintenance-schedule')} className="min-h-11">Maintenance calendar</Button>
        <Button variant="outline" onClick={() => navigate('service-status')} className="min-h-11">Current technical health</Button>
      </div>
    </div>
  )
}
export default MaintenanceModePage
