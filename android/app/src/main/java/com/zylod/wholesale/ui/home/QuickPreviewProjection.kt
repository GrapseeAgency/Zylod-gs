package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.*

/** A brief preview may describe only the requested live entity/option. It
 * never selects a sibling option or writes to cart, purchase, RFQ or history. */
internal sealed interface QuickPreview {
    data object Loading : QuickPreview
    data object NoSelection : QuickPreview
    data object Gone : QuickPreview
    data object OptionGone : QuickPreview
    data object Failed : QuickPreview
    data class Ready(val id: String, val name: String, val offer: HomeOffer, val option: ProductVariantDto?,
                     val image: String?, val supplier: String?, val catalogOrigin: String) : QuickPreview
}
internal fun quickPreview(id: String, optionId: String?, origin:String, status: Int, body: ApiEnvelope<ProductDetailDto>?): QuickPreview {
    if(id.isBlank()) return QuickPreview.NoSelection
    if(status==404 || status==410) return QuickPreview.Gone
    val p = body?.data
    if(status !in 200..299 || body?.success!=true || p==null || p.id!=id || p.name.isBlank()) return QuickPreview.Failed
    if(!p.isApproved || !p.isActive) return QuickPreview.Gone
    val variants = p.variants.filter { validRecordedVariantIdentity(it.variantName,it.variantValue,it.skuWire) }
    val option = optionId?.let { wanted -> variants.singleOrNull { it.id==wanted } ?: return QuickPreview.OptionGone }
    // A listing that actually requires an option does not become a plain
    // listing if every stored option is unusable. Missing currency is not BDT.
    val purchasable = (p.variants.isEmpty() || variants.isNotEmpty()) && !p.currency.isNullOrBlank()
    val offer = homeOffer(ProductDto(id=p.id,name=p.name,unit=p.unit,basePrice=p.basePrice,stockQuantity=p.stockQuantity,
        bundleSize=p.bundleSize,maxOrderQty=p.maxOrderQty,currency=p.currency,moq=p.moq,
        priceTiers=p.priceTiers.takeIf { purchasable }, variants=option?.let(::listOf) ?: variants))
    val image = p.thumbnailUrl?.takeIf(String::isNotBlank) ?: p.images.sortedBy { it.sortOrder }.firstNotNullOfOrNull { it.imageUrl?.takeIf(String::isNotBlank) }
    return QuickPreview.Ready(p.id,p.name,offer,option,image,p.supplier?.companyName?.takeIf(String::isNotBlank),origin)
}
