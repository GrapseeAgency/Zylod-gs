'use client'

/**
 * InspectionCard — the buyer-side face of the inspection rail (Task 91),
 * embedded in the order detail page. Shows THIS order's inspection history
 * (fetched from the buyer's real GET /api/inspections and filtered here by
 * orderId), lets the buyer request one (self QC or third party), and links
 * the REAL report URL only when an admin recorded one. An in-progress
 * inspection (pending|scheduled) disables re-requesting — the server's 409
 * is surfaced verbatim if a race slips through.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {useAuthStore} from '@/store/auth-store'
import {useServiceRequestAttempt,ServiceAttemptReview,ServiceReceiptPanel,serviceReceiptFromResponse,type ServiceAttempt,type RecordedServiceReceipt} from '@/components/shared/service-request-attempt'
import {InspectionEvidence,inspectionLocalTime,validReportLocation,type InspectionEvidenceData} from '@/components/shared/inspection-evidence'
import {useWebLocale} from '@/lib/web-locale'
import { ClipboardCheck, Loader2, FileText, ExternalLink } from 'lucide-react'

interface InspectionRow extends InspectionEvidenceData {
  id: string
  orderId: string
  orderNumber: string | null
  inspectorType: string
  status: 'pending' | 'scheduled' | 'completed' | 'failed'
  reportUrl: string | null
  scheduledAt: string | null
  completedAt: string | null
  createdAt: string
}

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800 border-amber-200',
  scheduled: 'bg-primary/5 text-primary border-primary/30',
  completed: 'bg-green-100 text-green-800 border-green-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
}


export function InspectionCard(props:{orderId:string;orderNumber:string}){
  const owner=useAuthStore(s=>s.user?.userType==='buyer'?s.user.id:null)
  return <InspectionCardContent key={String(owner)+':'+props.orderId} {...props} owner={owner}/>
}

function InspectionCardContent({orderId,orderNumber,owner}:{orderId:string;orderNumber:string;owner:string|null}){
  const {t}=useWebLocale()
  const recovery=useServiceRequestAttempt(owner,'inspection',orderId)
  const [receipt,setReceipt]=useState<RecordedServiceReceipt|null>(null)
  const [existingInspectionId,setExistingInspectionId]=useState<string|null>(null)
  const [rows, setRows] = useState<InspectionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [signedIn, setSignedIn] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [inspectorType, setInspectorType] = useState<'self' | 'third_party'>('third_party')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [readError,setReadError]=useState('')
  const [submitting, setSubmitting] = useState(false)
  const readSequence=useRef(0)

  const load = useCallback(async () => {
    const seq=++readSequence.current
    setReadError('')
    try {
      const res = await fetch('/api/inspections', { credentials: 'include' })
      if(seq!==readSequence.current)return
      if (res.status === 401 || res.status === 403) {
        setSignedIn(false)
        setRows([])
        return
      }
      const json = await res.json().catch(() => null)
      if(seq!==readSequence.current)return
      if (res.ok && json?.success) {
        const all: InspectionRow[] = Array.isArray(json.data?.inspections) ? json.data.inspections : []
        setRows(all.filter((r) => r.orderId === orderId))
        setSignedIn(true)
      }else setReadError(json?.error||"Could not load inspection records.")
    } catch {
      if(seq===readSequence.current)setReadError("Network error while loading inspection records.")
    } finally {
      if(seq===readSequence.current)setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    setRows([]);setLoading(true);void load()
    return()=>{readSequence.current++}
  }, [load])

  const inProgress = rows.some((r) => r.status === 'pending' || r.status === 'scheduled')

  const send=async(attempt:ServiceAttempt)=>{
    setError('');setExistingInspectionId(null);setSubmitting(true)
    try{
      const res=await fetch('/api/inspections',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':attempt.key},body:JSON.stringify(attempt.payload)})
      const json=await res.json().catch(()=>null)
      const actual=res.ok?serviceReceiptFromResponse(json,'inspection'):null
      if(actual)recovery.clear(attempt.key)
      if(!recovery.isCurrent())return
      if(actual){setReceipt(actual);setNote('');void load();return}
      setError(json?.error||t('Could not verify the request response. Recover the exact earlier request.'))
      if(res.status===409&&typeof json?.inspectionId==='string'){setExistingInspectionId(json.inspectionId);void load()}
    }catch{if(recovery.isCurrent())setError(t('Could not verify the request response. Recover the exact earlier request.'))}
    finally{if(recovery.isCurrent())setSubmitting(false)}
  }
  const submit=()=>{
    if(!owner||!signedIn||inProgress||loading||!!readError||!recovery.ready||recovery.attempt||recovery.needsReview)return
    const trimmed=note.trim()
    const body={orderId,inspectorType,...(trimmed?{note:trimmed}:{})}
    const attempt=recovery.reserve(body,[
      {label:'Order reference',value:orderNumber||orderId},
      {label:'Requested type',value:t(inspectorType==='self'?'Self inspection':'Third-party inspection')},
      {label:'Buyer request note',value:trimmed||t('No note attached')},
    ])
    if(attempt)void send(attempt)
  }
  const discard=()=>{recovery.discard();setError('');setExistingInspectionId(null);setReceipt(null);setNote('');setInspectorType('third_party')}

  return (
    <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 text-xs font-bold">
          <ClipboardCheck className="h-4 w-4 text-slate-600 dark:text-neutral-400 dark:text-neutral-500" />
          <span>{t("Quality Inspection")}</span>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 text-xs"
          disabled={!owner||!recovery.ready||(!recovery.attempt&&!recovery.needsReview&&(inProgress||!signedIn||loading||!!readError))}
          onClick={()=>{setError('');setReceipt(null);setExistingInspectionId(null);setDialogOpen(true)}}
        >
          {t(recovery.attempt?'Recover earlier inspection request':recovery.needsReview?'Review earlier request':inProgress?'Inspection in progress':'Request inspection')}
        </Button>
      </div>

      <p className="text-[11px] text-slate-600 dark:text-neutral-300 mt-1.5">
        {t("Request an inspection and review recorded slots, notes and reports.")} {orderNumber? `#${orderNumber}`:""}
        {t("A request does not confirm a provider, schedule, payment or certification.")}
      </p>

      {!signedIn&&<p className="text-sm text-muted-foreground mt-3">{t("Sign in as the order buyer to view inspections.")}</p>}
      {readError&&<div role="alert" className="mt-3 text-sm text-destructive space-y-2"><p>{readError}</p><Button variant="outline" className="min-h-11" onClick={()=>void load()}>{t("Retry")}</Button></div>}
      {signedIn&&!readError&&(loading ? (
        <div className="h-10 rounded-lg bg-muted animate-pulse mt-3" role="status" aria-label={t("Loading inspection records…")} />
      ) : rows.length === 0 ? (
        <p className="text-[11px] text-slate-600 dark:text-neutral-300 mt-3">{t("No inspections requested for this order yet.")}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {rows.map((r) => (
            <div key={r.id} data-testid="inspection-record-row" data-inspection-id={r.id} className="rounded-xl border border-slate-200 dark:border-neutral-800 p-3 flex flex-wrap items-start gap-2 justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={`text-[10px] capitalize ${STATUS_STYLES[r.status]}`}>{r.status}</Badge>
                  <span className="text-[11px] text-slate-600 dark:text-neutral-400 dark:text-neutral-500 dark:text-neutral-300">
                    {t('Requested type')}: {t(r.inspectorType==='third_party'?'Third-party inspection':'Self inspection')}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">{t('Requested')}: {inspectionLocalTime(r.createdAt)}</p>
                <InspectionEvidence inspection={r}/>
              </div>
              {validReportLocation(r.reportUrl) && (
                <a
                  href={r.reportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <FileText className="h-3.5 w-3.5" /> {t("Recorded report location")} <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          ))}
        </div>
      ))}

      <Dialog open={dialogOpen} onOpenChange={(v) => { if (!submitting) setDialogOpen(v) }}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-primary" /> {t("Request inspection")}
            </DialogTitle>
            <DialogDescription>
              {orderNumber?`#${orderNumber}`:null} {t('This records your request only; no provider, payment or appointment is confirmed.')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {receipt?<ServiceReceiptPanel receipt={receipt}/>:recovery.attempt?<ServiceAttemptReview attempt={recovery.attempt} storageError={recovery.storageError}/>:recovery.needsReview?<p role="alert" className="text-sm text-destructive">{t('Earlier recovery details cannot be read. Check request history before you explicitly start another.')}</p>:inProgress?<p role="status" className="text-sm">{t('Inspection in progress')}</p>:<>
            {recovery.storageError&&<p role="status" className="text-sm text-muted-foreground">{t('Could not save recovery details for a reload. Keep this page open to retry.')}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={inspectorType === 'third_party' ? 'default' : 'outline'} size="sm"
                className="min-h-11" aria-pressed={inspectorType==='third_party'} onClick={() => setInspectorType('third_party')}>
                {t("Third-party inspection")}
              </Button>
              <Button type="button" variant={inspectorType === 'self' ? 'default' : 'outline'} size="sm"
                className="min-h-11" aria-pressed={inspectorType==='self'} onClick={() => setInspectorType('self')}>
                {t("Self inspection")}
              </Button>
            </div>
            <textarea
              aria-label={t("Buyer request note")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="What should the inspector focus on? (optional)"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            </>}
            {error&&<p className="text-sm text-destructive break-words" role="alert">{error}</p>}
            {existingInspectionId&&<p className="text-xs break-all">{t('Existing request reference')}: {existingInspectionId}</p>}
            {!receipt&&(recovery.attempt||recovery.needsReview)&&<Button type="button" variant="ghost" className="min-h-11 whitespace-normal h-auto" disabled={submitting} onClick={discard}>{t('Start a new request instead')}</Button>}
            {(receipt||existingInspectionId||recovery.attempt||recovery.needsReview)&&<Button type="button" variant="outline" className="min-h-11" disabled={submitting} onClick={()=>{setDialogOpen(false);void load()}}>{t('Review inspection history')}</Button>}
          </div>
          <DialogFooter>
            <Button variant="outline" className="min-h-11" disabled={submitting} onClick={()=>setDialogOpen(false)}>{t(receipt?'Close':'Cancel')}</Button>
            {!receipt&&<Button className="min-h-11 whitespace-normal h-auto" onClick={()=>recovery.attempt?void send(recovery.attempt):submit()} disabled={submitting||!recovery.ready||recovery.needsReview||(!recovery.attempt&&(!signedIn||loading||!!readError||inProgress))}>
              {submitting?<><Loader2 className="h-4 w-4 mr-1.5 animate-spin"/>{t('Requesting…')}</>:t(recovery.attempt?'Recover previous request':'Request inspection')}
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
