package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

/** Same public contracts as the website, with explicit server category/flag,
 * page and ordering parameters. Raw product rows retain exact flags and use the
 * existing ProductDto price/variant projection instead of nominal base price. */
interface DiscoveryCatalogApi {
    @GET("api/products")
    suspend fun products(
        @Query("sortBy") sortBy: String,
        @Query("sortOrder") sortOrder: String = "desc",
        @Query("page") page: Int,
        @Query("limit") limit: Int = 20,
        @Query("category") category: String? = null,
        @Query("search") search: String? = null,
        @Query("brand") brand: String? = null,
        @Query("clearance") clearance: Boolean? = null,
        @Query("seasonal") seasonal: Boolean? = null,
        @Query("maxMoq") maxMoq: Double? = null,
    ): Response<ApiEnvelope<List<JsonObject>>>
    @GET("api/categories")
    suspend fun categories(): Response<ApiEnvelope<List<CategoryDto>>>
    @GET("api/brands")
    suspend fun brands(
        @Query("search") search: String?, @Query("page") page: Int,
        @Query("view") view: String = "directory", @Query("limit") limit: Int = 24,
        @Query("cursor") cursor: String? = null,
    ): Response<DiscoveryBrandDirectoryEnvelope>
    @GET("api/suppliers")
    suspend fun suppliers(@Query("search") search: String?, @Query("sort") sort: String, @Query("page") page: Int,
        @Query("limit") limit: Int = 20): Response<ApiEnvelope<List<SupplierCoreSupplierRow>>>
}

@Serializable
data class DiscoveryBrandDto(
    val name: String? = null,
    val productCount: Int = 0,
    val representativeProduct: DiscoveryBrandProduct? = null,
    val supplierCount: Int? = null,
)
@Serializable
data class DiscoveryBrandProduct(
    val id: String? = null, val name: String? = null, val image: String? = null, val categoryName: String? = null,
)

@Serializable
data class DiscoveryBrandDirectoryPosition(
    val page: Int, val limit: Int, val total: Int, val listingTotal: Int? = null,
    val totalPages: Int, val hasMore: Boolean, val nextCursor: String? = null,
)
@Serializable
data class DiscoveryBrandDirectoryEnvelope(
    val success: Boolean = false, val data: List<DiscoveryBrandDto>? = null,
    val pagination: DiscoveryBrandDirectoryPosition? = null,
)

@Serializable
data class ScheduledOfferProgram(val available: Boolean? = null, val reason: String? = null, val code: String? = null)
@Serializable
data class ScheduledOfferResponse(val success: Boolean = false, val program: ScheduledOfferProgram? = null)
interface ScheduledOfferApi {
    @GET("api/deals")
    suspend fun status(@Query("type") type: String, @Query("limit") limit: Int = 1, @Query("page") page: Int = 1): Response<ScheduledOfferResponse>
}
