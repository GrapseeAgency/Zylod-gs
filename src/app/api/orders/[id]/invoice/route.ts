import { buildOrderStatementDetail } from '@/lib/order-statement-detail'
import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { documentScope, findFinancialOrder } from '@/lib/order-financials'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  try {
    const { id } = await params
    const order = await findFinancialOrder(id)
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    const scope = await documentScope(auth.user, order, request.nextUrl.searchParams.get('scope') === 'supplier')
    if (scope === false) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    const statement = await buildOrderStatementDetail(order, scope)
    return NextResponse.json({ success: true, data: statement })
  } catch (error) {
    console.error('Order statement error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
