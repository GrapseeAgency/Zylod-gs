package com.zylod.wholesale.data.api

import java.math.BigDecimal
import java.math.RoundingMode

/** Native buyer quantity contract. The server stores unit-bearing decimals on
 * a 0.01 grid (cart/product-contract roundQty), rather than integer-only MOQ.
 * User-typed off-grid values are rejected, never rounded up into a purchase.
 */
private const val MAX_CART_QUANTITY = 10_000.0

fun exactQuantityText(value: Double): String =
    if (value.isFinite()) BigDecimal.valueOf(value).stripTrailingZeros().toPlainString() else ""

fun normalizedQuantityInput(raw: String): String = buildString {
    raw.trim().forEach { char ->
        val digit = Character.digit(char, 10)
        append(when {
            digit >= 0 -> ('0'.code + digit).toChar()
            char == '\u066B' -> '.'
            else -> char
        })
    }
}

fun parseWholesaleQuantity(raw: String): Double? {
    val normalized = normalizedQuantityInput(raw)
    if (!Regex("(?:[0-9]+(?:\\.[0-9]{0,2})?|\\.[0-9]{1,2})").matches(normalized)) return null
    return normalized.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0 }
}

fun wholesaleQuantityCap(stock: Double?, maxOrderQty: Double?): Double {
    val values = listOfNotNull(stock, maxOrderQty, MAX_CART_QUANTITY)
    if (values.any { !it.isFinite() || it < 0.0 }) return 0.0
    // Availability itself may be a legacy off-grid stock count. Round the
    // maximum DOWN, never manufacture a larger buyable quantity.
    return BigDecimal.valueOf(values.min()).setScale(2, RoundingMode.FLOOR).toDouble()
}

fun wholesaleQuantityIssue(
    raw: String,
    minimum: Double,
    stock: Double?,
    maxOrderQty: Double?,
): String? {
    if (parseWholesaleQuantity(exactQuantityText(minimum)) != minimum) return "Supplier minimum quantity is invalid. Please contact the supplier."
    val quantity = parseWholesaleQuantity(raw) ?: return "Enter a positive quantity with at most two decimal places."
    if (quantity < minimum) return "Minimum order quantity is " + exactQuantityText(minimum)
    if (stock != null && (!stock.isFinite() || stock < minimum)) return "Not enough stock for the minimum order."
    if (maxOrderQty != null && (!maxOrderQty.isFinite() || maxOrderQty < minimum)) return "Maximum order quantity is below the minimum."
    if (quantity > MAX_CART_QUANTITY) return "Maximum quantity per cart line is 10,000."
    if (maxOrderQty != null && quantity > maxOrderQty) return "Maximum order quantity is " + exactQuantityText(maxOrderQty)
    if (stock != null && quantity > stock) return "Only " + exactQuantityText(stock) + " available in stock."
    return null
}

fun adjustedWholesaleQuantity(raw: String, minimum: Double, cap: Double, step: Double, direction: Int): String {
    if (!minimum.isFinite() || !cap.isFinite() || cap < minimum || step <= 0 || !step.isFinite()) return raw
    val current = parseWholesaleQuantity(raw) ?: return exactQuantityText(minimum)
    val next = BigDecimal.valueOf(current).add(BigDecimal.valueOf(step).multiply(BigDecimal.valueOf(if (direction < 0) -1 else 1)))
        .coerceIn(BigDecimal.valueOf(minimum), BigDecimal.valueOf(cap))
    return next.stripTrailingZeros().toPlainString()
}

fun wholesaleOrderUnit(unit: String?, bundleSize: Double?): String =
    if (bundleSize != null && bundleSize.isFinite() && bundleSize > 1.0) "bundle"
    else unit?.trim()?.takeIf(String::isNotBlank) ?: "unit"

fun wholesaleBundleLabel(unit: String?, bundleSize: Double?): String? =
    bundleSize?.takeIf { it.isFinite() && it > 1 }?.let {
        "Bundle of " + exactQuantityText(it) + (unit?.takeIf(String::isNotBlank)?.let { u -> " " + u } ?: " units")
    }

fun coveringPriceTier(tiers: List<PriceTierDto>, quantity: Double): PriceTierDto? =
    tiers.firstOrNull { quantity >= it.minQty && (it.maxQty == null || quantity <= it.maxQty) }

fun wholesaleUnitPrice(base: Double, variantOverride: Double?, tiers: List<PriceTierDto>, quantity: Double): Double =
    variantOverride ?: coveringPriceTier(tiers, quantity)?.pricePerUnit ?: base

/** Both variant and parent availability constrain the same server cart line. */
fun ProductDetailDto.selectedVariant(id: String?): ProductVariantDto? = variants.firstOrNull { it.id == id }

fun ProductDetailDto.purchaseStock(id: String?): Double =
    selectedVariant(id)?.let { minOf(stockQuantity, it.stockQuantity) } ?: stockQuantity

fun ProductDetailDto.purchaseIssue(raw: String, variantId: String?): String? {
    if (!isActive || !isApproved) return "This product is no longer available."
    if (variants.isNotEmpty() && selectedVariant(variantId) == null) return "Choose a specific product variant."
    if (variantId != null && selectedVariant(variantId) == null) return "Choose a valid product variant."
    if (selectedVariant(variantId)?.let { !validRecordedVariantIdentity(it.variantName, it.variantValue, it.skuWire) } == true)
        return CART_VARIANT_UNAVAILABLE
    return wholesaleQuantityIssue(raw, moq, purchaseStock(variantId), maxOrderQty)
}

fun ProductDetailDto.purchaseStep(variantId: String?): Double {
    val fractional = listOfNotNull(moq, purchaseStock(variantId), maxOrderQty).any { it.isFinite() && it % 1.0 != 0.0 }
    return if (unit.equals("kg", ignoreCase = true) || fractional) 0.01 else 1.0
}
