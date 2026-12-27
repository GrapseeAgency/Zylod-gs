import { complaintRemedyOptions, ComplaintRemedyError, type ComplaintRemedy } from '@/lib/complaint-remedies'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { serializeComplaint, notifyComplaintDecided } from '@/lib/complaints'
import { listEvidence } from '@/lib/evidence'

/**
 * PATCH /api/admin/complaints/[id] — review a buyer complaint (ADMIN ONLY).
 *
 * Real behavior (no fake success):
 * - Server-guarded transitions only; the client can never set a status:
 *     open        → in_review            (action 'start_review')
 *     in_review   → resolved | rejected  (actions 'resolve'/'reject')
 * - resolve/reject REQUIRE a real resolutionNote (≥ 3 chars) — the buyer sees
 *   it → 422 when missing or too short.
 * - resolved/rejected are TERMINAL: further attempts get a 409 with the REAL
 *   current status in the message. withdrawn/open rows are not resolvable.
 * - resolve/reject set resolvedById = the authenticated admin's id (never
 *   client-supplied) and resolvedAt = now.
 * - Every decision is audit-logged ('complaint_reviewed') with metadata
 *   {action, before, after, adminId}.
 */

const BodySchema = z.object({
  action: z.enum(['start_review', 'resolve', 'reject']),
  resolutionNote: z.string().max(5000).optional(),
  linkedTransferIds:z.array(z.string().min(1).max(100)).max(20).optional(),
}).strict()

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'admin-complaints-action', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const parsed = BodySchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const { action } = parsed.data
    const linkedIds=parsed.data.linkedTransferIds??[]
    if((action!=='resolve'&&linkedIds.length)||new Set(linkedIds).size!==linkedIds.length) return NextResponse.json({error:'Only a resolution may link distinct recorded refund transfers'},{status:400})
    const trimmedNote = (parsed.data.resolutionNote ?? '').trim()

    // Resolving or rejecting requires a real, visible note (honest record).
    if ((action === 'resolve' || action === 'reject') && trimmedNote.length < 3) {
      return NextResponse.json(
        {
          error:
            'A resolution note of at least 3 characters is required — the buyer will see this decision on their complaint.',
        },
        { status: 422 }
      )
    }

    const existing = await db.complaints.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 })
    }

    // Server-guarded transitions.
    if (action === 'start_review' && existing.status !== 'open') {
      return NextResponse.json(
        {
          error: `This complaint is currently '${existing.status}' — only open complaints can move into review.`,
        },
        { status: 409 }
      )
    }
    if ((action === 'resolve' || action === 'reject') && existing.status !== 'in_review') {
      return NextResponse.json(
        {
          error:
            existing.status === 'open'
              ? `This complaint is still '${existing.status}' — start the review first before resolving or rejecting it.`
              : `This complaint is currently '${existing.status}' — only complaints in review can be resolved or rejected.`,
        },
        { status: 409 }
      )
    }

    const adminId = auth.user.id
    // Compare-and-set the reviewed state, and commit the decision and its
    // audit trail in the same transaction. A concurrent decision/withdrawal
    // must win at most once and cannot overwrite a terminal outcome.
    const updated = await db.$transaction(async tx => {
      let remedy:ComplaintRemedy|null=null
      if(action==='resolve'){
        if(linkedIds.length){
          const options=await complaintRemedyOptions(tx,existing)
          const linked=options.filter(t=>linkedIds.includes(t.id))
          if(linked.length!==linkedIds.length)throw new ComplaintRemedyError('Every selected transfer must be a recorded external refund for this complaint’s order and shipment scope')
          remedy={kind:'recorded_external_refunds',transfers:linked}
        }else remedy={kind:'review_only',transfers:[]}
      }
      const change = await tx.complaints.updateMany({
        where: { id, status: existing.status },
        data: action === 'start_review'
          ? { status: 'in_review' }
          : {
            status: action === 'resolve' ? 'resolved' : 'rejected',
            resolutionNote: trimmedNote,
            resolvedById: adminId,
            resolvedAt: new Date(),
          },
      })
      if (change.count !== 1) return null
      const row = await tx.complaints.findUniqueOrThrow({ where: { id } })
      await tx.auditLogs.create({
        data: {
          actorId: adminId,
          action: 'complaint_reviewed',
          entityType: 'complaints',
          entityId: row.id,
          metadata: JSON.stringify({
            action, before: existing.status, after: row.status, adminId,
            ...(trimmedNote ? { resolutionNote: row.resolutionNote } : {}),
            ...(remedy?{remedy}:{}),
          }),
        },
      })
      return {row,remedy}
    })
    if (!updated) {
      return NextResponse.json({ error: 'Complaint status changed during review. Reload before deciding.' }, { status: 409 })
    }

    // Task 86 cohesion rail — the filer HEARS every move: start_review,
    // resolve and reject each land a durable notification on the buyer AND a
    // live 'notification:new' push into their user:<buyerId> room
    // (sendNotification broadcasts it). Awaited: the notification is part of
    // the decision, not decoration.
    await notifyComplaintDecided(
      { ...existing, resolutionNote: updated.row.resolutionNote },
      action
    )

    return NextResponse.json({
      success: true,
      // Serialized with the row's real evidence[] metadata so the queue UI can
      // replace state without losing the evidence section (same shape as the
      // list endpoint).
      data: {
        ...serializeComplaint(updated.row,updated.remedy),
        evidence: await listEvidence('complaint', updated.row.id),
      },
      message:
        action === 'start_review'
          ? 'Complaint moved into review.'
          : action === 'resolve'
            ? updated.remedy?.kind==='recorded_external_refunds'?'Complaint decision recorded with links to existing completed external refunds. No new transfer is initiated.':'Complaint review decision recorded; no financial transfer is linked. This does not process a refund or release funds.'
            : 'Complaint decision recorded as rejected. The buyer can see the note. This does not process a refund or release funds.',
    })
  } catch (error) {
    if(error instanceof ComplaintRemedyError)return NextResponse.json({error:error.message},{status:422})
    console.error('Admin complaints PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** Read actual transaction links that a finance operator may associate with a
 * reviewed grievance. No buyer-private source statement details are exposed. */
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const auth=await requireUserType(request,['admin'])
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Admin authentication required'},{status:401})
  const rl=checkRateLimit(request,'admin-complaint-remedy-options',60,60000)
  if(!rl.ok)return rateLimitResponse(rl)
  try{
    const {id}=await params
    const complaint=await db.complaints.findUnique({where:{id}})
    if(!complaint)return NextResponse.json({error:'Complaint not found'},{status:404})
    if(complaint.status!=='in_review')return NextResponse.json({error:'Only a complaint under review may receive a remedy link'},{status:409})
    const options=await db.$transaction(tx=>complaintRemedyOptions(tx,complaint))
    return NextResponse.json({success:true,data:options})
  }catch(error){
    console.error('Complaint remedy options failed',error)
    return NextResponse.json({error:'Unable to read reconciled complaint remedies'},{status:500})
  }
}
