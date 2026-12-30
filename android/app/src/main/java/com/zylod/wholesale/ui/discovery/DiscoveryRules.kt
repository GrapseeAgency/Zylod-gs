package com.zylod.wholesale.ui.discovery

import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.home.HomeOffer
import com.zylod.wholesale.ui.home.homeOffer
import kotlinx.serialization.json.*
import java.util.Locale

internal enum class DiscoveryMode(val sortBy: String) {
    EXPLORE("createdAt"), TRENDING("soldCount"), NEW("createdAt"), CLEARANCE("createdAt"),
    SEASONAL("createdAt"), BRAND("createdAt"), SUPPLIERS("createdAt")
}
internal data class DiscoveryProduct(
    val row: ProductDto,
    val offer: HomeOffer,
    val recordedStock: Double?,
    val brand: String?,
    val optionMatch: DiscoveryOptionMatch? = null,
)
internal data class DiscoveryOptionMatch(
    val sku: String, val count: Int, val variantId: String?, val variantName: String?, val variantValue: String?,
)
private fun asciiSkuFold(value: String): String = value.map { if (it in 'A'..'Z') (it.code + 32).toChar() else it }.joinToString("")
internal data class DiscoveryBasis(val orderUnit: String, val packQuantity: String?, val baseUnit: String?, val currency: String)
internal fun DiscoveryProduct.basis(): DiscoveryBasis? {
    val unit = offer.orderUnit?.trim()?.lowercase(Locale.ROOT) ?: return null
    if (offer.currency.isBlank()) return null
    return DiscoveryBasis(unit, offer.packQuantity, offer.baseUnit?.trim()?.lowercase(Locale.ROOT), offer.currency)
}
internal data class DiscoveryFilter(
    val category: String? = null, val search: String? = null, val brand: String? = null,
    val basis: DiscoveryBasis? = null, val minPrice: Double? = null, val maxPrice: Double? = null, val maxMoq: Double? = null,
) {
    val hasExactConstraints get() = basis != null || minPrice != null || maxPrice != null || maxMoq != null
    fun matches(product: DiscoveryProduct): Boolean {
        if (hasExactConstraints && basis == null) return false
        if (basis != null && product.basis() != basis) return false
        if (minPrice != null && product.offer.price?.let { it >= minPrice } != true) return false
        if (maxPrice != null && product.offer.price?.let { it <= maxPrice } != true) return false
        if (maxMoq != null && product.offer.minimumQuantity?.let { parseWholesaleQuantity(it) }?.let { it <= maxMoq } != true) return false
        return true
    }
}

/** No discount inference; flagged rows remain ordinary listings with exact
 * MOQ/pack and price. Invalid currency/availability cannot become a price. */
internal fun discoveryRow(raw: JsonObject, mode: DiscoveryMode, expectedBrand: String? = null): DiscoveryProduct? {
    val product = runCatching { ApiClient.json.decodeFromJsonElement(ProductDto.serializer(), raw) }.getOrNull() ?: return null
    if (product.id.isBlank() || product.name.isBlank()) return null
    fun boolean(key: String) = (raw[key] as? JsonPrimitive)?.booleanOrNull
    if (boolean("isActive") == false || boolean("isApproved") == false) return null
    if (mode == DiscoveryMode.CLEARANCE && boolean("isClearance") != true) return null
    if (mode == DiscoveryMode.SEASONAL && boolean("isSeasonal") != true) return null
    val brand = (raw["brand"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.takeIf(String::isNotBlank)
    if (expectedBrand != null && brand != expectedBrand) return null
    val stock = (raw["stockQuantity"] as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it >= 0.0 }
    val currency = product.currency?.takeIf(String::isNotBlank)
    var offer = homeOffer(product).let {
        if (stock == null || currency == null) it.copy(price = null, from = false, currency = currency.orEmpty()) else it
    }
    val matchWire = raw["optionSkuMatch"] as? JsonObject
    var match: DiscoveryOptionMatch? = null
    if (raw.containsKey("optionSkuMatch") && raw["optionSkuMatch"] != JsonNull && matchWire == null) {
        offer = offer.copy(price=null,from=false)
    }
    if (matchWire != null) {
        fun str(o: JsonObject?, key: String) = (o?.get(key) as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
        val sku = str(matchWire, "sku")
        val count = (matchWire["count"] as? JsonPrimitive)?.intOrNull
        val option = matchWire["option"] as? JsonObject
        val variantId = str(option, "id")
        val verified = if (sku != null && count == 1 && variantId != null) product.variants?.singleOrNull {
            it.id == variantId && it.variantName == str(option,"variantName") && it.variantValue == str(option,"variantValue") &&
                validRecordedVariantIdentity(it.variantName,it.variantValue,it.skuWire) &&
                recordedSku(it.skuWire)?.let { recorded -> asciiSkuFold(recorded) == asciiSkuFold(sku) } == true
        } else null
        if (sku != null && count != null && count > 0) {
            match = DiscoveryOptionMatch(sku,count,verified?.id,verified?.variantName,verified?.variantValue)
        }
        // Server matched SKU terms, not arbitrary siblings. For an ambiguous,
        // malformed or unverified projection, do not display a sibling price.
        val terms = matchWire["purchaseTerms"] as? JsonObject
        val quoteAvailable = (terms?.get("available") as? JsonPrimitive)?.booleanOrNull == true
        val low = (terms?.get("min") as? JsonPrimitive)?.doubleOrNull
        val high = (terms?.get("max") as? JsonPrimitive)?.doubleOrNull
        val exact = verified?.let { homeOffer(product.copy(variants=listOf(it))) }
        offer = if (quoteAvailable && low != null && parseWholesaleQuantity(exactQuantityText(low)) == low && low == high && exact?.price == low && stock != null && currency != null)
            exact.copy(from=false)
        else offer.copy(price=null,from=false)
    }
    return DiscoveryProduct(product, offer, stock, brand, match)
}

/** A malformed envelope is not an empty result. Keep known server page
 * progression even if the client exact-unit shortlist filtered all rows. */
internal fun validDiscoveryPage(p: Pagination?, expected: Int): Boolean =
    p != null && p.page == expected && p.limit > 0 && p.total >= 0 && p.totalPages >= 0 &&
        (p.totalPages == 0 && p.total == 0 || p.totalPages >= expected)

internal fun <T> appendDistinct(prior: List<T>, current: List<T>, identity: (T) -> String): List<T> =
    (prior + current).distinctBy(identity)

internal fun validBrand(row: DiscoveryBrandDto): Boolean =
    !row.name.isNullOrBlank() && row.productCount > 0 && !row.representativeProduct?.id.isNullOrBlank()
internal fun validSupplier(row: SupplierCoreSupplierRow): Boolean =
    !row.id.isNullOrBlank() && !row.companyName.isNullOrBlank()

internal fun validBrandDirectoryPage(p: DiscoveryBrandDirectoryPosition?, expectedPage: Int, previousCursor: String?): Boolean =
    p != null && p.page == expectedPage && p.limit in 1..100 && p.total >= 0 && p.totalPages >= 0 &&
        if (p.hasMore) !p.nextCursor.isNullOrBlank() && p.nextCursor != previousCursor else p.nextCursor == null
