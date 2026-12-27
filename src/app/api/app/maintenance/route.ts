import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'
const shape = (s: { title: string; messageEn: string; messageBn: string | null; scheduledStart: Date; scheduledEnd: Date; affectedServices: string }) => ({
  title: s.title, messageEn: s.messageEn, messageBn: s.messageBn,
  scheduledStart: s.scheduledStart, scheduledEnd: s.scheduledEnd, affectedServices: s.affectedServices,
})

/** Published announcements only. isActive is the operator's enabled flag,
 * not an unlimited maintenance mode. A window is current during [start,end).
 * Do not trust a client-supplied IP header or claim a traffic drain here.
 */
export async function GET() {
  try {
    const checkedAt = new Date()
    const [active, upcoming] = await db.$transaction([
      db.maintenanceSchedules.findMany({
        where: { isActive: true, scheduledStart: { lte: checkedAt }, scheduledEnd: { gt: checkedAt } },
        orderBy: [{ scheduledStart: 'desc' }, { id: 'asc' }], take: 50,
      }),
      db.maintenanceSchedules.findFirst({
        where: { isActive: true, scheduledStart: { gt: checkedAt } },
        orderBy: [{ scheduledStart: 'asc' }, { id: 'asc' }],
      }),
    ])
    return NextResponse.json({
      success: true,
      data: {
        isMaintenanceActive: active.length > 0,
        activeSchedule: active[0] ? shape(active[0]) : null,
        activeSchedules: active.map(shape),
        upcomingSchedule: upcoming ? shape(upcoming) : null,
        checkedAt: checkedAt.toISOString(), trafficControlEnforced: false,
      },
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Maintenance announcements unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
