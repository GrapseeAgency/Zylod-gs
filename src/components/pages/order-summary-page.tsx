'use client'

import { CheckoutPage } from './checkout-page'

// Legacy order-summary URLs must use the same selected-line and retry
// contract as checkout, never a second all-cart submission path.
export function OrderSummaryPage({ pageParams }: { pageParams?: Record<string, string> }) {
  return <CheckoutPage pageParams={pageParams} />
}
export default OrderSummaryPage
