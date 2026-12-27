'use client'

/**
 * AdminInspectionsPage — the admin console of the inspection rail (Task 91).
 * Every buyer request lands here (durable notifications + a live
 * 'inspection:new' tap on the session admin's room, 30s poll as the honest
 * degradation). The admin moves each request through the real state machine:
 *   schedule  — book a slot (datetime required)
 *   complete  — attach the REQUIRED report URL (a completed inspection
 *               without its report is a lie, so the API enforces it)
 *   fail      — record the REQUIRED finding note, delivered to the buyer
 *               verbatim
 * Status filter tabs + real groupBy stats. Auth failure renders the honest
 * "Admin access required" gate.
 */

import {InspectionEvidence,inspectionLocalTime,validReportLocation,type InspectionEvidenceData} from '@/components/shared/inspection-evidence'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {useWebLocale} from '@/lib/web-locale'
import {useServiceHistory,ServiceHistoryControls,ServiceHistoryPageControls,serviceHistoryFilters,type ServiceHistoryFilters} from '@/components/shared/use-service-history'
import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useRealtimeRoom } from '@/hooks/use-realtime-room'
import { toast } from 'sonner'
import { ArrowRight, ClipboardCheck, ExternalLink, RefreshCw } from 'lucide-react'

interface AdminInspectionRow extends InspectionEvidenceData {
  id: string
  orderId: string
  orderNumber: string | null
  orderTotal: number | null
  buyerName: string | null
  inspectorType: string
  status: 'pending' | 'scheduled' | 'completed' | 'failed'
  reportUrl: string | null
  scheduledAt: string | null
  completedAt: string | null
  createdAt: string
}

type Stats = { total: number; pending?: number; scheduled?: number; completed?: number; failed?: number }

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-900/60',
  scheduled: 'bg-primary/5 text-primary border-primary/30',
  completed: 'bg-green-100 text-green-800 dark:text-green-200 border-green-200 dark:border-green-900/60',
  failed: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900/60',
}


type Tab = 'all' | 'pending' | 'scheduled' | 'completed' | 'failed'
const TABS: Tab[] = ['all', 'pending', 'scheduled', 'completed', 'failed']

