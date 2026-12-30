package com.zylod.wholesale.data.api

import androidx.compose.runtime.Immutable
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerialName
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonNull

/*
 * Cart/wishlist/order DTOs — verified against cart/route.ts, cart/[itemId]/route.ts,
 * wishlist/route.ts and orders/my-orders/route.ts. The create-direct order DTOs
 * were removed with the t190 server contract (shippingAddressId now required,
 * buyer-owned): the native app routes Buy Now to the WebView buy-now flow and
 * no longer calls POST /api/orders/create-direct. The local persisted item
 * mirrors src/store/cart-store.ts CartItemData field-for-field (merge key
 * `productId::variantId`, tier-based calculatePrice).
 */

/** Local + server-mapped cart line item (cart-store.ts:4-23). */
@Serializable
data class CartItemData(
    val id: String,
    val productId: String,
    val productName: String,
    val productSlug: String = "",
    val productImage: String? = null,
    val variantId: String? = null,
    val variantName: String? = null,
    val variantValue: String? = null,
    val quantity: Double = 1.0,
    val unitPrice: Double = 0.0,
    val totalPrice: Double = 0.0,
    val moq: Double = 1.0,
    val maxOrderQty: Double? = null,
    val supplierId: String,
    val supplierName: String = "",
    val supplierSlug: String = "",
    val unit: String = "",
    val priceTiers: List<PriceTierDto> = emptyList(),
    /** Task 95 checkout: kg per ONE purchasable unit; null = honestly unquotable. */
    val weightKg: Double? = null,
    /** t277 — server-truth per-line pricing problem (cart/route.ts:77,102-104):
     *  the line cannot be priced (product hidden/unapproved, MOQ/stock error).
     *  null = priced normally. Rendered honestly by the cart row instead of a
     *  fabricated price. */
    val pricingIssue: String? = null,
    val bundleSize: Double? = null,
    val baseUnitPrice: Double? = null,
    val variantUnitPrice: Double? = null,
    val stockQuantity: Double? = null,
    /** A missing/meaningless recorded server unit or pack cannot be reviewed. */
    val purchaseBasisAvailable: Boolean = true,
    /** Exact option identity from a complete actual variant relation. Old
     * persisted variant rows must refresh before any new checkout. */
    val variantSku: String? = null,
    val variantIdentityAvailable: Boolean = variantId == null,
    val reviewedLineRevision:String?=null,
) {
    val purchaseUnit: String get() = wholesaleOrderUnit(unit, bundleSize)
    val mergeKey: String get() = "$productId::${variantId ?: "null"}"
}

/** cart-store.ts:43-56 — tier-priced total, ported verbatim. */
fun calculatePrice(item: CartItemData, quantity: Double): Double {
    val applicable = wholesaleUnitPrice(item.baseUnitPrice ?: item.unitPrice, item.variantUnitPrice, item.priceTiers, quantity)
    return applicable * quantity
}

/* ─── GET /api/cart (cart/route.ts:71-79) ─── */

@Serializable
data class ServerCartDto(
    val cartId: String? = null,
    val totalItems: Int = 0,
    val totalAmount: Double = 0.0,
    val suppliers: List<ServerCartSupplierDto> = emptyList(),
)

@Serializable
data class ServerCartSupplierDto(
    val supplierId: String? = null,
    val supplierName: String? = null,
    val subtotal: Double = 0.0,
    val items: List<ServerCartItemDto> = emptyList(),
)

@Serializable
data class ServerCartItemDto(
    val id: String,
    val productId: String? = null,
    val variantId: String? = null,
    val quantity: Double = 0.0,
    val supplierId: String? = null,
    val product: ServerCartProductDto? = null,
    val variant: ServerCartVariantDto? = null,
    // t277 — SERVER TRUTH pricing (cart/route.ts:93-96, 102-104): every line
    // carries its server-resolved unit/total (variant priceOverride → covering
    // tier → basePrice) and an honest pricingIssue when unpriceable. These
    // were previously undeclared, forcing a client recomputation from
    // basePrice that lied on every variant/tier line and fabricated a price
    // for unpriceable ones (the exact defect cart-store.ts:256-258 forbids).
    val unitPrice: Double? = null,
    val totalPrice: Double? = null,
    val priceSource: String? = null,
    val pricingIssue: String? = null,
    val reviewedLineRevision:String?=null,
)

