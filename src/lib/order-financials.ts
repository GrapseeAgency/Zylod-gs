import {ordinaryTotalRule,recordedOrdinaryMoney} from './ordinary-settlement'
import { recordedStatementLineRounding } from './statement-line-rounding'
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
              name: true, sku: true, unit: true,bundleSize:true,
              images: { take: 1, orderBy: { sortOrder: 'asc' as const } },
              supplier: { select: { id: true, companyName: true } },
            },
          },
          variant: { select: { variantName: true, variantValue: true,sku:true } },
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
function capture(order: FinancialOrder,rule?:typeof ordinaryTotalRule) {
  const project=(n:number)=>recordedOrdinaryMoney(n,rule===ordinaryTotalRule)
  const a = parseAddressSnapshot(order.shippingAddressSnapshot) || order.shippingAddress
  return {
    version: 2 as const,
    ...(rule?{purchaseTotalRule:rule}:{}),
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
        sku: it.variant?.sku?.trim() || it.product.sku || '',
        productSku:it.product.sku||null, variantSku:it.variant?.sku||null,
        unit:it.product.bundleSize&&it.product.bundleSize>1?'bundle':it.product.unit,
        baseUnit:it.product.unit,bundleSize:it.product.bundleSize&&it.product.bundleSize>1?it.product.bundleSize:null,
        supplier: it.product.supplier.companyName,
        variant: it.variant ? `${it.variant.variantName}: ${it.variant.variantValue}` : null,
        quantity: it.quantity, unitPrice: it.unitPrice, total: project(it.totalPrice), totalPrice: project(it.totalPrice),
      })),
      subtotal: project(so.subtotal), shipping: so.shippingCost === null ? null : money(so.shippingCost),
    })),
  }
}
type Snapshot = Omit<ReturnType<typeof capture>,'version'> & {version:1|2}
function saved(order: FinancialOrder): Snapshot | null {
  if (!order.financialSnapshot) return null
  try {
    const s = JSON.parse(order.financialSnapshot) as Snapshot
    return (s.version === 1 || s.version === 2) && Array.isArray(s.shipments) && s.company && s.buyer ? s : null
  } catch { return null }
}

/** Call once, inside the order creation transaction, after line items exist. */
export async function snapshotOrderFinancials(tx: Prisma.TransactionClient, orderId: string,rule?:typeof ordinaryTotalRule) {
  const order = await tx.orders.findUnique({ where: { id: orderId }, include: financialInclude })
  if (!order) throw new Error('Missing order for financial snapshot')
  if (order.financialSnapshot) return
  await tx.orders.update({ where: { id: orderId }, data: { financialSnapshot: JSON.stringify(capture(order,rule)) } })
}

/** Scope by the actual suborder seller, not a product’s current owner. */
export async function requestedDocumentScope(user:AuthUser,order:FinancialOrder,book:string|null){
  if(book==='purchases'||book==='management')return (book==='management'&&user.userType==='admin')||order.buyerId===user.id?null:false
  if(book==='supplier')return documentScope(user,order,true)
  if(book==='operator')return user.userType==='admin'?null:false
  return book===null?documentScope(user,order):false
}

