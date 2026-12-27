import { db } from './db'
import type { Prisma } from '@prisma/client'

type Row = { id: string; orderId: string; buyerId: string; inspectorType: string; status: string;
  requestNote: string | null; scheduleNote: string | null; completionNote: string | null; failureReason: string | null;
  scheduledAt: Date | null; completedAt: Date | null; reportUrl: string | null }
type Stage = 'requestNote' | 'scheduleNote' | 'completionNote' | 'failureReason'
const stageAction: Record<Stage, string> = { requestNote: 'inspection_requested', scheduleNote: 'inspection_scheduled',
  completionNote: 'inspection_completed', failureReason: 'inspection_failed' }
const notes = (raw: string | null): Record<string, unknown> | null => {
  try { const v = JSON.parse(raw ?? 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null } catch { return null }
}

/** Stage notes are separate facts. Project only a corroborating unique
 * historical event if an earlier version stored a note solely in its audit. */
export async function inspectionNoteViews(rows: Row[],client:Pick<Prisma.TransactionClient,'auditLogs'>=db) {
  const ids = rows.map(r => r.id)
  const events = ids.length ? await client.auditLogs.findMany({ where: { entityType: 'inspectionRequests',
    entityId: { in: ids }, action: { in: Object.values(stageAction) } },
    select: { entityId: true, actorId: true, action: true, metadata: true } }) : []
  const byRow = new Map<string, typeof events>()
  for (const e of events) { if (!e.entityId) continue; const list = byRow.get(e.entityId) ?? []; list.push(e); byRow.set(e.entityId, list) }
  const byId = new Map<string, Record<Stage, string | null>>()
  for (const row of rows) {
    const view = { requestNote: row.requestNote, scheduleNote: row.scheduleNote, completionNote: row.completionNote, failureReason: row.failureReason }
    const relevant: Stage[] = ['requestNote']
    if (row.scheduledAt && ['scheduled', 'completed', 'failed'].includes(row.status)) relevant.push('scheduleNote')
    if (row.status === 'completed' && row.reportUrl && row.completedAt) relevant.push('completionNote')
    if (row.status === 'failed' && row.completedAt) relevant.push('failureReason')
    for (const stage of relevant) {
      if (view[stage] !== null) continue
      const recorded = (byRow.get(row.id) ?? []).filter(e => e.action === stageAction[stage])
      if (recorded.length !== 1) continue
      const e = recorded[0], m = notes(e.metadata)
      if (!m || m.orderId !== row.orderId || typeof m.note !== 'string' || !m.note.trim()) continue
      if (stage === 'requestNote' && (e.actorId !== row.buyerId || m.inspectorType !== row.inspectorType)) continue
      if (stage === 'scheduleNote' && m.scheduledAt !== row.scheduledAt?.toISOString()) continue
      if (stage === 'completionNote' && m.reportUrl !== row.reportUrl) continue
      view[stage] = m.note
    }
    byId.set(row.id, view)
  }
  return byId
}
