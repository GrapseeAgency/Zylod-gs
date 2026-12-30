package com.zylod.wholesale.ui.checkout

import com.zylod.wholesale.data.api.CartItemData
import com.zylod.wholesale.data.api.CART_BASIS_UNAVAILABLE
import com.zylod.wholesale.data.api.CART_VARIANT_UNAVAILABLE
import com.zylod.wholesale.data.api.canonicalRecordedSku
import com.zylod.wholesale.data.api.CheckoutVariantIdentity
import com.zylod.wholesale.data.api.validRecordedCartBasis
import com.zylod.wholesale.data.api.CheckoutCreateItem
import com.zylod.wholesale.data.api.CheckoutCreatePayload
import com.zylod.wholesale.data.api.CheckoutPurchaseBasis
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.CheckoutShippingChoice
import com.zylod.wholesale.data.api.ServerCartDto
import com.zylod.wholesale.data.api.toCartItemData
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.math.BigDecimal
import java.math.RoundingMode
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.UUID

internal data class CheckoutSelection(val ids: List<String>? = null, val error: String? = null, val recoverOnly: Boolean = false)

/** Native Cart supplies real selected server-row IDs. A malformed selection
 * must never be interpreted as permission to purchase the entire cart. */
internal fun parseCheckoutSelection(query: String): CheckoutSelection {
    val entries = query.removePrefix("?").split('&').filter { it.substringBefore('=') == "cartItemIds" }
    if (entries.isEmpty()) return CheckoutSelection(recoverOnly = query.removePrefix("?").split('&').any { it == "recover=true" })
    if (entries.size != 1 || !entries.single().contains('=')) return CheckoutSelection(error = "Choose the cart items to checkout again.")
    val raw = runCatching { URLDecoder.decode(entries.single().substringAfter('='), "UTF-8") }.getOrNull()
        ?: return CheckoutSelection(error = "The selected cart items are invalid.")
    val ids = raw.split(',')
    if (ids.size !in 1..50 || ids.any { it.isBlank() || it.startsWith("local-") || it.length > 200 } || ids.distinct().size != ids.size)
        return CheckoutSelection(error = "Choose one to 50 valid cart items to checkout again.")
    return CheckoutSelection(ids)
}

private fun exactPositiveGrid(value: Double, scale: Int): BigDecimal? =
    if (!value.isFinite() || value <= 0.0) null else runCatching {
        BigDecimal.valueOf(value).setScale(scale, RoundingMode.UNNECESSARY)
    }.getOrNull()

private fun purchaseQuantity(value: Double): BigDecimal? = exactPositiveGrid(value, 2)
    ?.takeIf { it <= BigDecimal("10000") }

/** Use the actual recorded base unit; null and exactly one are both the
 * documented plain purchase unit. Legacy finite packs above one keep every
 * recorded digit. Missing, blank or <1 packs cannot be reviewed as plain. */
internal fun checkoutPurchaseBasis(unit: String?, bundleSize: Double?): CheckoutPurchaseBasis? {
    if (!validRecordedCartBasis(unit, bundleSize)) return null
    return CheckoutPurchaseBasis(requireNotNull(unit), bundleSize?.takeUnless { it == 1.0 })
}

internal fun checkoutPurchaseBasis(item: CartItemData): CheckoutPurchaseBasis? =
    if (item.purchaseBasisAvailable) checkoutPurchaseBasis(item.unit, item.bundleSize) else null

internal fun checkoutPurchaseBasisLabel(basis: CheckoutPurchaseBasis?): String? {
    val actual = basis?.let { checkoutPurchaseBasis(it.unit, it.bundleSize) } ?: return null
    return actual.bundleSize?.let { "bundle of ${exactQuantityText(it)} ${actual.unit}" } ?: actual.unit
}

internal fun checkoutBasisReviewMessage(expected: CheckoutPurchaseBasis?, current: CheckoutPurchaseBasis?): String {
    val before = checkoutPurchaseBasisLabel(expected)
    val after = checkoutPurchaseBasisLabel(current)
    return if (before != null && after != null) "The purchase unit changed from $before to $after. Review the current pack and quantity before confirming again."
    else "A product's purchase unit or pack changed. Review the current quantity and pack before confirming again."
}

/** A changed displayed basis is a separate explicit decision, even when the
 * numeric quantity and price did not change. No unit conversion is inferred. */
