package com.zylod.wholesale.ui.wishlist

import com.zylod.wholesale.data.api.*
import java.math.BigDecimal
import java.net.URLEncoder
import java.util.Locale

private fun exactDecimal(n:Double?):String? =
    n?.takeIf {it.isFinite() && it>=0}?.let(BigDecimal::valueOf)?.stripTrailingZeros()?.toPlainString()
private fun q(v:String)=URLEncoder.encode(v,"UTF-8").replace("+","%20")
internal data class SavedPurchaseProjection(
    val saved:String, val minimum:String?, val basePrice:String, val option:String?, val productQuery:String?,
)
internal fun SaveForLaterRowDto.savedPurchase():SavedPurchaseProjection {
    val p=product
    val qty=quantity?.takeIf{it>0};val moq=p?.moq?.takeIf{it>0};val unit=p?.unit?.trim()?.takeIf(String::isNotBlank)
    // Current catalog unit/price is not proof of the original saved pack or negotiated price.
    val exact=exactDecimal(qty)
    val supplierUnit=unit?.let {" / "+it}.orEmpty()
    val code=p?.currency?.uppercase(Locale.ROOT)?.takeIf {Regex("[A-Z]{3}").matches(it)}
    val value=exactDecimal(p?.basePrice)
    val money=if(value!=null && code!=null) (if(code=="BDT") "৳" else code+" ")+value+supplierUnit else null
    val sku=variantId?.takeIf(String::isNotBlank)
    val pid=productId?.takeIf(String::isNotBlank)?.takeIf{p?.id==null || p.id==it}
    return SavedPurchaseProjection(
        saved=exact?.let {"Saved quantity: "+it} ?: "Saved quantity not recorded",
        minimum=exactDecimal(moq)?.let {"Current minimum: "+it+unit?.let{u->" "+u}.orEmpty()+
            (if(qty!=null && moq!=null && qty<moq) " · saved amount is below today's minimum" else "")},
        basePrice=money?.let {"Current listing base: "+it} ?: "Current listing base price unavailable",
        option=sku?.let {"Saved option reference: "+it},
        productQuery=pid?.let {"productId="+q(it)+(sku?.let {v->"&variantId="+q(v)}.orEmpty())}
    )
}

internal fun SavedMoveReview.matches(row:SaveForLaterRowDto,typed:String?) =
    savedItemId==row.id && productId==row.productId && variantId==row.variantId && moveDecimal(savedQuantity)==moveDecimal(row.quantity) &&
        moveDecimal(requestedQuantity)==(typed ?: moveDecimal(row.quantity))
