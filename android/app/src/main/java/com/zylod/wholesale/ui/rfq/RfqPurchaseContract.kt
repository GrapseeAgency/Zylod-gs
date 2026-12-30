package com.zylod.wholesale.ui.rfq

import com.zylod.wholesale.data.api.RfqDetailDto
import com.zylod.wholesale.data.api.RfqDetailQuoteDto
import com.zylod.wholesale.data.api.RfqOfferDto
import java.math.BigDecimal
import java.math.RoundingMode

/** An immutable, reviewed accepted quote. A new detail read must equal these
 * terms before conversion; the server independently validates live stock. */
data class RfqConversionTerms(
    val rfqId: String,
    val buyerId: String,
    val quoteId: String,
    val revision: Int,
    val supplierLabel: String,
    val title: String,
    val totalAmount: Double,
    val lines: List<RfqOfferDto>,
    val basket: Boolean,
    val legacy: Boolean,
)

private fun String?.known() = !isNullOrBlank()
private fun Double?.positive() = this != null && isFinite() && this > 0.0
private fun Double?.decimal(): BigDecimal? = takeIf { it.positive() }?.let { BigDecimal.valueOf(it) }
private fun Double?.rounded(): BigDecimal? = this?.takeIf { it.isFinite() && it > 0 }?.let { n ->
    val scaled = n * 100
    if (!scaled.isFinite()) null else BigDecimal.valueOf(kotlin.math.floor(scaled + 0.5) / 100).setScale(2, RoundingMode.UNNECESSARY)
}
private fun Double?.exactCents(): BigDecimal? = decimal()?.let { runCatching { it.setScale(2, RoundingMode.UNNECESSARY) }.getOrNull() }
private fun number(value: Double?): String? = value?.takeIf { it.isFinite() }?.let { BigDecimal.valueOf(it).stripTrailingZeros().toPlainString() }
fun rfqMoney(amount: Double?): String = number(amount)?.let { "৳$it" } ?: "—"

fun rfqOfferDescription(offer: RfqOfferDto): String = listOfNotNull(
    offer.productName?.takeIf(String::isNotBlank),
    offer.productSku?.takeIf(String::isNotBlank)?.let { "SKU $it" },
    if (offer.variantId.known()) listOfNotNull(offer.variantName, offer.variantValue).joinToString(": ") else null,
    offer.variantSku?.takeIf(String::isNotBlank)?.let { "Variant SKU $it" },
    number(offer.quantity)?.let { q -> offer.unit?.let { u -> "$q $u" } },
    offer.bundleSize?.let { number(it)?.let { n -> "Pack of $n ${offer.baseUnit.orEmpty()}" } },
    offer.pricePerUnit?.let { "${rfqMoney(it)} / ${offer.unit.orEmpty()}" },
    offer.totalPrice?.let { "Line total ${rfqMoney(it)}" },
).joinToString(" · ")

private fun validUnit(s: String?) = s.known() && s!!.length <= 100
private fun validSku(o: RfqOfferDto): Boolean = o.productId.known() && o.productName.known() && o.supplierId.known() &&
    validUnit(o.unit) && validUnit(o.baseUnit) &&
    (if (o.bundleSize == null) o.unit == o.baseUnit else o.bundleSize.isFinite() && o.bundleSize > 1 && o.unit == "bundle") &&
    (if (o.variantId == null) o.variantName == null && o.variantValue == null && o.variantSku == null
    else o.variantId.known() && o.variantName.known() && o.variantValue.known())

private fun matchesRequestedSku(r: RfqOfferDto, o: RfqOfferDto, exactVariant: Boolean): Boolean = validSku(r) &&
    r.productId == o.productId && r.productName == o.productName && r.supplierId == o.supplierId &&
    r.productSku == o.productSku && r.unit == o.unit && r.baseUnit == o.baseUnit && r.bundleSize == o.bundleSize &&
    ((!exactVariant && r.variantId == null) || (r.variantId == o.variantId && r.variantName == o.variantName &&
        r.variantValue == o.variantValue && r.variantSku == o.variantSku))

private fun validLine(o: RfqOfferDto, supplierId: String?, basket: Boolean): Boolean {
    if (!validSku(o) || o.supplierId != supplierId) return false
    val marked = o.lineTotalRule != null
    if (marked && (basket || o.lineTotalRule != "integer_hundredths_v1")) return false
    val exact = basket || marked
    val qty = if (exact) o.quantity.exactCents() else o.quantity.decimal()
    val price = if (exact) o.pricePerUnit.exactCents() else o.pricePerUnit.decimal()
    val total = o.totalPrice.exactCents()
    if (qty == null || price == null || total == null) return false
    return if (exact) qty.multiply(price).setScale(2, RoundingMode.HALF_UP) == total
        else (o.quantity!! * o.pricePerUnit!!).rounded() == total
}

