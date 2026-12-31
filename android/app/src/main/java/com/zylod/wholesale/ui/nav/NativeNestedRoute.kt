package com.zylod.wholesale.ui.nav

/** True only where the entered destination belongs to the visible native parent.
 * These paths must preserve both the original page and its exact entry query. */
internal fun retainsNativeParent(route:String?,parent:String?,page:String,query:String,parentQuery:String?=null):Boolean {
    if(route?.startsWith("native/")!=true) return false
    // Commercial documents only drill down from an actually selected
    // order. Generic missing-document/help destinations remain siblings.
    fun q(raw:String?,name:String):String? = raw?.removePrefix("?")?.split('&')?.firstOrNull{it.substringBefore('=')==name}
        ?.substringAfter('=',"")?.let{runCatching{java.net.URLDecoder.decode(it.replace("+","%2B"),"UTF-8")}.getOrNull()}?.takeIf(String::isNotBlank)
    fun product(raw:String?)=q(raw,"productId")?:q(raw,"id")
    fun supplier(raw:String?)=q(raw,"supplierId")
    fun order(raw:String?)=q(raw,"orderId")?:q(raw,"id")
    fun sameProduct()=product(query)?.let{child->parentQuery==null||product(parentQuery)==child}==true
    fun sameSupplier()=supplier(query)?.let{child->parentQuery==null||supplier(parentQuery)==child}==true
    fun sameOrder()=order(query)?.let{child->parentQuery==null||order(parentQuery)==child}==true
    fun selectedCompare()=(q(query,"productIds")?:q(query,"ids"))?.split(',')?.filter(String::isNotBlank)?.distinct().orEmpty()
    val compares=selectedCompare()
    val orderSelected=query.split('&').any{it.startsWith("orderId=") && it.substringAfter('=').isNotBlank()}
    return when(parent) {
        // These are record-specific drill downs from the native design pages.
        "explore","explore-page" -> (page=="supplier-listing"&&supplier(query)!=null)||
            (page=="category-products"&&(q(query,"category")!=null||q(query,"categoryId")!=null))
        "search-results-supplier","suppliers","supplier-directory" -> page=="supplier-listing"&&supplier(query)!=null
        "search-results","search" -> page=="product-comparison"&&compares.size in 2..4
        "product-comparison","compare" -> page=="compare-products"&&compares.size in 2..4
        "product-specifications" -> page=="product-qa"&&sameProduct()
        "size-guide" -> page in setOf("size-chart","product-variants")&&sameProduct()
        "bulk-pricing" -> page=="wholesale-pricing"&&sameProduct()
        "wholesale-pricing" -> page=="bulk-order-form"&&sameProduct()&&q(query,"quantity")!=null
        "wholesale-catalog" -> (page=="supplier-products"&&supplier(query)!=null)||
            (page=="price-list"&&(parentQuery==null||parentQuery==query))
        "price-list" -> page=="bulk-pricing"&&product(query)!=null&&(product(parentQuery)==null||sameProduct())
        "supplier-products" -> (page=="about-store"&&sameSupplier())||(page=="bulk-pricing"&&product(query)!=null)
        "about-store" -> page=="supplier-products"&&sameSupplier()
        "similar-products" -> page=="compare-products"&&compares.size in 2..4&&
            (parentQuery==null||product(parentQuery)?.let{it in compares}==true)
        "my-orders","orders-history" -> order(query)!=null&&page in setOf("order-detail","track-order","order-receipt")

        "invoice-management","seller-tax-invoices" -> orderSelected && page in setOf("order-invoice","order-receipt","order-invoice-download")
        "order-receipt" -> orderSelected && page=="order-invoice"
        "invoice","order-invoice" -> orderSelected && page=="order-invoice-download"
        // Keep the filtered ledger and selected entry for hardware Back;
        // a generic support navigation is not a transfer-specific child.
        "wallet","my-wallet","balance","balance-overview" -> (page in setOf("balance-overview","add-money","withdraw-money","transaction-history","bank-accounts","credit-debit-cards")&&query.isEmpty())||(page=="transaction-detail"&&q(query,"id")!=null)
        "add-money" -> page=="transaction-detail"&&q(query,"id")!=null
        "transaction-history" -> page=="transaction-detail" && query.startsWith("id=") && query.substringAfter("id=").isNotBlank()
        "transaction-detail" -> (page=="payment-history" && query.isEmpty()) || (page=="submit-ticket" && Regex("walletDraft=[a-f0-9-]{36}").matches(query))
        "payment-history" -> orderSelected && page=="order-invoice"
        "notifications","notifications-page","notification-center" -> page=="notification-detail"
        "rfq-list" -> page=="order-detail"
        "order-detail" -> page in setOf("reorder","track-order","order-receipt","order-invoice","order-invoice-download","return-request","cancel-order","dispute-center")&&sameOrder()
        "my-samples","sample-orders" -> page=="my-samples" && query.startsWith("sampleId=")
        "notification-detail" -> page in setOf("rfq-list","my-samples","ticket-detail","order-detail","seller-ticket-detail","seller-order-detail","dispute-detail")
        "supplier-orders","seller-orders" -> page=="seller-order-detail"
        else -> false
    }
}
