import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { buildFinancialStatement, documentScope, financialInclude } from '@/lib/order-financials'
import type { Prisma } from '@prisma/client'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  try {
    const user = auth.user
    const where: Prisma.ordersWhereInput = user.userType === 'admin' ? {} : { buyerId: user.id }
    if (user.userType === 'supplier') {
      const supplier = await db.supplierProfiles.findUnique({ where: { userId: user.id }, select: { id: true } })
      if (supplier) { delete where.buyerId; where.subOrders = { some: { supplierId: supplier.id } } }
    }
    const status = request.nextUrl.searchParams.get('status')
    if (status && status !== 'all') where.paymentStatus = status
    const rows = await db.orders.findMany({ where, orderBy: { createdAt: 'desc' }, take: 40, include: financialInclude })
    const statements: Array<Awaited<ReturnType<typeof buildFinancialStatement>>> = []
    for (const row of rows) {
      const scope = await documentScope(user, row)
      if (scope !== false) statements.push(await buildFinancialStatement(row, scope))
    }
    return NextResponse.json({ success: true, data: statements })
  } catch (error) {
    console.error('Order statements error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
