package com.zylod.wholesale.ui.compare

import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.home.HomeOffer
import com.zylod.wholesale.ui.home.homeOffer
import com.zylod.wholesale.ui.discovery.DiscoveryBasis
import java.util.Locale

private val compareIdPattern = Regex("[A-Za-z0-9_-]{1,128}")
internal fun compareIds(raw: String): List<String> =
    raw.split(',').map(String::trim).filter { compareIdPattern.matches(it) }.distinct().take(4)
internal fun compareVariants(raw: String, ids: List<String>): Map<String,String> =
    raw.split(',').mapNotNull { pair ->
        val id = pair.substringBefore(':', "")
        val variant = pair.substringAfter(':', "")
        if (id in ids && compareIdPattern.matches(variant)) id to variant else null
    }.toMap()

internal data class CompareProjection(
    val offer: HomeOffer,
    val minPrice: Double?,
    val maxPrice: Double?,
    val chosen: ProductVariantDto?,
    val variantSelectionMissing: Boolean,
    val basis: DiscoveryBasis?,
    val moq: Double?,
)

internal fun nativeCompareProjection(row: NativeCompareProductDto, selectedVariantId: String?): CompareProjection {
    val selected = row.variants?.singleOrNull { it.id == selectedVariantId &&
        validRecordedVariantIdentity(it.variantName, it.variantValue, it.skuWire) }
    val variantMissing = selectedVariantId != null && selected == null
    val variants = when {
        variantMissing -> null
        selected != null -> listOf(selected)
        else -> row.variants
    }
    val dto = ProductDto(
        id=row.id,name=row.name,basePrice=row.basePrice ?: 0.0, unit=row.unit, currency=row.currency,
        bundleSize=row.bundleSize,moq=row.moq ?: 0.0,maxOrderQty=row.maxOrderQty,stockQuantity=row.stockQuantity ?: 0.0,
        variants=variants,priceTiers=row.priceTiers,
    )
    val offer = homeOffer(dto)
    val wire = row.purchaseTerms
    val serverLow = wire?.min?.takeIf { parseWholesaleQuantity(exactQuantityText(it)) == it }
    val serverHigh = wire?.max?.takeIf { parseWholesaleQuantity(exactQuantityText(it)) == it }
    val authoritative = wire?.available == true && row.currency == "BDT" && serverLow != null && serverHigh != null &&
        serverLow <= serverHigh && row.moq != null && row.stockQuantity != null && row.requiresVariant != null &&
        row.variants != null && row.requiresVariant == row.variants.isNotEmpty() && !variantMissing
    val validSelection = if (selected != null) {
        offer.price?.takeIf { authoritative && serverLow != null && serverHigh != null && it in serverLow..serverHigh }
    } else {
        val localPrices = if (row.variants.isNullOrEmpty()) listOfNotNull(offer.price) else row.variants
            .filter { validRecordedVariantIdentity(it.variantName,it.variantValue,it.skuWire) }
            .mapNotNull { variant -> homeOffer(dto.copy(variants=listOf(variant))).price }
        offer.price?.takeIf { authoritative && it == serverLow && localPrices.maxOrNull() == serverHigh }
    }
    val min = validSelection
    val max = if (selected != null) validSelection else if (validSelection != null) serverHigh else null
    val basis = offer.orderUnit?.takeIf { row.currency != null }?.let {
        DiscoveryBasis(it.lowercase(Locale.ROOT), offer.packQuantity, offer.baseUnit?.lowercase(Locale.ROOT), row.currency.orEmpty())
    }
    return CompareProjection(offer.copy(price=min,from=min!=null && max!=min),min,max,selected,variantMissing,basis,
        offer.minimumQuantity?.let(::parseWholesaleQuantity))
}
internal fun compareLikeForLike(projections: List<CompareProjection>): Boolean =
    projections.size >= 2 && projections.all { it.basis != null && it.moq != null && it.minPrice != null && it.maxPrice != null } &&
        projections.map { it.basis }.distinct().size == 1 && projections.map { it.moq }.distinct().size == 1
internal fun compareOrderedRows(ids: List<String>, returned: List<NativeCompareProductDto>): List<NativeCompareProductDto?> =
    ids.map { id -> returned.singleOrNull { it.id == id } }
