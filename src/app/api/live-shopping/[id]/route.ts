import { NextRequest, NextResponse } from 'next/server'
import { liveBroadcastAvailable, LIVE_STREAM_REASON, unavailableProgram, recordedBroadcastPresentation } from '@/lib/merchandising-availability'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { resolveSupplierProfile } from '@/lib/supplier-scope'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/live-shopping/[id]
 * Retrieve live stream room state, featured products, and live factory info.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const stream = await db.liveStreams.findUnique({
      where: { id },
    })

    if (!stream) {
      return NextResponse.json({ error: 'Live stream session not found' }, { status: 404 })
    }

    const supplier = await db.supplierProfiles.findUnique({
      where: { id: stream.supplierId },
      select: {
        id: true,
        companyName: true,
        ratingAvg: true,
        ratingCount: true,
        storeCustomization: { select: { logoUrl: true } },
      },
    })

    if (!supplier) return NextResponse.json({error:'Showcase not available'},{status:404})
    // This is an explicitly curated catalog showcase, never unrelated
    // fallback goods or a guessed broadcast-specific discounted price.
    const prodIds=[...new Set((stream.featuredProductIds??'').split(',').map(s=>s.trim()).filter(Boolean))]
    const products=prodIds.length?await db.products.findMany({where:{id:{in:prodIds},supplierId:stream.supplierId,isActive:true,isApproved:true},select:{id:true,name:true,basePrice:true,thumbnailUrl:true,stockQuantity:true,currency:true,unit:true,bundleSize:true,moq:true}}):[]
    const byId=new Map(products.map(p=>[p.id,p]))
    return NextResponse.json({
      success:true,program:unavailableProgram(LIVE_STREAM_REASON),
      data:{id:stream.id,supplierId:stream.supplierId,title:stream.title,description:stream.description,thumbnailUrl:stream.thumbnailUrl,scheduledAt:stream.scheduledAt,endedAt:stream.endedAt,
        ...recordedBroadcastPresentation(stream),supplierName:supplier.companyName??null,supplierLogo:supplier.storeCustomization?.logoUrl??null,supplierRating:supplier.ratingCount>0?supplier.ratingAvg:null,supplierRatingCount:supplier.ratingCount,
        featuredProducts:prodIds.map(id=>byId.get(id)).filter(Boolean),liveMessages:[],purchaseMode:'ordinary_catalog_only',broadcastDiscountAvailable:false},
      })
  } catch (error) {
    console.error('Live shopping stream GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}


const StreamActionSchema = z
  .object({ action: z.enum(['start', 'end']) })
  .strict()

/**
 * PATCH /api/live-shopping/[id] (Task 142) — the host's real broadcast
 * control. 'start' flips isLive on (the moment the room actually opens);
 * 'end' flips it off and stamps endedAt. Owner (the stream's own supplier
 * profile) or an admin; audited — going live is a public promise about a
 * real store.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'live-shopping-control', 20, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params
    const parsed = StreamActionSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'action must be "start" or "end"' }, { status: 400 })
    }

    const stream = await db.liveStreams.findUnique({ where: { id } })
    if (!stream) {
      return NextResponse.json({ error: 'Stream not found' }, { status: 404 })
    }

    if (auth.user.userType !== 'admin') {
      const profile = await resolveSupplierProfile(auth.user)
      if (!profile || profile.id !== stream.supplierId) {
        return NextResponse.json({ error: 'Only the host store can control this broadcast' }, { status: 403 })
      }
    }

    if (parsed.data.action === 'start') {
      if (!liveBroadcastAvailable()) return NextResponse.json({error:LIVE_STREAM_REASON,...unavailableProgram(LIVE_STREAM_REASON)},{status:409})
      if (stream.isLive) {
        return NextResponse.json({ error: 'This broadcast is already live' }, { status: 409 })
      }
      const updated = await db.liveStreams.update({
        where: { id },
        data: { isLive: true, endedAt: null },
      })
      await db.auditLogs
        .create({
          data: {
            actorId: auth.user.id,
            action: 'live_stream_started',
            entityType: 'liveStreams',
            entityId: id,
            metadata: JSON.stringify({ title: stream.title, supplierId: stream.supplierId }),
          },
        })
        .catch(() => { /* evidence, not a gate */ })
      return NextResponse.json({ success: true, data: updated })
    }

    // Only close an existing recorded flag. This is not proof that an
    // external broadcast stopped; no provider is connected to this action.
    if (!stream.isLive) return NextResponse.json({error:'No prior open session flag to close'},{status:409})
    const updated=await db.$transaction(async tx=>{
      const moved=await tx.liveStreams.updateMany({where:{id,isLive:true},data:{isLive:false,endedAt:new Date()}})
      if(moved.count!==1)return null
      const record=await tx.liveStreams.findUniqueOrThrow({where:{id}})
      await tx.auditLogs.create({data:{actorId:auth.user!.id,action:'live_stream_record_closed',entityType:'liveStreams',entityId:id,metadata:JSON.stringify({title:stream.title,supplierId:stream.supplierId,previouslyRecordedLiveFlag:true,providerContacted:false,providerVerified:false})}})
      return record
    })
    if(!updated)return NextResponse.json({error:'Recorded session already closed'},{status:409})
    return NextResponse.json({ success:true,data:{...updated,...recordedBroadcastPresentation(updated)},recordClosed:true,message:'The prior recorded session flag was closed; no external streaming service was contacted.' })
  } catch (error) {
    console.error('Live shopping stream PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
