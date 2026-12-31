import {mobileProjection,parseMobileReference,providers,saveMobileReference} from '@/lib/mobile-reference'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id
    const mfs = await db.paymentMethods.findMany({
      where: {
        userId,
        type: { in: [...providers] },
      },
      orderBy:[{isDefault:'desc'},{createdAt:'desc'},{id:'asc'}],
    })

    return NextResponse.json({
      success: true,
      data:mfs.map(mobileProjection),
    },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'payment-methods-create', 10, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const parsed=parseMobileReference(await request.json().catch(()=>null))
    if(!parsed)return NextResponse.json({error:'Enter a supported provider and valid Bangladeshi mobile number. Account classification is optional.'},{status:400})
    const result=await saveMobileReference(auth.user.id,parsed)
    return NextResponse.json({success:true,...result,message:'Saved reference only; no wallet association or payment was authorized.'},{status:result.created?201:200,headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