internal data class ReviewedRfqQuote(val lines: List<RfqOfferDto>, val basket: Boolean, val legacy: Boolean)
internal fun RfqDetailDto.reviewedQuote(q: RfqDetailQuoteDto): ReviewedRfqQuote? {
    if (!id.known() || q.rfqId != id || !q.id.known() || !q.supplierId.known() || q.revision == null || q.revision < 0) return null
    val basket = requestMode == "basket" || requestMode == "sourcing-basket"
    if (basket) {
        val lines = q.lines ?: return null
        if (q.offerMode != "basket" || q.offer != null || q.legacyOffer != null || q.pricePerUnit != null || items.size !in 2..50 || lines.size != items.size) return null
        if (items.any { !it.id.known() } || items.map { it.id }.distinct().size != items.size || lines.map { it.requestItemId }.distinct().size != lines.size) return null
        if (lines.map { it.productId to it.variantId }.distinct().size != lines.size || lines.any { !validLine(it, q.supplierId, true) }) return null
        val ordered = items.map { item ->
            val line = lines.singleOrNull { it.requestItemId == item.id } ?: return null
            if (line.quantity != item.quantity || line.unit != item.unit) return null
            if (requestMode == "basket") {
                val sku = item.requestedSku ?: return null
                if (!matchesRequestedSku(sku, line, exactVariant = true)) return null
            } else if (item.requestedSku != null || line.baseUnit != item.requestedBaseUnit || line.bundleSize != item.requestedBundleSize) return null
            line
        }
        val total = ordered.fold(BigDecimal.ZERO) { sum, line -> sum.add(line.totalPrice.exactCents()!!) }
        if (total.compareTo(q.totalPrice.exactCents() ?: return null) != 0) return null
        return ReviewedRfqQuote(ordered, basket = true, legacy = false)
    }
    if (q.offerMode == "inquiry" || q.offerMode == "basket" || q.lines?.isNotEmpty() == true) return null
    val legacy = q.offer == null
    val offer = q.offer ?: q.legacyOffer ?: return null
    if (legacy && (offer.lineTotalRule != null || q.offerMode != null || offer.variantId != null || offer.bundleSize != null || productId != offer.productId || requestedVariantId != null)) return null
    if (!legacy && q.offerMode != null && q.offerMode != "sku") return null
    if (!validLine(offer, q.supplierId, false) || items.size > 1 || offer.pricePerUnit != q.pricePerUnit || offer.totalPrice.rounded() != q.totalPrice.rounded()) return null
    if (offer.lineTotalRule != null && offer.totalPrice.exactCents() != q.totalPrice.exactCents()) return null
    val requestedQuantity = quantity ?: if (legacy && requestedSku == null && items.size == 1) items.single().quantity else null
    val requested = if (offer.lineTotalRule == null) requestedQuantity.rounded() else requestedQuantity.exactCents()
    if (requested?.compareTo(offer.quantity.decimal() ?: return null) != 0 || unit != offer.unit) return null
    if (items.any { it.unit != unit || it.quantity.rounded() != requestedQuantity.rounded() }) return null
    if (productId != null && productId != offer.productId || requestedVariantId != null && requestedVariantId != offer.variantId) return null
    if (requestedSku != null && !matchesRequestedSku(requestedSku, offer, exactVariant = legacy)) return null
    return ReviewedRfqQuote(listOf(offer), basket = false, legacy = legacy)
}

internal fun RfqDetailDto.inquiryQuote(q: RfqDetailQuoteDto): Boolean =
    requestMode != "basket" && requestMode != "sourcing-basket" && q.offer == null && q.legacyOffer == null && q.lines.isNullOrEmpty() &&
        (q.offerMode == "inquiry" || q.offerMode == null)

internal fun RfqDetailDto.conversionTerms(): RfqConversionTerms? {
    if (status != "awarded" || convertedOrderId.known() || convertedOrderNumber.known() || convertedOrder != null || !id.known() || !buyerId.known()) return null
    val q = quotes.singleOrNull { it.status == "accepted" } ?: return null
    val reviewed = reviewedQuote(q) ?: return null
    return RfqConversionTerms(id!!, buyerId!!, q.id!!, q.revision!!,
        q.supplier?.displayName?.takeIf(String::isNotBlank) ?: "Supplier", title?.takeIf(String::isNotBlank) ?: "Untitled RFQ",
        q.totalPrice!!, reviewed.lines, reviewed.basket, reviewed.legacy)
}

internal fun RfqDetailDto.conversionUnavailableReason(): String? {
    if (status != "awarded" || convertedOrder != null || convertedOrderId.known() || convertedOrderNumber.known() || conversionTerms() != null) return null
    val q = quotes.singleOrNull { it.status == "accepted" }
    return if (q != null && inquiryQuote(q)) "Inquiry-only quote: no agreed orderable catalog SKU. Conversion is unavailable."
    else "The accepted quote's exact current SKU, basket or revision could not be verified. Refresh the request before ordering."
}
