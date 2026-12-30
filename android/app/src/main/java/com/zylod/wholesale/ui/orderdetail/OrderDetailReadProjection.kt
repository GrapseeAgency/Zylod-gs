package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.OrderDetailItem
import com.zylod.wholesale.data.api.OrderDetailReceipt
import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.OrderDetailProcurement
import com.zylod.wholesale.data.api.OrderDetailPurchaseBasis
import com.zylod.wholesale.data.api.OrderDetailSubOrder
import com.zylod.wholesale.data.api.RfqOfferDto
import java.math.BigDecimal

private fun String?.known() = !isNullOrBlank()
private fun Double?.positive() = this != null && isFinite() && this > 0
private fun Double?.decimal(): BigDecimal? = this?.takeIf(Double::isFinite)?.let(BigDecimal::valueOf)
internal fun recordedNumber(n: Double?): String = n.decimal()?.stripTrailingZeros()?.toPlainString() ?: "—"
internal fun recordedMoney(n: Double?): String = n.decimal()?.let { "৳" + it.stripTrailingZeros().toPlainString() } ?: "—"

internal data class RecordedOrderBasis(val unit: String, val baseUnit: String, val bundleSize: Double?) {
    val description: String
        get() = if (bundleSize == null) "Purchase unit: $unit"
        else "Pack of ${recordedNumber(bundleSize)} $baseUnit per bundle"
    fun quantity(value: Double): String = if (!value.positive()) "—" else recordedNumber(value) + " " + if (unit=="bundle" && value!=1.0) "bundles" else unit
}

internal fun recordedBasis(unit: String?, baseUnit: String?, bundleSize: Double?): RecordedOrderBasis? {
    if (!unit.known() || !baseUnit.known()) return null
    if (bundleSize == null && unit!=baseUnit) return null
    if (bundleSize != null && (!bundleSize.isFinite() || bundleSize<=1 || unit!="bundle")) return null
    return RecordedOrderBasis(unit!!, baseUnit!!, bundleSize)
}

internal fun OrderDetailPurchaseBasis?.recordedBasis(): RecordedOrderBasis? =
    this?.let { recordedBasis(it.unit,it.baseUnit,it.bundleSize) }

internal enum class ShipmentFreightKind { SEPARATE, QUOTED_ZERO, QUOTED_AMOUNT, UNKNOWN, CANCELLED }

internal fun OrderDetailSubOrder.freightKind(): ShipmentFreightKind = when {
    status == "cancelled" -> ShipmentFreightKind.CANCELLED
    shippingCost == null -> ShipmentFreightKind.SEPARATE
    !shippingCost.isFinite() || shippingCost < 0 -> ShipmentFreightKind.UNKNOWN
    shippingCost == 0.0 -> ShipmentFreightKind.QUOTED_ZERO
    else -> ShipmentFreightKind.QUOTED_AMOUNT
}

internal fun OrderDetailSubOrder.freightLabel(): String = when(freightKind()) {
    ShipmentFreightKind.SEPARATE -> "Separate delivery · not included in order total"
    ShipmentFreightKind.QUOTED_ZERO -> "Recorded delivery charge: ৳0"
    ShipmentFreightKind.QUOTED_AMOUNT -> "Recorded delivery charge: ${recordedMoney(shippingCost)}"
    ShipmentFreightKind.UNKNOWN -> "Delivery charge not recorded"
    ShipmentFreightKind.CANCELLED -> "Cancelled shipment · no current delivery obligation"
}

