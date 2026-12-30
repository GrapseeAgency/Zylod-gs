package com.zylod.wholesale.ui.cart

import com.zylod.wholesale.data.api.*

/** A current buyer cart must expose its actual server item and supplier IDs.
 * Unknown monetary fields are blocked rather than recomputed from metadata. */
internal fun ServerCartDto.reviewableCartRows():List<CartItemData>?{
    val rows=mutableListOf<CartItemData>()
    for(group in suppliers){
        val sid=group.supplierId?.takeIf(String::isNotBlank)?:return null
        for(wire in group.items){
            if(wire.id.isBlank()||wire.supplierId!=sid||wire.productId.isNullOrBlank()||
                wire.product?.id!=wire.productId)return null
            val row=wire.toCartItemData(group.supplierName.orEmpty())?:return null
            val confirmedPrice=wire.unitPrice?.takeIf{it.isFinite()&&it>=0}!=null &&
                wire.totalPrice?.takeIf{it.isFinite()&&it>=0}!=null
            rows+=if(row.pricingIssue==null&&!confirmedPrice)row.copy(pricingIssue="Current server price is unavailable.",unitPrice=0.0,totalPrice=0.0)else row
        }
    }
    if(rows.map{it.id}.distinct().size!=rows.size||rows.map{it.mergeKey}.distinct().size!=rows.size)return null
    if(rows.isNotEmpty()&&cartId.isNullOrBlank())return null
    return rows
}

/** The exact row being reviewed is a snapshot, not merely a product ID. */
internal fun CartItemData.sameReviewedCartRow(other:CartItemData):Boolean=
    id==other.id&&productId==other.productId&&supplierId==other.supplierId&&variantId==other.variantId&&
    variantName==other.variantName&&variantValue==other.variantValue&&variantSku==other.variantSku&&
    variantIdentityAvailable==other.variantIdentityAvailable&&purchaseBasisAvailable==other.purchaseBasisAvailable&&
    unit==other.unit&&bundleSize==other.bundleSize&&quantity==other.quantity&&moq==other.moq&&
    maxOrderQty==other.maxOrderQty&&stockQuantity==other.stockQuantity&&unitPrice==other.unitPrice&&
    totalPrice==other.totalPrice&&priceTiers==other.priceTiers&&baseUnitPrice==other.baseUnitPrice&&
    variantUnitPrice==other.variantUnitPrice&&pricingIssue==other.pricingIssue&&weightKg==other.weightKg&&reviewedLineRevision==other.reviewedLineRevision

internal fun groupedCartSupplierIds(items:List<CartItemData>)=items.groupBy{it.supplierId}.entries.toList()