export async function documentScope(user: AuthUser, order: FinancialOrder, supplierOnly = false): Promise<string | null | false> {
  if (!supplierOnly && (user.userType === 'admin' || order.buyerId === user.id)) return null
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
export async function buildFinancialStatement(order: FinancialOrder, supplierId: string | null) {
  const stored = saved(order)
  const snapshot = stored ?? capture(order)
  const reconciliation=await readOrderReconciliation(order.id,supplierId)
  const cancelledWithEvidence=!supplierId && order.paymentStatus==='refunded' && reconciliation.cancellationRefund!==null
  // A reconciled paid cancellation retains the original charged lines for
  // audit; the net obligation and paid/refunded amounts are explicit below.
  const activeRows = order.subOrders.filter(so => ((cancelledWithEvidence&&reconciliation.cancellationScopeIds.includes(so.id))||so.status !== 'cancelled') && (!supplierId || so.supplierId === supplierId))
  const selected = snapshot.shipments.filter(s => activeRows.some(so => so.id === s.id))
  const items = selected.flatMap(s => s.items).map(item=>({...item,baseUnit:item.baseUnit??null,bundleSize:item.bundleSize??null,productSku:item.productSku??null,variantSku:item.variantSku??null}))
  const subtotal = money(items.reduce((acc, x) => acc + x.total, 0))
  const shipping = money(activeRows.reduce((acc, x) => acc + (x.shippingCost ?? 0), 0))
  const exactOrdinary=stored?.purchaseTotalRule===ordinaryTotalRule
  const sellerGoods = recordedOrdinaryMoney(activeRows.reduce((acc,x)=>acc+x.subtotal,0),exactOrdinary)
  const total = supplierId ? money(sellerGoods + shipping) : money(order.totalAmount)
  const lineRoundingAdjustment = stored ? recordedStatementLineRounding(selected,activeRows,exactOrdinary) : null
  const adjustedGoodsCents = cent(subtotal) + cent(lineRoundingAdjustment ?? 0)
  const unexplained = cent(total) - adjustedGoodsCents - cent(shipping)
  const discount = Math.max(0,-unexplained) / 100
  const otherCharge = Math.max(0,unexplained) / 100
  const methods = [...new Set(order.payments.filter(p => p.status !== 'failed').map(p => p.method))]
  const verifiedReceived = supplierId ? null : money(order.payments.filter(p => p.status === 'success').reduce((s, p) => s + p.amount, 0))
  const verifiedRefunded=supplierId?null:reconciliation.verifiedRefunded
  const netReceived=verifiedReceived===null||verifiedRefunded===null?null:money(verifiedReceived-verifiedRefunded)
  const netCharge=supplierId||verifiedRefunded===null?null:cancelledWithEvidence?0:money(total-verifiedRefunded)
  const balanceDue=netReceived===null||netCharge===null?null:Math.max(0,money(netCharge-netReceived))
  const sellerNames = [...new Set(items.map(it => it.supplier).filter(Boolean))]
  const d = order.placedAt.toISOString()
  return {
    id: order.id, invoiceNumber: `INV-${order.orderNumber}${supplierId ? '-SUP' : ''}`,
    orderNumber: order.orderNumber, orderDate: d, date: d, invoiceDate: d, dueDate: null,
    documentType: supplierId ? 'supplier_order_statement' : 'order_statement',
    taxStatus: 'not_separately_recorded' as const, taxDocumentIssued: false,
    mushakNumber: null, vatRate: null, vatAmount: 0, tax: 0, // no separately charged amount in the order record
    snapshotStatus: stored ? 'order_time' : 'legacy_current_record',
    snapshotVersion: stored?.version??null,
    purchasePackMetadata:stored?.version===2?'order_time':stored?'legacy_not_captured':'current_record_not_order_time',
    originalTotal: supplierId ? null : snapshot.originalTotal,
    company: snapshot.company, buyer: { ...snapshot.buyer, tin: null },
    seller: { name: sellerNames.join(', '), address: '', tin: null, bin: null },
    billTo: snapshot.buyer, shipTo: snapshot.buyer,
    shippingAddress: snapshot.buyer.address ? snapshot.buyer : null,
    items, itemsCount: items.length, buyerName: snapshot.buyer.businessName || snapshot.buyer.name,
    freightEvidence:{includedAmount:shipping,quotedShipments:activeRows.filter(so=>so.shippingCost!==null).length,separateShipments:activeRows.filter(so=>so.shippingCost===null).length},
    subtotal, sellerGoods, shipping, shippingCost: shipping, shippingFee: shipping, discount, otherCharge, lineRoundingAdjustment,
    grandTotal: total, total, currency: 'BDT',
    status: order.paymentStatus, paymentStatus: order.paymentStatus,
    paymentStatusScope: 'order',
    paymentMethod: supplierId ? null : methods.join(', ') || null,
    verifiedReceived,verifiedRefunded,netReceived,netCharge,balanceDue,
    cancellationRefund:reconciliation.cancellationRefund,
    refundedSupplierProceeds:reconciliation.sellerRefunded,
    heldSupplierProceeds:reconciliation.sellerHeld,
    releasedSupplierProceeds:reconciliation.sellerReleased,
    refundEvidenceStatus:reconciliation.refundEvidenceStatus,
  }
}

export async function findFinancialOrder(id: string) {
  return db.orders.findFirst({ where: { OR: [{ id }, { orderNumber: id }] }, include: financialInclude })
}

// Buyer receives only their own verified outgoing records, never the private
// source evidence identifier. A seller reads only its own explicit allocations
// and escrow balances, not sibling settlements or buyer remittance references.
export async function readOrderReconciliation(orderId:string,supplierId:string|null){
  if(supplierId){
    const [allocations,holds] = await Promise.all([
      db.refundFundingAllocations.aggregate({where:{orderId,supplierId},_sum:{amount:true}}),
      db.escrowAccounts.groupBy({by:['status'],where:{orderId,supplierId},_sum:{amount:true}}),
    ])
    return {verifiedRefunded:null,cancellationRefund:null as {amount:number;reference:string;method:string;settledAt:string;verification:'operator_attested'}|null,
      sellerRefunded:money(allocations._sum.amount??0),sellerHeld:money(holds.find(h=>h.status==='held')?._sum.amount??0),sellerReleased:money(holds.find(h=>h.status==='released')?._sum.amount??0),
      refundEvidenceStatus:'supplier_scope_only',cancellationScopeIds:[] as string[]}
  }
  const [refunds,cancellation]=await Promise.all([
    db.refunds.findMany({where:{orderId,status:'processed'},select:{id:true,amount:true}}),
    db.outboundTransferRecords.findUnique({where:{rail_ledgerEntryId:{rail:'cancellation_refund',ledgerEntryId:orderId}}}),
  ])
  let cancellationScopeIds:string[]=[]
  if(cancellation?.scopeJson) try {
    const scope=JSON.parse(cancellation.scopeJson)
    if(Array.isArray(scope.cancelledSubOrderIds)&&scope.cancelledSubOrderIds.every((id:unknown)=>typeof id==='string')) cancellationScopeIds=scope.cancelledSubOrderIds
  }catch{/* Historical or malformed scope is not reconstructed. */}
  const ids=refunds.map(r=>r.id)
  const [evidence,allocations]=await Promise.all([
    db.outboundTransferRecords.findMany({where:{rail:'return_refund',ledgerEntryId:{in:ids}},select:{ledgerEntryId:true,amount:true}}),
    db.refundFundingAllocations.findMany({where:{refundId:{in:ids}},select:{refundId:true,amount:true}}),
  ])
  const missing=refunds.some(r=>cent(evidence.find(e=>e.ledgerEntryId===r.id)?.amount??0)!==cent(r.amount)||
    allocations.filter(a=>a.refundId===r.id).reduce((n,a)=>n+cent(a.amount),0)!==cent(r.amount))
  return {verifiedRefunded:money(refunds.reduce((n,r)=>n+r.amount,0)+(cancellation?.amount??0)),
    cancellationRefund:cancellation?{amount:cancellation.amount,reference:cancellation.reference,method:cancellation.method,settledAt:cancellation.settledAt.toISOString(),verification:'operator_attested' as const}:null,
    sellerRefunded:null,sellerHeld:null,sellerReleased:null,refundEvidenceStatus:missing||(cancellation&&!cancellationScopeIds.length)?'historical_or_unallocated':refunds.length||cancellation?'operator_attested':'none_recorded',cancellationScopeIds}
}