export function AdminInspectionsPage(){
  const params=useNavigationStore(s=>s.pageParams)
  const owner=useAuthStore(s=>s.user?.userType==='admin'?s.user.id:null)
  const seed=serviceHistoryFilters(params.inspectionId??'',params.orderId??'')
  return <AdminInspectionHistory key={JSON.stringify([owner,seed])} owner={owner} seed={seed}/>
}
function AdminInspectionHistory({owner,seed}:{owner:string|null;seed:ServiceHistoryFilters}){
  const {t}=useWebLocale()
  const navigate=useNavigationStore(s=>s.navigate)
  const history=useServiceHistory<AdminInspectionRow,Stats>('/api/admin/inspections',owner,seed)
  const {rows,stats,loading,refreshing,error,needsAuth}=history
  const tab=history.filters.status||'all'
  const selectedRef=useRef<HTMLDivElement|null>(null)
  useEffect(()=>{if(seed.recordId&&!loading&&selectedRef.current){selectedRef.current.scrollIntoView({block:'center'});selectedRef.current.focus()}},[seed.recordId,loading])

  const [dialog, setDialog] = useState<{ row: AdminInspectionRow; action: 'schedule' | 'complete' | 'fail' } | null>(null)
  const [scheduledAt, setScheduledAt] = useState('')
  const [reportUrl, setReportUrl] = useState('')
  const [note, setNote] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const adminRoom=owner?'admin:'+owner:''
  const lastEventRef = useRef('')
  useRealtimeRoom(adminRoom ? [adminRoom] : [], {
    onEvent: (message) => {
      const key = `${message.event}:${message.receivedAt.getTime()}`
      if (key === lastEventRef.current) return
      lastEventRef.current = key
      if (message.event === 'inspection:new') {
        toast(t('New inspection requested'),{description:t(history.loadedPages>1?'Refresh the latest page to review new requests.':'The latest page is refreshing.')})
        void history.refreshLatest()
      }
    },
  })

  const openDialog = (row: AdminInspectionRow, action: 'schedule' | 'complete' | 'fail') => {
    setDialog({ row, action })
    setScheduledAt('')
    setReportUrl('')
    setNote('')
    setDialogError('')
  }

  const submit = async () => {
    if (!dialog) return
    setDialogError('')
    const body: Record<string, unknown> = { action: dialog.action }
    if (dialog.action === 'schedule') {
      if (!scheduledAt) { setDialogError('Pick a date and time for the inspection.'); return }
      const d = new Date(scheduledAt)
      if (isNaN(d.getTime())) { setDialogError('That date could not be parsed.'); return }
      const local=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')+'T'+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')
      if(local!==scheduledAt.slice(0,16)){setDialogError(t('Choose an exact available local date and time.'));return}
      body.scheduledAt = d.toISOString()
    }
    if (dialog.action === 'complete') {
      if (!validReportLocation(reportUrl.trim())) { setDialogError(t('Record an HTTP(S) report location.')); return }
      body.reportUrl = reportUrl.trim()
    }
    if (dialog.action === 'fail') {
      if (!note.trim()) { setDialogError('A failed inspection requires the finding, verbatim.'); return }
      body.note = note.trim()
    }
    if(note.trim())body.note=note.trim()
    setSubmitting(true)
    try {
      const res = await fetch(`/api/inspections/${dialog.row.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        const details = json?.details ? Object.values(json.details).flat().join(' ') : ''
        setDialogError((json?.error || `Failed (HTTP ${res.status})`) + (details ? ` — ${details}` : ''))
        return
      }
      toast.success(dialog.action === 'schedule' ? t('Inspection slot recorded')
        : dialog.action === 'complete' ? 'Inspection completed — report attached'
        : 'Marked failed — the buyer has been notified with your finding')
      setDialog(null)
      void history.reloadRecord(dialog.row.id)
    } catch {
      setDialogError('Network error while updating the inspection')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="max-w-[1280px] mx-auto space-y-4 px-4 py-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('admin-dashboard')} className="text-muted-foreground hover:text-primary">
            <ArrowRight className="h-4 w-4 mr-1 rotate-180" /> Dashboard
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{t("Inspections")}</h1>
            <p className="text-muted-foreground text-sm">Buyers asking for quality checks before accepting bulk orders</p>
          </div>
        </div>
        <Badge className="bg-primary hover:bg-[#C62828] dark:hover:bg-primary/90 text-white">Admin Panel</Badge>
      </div>

      {(!owner||needsAuth) ? (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 p-6 text-center">
          <p className="font-semibold text-amber-900 dark:text-amber-100">Admin access required</p>
          <p className="text-sm text-amber-800 dark:text-amber-200 mt-1">Sign in with an admin account to run inspections.</p>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{t('Counts cover the full recorded inspection registry before filters.')}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs" data-inspection-global-stats>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Total</span><span className="font-semibold tabular-nums">{stats?.total ?? '…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Pending</span><span className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">{stats?(stats.pending??0):'…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Scheduled</span><span className="font-semibold tabular-nums text-primary">{stats?(stats.scheduled??0):'…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Completed</span><span className="font-semibold tabular-nums text-green-700 dark:text-green-300">{stats?(stats.completed??0):'…'}</span></span>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1"><span className="text-muted-foreground">Failed</span><span className="font-semibold tabular-nums text-red-700 dark:text-red-300">{stats?(stats.failed??0):'…'}</span></span>
            <div className="flex-1" />
            <Button variant="ghost" size="sm" onClick={()=>void history.refresh()} disabled={refreshing} className="text-muted-foreground min-h-11">
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="sr-only">Refresh</span>
            </Button>
          </div>

          <ServiceHistoryControls kind="inspection" filters={history.filters} onApply={history.setFilters} statuses={TABS.filter(s=>s!=='all')} showStatus={false}/>
          <div className="flex flex-wrap gap-2">
            {TABS.map(s=><Button key={s} variant={tab===s?'default':'outline'} size="sm" className="min-h-11 text-xs capitalize" aria-pressed={tab===s} onClick={()=>history.setFilters({...history.filters,status:s==='all'?'':s})}>{t(s)}</Button>)}
          </div>

          {error && <div role="alert" className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</div>}

          {loading ? (
            <div className="space-y-3">
              {[0, 1].map((i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <div className="flex justify-center mb-2"><ClipboardCheck className="h-8 w-8 text-muted-foreground/40" /></div>
              <p className="font-medium">{t("No matching inspections")}</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
                {t("Review actual inspection requests, recorded slots and outcomes.")}
              </p>
            </div>
          ) : (
            <div className="rounded-lg border divide-y">
              {rows.map((r) => (
                <div key={r.id} data-testid="admin-inspection-row" data-inspection-id={r.id} ref={seed.recordId===r.id?selectedRef:undefined} tabIndex={seed.recordId===r.id?-1:undefined} className={`p-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3 ${seed.recordId===r.id?"bg-muted/40":""}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-medium text-sm">#{r.orderNumber || r.orderId}</p>
                      <Badge variant="outline" className={`text-[10px] capitalize ${STATUS_STYLES[r.status]}`}>{r.status}</Badge>
                      <span className="text-[10px] text-muted-foreground">{t('Requested type')}: {t(r.inspectorType==='third_party'?'Third-party inspection':'Self inspection')}</span>
                      {r.orderTotal != null && <span className="text-[10px] text-muted-foreground">{formatSettlementBdt(r.orderTotal)}</span>}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {r.buyerName || 'A buyer'} · {t('Requested')} {inspectionLocalTime(r.createdAt)}
                    </p>
                    <p className="text-xs text-muted-foreground break-all">{t('Inspection reference')}: {r.id}</p>
                    <p className="text-xs text-muted-foreground break-all">{t('Related order reference')}: {r.orderId}</p>
                    <InspectionEvidence inspection={r}/>
                    {validReportLocation(r.reportUrl) && (
                      <a href={r.reportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-xs text-primary hover:underline mt-1">
                        {t("Recorded report location")} <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {r.status === 'pending' && (
                      <Button size="sm" className="min-h-11 text-xs" disabled={submitting} onClick={() => openDialog(r, 'schedule')}>Schedule</Button>
                    )}
                    {r.status === 'scheduled' && (
                      <>
                        <Button size="sm" className="min-h-11 text-xs" disabled={submitting} onClick={() => openDialog(r, 'complete')}>Complete</Button>
                        <Button variant="outline" size="sm" className="min-h-11 text-xs text-red-600 hover:text-red-700" disabled={submitting} onClick={() => openDialog(r, 'fail')}>Fail</Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <ServiceHistoryPageControls kind="inspection" loaded={rows.length} page={history.page} loadingMore={history.loadingMore} refreshing={refreshing} onMore={()=>void history.loadMore()} loadedPages={history.loadedPages} lastUpdated={history.lastUpdated}/>
        </>
      )}

      <Dialog open={dialog !== null} onOpenChange={(v) => { if (!v && !submitting) setDialog(null) }}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="capitalize">{dialog?.action} inspection</DialogTitle>
            <DialogDescription>
              {dialog?.action === 'schedule' && t('Record the actual inspection slot and local timezone. This does not appoint a provider.')}
              {dialog?.action === 'complete' && t('Record a completed inspection report location; this is not proof of certification or passage.')}
              {dialog?.action === 'fail' && 'Record the finding — it reaches the buyer verbatim.'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {dialog?.action === 'schedule' && (
              <div className="grid gap-1.5">
                <Label htmlFor="insp-at">{t("Inspection slot")} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</Label>
                <Input id="insp-at" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className="min-h-11"/>
                {scheduledAt&&Number.isFinite(Date.parse(scheduledAt))&&<p className="text-xs text-muted-foreground break-all">{t("Recorded UTC time")}: {new Date(scheduledAt).toISOString()}</p>}
              </div>
            )}
            {dialog?.action === 'complete' && (
              <div className="grid gap-1.5">
                <Label htmlFor="insp-report">Report URL *</Label>
                <Input id="insp-report" value={reportUrl} onChange={(e) => setReportUrl(e.target.value)} placeholder="https://…" />
              </div>
            )}
            {dialog&&(
              <div className="grid gap-1.5">
                <Label htmlFor="insp-note">{t(dialog.action==='fail'?'Recorded finding':dialog.action==='schedule'?'Schedule note':'Completion note')}{dialog.action==='fail'?' *':''}</Label>
                <textarea id="insp-note" rows={3} maxLength={1000} value={note} onChange={(e)=>setNote(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"/>
              </div>
            )}
            {dialogError && <p className="text-sm text-red-600" role="alert">{dialogError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={submitting}>Back</Button>
            <Button onClick={() => void submit()} disabled={submitting} className="capitalize">
              {submitting ? 'Working…' : `${dialog?.action || ''} inspection`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
