package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.SerialName
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/*
 * GET /api/products/[id] response shapes — verified against
 * src/app/api/products/[id]/route.ts:39-96 (include tree) and the mobile web
 * ApiProduct type (mobile-product-detail-page.tsx:34-49).
 */

@Serializable
data class PdpSupplierDto(
    val id: String,
    val companyName: String? = null,
    val slug: String? = null,
    val city: String? = null,
    val ratingAvg: Double = 0.0,
    val ratingCount: Int = 0,
    val verificationStatus: String? = null,
    // Actual products/{id} public supplier user identity for exact buyer↔supplier chat.
    val userId: String? = null,
)

@Serializable
data class PdpCategoryDto(
    val id: String,
    val name: String? = null,
    val slug: String? = null,
    val parentId: String? = null,
)

@Serializable
data class PriceTierDto(
    val id: String? = null,
    val minQty: Double = 1.0,
    val maxQty: Double? = null,
    val pricePerUnit: Double = 0.0,
)

@Serializable
data class ProductVariantDto(
    val id: String,
    val variantName: String? = null,
    val variantValue: String? = null,
    val stockQuantity: Double = 0.0,
    val priceOverride: Double? = null,
    @SerialName("sku") val skuWire: JsonElement? = JsonObject(emptyMap()),
)

@Serializable
data class PdpVideoDto(
    val id: String,
    val videoUrl: String,
    val thumbnailUrl: String? = null,
    val title: String? = null,
    val sortOrder: Int = 0,
)

@Serializable
data class ReviewBuyerDto(
    val id: String? = null,
    val buyerProfile: BuyerProfileBrief? = null,
)

@Serializable
data class ReviewDto(
    val id: String,
    val rating: Int = 0,
    val comment: String? = null,
    val images: List<String> = emptyList(),
    val verifiedPurchase: Boolean = false,
    val createdAt: String? = null,
    val buyer: ReviewBuyerDto? = null,
    val replies: List<ReviewDto> = emptyList(),
)

/**
 * Full product row. `images` reuses the list-layer ProductImageDto
 * ({id, imageUrl, sortOrder}) — identical wire shape.
 */
@Serializable
data class ProductDetailDto(
    val id: String,
    val name: String,
    val slug: String? = null,
    val description: String? = null,
    val brand: String? = null,
    val unit: String? = null,
    val bundleSize: Double? = null,
    val basePrice: Double = 0.0,
    val currency: String? = null,
    val moq: Double = 1.0,
    val maxOrderQty: Double? = null,
    val stockQuantity: Double = 0.0,
    /** Task 95 checkout: kg per ONE purchasable unit; null = honestly unquotable. */
    val weightKg: Double? = null,
    val thumbnailUrl: String? = null,
    val ratingAvg: Double = 0.0,
    val reviewCount: Int = 0,
    val soldCount: Double = 0.0,
    val isCustomizable: Boolean = false,
    val isActive: Boolean = true,
    val isApproved: Boolean = true,
    val supplier: PdpSupplierDto? = null,
    val category: PdpCategoryDto? = null,
    val images: List<ProductImageDto> = emptyList(),
    val priceTiers: List<PriceTierDto> = emptyList(),
    val variants: List<ProductVariantDto> = emptyList(),
    val reviews: List<ReviewDto> = emptyList(),
    val videos: List<PdpVideoDto> = emptyList(),
) {
    val galleryImages: List<String>
        get() = images.mapNotNull { it.imageUrl?.takeIf(String::isNotBlank) }
            .ifEmpty { listOfNotNull(thumbnailUrl?.takeIf(String::isNotBlank)) }
}

/** GET /api/products/[id]/specifications → data.groupedSpecifications (mobile PDP L83-95). */
@Serializable
data class SpecificationsDto(
    val groupedSpecifications: Map<String, List<SpecItemDto>> = emptyMap(),
)

@Serializable
data class SpecItemDto(val specName: String? = null, val specValue: String? = null)

/*
 * t209 — THE product Q&A rail wire shapes, verified against
 * src/app/api/products/[id]/qa/route.ts (GET mapping at the bottom of the
 * file: { success, canAnswer, count, data: [...] }; ask POST returns 201
 * { success, data: { id, question, askedAt } }).
 */

@Serializable
data class ProductQaResponse(
    val success: Boolean = false,
    val canAnswer: Boolean = false,
    val count: Int = 0,
    val data: List<ProductQaItemDto> = emptyList(),
)

@Serializable
data class ProductQaItemDto(
    val id: String,
    val question: String,
    val askedBy: String? = null,
    val askedAt: String? = null,
    val answer: String? = null,
    val answeredAt: String? = null,
    val helpful: Int = 0,
)

/** ask body — z QaAskSchema { question: 5..500 } (strict server-side). */
@Serializable
data class ProductQaAskRequest(val question: String)

@Serializable
data class ProductQaAskResponse(
    val success: Boolean = false,
    val data: ProductQaAskData? = null,
)

@Serializable
data class ProductQaAskData(
    val id: String? = null,
    val question: String? = null,
    val askedAt: String? = null,
)
