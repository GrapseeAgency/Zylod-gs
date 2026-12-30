package com.zylod.wholesale.ui.nav

/** True only where the entered destination belongs to the visible native parent.
 * These paths must preserve both the original page and its exact entry query. */
internal fun retainsNativeParent(route:String?,parent:String?,page:String,query:String):Boolean {
    if(route?.startsWith("native/")!=true) return false
    return when(parent) {
        // Keep the filtered ledger and selected entry for hardware Back;
        // a generic support navigation is not a transfer-specific child.
        "transaction-history" -> page=="transaction-detail" && query.startsWith("id=") && query.substringAfter("id=").isNotBlank()
        "transaction-detail" -> page=="submit-ticket" && Regex("walletDraft=[a-f0-9-]{36}").matches(query)
        "notifications","notifications-page","notification-center" -> page=="notification-detail"
        "rfq-list" -> page=="order-detail"
        "order-detail" -> page=="reorder"
        "my-samples","sample-orders" -> page=="my-samples" && query.startsWith("sampleId=")
        "notification-detail" -> page in setOf("rfq-list","my-samples","ticket-detail","order-detail","seller-ticket-detail","seller-order-detail","dispute-detail")
        "supplier-orders","seller-orders" -> page=="seller-order-detail"
        else -> false
    }
}
