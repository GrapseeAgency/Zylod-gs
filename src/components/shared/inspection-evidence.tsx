'use client'

import {useWebLocale} from '@/lib/web-locale'

export interface InspectionEvidenceData{
 status:string
 scheduledAt:string|null
 completedAt:string|null
 requestNote?:string|null
 scheduleNote?:string|null
 completionNote?:string|null
 failureReason?:string|null
}
export function inspectionLocalTime(value:string|null|undefined){
 if(!value)return '—'
 const date=new Date(value)
 return Number.isFinite(date.getTime())?date.toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}):'—'
}
export function validReportLocation(value:string|null|undefined):value is string{
 if(!value)return false
 try{return ['https:','http:'].includes(new URL(value).protocol)}catch{return false}
}
export function InspectionEvidence({inspection:r}:{inspection:InspectionEvidenceData}){
 const {t}=useWebLocale()
 return <div data-testid="inspection-recorded-evidence" className="min-w-0 space-y-1.5 text-xs text-muted-foreground break-words">
  {r.requestNote&&<p><strong>{t('Buyer request note')}: </strong><span className="whitespace-pre-wrap">{r.requestNote}</span></p>}
  {r.scheduledAt&&<div><strong>{t('Recorded inspection slot')}: </strong><time dateTime={r.scheduledAt}>{inspectionLocalTime(r.scheduledAt)}</time><p className="font-mono break-all">{r.scheduledAt} (UTC)</p></div>}
  {r.scheduleNote&&<p><strong>{t('Schedule note')}: </strong><span className="whitespace-pre-wrap">{r.scheduleNote}</span></p>}
  {r.completedAt&&<p><strong>{t('Outcome recorded at')}: </strong><time dateTime={r.completedAt}>{inspectionLocalTime(r.completedAt)}</time></p>}
  {r.completionNote&&<p><strong>{t('Completion note')}: </strong><span className="whitespace-pre-wrap">{r.completionNote}</span></p>}
  {r.status==='failed'&&<p className="text-destructive"><strong>{t('Recorded finding')}: </strong><span className="whitespace-pre-wrap">{r.failureReason||t('Finding not recorded in this historical result.')}</span></p>}
  {r.status==='completed'&&<p>{t('Completion records an inspection outcome and report location, not a certification or pass guarantee.')}</p>}
 </div>
}
