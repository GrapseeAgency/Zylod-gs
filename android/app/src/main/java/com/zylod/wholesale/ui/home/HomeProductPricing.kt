package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.parseWholesaleQuantity
import com.zylod.wholesale.data.api.wholesaleUnitPrice
import com.zylod.wholesale.data.api.validRecordedVariantIdentity

/**
 * Display the real price for a purchasable minimum order, not a misleading
 * default base price alongside a lower/higher tier, and not a price for
 * one piece when the buyer is buying a bundle. The PDP/server still owns
 * variant selection and final quantity-dependent pricing.
 */
internal data class HomeOffer(
    val price: Double?, val from: Boolean, val currency: String,
    val orderUnit: String?, val minimumLabel: String?, val packageLabel: String?,
    val minimumQuantity:String?=null, val packQuantity:String?=null, val baseUnit:String?=null,
)

internal fun homeOffer(product: ProductDto): HomeOffer {
    val unit = product.unit?.trim()?.takeIf(String::isNotBlank)
    val bundle = product.bundleSize?.takeIf { it.isFinite() && it > 1.0 }
    val supportedBasis = unit != null && (product.bundleSize == null || product.bundleSize == 1.0 || bundle != null)
    val orderUnit = if (!supportedBasis) null else if (bundle != null) "bundle" else unit
    val moq = product.moq.takeIf { supportedBasis && it.isFinite() && it > 0 &&
        parseWholesaleQuantity(exactQuantityText(it)) == it }
    fun plural(label: String, count: Double): String = if (count == 1.0) label else when (label.lowercase()) {
        "pack", "set", "bundle", "carton", "bag", "piece" -> label + "s"
        "box" -> label + "es"
        else -> label
    }
    val minimumLabel = moq?.let { qty -> "MOQ: " + exactQuantityText(qty) + (orderUnit?.let { u -> " " + plural(u, qty) } ?: "") }
    val packageLabel = bundle?.takeIf { supportedBasis }?.let { count -> "Bundle of " + exactQuantityText(count) + (unit?.let { u -> " " + plural(u, count) } ?: "") }
    // Old cached/brief product payloads may not carry the pricing relations.
    // Do not label their base price as the actual MOQ price.
    val tiers = product.priceTiers
    val variants = product.variants
    val prices: List<Double> = if (moq == null || tiers == null || variants == null ||
        moq > 10_000.0 || !product.stockQuantity.isFinite() || product.stockQuantity < moq ||
        product.maxOrderQty?.let { !it.isFinite() || moq > it } == true) emptyList()
    else {
        val tierPrice = wholesaleUnitPrice(product.basePrice, null, tiers, moq)
        if (variants.isEmpty()) listOf(tierPrice)
        else variants.filter { validRecordedVariantIdentity(it.variantName,it.variantValue,it.skuWire) && minOf(product.stockQuantity, it.stockQuantity) >= moq }.map { wholesaleUnitPrice(product.basePrice, it.priceOverride, tiers, moq) }
    }
    // If a variant has a malformed price, do not manufacture an affordable
    // "from" claim from it; only finite positive amounts are displayable.
    val valid = prices.filter { it.isFinite() && it > 0 }
    return HomeOffer(valid.minOrNull(), valid.distinct().size > 1,
        product.currency?.takeIf(String::isNotBlank) ?: "BDT", orderUnit, minimumLabel, packageLabel, moq?.let(::exactQuantityText), bundle?.takeIf { supportedBasis }?.let(::exactQuantityText),unit)
}
