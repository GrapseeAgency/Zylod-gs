package com.zylod.wholesale.ui.nav

/** True only where the entered destination belongs to the visible native parent.
 * These paths must preserve both the original page and its exact entry query. */
internal fun retainsNativeParent(route:String?,parent:String?,page:String,query:String):Boolean {
    if(route?.startsWith("native/")!=true) return false
    return when(parent) {
        "notifications","notifications-page","notification-center" -> page=="notification-detail"
        "rfq-list" -> page=="order-detail"
        "order-detail" -> page=="reorder"
        "my-samples","sample-orders" -> page=="my-samples" && query.startsWith("sampleId=")
        "notification-detail" -> page in setOf("rfq-list","my-samples","ticket-detail","order-detail","seller-ticket-detail","seller-order-detail","dispute-detail")
        "supplier-orders","seller-orders" -> page=="seller-order-detail"
        else -> false
    }
}