internal data class OrderFreightSummary(
    val recorded: BigDecimal,
    val recordedCount: Int,
    val separateCount: Int,
    val unknownCount: Int,
    val activeCount: Int,
) {
    val amountLabel: String
        get() = when {
            activeCount==0 -> "No active shipment"
            recordedCount>0 -> "৳" + recorded.stripTrailingZeros().toPlainString()
            separateCount>0 && unknownCount==0 -> "Separate, not included"
            else -> "Not recorded"
        }
    val notes: List<String> get() = buildList {
        if (separateCount>0) add(if(separateCount==1) "1 shipment: delivery arranged separately, not included" else "$separateCount shipments: delivery arranged separately, not included")
        if (unknownCount>0) add(if(unknownCount==1) "1 shipment: delivery charge not recorded" else "$unknownCount shipments: delivery charges not recorded")
    }
    val zeroFullyRecorded get() = activeCount>0 && recordedCount==activeCount && recorded.signum()==0
}

internal fun OrderDetailOrder.freightSummary(): OrderFreightSummary {
    var total=BigDecimal.ZERO; var recorded=0; var separate=0; var unknown=0; var active=0
    subOrders.forEach { so ->
        when(so.freightKind()) {
            ShipmentFreightKind.CANCELLED -> Unit
            ShipmentFreightKind.SEPARATE -> { active++; separate++ }
            ShipmentFreightKind.UNKNOWN -> { active++; unknown++ }
            ShipmentFreightKind.QUOTED_ZERO, ShipmentFreightKind.QUOTED_AMOUNT -> {
                active++; recorded++; total=total.add(so.shippingCost.decimal()!!)
            }
        }
    }
    return OrderFreightSummary(total,recorded,separate,unknown,active)
}

internal data class OrderReadProcurement(
    val source: OrderDetailProcurement,
    val verifiedOffers: Map<String,RfqOfferDto>,
) {
    val verified: Boolean get() = verifiedOffers.isNotEmpty()
}

private fun RfqOfferDto.knownBasis() = recordedBasis(unit,baseUnit,bundleSize)
private fun RfqOfferDto.completeOffer(): Boolean =
    productId.known() && productName.known() && supplierId.known() && knownBasis()!=null &&
    quantity.positive() && pricePerUnit.positive() && totalPrice.positive() &&
    (if(variantId==null) variantName==null && variantValue==null && variantSku==null
        else variantId.known() && variantName.known() && variantValue.known())

/** Consume only verified conversion-time provenance and the actual matching
 * original line IDs, quantities, negotiated prices and supplier from the order
 * projection. A legacy request link alone is not evidence of agreed SKU terms. */
internal fun OrderDetailOrder.readProcurement(): OrderReadProcurement? {
    val source=procurement ?: return null
    if (source.evidence !in setOf("verified_at_conversion","request_link_only") || !source.request?.id.known()) return null
    val link=OrderReadProcurement(source,emptyMap())
    val quote=source.quote ?: return link
    val shipment=subOrders.singleOrNull() ?: return link
    if (source.evidence!="verified_at_conversion" || !quote.id.known() || quote.revision==null || quote.revision<0 ||
        !quote.supplierId.known() || quote.supplierId!=shipment.supplierId || !quote.totalPrice.positive() ||
        !source.convertedAt.known() || source.lines.isEmpty() || source.lines.size!=shipment.items.size) return link
    val items=shipment.items.associateBy { it.id }
    if(items.size!=shipment.items.size || source.lines.map { it.orderItemId }.distinct().size!=source.lines.size) return link
    val offers=linkedMapOf<String,RfqOfferDto>()
    source.lines.forEach { line ->
        val item=items[line.orderItemId] ?: return link
        val offer=line.offer ?: return link
        val known=item.purchaseBasis.recordedBasis()
        if (!offer.completeOffer() || offer.productId!=item.productId || offer.supplierId!=quote.supplierId ||
            (item.variant?.id!=null && item.variant.id!=offer.variantId) ||
            offer.quantity!=item.quantity || offer.pricePerUnit!=item.unitPrice || offer.totalPrice!=item.totalPrice ||
            (known!=null && known!=offer.knownBasis())) return link
        offers[item.id]=offer
    }
    // Historical linked quotes may have an off-grid raw quote amount. The
    // authoritative provenance handler compares existing monetary cents, not
    // a reconstructed new price; preserve the raw displayed accepted amount.
    val total=runCatching { offers.values.fold(0L) { n,o -> Math.addExact(n,Math.round(o.totalPrice!!*100)) } }.getOrNull() ?: return link
    if(total!=Math.round(quote.totalPrice!!*100)) return link
    return OrderReadProcurement(source,offers)
}

