import { buildOrderStatementDetail } from '@/lib/order-statement-detail'
import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { buildFinancialStatement, documentScope, findFinancialOrder, financialInclude } from '@/lib/order-financials'
import { db } from '@/lib/db'
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  try {
    const { id } = await params
    const order = await findFinancialOrder(id)
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    const scope = await documentScope(auth.user, order)
    if (scope === false) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    const statement = await buildOrderStatementDetail(order, scope)
    const orders = await db.orders.findMany({ where: scope ? { subOrders: { some: { supplierId: scope } }, buyerId: order.buyerId } : { buyerId: order.buyerId }, orderBy: { placedAt: 'desc' }, take: 20, include: financialInclude })
    const invoiceHistory = await Promise.all(orders.map(async o => {
      const s = await buildFinancialStatement(o, scope)
      return { invoiceNumber: s.invoiceNumber, date: s.date, amount: s.total, status: s.paymentStatus, downloadUrl: '/api/orders/' + o.id + '/invoice' }
    }))
    return NextResponse.json({ success: true, data: { currentInvoice: statement, invoiceHistory } })
  } catch (error) {
    console.error('Order statement error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
