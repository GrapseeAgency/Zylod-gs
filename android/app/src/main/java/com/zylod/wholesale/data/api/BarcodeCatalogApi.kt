package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

/** Server-authoritative exact public code lookup. An older endpoint that
 * returns an arbitrary best match without explicit state/match is not proof. */
interface BarcodeCatalogApi {
    @GET("api/search/barcode")
    suspend fun lookup(@Query("code") code: String): Response<BarcodeCatalogEnvelope>
}

@Serializable
data class BarcodeCatalogEnvelope(
    val success: Boolean = false,
    val state: String? = null,
    val data: ProductDto? = null,
    val match: BarcodeCatalogMatch? = null,
    val message: String? = null,
)

@Serializable
data class BarcodeCatalogMatch(
    val matchedBy: String? = null,
    val variantId: String? = null,
    val variantName: String? = null,
    val variantValue: String? = null,
    val variantSku: String? = null,
    val availableStock: Double? = null,
    val orderUnit: String? = null,
    val terms: BarcodeCatalogTerms? = null,
)

@Serializable
data class BarcodeCatalogTerms(
    val quantity: Double? = null,
    val unitPrice: Double? = null,
    val priceSource: String? = null,
    val lineTotal: Double? = null,
    val issue: String? = null,
)

/** Never treat a legacy fuzzy result or an unverified SKU as a successful scan. */
fun BarcodeCatalogEnvelope.exactMatch(): Pair<ProductDto, BarcodeCatalogMatch>? {
    val product = data ?: return null
    val matched = match ?: return null
    if (!success || state != "found" || product.id.isBlank() || product.name.isBlank()) return null
    if (matched.matchedBy !in setOf("product_id", "product_sku", "variant_sku")) return null
    val variantId = matched.variantId
    if (matched.matchedBy == "variant_sku") {
        if (variantId.isNullOrBlank() || product.variants?.any { it.id == variantId } != true) return null
    } else if (variantId != null) return null
    return product to matched
}
