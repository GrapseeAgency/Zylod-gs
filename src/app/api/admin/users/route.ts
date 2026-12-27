import {z} from 'zod'
import {randomUUID} from 'node:crypto'
import { invalidateKycCaches } from '@/lib/kyc-private'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'

/**
 * GET /api/admin/users — list all users with profiles (ADMIN ONLY)
 * Query params: page, limit, role (buyer|supplier|admin), status, search
 */
export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }
  try {
    const { searchParams } = request.nextUrl
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 20)))
    const role = searchParams.get('role') || ''
    const status = searchParams.get('status') || ''
    const search = searchParams.get('search') || ''

    const skip = (page - 1) * limit

    const where: Record<string, unknown> = {}
    if (role) where.userType = role
    if (status) where.accountStatus = status
    if (search) {
      where.OR = [
        { email: { contains: search } },
        { phone: { contains: search } },
        { buyerProfile: { fullName: { contains: search } } },
        { supplierProfile: { companyName: { contains: search } } },
      ]
    }

    const [users, total] = await Promise.all([
      db.users.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true, userType: true, email: true, phone: true, accountStatus: true,
          createdAt: true, isEmailVerified: true, isPhoneVerified: true,
          buyerProfile: { select: { fullName: true, businessName: true, businessType: true, profileCompletionPct: true } },
          supplierProfile: { select: { id: true, companyName: true, verificationStatus: true, ratingAvg: true } },
          _count: { select: { orders: true, reviews: true, rfqRequests: true } },
        },
      }),
      db.users.count({ where }),
    ])

    const data = users.map(u => ({
      id: u.id,
      userType: u.userType,
      email: u.email,
      phone: u.phone,
      accountStatus: u.accountStatus,
      createdAt: u.createdAt,
      isEmailVerified: u.isEmailVerified,
      isPhoneVerified: u.isPhoneVerified,
      fullName: u.buyerProfile?.fullName || null,
      businessName: u.buyerProfile?.businessName || null,
      companyName: u.supplierProfile?.companyName || null,
      verificationStatus: u.supplierProfile?.verificationStatus || null,
      ratingAvg: u.supplierProfile?.ratingAvg || 0,
      orderCount: u._count.orders,
      reviewCount: u._count.reviews,
      quoteRequestCount: u._count.rfqRequests,
    }))

    return NextResponse.json({
      success: true,
      data,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    })
  } catch (error) {
    console.error('Admin users GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * PATCH /api/admin/users — update user account status (suspend/reactivate)
 * Body: { userId, action: 'suspend' | 'activate' | 'ban', reason?: string }
 */
export async function PATCH(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'admin-users-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const parsed=z.object({userId:z.string().min(1).max(100),action:z.enum(['suspend','activate','ban']),reason:z.string().trim().max(500).optional()}).strict().safeParse(await request.json().catch(()=>null))
    if(!parsed.success)return NextResponse.json({error:'A user identifier and valid action are required'},{status:400})
    const {userId,action,reason}=parsed.data
    const accountStatus=action==='suspend'?'suspended':action==='ban'?'banned':'active'
    if(action!=='activate'&&(!reason||reason.length<3))return NextResponse.json({error:'Record a substantive moderation reason'},{status:422})
    const actorId=auth.user.id
    const result=await db.$transaction(async tx=>{
      const current=await tx.users.findUnique({where:{id:userId},select:{id:true,userType:true,accountStatus:true}})
      if(!current)return {status:404,error:'User not found'}
      if(current.userType==='admin')return {status:403,error:'Privileged administrator accounts require the dedicated authorized administrator governance process'}
      if(current.accountStatus===accountStatus)return {status:409,error:'User already has the requested account status'}
      const now=new Date()
      const changed=await tx.users.updateMany({where:{id:userId,accountStatus:current.accountStatus},data:{
        accountStatus,suspensionReason:action==='activate'?null:reason!,
        suspensionRef:action==='activate'?null:'ACCOUNT-'+randomUUID(),
        suspendedAt:action==='activate'?null:now,
      }})
      if(changed.count!==1)return {status:409,error:'Account status changed; reload before deciding'}
      // Old sessions must never become usable again after a later reactivation.
      await tx.sessions.deleteMany({where:{userId}})
      await tx.otpCodes.updateMany({where:{userId,isUsed:false},data:{isUsed:true}})
      if(action!=='activate')await tx.pushTokens.deleteMany({where:{userId}})
      const user=await tx.users.findUniqueOrThrow({where:{id:userId},select:{id:true,userType:true,email:true,phone:true,accountStatus:true,suspensionReason:true,suspensionRef:true,suspendedAt:true,createdAt:true,updatedAt:true}})
      await tx.auditLogs.create({data:{actorId,action:'user_'+action,entityType:'users',entityId:userId,metadata:JSON.stringify({reason:reason??null,before:current.accountStatus,after:accountStatus})}})
      return {user,status:200}
    })
    if(result.status!==200)return NextResponse.json({error:result.error},{status:result.status})
    const user=result.user
    invalidateKycCaches()

    return NextResponse.json({ success: true, data: user })
  } catch (error) {
    console.error('Admin users PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
