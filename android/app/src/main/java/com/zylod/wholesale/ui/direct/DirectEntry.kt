package com.zylod.wholesale.ui.direct

import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.parseWholesaleQuantity
import java.math.BigDecimal
import java.math.RoundingMode
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.UUID

/** Do not infer quantity, substitute an option, or fall back to checking out the cart. */
internal data class DirectEntry(val product: String, val variant: String?, val quantity: String, val handoff: String? = null) {
    fun query() = listOfNotNull("productId="+encode(product),"quantity="+encode(quantity),
        variant?.let{"variantId="+encode(it)}, handoff?.let{"directReview="+encode(it)}).joinToString("&")
    companion object {
        private fun encode(s:String)=URLEncoder.encode(s,"UTF-8")
        fun parse(query:String):DirectEntry?=runCatching {
            val fields=query.removePrefix("?").split("&").map { part ->
                require(part.count{it=='='}==1)
                val key=part.substringBefore('=')
                require(key in setOf("productId","variantId","quantity","directReview"))
                val value=URLDecoder.decode(part.substringAfter('=').replace("+","%2B"),"UTF-8")
                require(value.isNotBlank() && value.length<=200 && value.none{it.isISOControl()||it.isWhitespace()||it in "/?#&="})
                key to value
            }
            require(fields.distinctBy{it.first}.size==fields.size)
            val f=fields.toMap()
            val qty=parseWholesaleQuantity(f.getValue("quantity"))?.takeIf{it<=10000} ?: error("quantity")
            val handoff=f["directReview"]?.also{require(UUID.fromString(it).toString()==it)}
            DirectEntry(f.getValue("productId"),f["variantId"],exactQuantityText(qty),handoff)
        }.getOrNull()
    }
}

/** Quote the entire direct shipment in base kilograms. A missing measurement
 * is not zero weight; a pack's supplier-filed kg is already per purchasable pack. */
internal fun directWeight(q:Double,kg:Double?):BigDecimal?=runCatching {
    require(kg!=null && kg.isFinite() && kg>0 && q.isFinite() && q>0)
    val unit=BigDecimal.valueOf(kg).setScale(3,RoundingMode.UNNECESSARY)
    val quantity=BigDecimal.valueOf(q).setScale(2,RoundingMode.UNNECESSARY)
    (quantity*unit).takeIf{it>BigDecimal.ZERO && it<=BigDecimal("100000")}?.stripTrailingZeros()
}.getOrNull()

/** Display the exact merchandise basis; settle once to poisha with freight.
 * Don't turn absent freight into free delivery. Promotions are only final on the receipt. */
internal fun directGoods(q: Double, price: Double): BigDecimal? = runCatching {
    require(q.isFinite() && q>0 && price.isFinite() && price>0)
    val qty=BigDecimal.valueOf(q).setScale(2,RoundingMode.UNNECESSARY)
    (qty*BigDecimal.valueOf(price)).stripTrailingZeros()
}.getOrNull()
internal fun directMaximum(goods:BigDecimal,freight:Double?):BigDecimal?=runCatching {
    require(goods>BigDecimal.ZERO && freight!=null && freight.isFinite() && freight>=0)
    goods.add(BigDecimal.valueOf(freight).setScale(2,RoundingMode.UNNECESSARY)).setScale(2,RoundingMode.HALF_UP)
}.getOrNull()
