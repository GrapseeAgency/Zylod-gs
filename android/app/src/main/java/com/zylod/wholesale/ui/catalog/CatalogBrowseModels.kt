package com.zylod.wholesale.ui.catalog

import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.ui.home.homeOffer
import com.zylod.wholesale.ui.wallet.formatBdt
import java.security.MessageDigest
import java.text.NumberFormat
import java.util.Locale

/** The two actual Home catalog destinations share one typed browsing
 * contract. Query and endpoint identity are part of the offline cache key. */
internal data class BrowseCatalogQuery(
    val category: String?,
    val search: String? = null,
    val brand: String? = null,
    val categoryRequired: Boolean = false,
) {
    val valid: Boolean get() = !categoryRequired || !category.isNullOrBlank()

    fun cacheKey(serverBase: String): String {
        val fields = listOf("native-catalog-v1", serverBase.trimEnd('/'), categoryRequired.toString(),
            category.orEmpty(), search.orEmpty(), brand.orEmpty())
        val bytes = fields.joinToString("") { field -> "${field.length}:$field" }.toByteArray(Charsets.UTF_8)
        return MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }
}

internal data class BrowseCardTerms(
    val priceLabel: String?,
    val minimumLabel: String?,
    val packageLabel: String?,
    val note: String?,
)

/** Use precisely the same purchasable minimum terms as the reference Home,
 * without claiming base price, one-piece price or nonexistent availability. */
internal fun browseCardTerms(product: ProductDto): BrowseCardTerms {
    val offer = homeOffer(product)
    val min = product.moq
    val variants = product.variants
    val issue = when {
        !min.isFinite() || min <= 0 -> "Check minimum order"
        product.maxOrderQty?.let { !it.isFinite() || it < min } == true -> "Review current order limit"
        !product.stockQuantity.isFinite() || product.stockQuantity < min -> "Below minimum stock"
        variants != null && variants.isNotEmpty() &&
            variants.none { it.stockQuantity.isFinite() && minOf(it.stockQuantity, product.stockQuantity) >= min } ->
            "No variant meets the minimum"
        else -> null
    }
    val price = offer.price?.takeIf { issue == null && it.isFinite() && it > 0 }?.let {
        val amount = if (offer.currency == "BDT") formatBdt(it)
        else offer.currency + " " + NumberFormat.getNumberInstance(Locale.US).format(it)
        (if (offer.from) "From " else "") + amount + (offer.orderUnit?.let { unit -> " / $unit" } ?: "")
    }
    return BrowseCardTerms(price, offer.minimumLabel, offer.packageLabel,
        issue ?: if (!variants.isNullOrEmpty()) "Choose buying variant" else null)
}