internal data class OrderReadLine(
    val productLabel: String?,
    val optionLabel: String?,
    val basis: RecordedOrderBasis?,
    val quantityLabel: String,
    val priceBasisLabel: String,
    val skuLabel: String?,
)

internal fun OrderDetailItem.readLine(verifiedOffer: RfqOfferDto?): OrderReadLine {
    val basis=purchaseBasis.recordedBasis() ?: verifiedOffer?.knownBasis()
    val option=if(verifiedOffer!=null) {
        if(verifiedOffer.variantId!=null) listOfNotNull(verifiedOffer.variantName,verifiedOffer.variantValue).joinToString(": ") else null
    } else variant?.let {
        listOfNotNull(it.variantName?.takeIf(String::isNotBlank),it.variantValue?.takeIf(String::isNotBlank))
            .joinToString(": ").takeIf(String::isNotBlank)?.let { value -> "Catalog option: $value" }
    }
    val sku=verifiedOffer?.let { offer ->
        listOfNotNull(offer.productSku?.takeIf(String::isNotBlank)?.let { "SKU $it" },
            offer.variantSku?.takeIf(String::isNotBlank)?.let { "Variant SKU $it" }).joinToString(" · ").takeIf(String::isNotBlank)
    }
    return OrderReadLine(verifiedOffer?.productName ?: product?.name, option, basis,
        basis?.quantity(quantity) ?: recordedNumber(quantity.takeIf { it.positive() }),
        if(basis!=null) "${recordedMoney(unitPrice)} / ${basis.unit}" else "${recordedMoney(unitPrice)} / original unit unknown",
        sku)
}

// Keep the server's charged, collected, refunded, and remaining amounts
// independent. A label is never a client-side recomputation of the balance.
internal fun OrderDetailReceipt.statementRows(order: OrderDetailOrder?): List<Pair<String,String>> = buildList {
    add("Goods subtotal" to recordedMoney(subtotal))
    val freight = order?.takeIf { documentType == "order_statement" && id != null && it.id == id }?.freightSummary()
    val freightMatches = shipping != null && shipping.isFinite() && freight != null &&
        freight.recorded.compareTo(BigDecimal.valueOf(shipping)) == 0
    when {
        shipping == null || !shipping.isFinite() -> add("Marketplace freight" to "Not recorded")
        shipping == 0.0 && freightMatches && freight!!.zeroFullyRecorded -> add("Quoted marketplace freight" to "৳0")
        shipping == 0.0 -> add("Marketplace freight" to "No recorded freight charge")
        else -> add("Recorded marketplace freight" to recordedMoney(shipping))
    }
    if (freightMatches) freight!!.notes.forEach { add("Delivery" to it) }
    if (discount != null && discount > 0) add("Recorded discount" to "−${recordedMoney(discount)}")
    if (otherCharge != null && otherCharge > 0) add("Other recorded charge" to recordedMoney(otherCharge))
    if (tax != null && tax > 0) add("Recorded tax" to recordedMoney(tax))
    add("Recorded order charge" to recordedMoney(total))
    if (documentType == "order_statement") {
        add("Verified received" to recordedMoney(verifiedReceived))
        if (verifiedRefunded != null && verifiedRefunded > 0) {
            add("Verified refunded" to recordedMoney(verifiedRefunded))
            add("Net received" to recordedMoney(netReceived))
        }
        if (netCharge != null && netCharge != total) add("Net order charge" to recordedMoney(netCharge))
        add("Balance due" to recordedMoney(balanceDue))
    }
}
