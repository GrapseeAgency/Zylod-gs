import { Prisma } from '@prisma/client'
import type { AuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { parseAddressSnapshot } from '@/lib/addresses'

export const financialInclude = {
  buyer: { select: { id: true, buyerProfile: { select: { fullName: true, businessName: true } } } },
  shippingAddress: true,
  subOrders: {
    include: {
      items: {
        include: {
          product: {
            select: {
              name: true, sku: true, unit: true,
              images: { take: 1, orderBy: { sortOrder: 'asc' as const } },
              supplier: { select: { id: true, companyName: true } },
            },
          },
          variant: { select: { variantName: true, variantValue: true } },
        },
      },
    },
  },
  payments: { select: { method: true, status: true, amount: true, paidAt: true } },
} satisfies Prisma.ordersInclude
export type FinancialOrder = Prisma.ordersGetPayload<{ include: typeof financialInclude }>
const cent = (n: number) => Math.round(n * 100)
const money = (n: number) => cent(n) / 100

function identity() {
  // A marketplace statement is not a statutory VAT invoice. Do not print an
  // invented legal issuer or claim VAT exemption; separately collected VAT
  // and legally issued document numbers are not recorded by checkout.
  return {
    name: process.env.ZYLOD_BILLING_NAME?.trim() || 'Zylod marketplace (order statement)',
    address: process.env.ZYLOD_BILLING_ADDRESS?.trim() || '',
    city: process.env.ZYLOD_BILLING_CITY?.trim() || '',
    country: process.env.ZYLOD_BILLING_COUNTRY?.trim() || '',
    phone: process.env.ZYLOD_BILLING_PHONE?.trim() || '',
    email: process.env.ZYLOD_BILLING_EMAIL?.trim() || '',
    taxId: process.env.ZYLOD_BILLING_TIN?.trim() || '',
  }
}
function capture(order: FinancialOrder) {
  const a = parseAddressSnapshot(order.shippingAddressSnapshot) || order.shippingAddress
  return {
    version: 1 as const,
    originalTotal: money(order.totalAmount),
    company: identity(),
    buyer: {
      name: order.buyer.buyerProfile?.fullName || '',
      businessName: order.buyer.buyerProfile?.businessName ?? null,
      address: a?.addressLine1 || '',
      city: a?.city || '',
      district: a?.district || '',
      country: a?.country || '',
    },
    shipments: order.subOrders.map(so => ({
      id: so.id, supplierId: so.supplierId,
      items: so.items.map(it => ({
        id: it.id, name: it.product.name, productName: it.product.name,
        productImage: it.product.images[0]?.imageUrl ?? null,
        sku: it.product.sku || '', unit: it.product.unit, supplier: it.product.supplier.companyName,
        variant: it.variant ? `${it.variant.variantName}: ${it.variant.variantValue}` : null,
        quantity: it.quantity, unitPrice: it.unitPrice, total: money(it.totalPrice), totalPrice: money(it.totalPrice),
      })),
      subtotal: money(so.subtotal), shipping: so.shippingCost === null ? null : money(so.shippingCost),
    })),
  }
}
type Snapshot = ReturnType<typeof capture>
function saved(order: FinancialOrder): Snapshot | null {
  if (!order.financialSnapshot) return null
  try {
    const s = JSON.parse(order.financialSnapshot) as Snapshot
    return s.version === 1 && Array.isArray(s.shipments) && s.company && s.buyer ? s : null
  } catch { return null }
}

/** Call once, inside the order creation transaction, after line items exist. */
export async function snapshotOrderFinancials(tx: Prisma.TransactionClient, orderId: string) {
  const order = await tx.orders.findUnique({ where: { id: orderId }, include: financialInclude })
  if (!order) throw new Error('Missing order for financial snapshot')
  if (order.financialSnapshot) return
  await tx.orders.update({ where: { id: orderId }, data: { financialSnapshot: JSON.stringify(capture(order)) } })
}

/** Scope by the actual suborder seller, not a product’s current owner. */
export async function documentScope(user: AuthUser, order: FinancialOrder): Promise<string | null | false> {
  if (user.userType === 'admin' || order.buyerId === user.id) return null
  if (user.userType !== 'supplier') return false
  const seller = await db.supplierProfiles.findUnique({ where: { userId: user.id }, select: { id: true } })
  return seller && order.subOrders.some(so => so.supplierId === seller.id) ? seller.id : false
}

/** One financial presentation for all five routes. Frozen identities and
 * priced lines for new orders; historical records are clearly identified.
 * Current cancellation status/charge/receipt values remain live ledger facts.
 * Seller statements reveal ONLY goods and quoted freight from their own
 * shipments; a buyer's platform discounts and sibling payments are not
 * allocated as seller cash unless an explicit settlement ledger establishes it.
 */
export function buildFinancialStatement(order: FinancialOrder, supplierId: string | null) {
  const stored = saved(order)
  const snapshot = stored ?? capture(order)
  const activeRows = order.subOrders.filter(so => so.status !== 'cancelled' && (!supplierId || so.supplierId === supplierId))
  const selected = snapshot.shipments.filter(s => activeRows.some(so => so.id === s.id))
  const items = selected.flatMap(s => s.items)
  const subtotal = money(items.reduce((acc, x) => acc + x.total, 0))
  const shipping = money(activeRows.reduce((acc, x) => acc + (x.shippingCost ?? 0), 0))
  const sellerGoods = money(activeRows.reduce((acc, x) => acc + x.subtotal, 0))
  const total = supplierId ? money(sellerGoods + shipping) : money(order.totalAmount)
  const discount = Math.max(0, money(subtotal + shipping - total))
  const otherCharge = Math.max(0, money(total - subtotal - shipping))
  const methods = [...new Set(order.payments.filter(p => p.status !== 'failed').map(p => p.method))]
  const verifiedReceived = supplierId ? null : money(order.payments.filter(p => p.status === 'success').reduce((s, p) => s + p.amount, 0))
  const sellerNames = [...new Set(items.map(it => it.supplier).filter(Boolean))]
  const d = order.placedAt.toISOString()
  return {
    id: order.id, invoiceNumber: `INV-${order.orderNumber}${supplierId ? '-SUP' : ''}`,
    orderNumber: order.orderNumber, orderDate: d, date: d, invoiceDate: d, dueDate: null,
    documentType: supplierId ? 'supplier_order_statement' : 'order_statement',
    taxStatus: 'not_separately_recorded' as const, taxDocumentIssued: false,
    mushakNumber: null, vatRate: null, vatAmount: 0, tax: 0, // no separately charged amount in the order record
    snapshotStatus: stored ? 'order_time' : 'legacy_current_record',
    originalTotal: supplierId ? null : snapshot.originalTotal,
    company: snapshot.company, buyer: { ...snapshot.buyer, tin: null },
    seller: { name: sellerNames.join(', '), address: '', tin: null, bin: null },
    billTo: snapshot.buyer, shipTo: snapshot.buyer,
    shippingAddress: snapshot.buyer.address ? snapshot.buyer : null,
    items, itemsCount: items.length, buyerName: snapshot.buyer.businessName || snapshot.buyer.name,
    subtotal, sellerGoods, shipping, shippingCost: shipping, shippingFee: shipping, discount, otherCharge,
    grandTotal: total, total, currency: 'BDT',
    status: order.paymentStatus, paymentStatus: order.paymentStatus,
    paymentStatusScope: 'order',
    paymentMethod: supplierId ? null : methods.join(', ') || null,
    verifiedReceived,
  }
}

export async function findFinancialOrder(id: string) {
  return db.orders.findFirst({ where: { OR: [{ id }, { orderNumber: id }] }, include: financialInclude })
}
