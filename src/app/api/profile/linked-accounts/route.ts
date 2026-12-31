import { mutateLinkedAccount,viewContactHandles } from '@/lib/linked-account-mutation'
import { ProfileIntegrityError } from '@/lib/profile-identity'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
const linkedAccountSchema = z
  .object({
    provider: z.enum(['facebook', 'google', 'whatsapp', 'instagram']),
    handle: z.string().trim().min(1).max(100),
  })
  .strict()

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-linked-accounts', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    return NextResponse.json({success:true,data:await db.$transaction(tx=>viewContactHandles(tx,auth.user!.id))},{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Linked accounts GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-linked-accounts-write', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const parsed = linkedAccountSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      return NextResponse.json(
        { error: first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request body' },
        { status: 400 }
      )
    }

    const accounts=await mutateLinkedAccount(auth.user.id,{type:'add',...parsed.data})
    return NextResponse.json({success:true,data:{accounts}},{status:201})
  } catch (error) {
    if(error instanceof ProfileIntegrityError)return NextResponse.json({error:error.message},{status:error.status})
    console.error('Linked accounts POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
