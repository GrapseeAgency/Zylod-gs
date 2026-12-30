package com.zylod.wholesale.ui.nav

/** True only where the entered destination belongs to the visible native parent.
 * These paths must preserve both the original page and its exact entry query. */
internal fun retainsNativeParent(route:String?,parent:String?,page:String,query:String):Boolean {
    if(route?.startsWith("native/")!=true) return false
    // Commercial documents only drill down from an actually selected
    // order. Generic missing-document/help destinations remain siblings.
    val orderSelected=query.split('&').any{it.startsWith("orderId=") && it.substringAfter('=').isNotBlank()}
    return when(parent) {
        "invoice-management","seller-tax-invoices" -> orderSelected && page in setOf("order-invoice","order-receipt","order-invoice-download")
        "order-receipt" -> orderSelected && page=="order-invoice"
        "invoice","order-invoice" -> orderSelected && page=="order-invoice-download"
        // Keep the filtered ledger and selected entry for hardware Back;
        // a generic support navigation is not a transfer-specific child.
        "transaction-history" -> page=="transaction-detail" && query.startsWith("id=") && query.substringAfter("id=").isNotBlank()
        "transaction-detail" -> (page=="payment-history" && query.isEmpty()) || (page=="submit-ticket" && Regex("walletDraft=[a-f0-9-]{36}").matches(query))
        "payment-history" -> orderSelected && page=="order-invoice"
        "notifications","notifications-page","notification-center" -> page=="notification-detail"
        "rfq-list" -> page=="order-detail"
        "order-detail" -> page=="reorder"
        "my-samples","sample-orders" -> page=="my-samples" && query.startsWith("sampleId=")
        "notification-detail" -> page in setOf("rfq-list","my-samples","ticket-detail","order-detail","seller-ticket-detail","seller-order-detail","dispute-detail")
        "supplier-orders","seller-orders" -> page=="seller-order-detail"
        else -> false
    }
}
