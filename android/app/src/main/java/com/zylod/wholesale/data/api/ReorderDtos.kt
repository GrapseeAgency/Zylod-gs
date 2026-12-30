package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable

@Serializable data class RepeatItem(val orderItemId: String, val quantity: Double)
@Serializable data class RepeatRequest(val action: String, val items: List<RepeatItem>, val reviewKey: String? = null, val operationKey: String? = null)

@Serializable data class RepeatTerms(
    val name: String? = null, val productSku: String? = null, val variantSku: String? = null, val variant: String? = null,
    val unit: String? = null, val baseUnit: String? = null, val bundleSize: Double? = null,
    val quantity: Double? = null, val unitPrice: Double? = null, val totalPrice: Double? = null,
    val currency: String? = null, val moq: Double? = null, val maxOrderQty: Double? = null, val availableStock: Double? = null,
)
@Serializable data class RepeatLine(
    val orderItemId: String, val historical: RepeatTerms? = null, val current: RepeatTerms? = null,
    val selectedQuantity: Double, val issue: String? = null, val cartQuantity: Double? = null,
    val mergedQuantity: Double? = null, val unitPrice: Double? = null, val priceSource: String? = null,
    val previousCartLineTotal: Double? = null, val mergedCartLineTotal: Double? = null, val cartGoodsDelta: Double? = null,
)
@Serializable data class RepeatPreview(val orderId: String, val orderNumber: String, val ready: Boolean,
    val reviewKey: String? = null, val lines: List<RepeatLine>, val selectionLimit: Int, val currency: String)
@Serializable data class RepeatPreviewEnvelope(val success: Boolean, val data: RepeatPreview? = null)
@Serializable data class RepeatAddedLine(val orderItemId: String, val cartItemId: String, val addedQuantity: Double, val cartQuantity: Double, val reviewedUnitPrice: Double)
@Serializable data class RepeatReceipt(val orderId: String, val cartId: String, val items: List<RepeatAddedLine>)
@Serializable data class RepeatReceiptEnvelope(val success: Boolean, val replayed: Boolean = false, val data: RepeatReceipt? = null)

/** Only a buyer-selected, exact server-reviewed set can become an add request. */
internal fun RepeatPreview.matchesSelection(order: String, selected: List<RepeatItem>): Boolean =
    orderId == order && ready && currency == "BDT" && !reviewKey.isNullOrBlank() &&
    selected.isNotEmpty() && selected.size <= selectionLimit.coerceIn(0,50) &&
    selected.all { it.orderItemId.isNotBlank() && parseWholesaleQuantity(exactQuantityText(it.quantity)) == it.quantity && it.quantity <= 10000.0 } &&
    selected.distinctBy { it.orderItemId }.size == selected.size && lines.size == selected.size &&
    selected.all { item -> lines.singleOrNull { it.orderItemId == item.orderItemId }?.let {
        it.selectedQuantity == item.quantity && it.issue == null && it.current != null && it.unitPrice != null
    } == true }

internal fun RepeatReceipt.confirms(order: String, request: RepeatRequest): Boolean =
    orderId == order && cartId.isNotBlank() && items.size == request.items.size && request.items.all { wanted ->
        items.singleOrNull { it.orderItemId == wanted.orderItemId }?.let {
            it.addedQuantity == wanted.quantity && it.cartItemId.isNotBlank()
        } == true
    }