internal fun checkoutChangedBasis(previous: List<CartItemData>, current: List<CartItemData>): String? {
    val byId = previous.associateBy { it.id }
    for (row in current) {
        val old = byId[row.id] ?: continue
        if (old.productId != row.productId || old.variantId != row.variantId) continue
        val before = checkoutPurchaseBasis(old) ?: continue
        val after = checkoutPurchaseBasis(row) ?: continue
        if (before != after) return checkoutBasisReviewMessage(before, after)
    }
    return null
}

/** Only an actual complete selected option relation can be reviewed. Base
 * lines intentionally omit option assertions. Names/value are exact and the
 * optional SKU uses the server's existing trim/null identity convention. */
internal fun checkoutVariantIdentity(item: CartItemData): CheckoutVariantIdentity? {
    if (item.variantId.isNullOrBlank() || !item.variantIdentityAvailable) return null
    val name = item.variantName?.takeIf { canonicalRecordedSku(it) != null } ?: return null
    val value = item.variantValue?.takeIf { canonicalRecordedSku(it) != null } ?: return null
    return CheckoutVariantIdentity(name, value, canonicalRecordedSku(item.variantSku))
}

internal fun checkoutVariantIdentityLabel(identity: CheckoutVariantIdentity?): String? {
    if (identity == null || canonicalRecordedSku(identity.variantName) == null || canonicalRecordedSku(identity.variantValue) == null) return null
    val sku = canonicalRecordedSku(identity.sku)
    return "${identity.variantName}: ${identity.variantValue}" + if (sku == null) " (no SKU assigned)" else " (SKU $sku)"
}

internal fun checkoutVariantReviewMessage(expected: CheckoutVariantIdentity?, current: CheckoutVariantIdentity?): String {
    val before=checkoutVariantIdentityLabel(expected)
    val after=checkoutVariantIdentityLabel(current)
    return if (before != null && after != null) "The selected option changed from $before to $after. Review this actual option before confirming again."
    else "A selected option or SKU changed. Review the current option before confirming again."
}

internal fun checkoutChangedVariantIdentity(previous: List<CartItemData>, current: List<CartItemData>): String? {
    val byId=previous.associateBy { it.id }
    for (row in current) {
        val old=byId[row.id] ?: continue
        if (row.productId != old.productId || row.variantId != old.variantId || row.variantId == null) continue
        val before=checkoutVariantIdentity(old) ?: continue
        val after=checkoutVariantIdentity(row) ?: continue
        if (before != after) return checkoutVariantReviewMessage(before,after)
    }
    return null
}

internal fun checkoutRowEligible(item: CartItemData): Boolean = item.id.isNotBlank() && !item.id.startsWith("local-") &&
    item.productId.isNotBlank() && item.supplierId.isNotBlank() && item.pricingIssue.isNullOrBlank() &&
    purchaseQuantity(item.quantity) != null && item.unitPrice.isFinite() && item.unitPrice > 0.0 && checkoutPurchaseBasis(item) != null &&
        item.variantIdentityAvailable && (item.variantId == null || checkoutVariantIdentity(item) != null)

/** The backend quotes exact purchase hundredths × measured kg thousandths.
 * Weight is per whole purchasable unit (already includes a bundle's contents).
 * No client may quote zero, invalid, unmeasured or above-ceiling shipments. */
internal fun checkoutGroupExactWeight(items: List<CartItemData>): BigDecimal? {
    if (items.isEmpty()) return null
    var sum = BigDecimal.ZERO
    for (item in items) {
        val q = purchaseQuantity(item.quantity) ?: return null
        val w = item.weightKg?.let { exactPositiveGrid(it, 3) }?.takeIf { it <= BigDecimal("100000") } ?: return null
        sum = sum.add(q.multiply(w))
    }
    return sum.takeIf { it > BigDecimal.ZERO && it <= BigDecimal("100000") }?.stripTrailingZeros()
}

/** Current server-resolved unit prices × exact purchase quantities. Quote
 * each supplier's own subtotal, never the rest of the selected cart. */
