'use client'
import { OfferUnavailablePanel } from './offer-unavailable-panel'

export function ExchangeRequestPage() {
  return <OfferUnavailablePanel title="Automatic exchange unavailable" message="We cannot create or price a replacement through this flow. Contact support about an existing order or use the eligible return process. Your order status has not changed." orderRelated />
}
export default ExchangeRequestPage
