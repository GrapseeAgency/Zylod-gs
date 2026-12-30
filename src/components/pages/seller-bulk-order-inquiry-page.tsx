'use client'

import {CustomerRfqInboxPage} from './customer-rfq-inbox-page'

/** A bulk inquiry is an RFQ, not a second quote contract. Preserve both old
 * deep-link keys and let the canonical seller flow own all writes and revisions. */
export function SellerBulkOrderInquiryPage(){
  return <CustomerRfqInboxPage legacyBulkEntry/>
}
export default SellerBulkOrderInquiryPage
