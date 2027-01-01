package com.zylod.wholesale.ui.wishlist

import com.zylod.wholesale.data.api.*
import java.math.BigDecimal

internal fun moveDecimal(n:Double?):String?=n?.takeIf{it.isFinite()&&it>=0}?.let(BigDecimal::valueOf)?.stripTrailingZeros()?.toPlainString()
internal fun savedMoveQuantity(raw:String):String? {
    val n=com.zylod.wholesale.data.api.normalizedQuantityInput(raw)
    if(n.length>36 || !Regex("(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)").matches(n)) return null
    return n.toBigDecimalOrNull()?.stripTrailingZeros()?.takeIf{it.signum()>0 && it.scale()<=2}?.toPlainString()
}
internal fun SavedMoveReview.authorizable():Boolean {
    if(!ready || !Regex("[a-f0-9]{64}").matches(reviewKey.orEmpty()) || savedItemId.isNullOrBlank() || productId.isNullOrBlank() || purchasingUnit.isNullOrBlank() || currency!="BDT") return false
    val added=moveDecimal(requestedQuantity)?.let(::savedMoveQuantity)?.toBigDecimalOrNull() ?: return false
    val previous=moveDecimal(previousCartQuantity)?.toBigDecimalOrNull() ?: return false
    val combined=moveDecimal(cartQuantity)?.toBigDecimalOrNull() ?: return false
    val price=moveDecimal(currentUnitPrice)?.toBigDecimalOrNull()?:return false
    val goods=moveDecimal(cartLineGoods)?.toBigDecimalOrNull()?:return false
    return (previous+added).compareTo(combined)==0 && price.multiply(combined).setScale(2,java.math.RoundingMode.HALF_UP).compareTo(goods)==0 &&
        moveDecimal(savedQuantity)?.let(::savedMoveQuantity)!=null
}
internal fun SavedMoveReceipt.verifies(prior:SavedMoveReview) =
    prior.authorizable() && !cartId.isNullOrBlank() && !cartItemId.isNullOrBlank() && savedItemId==prior.savedItemId && productId==prior.productId &&
        variantId==prior.variantId && savedQuantity==prior.savedQuantity && addedQuantity==prior.requestedQuantity && previousCartQuantity==prior.previousCartQuantity &&
        cartQuantity==prior.cartQuantity && currentUnitPrice==prior.currentUnitPrice && cartLineGoods==prior.cartLineGoods && unit==prior.unit && bundleSize==prior.bundleSize && reviewKey==prior.reviewKey

internal fun SavedMoveOriginal.verifies(owner:String,prior:SavedMoveReview)=success && owner.isNotBlank() && ownerId==owner && replayed &&
    !cartChanged && !savedRegisterChanged && filingReceipt.id=="saved-to-cart:"+prior.savedItemId && filingReceipt.createdAt.isNotBlank() && data.verifies(prior)