internal fun checkoutGroupExactSubtotal(items: List<CartItemData>): BigDecimal? {
    if (items.isEmpty()) return null
    if (items.any { !checkoutRowEligible(it) }) return null
    // Canonical new prices are lossless BDT hundredths. A legacy off-grid
    // recorded price retains the prior authoritative float subtotal behavior;
    // don't round or rewrite a historical listing into a different amount.
    if (items.any { exactPositiveGrid(it.unitPrice, 2) == null }) {
        val legacy = items.sumOf { it.totalPrice }
        return legacy.takeIf { it.isFinite() && it > 0.0 }?.let { BigDecimal.valueOf(it) }
    }
    var sum = BigDecimal.ZERO
    for (item in items) {
        val q = purchaseQuantity(item.quantity) ?: return null
        sum = sum.add(exactPositiveGrid(item.unitPrice, 2)!!.multiply(q))
    }
    return sum.takeIf { it > BigDecimal.ZERO && it.toDouble().isFinite() }?.stripTrailingZeros()
}

internal data class CheckedServerCart(val items: List<CartItemData>, val error: String? = null)

/** Only actual server rows can enter checkout. An older/partial response
 * without authoritative price or supplier data is explicitly unpriceable. */
internal fun checkoutServerSelection(cart: ServerCartDto, requestedIds: List<String>?): CheckedServerCart {
    val rows = linkedMapOf<String, CartItemData>()
    for (group in cart.suppliers) {
        for (raw in group.items) {
            val item = raw.toCartItemData(group.supplierName.orEmpty()) ?: continue
            val supplier = group.supplierId?.takeIf(String::isNotBlank)
            val actualPrice = raw.unitPrice?.takeIf { it.isFinite() && it > 0.0 }
            val validTotal = raw.totalPrice?.takeIf { it.isFinite() && it > 0.0 }
            val actualUnit = raw.product?.unit
            val actualBundle = raw.product?.bundleSize
            val basis = raw.product?.let { checkoutPurchaseBasis(actualUnit, actualBundle) }
            val issue = raw.pricingIssue?.takeIf(String::isNotBlank)
                ?: (if (basis == null) CART_BASIS_UNAVAILABLE else null)
                ?: (if (!item.variantIdentityAvailable) CART_VARIANT_UNAVAILABLE else null)
                ?: if (supplier == null || (raw.supplierId != null && raw.supplierId != supplier) || actualPrice == null || validTotal == null)
                    "Current supplier or price information is unavailable. Refresh the cart." else null
            if (rows.containsKey(raw.id)) return CheckedServerCart(emptyList(), "The cart returned conflicting item identities. Refresh and try again.")
            rows[raw.id] = item.copy(supplierId = supplier.orEmpty(), unitPrice = actualPrice ?: 0.0,
                totalPrice = validTotal ?: 0.0, unit = actualUnit.orEmpty(), bundleSize = actualBundle?.takeIf { it.isFinite() },
                purchaseBasisAvailable = basis != null, pricingIssue = issue)
        }
    }
    val ids = requestedIds ?: rows.keys.toList()
    if (ids.isEmpty()) return CheckedServerCart(emptyList())
    if (ids.size > 50) return CheckedServerCart(emptyList(), "Select no more than 50 cart items for one checkout.")
    if (ids.size != ids.distinct().size || ids.any { !rows.containsKey(it) })
        return CheckedServerCart(emptyList(), "Selected cart items changed. Return to the cart and review your selection.")
    val selected = ids.map(rows::getValue)
    val error = if (selected.any { !checkoutRowEligible(it) }) "One or more selected products cannot currently be purchased. Review the cart." else null
    return CheckedServerCart(selected, error)
}

/** Compare the actual selection, quantity, price and shipment basis before a
 * new order is submitted. Changed terms ask the buyer to review again. */
internal fun checkoutCartFingerprint(items: List<CartItemData>): String = items.sortedBy { it.id }.joinToString("") { row ->
    listOf(row.id, row.productId, row.productName, row.variantId.orEmpty(), row.variantName.orEmpty(),
        row.variantValue.orEmpty(), canonicalRecordedSku(row.variantSku).orEmpty(), row.variantIdentityAvailable.toString(), row.supplierId, row.quantity.toString(), row.unitPrice.toString(),
        row.weightKg?.toString().orEmpty(), checkoutPurchaseBasis(row)?.bundleSize?.toString().orEmpty(), row.unit,
        row.moq.toString(), row.maxOrderQty?.toString().orEmpty(), row.pricingIssue.orEmpty())
        .joinToString("") { "${it.length}:$it" }
}

