package com.zylod.wholesale.ui.cart
import java.net.URLEncoder

/** Preserve the option on the selected cart line, not just the parent listing. */
internal fun cartProductLink(product:String?,variant:String?):String? {
    val p=product?.takeIf(String::isNotBlank) ?: return null
    fun escape(v:String)=URLEncoder.encode(v,"UTF-8").replace("+","%20")
    return "productId="+escape(p)+(variant?.takeIf(String::isNotBlank)?.let {"&variantId="+escape(it)} ?: "")
}
