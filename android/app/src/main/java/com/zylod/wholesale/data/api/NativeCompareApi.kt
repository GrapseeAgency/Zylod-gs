package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

@Serializable
data class NativeCompareTermsDto(
    val available: Boolean = false,
    val min: Double? = null,
    val max: Double? = null,
    val goods: Double? = null,
)
@Serializable
data class NativeCompareProductDto(
    val id: String, val name: String, val brand: String? = null,
    val basePrice: Double? = null, val currency: String? = null, val unit: String? = null,
    val bundleSize: Double? = null, val moq: Double? = null, val maxOrderQty: Double? = null,
    val stockQuantity: Double? = null, val weightKg: Double? = null, val requiresVariant: Boolean? = null,
    val thumbnailUrl: String? = null, val image: String? = null, val supplier: PdpSupplierDto? = null,
    val category: PdpCategoryDto? = null, val specifications: List<SpecItemDto> = emptyList(),
    val priceTiers: List<PriceTierDto>? = null, val variants: List<ProductVariantDto>? = null,
    val purchaseTerms: NativeCompareTermsDto? = null,
)
@Serializable
data class NativeComparePayload(val products: List<NativeCompareProductDto>? = null, val totalItems: Int? = null)
interface NativeCompareApi {
    @GET("api/products/compare")
    suspend fun compare(@Query("productIds") ids: String): Response<ApiEnvelope<NativeComparePayload>>
}
