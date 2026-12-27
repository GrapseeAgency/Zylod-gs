'use client'

import { SellerOrderDetailPage } from '@/components/pages/seller-order-detail-page'

/** Legacy path uses the canonical shipment-specific fulfillment view. It
 * neither chooses a shipment automatically nor books a courier. */
export function SellerOrderFulfillmentPage(){
  return <SellerOrderDetailPage/>
}
export default SellerOrderFulfillmentPage
