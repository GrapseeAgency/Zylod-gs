import { mutateLinkedAccount } from '@/lib/linked-account-mutation'
import { ProfileIntegrityError } from '@/lib/profile-identity'
import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'

/**
 * DELETE /api/profile/linked-accounts/[id] — remove one linked contact handle
 * from the signed-in user's userSettings row by its entry id. 404 when the
 * entry does not exist. These are the user's own settings, so there is no
 * cross-user surface here: the id is only ever matched within the
 * authenticated user's own row. Every change is audit-logged.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-linked-accounts-write', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    const accounts=await mutateLinkedAccount(auth.user.id,{type:'remove',id})
    return NextResponse.json({success:true,data:{accounts}})
  } catch (error) {
    if(error instanceof ProfileIntegrityError)return NextResponse.json({error:error.message},{status:error.status})
    console.error('Linked accounts DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
