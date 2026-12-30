import {savedProduct,projectSaved} from '@/lib/saved-product-projection'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request:NextRequest,{params}:{params:Promise<{itemId:string}>}) {
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  try{
    const {itemId}=await params
    const row=await db.savedForLater.findFirst({where:{id:itemId,userId:auth.user.id},include:{product:savedProduct}})
    if(!row)return NextResponse.json({error:'This saved item is no longer here.'},{status:404})
    return NextResponse.json({success:true,data:projectSaved(row)})
  }catch(error){console.error('Saved item read failed',error);return NextResponse.json({error:'Could not load saved item.'},{status:500})}
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ itemId: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'save-for-later-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { itemId } = await params
    await db.savedForLater.deleteMany({
      where: { id: itemId, userId: auth.user.id }
    })
    return NextResponse.json({ success: true, message: 'Item removed' })
  } catch (error) {
    console.error('SaveForLater DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