@Serializable
data class ServerCartProductDto(
    val id: String? = null,
    val name: String? = null,
    val slug: String? = null,
    val basePrice: Double = 0.0,
    val thumbnailUrl: String? = null,
    val moq: Double = 1.0,
    val unit: String? = null,
    val images: List<ProductImageDto> = emptyList(),
    val priceTiers: List<PriceTierDto> = emptyList(),
    val supplier: SupplierBrief? = null,
    // t277 — the cart include returns the FULL product row (cart/route.ts:
    // 23-27), so these scalars ride along; weight drives the checkout
    // shipping quotes (CheckoutViewModel Σ qty × weightKg — every server row
    // landed weightless before, killing the whole quote rail), bundle/max
    // bound the PDP stepper.
    val weightKg: Double? = null,
    // Missing on a legacy partial response is unknown, not a declared plain
    // unit. Checkout inspects this internal sentinel before making an intent.
    val bundleSize: Double? = Double.NaN,
    val maxOrderQty: Double? = null,
    val stockQuantity: Double? = null,
)

@Serializable
data class ServerCartVariantDto(
    val variantName: String? = null,
    val variantValue: String? = null,
    val priceOverride: Double? = null,
    val stockQuantity: Double? = null,
    val id: String? = null,
    val productId: String? = null,
    // Nullable JSON element preserves explicit null vs an absent old brief
    // relation under the production serializer's coerceInputValues=true.
    @SerialName("sku") val skuWire: JsonElement? = JsonObject(emptyMap()),
)

internal const val CART_VARIANT_UNAVAILABLE = "The actual selected option or SKU is unavailable. Refresh the cart or ask the supplier to correct the listing."

internal fun recordedSkuKnown(wire: JsonElement?): Boolean =
    wire == null || wire == JsonNull || (wire is JsonPrimitive && wire.isString)

/** Match the existing server seller identity's ECMAScript trim semantics
 * instead of normalizing names/values or guessing an omitted SKU. */
internal fun canonicalRecordedSku(raw: String?): String? = raw?.trim { c ->
    c in '\u0009'..'\u000D' || c == '\u0020' || c == '\u00A0' || c == '\u1680' ||
        c in '\u2000'..'\u200A' || c == '\u2028' || c == '\u2029' || c == '\u202F' ||
        c == '\u205F' || c == '\u3000' || c == '\uFEFF'
}?.takeIf(String::isNotEmpty)

internal fun recordedSku(wire: JsonElement?): String? =
    canonicalRecordedSku((wire as? JsonPrimitive)?.takeIf { it.isString }?.content)

internal fun validRecordedVariantIdentity(variantName: String?, variantValue: String?, sku: JsonElement?): Boolean =
    canonicalRecordedSku(variantName) != null && canonicalRecordedSku(variantValue) != null && recordedSkuKnown(sku)


/** Legacy missing/default sentinel and historical meaningless pack values
 * are not a declared plain purchase basis for a new checkout. */
internal const val CART_BASIS_UNAVAILABLE = "The actual purchase unit or pack is unavailable. Ask the supplier to correct the listing."
internal fun validRecordedCartBasis(unit: String?, bundleSize: Double?): Boolean =
    unit != null && unit.isNotBlank() && unit.length <= 100 &&
        (bundleSize == null || (bundleSize.isFinite() && bundleSize >= 1.0))

/**
 * Maps a server cart row into the local item shape. t277: prices are SERVER
 * TRUTH (cart/route.ts:93-96) — unitPrice/totalPrice are adopted verbatim and
 * only fall back to the local tier rule when a legacy server omits them;
 * weight/maxOrder/bundle ride the full product include; a pricingIssue is
 * carried so the row can render the honest problem instead of a fabricated
 * price.
 */