/** Courier fee precondition is exact BDT hundredths, including a real zero
 * waiver. Missing, negative, nonfinite and off-grid amounts are not quotes. */
internal fun validCheckoutQuotePrice(value: Double?): Boolean = value != null && value.isFinite() &&
    value >= 0.0 && runCatching { BigDecimal.valueOf(value).setScale(2, RoundingMode.UNNECESSARY) }.isSuccess

internal fun sameCheckoutQuotePrice(expected: Double?, actual: Double?): Boolean = validCheckoutQuotePrice(expected) &&
    validCheckoutQuotePrice(actual) && BigDecimal.valueOf(expected!!).compareTo(BigDecimal.valueOf(actual!!)) == 0

@Serializable
internal data class NativeCheckoutAttempt(val key: String, val body: String, val cartItemIds: List<String>)

/** The persisted exact body is the request that will be retried. No payment
 * credential or charge is stored; IDs, selected terms and explicit payment
 * method are the canonical server-owned checkout intent. */
internal fun buildCheckoutAttempt(json: Json, rows: List<CartItemData>, addressId: String, paymentMethod: String,
    coupon: String?, choices: List<CheckoutShippingChoice>, acceptedSeparateShipping: Boolean,
    key: String = UUID.randomUUID().toString(), expectedAddressRevision:String?=null): NativeCheckoutAttempt {
    require(rows.size in 1..50 && rows.map { it.id }.distinct().size == rows.size && rows.all(::checkoutRowEligible))
    require(addressId.isNotBlank() && paymentMethod in setOf("wallet", "bank_transfer", "mobile_banking", "cod"))
    val suppliers = rows.map { it.supplierId }.toSet()
    require(choices.size <= 20 && choices.map { it.supplierId }.distinct().size == choices.size &&
        choices.all { it.supplierId in suppliers && it.methodId.isNotBlank() && validCheckoutQuotePrice(it.expectedPrice) })
    require(acceptedSeparateShipping || suppliers.all { id -> choices.any { it.supplierId == id } })
    val ids = rows.map { it.id }
    val payload = CheckoutCreatePayload(shippingAddressId = addressId, paymentMethod = paymentMethod, expectedShippingAddressRevision=expectedAddressRevision?.takeIf(String::isNotBlank),
        couponCode = coupon, shippingChoices = choices.ifEmpty { null }, acceptSeparateShipping = acceptedSeparateShipping,
        cartItemIds = ids, items = rows.map { CheckoutCreateItem(productId = it.productId, variantId = it.variantId,
            quantity = it.quantity, expectedUnitPrice = it.unitPrice, expectedPurchaseBasis = requireNotNull(checkoutPurchaseBasis(it)),
            expectedVariantIdentity = if (it.variantId == null) null else requireNotNull(checkoutVariantIdentity(it))) })
    // The basis object's nullable bundle field is REQUIRED by the server.
    // Other absent default-null optional fields remain omitted. Previously
    // persisted attempts bypass this builder and retain their exact body.
    val explicitBasisJson = Json(json) { explicitNulls = true }
    return NativeCheckoutAttempt(key, explicitBasisJson.encodeToString(CheckoutCreatePayload.serializer(), payload), ids)
}

internal fun checkoutAttemptScope(base: String, userId: String): String {
    require(base.isNotBlank() && userId.isNotBlank())
    val origin = base.trimEnd('/')
    val bytes = "${origin.length}:$origin${userId.length}:$userId".toByteArray(Charsets.UTF_8)
    return MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 0xff) }
}

/** Network/5xx/429/auth ambiguity retains the same durable request and key.
 * Only a definitive domain rejection permits a fresh reviewed intent. */
internal fun checkoutDefinitiveRejection(status: Int, message: String? = null): Boolean {
    val detail = message.orEmpty().lowercase(java.util.Locale.US)
    // Actual orders route: "This checkout retry key belongs to a different
    // order intent." That is a recorded-key conflict, not proof no order exists.
    if (status == 409 && ("checkout retry key" in detail || "idempotency" in detail)) return false
    // Only a readable authoritative domain rejection releases a key. Proxy
    // timeouts, malformed error bodies and other transport ambiguity may
    // conceal a committed order, so retain the durable exact intent.
    return !message.isNullOrBlank() && status in setOf(400, 402, 403, 404, 409, 422)
}
