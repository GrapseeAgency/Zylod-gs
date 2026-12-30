import type { buildFinancialStatement } from '@/lib/order-financials'

type Statement = Awaited<ReturnType<typeof buildFinancialStatement>>

/** Both list UIs render a register, not each full document in the book.
 * Read current financial amounts from the same authoritative calculation;
 * never send the line list, addresses or document payload until opened. */
export function statementArchiveSummary(s: Statement) {
  return {
    id: s.id, orderNumber: s.orderNumber, invoiceNumber: s.invoiceNumber,
    documentType: s.documentType, date: s.date, dueDate: s.dueDate,
    paymentStatus: s.paymentStatus, buyerName: s.buyerName, itemsCount: s.itemsCount,
    subtotal: s.subtotal, shipping: s.shipping, grandTotal: s.grandTotal,
    heldSupplierProceeds: s.heldSupplierProceeds,
    releasedSupplierProceeds: s.releasedSupplierProceeds,
  }
}
