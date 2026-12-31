package com.zylod.wholesale.ui.nav

/** A link can be opened while a signed-in or guest user is already browsing.
 * Keep it queued during onboarding, authentication, a provider handoff or
 * an editable/confirmation flow; never interrupt such a flow mid-submit. */
internal fun readyForOrdinaryAppLink(route:String?,page:String?):Boolean{
 if(route in setOf("home","cart","orders","deals") || route?.startsWith("product-detail/")==true)return true
 if(route?.startsWith("native/")!=true)return false
 return page in setOf("explore","trending-products","new-arrivals","seasonal-products","flash-deals","daily-deals","brands","brand-directory",
  "all-categories","categories","category-browser","category-products","all-products","search","search-results","compare-products",
  "similar-products","wholesale-catalog","supplier-products","wholesale-pricing","price-list","product-specifications","size-guide","size-chart",
  "product-reviews-list","all-reviews","my-orders","orders-history","order-detail","order-summary","order-confirmation","order-timeline","track-order","shipping-tracker","delivery-chat","delivery-proof","missed-delivery",
  "invoice-management","seller-tax-invoices","order-invoice","invoice","order-receipt","order-invoice-download","transaction-history","transaction-detail","payment-history",
  "notifications","notification-center","notification-detail","address-book","payment-method","payment-methods-detail","credit-debit-cards")
}

/** Only keep the actual parent of a checkout review. A final checkout
 * replaces its old form; it must never create a stack of payable forms. */
internal fun retainsCheckoutReviewParent(route:String?,parent:String?,page:String,query:String,prior:String?):Boolean {
 if(route?.startsWith("native/")!=true)return false
 fun reference(k:String)=Regex("(?:"+k+")=[A-Za-z0-9_-]{1,128}").matches(query)
 return when(parent){
  "payment-method"->page=="add-payment-method"&&query.isEmpty()
  "add-payment-method"->page=="payment-methods-detail"&&reference("id")||page in setOf("credit-debit-cards","upi-payment-setup")&&query.isEmpty()
  "upi-payment-setup"->page=="payment-method" && (query.isEmpty() || com.zylod.wholesale.ui.paychoice.ManualRail.fromReviewQuery(query)!=null)
  "credit-debit-cards"->page=="add-card"&&query.isEmpty()
  "address-book"->page=="add-address"&&query.isEmpty()||page=="edit-address"&&reference("addressId|id")
  "shipping-address"->when(page){
   "add-address","address-book"->query.isEmpty()
   "edit-address"->reference("addressId|id")
   "delivery-method"->{val before=com.zylod.wholesale.ui.shipping.ShippingRoute.parse(prior.orEmpty());val after=com.zylod.wholesale.ui.shipping.ShippingRoute.parse(query)
    !before.invalid&&!after.invalid&&after.handoff!=null&&before.ids==after.ids}
   else->false}
  else->false
 }
}
