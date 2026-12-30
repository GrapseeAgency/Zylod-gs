'use client'
export interface BookingLedgerPagination {
  page: number
  limit: number
  total: number
  totalPages: number
  hasMore: boolean
}
export type BookingLineBasis = { unit:string; baseUnit:string; bundleSize:number|null } | null
export function bookingQuantity(quantity: number, basis: BookingLineBasis) {
  if (!basis) return `${quantity} (unit not recorded)`
  return basis.bundleSize == null ? `${quantity} ${basis.unit}` : `${quantity} × bundle of ${basis.bundleSize} ${basis.baseUnit}`
}
export function BookingLedgerControls({pagination:p,change}:{pagination:BookingLedgerPagination;change:(page:number)=>void}) {
  return <div className="mt-3 space-y-2">
    <p className="text-xs text-muted-foreground">Line values are before discounts, fees and refunds. The paid-order total uses order status, not verified receipts or seller earnings. Product names are from the current catalog.</p>
    {p.totalPages>1 && <nav aria-label="Order line pages" className="flex flex-wrap items-center justify-center gap-3 text-sm">
      <button type="button" className="min-h-11 px-3 disabled:opacity-50" disabled={p.page<=1} onClick={()=>change(p.page-1)}>Previous</button>
      <span>Page {p.page} of {p.totalPages} · {p.total} lines</span>
      <button type="button" className="min-h-11 px-3 disabled:opacity-50" disabled={!p.hasMore} onClick={()=>change(p.page+1)}>Next</button>
    </nav>}
  </div>
}