fun ServerCartItemDto.toCartItemData(supplierName: String): CartItemData? {
    val pid = productId ?: product?.id ?: return null
    val product = product
    val image = product?.images
        ?.filter { !it.imageUrl.isNullOrBlank() }
        ?.minByOrNull { it.sortOrder }?.imageUrl
        ?: product?.thumbnailUrl
    val qty = quantity
    // Server truth first; tier/base fallback keeps old-server parity. An
    // unpriceable line (pricingIssue set, server unitPrice null) gets zeros —
    // the UI renders the issue instead of a fabricated price.
    val actualBasis = product != null && validRecordedCartBasis(product.unit, product.bundleSize)
    val details = variant
    val actualOption = if (variantId == null) details == null else variantId.isNotBlank() && details != null && details.id == variantId &&
        details.productId == pid && validRecordedVariantIdentity(details.variantName, details.variantValue, details.skuWire)
    val issue = pricingIssue?.takeIf(String::isNotBlank) ?: when {
        !actualBasis -> CART_BASIS_UNAVAILABLE
        !actualOption -> CART_VARIANT_UNAVAILABLE
        else -> null
    }
    val unpriceable = issue != null
    val unitPrice = if (unpriceable) 0.0 else this.unitPrice
        ?: wholesaleUnitPrice(product?.basePrice ?: 0.0, variant?.priceOverride, product?.priceTiers.orEmpty(), qty)
    val lineTotal = if (unpriceable) 0.0 else (totalPrice ?: qty * unitPrice)
    return CartItemData(
        id = id, // server cartItem id — real, so PUT/DELETE target it
        productId = pid,
        productName = product?.name.orEmpty(),
        productSlug = product?.slug.orEmpty(),
        productImage = image,
        variantId = variantId,
        variantName = variant?.variantName,
        variantValue = variant?.variantValue,
        quantity = qty,
        unitPrice = unitPrice,
        totalPrice = lineTotal,
        moq = product?.moq ?: 1.0,
        maxOrderQty = product?.maxOrderQty,
        supplierId = supplierId ?: product?.supplier?.companyName.orEmpty(),
        supplierName = supplierName,
        supplierSlug = "",
        unit = product?.unit.orEmpty(),
        priceTiers = product?.priceTiers.orEmpty(),
        weightKg = product?.weightKg,
        pricingIssue = issue,
        bundleSize = product?.bundleSize?.takeIf { it.isFinite() },
        purchaseBasisAvailable = actualBasis,
        variantSku = if (actualOption && variantId != null) recordedSku(variant?.skuWire) else null,
        variantIdentityAvailable = actualOption,
        baseUnitPrice = product?.basePrice,
        variantUnitPrice = variant?.priceOverride,
        stockQuantity = listOfNotNull(product?.stockQuantity, variant?.stockQuantity).minOrNull(),
        reviewedLineRevision=reviewedLineRevision,
    )
}

/* ─── GET /api/wishlist (cursor meta shape) ─── */

@Serializable
data class WishlistEnvelope(
    val success: Boolean = false,
    val data: List<WishlistItemDto> = emptyList(),
    val meta: CursorMeta? = null,
    val error: String? = null,
)

@Serializable
data class CursorMeta(val count: Int = 0, val hasMore: Boolean = false, val nextCursor: String? = null)

@Serializable
data class WishlistItemDto(
    val id: String? = null,
    val productId: String? = null,
    val product: ProductDto? = null,
)

/* ─── GET /api/orders/my-orders (orders/my-orders/route.ts:48-69) ───
 * Wire names are snake_case on this route (unlike the camelCase cart route) —
 * every field is @SerialName-mapped to the EXACT JSON name the server emits;
 * the offline-catalogue lesson: invented field names are a crash class.
 * No images in this contract — cards must use an icon placeholder, never a
 * faked thumbnail (the web card draws the same Package icon). */

@Immutable
@Serializable
data class OrderDto(
    val id: String? = null,
    @SerialName("order_number") val orderNumber: String? = null,
    @SerialName("total_amount") val totalAmount: Double = 0.0,
    @SerialName("payment_status") val paymentStatus: String? = null,
    @SerialName("placed_at") val placedAt: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
    @SerialName("shipping_address") val shippingAddress: OrderAddressDto? = null,
    @SerialName("sub_orders") val subOrders: List<SubOrderDto> = emptyList(),
) {
    /** Distinct supplier company names in server order (orders-page.tsx:94-100). */
    val supplierNames: List<String>
        get() = subOrders.mapNotNull { it.supplier?.companyName?.takeIf(String::isNotBlank) }.distinct()
}

@Immutable
@Serializable
data class OrderAddressDto(
    val label: String? = null,
    @SerialName("address_line1") val addressLine1: String? = null,
    val city: String? = null,
)

@Immutable
@Serializable
data class SubOrderDto(
    val id: String? = null,
    val status: String? = null,
    val supplier: SubOrderSupplierDto? = null,
)

@Immutable
@Serializable
data class SubOrderSupplierDto(
    @SerialName("company_name") val companyName: String? = null,
)
